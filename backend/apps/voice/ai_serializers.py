from rest_framework import serializers

from .models import AICall
from .serializers import format_duration


class AICallSerializer(serializers.ModelSerializer):
    matched_contact_name = serializers.CharField(source="contact.name", read_only=True, default=None)
    initiated_by_name = serializers.SerializerMethodField()
    duration_formatted = serializers.SerializerMethodField()
    recording_url = serializers.SerializerMethodField()

    class Meta:
        model = AICall
        fields = [
            "id",
            "provider",
            "request_uuid",
            "call_sid",
            "phone_number",
            "language",
            "status",
            "duration",
            "duration_formatted",
            "hangup_cause",
            "contact",
            "matched_contact_name",
            "deal",
            "call_history",
            "initiated_by",
            "initiated_by_name",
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
            "trip_saved",
            "transcript",
            "recording_url",
            "started_at",
            "ended_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def get_initiated_by_name(self, obj):
        if not obj.initiated_by:
            return None
        full = f"{obj.initiated_by.first_name or ''} {obj.initiated_by.last_name or ''}".strip()
        return full or obj.initiated_by.username or obj.initiated_by.email

    def get_duration_formatted(self, obj):
        return format_duration(obj.duration)

    def get_recording_url(self, obj):
        if not obj.recording:
            return None
        request = self.context.get("request")
        url = obj.recording.url
        return request.build_absolute_uri(url) if request else url


class AICallTriggerSerializer(serializers.Serializer):
    contact_id = serializers.UUIDField(required=False, allow_null=True)
    deal_id = serializers.UUIDField(required=False, allow_null=True)
    phone_number = serializers.CharField(max_length=50, required=False, allow_blank=True)
    language = serializers.ChoiceField(
        choices=[("ml-IN", "Malayalam"), ("hi-IN", "Hindi"), ("en-IN", "English")],
        required=False,
    )
    whatsapp_text = serializers.CharField(required=False, allow_blank=True, default="")

    def validate(self, attrs):
        if not attrs.get("contact_id") and not (attrs.get("phone_number") or "").strip():
            raise serializers.ValidationError("Either contact_id or phone_number is required.")
        return attrs


class AICallTripDetailsSerializer(serializers.Serializer):
    call_sid = serializers.CharField(max_length=128)
    language = serializers.ChoiceField(
        choices=[("ml-IN", "Malayalam"), ("hi-IN", "Hindi"), ("en-IN", "English")],
        required=False,
        default="ml-IN",
    )
    customer_name = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    pickup_location = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    destinations = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    travel_date = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    num_days = serializers.IntegerField(required=False, allow_null=True, min_value=0)
    num_people = serializers.IntegerField(required=False, allow_null=True, min_value=0)
    vehicle_type = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    needs_hotel = serializers.BooleanField(required=False, allow_null=True)
    budget = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    quoted_price = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    lead_status = serializers.ChoiceField(
        choices=[
            ("hot", "Hot"),
            ("warm", "Warm"),
            ("cold", "Cold"),
            ("not_interested", "Not Interested"),
            ("callback", "Callback"),
        ]
    )
    remarks = serializers.CharField(allow_blank=True)

