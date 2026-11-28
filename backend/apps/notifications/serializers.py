from rest_framework import serializers
from apps.contacts.models import Pipeline, PipelineStage
from apps.core.scoping import get_tenant_owner
from .models import DateNotificationRule, Notification, ReminderStatus


class NotificationSerializer(serializers.ModelSerializer):
    deal_id = serializers.SerializerMethodField()
    conversation_id = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = [
            "id",
            "category",
            "title",
            "message",
            "metadata",
            "deal_id",
            "conversation_id",
            "is_read",
            "read_at",
            "created_at",
        ]
        read_only_fields = fields

    def get_deal_id(self, obj):
        return str(obj.deal_id) if obj.deal_id else None

    def get_conversation_id(self, obj):
        return str(obj.conversation_id) if obj.conversation_id else None


class DateNotificationRuleSerializer(serializers.ModelSerializer):
    pipeline_name = serializers.CharField(source="pipeline.name", read_only=True)
    stage_title = serializers.CharField(source="stage.title", read_only=True, default=None)
    pending_count = serializers.SerializerMethodField()
    notify_time = serializers.TimeField(required=False, allow_null=True)

    class Meta:
        model = DateNotificationRule
        fields = [
            "id",
            "pipeline",
            "pipeline_name",
            "stage",
            "stage_title",
            "field_key",
            "field_label",
            "trigger_mode",
            "offset_days",
            "offset_value",
            "offset_unit",
            "use_exact_time",
            "notify_time",
            "timezone_name",
            "recipient_mode",
            "title_template",
            "body_template",
            "is_active",
            "pending_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "pipeline_name", "stage_title", "pending_count", "created_at", "updated_at"]

    def get_pending_count(self, obj):
        return obj.scheduled_reminders.filter(status=ReminderStatus.PENDING).count()

    def validate(self, attrs):
        request = self.context.get("request")
        owner = get_tenant_owner(request.user) if request else None

        pipeline = attrs.get("pipeline") or (self.instance.pipeline if self.instance else None)
        stage = attrs.get("stage", self.instance.stage if self.instance else None)

        if pipeline and owner and pipeline.owner_id != owner.id:
            raise serializers.ValidationError({"pipeline": "Pipeline does not belong to your account."})

        if stage and pipeline and stage.pipeline_id != pipeline.id:
            raise serializers.ValidationError({"stage": "Stage must belong to the selected pipeline."})

        return attrs

