import os
import uuid
import json
import logging
from datetime import datetime, timezone

from django.conf import settings
from django.contrib.auth import get_user_model
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone as django_tz
from django.db.models import Case, IntegerField, OuterRef, Q, Subquery, Value, When
from django.core.files.storage import default_storage
from .storage_backends import get_whatsapp_storage

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated, AllowAny
from apps.core.permissions import RequirePermission, Permission
from apps.core.scoping import scope_by_location, scope_by_owner
from apps.messaging.scope import scope_conversations_qs, scope_contacts_qs
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.pagination import LimitOffsetPagination

from apps.whatsapp.models import WhatsappInstance
from .models import Contact, Conversation, Message, CustomMessage, MediaLibraryItem, PropertyShareConfig
from .serializers import (
    ContactSerializer,
    ConversationListSerializer,
    ConversationDetailSerializer,
    ConversationUpdateSerializer,
    MessageSerializer,
    SendMessageSerializer,
    CustomMessageSerializer,
    MediaLibraryItemSerializer,
    PropertyShareConfigSerializer,
    InitialShareSerializer,
)

from .utils import (
    broadcast_new_message, 
    broadcast_delete_message, 
    send_whatsapp_message, 
    send_and_save_message,
    send_and_save_interactive_buttons,
    broadcast_conversation_update, 
    save_whatsapp_media
)
from .tasks import compress_chat_video

from apps.ai.models import AIAgentSettings
from .utils import update_contact_whatsapp_profile

from apps.automation.models import FlowExecution, ExecutionStatus
from apps.automation.serializers import FlowExecutionSerializer
from apps.core.scoping import scope_by_owner
from apps.core.scoping import get_tenant_owner



logger = logging.getLogger(__name__)


#  Contact ViewSet 
class ContactViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CONTACTS
    serializer_class   = ContactSerializer

    def get_queryset(self):
        qs = Contact.objects.all()
        qs = scope_contacts_qs(qs, self.request.user)


        is_saved = self.request.query_params.get('is_saved')
        search   = self.request.query_params.get('search')
        if is_saved is not None:
            qs = qs.filter(is_saved=is_saved.lower() == 'true')
        if search:
            qs = qs.filter(
                name__icontains=search
            ) | qs.filter(
                phone__icontains=search
            ) | qs.filter(
                wa_id__icontains=search
            )
        return qs.distinct().order_by('-created_at')

    @action(detail=True, methods=['post'], url_path='save')
    def save_contact(self, request, pk=None):
        contact = self.get_object()
        name = request.data.get('name', contact.name)
        tags = request.data.get('tags', contact.tags)
        source = request.data.get('source', 'manual')

        contact.is_saved = True
        contact.name = name
        contact.tags = tags
        contact.source = source
        contact.save(update_fields=['is_saved', 'name', 'tags', 'source', 'updated_at'])
        return Response(ContactSerializer(contact).data)


#  Conversation APIViews
class ConversationListAPIView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CHATS

    def get(self, request):
        qs = Conversation.objects.select_related(
            'contact', 'contact__crm_contact', 'instance', 'assigned_agent'
        ).prefetch_related(
            'assigned_agents',
            'contact__pipeline_deals__stage',
            'contact__pipeline_deals__pipeline',
        )

        # owner and location isolation 
        qs = scope_conversations_qs(qs, request.user)

        status_filter = request.query_params.get('status')
        instance_id   = request.query_params.get('instance')
        stage_filter  = (request.query_params.get('stage') or '').strip()
        search        = (request.query_params.get('search') or '').strip()
        assigned      = request.query_params.get('assigned')  # 'mine' | 'unassigned' | 'all' | <user_id>
        agent_id      = request.query_params.get('agent_id') or request.query_params.get('user_id')

        if status_filter and status_filter != 'all':
            qs = qs.filter(status=status_filter)
        if instance_id and instance_id != 'all':
            qs = qs.filter(instance_id=instance_id)
        if stage_filter and stage_filter.lower() != 'all':
            from apps.contacts.models import PipelineDeal
            active_deal_qs = (
                PipelineDeal.objects
                .filter(wa_contact_id=OuterRef('contact_id'))
                .annotate(
                    is_active_pipe=Case(
                        When(pipeline__is_active=True, then=Value(1)),
                        default=Value(0),
                        output_field=IntegerField(),
                    )
                )
                .order_by('-is_active_pipe', '-created_at')
            )
            qs = qs.annotate(
                _active_stage_title=Subquery(active_deal_qs.values('stage__title')[:1]),
                _active_stage_id=Subquery(active_deal_qs.values('stage_id')[:1]),
            )
            try:
                stage_uuid = uuid.UUID(stage_filter)
                qs = qs.filter(_active_stage_id=stage_uuid)
            except (ValueError, TypeError):
                qs = qs.filter(_active_stage_title__iexact=stage_filter)
        if search:
            qs = qs.filter(
                Q(contact__name__icontains=search)
                | Q(contact__crm_contact__name__icontains=search)
                | Q(contact__phone__icontains=search)
            )
        if agent_id:
            qs = qs.filter(Q(assigned_agent_id=agent_id) | Q(assigned_agents__id=agent_id)).distinct()
        elif assigned == 'mine':
            qs = qs.filter(Q(assigned_agent=request.user) | Q(assigned_agents=request.user)).distinct()
        elif assigned == 'unassigned':
            qs = qs.filter(assigned_agent__isnull=True, assigned_agents__isnull=True).distinct()
        elif assigned and assigned not in ('all', ''):
            qs = qs.filter(Q(assigned_agent_id=assigned) | Q(assigned_agents__id=assigned)).distinct()

        qs = qs.order_by('-last_message_at')
        
        paginator = LimitOffsetPagination()
        if not request.query_params.get('limit'):
            paginator.default_limit = 30
            
        paginated_qs = paginator.paginate_queryset(qs, request, view=self)
        serializer = ConversationListSerializer(paginated_qs, many=True)
        return paginator.get_paginated_response(serializer.data)


class ConversationDetailAPIView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CHATS

    def get(self, request, pk):
        qs = Conversation.objects.select_related(
            'contact', 'contact__crm_contact', 'instance', 'assigned_agent'
        ).prefetch_related('assigned_agents')

        # owner and location isolation
        qs = scope_conversations_qs(qs, request.user)
        
        conv = get_object_or_404(qs, pk=pk)
        serializer = ConversationDetailSerializer(conv)
        return Response(serializer.data)

    def patch(self, request, pk):
        qs = Conversation.objects.select_related('contact', 'contact__crm_contact', 'instance', 'assigned_agent').prefetch_related('assigned_agents')
        qs = scope_conversations_qs(qs, request.user)
        conv = get_object_or_404(qs, pk=pk)

        # Only superusers are allowed to assign, reassign, or unassign conversations
        is_assignment_change = (
            'department_id' in request.data or
            'department_role' in request.data or
            'department_roles' in request.data or
            'assigned_agent' in request.data or
            'assigned_agents' in request.data
        )
        if is_assignment_change and not request.user.is_superuser:
            return Response(
                {'detail': 'Only administrators / superusers are permitted to assign conversations.'},
                status=status.HTTP_403_FORBIDDEN
            )

        # 1. Handle Department assignment (or Department + Multiple Roles)
        if 'department_id' in request.data:
            dept_id = request.data.get('department_id')
            if not dept_id:
                conv.assigned_agent = None
                conv.save(update_fields=['assigned_agent'])
                conv.assigned_agents.clear()
                try:
                    broadcast_conversation_update(conv)
                except Exception:
                    pass
                return Response(ConversationListSerializer(conv).data)

            roles = request.data.get('department_roles')
            if not roles and request.data.get('department_role'):
                roles = [request.data.get('department_role')]
            if isinstance(roles, str):
                roles = [roles]
            roles = [r for r in (roles or []) if r]

            User = get_user_model()
            dept_users_qs = User.objects.filter(department_id=dept_id, is_active=True)
            dept_users_qs = scope_by_owner(dept_users_qs, request.user, owner_field='owner')
            if roles:
                dept_users_qs = dept_users_qs.filter(user_type__in=roles)

            if not request.user.is_superuser:
                location_id = getattr(request.user, 'location_id', None)
                if location_id:
                    dept_users_qs = dept_users_qs.filter(location_id=location_id)

            matching_users = list(dept_users_qs)
            if not matching_users:
                return Response(
                    {'department_id': 'No active agents found matching this department/role filter.'},
                    status=status.HTTP_400_BAD_REQUEST
                )

            conv.assigned_agent = None
            conv.save(update_fields=['assigned_agent'])
            conv.assigned_agents.set(matching_users)

            try:
                broadcast_conversation_update(conv)
            except Exception:
                pass

            return Response(ConversationListSerializer(conv).data)

        # 2. Handle Single Agent assignment / unassignment
        assigned_agent_id = request.data.get('assigned_agent')
        if assigned_agent_id:
            User = get_user_model()
            # Must belong to the same tenant owner
            agent_qs = scope_by_owner(
                User.objects.filter(is_active=True),
                request.user,
                owner_field='owner'
            )
            try:
                agent = agent_qs.get(pk=assigned_agent_id)
            except User.DoesNotExist:
                return Response(
                    {'assigned_agent': 'Agent not found or not in your team.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            # Location check: agent must match the contact's location
            # Superusers (owners) bypass this check to allow cross-location assignment
            if not request.user.is_superuser:
                contact_location_id = conv.contact.location_id if conv.contact else None
                if contact_location_id and agent.location_id != contact_location_id:
                    return Response(
                        {'assigned_agent': 'Agent is not assigned to the same location as this contact.'},
                        status=status.HTTP_400_BAD_REQUEST
                    )

        serializer = ConversationUpdateSerializer(conv, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        updated_conv = serializer.save()

        # If a single agent is explicitly assigned or unassigned, clear any multi-agent department assignment
        if 'assigned_agent' in request.data:
            updated_conv.assigned_agents.clear()

        # Broadcast real-time update so other connected clients reflect assignment change
        try:
            broadcast_conversation_update(updated_conv)
        except Exception:
            pass  

        return Response(ConversationListSerializer(updated_conv).data)

    def delete(self, request, pk):
        conv = get_object_or_404(Conversation, pk=pk)
        
        # Cleanup local media files if they exist
        storage = get_whatsapp_storage()
        for msg in conv.messages.exclude(storage_path__exact='').exclude(storage_path__isnull=True):
            try:
                if storage.exists(msg.storage_path):
                    storage.delete(msg.storage_path)
            except Exception as e:
                logging.getLogger(__name__).error(f"Failed to delete media file {msg.storage_path}: {str(e)}")
                
        conv.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class AssignableAgentsAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        User = get_user_model()
        owner = get_tenant_owner(request.user)

        # 1: Scope to same tenant — include owner and all active team members
        qs = User.objects.filter(is_active=True).filter(
            Q(id=owner.id) | Q(owner=owner)
        ).select_related('location', 'department')

        # 2: Location scoping
        if not request.user.is_superuser:
            location_id = getattr(request.user, 'location_id', None)
            if location_id:
                qs = qs.filter(Q(location_id=location_id) | Q(location__isnull=True))
        else:
            location_param = request.query_params.get('location')
            if location_param:
                qs = qs.filter(location_id=location_param)

        qs = qs.order_by('first_name', 'last_name', 'email')
        data = [
            {
                'id': str(u.id),
                'name': u.get_full_name().strip() or u.email,
                'email': u.email,
                'user_type': u.user_type,
                'location_id': str(u.location_id) if u.location_id else None,
                'location_name': u.location.name if u.location else None,
                'department_id': str(u.department_id) if u.department_id else None,
                'department_name': u.department.name if u.department else None,
            }
            for u in qs
        ]
        return Response(data)


class ConversationMessagesAPIView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CHATS

    def get(self, request, pk):
        qs = Conversation.objects.all()

        # owner and location isolation
        qs = scope_conversations_qs(qs, request.user)
        
        conv = get_object_or_404(qs, pk=pk)
        
        messages_qs = conv.messages.select_related(
            'sent_by',
            'replied_to',
            'replied_to__sent_by',
            'replied_to__conversation__contact__crm_contact'
        ).order_by('-timestamp')
        
        paginator = LimitOffsetPagination()
        # Default limit if not provided
        if not request.query_params.get('limit'):
            paginator.default_limit = 50
            
        paginated_messages = paginator.paginate_queryset(messages_qs, request, view=self)
        serializer = MessageSerializer(paginated_messages, many=True)
        return paginator.get_paginated_response(serializer.data)



## Active flows
class GlobalActiveFlowsAPIView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_AUTOMATIONS

    def get(self, request):
        executions = FlowExecution.objects.filter(
            flow__owner=request.user,
            status__in=[ExecutionStatus.RUNNING, ExecutionStatus.WAITING]
        ).select_related('flow', 'current_node', 'contact')
        
        serializer = FlowExecutionSerializer(executions, many=True)
        return Response(serializer.data)


class GlobalCancelFlowAPIView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_AUTOMATIONS

    def post(self, request, exec_id):
        execution = get_object_or_404(FlowExecution, id=exec_id, flow__owner=request.user)
        if execution.status in [ExecutionStatus.RUNNING, ExecutionStatus.WAITING]:
            execution.fail("Cancelled by user")
        return Response({"status": "cancelled"})


class GlobalCancelAllFlowsAPIView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_AUTOMATIONS

    def post(self, request):
        count = FlowExecution.objects.filter(
            flow__owner=request.user,
            status__in=[ExecutionStatus.RUNNING, ExecutionStatus.WAITING]
        ).update(status=ExecutionStatus.CANCELLED)
        return Response({"status": "cancelled", "count": count})



class ConversationSendMessageAPIView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CHATS

    def post(self, request, pk):
        qs = scope_conversations_qs(Conversation.objects.all(), request.user)
        conv = get_object_or_404(qs, pk=pk)
        serializer = SendMessageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        body = serializer.validated_data.get('body', '')
        msg_type = serializer.validated_data.get('msg_type', 'text')
        media_url = serializer.validated_data.get('media_url', '')
        related_room_uuid = serializer.validated_data.get('related_room_uuid', '')
        template_name = serializer.validated_data.get('template_name', '')
        template_language = serializer.validated_data.get('template_language', 'en')
        
        reply_to_message_id = serializer.validated_data.get('reply_to_message_id')
        replied_to_obj = None
        reply_to_wa_id = ""
        if reply_to_message_id:
            replied_to_obj = Message.objects.filter(id=reply_to_message_id).first()
            if replied_to_obj and replied_to_obj.wa_message_id:
                reply_to_wa_id = replied_to_obj.wa_message_id
                
        storage_path = serializer.validated_data.get('storage_path', '')

        original_media_url = media_url
        # Process external media URLs (download, convert webp, save locally)
        if media_url and not storage_path:
            from apps.messaging.utils import process_external_media_url
            media_url, storage_path = process_external_media_url(media_url, msg_type, phone=conv.contact.phone)

        filename = ""
        if storage_path:
            filename = os.path.basename(storage_path)
            
        # Meta Graph API Call — video upload goes to Celery for compression first
        if msg_type == 'video' and storage_path and getattr(settings, 'CELERY_ENABLED', True):
            msg = Message.objects.create(
                conversation=conv,
                direction='outbound',
                msg_type=msg_type,
                body=body,
                media_url=media_url,
                storage_path=storage_path,
                related_room_uuid=related_room_uuid if related_room_uuid else None,
                replied_to=replied_to_obj,
                sent_by=request.user,
                status='pending',
                timestamp=django_tz.now(),
                raw_data={"original_url": original_media_url} if original_media_url else None,
            )
            compress_chat_video.delay(msg.id)
            conv.last_message_at = msg.timestamp
            conv.save(update_fields=['last_message_at'])
            broadcast_new_message(conv, msg)
        elif msg_type == 'interactive':
            interactive_options = serializer.validated_data.get('interactive_options', [])

            header_image_url = serializer.validated_data.get('header_image_url', '') or media_url
            # WhatsApp does not support .webp in interactive card headers — strip it
            # so the card is sent cleanly without a broken/missing header image
            if header_image_url and header_image_url.lower().endswith('.webp'):
                header_image_url = ''

            footer_text = serializer.validated_data.get('footer_text', '')
            share_context = serializer.validated_data.get('share_context') or {}
            msg = send_and_save_interactive_buttons(
                conv,
                body_text=body,
                options=interactive_options,
                header_image_url=header_image_url,
                footer_text=footer_text,
                sent_by=request.user,
                related_room_uuid=related_room_uuid or None,
            )
            # Persist share context (filters + selected fields) so webhook handlers
            # can hydrate "More Details" / "Next" responses with the right data.
            if share_context:
                from django.core.cache import cache as _cache
                queue = share_context.get("queue") or []
                rooms_map = share_context.get("rooms_map") or {}
                if related_room_uuid:
                    _cache.set(
                        f"share_ctx:{conv.id}:{related_room_uuid}",
                        share_context,
                        timeout=86400,  
                    )
                    if share_context.get("room_data"):
                        _cache.set(f"share_ctx_room_{related_room_uuid}", share_context["room_data"], timeout=86400)

                for r_uuid, r_data in rooms_map.items():
                    r_ctx = {**share_context, "room_uuid": r_uuid, "room_data": r_data}
                    _cache.set(f"share_ctx:{conv.id}:{r_uuid}", r_ctx, timeout=86400)
                    _cache.set(f"share_ctx_room_{r_uuid}", r_data, timeout=86400)

                _cache.set(
                    f"share_ctx:{conv.id}:latest",
                    share_context,
                    timeout=86400,
                )
                # Resets the conversation's active Next queue to the newly shared search results
                _cache.set(
                    f"share_ctx:{conv.id}:queue",
                    queue,
                    timeout=86400,
                )
        else:
            msg = send_and_save_message(
                conv,
                msg_type=msg_type,
                body=body,
                media_url=media_url,
                storage_path=storage_path,
                reply_to_wa_id=reply_to_wa_id,
                replied_to=replied_to_obj,
                filename=filename,
                template_name=template_name,
                template_language=template_language,
                sent_by=request.user,
                related_room_uuid=related_room_uuid,
                raw_data={"original_url": original_media_url} if original_media_url else None,
            )

        return Response(MessageSerializer(msg).data, status=status.HTTP_201_CREATED)


class StartConversationAPIView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CHATS

    def post(self, request):
        phone = request.data.get('phone')
        instance_id = request.data.get('instance_id')
        template_name = request.data.get('template_name', '')
        template_language = request.data.get('template_language', 'en')
        body = request.data.get('body', '')

        name = request.data.get('name', '')
        save_contact = request.data.get('save_contact', False)

        if not phone or not instance_id or not template_name:
            return Response({"error": "Phone, instance_id, and template_name are required."}, status=status.HTTP_400_BAD_REQUEST)

        # Get the instance
        instance = get_object_or_404(WhatsappInstance, id=instance_id)

        # Clean the phone number (remove + if present for WA ID)
        wa_id = phone.replace('+', '').replace(' ', '')
        phone_with_plus = f"+{wa_id}"

        contact, created_contact = Contact.objects.get_or_create(
            wa_id=wa_id,
            defaults={
                'phone': phone_with_plus,
                'is_saved': False,
                'source': 'outbound',
                'name': name if name else '',
            }
        )
        
        # If the user  wants to save
        if save_contact:
            contact.is_saved = True
            if name:
                contact.name = name
            contact.save(update_fields=['is_saved', 'name', 'updated_at'])
            
            # Add to CRM Contacts
            from apps.contacts.models import Contact as CRMContact
            crm_contact, _ = CRMContact.objects.get_or_create(
                phone=phone_with_plus,
                owner=request.user,
                defaults={
                    'name': name or phone_with_plus,
                    'wa_id': wa_id,
                }
            )
            # Link them if not linked
            if not contact.crm_contact:
                contact.crm_contact = crm_contact
                contact.save(update_fields=['crm_contact'])

        # Get or Create Conversation
        conv, created = Conversation.objects.get_or_create(
            contact=contact,
            instance=instance,
            status__in=['open', 'pending'],
            defaults={'status': 'open'}
        )
        if not created and conv.status == 'resolved':
            conv.status = 'open'
            conv.save(update_fields=['status'])

        #  Send the template via Meta Cloud API
        msg = send_and_save_message(
            conv,
            msg_type='template',
            body=body,
            template_name=template_name,
            template_language=template_language,
            sent_by=request.user,
        )

        # Broadcast to UI
        if created:
            broadcast_conversation_update(conv)

        return Response({
            "conversation": ConversationListSerializer(conv).data,
            "message": MessageSerializer(msg).data
        }, status=status.HTTP_201_CREATED)


class ConversationMarkReadAPIView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CHATS

    def post(self, request, pk):
        """Reset unread_count to 0 when agent opens the conversation."""
        qs = scope_conversations_qs(Conversation.objects.all(), request.user)
        conv = get_object_or_404(qs, pk=pk)
        conv.unread_count = 0
        conv.save(update_fields=['unread_count'])
        return Response({'status': 'ok', 'unread_count': 0})


class MediaUploadAPIView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_MEDIA

    def post(self, request):
        file_obj = request.FILES.get('file')
        if not file_obj:
            return Response({"detail": "No file provided."}, status=status.HTTP_400_BAD_REQUEST)
        
        if file_obj.size == 0:
            return Response({"detail": "File cannot be empty."}, status=status.HTTP_400_BAD_REQUEST)
            
        MAX_SIZE = {
            "image": 16 * 1024 * 1024, 
            "audio": 16 * 1024 * 1024,
            "video": 16 * 1024 * 1024,
            "document": 100 * 1024 * 1024,
        }
        
        # We'll re-check true mime via magic inside utils
        req_type = 'document'
        if file_obj.content_type.startswith('image/'): req_type = 'image'
        elif file_obj.content_type.startswith('audio/'): req_type = 'audio'
        elif file_obj.content_type.startswith('video/'): req_type = 'video'
        
        limit = MAX_SIZE.get(req_type, 16 * 1024 * 1024)
        
        if req_type == 'video' and getattr(settings, 'CELERY_ENABLED', True):
            limit = 200 * 1024 * 1024
            
        if file_obj.size > limit:
            return Response({"detail": f"File size exceeds the {limit // (1024*1024)}MB limit for {req_type}."}, status=status.HTTP_400_BAD_REQUEST)

        ALLOWED_TYPES = [
            "image/jpeg",
            "image/png",
            "image/webp",
            "video/mp4",
            "audio/ogg",
            "audio/webm",
            "audio/mpeg",
            "application/pdf",
        ]
        if file_obj.content_type not in ALLOWED_TYPES:
            return Response({"detail": f"File type {file_obj.content_type} is not supported."}, status=status.HTTP_400_BAD_REQUEST)

        conversation_id = request.data.get('conversation_id')
        phone = None
        
        if conversation_id:
            try:
                conv = Conversation.objects.get(id=conversation_id)
                phone = conv.contact.phone
            except Exception:
                pass
                
        media_data = save_whatsapp_media(file_obj, phone)
        saved_path = media_data["path"]
        mime = media_data["mime"]
        final_size = media_data["size"]
        
        storage = get_whatsapp_storage()
        url = storage.url(saved_path)
        if url.startswith('http://') or url.startswith('https://'):
            file_url = url
        else:
            if getattr(settings, 'BACKEND_PUBLIC_URL', None):
                base_url = settings.BACKEND_PUBLIC_URL.rstrip('/')
                file_url = f"{base_url}{url}"
            else:
                file_url = request.build_absolute_uri(url)
        
        return Response({
            "url": file_url,
            "path": saved_path,
            "filename": file_obj.name,
            "type": mime,
            "size": final_size
        }, status=status.HTTP_201_CREATED)


class MessageDeleteAPIView(APIView):
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CHATS

    def delete(self, request, pk):
        msg = get_object_or_404(Message, pk=pk)
        
        # Verify ownership via conversation
        if msg.conversation.instance and msg.conversation.instance.user != request.user:
            return Response({"detail": "Not authorized."}, status=status.HTTP_403_FORBIDDEN)
            
        conv = msg.conversation
        msg_id_str = str(msg.id)
        
        # Cleanup local media file if it exists
        if msg.storage_path:
            try:
                storage = get_whatsapp_storage()
                if storage.exists(msg.storage_path):
                    storage.delete(msg.storage_path)
            except Exception as e:
                logging.getLogger(__name__).error(f"Failed to delete media file {msg.storage_path}: {str(e)}")

        msg.delete()
        
        # Recalculate last_message_at
        last_msg = conv.messages.order_by('-timestamp').first()
        conv.last_message_at = last_msg.timestamp if last_msg else conv.created_at
        conv.save(update_fields=['last_message_at'])

        # Broadcast deletion to WebSockets
        broadcast_delete_message(conv, msg_id_str)
        return Response(status=status.HTTP_204_NO_CONTENT)


# Webhook View 
class WebhookView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        """Meta webhook verification handshake."""
        mode      = request.query_params.get('hub.mode')
        token     = request.query_params.get('hub.verify_token')
        challenge = request.query_params.get('hub.challenge')

        instance = WhatsappInstance.objects.filter(
            webhook_verify_token=token,
            is_active=True
        ).order_by('-created_at').first()
        if mode == 'subscribe' and instance:
            logger.info(f"Webhook verified for instance: {instance.display_name}")
            return HttpResponse(challenge, content_type='text/plain')

        logger.warning(f"Webhook verification failed. Token: {token}")
        return HttpResponse(status=403)

    def post(self, request):
        try:
            payload = request.data
            entry   = payload.get('entry', [])

            for e in entry:
                waba_id = e.get('id')
                
                for change in e.get('changes', []):
                    field = change.get('field')
                    value = change.get('value', {})
                    
                    if field == 'message_template_status_update':
                        self._handle_template_status_update(value, waba_id)
                    elif field == 'messages':
                        self._process_webhook_value(value)
                    else:
                        self._process_webhook_value(value)

        except Exception as exc:
            logger.exception(f"Webhook processing error: {exc}")
        # Always return 200 to Meta — otherwise it retries indefinitely
        return Response({'status': 'ok'})

    def _process_webhook_value(self, value: dict):
        """Parse one 'value' block from the Meta payload."""
        phone_number_id = value.get('metadata', {}).get('phone_number_id')
        instance = WhatsappInstance.objects.filter(
            phone_number_id=phone_number_id,
            is_active=True
        ).order_by('-created_at').first()

        # Build map of contacts profile data from Meta payload
        contacts_map = {}
        for c_info in value.get('contacts', []):
            c_wa_id = c_info.get('wa_id')
            if c_wa_id:
                contacts_map[c_wa_id] = c_info.get('profile', {})

        # Handle incoming messages
        for msg_data in value.get('messages', []):
            self._handle_inbound_message(msg_data, instance, contacts_map)

        # Handle status updates (delivered / read / failed)
        for status_data in value.get('statuses', []):
            self._handle_status_update(status_data)


    def _handle_inbound_message(self, msg_data: dict, instance, contacts_map: dict = None):
        """
        1. Upsert Contact (get_or_create by wa_id)
        2. Update name from Meta profile & fetch profile_pic_url via Graph API if missing
        3. Get or create Conversation
        4. Save Message
        5. Broadcast via WebSocket
        """
        wa_id = msg_data.get('from')  
        wa_msg_id = msg_data.get('id')
        msg_type  = msg_data.get('type', 'text')

        #  Upsert contact
        contact, _ = Contact.objects.get_or_create(
            wa_id=wa_id,
            defaults={
                'phone': f'+{wa_id}',
                'is_saved': False,
                'source': 'inbound',
            }
        )

        # Update contact profile name & fetch picture via helper function
        profile = (contacts_map.get(wa_id) if contacts_map else {}) or msg_data.get('profile', {})
        update_contact_whatsapp_profile(contact, profile_data=profile, instance=instance)

        conv = Conversation.objects.filter(
            contact=contact,
            instance=instance,
            status__in=['open', 'pending']
        ).first()

        created = False
        if not conv:
            conv = Conversation.objects.filter(
                contact=contact,
                instance=instance
            ).order_by('-last_message_at').first()

            if not conv:
                conv = Conversation.objects.create(
                    contact=contact,
                    instance=instance,
                    status='open'
                )
                created = True
            elif conv.status == 'resolved':
                conv.status = 'open'
                conv.save(update_fields=['status'])

        #  Extract body and handle media
        body = ''
        media_url = ''
        storage_path = ''
        
        if msg_type == 'reaction':
            reaction_data = msg_data.get('reaction', {})
            orig_wa_id = reaction_data.get('message_id')
            emoji = reaction_data.get('emoji', '')
            
            if orig_wa_id:
                orig_msg = Message.objects.filter(wa_message_id=orig_wa_id).first()
                if orig_msg:
                    orig_msg.reaction = emoji
                    orig_msg.save(update_fields=['reaction'])
                    from .utils import broadcast_message_update
                    broadcast_message_update(conv, orig_msg)
            return  # skip creating a new message
        
        if msg_type == 'text':
            body = msg_data.get('text', {}).get('body', '')

        elif msg_type in ['image', 'video', 'audio', 'document', 'sticker']:
            media_obj = msg_data.get(msg_type, {})
            media_id = media_obj.get('id')
            
            is_voice = (msg_type == 'audio' and media_obj.get('voice', False))
            if is_voice:
                msg_type = 'audio'
                
            if msg_type == 'document':
                body = media_obj.get('filename', '')
                
            if media_id and instance and instance.access_token:
                from .utils import download_whatsapp_media
                downloaded = download_whatsapp_media(
                    media_id=media_id,
                    access_token=instance.access_token,
                    phone=contact.phone
                )
                if downloaded:
                    storage_path = downloaded.get('storage_path', '')
                    media_url = downloaded.get('media_url', '')
                    
        elif msg_type == 'interactive':
            interactive_obj = msg_data.get('interactive', {})
            interactive_type = interactive_obj.get('type', '')
            
            if interactive_type == 'list_reply':
                reply_data = interactive_obj.get('list_reply', {})
                body = reply_data.get('title', reply_data.get('id', ''))

            elif interactive_type == 'button_reply':
                reply_data = interactive_obj.get('button_reply', {})
                body = reply_data.get('title', reply_data.get('id', ''))

            elif interactive_type == 'nfm_reply':
                nfm_reply = interactive_obj.get('nfm_reply', {})
                resp_json_raw = nfm_reply.get('response_json', '{}')
                parsed_resp = {}
                try:
                    if isinstance(resp_json_raw, str):
                        parsed_resp = json.loads(resp_json_raw)
                    elif isinstance(resp_json_raw, dict):
                        parsed_resp = resp_json_raw
                except Exception:
                    parsed_resp = {}

                # Create human-readable summary if fields exist
                summary_lines = []
                labeled_keys = {k[:-6] for k in parsed_resp.keys() if k.endswith('_label')}
                for k, v in parsed_resp.items():
                    if k in ('flow_token', '__wa_flow_token') or k.startswith('_') or k.endswith('_uuid') or k.endswith('_labels'):
                        continue
                    if k in labeled_keys:
                        continue
                    clean_k = k[:-6] if k.endswith('_label') else k
                    clean_k = clean_k.replace('_', ' ').strip().title()
                    clean_k = clean_k.replace('Checkin', 'Check-In').replace('Checkout', 'Check-Out')
                    if isinstance(v, list):
                        v_str = ", ".join(str(x) for x in v)
                    else:
                        v_str = str(v)
                    if v_str.strip():
                        summary_lines.append(f"{clean_k}: {v_str}")

                if summary_lines:
                    body = "[Form Submitted]\n" + "\n".join(summary_lines)
                else:
                    body = nfm_reply.get('body', '[Flow Form Submitted]')
            else:
                body = interactive_obj.get('title', '')


        context_data = msg_data.get('context', {})
        context_id = context_data.get('id')
        replied_to_obj = None
        if context_id:
            replied_to_obj = Message.objects.filter(wa_message_id=context_id).first()

        # Parse timestamp
        ts_raw = msg_data.get('timestamp')
        ts = datetime.fromtimestamp(int(ts_raw), tz=timezone.utc) if ts_raw else django_tz.now()

        msg = Message.objects.create(
            conversation=conv,
            wa_message_id=wa_msg_id,
            direction='inbound',
            msg_type=msg_type,
            body=body,
            media_url=media_url,
            storage_path=storage_path,
            replied_to=replied_to_obj,
            status='delivered',
            timestamp=ts,
            raw_data=msg_data,
        )

        # Update conversation metadata
        conv.last_message_at = ts
        conv.unread_count    = conv.unread_count + 1
        conv.save(update_fields=['last_message_at', 'unread_count'])

        logger.info(f"Saved inbound message from {wa_id}: {body[:60]}")

        # Broadcast to the assigned agent's WebSocket group in real-time
        broadcast_new_message(conv, msg)
        broadcast_conversation_update(conv)

        # Handle manual share interactive button clicks directly (More Details, Next, Book, Exit)
        if msg_type == 'interactive':
            interactive_obj = msg_data.get('interactive', {})
            if interactive_obj.get('type') == 'button_reply':
                b_reply = interactive_obj.get('button_reply', {})
                b_id = b_reply.get('id', '')
                b_title = b_reply.get('title', '')
                if b_id and b_id.startswith('share_'):
                    from apps.messaging.share.handlers import dispatch_share_button_reply_async
                    dispatch_share_button_reply_async(conv, b_id, b_title)
                    return  

        # Auto-create pipeline deal on first inbound message 
        self._maybe_create_pipeline_deal(contact, conv, instance)
        
        # Enqueue the unified message processing task (Automation -> AI fallback)
        if getattr(settings, 'CELERY_ENABLED', True):
            from apps.messaging.tasks import process_inbound_message
            process_inbound_message.delay(conv.id)
        else:
            logger.warning("Background message processing skipped because CELERY_ENABLED is false.")

    def _handle_status_update(self, status_data: dict):
        wa_msg_id  = status_data.get('id')
        new_status = status_data.get('status') 
        if wa_msg_id and new_status:
            # Log failed statuses with full Meta error info
            if new_status == 'failed':
                errors = status_data.get('errors', [])
                for err in errors:
                    logger.error(
                        "[webhook] Message %s FAILED — Meta error code=%s title=%s details=%s",
                        wa_msg_id,
                        err.get('code'),
                        err.get('title'),
                        err.get('error_data', {}).get('details', err.get('message', '')),
                    )
                if not errors:
                    logger.error("[webhook] Message %s FAILED — no error details in webhook payload: %s", wa_msg_id, status_data)

            msg = Message.objects.filter(wa_message_id=wa_msg_id).first()
            if msg:
                msg.status = new_status
                msg.save(update_fields=['status'])
                from .utils import broadcast_message_status_update
                broadcast_message_status_update(msg.conversation, wa_msg_id, new_status)
                
            # Update CampaignDelivery and Campaign stats if applicable
            if new_status in ['delivered', 'read']:
                from apps.campaigns.models import CampaignDelivery
                from django.db.models import F
                delivery = CampaignDelivery.objects.filter(wa_message_id=wa_msg_id).first()
                if delivery:
                    if new_status == 'delivered' and delivery.status not in ['delivered', 'read']:
                        delivery.status = 'delivered'
                        delivery.save(update_fields=['status'])
                        delivery.campaign.delivered = F('delivered') + 1
                        delivery.campaign.save(update_fields=['delivered'])
                    elif new_status == 'read' and delivery.status != 'read':
                        update_fields = ['read']
                        delivery.campaign.read = F('read') + 1
                        if delivery.status != 'delivered':
                            delivery.campaign.delivered = F('delivered') + 1
                            update_fields.append('delivered')
                        delivery.status = 'read'
                        delivery.save(update_fields=['status'])
                        delivery.campaign.save(update_fields=update_fields)


    def _handle_template_status_update(self, value: dict, waba_id: str):
        from apps.whatsapp.models import WhatsappTemplate
        
        event = value.get('event') 
        template_id = str(value.get('message_template_id', ''))
        template_name = value.get('message_template_name')
        template_language = value.get('message_template_language')
        reason = value.get('reason', '')
        
        if not event or not template_id:
            return
            
        try:
            # lookup by meta_id
            template = WhatsappTemplate.objects.filter(meta_id=template_id).first()
            
            # Fallback to name/language if meta_id isn't saved yet
            if not template and template_name and template_language:
                template = WhatsappTemplate.objects.filter(
                    name=template_name, 
                    language=template_language
                ).order_by('-created_at').first()
                
            if template:
                template.status = event
                template.rejection_reason = reason if event == 'REJECTED' else ''
                template.meta_id = template_id 
                template.save(update_fields=['status', 'rejection_reason', 'meta_id'])
                logger.info(f"Webhook updated template {template_name} to {event}")
        except Exception as e:
            logger.error(f"Error updating template status from webhook: {e}")


    def _maybe_create_pipeline_deal(self, wa_contact, conv, instance):
        try:
            from apps.contacts.models import Pipeline, PipelineDeal

            # Find the instance user
            owner = instance.user if instance and hasattr(instance, 'user') else None
            if not owner:
                return

            # Look for the active pipeline with auto-create enabled
            pipeline = Pipeline.objects.filter(
                owner=owner,
                is_active=True,
                auto_create_deals=True,
            ).first()
            if not pipeline:
                return

            # Only create one deal per wa_contact per pipeline
            if PipelineDeal.objects.filter(pipeline=pipeline, wa_contact=wa_contact).exists():
                return

            # Guarantee the deal lands in the very first column (order=1)
            stage = pipeline.stages.filter(order=1).first()
            if not stage:
                stage = pipeline.stages.order_by('order').first()
            if not stage:
                from apps.contacts.models import PipelineStage
                stage = PipelineStage.objects.create(
                    pipeline=pipeline,
                    title='Incoming Leads',
                    order=1,
                    owner=owner,
                )

            deal_name = wa_contact.name or wa_contact.phone or 'New Lead'
            PipelineDeal.objects.create(
                pipeline=pipeline,
                stage=stage,
                owner=owner,
                wa_contact=wa_contact,
                name=deal_name,
                value=0,
                note=f'Auto-created from inbound WhatsApp message.',
            )
            logger.info(f"Auto-created pipeline deal for contact {wa_contact.phone} in pipeline '{pipeline.name}'")
        except Exception as e:
            logger.error(f"Error in _maybe_create_pipeline_deal: {e}")

class CustomMessageViewSet(viewsets.ModelViewSet):
    serializer_class = CustomMessageSerializer
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_CUSTOM_MESSAGES

    def get_queryset(self):
        user_scoped = scope_by_owner(CustomMessage.objects.all(), self.request.user)
        return user_scoped | CustomMessage.objects.filter(owner__isnull=True)

    def perform_create(self, serializer):
        serializer.save(owner=get_tenant_owner(self.request.user))


class MediaLibraryViewSet(viewsets.ModelViewSet):
    serializer_class = MediaLibraryItemSerializer
    permission_classes = [IsAuthenticated, RequirePermission]
    required_permission = Permission.ACCESS_MEDIA

    def get_queryset(self):

        user_scoped = scope_by_owner(MediaLibraryItem.objects.all(), self.request.user)
        queryset = user_scoped | MediaLibraryItem.objects.filter(owner__isnull=True)
        
        media_type = self.request.query_params.get('media_type')
        if media_type and media_type != 'all':
            queryset = queryset.filter(media_type=media_type)
        search = self.request.query_params.get('search')
        if search:
            queryset = queryset.filter(name__icontains=search)
        return queryset

    def create(self, request, *args, **kwargs):
        file_obj = request.FILES.get('file')
        if file_obj:
            media_data = save_whatsapp_media(file_obj, None)
            saved_path = media_data["path"]
            mime = media_data["mime"]
            final_size = media_data["size"]
            storage = get_whatsapp_storage()
            url = storage.url(saved_path)
            if url.startswith('http://') or url.startswith('https://'):
                file_url = url
            else:
                if getattr(settings, 'BACKEND_PUBLIC_URL', None):
                    base_url = settings.BACKEND_PUBLIC_URL.rstrip('/')
                    file_url = f"{base_url}{url}"
                else:
                    file_url = request.build_absolute_uri(url)

            req_type = 'document'
            if mime.startswith('image/'): req_type = 'image'
            elif mime.startswith('audio/'): req_type = 'audio'
            elif mime.startswith('video/'): req_type = 'video'

            name = request.data.get('name') or file_obj.name
            item = MediaLibraryItem.objects.create(
                name=name,
                file_url=file_url,
                storage_path=saved_path,
                media_type=request.data.get('media_type') or req_type,
                mime_type=mime,
                file_size=final_size,
                owner=request.user
            )
            serializer = self.get_serializer(item)
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        serializer.save(owner=get_tenant_owner(self.request.user))

    @action(detail=False, methods=['get'], url_path='resolve-url')
    def resolve_url(self, request):
        path = request.query_params.get('path')
        if not path:
            return Response({"error": "path required"}, status=status.HTTP_400_BAD_REQUEST)
        
        item = self.get_queryset().filter(storage_path=path).first()
        if not item:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
            
        try:
            storage = get_whatsapp_storage()
            url = storage.url(item.storage_path)
            
            if url.startswith('http://') or url.startswith('https://'):
                file_url = url
            elif getattr(settings, 'BACKEND_PUBLIC_URL', None):
                base_url = settings.BACKEND_PUBLIC_URL.rstrip('/')
                file_url = f"{base_url}{url}"
            else:
                file_url = request.build_absolute_uri(url)
                
            return Response({"url": file_url})
        except Exception as e:
            return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


## property config view
class PropertyShareConfigAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        config = PropertyShareConfig.get_effective_config(user=request.user)
        return Response(PropertyShareConfigSerializer(config).data)

    def put(self, request):
        return self.patch(request)

    def patch(self, request):
        config = PropertyShareConfig.get_effective_config(user=request.user)
        serializer = PropertyShareConfigSerializer(config, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class InitialShareAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = InitialShareSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        from apps.messaging.share.session import dispatch_initial_share_async
        dispatch_initial_share_async(
            conversation_ids=data["conversation_ids"],
            rooms=data["rooms"],
            filters=data.get("filters", {}),
            share_options=data.get("share_options", {}),
            use_interactive=data.get("use_interactive", True),
            available_room_uuids=data.get("available_room_uuids", []),
            user=request.user,
        )

        return Response({
            "status": "queued",
            "message": "Initial share started in background.",
            "conversation_count": len(data["conversation_ids"]),
            "room_count": len(data["rooms"]),
        }, status=status.HTTP_202_ACCEPTED)



