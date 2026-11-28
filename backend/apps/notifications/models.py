import datetime
from django.conf import settings
from django.db import models
from apps.core.models import BaseModel


class RecipientMode(models.TextChoices):
    ASSIGNED_AGENT = "assigned_agent", "Assigned Agent"
    OWNER = "owner", "Account Owner"
    ASSIGNED_AND_OWNER = "assigned_and_owner", "Assigned Agent & Owner"
    LOCATION_USERS = "location_users", "Location Team"


class ReminderStatus(models.TextChoices):
    PENDING = "pending", "Pending"
    SENT = "sent", "Sent"
    SKIPPED = "skipped", "Skipped"
    CANCELLED = "cancelled", "Cancelled"


class OffsetUnit(models.TextChoices):
    DAYS = "days", "Days"
    WEEKS = "weeks", "Weeks"
    MONTHS = "months", "Months"


class TriggerMode(models.TextChoices):
    EXACT_OFFSET = "exact_offset", "Exact Offset"
    WITHIN = "within", "Within Window"


class DateNotificationRule(BaseModel):
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="date_notification_rules",
    )
    pipeline = models.ForeignKey(
        "contacts.Pipeline",
        on_delete=models.CASCADE,
        related_name="date_notification_rules",
    )
    stage = models.ForeignKey(
        "contacts.PipelineStage",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="date_notification_rules",
        help_text="Optional stage filter; if blank, applies to deals in any stage of this pipeline.",
    )
    field_key = models.CharField(max_length=100, db_index=True)
    field_label = models.CharField(max_length=150, blank=True, default="")

    # Relative offset: negative = before, 0 = on date, positive = after
    trigger_mode = models.CharField(
        max_length=20,
        choices=TriggerMode.choices,
        default=TriggerMode.EXACT_OFFSET,
    )
    offset_days = models.IntegerField(default=0)
    offset_value = models.IntegerField(default=0)
    offset_unit = models.CharField(
        max_length=10,
        choices=OffsetUnit.choices,
        default=OffsetUnit.DAYS,
    )
    use_exact_time = models.BooleanField(default=False)
    notify_time = models.TimeField(default=datetime.time(9, 0), null=True, blank=True)
    timezone_name = models.CharField(max_length=64, default="Asia/Kolkata")

    recipient_mode = models.CharField(
        max_length=32,
        choices=RecipientMode.choices,
        default=RecipientMode.ASSIGNED_AND_OWNER,
    )

    title_template = models.CharField(
        max_length=255,
        default="{{field_label}} reminder: {{deal_name}}",
    )
    body_template = models.TextField(
        default="{{contact_name}} has {{field_label}} on {{date}} ({{offset_label}}).",
    )
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ["pipeline", "field_key", "offset_days", "-created_at"]
        verbose_name = "Date Notification Rule"
        verbose_name_plural = "Date Notification Rules"

    def save(self, *args, **kwargs):
        if self.notify_time is None:
            self.notify_time = datetime.time(9, 0)
        if self.trigger_mode == TriggerMode.WITHIN:
            self.offset_value = abs(int(self.offset_value or 0))
        if self.offset_unit == OffsetUnit.DAYS and self.offset_value == 0 and self.offset_days != 0:
            self.offset_value = abs(self.offset_days) if self.trigger_mode == TriggerMode.WITHIN else self.offset_days

        if self.offset_unit == OffsetUnit.WEEKS:
            self.offset_days = self.offset_value * 7
        elif self.offset_unit == OffsetUnit.MONTHS:
            self.offset_days = self.offset_value * 30
        else:
            self.offset_days = self.offset_value
        super().save(*args, **kwargs)

    def __str__(self):
        prefix = "within " if self.trigger_mode == TriggerMode.WITHIN else ""
        return f"{self.pipeline.name} · {self.field_label or self.field_key} ({prefix}{self.offset_value} {self.offset_unit})"


class ScheduledDealReminder(BaseModel):
    rule = models.ForeignKey(
        DateNotificationRule,
        on_delete=models.CASCADE,
        related_name="scheduled_reminders",
    )
    deal = models.ForeignKey(
        "contacts.PipelineDeal",
        on_delete=models.CASCADE,
        related_name="scheduled_reminders",
    )
    raw_date = models.DateField()
    fire_at = models.DateTimeField(db_index=True)
    status = models.CharField(
        max_length=16,
        choices=ReminderStatus.choices,
        default=ReminderStatus.PENDING,
        db_index=True,
    )
    sent_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["rule", "deal"],
                name="uniq_rule_deal_reminder",
            )
        ]
        ordering = ["fire_at"]
        verbose_name = "Scheduled Deal Reminder"
        verbose_name_plural = "Scheduled Deal Reminders"

    def __str__(self):
        return f"Reminder {self.deal_id} ({self.raw_date}) -> {self.status}"


class Notification(BaseModel):
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notifications",
        db_index=True,
    )
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="tenant_notifications",
    )
    deal = models.ForeignKey(
        "contacts.PipelineDeal",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="notifications",
    )
    conversation = models.ForeignKey(
        "messaging.Conversation",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="notifications",
    )
    category = models.CharField(max_length=50, default="custom_date_reminder", db_index=True)
    title = models.CharField(max_length=255)
    message = models.TextField(blank=True, default="")
    metadata = models.JSONField(default=dict, blank=True)
    dedup_key = models.CharField(max_length=220, unique=True)

    is_read = models.BooleanField(default=False, db_index=True)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        verbose_name = "Notification"
        verbose_name_plural = "Notifications"

    def __str__(self):
        return f"[{self.recipient_id}] {self.title}"

