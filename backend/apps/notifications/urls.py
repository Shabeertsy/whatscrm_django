from django.urls import path
from .views import (
    DateNotificationRuleDetailView,
    DateNotificationRuleListCreateView,
    DispatchDueRemindersNowView,
    NotificationDeleteView,
    NotificationListView,
    NotificationMarkAllReadView,
    NotificationMarkReadView,
    NotificationUnreadCountView,
    PipelineDateFieldsDiscoveryView,
    SyncFieldNotificationRuleView,
)

urlpatterns = [
    path("", NotificationListView.as_view(), name="notification-list"),
    path("unread-count/", NotificationUnreadCountView.as_view(), name="notification-unread-count"),
    path("mark-all-read/", NotificationMarkAllReadView.as_view(), name="notification-mark-all-read"),
    path("<uuid:pk>/read/", NotificationMarkReadView.as_view(), name="notification-mark-read"),
    path("<uuid:pk>/", NotificationDeleteView.as_view(), name="notification-delete"),
    path("rules/", DateNotificationRuleListCreateView.as_view(), name="date-rule-list"),
    path("rules/sync-field/", SyncFieldNotificationRuleView.as_view(), name="date-rule-sync-field"),
    path("rules/<uuid:pk>/", DateNotificationRuleDetailView.as_view(), name="date-rule-detail"),
    path("pipelines/<uuid:pipeline_id>/date-fields/", PipelineDateFieldsDiscoveryView.as_view(), name="pipeline-date-fields"),
    path("dispatch-now/", DispatchDueRemindersNowView.as_view(), name="notification-dispatch-now"),
]
