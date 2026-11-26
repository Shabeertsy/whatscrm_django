import math
from django.db.models import Q
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.contacts.models import Pipeline, PipelineStage
from apps.core.permissions import Permission, RequirePermission
from apps.core.scoping import get_tenant_owner, scope_by_owner
from .date_parser import discover_pipeline_date_fields
from .models import DateNotificationRule, Notification, RecipientMode
from .serializers import DateNotificationRuleSerializer, NotificationSerializer
from .services import dispatch_due_reminders, sync_rule_reminders


class NotificationListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        qs = Notification.objects.filter(recipient=request.user).order_by("-created_at")
        unread_only = request.query_params.get("unread") == "true"
        if unread_only:
            qs = qs.filter(is_read=False)

        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(Q(title__icontains=search) | Q(message__icontains=search))

        unread_count = Notification.objects.filter(recipient=request.user, is_read=False).count()
        total_count = qs.count()

        if "page" in request.query_params or "page_size" in request.query_params:
            try:
                page = max(int(request.query_params.get("page", 1)), 1)
            except (TypeError, ValueError):
                page = 1
            try:
                page_size = min(max(int(request.query_params.get("page_size", 25)), 1), 100)
            except (TypeError, ValueError):
                page_size = 25

            total_pages = max(math.ceil(total_count / page_size), 1)
            start = (page - 1) * page_size
            items = qs[start : start + page_size]
            return Response({
                "results": NotificationSerializer(items, many=True).data,
                "unread_count": unread_count,
                "count": total_count,
                "page": page,
                "page_size": page_size,
                "total_pages": total_pages,
            })

        try:
            limit = min(max(int(request.query_params.get("limit", 20)), 1), 100)
        except (TypeError, ValueError):
            limit = 20

        items = qs[:limit]
        return Response({
            "results": NotificationSerializer(items, many=True).data,
            "unread_count": unread_count,
            "count": total_count,
        })


class NotificationUnreadCountView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        unread_count = Notification.objects.filter(recipient=request.user, is_read=False).count()
        return Response({"unread_count": unread_count})


class NotificationMarkReadView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        notif = Notification.objects.filter(pk=pk, recipient=request.user).first()
        if not notif:
            return Response({"detail": "Notification not found."}, status=status.HTTP_404_NOT_FOUND)

        if not notif.is_read:
            notif.is_read = True
            notif.read_at = timezone.now()
            notif.save(update_fields=["is_read", "read_at", "updated_at"])

        unread_count = Notification.objects.filter(recipient=request.user, is_read=False).count()
        return Response({
            "notification": NotificationSerializer(notif).data,
            "unread_count": unread_count,
        })


class NotificationMarkAllReadView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        now = timezone.now()
        updated = Notification.objects.filter(
            recipient=request.user,
            is_read=False,
        ).update(is_read=True, read_at=now, updated_at=now)
        return Response({"marked_read": updated,"unread_count": 0})


class NotificationDeleteView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk):
        notif = Notification.objects.filter(pk=pk, recipient=request.user).first()
        if not notif:
            return Response({"detail": "Notification not found."}, status=status.HTTP_404_NOT_FOUND)
        notif.delete()
        unread_count = Notification.objects.filter(recipient=request.user, is_read=False).count()
        return Response({"unread_count": unread_count})


class DateNotificationRuleListCreateView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_PIPELINE

    def get(self, request):
        qs = scope_by_owner(
            DateNotificationRule.objects.select_related("pipeline", "stage"),
            request.user,
        )
        pipeline_id = request.query_params.get("pipeline")
        if pipeline_id:
            qs = qs.filter(pipeline_id=pipeline_id)
        return Response(DateNotificationRuleSerializer(qs, many=True).data)

    def post(self, request):
        owner = get_tenant_owner(request.user)
        if not owner:
            return Response({"detail": "Account owner not found."}, status=status.HTTP_400_BAD_REQUEST)

        serializer = DateNotificationRuleSerializer(data=request.data, context={"request": request})
        if serializer.is_valid():
            rule = serializer.save(owner=owner)
            return Response(
                DateNotificationRuleSerializer(rule).data,
                status=status.HTTP_201_CREATED,
            )
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class DateNotificationRuleDetailView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_PIPELINE

    def _get_rule(self, pk, user):
        return scope_by_owner(
            DateNotificationRule.objects.select_related("pipeline", "stage"),
            user,
        ).filter(pk=pk).first()

    def patch(self, request, pk):
        rule = self._get_rule(pk, request.user)
        if not rule:
            return Response({"detail": "Rule not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = DateNotificationRuleSerializer(
            rule,
            data=request.data,
            partial=True,
            context={"request": request},
        )
        if serializer.is_valid():
            rule = serializer.save()
            return Response(DateNotificationRuleSerializer(rule).data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, pk):
        rule = self._get_rule(pk, request.user)
        if not rule:
            return Response({"detail": "Rule not found."}, status=status.HTTP_404_NOT_FOUND)
        rule.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class PipelineDateFieldsDiscoveryView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_PIPELINE

    def get(self, request, pipeline_id):
        pipeline = scope_by_owner(Pipeline.objects.prefetch_related("stages"), request.user).filter(
            pk=pipeline_id
        ).first()
        if not pipeline:
            return Response({"detail": "Pipeline not found."}, status=status.HTTP_404_NOT_FOUND)

        date_fields = discover_pipeline_date_fields(pipeline, include_data_scan=True)
        rules = scope_by_owner(
            DateNotificationRule.objects.select_related("pipeline", "stage").filter(pipeline=pipeline),
            request.user,
        )
        return Response({
            "pipeline_id": str(pipeline.id),
            "pipeline_name": pipeline.name,
            "date_fields": date_fields,
            "rules": DateNotificationRuleSerializer(rules, many=True).data,
        })


class SyncFieldNotificationRuleView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_PIPELINE

    def post(self, request):
        owner = get_tenant_owner(request.user)
        pipeline_id = request.data.get("pipeline")
        stage_id = request.data.get("stage") or None
        field_key = (request.data.get("field_key") or "").strip()
        field_label = (request.data.get("field_label") or field_key).strip()
        enabled = bool(request.data.get("enabled", True))

        if not pipeline_id or not field_key:
            return Response(
                {"detail": "pipeline and field_key are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        pipeline = scope_by_owner(Pipeline.objects.all(), request.user).filter(pk=pipeline_id).first()
        if not pipeline:
            return Response({"detail": "Pipeline not found."}, status=status.HTTP_404_NOT_FOUND)

        stage = None
        if stage_id:
            stage = PipelineStage.objects.filter(pk=stage_id, pipeline=pipeline).first()
            if not stage:
                return Response({"detail": "Stage not found in pipeline."}, status=status.HTTP_404_NOT_FOUND)

        existing = DateNotificationRule.objects.filter(
            owner=owner,
            pipeline=pipeline,
            stage=stage,
            field_key=field_key,
        ).first()

        if not enabled:
            if existing:
                existing.is_active = False
                existing.save(update_fields=["is_active", "updated_at"])
                return Response(DateNotificationRuleSerializer(existing).data)
            return Response({"status": "disabled"})

        offset_days = int(request.data.get("offset_days", -1))
        notify_time = request.data.get("notify_time", "09:00")
        timezone_name = request.data.get("timezone_name", "Asia/Kolkata")
        recipient_mode = request.data.get("recipient_mode", RecipientMode.ASSIGNED_AND_OWNER)

        if existing:
            existing.field_label = field_label
            existing.offset_days = offset_days
            existing.notify_time = notify_time
            existing.timezone_name = timezone_name
            existing.recipient_mode = recipient_mode
            existing.is_active = True
            existing.save()
            return Response(DateNotificationRuleSerializer(existing).data)

        rule = DateNotificationRule.objects.create(
            owner=owner,
            pipeline=pipeline,
            stage=stage,
            field_key=field_key,
            field_label=field_label,
            offset_days=offset_days,
            notify_time=notify_time,
            timezone_name=timezone_name,
            recipient_mode=recipient_mode,
            is_active=True,
        )
        return Response(DateNotificationRuleSerializer(rule).data, status=status.HTTP_201_CREATED)


class DispatchDueRemindersNowView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        if not getattr(request.user, "is_superuser", False):
            return Response({"detail": "Only administrators can trigger reminder dispatch."}, status=status.HTTP_403_FORBIDDEN)

        owner = get_tenant_owner(request.user)
        if owner:
            for rule in DateNotificationRule.objects.filter(owner=owner, is_active=True).select_related("pipeline"):
                sync_rule_reminders(rule)

        result = dispatch_due_reminders()
        return Response(result)
