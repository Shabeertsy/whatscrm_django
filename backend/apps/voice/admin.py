from django.contrib import admin
from .models import CallHistory


@admin.register(CallHistory)
class CallHistoryAdmin(admin.ModelAdmin):
    list_display = (
        "phone_number",
        "contact_name",
        "call_type",
        "duration",
        "called_at",
        "agent",
        "owner",
    )
    list_filter = ("call_type", "called_at")
    search_fields = ("phone_number", "contact_name", "remark", "external_id")
    readonly_fields = ("id", "created_at", "updated_at")
