from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.pagination import PageNumberPagination
import csv
import io

from django.core.cache import cache
from apps.core.permissions import RequirePermission, Permission
from .utils import (
    get_pipeline_cache_version,
    increment_pipeline_cache_version,
    sync_deal_confirmation,
    is_stage_confirmed_or_after,
    process_csv_import,
)


from apps.core.scoping import (
    scope_by_owner, 
    scope_by_location, 
    is_superuser, 
    get_tenant_owner
    )
from apps.contacts.scope import scope_deals_qs, scope_contacts_qs, scope_confirmed_bookings_qs

from .models import (
    Contact, 
    ContactTag, 
    Pipeline, 
    PipelineStage, 
    PipelineDeal,
    ConfirmedBooking
    )

from .serializers import (
    ContactSerializer, ContactTagSerializer,
    PipelineSerializer, PipelineStageSerializer, PipelineDealSerializer,
    ConfirmedBookingSerializer
)


from django.db.models import Q, Sum, Count
from django.db import transaction
from django.utils import timezone
from datetime import timedelta
from django.contrib.auth import get_user_model


class StandardPagination(PageNumberPagination):
    page_size = 10
    page_size_query_param = 'page_size'
    max_page_size = 100



#  Tag APIs 
class ContactTagListCreateView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CONTACTS

    def get(self, request):
        tags = scope_by_owner(ContactTag.objects.all(), request.user)
        return Response(ContactTagSerializer(tags, many=True).data)

    def post(self, request):
        serializer = ContactTagSerializer(data=request.data)
        if serializer.is_valid():
            serializer.save(owner=get_tenant_owner(request.user))
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class ContactTagDetailView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CONTACTS

    def get_object(self, pk, user):
        try:
            return scope_by_owner(ContactTag.objects.all(), user).get(pk=pk)
        except ContactTag.DoesNotExist:
            return None

    def put(self, request, pk):
        tag = self.get_object(pk, request.user)
        if not tag:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        serializer = ContactTagSerializer(tag, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, pk):
        tag = self.get_object(pk, request.user)
        if not tag:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        tag.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


# ─── Contact APIs ─────────────────────────────────────────────────────────────

class ContactListCreateView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CONTACTS

    def get(self, request):
        qs = Contact.objects.all()
        qs = scope_contacts_qs(qs, request.user)
        
        search = request.query_params.get('search', '').strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search) |
                Q(phone__icontains=search) |
                Q(email__icontains=search)
            )
        tag_id = request.query_params.get('tag', '').strip()
        if tag_id:
            qs = qs.filter(tags__id=tag_id)
            
        status_filter = request.query_params.get('status', '').strip()
        if status_filter:
            qs = qs.filter(status=status_filter)

        source_filter = request.query_params.get('source', '').strip()
        if source_filter:
            qs = qs.filter(source=source_filter)

        paginator = StandardPagination()
        paginated_qs = paginator.paginate_queryset(qs, request, view=self)
        serializer = ContactSerializer(paginated_qs, many=True)
        return paginator.get_paginated_response(serializer.data)

    def post(self, request):
        serializer = ContactSerializer(data=request.data)
        if serializer.is_valid():
            serializer.save(owner=get_tenant_owner(request.user))
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class ContactDetailView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CONTACTS

    def get_object(self, pk, user):
        try:
            return scope_contacts_qs(Contact.objects.all(), user).get(pk=pk)
        except Contact.DoesNotExist:
            return None

    def get(self, request, pk):
        contact = self.get_object(pk, request.user)
        if not contact:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(ContactSerializer(contact).data)

    def put(self, request, pk):
        contact = self.get_object(pk, request.user)
        if not contact:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        serializer = ContactSerializer(contact, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, pk):
        contact = self.get_object(pk, request.user)
        if not contact:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        contact.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


# ─── WhatsApp Import APIs ─────────────────────────────────────────────────────

class WAContactsListView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CONTACTS

    def get(self, request):
        from apps.messaging.models import Contact as WAContact
        from apps.messaging.scope import scope_contacts_qs as scope_wa_contacts_qs
        imported_wa_ids = set(
            scope_contacts_qs(Contact.objects.all(), request.user)
            .exclude(wa_id='')
            .values_list('wa_id', flat=True)
        )
        wa_contacts = scope_wa_contacts_qs(
            WAContact.objects.filter(crm_contact__isnull=True).exclude(wa_id__in=imported_wa_ids),
            request.user
        )
        data = [
            {
                'wa_id': c.wa_id,
                'name': c.name,
                'phone': c.phone,
                'profile_pic_url': c.profile_pic_url,
                'source': c.source,
                'created_at': c.created_at,
            }
            for c in wa_contacts
        ]
        return Response(data)


class WAContactsImportView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CONTACTS

    def post(self, request):
        from apps.messaging.models import Contact as WAContact
        wa_ids = request.data.get('wa_ids', [])
        if not wa_ids:
            return Response({'detail': 'No wa_ids provided.'}, status=status.HTTP_400_BAD_REQUEST)

        imported = []
        skipped = []

        for wa_id in wa_ids:
            try:
                wa_contact = WAContact.objects.get(wa_id=wa_id)
            except WAContact.DoesNotExist:
                skipped.append(wa_id)
                continue

            if wa_contact.crm_contact_id:
                skipped.append(wa_id)
                continue

            if scope_by_owner(Contact.objects.all(), request.user).filter(wa_id=wa_id).exists():
                skipped.append(wa_id)
                continue

            crm = Contact.objects.create(
                owner=get_tenant_owner(request.user),
                name=wa_contact.name or wa_contact.phone,
                phone=wa_contact.phone,
                wa_id=wa_id,
                status='Active',
                source='whatsapp',
            )
            wa_contact.crm_contact = crm
            wa_contact.is_saved = True
            wa_contact.save(update_fields=['crm_contact', 'is_saved'])

            imported.append(ContactSerializer(crm).data)

        return Response({
            'imported': imported,
            'imported_count': len(imported),
            'skipped_count': len(skipped),
        }, status=status.HTTP_201_CREATED)


class CSVImportView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CONTACTS

    def post(self, request):
        csv_file = request.FILES.get('file')
        if not csv_file:
            return Response({'detail': 'No file provided.'}, status=status.HTTP_400_BAD_REQUEST)

        if not csv_file.name.lower().endswith('.csv'):
            return Response({'detail': 'Only CSV files are supported.'}, status=status.HTTP_400_BAD_REQUEST)

        success, result, status_code = process_csv_import(csv_file, request.user)
        
        if not success:
            return Response({'detail': result}, status=status_code)
            
        return Response(result, status=status_code)


# ─── Pipeline CRUD ─────────────────
class PipelineListCreateView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_PIPELINE

    def get(self, request):
        owner_id = get_tenant_owner(request.user).id
        cache_version = get_pipeline_cache_version(owner_id)
        cache_key = f"pipeline_list_{request.user.id}_{cache_version}"
        
        cached_data = cache.get(cache_key)
        if cached_data is not None:
            return Response(cached_data)

        pipelines = scope_by_owner(Pipeline.objects.all(), request.user)
        # Auto-create a default pipeline if user has none
        if not pipelines.exists():
            with transaction.atomic():
                default_pipeline = Pipeline.objects.create(
                    name='Default Pipeline',
                    description='Your main sales pipeline',
                    is_active=True,
                    owner=get_tenant_owner(request.user),
                )
                PipelineStage.objects.create(
                    pipeline=default_pipeline,
                    title='Incoming Leads',
                    order=1,
                    owner=get_tenant_owner(request.user),
                )
                pipelines = scope_by_owner(Pipeline.objects.all(), request.user)
        
        data = PipelineSerializer(pipelines, many=True).data
        cache.set(cache_key, data, timeout=3600)
        return Response(data)

    def post(self, request):
        serializer = PipelineSerializer(data=request.data)
        if serializer.is_valid():
            pipeline = serializer.save(owner=get_tenant_owner(request.user))
            # If this is the first pipeline, activate it automatically
            if Pipeline.objects.filter(owner=get_tenant_owner(request.user)).count() == 1:
                pipeline.is_active = True
                pipeline.save(update_fields=['is_active'])

            # Auto-create the default "Incoming Leads" stage
            PipelineStage.objects.create(
                pipeline=pipeline,
                title='Incoming Leads',
                order=1,
                owner=get_tenant_owner(request.user),
            )
            from .utils import increment_pipeline_cache_version
            increment_pipeline_cache_version(get_tenant_owner(request.user).id)
            return Response(PipelineSerializer(pipeline).data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class PipelineDetailView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_PIPELINE

    def get_object(self, pk, user):
        try:
            return scope_by_owner(Pipeline.objects.all(), user).get(pk=pk)
        except Pipeline.DoesNotExist:
            return None

    def get(self, request, pk):
        pipeline = self.get_object(pk, request.user)
        if not pipeline:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(PipelineSerializer(pipeline).data)

    def patch(self, request, pk):
        pipeline = self.get_object(pk, request.user)
        if not pipeline:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        # Prevent auto_create_deals on non-active pipelines
        data = request.data.copy()
        if data.get('auto_create_deals') and not pipeline.is_active:
            return Response(
                {'detail': 'auto_create_deals can only be enabled on the active pipeline. Activate it first.'},
                status=status.HTTP_400_BAD_REQUEST
            )
        serializer = PipelineSerializer(pipeline, data=data, partial=True)
        if serializer.is_valid():
            serializer.save()
            from .utils import increment_pipeline_cache_version
            increment_pipeline_cache_version(get_tenant_owner(request.user).id)
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, pk):
        pipeline = self.get_object(pk, request.user)
        if not pipeline:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        if pipeline.is_active:
            return Response(
                {'detail': 'Cannot delete the active pipeline. Activate another pipeline first.'},
                status=status.HTTP_400_BAD_REQUEST
            )
        pipeline.delete()
        from .utils import increment_pipeline_cache_version
        increment_pipeline_cache_version(get_tenant_owner(request.user).id)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PipelineActivateView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_PIPELINE

    def post(self, request, pk):
        try:
            pipeline = scope_by_owner(Pipeline.objects.all(), request.user).get(pk=pk)
        except Pipeline.DoesNotExist:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)

        with transaction.atomic():
            Pipeline.objects.filter(owner=get_tenant_owner(request.user), is_active=True).update(
                is_active=False, auto_create_deals=False
            )
            pipeline.is_active = True
            pipeline.save(update_fields=['is_active'])

        from .utils import increment_pipeline_cache_version
        increment_pipeline_cache_version(get_tenant_owner(request.user).id)
        return Response(PipelineSerializer(pipeline).data)


# ─── Stage APIs (scoped to pipeline) ──────

class PipelineStageListCreateView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_PIPELINE

    def _get_pipeline(self, pipeline_id, user):
        try:
            return scope_by_owner(Pipeline.objects.all(), user).get(pk=pipeline_id)
        except Pipeline.DoesNotExist:
            return None

    def get(self, request):
        pipeline_id_param = request.query_params.get('pipeline')
        
        owner_id = get_tenant_owner(request.user).id
        cache_version = get_pipeline_cache_version(owner_id)
        cache_key = f"pipeline_stages_{request.user.id}_{pipeline_id_param or 'default'}_{cache_version}"

        cached_data = cache.get(cache_key)
        if cached_data is not None:
            return Response(cached_data)

        if pipeline_id_param:
            pipeline = self._get_pipeline(pipeline_id_param, request.user)
            if not pipeline:
                return Response({'detail': 'Pipeline not found.'}, status=status.HTTP_404_NOT_FOUND)
            stages = scope_by_owner(PipelineStage.objects.filter(pipeline=pipeline), request.user)
        else:
            # Fallback: return stages of active pipeline
            pipeline = scope_by_owner(Pipeline.objects.filter(is_active=True), request.user).first()
            if not pipeline:
                return Response([], status=status.HTTP_200_OK)
            stages = scope_by_owner(PipelineStage.objects.filter(pipeline=pipeline), request.user)
            
        data = PipelineStageSerializer(stages, many=True).data
        cache.set(cache_key, data, timeout=3600)
        return Response(data)

    def post(self, request):
        pipeline_id = request.data.get('pipeline')
        if not pipeline_id:
            return Response({'detail': 'pipeline field is required.'}, status=status.HTTP_400_BAD_REQUEST)
        pipeline = self._get_pipeline(pipeline_id, request.user)
        if not pipeline:
            return Response({'detail': 'Pipeline not found.'}, status=status.HTTP_404_NOT_FOUND)

        serializer = PipelineStageSerializer(data=request.data)
        if serializer.is_valid():
            serializer.save(pipeline=pipeline, owner=get_tenant_owner(request.user))
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class PipelineStageDetailView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_PIPELINE

    def get_object(self, pk, user):
        try:
            return scope_by_owner(PipelineStage.objects.all(), user).get(pk=pk)
        except PipelineStage.DoesNotExist:
            return None

    def patch(self, request, pk):
        stage = self.get_object(pk, request.user)
        if not stage:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        old_is_confirmed = stage.is_confirmed
        serializer = PipelineStageSerializer(stage, data=request.data, partial=True)
        if serializer.is_valid():
            updated_stage = serializer.save()
            if 'is_confirmed' in request.data and old_is_confirmed != updated_stage.is_confirmed:
                owner = get_tenant_owner(request.user)
                pipeline = updated_stage.pipeline
                if pipeline:
                    deals = PipelineDeal.objects.filter(
                        stage__pipeline=pipeline,
                        owner=owner
                    ).select_related('stage', 'wa_contact', 'wa_contact__crm_contact', 'stage__pipeline')
                    for d in deals:
                        sync_deal_confirmation(d, target_stage=d.stage, owner=owner)
                else:
                    deals = PipelineDeal.objects.filter(stage=updated_stage, owner=owner).select_related('stage', 'wa_contact', 'wa_contact__crm_contact')
                    for d in deals:
                        sync_deal_confirmation(d, target_stage=d.stage, owner=owner)
                increment_pipeline_cache_version(owner.id)

            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, pk):
        stage = self.get_object(pk, request.user)
        if not stage:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)

        pipeline = stage.pipeline
        stage.delete()

        # Re-normalize orders of remaining stages: 1, 2, 3, ...
        remaining = list(
            scope_by_owner(PipelineStage.objects.filter(pipeline=pipeline), request.user).order_by('order')
        )
        for i, s in enumerate(remaining):
            new_order = i + 1
            if s.order != new_order:
                s.order = new_order
                s.save(update_fields=['order'])

        owner = get_tenant_owner(request.user)
        if pipeline:
            deals = PipelineDeal.objects.filter(
                stage__pipeline=pipeline,
                owner=owner
            ).select_related('stage', 'wa_contact', 'wa_contact__crm_contact', 'stage__pipeline')
            for d in deals:
                sync_deal_confirmation(d, target_stage=d.stage, owner=owner)
        increment_pipeline_cache_version(owner.id)

        serializer = PipelineStageSerializer(remaining, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


#  Stage Swap 
class PipelineStageSwapView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_PIPELINE

    def post(self, request):
        stage_a_id = request.data.get('stage_a')
        stage_b_id = request.data.get('stage_b')
        if not stage_a_id or not stage_b_id:
            return Response(
                {'detail': 'Both stage_a and stage_b are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            stage_a = scope_by_owner(PipelineStage.objects.all(), request.user).get(pk=stage_a_id)
            stage_b = scope_by_owner(PipelineStage.objects.all(), request.user).get(pk=stage_b_id)
        except PipelineStage.DoesNotExist:
            return Response({'detail': 'One or both stages not found.'}, status=status.HTTP_404_NOT_FOUND)

        if stage_a.pipeline_id != stage_b.pipeline_id:
            return Response(
                {'detail': 'Stages must belong to the same pipeline.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Atomic swap using a temp value to avoid unique-constraint conflicts
        with transaction.atomic():
            order_a, order_b = stage_a.order, stage_b.order
            stage_a.order = order_b
            stage_b.order = order_a
            stage_a.save(update_fields=['order'])
            stage_b.save(update_fields=['order'])

        owner = get_tenant_owner(request.user)
        if stage_a.pipeline:
            deals = PipelineDeal.objects.filter(
                stage__pipeline=stage_a.pipeline,
                owner=owner
            ).select_related('stage', 'wa_contact', 'wa_contact__crm_contact', 'stage__pipeline')
            for d in deals:
                sync_deal_confirmation(d, target_stage=d.stage, owner=owner)
        increment_pipeline_cache_version(owner.id)

        return Response({
            'stage_a': PipelineStageSerializer(stage_a).data,
            'stage_b': PipelineStageSerializer(stage_b).data,
        }, status=status.HTTP_200_OK)


# Deal APIs (scoped to pipeline)
class PipelineDealListCreateView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_PIPELINE

    def _get_pipeline(self, pipeline_id, user):
        try:
            return scope_by_owner(Pipeline.objects.all(), user).get(pk=pipeline_id)
        except Exception:
            return None

    def get(self, request):
        pipeline_id_param = request.query_params.get('pipeline')
        timeframe_param = request.query_params.get('timeframe')
        stage_id_param = request.query_params.get('stage')
        instance_id_param = request.query_params.get('instance')
        search_param = request.query_params.get('search', '').strip()
        is_paginated = request.query_params.get('paginate') == 'true' or 'page' in request.query_params
        cache_key = None

        # If not paginated and no search/stage/instance filter, we can use the existing pipeline deals cache
        if not is_paginated and not search_param and not stage_id_param and (not instance_id_param or instance_id_param == 'all'):
            owner_id = get_tenant_owner(request.user).id
            cache_version = get_pipeline_cache_version(owner_id)
            cache_key = f"pipeline_deals_v3_{request.user.id}_{pipeline_id_param or 'default'}_{timeframe_param or 'all'}_{cache_version}"

            cached_data = cache.get(cache_key)
            if cached_data is not None:
                return Response(cached_data)

        if pipeline_id_param:
            pipeline = self._get_pipeline(pipeline_id_param, request.user)
            if not pipeline:
                return Response({'detail': 'Pipeline not found.'}, status=status.HTTP_404_NOT_FOUND)
            deals = scope_by_owner(
                PipelineDeal.objects.select_related(
                    'wa_contact', 'wa_contact__crm_contact', 'wa_contact__location'
                ).prefetch_related(
                    'confirmed_booking_records',
                    'wa_contact__conversations',
                    'wa_contact__conversations__instance',
                    'wa_contact__conversations__assigned_agent',
                    'wa_contact__conversations__assigned_agent__department',
                    'wa_contact__conversations__assigned_agent__location',
                    'wa_contact__conversations__assigned_agents',
                    'wa_contact__conversations__assigned_agents__department',
                    'wa_contact__conversations__assigned_agents__location',
                ).filter(pipeline=pipeline),
                request.user
            )
        else:
            pipeline = scope_by_owner(Pipeline.objects.filter(is_active=True), request.user).first()
            if not pipeline:
                if is_paginated:
                    return Response({
                        'count': 0,
                        'total_pages': 1,
                        'current_page': 1,
                        'page_size': 10,
                        'next': None,
                        'previous': None,
                        'results': [],
                        'total_value': 0,
                        'confirmed_count': 0,
                    }, status=status.HTTP_200_OK)
                return Response([], status=status.HTTP_200_OK)
            deals = scope_by_owner(
                PipelineDeal.objects.select_related(
                    'wa_contact', 'wa_contact__crm_contact', 'wa_contact__location'
                ).prefetch_related(
                    'confirmed_booking_records',
                    'wa_contact__conversations',
                    'wa_contact__conversations__instance',
                    'wa_contact__conversations__assigned_agent',
                    'wa_contact__conversations__assigned_agent__department',
                    'wa_contact__conversations__assigned_agent__location',
                    'wa_contact__conversations__assigned_agents',
                    'wa_contact__conversations__assigned_agents__department',
                    'wa_contact__conversations__assigned_agents__location',
                ).filter(pipeline=pipeline),
                request.user
            )

        # Instance filter
        if instance_id_param and instance_id_param != 'all':
            deals = deals.filter(
                wa_contact__conversations__instance_id=instance_id_param
            ).distinct()

        # Search filter
        if search_param:
            deals = deals.filter(
                Q(name__icontains=search_param) |
                Q(manual_contact__icontains=search_param) |
                Q(wa_contact__name__icontains=search_param) |
                Q(wa_contact__phone__icontains=search_param) |
                Q(wa_contact__crm_contact__name__icontains=search_param) |
                Q(wa_contact__crm_contact__phone__icontains=search_param) |
                Q(wa_contact__conversations__assigned_agent__first_name__icontains=search_param) |
                Q(wa_contact__conversations__assigned_agent__last_name__icontains=search_param) |
                Q(wa_contact__conversations__assigned_agent__email__icontains=search_param) |
                Q(wa_contact__conversations__assigned_agent__department__name__icontains=search_param) |
                Q(wa_contact__conversations__assigned_agents__department__name__icontains=search_param) |
                Q(wa_contact__location__name__icontains=search_param) |
                Q(note__icontains=search_param)
            ).distinct()

        # Date range filter (start_date / end_date)
        start_date = request.query_params.get('start_date') or request.query_params.get('date_from')
        end_date = request.query_params.get('end_date') or request.query_params.get('date_to')
        if start_date:
            try:
                deals = deals.filter(created_at__date__gte=start_date)
            except Exception:
                pass
        if end_date:
            try:
                deals = deals.filter(created_at__date__lte=end_date)
            except Exception:
                pass

        # Timeframe filter 
        if not start_date and not end_date and timeframe_param and timeframe_param != 'all':
            now = timezone.now()
            today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
            if timeframe_param in ('daily', 'today'):
                deals = deals.filter(created_at__gte=today_start)
            elif timeframe_param == 'yesterday':
                yesterday_start = today_start - timedelta(days=1)
                deals = deals.filter(created_at__gte=yesterday_start, created_at__lt=today_start)
            elif timeframe_param in ('weekly', 'this_week'):
                deals = deals.filter(created_at__gte=today_start - timedelta(days=7))
            elif timeframe_param in ('monthly', 'this_month'):
                deals = deals.filter(created_at__gte=today_start - timedelta(days=30))

        deals = scope_deals_qs(deals, request.user)

        # Stage counts before filtering by a single stage
        stage_counts_qs = deals.values('stage_id').annotate(count=Count('id'), total_val=Sum('value'))
        stage_counts = {
            str(item['stage_id']): {
                'count': item['count'],
                'value': float(item['total_val'] or 0)
            }
            for item in stage_counts_qs if item['stage_id']
        }

        # Stage filter
        if stage_id_param and stage_id_param != 'all':
            deals = deals.filter(stage_id=stage_id_param)

        deals = deals.order_by('-created_at')

        if is_paginated:
            total_value = float(deals.aggregate(val=Sum('value'))['val'] or 0)
            confirmed_count = deals.filter(stage__is_confirmed=True).count()

            paginator = StandardPagination()
            paginated_deals = paginator.paginate_queryset(deals, request, view=self)
            data = PipelineDealSerializer(paginated_deals, many=True).data

            response = paginator.get_paginated_response(data)
            response.data['total_value'] = total_value
            response.data['confirmed_count'] = confirmed_count
            response.data['stage_counts'] = stage_counts
            response.data['current_page'] = paginator.page.number
            response.data['total_pages'] = paginator.page.paginator.num_pages
            response.data['page_size'] = paginator.get_page_size(request) or 10
            return response

        data = PipelineDealSerializer(deals, many=True).data
        if cache_key:
            cache.set(cache_key, data, timeout=3600)
        return Response(data)

    def post(self, request):
        data = request.data.copy()
        pipeline_id = data.get('pipeline')

        # Determine pipeline
        if pipeline_id:
            pipeline = self._get_pipeline(pipeline_id, request.user)
            if not pipeline:
                return Response({'detail': 'Pipeline not found.'}, status=status.HTTP_404_NOT_FOUND)
        else:
            pipeline = scope_by_owner(Pipeline.objects.filter(is_active=True), request.user).first()
            if not pipeline:
                return Response({'detail': 'No active pipeline found.'}, status=status.HTTP_400_BAD_REQUEST)

        data['pipeline'] = str(pipeline.id)

        # Default to first stage of the pipeline if not provided
        if not data.get('stage'):
            stage = pipeline.stages.order_by('order').first()
            if not stage:
                stage = PipelineStage.objects.create(
                    pipeline=pipeline, title='Incoming Leads', order=1, owner=get_tenant_owner(request.user)
                )
            data['stage'] = str(stage.id)

        assigned_agent_id = data.get('assigned_agent')
        if assigned_agent_id and not request.user.is_superuser:
            data.pop('assigned_agent', None)
            assigned_agent_id = None
        serializer = PipelineDealSerializer(data=data)
        if serializer.is_valid():
            deal = serializer.save(owner=get_tenant_owner(request.user), pipeline=pipeline)
            if assigned_agent_id:
                from django.contrib.auth import get_user_model
                User = get_user_model()
                agent = User.objects.filter(id=assigned_agent_id).first()
                if deal.wa_contact and agent:
                    for conv in deal.wa_contact.conversations.all():
                        conv.assigned_agent = agent
                        conv.save(update_fields=['assigned_agent'])
                        conv.assigned_agents.set([agent])
                if agent:
                    extra = dict(deal.extra_data or {})
                    extra['_assigned_user'] = {
                        'id': str(agent.id),
                        'name': f"{agent.first_name} {agent.last_name}".strip() or agent.username or agent.email,
                        'email': agent.email,
                        'role': agent.user_type.capitalize() if getattr(agent, 'user_type', None) else 'Agent',
                        'user_type': agent.user_type if getattr(agent, 'user_type', None) else 'agent',
                        'department_name': agent.department.name if getattr(agent, 'department', None) else None,
                        'department_id': str(agent.department_id) if getattr(agent, 'department_id', None) else None,
                        'location_name': agent.location.name if getattr(agent, 'location', None) else None,
                        'location_id': str(agent.location_id) if getattr(agent, 'location_id', None) else None,
                        'is_department': False,
                    }
                    deal.extra_data = extra
                    deal.save(update_fields=['extra_data'])
            sync_deal_confirmation(deal, target_stage=deal.stage, owner=get_tenant_owner(request.user))
            increment_pipeline_cache_version(get_tenant_owner(request.user).id)
            fresh_deal = scope_by_owner(
                PipelineDeal.objects.select_related('wa_contact', 'wa_contact__crm_contact').prefetch_related('confirmed_booking_records', 'wa_contact__conversations', 'wa_contact__conversations__assigned_agent'),
                request.user
            ).get(pk=deal.pk)
            return Response(PipelineDealSerializer(fresh_deal).data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class PipelineDealDetailView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_PIPELINE

    def get_object(self, pk, user):
        try:
            qs = PipelineDeal.objects.select_related('wa_contact', 'wa_contact__crm_contact').prefetch_related('confirmed_booking_records', 'wa_contact__conversations', 'wa_contact__conversations__assigned_agent', 'wa_contact__conversations__assigned_agents').all()
            return scope_deals_qs(qs, user).get(pk=pk)
        except PipelineDeal.DoesNotExist:
            return None

    def get(self, request, pk):
        deal = self.get_object(pk, request.user)
        if not deal:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        serializer = PipelineDealSerializer(deal)
        return Response(serializer.data)

    def patch(self, request, pk):
        deal = self.get_object(pk, request.user)
        if not deal:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)


        # ── Confirmed Booking Logic ───────────────────────────────────────────
        # When a deal is moved to a stage marked is_confirmed=True,
        # add / update record in the dedicated ConfirmedBooking table.
        old_stage_id = str(deal.stage_id or '')
        new_stage_id = request.data.get('stage')
        stage_changed = bool(new_stage_id and str(new_stage_id) != old_stage_id)
        mutable_data = request.data.copy()

        has_assigned_agent = 'assigned_agent' in mutable_data
        if has_assigned_agent and not request.user.is_superuser:
            return Response(
                {'detail': 'Only administrators / superusers are permitted to assign deals.'},
                status=status.HTTP_403_FORBIDDEN
            )
        assigned_agent_id = mutable_data.pop('assigned_agent', None)
        if isinstance(assigned_agent_id, list) and assigned_agent_id:
            assigned_agent_id = assigned_agent_id[0]
        if assigned_agent_id in ('', 'null', None):
            assigned_agent_id = None

        if 'manual_contact' in mutable_data and mutable_data['manual_contact'] is None:
            mutable_data['manual_contact'] = ''
        if 'note' in mutable_data and mutable_data['note'] is None:
            mutable_data['note'] = ''
        if 'wa_contact' in mutable_data and mutable_data['wa_contact'] in ('', 'null', None):
            mutable_data['wa_contact'] = None
            
        serializer = PipelineDealSerializer(deal, data=mutable_data, partial=True)
        if serializer.is_valid():
            updated_deal = serializer.save()
            owner = get_tenant_owner(request.user)

            if has_assigned_agent:
                User = get_user_model()
                agent = User.objects.filter(id=assigned_agent_id).first() if assigned_agent_id else None

                if updated_deal.wa_contact:
                    for conv in updated_deal.wa_contact.conversations.all():
                        conv.assigned_agent = agent
                        conv.save(update_fields=['assigned_agent'])
                        if agent:
                            conv.assigned_agents.set([agent])
                        else:
                            conv.assigned_agents.clear()

                extra = dict(updated_deal.extra_data or {})
                if agent:
                    extra['_assigned_user'] = {
                        'id': str(agent.id),
                        'name': f"{agent.first_name} {agent.last_name}".strip() or agent.username or agent.email,
                        'email': agent.email,
                        'role': agent.user_type.capitalize() if getattr(agent, 'user_type', None) else 'Agent',
                        'user_type': agent.user_type if getattr(agent, 'user_type', None) else 'agent',
                        'department_name': agent.department.name if getattr(agent, 'department', None) else None,
                        'department_id': str(agent.department_id) if getattr(agent, 'department_id', None) else None,
                        'location_name': agent.location.name if getattr(agent, 'location', None) else None,
                        'location_id': str(agent.location_id) if getattr(agent, 'location_id', None) else None,
                        'is_department': False,
                    }
                else:
                    extra.pop('_assigned_user', None)
                updated_deal.extra_data = extra
                updated_deal.save(update_fields=['extra_data'])

            # Keep pipeline consistent with stage if stage changed across pipelines
            if updated_deal.stage and updated_deal.stage.pipeline_id and updated_deal.pipeline_id != updated_deal.stage.pipeline_id:
                updated_deal.pipeline = updated_deal.stage.pipeline
                updated_deal.save(update_fields=['pipeline'])

            if stage_changed:
                sync_deal_confirmation(updated_deal, target_stage=updated_deal.stage, owner=owner)
            else:
                # If stage didn't change, keep existing ConfirmedBooking snapshot updated
                if updated_deal.stage and updated_deal.stage.is_confirmed:
                    ConfirmedBooking.objects.filter(deal=updated_deal).update(
                        deal_name=updated_deal.name,
                        value=updated_deal.value or 0.00,
                        note=updated_deal.note or '',
                        extra_data=updated_deal.extra_data or {},
                    )
                else:
                    ConfirmedBooking.objects.filter(deal=updated_deal).delete()

            # Bust cache
            increment_pipeline_cache_version(owner.id)

            # Re-fetch deal with fresh relations so serializer does not return stale prefetched booking records
            fresh_deal = self.get_object(updated_deal.pk, request.user)
            return Response(PipelineDealSerializer(fresh_deal).data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, pk):
        deal = self.get_object(pk, request.user)
        if not deal:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        deal.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


# Confirmed Bookings 
class ConfirmedBookingsView(APIView):
   
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CONFIRMED_BOOKINGS

    def get(self, request):
        pipeline_param = request.query_params.get('pipeline')
        instance_id_param = request.query_params.get('instance')
        search_param = request.query_params.get('search', '').strip()
        note_param = request.query_params.get('note', '').strip()
        extra_filters_param = request.query_params.get('extra_filters')
        is_paginated = request.query_params.get('paginate') == 'true' or 'page' in request.query_params

        bookings = scope_confirmed_bookings_qs(
            ConfirmedBooking.objects.select_related(
                'pipeline', 'stage', 'deal', 'contact'
            ).prefetch_related(
                'deal__wa_contact__conversations__instance',
                'contact__wa_contact__conversations__instance'
            ).all(),
            request.user
        )

        if instance_id_param and instance_id_param != 'all':
            bookings = bookings.filter(
                Q(deal__wa_contact__conversations__instance_id=instance_id_param) |
                Q(contact__wa_contact__conversations__instance_id=instance_id_param)
            ).distinct()

        if pipeline_param and pipeline_param != 'all':
            is_uuid = False
            try:
                import uuid
                uuid.UUID(str(pipeline_param))
                is_uuid = True
            except (ValueError, TypeError, AttributeError):
                is_uuid = False

            if is_uuid:
                bookings = bookings.filter(
                    Q(pipeline_id=pipeline_param) |
                    Q(pipeline__name=pipeline_param) |
                    Q(pipeline_name=pipeline_param)
                )
            else:
                bookings = bookings.filter(
                    Q(pipeline__name=pipeline_param) |
                    Q(pipeline_name=pipeline_param)
                )

        if search_param:
            bookings = bookings.filter(
                Q(deal_name__icontains=search_param) |
                Q(contact_name__icontains=search_param) |
                Q(contact_phone__icontains=search_param) |
                Q(stage_title__icontains=search_param) |
                Q(pipeline_name__icontains=search_param) |
                Q(note__icontains=search_param)
            )

        if note_param:
            bookings = bookings.filter(note__icontains=note_param)

        # Dynamic extra field filters (and Notes filter)
        if extra_filters_param:
            try:
                import json
                extra_filters = json.loads(extra_filters_param)
                if isinstance(extra_filters, list) and len(extra_filters) > 0:
                    matching_ids = []
                    for b_id, b_extra, b_note in bookings.values_list('id', 'extra_data', 'note'):
                        extra = b_extra if isinstance(b_extra, dict) else {}
                        match = True
                        for f in extra_filters:
                            key = f.get('key')
                            if not key:
                                continue
                            f_type = f.get('type', 'text')

                            # Note / Notes field filtering
                            if key in ('note', 'notes'):
                                val = str(f.get('value') or '').strip().lower()
                                if val and val not in (b_note or '').lower():
                                    match = False
                                    break
                                continue

                            raw_val = extra.get(key)

                            if f_type == 'date':
                                d_from = str(f.get('dateFrom') or '').strip()
                                d_to = str(f.get('dateTo') or '').strip()
                                if not d_from and not d_to:
                                    continue
                                if not raw_val:
                                    match = False
                                    break
                                raw_str = str(raw_val).strip()
                                raw_date = raw_str[:10] if len(raw_str) >= 10 else raw_str
                                if d_from and raw_date < d_from:
                                    match = False
                                    break
                                if d_to and raw_date > d_to:
                                    match = False
                                    break

                            elif f_type == 'number':
                                num_min_str = f.get('numMin')
                                num_max_str = f.get('numMax')
                                has_min = num_min_str is not None and str(num_min_str).strip() != ''
                                has_max = num_max_str is not None and str(num_max_str).strip() != ''
                                if not has_min and not has_max:
                                    continue
                                if raw_val is None or str(raw_val).strip() == '':
                                    match = False
                                    break
                                try:
                                    num_val = float(raw_val)
                                    if has_min and num_val < float(num_min_str):
                                        match = False
                                        break
                                    if has_max and num_val > float(num_max_str):
                                        match = False
                                        break
                                except (ValueError, TypeError):
                                    match = False
                                    break

                            else: # text or select
                                val = str(f.get('value') or '').strip().lower()
                                if not val:
                                    continue
                                if raw_val is None:
                                    match = False
                                    break
                                if isinstance(raw_val, dict):
                                    str_val = str(raw_val.get('name') or raw_val.get('label') or raw_val.get('title') or '').lower()
                                else:
                                    str_val = str(raw_val).lower()
                                if val not in str_val:
                                    match = False
                                    break

                        if match:
                            matching_ids.append(b_id)

                    bookings = bookings.filter(id__in=matching_ids)
            except Exception as e:
                import logging
                logging.getLogger(__name__).warning(f"[ConfirmedBookingsView] Failed to parse extra_filters: {e}")

        bookings = bookings.order_by('-confirmed_at', '-created_at')

        if is_paginated:
            total_value = float(bookings.aggregate(val=Sum('value'))['val'] or 0)
            paginator = StandardPagination()
            paginated_bookings = paginator.paginate_queryset(bookings, request, view=self)
            serializer = ConfirmedBookingSerializer(paginated_bookings, many=True)
            response = paginator.get_paginated_response(serializer.data)
            response.data['total_value'] = total_value
            response.data['current_page'] = paginator.page.number
            response.data['total_pages'] = paginator.page.paginator.num_pages
            response.data['page_size'] = paginator.get_page_size(request) or 10
            return response

        serializer = ConfirmedBookingSerializer(bookings, many=True)
        return Response(serializer.data)


class ConfirmedBookingDetailView(APIView):

    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CONFIRMED_BOOKINGS

    def get(self, request, pk):
        try:
            booking = scope_confirmed_bookings_qs(
                ConfirmedBooking.objects.select_related(
                    'pipeline', 'stage', 'deal', 'contact'
                ).all(),
                request.user
            ).get(pk=pk)
        except ConfirmedBooking.DoesNotExist:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)

        return Response(ConfirmedBookingSerializer(booking).data)

    def patch(self, request, pk):
        try:
            booking = scope_confirmed_bookings_qs(
                ConfirmedBooking.objects.all(), request.user
            ).get(pk=pk)
        except ConfirmedBooking.DoesNotExist:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)

        update_fields = ['updated_at']
        deal_updates = {}

        if 'name' in request.data or 'deal_name' in request.data:
            name_val = request.data.get('name') if 'name' in request.data else request.data.get('deal_name')
            if name_val is not None:
                booking.deal_name = str(name_val).strip()
                update_fields.append('deal_name')
                deal_updates['name'] = booking.deal_name

        if 'value' in request.data:
            try:
                booking.value = float(request.data['value'])
                update_fields.append('value')
                deal_updates['value'] = booking.value
            except (ValueError, TypeError):
                pass

        if 'contact_name' in request.data:
            booking.contact_name = str(request.data.get('contact_name') or '').strip()
            update_fields.append('contact_name')
            if not booking.contact_id:
                deal_updates['manual_contact'] = booking.contact_name

        if 'contact_phone' in request.data:
            booking.contact_phone = str(request.data.get('contact_phone') or '').strip()
            update_fields.append('contact_phone')

        if 'note' in request.data:
            booking.note = request.data.get('note') or ''
            update_fields.append('note')
            deal_updates['note'] = booking.note

        if 'extra_data' in request.data:
            extra_data_val = request.data.get('extra_data')
            if isinstance(extra_data_val, dict):
                booking.extra_data = extra_data_val
                update_fields.append('extra_data')
                deal_updates['extra_data'] = booking.extra_data

        booking.save(update_fields=list(set(update_fields)))

        if booking.deal_id and deal_updates:
            PipelineDeal.objects.filter(pk=booking.deal_id).update(**deal_updates)
            if 'extra_data' in deal_updates:
                try:
                    from apps.notifications.services import sync_deal_reminders
                    deal_obj = PipelineDeal.objects.filter(pk=booking.deal_id).first()
                    if deal_obj:
                        sync_deal_reminders(deal_obj)
                except Exception:
                    pass

        owner = get_tenant_owner(request.user)
        increment_pipeline_cache_version(owner.id)

        return Response(ConfirmedBookingSerializer(booking).data)

    def delete(self, request, pk):
        try:
            booking = scope_confirmed_bookings_qs(
                ConfirmedBooking.objects.all(), request.user
            ).get(pk=pk)
        except ConfirmedBooking.DoesNotExist:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)

        booking.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
