import logging
from django.db.models.signals import post_save, pre_delete
from django.dispatch import receiver

from apps.contacts.models import PipelineDeal
from .models import DateNotificationRule, Notification
from .services import (
    broadcast_notifications_refresh,
    sync_deal_reminders,
    sync_rule_reminders,
)

logger = logging.getLogger(__name__)


@receiver(post_save, sender=PipelineDeal)
def sync_deal_date_reminders_on_save(sender, instance, **kwargs):
    try:
        sync_deal_reminders(instance)
    except Exception as exc:
        logger.exception("[Notifications] Failed syncing reminders for deal %s: %s", instance.pk, exc)


@receiver(pre_delete, sender=PipelineDeal)
def cleanup_deal_notifications_on_delete(sender, instance, **kwargs):
    try:
        recipient_ids = list(
            Notification.objects.filter(deal=instance)
            .values_list("recipient_id", flat=True)
            .distinct()
        )
        if recipient_ids:
            Notification.objects.filter(deal=instance).delete()
            broadcast_notifications_refresh(recipient_ids)
    except Exception as exc:
        logger.exception("[Notifications] Failed cleaning notifications for deleted deal %s: %s", instance.pk, exc)


@receiver(post_save, sender=DateNotificationRule)
def sync_rule_date_reminders_on_save(sender, instance, **kwargs):
    try:
        sync_rule_reminders(instance)
    except Exception as exc:
        logger.exception("[Notifications] Failed syncing reminders for rule %s: %s", instance.pk, exc)

