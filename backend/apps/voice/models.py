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
