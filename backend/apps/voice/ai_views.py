import json
import logging

from django.conf import settings
from django.db.models import Q
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.contacts.models import Contact, PipelineDeal
from apps.core.permissions import Permission, RequirePermission
from apps.core.scoping import get_tenant_owner, scope_by_owner

from .ai_serializers import (
    AICallSerializer,
    AICallTriggerSerializer,
    AICallTripDetailsSerializer,
)
from .models import AICall, CallHistory
from .permissions import HasVoiceAgentAPIKey
from .services.plivo_service import build_stream_xml, pick_language, trigger_plivo_call

logger = logging.getLogger(__name__)


class AICallPagination(PageNumberPagination):
    page_size = 15
    page_size_query_param = "page_size"
    max_page_size = 100


def _resolve_ai_call(
    call_sid: str = "",
    request_uuid: str = "",
    ai_call_id: str = "",
    language: str = "ml-IN",
    create_if_missing: bool = False,
) -> AICall | None:
    if call_sid:
        obj = AICall.objects.filter(call_sid=call_sid).first()
        if obj:
            return obj
    if request_uuid:
        obj = AICall.objects.filter(request_uuid=request_uuid).first()
        if obj:
            return obj
    if ai_call_id:
        obj = AICall.objects.filter(pk=ai_call_id).first()
        if obj:
            return obj
    if create_if_missing and call_sid:
        return AICall.objects.create(
            call_sid=call_sid,
            request_uuid=request_uuid,
            language=language or "ml-IN",
            phone_number="unknown",
            status="in_progress",
        )
    return None


def _sync_call_history(ai_call: AICall) -> None:
    """Mirror completed/recorded AI calls into CallHistory for unified CRM reporting."""
    external_id = ai_call.call_sid or ai_call.request_uuid
    if not external_id or not ai_call.phone_number or ai_call.phone_number == "unknown":
        return

    remark_parts = []
    if ai_call.lead_status:
        remark_parts.append(f"[AI Lead: {ai_call.lead_status.upper()}]")
    if ai_call.remarks:
        remark_parts.append(ai_call.remarks)
    remark = " ".join(remark_parts).strip()

    call_type = "missed" if ai_call.status in ("no_answer", "busy", "failed") else "outgoing"
    defaults = {
        "owner": ai_call.owner,
        "agent": ai_call.initiated_by,
        "contact": ai_call.contact,
        "contact_name": ai_call.customer_name or (ai_call.contact.name if ai_call.contact else ""),
        "phone_number": ai_call.phone_number,
        "call_type": call_type,
        "duration": ai_call.duration,
        "called_at": ai_call.started_at or ai_call.created_at,
        "remark": remark,
    }

    if ai_call.call_history_id:
        for k, v in defaults.items():
            if v not in (None, ""):
                setattr(ai_call.call_history, k, v)
        ai_call.call_history.save()
        return

    history = CallHistory.objects.create(external_id=external_id, **defaults)
    ai_call.call_history = history
    ai_call.save(update_fields=["call_history", "updated_at"])


class AICallListView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CALL_HISTORY

    def get(self, request):
        qs = scope_by_owner(
            AICall.objects.select_related("contact", "deal", "initiated_by").all(),
            request.user,
        )

        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(phone_number__icontains=search)
                | Q(customer_name__icontains=search)
                | Q(destinations__icontains=search)
                | Q(remarks__icontains=search)
                | Q(call_sid__icontains=search)
            )

        status_filter = (request.query_params.get("status") or "").strip()
        if status_filter:
            qs = qs.filter(status=status_filter)

        lead_status = (request.query_params.get("lead_status") or "").strip()
        if lead_status:
            qs = qs.filter(lead_status=lead_status)

        language = (request.query_params.get("language") or "").strip()
        if language:
            qs = qs.filter(language=language)

        paginator = AICallPagination()
        paginated = paginator.paginate_queryset(qs, request, view=self)
        serializer = AICallSerializer(paginated, many=True, context={"request": request})
        response = paginator.get_paginated_response(serializer.data)
        response.data["current_page"] = paginator.page.number
        response.data["total_pages"] = paginator.page.paginator.num_pages
        response.data["page_size"] = paginator.get_page_size(request) or paginator.page_size
        return response


class AICallDetailView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CALL_HISTORY

    def get(self, request, pk):
        record = (
            scope_by_owner(
                AICall.objects.select_related("contact", "deal", "initiated_by").all(),
                request.user,
            )
            .filter(pk=pk)
            .first()
        )
        if not record:
            return Response({"detail": "AI call record not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(AICallSerializer(record, context={"request": request}).data)


class AICallTriggerView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CALL_HISTORY

    def post(self, request):
        serializer = AICallTriggerSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        owner = get_tenant_owner(request.user)
        data = serializer.validated_data

        contact = None
        if data.get("contact_id"):
            contact = scope_by_owner(Contact.objects.all(), request.user).filter(pk=data["contact_id"]).first()
            if not contact:
                return Response({"detail": "Contact not found."}, status=status.HTTP_404_NOT_FOUND)

        deal = None
        if data.get("deal_id"):
            deal = scope_by_owner(PipelineDeal.objects.all(), request.user).filter(pk=data["deal_id"]).first()
            if not deal:
                return Response({"detail": "Deal not found."}, status=status.HTTP_404_NOT_FOUND)

        phone_number = (data.get("phone_number") or "").strip() or (contact.phone if contact else "")
        if not phone_number:
            return Response({"detail": "Phone number is required."}, status=status.HTTP_400_BAD_REQUEST)

        language = data.get("language") or pick_language(data.get("whatsapp_text", ""))

        ai_call = AICall.objects.create(
            owner=owner,
            initiated_by=request.user,
            contact=contact,
            deal=deal,
            provider="plivo",
            phone_number=phone_number,
            customer_name=contact.name if contact else "",
            language=language,
            status="queued",
        )

        try:
            plivo_resp = trigger_plivo_call(
                phone_number=phone_number,
                language=language,
                ai_call_id=str(ai_call.id),
            )
            ai_call.request_uuid = plivo_resp.get("request_uuid", "")
            ai_call.save(update_fields=["request_uuid", "updated_at"])
        except Exception as exc:
            logger.exception("Failed to trigger Plivo AI call for %s", phone_number)
            ai_call.status = "failed"
            ai_call.hangup_cause = str(exc)[:128]
            ai_call.save(update_fields=["status", "hangup_cause", "updated_at"])
            return Response(
                {
                    "detail": f"Failed to trigger Plivo call: {exc}",
                    "ai_call": AICallSerializer(ai_call, context={"request": request}).data,
                },
                status=status.HTTP_502_BAD_GATEWAY,
            )

        return Response(
            AICallSerializer(ai_call, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class AICallTripDetailsView(APIView):
    """Webhook called by the Pipecat voice_agent when `save_trip_details` runs."""

    authentication_classes = []
    permission_classes = [HasVoiceAgentAPIKey]

    def post(self, request):
        serializer = AICallTripDetailsSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        data = serializer.validated_data
        ai_call = _resolve_ai_call(
            call_sid=data["call_sid"],
            language=data.get("language", "ml-IN"),
            create_if_missing=True,
        )

        for field in (
            "customer_name",
            "pickup_location",
            "destinations",
            "travel_date",
            "num_days",
            "num_people",
            "vehicle_type",
            "needs_hotel",
            "budget",
            "quoted_price",
            "lead_status",
            "remarks",
        ):
            if field in data and data[field] is not None:
                setattr(ai_call, field, data[field])

        ai_call.language = data.get("language", ai_call.language)
        ai_call.trip_saved = True
        ai_call.trip_details_raw = dict(request.data)
        ai_call.save()

        _sync_call_history(ai_call)
        return Response({"saved": True, "id": str(ai_call.id)}, status=status.HTTP_200_OK)


class AICallRecordingView(APIView):
    """Multipart upload called by the Pipecat voice_agent on hangup."""

    authentication_classes = []
    permission_classes = [HasVoiceAgentAPIKey]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def post(self, request):
        call_sid = (request.data.get("call_sid") or "").strip()
        if not call_sid:
            return Response({"detail": "call_sid is required."}, status=status.HTTP_400_BAD_REQUEST)

        language = (request.data.get("language") or "ml-IN").strip()
        ai_call = _resolve_ai_call(call_sid=call_sid, language=language, create_if_missing=True)

        raw_transcript = request.data.get("transcript", "[]")
        if isinstance(raw_transcript, str):
            try:
                transcript = json.loads(raw_transcript)
            except json.JSONDecodeError:
                transcript = []
        else:
            transcript = raw_transcript if isinstance(raw_transcript, list) else []

        trip_saved_raw = str(request.data.get("trip_saved", "")).lower()
        if trip_saved_raw in ("true", "1"):
            ai_call.trip_saved = True

        ai_call.transcript = transcript
        ai_call.language = language or ai_call.language
        if "recording" in request.FILES:
            ai_call.recording = request.FILES["recording"]
        ai_call.save()

        _sync_call_history(ai_call)
        return Response({"uploaded": True, "id": str(ai_call.id)}, status=status.HTTP_200_OK)


class AICallPlivoAnswerView(APIView):
    """
    Plivo answer_url endpoint. Returns Plivo <Stream> XML pointing to the
    language-specific Pipecat WebSocket server.
    """

    authentication_classes = []
    permission_classes = [AllowAny]

    def _handle(self, request):
        lang = (
            request.query_params.get("lang")
            or request.data.get("lang")
            or "ml-IN"
        ).strip()
        ai_call_id = (
            request.query_params.get("ai_call_id")
            or request.data.get("ai_call_id")
            or ""
        ).strip()
        call_uuid = (request.data.get("CallUUID") or request.query_params.get("CallUUID") or "").strip()
        request_uuid = (request.data.get("RequestUUID") or request.query_params.get("RequestUUID") or "").strip()

        ai_call = _resolve_ai_call(
            call_sid=call_uuid,
            request_uuid=request_uuid,
            ai_call_id=ai_call_id,
            language=lang,
        )
        if ai_call:
            if call_uuid and not ai_call.call_sid:
                ai_call.call_sid = call_uuid
            if request_uuid and not ai_call.request_uuid:
                ai_call.request_uuid = request_uuid
            ai_call.status = "in_progress"
            if not ai_call.started_at:
                ai_call.started_at = timezone.now()
            ai_call.save()

        ws_urls = getattr(settings, "VOICE_AGENT_WS_URLS", {})
        ws_url = ws_urls.get(lang) or ws_urls.get("ml-IN") or "wss://localhost:7860/ws"
        xml = build_stream_xml(ws_url)
        return HttpResponse(xml, content_type="application/xml")

    def get(self, request):
        return self._handle(request)

    def post(self, request):
        return self._handle(request)


class AICallStatusWebhookView(APIView):
    """Plivo hangup_url / status callback endpoint."""

    authentication_classes = []
    permission_classes = [AllowAny]

    STATUS_MAP = {
        "ringing": "ringing",
        "in-progress": "in_progress",
        "completed": "completed",
        "busy": "busy",
        "failed": "failed",
        "no-answer": "no_answer",
        "cancel": "failed",
    }

    def post(self, request):
        call_uuid = (request.data.get("CallUUID") or request.data.get("call_sid") or "").strip()
        request_uuid = (request.data.get("RequestUUID") or "").strip()
        ai_call = _resolve_ai_call(call_sid=call_uuid, request_uuid=request_uuid)

        if not ai_call:
            return Response({"status": "ignored"}, status=status.HTTP_200_OK)

        if call_uuid and not ai_call.call_sid:
            ai_call.call_sid = call_uuid

        raw_status = (request.data.get("CallStatus") or "").strip().lower()
        if raw_status in self.STATUS_MAP:
            ai_call.status = self.STATUS_MAP[raw_status]
        elif request.data.get("HangupCause"):
            ai_call.status = "completed"

        raw_duration = request.data.get("Duration") or request.data.get("BillDuration")
        if raw_duration is not None:
            try:
                ai_call.duration = max(int(float(raw_duration)), 0)
            except (TypeError, ValueError):
                pass

        hangup_cause = (request.data.get("HangupCause") or "").strip()
        if hangup_cause:
            ai_call.hangup_cause = hangup_cause[:128]

        if ai_call.status in ("completed", "failed", "busy", "no_answer") and not ai_call.ended_at:
            ai_call.ended_at = timezone.now()

        ai_call.save()
        _sync_call_history(ai_call)
        return Response({"status": "ok", "id": str(ai_call.id)}, status=status.HTTP_200_OK)

