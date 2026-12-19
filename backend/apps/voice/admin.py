from django.contrib import admin
from .models import AICall, CallHistory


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


@admin.register(AICall)
class AICallAdmin(admin.ModelAdmin):
    list_display = (
        "phone_number",
        "customer_name",
        "language",
        "status",
        "lead_status",
        "trip_saved",
        "duration",
        "created_at",
    )
    list_filter = ("provider", "language", "status", "lead_status", "trip_saved")
    search_fields = ("phone_number", "customer_name", "call_sid", "request_uuid", "destinations", "remarks")
    readonly_fields = ("id", "created_at", "updated_at")
