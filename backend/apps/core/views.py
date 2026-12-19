## Rest imports 
from rest_framework import viewsets
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser


## Django imports
from django.core.cache import cache
from django.conf import settings
from django.http import HttpResponse
from django.utils import timezone
from datetime import timedelta
from django.utils.timesince import timesince
import re

## models and sericalizers
from .models import ProxyURL, UserActiveProxy, CompanyDetails, TermsAndConditions, PDFTemplate
from .serializers import (
    ProxyURLSerializer,
    CompanyDetailsSerializer,
    TermsAndConditionsSerializer,
    PDFTemplateSerializer,
)


## Other apps
from apps.core.scoping import scope_by_owner
from apps.core.scoping import get_tenant_owner
from apps.whatsapp.models import WhatsappInstance
from apps.automation.models import AutomationFlow, FlowExecution, ExecutionStatus
from apps.contacts.models import Pipeline
from apps.messaging.models import Message
from apps.campaigns.models import Campaign
from apps.core.permissions import (
    RequirePermission,
    RequireSettingsTabPermission,
    Permission,
    user_has_permission,
)


## common
import urllib.request
import json
import time
import hashlib
import logging
import requests

logger = logging.getLogger(__name__)




def get_proxy_url(user=None):
    if user:
        active = UserActiveProxy.objects.filter(user=user).select_related('proxy').first()
        if active and active.proxy and active.proxy.url:
            return active.proxy.url.rstrip('/')
    fallback_active = UserActiveProxy.objects.filter(proxy__isnull=False).select_related('proxy').first()
    if fallback_active and fallback_active.proxy and fallback_active.proxy.url:
        return fallback_active.proxy.url.rstrip('/')
    return settings.PROXY_API_BASE_URL.rstrip('/')


class ProxyURLViewSet(viewsets.ModelViewSet):
    serializer_class = ProxyURLSerializer
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_SETTINGS_PROXIES
    def get_queryset(self):
        return scope_by_owner(ProxyURL.objects.all(), self.request.user)

    def perform_create(self, serializer):
        serializer.save(owner=get_tenant_owner(self.request.user))

    def update(self, request, *args, **kwargs):
        is_active = request.data.get('is_active')
        if is_active is not None:
            proxy = self.get_object()
            if is_active:
                UserActiveProxy.objects.update_or_create(user=request.user, defaults={'proxy': proxy})
            else:
                UserActiveProxy.objects.filter(user=request.user, proxy=proxy).delete()
            return Response(self.get_serializer(proxy).data)
        return super().update(request, *args, **kwargs)



class HotelsProxyView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_HOTELS

    def get(self, request):
        query_params = request.GET.urlencode()
        base = get_proxy_url(request.user)
        url = f"{base}/list-properties/?{query_params}" if query_params else f"{base}/list-properties/?page=1&page_size=9&check_in=2026-07-04&check_out=2026-07-05&adults=2&children=0&rooms=1&hide_unavailable=false"
        
        # Create a unique cache key based on the URL
        cache_key = 'hotels_api_' + hashlib.md5(url.encode()).hexdigest()
        cached_data = cache.get(cache_key)
        
        if cached_data:
            return Response(cached_data)

        start_time = time.time()
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req) as response:
                data = json.loads(response.read().decode())
                # Cache the response for 5 minutes (300 seconds)
                cache.set(cache_key, data, timeout=300)
                
                return Response(data)
        except Exception as e:
            print(f"HotelsProxyView (Click4Trip API) Failed after: {time.time() - start_time:.3f} seconds")
            return Response({"error": str(e)}, status=500)


class RoomsProxyView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_HOTELS

    def get(self, request):
        uuid = request.query_params.get('uuid')
        query_params_dict = request.GET.copy()
        
        # if user has a location assigned, default to it
        if 'location' not in query_params_dict and request.user.location:
            query_params_dict['location'] = request.user.location.name
            
        query_params = query_params_dict.urlencode()
        base = get_proxy_url(request.user)
        if uuid:
            url = f"{base}/crm/rooms/{uuid}/?{query_params}"
        else:
            url = f"{base}/list-rooms/?{query_params}"
            
        # Create a unique cache key based on the URL
        cache_key = 'rooms_api_' + hashlib.md5(url.encode()).hexdigest()
        cached_data = cache.get(cache_key)
      
        if cached_data:
            return Response(cached_data)
        
        start_time = time.time()
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req) as response:
                data = json.loads(response.read().decode())
                cache.set(cache_key, data, timeout=300)
                return Response(data)

        except Exception as e:
            return Response({"error": str(e)}, status=500)


class RoomConfigProxyView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_HOTELS

    def get(self, request):
        base = get_proxy_url(request.user)
        url = f"{base}/crm/room-config/"
        
        cache_key = 'room_config_api_' + hashlib.md5(url.encode()).hexdigest()
        cached_data = cache.get(cache_key)
        
        if cached_data:
            return Response(cached_data)
        
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req) as response:
                data = json.loads(response.read().decode())
                cache.set(cache_key, data, timeout=60)
                return Response(data)
       
        except Exception as e:
            return Response({"error": str(e)}, status=500)


class PropertyConfigProxyView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_HOTELS

    def get(self, request):
        base = get_proxy_url(request.user)
        url = f"{base}/crm/property-config/"
        
        cache_key = 'property_config_api_' + hashlib.md5(url.encode()).hexdigest()
        cached_data = cache.get(cache_key)
        
        if cached_data:
            return Response(cached_data)
        
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req) as response:
                data = json.loads(response.read().decode())
                cache.set(cache_key, data, timeout=60)
                return Response(data)
        except Exception as e:
            return Response({"error": str(e)}, status=500)


class CRMRoomsProxyView(APIView):
    """
    Proxy view for Project A's CRM Room API.
    Uses OAuth2 Client Credentials (Bearer token) stored/cached in Redis.
    Endpoints:
      GET /api/core/crm-rooms/           → list of rooms (paginated)
      GET /api/core/crm-rooms/<uuid>/    → single room detail
    All query params from the frontend are forwarded transparently.
    """
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_HOTELS

    def get(self, request, uuid=None):
        from apps.core.booking_api import get_crm_rooms, get_crm_room_detail

        p = request.GET

        try:
            if uuid:
                data = get_crm_room_detail(
                    room_uuid    = uuid,
                    user         = request.user,
                    check_in     = p.get('check_in'),
                    check_out    = p.get('check_out'),
                    adults       = int(p.get('adults', 1)),
                    children     = int(p.get('children', 0)),
                    rooms_needed = int(p.get('rooms_needed', 1)),
                )
            else:
                data = get_crm_rooms(
                    user             = request.user,
                    check_in         = p.get('check_in'),
                    check_out        = p.get('check_out'),
                    adults           = int(p.get('adults', 1)),
                    children         = int(p.get('children', 0)),
                    rooms_needed     = int(p.get('rooms_needed', 1)),
                    page             = int(p.get('page', 1)),
                    page_size        = int(p.get('page_size', 10)),
                    search           = p.get('search'),
                    property_type    = p.get('property_type'),
                    room_type        = p.get('room_type'),
                    bedroom_type     = p.get('bedroom_type'),
                    amenities        = p.get('amenities'),
                    tags             = p.get('tags'),
                    room_views       = p.get('room_views'),
                    areas            = p.get('areas'),
                    districts        = p.get('districts'),
                    meal_plans       = p.get('meal_plans'),
                    min_price        = p.get('min_price'),
                    max_price        = p.get('max_price'),
                    sort             = p.get('sort', 'price_asc'),
                    hide_unavailable = p.get('hide_unavailable', 'false') == 'true',
                )
            return Response(data)

        except requests.HTTPError as e:
            status_code = e.response.status_code if e.response is not None else 503
            resp_body = ""
            try:
                resp_body = e.response.json()
            except Exception:
                resp_body = e.response.text if e.response is not None else str(e)

            logger.error('[CRMRoomsProxyView] HTTP %s from Project A: %s | Response: %s', status_code, e, resp_body)

            if uuid and status_code == 404:
                return Response({'error': 'Room not found.'}, status=404)
            return Response(
                {
                    'error': 'Failed to fetch rooms from booking system.',
                    'details': resp_body,
                    'status_code': status_code,
                },
                status=status_code
            )

        except requests.ConnectionError:
            logger.error('[CRMRoomsProxyView] Cannot connect to Project A')
            return Response({'error': 'Booking system is currently unavailable.'}, status=503)

        except Exception as e:
            logger.exception('[CRMRoomsProxyView] Unexpected error: %s', e)
            return Response({'error': 'Internal server error.'}, status=500)


class DashboardMetricsView(APIView):
    permission_classes = [IsAuthenticated]
    
    def get(self, request):
        user = request.user
        
        # Active Automations
        active_automations = AutomationFlow.objects.filter(owner=user, status='active').count()
        automations_metric = {
            "label": "Active Automations",
            "val": str(active_automations),
            "desc": "Currently running automations",
            "success": True
        }
        
        # Active Campaigns
        active_campaigns = Campaign.objects.filter(owner=user, status='Running').count()
        campaigns_metric = {
            "label": "Active Campaigns",
            "val": str(active_campaigns),
            "desc": "Marketing campaigns active",
            "success": True
        }
        
        # Total Messages Sent 
        thirty_days_ago = timezone.now() - timedelta(days=30)
        messages_sent = Message.objects.filter(
            conversation__instance__user=user, 
            direction='outbound', 
            timestamp__gte=thirty_days_ago
        ).count()
        messages_metric = {
            "label": "Messages Sent (30d)",
            "val": f"{messages_sent:,}",
            "desc": "Total outbound messages",
            "success": True
        }
        
        #  Automation Success Rate
        executions_30d = FlowExecution.objects.filter(
            flow__owner=user,
            started_at__gte=thirty_days_ago
        )
        total_executions = executions_30d.count()
        successful_executions = executions_30d.filter(status=ExecutionStatus.COMPLETED).count()
        
        success_rate = 0
        if total_executions > 0:
            success_rate = (successful_executions / total_executions) * 100
            
        success_rate_metric = {
            "label": "Automation Success Rate",
            "val": f"{success_rate:.1f}%",
            "desc": f"Based on {total_executions} executions",
            "success": success_rate >= 90
        }
        
        return Response([
            automations_metric,
            campaigns_metric,
            messages_metric,
            success_rate_metric
        ])


class DashboardLogsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        executions = FlowExecution.objects.filter(flow__owner=user).select_related('flow', 'contact').order_by('-created_at')[:10]
        logs = []
       
        for ex in executions:
            time_str = timesince(ex.created_at).split(',')[0] + " ago"
            if time_str == "0 minutes ago" or "0 minutes" in time_str:
                time_str = "Just now"
                
            status = 'warning'
            if ex.status == ExecutionStatus.COMPLETED:
                status = 'success'
            elif ex.status in (ExecutionStatus.RUNNING, ExecutionStatus.WAITING):
                status = 'info'
            
            contact_name = ex.contact.name or ex.contact.phone
            if status == 'success':
                text = f"Flow '{ex.flow.name}' ran successfully for {contact_name}"
            elif status == 'info':
                text = f"Flow '{ex.flow.name}' is running for {contact_name}"
            else:
                text = f"Flow '{ex.flow.name}' failed or cancelled for {contact_name}"
                
            logs.append({
                "time": time_str,
                "type": status,
                "text": text,
                "timestamp": ex.created_at.isoformat()
            })
            
        return Response(logs)


class CompanyDetailsAPIView(APIView):
    permission_classes = [IsAuthenticated, RequireSettingsTabPermission]
    required_permission = Permission.ACCESS_SETTINGS_COMPANY
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        details = CompanyDetails.get_for_user(request.user)
        serializer = CompanyDetailsSerializer(details, context={'request': request})
        return Response(serializer.data)

    def put(self, request):
        return self.patch(request)

    def patch(self, request):
        details = CompanyDetails.get_for_user(request.user)
        serializer = CompanyDetailsSerializer(
            details,
            data=request.data,
            partial=True,
            context={'request': request},
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class TermsAndConditionsViewSet(viewsets.ModelViewSet):
    serializer_class = TermsAndConditionsSerializer
    permission_classes = [IsAuthenticated, RequireSettingsTabPermission]
    required_permission = Permission.ACCESS_SETTINGS_TERMS

    def get_queryset(self):
        qs = scope_by_owner(TermsAndConditions.objects.all(), self.request.user)
        category = self.request.query_params.get('category')
        is_active = self.request.query_params.get('is_active')
        if category:
            qs = qs.filter(category=category)
        if is_active is not None:
            qs = qs.filter(is_active=is_active.lower() == 'true')
        return qs

    def _sync_default_flag(self, instance):
        if instance.is_default:
            TermsAndConditions.objects.filter(
                owner=instance.owner,
                is_default=True,
            ).exclude(pk=instance.pk).update(is_default=False)

    def perform_create(self, serializer):
        instance = serializer.save(owner=get_tenant_owner(self.request.user))
        self._sync_default_flag(instance)

    def perform_update(self, serializer):
        instance = serializer.save()
        self._sync_default_flag(instance)
        if instance.owner_id:
            from apps.contacts.utils import increment_pipeline_cache_version
            increment_pipeline_cache_version(instance.owner_id)

    def perform_destroy(self, instance):
        owner_id = instance.owner_id
        super().perform_destroy(instance)
        if owner_id:
            from apps.contacts.utils import increment_pipeline_cache_version
            increment_pipeline_cache_version(owner_id)


class DownloadPDFAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def _has_pdf_access(self, user) -> bool:
        if getattr(user, 'is_superuser', False):
            return True
        if user_has_permission(user, Permission.ACCESS_CONFIRMED_BOOKINGS):
            return True
        if user_has_permission(user, Permission.ACCESS_SETTINGS_PDF):
            return True
        if user_has_permission(user, Permission.ACCESS_SETTINGS):
            return True
        return False

    def post(self, request):
        if not self._has_pdf_access(request.user):
            return Response({"detail": "You do not have permission to download PDFs."}, status=403)

        html_content = request.data.get('html') or ''
        if not isinstance(html_content, str) or not html_content.strip():
            return Response({"detail": "HTML content is required."}, status=400)

        title = str(request.data.get('title') or 'Document').strip()[:120]
        page_size = str(request.data.get('page_size') or 'A4').strip()
        raw_filename = str(request.data.get('filename') or title or 'document').strip()
        safe_filename = re.sub(r'[^A-Za-z0-9._-]+', '_', raw_filename)
        safe_filename = re.sub(r'_+', '_', safe_filename).strip('._-') or 'document'
        if not safe_filename.lower().endswith('.pdf'):
            safe_filename = f"{safe_filename}.pdf"

        from apps.core.pdf_utils import render_html_to_pdf_bytes
        try:
            pdf_bytes = render_html_to_pdf_bytes(
                raw_html=html_content,
                title=title,
                page_size=page_size,
            )
        except Exception as e:
            logger.exception("Failed to generate PDF: %s", e)
            return Response({"detail": "Failed to generate PDF."}, status=500)

        response = HttpResponse(pdf_bytes, content_type='application/pdf')
        response['Content-Disposition'] = f'attachment; filename="{safe_filename}"'
        return response


class PDFTemplateViewSet(viewsets.ModelViewSet):
    serializer_class = PDFTemplateSerializer
    permission_classes = [IsAuthenticated, RequireSettingsTabPermission]
    required_permission = Permission.ACCESS_SETTINGS_PDF

    def get_queryset(self):
        PDFTemplate.ensure_default_for_owner(get_tenant_owner(self.request.user))
        qs = scope_by_owner(PDFTemplate.objects.select_related('terms_policy').all(), self.request.user)
        category = self.request.query_params.get('category')
        is_active = self.request.query_params.get('is_active')
        if category:
            qs = qs.filter(category=category)
        if is_active is not None:
            qs = qs.filter(is_active=is_active.lower() == 'true')
        return qs

    def _sync_default_flag(self, instance):
        if instance.is_default:
            PDFTemplate.objects.filter(
                owner=instance.owner,
                is_default=True,
            ).exclude(pk=instance.pk).update(is_default=False)

    def perform_create(self, serializer):
        instance = serializer.save(owner=get_tenant_owner(self.request.user))
        self._sync_default_flag(instance)

    def perform_update(self, serializer):
        instance = serializer.save()
        self._sync_default_flag(instance)
        if instance.owner_id:
            from apps.contacts.utils import increment_pipeline_cache_version
            increment_pipeline_cache_version(instance.owner_id)

    def perform_destroy(self, instance):
        owner_id = instance.owner_id
        super().perform_destroy(instance)
        if owner_id:
            from apps.contacts.utils import increment_pipeline_cache_version
            increment_pipeline_cache_version(owner_id)


class DownloadPDFAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def _has_pdf_access(self, user) -> bool:
        if getattr(user, 'is_superuser', False):
            return True
        if user_has_permission(user, Permission.ACCESS_CONFIRMED_BOOKINGS):
            return True
        if user_has_permission(user, Permission.ACCESS_SETTINGS_PDF):
            return True
        if user_has_permission(user, Permission.ACCESS_SETTINGS):
            return True
        return False

    def post(self, request):
        if not self._has_pdf_access(request.user):
            return Response({"detail": "You do not have permission to download PDFs."}, status=403)

        html_content = request.data.get('html') or ''
        if not isinstance(html_content, str) or not html_content.strip():
            return Response({"detail": "HTML content is required."}, status=400)

        title = str(request.data.get('title') or 'Document').strip()[:120]
        page_size = str(request.data.get('page_size') or 'A4').strip()
        raw_filename = str(request.data.get('filename') or title or 'document').strip()
        safe_filename = re.sub(r'[^A-Za-z0-9._-]+', '_', raw_filename)
        safe_filename = re.sub(r'_+', '_', safe_filename).strip('._-') or 'document'
        if not safe_filename.lower().endswith('.pdf'):
            safe_filename = f"{safe_filename}.pdf"

        from apps.core.pdf_utils import render_html_to_pdf_bytes
        try:
            pdf_bytes = render_html_to_pdf_bytes(
                raw_html=html_content,
                title=title,
                page_size=page_size,
            )
        except Exception as e:
            logger.exception("Failed to generate PDF: %s", e)
            return Response({"detail": "Failed to generate PDF."}, status=500)

        response = HttpResponse(pdf_bytes, content_type='application/pdf')
        response['Content-Disposition'] = f'attachment; filename="{safe_filename}"'
        return response
