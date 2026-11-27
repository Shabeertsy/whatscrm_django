from datetime import datetime, time
from django.db.models import Count, Q, Sum
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import status
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.permissions import Permission, RequirePermission
from apps.core.scoping import get_tenant_owner, scope_by_owner
from .models import CallHistory
from .serializers import CallHistorySerializer


class CallHistoryPagination(PageNumberPagination):
    page_size = 15
    page_size_query_param = "page_size"
    max_page_size = 100


class CallHistoryListCreateView(APIView):
    required_permission = Permission.ACCESS_CALL_HISTORY

    def get_permissions(self):
        if self.request.method == "POST":
            return [IsAuthenticated()]
        return [IsAuthenticated(), RequirePermission()]

    def get(self, request):
        qs = scope_by_owner(
            CallHistory.objects.select_related("agent", "contact").all(),
            request.user,
        )

        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(contact_name__icontains=search)
                | Q(phone_number__icontains=search)
                | Q(remark__icontains=search)
                | Q(contact__name__icontains=search)
                | Q(agent__first_name__icontains=search)
                | Q(agent__last_name__icontains=search)
                | Q(agent__email__icontains=search)
            )

        call_type = (request.query_params.get("call_type") or "").strip().lower()
        if call_type and call_type in {"incoming", "outgoing", "missed", "rejected"}:
            qs = qs.filter(call_type=call_type)

        agent_id = (request.query_params.get("agent") or "").strip()
        if agent_id:
            qs = qs.filter(agent_id=agent_id)

        has_remark = (request.query_params.get("has_remark") or "").strip().lower()
        if has_remark == "true":
            qs = qs.exclude(remark="")
        elif has_remark == "false":
            qs = qs.filter(remark="")

        date_from = (request.query_params.get("date_from") or "").strip()
        if date_from:
            parsed = parse_date(date_from)
            if parsed:
                start_dt = timezone.make_aware(datetime.combine(parsed, time.min))
                qs = qs.filter(called_at__gte=start_dt)

        date_to = (request.query_params.get("date_to") or "").strip()
        if date_to:
            parsed = parse_date(date_to)
            if parsed:
                end_dt = timezone.make_aware(datetime.combine(parsed, time.max))
                qs = qs.filter(called_at__lte=end_dt)

        agg = qs.aggregate(
            total_calls=Count("id"),
            total_duration=Sum("duration"),
            incoming_count=Count("id", filter=Q(call_type="incoming")),
            outgoing_count=Count("id", filter=Q(call_type="outgoing")),
            missed_count=Count("id", filter=Q(call_type="missed")),
            rejected_count=Count("id", filter=Q(call_type="rejected")),
        )
        stats = {
            "total_calls": agg["total_calls"] or 0,
            "total_duration": agg["total_duration"] or 0,
            "incoming_count": agg["incoming_count"] or 0,
            "outgoing_count": agg["outgoing_count"] or 0,
            "missed_count": agg["missed_count"] or 0,
            "rejected_count": agg["rejected_count"] or 0,
        }

        paginator = CallHistoryPagination()
        paginated = paginator.paginate_queryset(qs, request, view=self)
        serializer = CallHistorySerializer(paginated, many=True)
        response = paginator.get_paginated_response(serializer.data)
        response.data["stats"] = stats
        response.data["current_page"] = paginator.page.number
        response.data["total_pages"] = paginator.page.paginator.num_pages
        response.data["page_size"] = paginator.get_page_size(request) or paginator.page_size
        return response

    def post(self, request):
        owner = get_tenant_owner(request.user)
        is_bulk = isinstance(request.data, list)

        serializer = CallHistorySerializer(data=request.data, many=is_bulk)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        instances = serializer.save(owner=owner, agent=request.user)
        if is_bulk:
            return Response(
                {
                    "created": len(instances),
                    "results": CallHistorySerializer(instances, many=True).data,
                },
                status=status.HTTP_201_CREATED,
            )

        return Response(CallHistorySerializer(instances).data, status=status.HTTP_201_CREATED)


class CallHistoryDetailView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CALL_HISTORY

    def get_object(self, pk, user):
        return (
            scope_by_owner(
                CallHistory.objects.select_related("agent", "contact").all(),
                user,
            )
            .filter(pk=pk)
            .first()
        )

    def get(self, request, pk):
        record = self.get_object(pk, request.user)
        if not record:
            return Response({"detail": "Call history record not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(CallHistorySerializer(record).data)

    def patch(self, request, pk):
        record = self.get_object(pk, request.user)
        if not record:
            return Response({"detail": "Call history record not found."}, status=status.HTTP_404_NOT_FOUND)
        serializer = CallHistorySerializer(record, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def put(self, request, pk):
        return self.patch(request, pk)

    def delete(self, request, pk):
        record = self.get_object(pk, request.user)
        if not record:
            return Response({"detail": "Call history record not found."}, status=status.HTTP_404_NOT_FOUND)
        record.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
