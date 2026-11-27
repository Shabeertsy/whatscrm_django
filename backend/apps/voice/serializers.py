import re
from rest_framework import serializers
from apps.contacts.models import Contact
from .models import CallHistory


def format_duration(seconds: int) -> str:
    total = max(int(seconds or 0), 0)
    hours, rem = divmod(total, 3600)
    mins, secs = divmod(rem, 60)
    if hours > 0:
        return f"{hours}h {mins:02d}m {secs:02d}s"
    if mins > 0:
        return f"{mins}m {secs:02d}s"
    return f"{secs}s"


class CallHistorySerializer(serializers.ModelSerializer):
    agent_name = serializers.SerializerMethodField()
    agent_email = serializers.CharField(source="agent.email", read_only=True, default=None)
    matched_contact_name = serializers.CharField(source="contact.name", read_only=True, default=None)
    duration_formatted = serializers.SerializerMethodField()

    class Meta:
        model = CallHistory
        fields = [
            "id",
            "contact",
            "matched_contact_name",
            "contact_name",
            "phone_number",
            "call_type",
            "duration",
            "duration_formatted",
            "called_at",
            "remark",
            "external_id",
            "agent",
            "agent_name",
            "agent_email",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "agent",
            "agent_name",
            "agent_email",
            "matched_contact_name",
            "duration_formatted",
            "created_at",
            "updated_at",
        ]

    def to_internal_value(self, data):
        data = data.copy() if hasattr(data, "copy") else dict(data)

        # Mobile-friendly field aliases
        if "phone_number" not in data and "phone" in data:
            data["phone_number"] = data["phone"]
        if "contact_name" not in data and "name" in data:
            data["contact_name"] = data["name"]
        if "called_at" not in data and "call_time" in data:
            data["called_at"] = data["call_time"]
        if "remark" not in data and "remarks" in data:
            data["remark"] = data["remarks"]

        for text_field in ("contact_name", "remark", "external_id"):
            if text_field in data and data[text_field] is None:
                data[text_field] = ""

        if "call_type" in data and isinstance(data["call_type"], str):
            raw_type = data["call_type"].strip().lower()
            alias_map = {
                "inbound": "incoming",
                "outbound": "outgoing",
                "declined": "rejected",
            }
            data["call_type"] = alias_map.get(raw_type, raw_type)

        return super().to_internal_value(data)

    def get_agent_name(self, obj):
        if not obj.agent:
            return None
        full_name = f"{obj.agent.first_name or ''} {obj.agent.last_name or ''}".strip()
        return full_name or obj.agent.username or obj.agent.email

    def get_duration_formatted(self, obj):
        return format_duration(obj.duration)

    def _resolve_contact(self, owner, phone_number: str):
        if not owner or not phone_number:
            return None
        digits = re.sub(r"\D", "", phone_number)
        qs = Contact.objects.filter(owner=owner)
        contact = qs.filter(phone=phone_number).first()
        if not contact and len(digits) >= 7:
            suffix = digits[-10:] if len(digits) >= 10 else digits
            contact = qs.filter(phone__endswith=suffix).first() or qs.filter(wa_id__endswith=suffix).first()
        return contact

    def create(self, validated_data):
        owner = validated_data.get("owner")
        phone_number = validated_data.get("phone_number", "").strip()
        validated_data["phone_number"] = phone_number

        if not validated_data.get("contact") and owner and phone_number:
            matched_contact = self._resolve_contact(owner, phone_number)
            if matched_contact:
                validated_data["contact"] = matched_contact
                if not validated_data.get("contact_name"):
                    validated_data["contact_name"] = matched_contact.name

        external_id = (validated_data.get("external_id") or "").strip()
        if external_id and owner:
            existing = CallHistory.objects.filter(owner=owner, external_id=external_id).first()
            if existing:
                for field in (
                    "contact",
                    "contact_name",
                    "phone_number",
                    "call_type",
                    "duration",
                    "called_at",
                    "remark",
                    "agent",
                ):
                    if field in validated_data and validated_data[field] not in (None, ""):
                        setattr(existing, field, validated_data[field])
                existing.save()
                return existing

        return super().create(validated_data)
