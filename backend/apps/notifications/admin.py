from django.contrib import admin
from .models import DateNotificationRule, ScheduledDealReminder, Notification


@admin.register(DateNotificationRule)
class DateNotificationRuleAdmin(admin.ModelAdmin):
    list_display = ("pipeline", "field_key", "offset_days", "notify_time", "recipient_mode", "is_active")
    list_filter = ("is_active", "recipient_mode", "pipeline")
    search_fields = ("field_key", "field_label", "pipeline__name")


@admin.register(ScheduledDealReminder)
class ScheduledDealReminderAdmin(admin.ModelAdmin):
    list_display = ("deal", "rule", "raw_date", "fire_at", "status", "sent_at")
    list_filter = ("status",)


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display = ("title", "recipient", "category", "is_read", "created_at")
    list_filter = ("is_read", "category")
    search_fields = ("title", "message")

