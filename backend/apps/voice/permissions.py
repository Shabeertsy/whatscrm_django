import hmac
from django.conf import settings
from rest_framework.permissions import BasePermission


class HasVoiceAgentAPIKey(BasePermission):
    """
    Authenticates server-to-server requests from the standalone Pipecat voice_agent
    service using `Authorization: Bearer <VOICE_AGENT_API_KEY>` or `X-API-Key`.
    """

    def has_permission(self, request, view):
        expected = getattr(settings, "VOICE_AGENT_API_KEY", "") or ""
        if not expected:
            return False

        auth_header = request.META.get("HTTP_AUTHORIZATION", "")
        token = ""
        if auth_header.startswith("Bearer "):
            token = auth_header[7:].strip()
        elif request.META.get("HTTP_X_API_KEY"):
            token = request.META.get("HTTP_X_API_KEY", "").strip()

        if not token:
            return False

        return hmac.compare_digest(token, expected)

