import datetime
import logging
from typing import Optional

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from .date_parser import (
    _resolve_tz,
    compute_fire_at_utc,
    compute_within_fire_at_utc,
    format_offset_label,
    parse_custom_date,
)
from .models import (
    DateNotificationRule,
    Notification,
    RecipientMode,
    ReminderStatus,
    ScheduledDealReminder,
    TriggerMode,
)

logger = logging.getLogger(__name__)


def _resolve_contact_info(deal) -> tuple[str, str, Optional[str]]:
    """Return (contact_name, contact_phone, conversation_id) for a PipelineDeal."""
    contact_name = deal.manual_contact or ""
    contact_phone = ""
    conv_id = None

    wa_contact = getattr(deal, "wa_contact", None)
    if wa_contact:
        crm_contact = getattr(wa_contact, "crm_contact", None)
        if crm_contact:
            contact_name = crm_contact.name or wa_contact.name or contact_name
            contact_phone = crm_contact.phone or wa_contact.phone or ""
        else:
            contact_name = wa_contact.name or wa_contact.phone or contact_name
            contact_phone = wa_contact.phone or ""

        conv = (
            wa_contact.conversations.filter(
                Q(assigned_agent__isnull=False) | Q(assigned_agents__isnull=False)
            )
            .distinct()
            .order_by("-last_message_at", "-id")
            .first()
            or wa_contact.conversations.order_by("-last_message_at", "-id").first()
        )
        if conv:
            conv_id = conv.id

    return contact_name or deal.name, contact_phone, conv_id


def resolve_rule_recipients(rule: DateNotificationRule, deal) -> list:
    """Resolve active User recipients for a deal based on rule.recipient_mode."""
    User = get_user_model()
    recipients_map = {}

    owner = deal.owner or rule.owner
    mode = rule.recipient_mode

    def _add_user(user_obj):
        if user_obj and getattr(user_obj, "is_active", True):
            recipients_map[str(user_obj.id)] = user_obj

    if mode in (RecipientMode.OWNER, RecipientMode.ASSIGNED_AND_OWNER):
        _add_user(owner)

    if mode in (RecipientMode.ASSIGNED_AGENT, RecipientMode.ASSIGNED_AND_OWNER):
        wa_contact = getattr(deal, "wa_contact", None)
        if wa_contact:
            for conv in wa_contact.conversations.select_related("assigned_agent").prefetch_related("assigned_agents").all():
                if conv.assigned_agent:
                    _add_user(conv.assigned_agent)
                for agent in conv.assigned_agents.all():
                    _add_user(agent)

        extra = deal.extra_data if isinstance(deal.extra_data, dict) else {}
        assigned_meta = extra.get("_assigned_user")
        if isinstance(assigned_meta, dict) and assigned_meta.get("id"):
            agent = User.objects.filter(id=assigned_meta["id"], is_active=True).first()
            _add_user(agent)

        # Fallback to owner if no assigned agent exists so reminders are never silently lost
        if not recipients_map and mode == RecipientMode.ASSIGNED_AGENT:
            _add_user(owner)

    if mode == RecipientMode.LOCATION_USERS:
        loc_id = None
        wa_contact = getattr(deal, "wa_contact", None)
        if wa_contact:
            loc_id = getattr(wa_contact, "location_id", None)
            if not loc_id and getattr(wa_contact, "crm_contact", None):
                loc_id = getattr(wa_contact.crm_contact, "location_id", None)
        if loc_id and owner:
            loc_users = User.objects.filter(
                Q(id=owner.id) | Q(owner=owner),
                location_id=loc_id,
                is_active=True,
            )
            for u in loc_users:
                _add_user(u)
        if not recipients_map:
            _add_user(owner)

    return list(recipients_map.values())


def render_notification_text(template: str, context: dict[str, str]) -> str:
    """Replace {{placeholder}} tokens safely."""
    output = template or ""
    for key, value in context.items():
        output = output.replace(f"{{{{{key}}}}}", str(value or ""))
    return output.strip()


def _upsert_reminder_for_rule_deal(
    rule: DateNotificationRule,
    deal,
    now: datetime.datetime,
    backfill_grace_hours: int = 72,
):
    """Create, update, or cancel ScheduledDealReminder for one (rule, deal) pair."""
    existing = ScheduledDealReminder.objects.filter(rule=rule, deal=deal).first()

    # Inactive rule or stage mismatch -> cancel pending
    if not rule.is_active or (rule.stage_id and deal.stage_id != rule.stage_id):
        if existing and existing.status == ReminderStatus.PENDING:
            existing.status = ReminderStatus.CANCELLED
            existing.save(update_fields=["status", "updated_at"])
        return

    extra = deal.extra_data if isinstance(deal.extra_data, dict) else {}
    raw_val = extra.get(rule.field_key)
    parsed_date = parse_custom_date(raw_val)

    if not parsed_date:
        if existing and existing.status == ReminderStatus.PENDING:
            existing.status = ReminderStatus.CANCELLED
            existing.save(update_fields=["status", "updated_at"])
        return

    offset_val = (
        rule.offset_days
        if (rule.offset_unit == "days" and rule.offset_value == 0 and rule.offset_days != 0)
        else rule.offset_value
    )
    if rule.trigger_mode == TriggerMode.WITHIN:
        fire_at, is_expired = compute_within_fire_at_utc(
            raw_date=parsed_date,
            offset_value=offset_val,
            offset_unit=rule.offset_unit or "days",
            timezone_name=rule.timezone_name,
            now=now,
            use_exact_time=rule.use_exact_time,
            notify_time=rule.notify_time,
        )
        target_status = (
            ReminderStatus.SKIPPED if is_expired else ReminderStatus.PENDING
        )
    else:
        fire_at = compute_fire_at_utc(
            raw_date=parsed_date,
            offset_days=offset_val,
            notify_time=rule.notify_time,
            timezone_name=rule.timezone_name,
            offset_unit=rule.offset_unit or "days",
            use_exact_time=rule.use_exact_time,
        )
        grace_cutoff = now - datetime.timedelta(hours=backfill_grace_hours)
        target_status = (
            ReminderStatus.SKIPPED if fire_at < grace_cutoff else ReminderStatus.PENDING
        )

    # Keep already-sent reminder untouched if date and schedule timestamp did not change
    if existing and existing.status == ReminderStatus.SENT:
        if existing.raw_date == parsed_date and existing.fire_at == fire_at:
            return

    if existing:
        existing.raw_date = parsed_date
        existing.fire_at = fire_at
        existing.status = target_status
        existing.sent_at = None if target_status == ReminderStatus.PENDING else existing.sent_at
        existing.save(update_fields=["raw_date", "fire_at", "status", "sent_at", "updated_at"])
    else:
        ScheduledDealReminder.objects.create(
            rule=rule,
            deal=deal,
            raw_date=parsed_date,
            fire_at=fire_at,
            status=target_status,
        )


def sync_deal_reminders(deal, backfill_grace_hours: int = 72):
    """Synchronize all active DateNotificationRule schedules for a single deal."""
    if not deal or not deal.pipeline_id:
        return

    now = timezone.now()
    rules = DateNotificationRule.objects.filter(pipeline_id=deal.pipeline_id)
    for rule in rules:
        _upsert_reminder_for_rule_deal(
            rule=rule,
            deal=deal,
            now=now,
            backfill_grace_hours=backfill_grace_hours,
        )


def sync_rule_reminders(rule: DateNotificationRule, backfill_grace_hours: int = 72):
    """Synchronize schedules across all deals in the rule's pipeline."""
    now = timezone.now()
    if not rule.is_active:
        ScheduledDealReminder.objects.filter(
            rule=rule,
            status=ReminderStatus.PENDING,
        ).update(status=ReminderStatus.CANCELLED, updated_at=now)
        return

    deals = rule.pipeline.deals.all()
    for deal in deals.iterator():
        _upsert_reminder_for_rule_deal(
            rule=rule,
            deal=deal,
            now=now,
            backfill_grace_hours=backfill_grace_hours,
        )


def serialize_notification_payload(notification: Notification) -> dict:
    """Lightweight dict payload shared by REST API and WebSocket broadcast."""
    return {
        "id": str(notification.id),
        "category": notification.category,
        "title": notification.title,
        "message": notification.message,
        "metadata": notification.metadata or {},
        "deal_id": str(notification.deal_id) if notification.deal_id else None,
        "conversation_id": str(notification.conversation_id) if notification.conversation_id else None,
        "is_read": notification.is_read,
        "read_at": notification.read_at.isoformat() if notification.read_at else None,
        "created_at": notification.created_at.isoformat() if notification.created_at else timezone.now().isoformat(),
    }


def broadcast_user_notification(notification: Notification):
    """Push a real-time notification event to the recipient's WebSocket group."""
    try:
        channel_layer = get_channel_layer()
        if not channel_layer:
            return
        group_name = f"inbox_{notification.recipient_id}"
        payload = serialize_notification_payload(notification)
        async_to_sync(channel_layer.group_send)(
            group_name,
            {
                "type": "user_notification",
                "notification": payload,
            },
        )
    except Exception as exc:
        logger.warning("[Notifications] WebSocket push failed for %s: %s", notification.id, exc)


def broadcast_notifications_refresh(recipient_ids: list):
    """Ask connected recipient sockets to reload their notification list."""
    try:
        channel_layer = get_channel_layer()
        if not channel_layer:
            return
        for uid in set(recipient_ids):
            if not uid:
                continue
            async_to_sync(channel_layer.group_send)(
                f"inbox_{uid}",
                {"type": "notifications_refresh"},
            )
    except Exception as exc:
        logger.warning("[Notifications] WebSocket refresh push failed: %s", exc)


def dispatch_due_reminders(now: Optional[datetime.datetime] = None) -> dict:
    """
    Scan ScheduledDealReminder rows where fire_at <= now and create idempotent
    in-app notifications for each resolved recipient.
    """
    now = now or timezone.now()
    due_reminders = (
        ScheduledDealReminder.objects.select_related(
            "rule",
            "rule__pipeline",
            "rule__stage",
            "deal",
            "deal__pipeline",
            "deal__stage",
            "deal__owner",
            "deal__wa_contact",
            "deal__wa_contact__crm_contact",
        )
        .filter(
            status=ReminderStatus.PENDING,
            rule__is_active=True,
            fire_at__lte=now,
        )
        .order_by("fire_at")
    )

    processed = 0
    created_notifications = 0

    for reminder in due_reminders:
        rule = reminder.rule
        deal = reminder.deal

        # Double-check stage condition in case stage changed without signal
        if rule.stage_id and deal.stage_id != rule.stage_id:
            reminder.status = ReminderStatus.CANCELLED
            reminder.save(update_fields=["status", "updated_at"])
            continue

        # For 'within' rules, skip if the deal's date has already passed in the rule timezone
        if rule.trigger_mode == TriggerMode.WITHIN:
            tz = _resolve_tz(rule.timezone_name)
            if reminder.raw_date < now.astimezone(tz).date():
                reminder.status = ReminderStatus.SKIPPED
                reminder.save(update_fields=["status", "updated_at"])
                continue

        contact_name, contact_phone, conv_id = _resolve_contact_info(deal)
        field_label = rule.field_label or rule.field_key.replace("_", " ").title()
        formatted_date = reminder.raw_date.strftime("%d %b %Y")
        offset_label = format_offset_label(
            rule.offset_value,
            rule.offset_unit,
            trigger_mode=rule.trigger_mode,
            raw_date=reminder.raw_date,
            now=now,
            timezone_name=rule.timezone_name,
        )

        context = {
            "deal_name": deal.name,
            "contact_name": contact_name,
            "contact_phone": contact_phone,
            "field_label": field_label,
            "field_key": rule.field_key,
            "date": formatted_date,
            "offset_label": offset_label,
            "stage_title": deal.stage.title if deal.stage else "",
            "pipeline_name": deal.pipeline.name if deal.pipeline else "",
        }

        title = render_notification_text(rule.title_template, context) or f"{field_label}: {deal.name}"
        message = render_notification_text(rule.body_template, context)
        recipients = resolve_rule_recipients(rule, deal)

        metadata = {
            "rule_id": str(rule.id),
            "trigger_mode": rule.trigger_mode,
            "field_key": rule.field_key,
            "field_label": field_label,
            "date": reminder.raw_date.isoformat(),
            "offset_days": rule.offset_days,
            "offset_value": rule.offset_value,
            "offset_unit": rule.offset_unit,
            "pipeline_id": str(deal.pipeline_id) if deal.pipeline_id else None,
            "stage_id": str(deal.stage_id) if deal.stage_id else None,
            "deal_name": deal.name,
            "contact_name": contact_name,
        }

        with transaction.atomic():
            for recipient in recipients:
                dedup_key = (
                    f"{recipient.id}:{rule.id}:{deal.id}:"
                    f"{reminder.raw_date.isoformat()}:{rule.trigger_mode}:{rule.offset_value}:{rule.offset_unit}"
                )
                try:
                    notif, created = Notification.objects.get_or_create(
                        dedup_key=dedup_key,
                        defaults={
                            "recipient": recipient,
                            "owner": deal.owner or rule.owner,
                            "deal": deal,
                            "conversation_id": conv_id,
                            "category": "custom_date_reminder",
                            "title": title[:255],
                            "message": message,
                            "metadata": metadata,
                        },
                    )
                    if created:
                        created_notifications += 1
                        transaction.on_commit(lambda n=notif: broadcast_user_notification(n))
                except IntegrityError:
                    continue

            reminder.status = ReminderStatus.SENT
            reminder.sent_at = now
            reminder.save(update_fields=["status", "sent_at", "updated_at"])
            processed += 1

    pending_upcoming = ScheduledDealReminder.objects.filter(
        status=ReminderStatus.PENDING,
        rule__is_active=True,
        fire_at__gt=now,
    ).count()

    return {
        "processed_reminders": processed,
        "created_notifications": created_notifications,
        "pending_upcoming": pending_upcoming,
    }

