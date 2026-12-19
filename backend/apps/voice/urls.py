from django.urls import path
from .ai_views import (
    AICallDetailView,
    AICallListView,
    AICallPlivoAnswerView,
    AICallRecordingView,
    AICallStatusWebhookView,
    AICallTriggerView,
    AICallTripDetailsView,
)
from .views import CallHistoryDetailView, CallHistoryListCreateView

urlpatterns = [
    path("call-history/", CallHistoryListCreateView.as_view(), name="call-history-list-create"),
    path("call-history/<uuid:pk>/", CallHistoryDetailView.as_view(), name="call-history-detail"),
   
    # AI Voice Calling Agent (Plivo + Sarvam)
    path("ai-calls/", AICallListView.as_view(), name="ai-call-list"),
    path("ai-calls/trigger/", AICallTriggerView.as_view(), name="ai-call-trigger"),
    path("ai-calls/trip-details/", AICallTripDetailsView.as_view(), name="ai-call-trip-details"),
    path("ai-calls/recording/", AICallRecordingView.as_view(), name="ai-call-recording"),
    path("ai-calls/plivo-answer/", AICallPlivoAnswerView.as_view(), name="ai-call-plivo-answer"),
    path("ai-calls/status/", AICallStatusWebhookView.as_view(), name="ai-call-status"),
    path("ai-calls/<uuid:pk>/", AICallDetailView.as_view(), name="ai-call-detail"),
]
