from django.urls import path
from .views import CallHistoryDetailView, CallHistoryListCreateView

urlpatterns = [
    path("call-history/", CallHistoryListCreateView.as_view(), name="call-history-list-create"),
    path("call-history/<uuid:pk>/", CallHistoryDetailView.as_view(), name="call-history-detail"),
]
