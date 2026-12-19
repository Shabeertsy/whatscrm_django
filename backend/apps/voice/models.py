from django.conf import settings
from django.db import models
from django.utils import timezone
from apps.core.models import BaseModel


class CallHistory(BaseModel):
    CALL_TYPE_CHOICES = [
        ("incoming", "Incoming"),
        ("outgoing", "Outgoing"),
        ("missed", "Missed"),
        ("rejected", "Rejected"),
    ]

    owner = models.ForeignKey(settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="call_histories",
    )
    agent = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="logged_calls",
    )
    contact = models.ForeignKey(
        "contacts.Contact",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="call_histories",
    )

    contact_name = models.CharField(max_length=255, blank=True, default="")
    phone_number = models.CharField(max_length=50, db_index=True)
    call_type = models.CharField(
        max_length=20,
        choices=CALL_TYPE_CHOICES,
        default="outgoing",
        db_index=True,
    )
    duration = models.PositiveIntegerField(default=0,help_text="Call duration in seconds")
    called_at = models.DateTimeField(default=timezone.now, db_index=True)
    remark = models.TextField(blank=True, default="")
    external_id = models.CharField(max_length=128, blank=True, default="", db_index=True)

    class Meta:
        ordering = ["-called_at", "-created_at"]
        verbose_name = "Call History"
        verbose_name_plural = "Call Histories"

    def __str__(self):
        label = self.contact_name or self.phone_number
        return f"{self.get_call_type_display()} — {label} ({self.duration}s)"


class AICall(BaseModel):
    PROVIDER_CHOICES = [
        ("plivo", "Plivo"),
        ("exotel", "Exotel"),
    ]
    LANGUAGE_CHOICES = [
        ("ml-IN", "Malayalam"),
        ("hi-IN", "Hindi"),
        ("en-IN", "English"),
    ]
    STATUS_CHOICES = [
        ("queued", "Queued"),
        ("ringing", "Ringing"),
        ("in_progress", "In Progress"),
        ("completed", "Completed"),
        ("failed", "Failed"),
        ("busy", "Busy"),
        ("no_answer", "No Answer"),
    ]
    LEAD_STATUS_CHOICES = [
        ("hot", "Hot"),
        ("warm", "Warm"),
        ("cold", "Cold"),
        ("not_interested", "Not Interested"),
        ("callback", "Callback"),
    ]

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="ai_calls",
    )
    initiated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="initiated_ai_calls",
    )
    contact = models.ForeignKey(
        "contacts.Contact",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="ai_calls",
    )
    deal = models.ForeignKey(
        "contacts.PipelineDeal",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="ai_calls",
    )
    call_history = models.OneToOneField(
        CallHistory,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="ai_call",
    )

    provider = models.CharField(max_length=20, choices=PROVIDER_CHOICES, default="plivo")
    request_uuid = models.CharField(max_length=128, blank=True, default="", db_index=True)
    call_sid = models.CharField(max_length=128, blank=True, default="", db_index=True)
    phone_number = models.CharField(max_length=50, db_index=True)
    language = models.CharField(max_length=16, choices=LANGUAGE_CHOICES, default="ml-IN")
    status = models.CharField(max_length=32, choices=STATUS_CHOICES, default="queued", db_index=True)
    duration = models.PositiveIntegerField(default=0, help_text="Call duration in seconds")
    hangup_cause = models.CharField(max_length=128, blank=True, default="")

    # Extracted trip enquiry fields
    customer_name = models.CharField(max_length=255, blank=True, default="")
    pickup_location = models.CharField(max_length=255, blank=True, default="")
    destinations = models.CharField(max_length=500, blank=True, default="")
    travel_date = models.CharField(max_length=100, blank=True, default="")
    num_days = models.PositiveIntegerField(null=True, blank=True)
    num_people = models.PositiveIntegerField(null=True, blank=True)
    vehicle_type = models.CharField(max_length=100, blank=True, default="")
    needs_hotel = models.BooleanField(null=True, blank=True)
    budget = models.CharField(max_length=100, blank=True, default="")
    quoted_price = models.CharField(max_length=100, blank=True, default="")
    lead_status = models.CharField(max_length=32, choices=LEAD_STATUS_CHOICES, blank=True, default="")
    remarks = models.TextField(blank=True, default="")
    trip_saved = models.BooleanField(default=False)
    trip_details_raw = models.JSONField(default=dict, blank=True)

    # Recording & conversation transcript
    transcript = models.JSONField(default=list, blank=True)
    recording = models.FileField(upload_to="ai_call_recordings/%Y/%m/", null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        verbose_name = "AI Call"
        verbose_name_plural = "AI Calls"

    def __str__(self):
        return f"AI Call ({self.language}) -> {self.phone_number} [{self.status}]"
