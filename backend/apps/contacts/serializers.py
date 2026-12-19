from rest_framework import serializers
from .models import Contact, ContactTag, Pipeline, PipelineStage, PipelineDeal, ConfirmedBooking


class ContactTagSerializer(serializers.ModelSerializer):
    contact_count = serializers.SerializerMethodField()

    class Meta:
        model = ContactTag
        fields = ['id', 'name', 'color', 'contact_count', 'created_at']
        read_only_fields = ['id', 'created_at', 'contact_count']

    def get_contact_count(self, obj):
        return obj.contacts.count()


class ContactSerializer(serializers.ModelSerializer):
    tags = ContactTagSerializer(many=True, read_only=True)
    tag_ids = serializers.PrimaryKeyRelatedField(
        many=True, write_only=True, queryset=ContactTag.objects.all(),
        source='tags', required=False
    )

    stage_color = serializers.SerializerMethodField()
    stage_name = serializers.SerializerMethodField()
    stage_order = serializers.SerializerMethodField()

    location_name = serializers.CharField(source='location.name', read_only=True, default=None)

    class Meta:
        model = Contact
        fields = [
            'id', 'name', 'phone', 'email', 'status', 'notes', 'source',
            'tags', 'tag_ids', 'stage_color', 'stage_name', 'stage_order',
            'location', 'location_name',
            'created_at', 'updated_at'
        ]
        read_only_fields = ['id', 'location_name', 'created_at', 'updated_at']

    def _get_active_deal(self, obj):
        if not hasattr(obj, '_cached_deal'):
            active_deal = None
            if hasattr(obj, 'wa_contact') and obj.wa_contact:
                deals = list(obj.wa_contact.pipeline_deals.all())
                active_deal = next((d for d in deals if d.pipeline.is_active), None)
                if not active_deal and deals:
                    active_deal = deals[0]
            obj._cached_deal = active_deal
        return obj._cached_deal

    def get_stage_color(self, obj):
        deal = self._get_active_deal(obj)
        if deal and deal.stage:
            return deal.stage.color
        return None

    def get_stage_name(self, obj):
        deal = self._get_active_deal(obj)
        if deal and deal.stage:
            return deal.stage.title
        return None

    def get_stage_order(self, obj):
        deal = self._get_active_deal(obj)
        if deal and deal.stage:
            return deal.stage.order
        return 9999


class PipelineStageSerializer(serializers.ModelSerializer):
    class Meta:
        model = PipelineStage
        fields = ['id', 'title', 'color', 'order', 'is_confirmed', 'extra_fields', 'created_at']
        read_only_fields = ['id', 'created_at']


class PipelineSerializer(serializers.ModelSerializer):
    stages = PipelineStageSerializer(many=True, read_only=True)
    deal_count = serializers.SerializerMethodField()
    pdf_template_name = serializers.CharField(source='pdf_template.name', read_only=True, default=None)
    terms_policy_title = serializers.CharField(source='terms_policy.title', read_only=True, default=None)

    class Meta:
        model = Pipeline
        fields = [
            'id', 'name', 'description', 'is_active', 'auto_create_deals',
            'extra_fields', 'pdf_template', 'pdf_template_name',
            'terms_policy', 'terms_policy_title',
            'stages', 'deal_count', 'created_at'
        ]
        read_only_fields = ['id', 'created_at', 'is_active', 'pdf_template_name', 'terms_policy_title']

    def to_internal_value(self, data):
        data = data.copy() if hasattr(data, 'copy') else dict(data)
        if data.get('pdf_template') == '':
            data['pdf_template'] = None
        if data.get('terms_policy') == '':
            data['terms_policy'] = None
        return super().to_internal_value(data)

    def get_deal_count(self, obj):
        return obj.deals.count()


class PipelineDealSerializer(serializers.ModelSerializer):
    contact_name = serializers.SerializerMethodField()
    contact_phone = serializers.SerializerMethodField()
    is_confirmed_booking = serializers.SerializerMethodField()
    confirmed_at = serializers.SerializerMethodField()
   
    chat_started_at = serializers.SerializerMethodField()
    assigned_user = serializers.SerializerMethodField()
    department_id = serializers.SerializerMethodField()
    department_name = serializers.SerializerMethodField()
    role_name = serializers.SerializerMethodField()
    location_id = serializers.SerializerMethodField()
    location_name = serializers.SerializerMethodField()
    is_department = serializers.SerializerMethodField()
    conversation_id = serializers.SerializerMethodField()
    instance_id = serializers.SerializerMethodField()
    instance_display_name = serializers.SerializerMethodField()
   
    manual_contact = serializers.CharField(required=False, allow_blank=True, allow_null=True, default='')
    note = serializers.CharField(required=False, allow_blank=True, allow_null=True, default='')

    def to_internal_value(self, data):
        data = data.copy() if hasattr(data, 'copy') else dict(data)
        if 'note' in data and data['note'] is None:
            data['note'] = ''
        if 'manual_contact' in data and data['manual_contact'] is None:
            data['manual_contact'] = ''
        if 'wa_contact' in data:
            val = data['wa_contact']
            if val in ('', 'null', None):
                data['wa_contact'] = None
            else:
                from apps.messaging.models import Contact as MessagingContact
                from apps.contacts.models import Contact as CrmContact
                if not MessagingContact.objects.filter(pk=val).exists():
                    crm = CrmContact.objects.filter(pk=val).first()
                    if crm and hasattr(crm, 'wa_contact') and crm.wa_contact:
                        data['wa_contact'] = str(crm.wa_contact.id)
                    else:
                        data['wa_contact'] = None
        return super().to_internal_value(data)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # Strip internal/system private metadata keys (starting with _) from extra_data
        if 'extra_data' in data and isinstance(data['extra_data'], dict):
            data['extra_data'] = {
                k: v for k, v in data['extra_data'].items()
                if not k.startswith('_')
            }
        return data

    class Meta:
        model = PipelineDeal
        fields = [
            'id', 'name', 'value', 'pipeline', 'stage',
            'wa_contact', 'manual_contact', 'contact_name', 'contact_phone',
            'note', 'extra_data',
            'is_confirmed_booking', 'confirmed_at',
            'chat_started_at', 'assigned_user',
            'department_id', 'department_name', 'role_name',
            'location_id', 'location_name', 'is_department',
            'conversation_id', 'instance_id', 'instance_display_name',
            'created_at'
        ]
        read_only_fields = [
            'id', 'created_at', 'contact_name', 'contact_phone',
            'is_confirmed_booking', 'confirmed_at',
            'chat_started_at', 'assigned_user',
            'department_id', 'department_name', 'role_name',
            'location_id', 'location_name', 'is_department',
            'conversation_id', 'instance_id', 'instance_display_name',
        ]

    def get_contact_name(self, obj):
        if obj.wa_contact:
            if getattr(obj.wa_contact, 'crm_contact', None):
                return obj.wa_contact.crm_contact.name
            return obj.wa_contact.name or ''
        return obj.manual_contact or ''

    def get_contact_phone(self, obj):
        if obj.wa_contact:
            if getattr(obj.wa_contact, 'crm_contact', None):
                return obj.wa_contact.crm_contact.phone
            return obj.wa_contact.phone or ''
        return ''

    def _get_confirmed_record(self, obj):
        """Fetch and cache the confirmed booking record once per deal."""
        if not hasattr(obj, '_confirmed_record_cache'):
            if not (obj.stage and obj.stage.is_confirmed):
                obj._confirmed_record_cache = None
            else:
                obj._confirmed_record_cache = obj.confirmed_booking_records.first()
        return obj._confirmed_record_cache

    def get_is_confirmed_booking(self, obj):
        if not (obj.stage and obj.stage.is_confirmed):
            return False
        return self._get_confirmed_record(obj) is not None

    def get_confirmed_at(self, obj):
        if not (obj.stage and obj.stage.is_confirmed):
            return None
        record = self._get_confirmed_record(obj)
        return record.confirmed_at if record else None

    def _get_conversation(self, obj):
        if not hasattr(obj, '_cached_conversation'):
            if obj.wa_contact:
                from django.db.models import Q
                convs = obj.wa_contact.conversations.all()
                assigned = convs.filter(
                    Q(assigned_agent__isnull=False) | Q(assigned_agents__isnull=False)
                ).distinct().order_by('-last_message_at', '-id').first()
                if assigned:
                    obj._cached_conversation = assigned
                else:
                    obj._cached_conversation = convs.order_by('-last_message_at', '-id').first()
            else:
                obj._cached_conversation = None
        return obj._cached_conversation

    def get_conversation_id(self, obj):
        conv = self._get_conversation(obj)
        return str(conv.id) if conv else None

    def get_chat_started_at(self, obj):
        conv = self._get_conversation(obj)
        if conv:
            first_msg = conv.messages.order_by('timestamp').first()
            if first_msg and first_msg.timestamp:
                return first_msg.timestamp.isoformat()
        if obj.wa_contact and obj.wa_contact.created_at:
            return obj.wa_contact.created_at.isoformat()
        return obj.created_at.isoformat() if obj.created_at else None

    def get_assigned_user(self, obj):
        conv = self._get_conversation(obj)
        if conv:
            if conv.assigned_agent:
                agent = conv.assigned_agent
                name = f"{agent.first_name} {agent.last_name}".strip() or agent.username or agent.email
                role = agent.user_type.capitalize() if getattr(agent, 'user_type', None) else 'Agent'
                dept_name = agent.department.name if getattr(agent, 'department', None) else None
                dept_id = str(agent.department_id) if getattr(agent, 'department_id', None) else None
                loc_name = agent.location.name if getattr(agent, 'location', None) else None
                loc_id = str(agent.location_id) if getattr(agent, 'location_id', None) else None
                return {
                    'id': str(agent.id),
                    'name': name,
                    'email': agent.email,
                    'role': role,
                    'user_type': agent.user_type if getattr(agent, 'user_type', None) else 'agent',
                    'department_id': dept_id,
                    'department_name': dept_name,
                    'location_id': loc_id,
                    'location_name': loc_name,
                    'is_department': False,
                }
            try:
                agents = list(conv.assigned_agents.all())
                if agents:
                    first = agents[0]
                    dept = getattr(first, 'department', None)
                    dept_name = dept.name if dept else 'Department'
                    dept_id = str(dept.id) if dept else None
                    roles = sorted(list({getattr(a, 'user_type', None) for a in agents if getattr(a, 'user_type', None)}))
                    role_label = ", ".join(r.capitalize() for r in roles) if roles else None
                    count = len(agents)
                    agent_label = 'agent' if count == 1 else 'agents'
                    display_name = f"{dept_name} ({count} {agent_label})"
                    return {
                        'id': dept_id or 'dept',
                        'name': display_name,
                        'email': '',
                        'role': role_label,
                        'user_type': 'department',
                        'department_id': dept_id,
                        'department_name': dept_name,
                        'location_id': str(first.location_id) if getattr(first, 'location_id', None) else None,
                        'location_name': first.location.name if getattr(first, 'location', None) else None,
                        'is_department': True,
                    }
            except Exception:
                pass

        if obj.extra_data and isinstance(obj.extra_data, dict) and obj.extra_data.get('_assigned_user'):
            return obj.extra_data.get('_assigned_user')
        return None

    def get_department_id(self, obj):
        u = self.get_assigned_user(obj)
        return u.get('department_id') if isinstance(u, dict) else None

    def get_department_name(self, obj):
        u = self.get_assigned_user(obj)
        return u.get('department_name') if isinstance(u, dict) else None

    def get_role_name(self, obj):
        u = self.get_assigned_user(obj)
        return u.get('role') if isinstance(u, dict) else None

    def get_is_department(self, obj):
        u = self.get_assigned_user(obj)
        return bool(u.get('is_department')) if isinstance(u, dict) else False

    def get_location_id(self, obj):
        if obj.wa_contact and getattr(obj.wa_contact, 'location_id', None):
            return str(obj.wa_contact.location_id)
        u = self.get_assigned_user(obj)
        return u.get('location_id') if isinstance(u, dict) else None

    def get_location_name(self, obj):
        if obj.wa_contact and getattr(obj.wa_contact, 'location', None):
            return obj.wa_contact.location.name
        u = self.get_assigned_user(obj)
        return u.get('location_name') if isinstance(u, dict) else None

    def get_instance_id(self, obj):
        conv = self._get_conversation(obj)
        if conv and conv.instance_id:
            return str(conv.instance_id)
        return None

    def get_instance_display_name(self, obj):
        conv = self._get_conversation(obj)
        if conv and conv.instance:
            inst = conv.instance
            return getattr(inst, 'display_name', None) or getattr(inst, 'name', None) or (f"+{inst.phone_number_id}" if getattr(inst, 'phone_number_id', None) else "WhatsApp")
        return None



class ConfirmedBookingSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source='deal_name', read_only=True)
    confirmed_stage_title = serializers.CharField(source='stage_title', read_only=True)
    confirmed_pipeline_name = serializers.CharField(source='pipeline_name', read_only=True)
    instance_id = serializers.SerializerMethodField()
    instance_display_name = serializers.SerializerMethodField()

    class Meta:
        model = ConfirmedBooking
        fields = [
            'id', 'deal', 'name', 'deal_name',
            'contact', 'contact_name', 'contact_phone',
            'pipeline', 'pipeline_name', 'confirmed_pipeline_name',
            'stage', 'stage_title', 'confirmed_stage_title',
            'value', 'note', 'extra_data',
            'instance_id', 'instance_display_name',
            'confirmed_at', 'created_at', 'updated_at'
        ]
        read_only_fields = fields

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if 'extra_data' in data and isinstance(data['extra_data'], dict):
            data['extra_data'] = {
                k: v for k, v in data['extra_data'].items()
                if not k.startswith('_')
            }
        return data

    def _get_instance(self, obj):
        if not hasattr(obj, '_cached_instance'):
            inst = None
            if obj.deal and obj.deal.wa_contact:
                conv = obj.deal.wa_contact.conversations.select_related('instance').order_by('-last_message_at').first()
                if conv and conv.instance:
                    inst = conv.instance
            elif obj.contact and hasattr(obj.contact, 'wa_contact') and obj.contact.wa_contact:
                conv = obj.contact.wa_contact.conversations.select_related('instance').order_by('-last_message_at').first()
                if conv and conv.instance:
                    inst = conv.instance
            obj._cached_instance = inst
        return obj._cached_instance

    def get_instance_id(self, obj):
        inst = self._get_instance(obj)
        return str(inst.id) if inst else None

    def get_instance_display_name(self, obj):
        inst = self._get_instance(obj)
        if inst:
            return getattr(inst, 'display_name', None) or getattr(inst, 'name', None) or (f"+{inst.phone_number_id}" if getattr(inst, 'phone_number_id', None) else "WhatsApp")
        return None

