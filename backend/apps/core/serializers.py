from rest_framework import serializers
from apps.whatsapp.models import WhatsappInstance
from .models import ProxyURL, UserActiveProxy, CompanyDetails, TermsAndConditions, PDFTemplate

class WhatsappInstanceSerializer(serializers.ModelSerializer):
    class Meta:
        model = WhatsappInstance
        fields = ['id', 'name', 'phone_number_id', 'whatsapp_business_account_id', 'access_token', 'is_active', 'created_at']
        read_only_fields = ['id', 'created_at']


class ProxyURLSerializer(serializers.ModelSerializer):
    is_active = serializers.SerializerMethodField()

    class Meta:
        model = ProxyURL
        fields = ['id', 'name', 'url', 'is_active', 'created_at']
        read_only_fields = ['id', 'created_at', 'is_active']

    def get_is_active(self, obj):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return False
        return UserActiveProxy.objects.filter(user=request.user, proxy=obj).exists()


class CompanyDetailsSerializer(serializers.ModelSerializer):
    logo_url = serializers.SerializerMethodField()
    remove_logo = serializers.BooleanField(write_only=True, required=False, default=False)

    class Meta:
        model = CompanyDetails
        fields = [
            'id',
            'company_name',
            'legal_name',
            'tagline',
            'logo',
            'logo_url',
            'remove_logo',
            'email',
            'phone',
            'alternate_phone',
            'whatsapp_number',
            'website',
            'address_line_1',
            'address_line_2',
            'city',
            'state',
            'country',
            'postal_code',
            'tax_id',
            'registration_number',
            'currency',
            'invoice_footer',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'logo_url', 'created_at', 'updated_at']
        extra_kwargs = {
            'logo': {'required': False, 'allow_null': True},
            'email': {'required': False, 'allow_blank': True},
            'website': {'required': False, 'allow_blank': True},
        }

    def get_logo_url(self, obj):
        if not obj.logo:
            return None
        request = self.context.get('request')
        if request:
            return request.build_absolute_uri(obj.logo.url)
        return obj.logo.url

    def update(self, instance, validated_data):
        remove_logo = validated_data.pop('remove_logo', False)
        if remove_logo and instance.logo:
            instance.logo.delete(save=False)
            instance.logo = None
        return super().update(instance, validated_data)


class TermsAndConditionsSerializer(serializers.ModelSerializer):
    category_display = serializers.CharField(source='get_category_display', read_only=True)
    effective_date = serializers.DateField(required=False, allow_null=True)

    class Meta:
        model = TermsAndConditions
        fields = [
            'id',
            'title',
            'category',
            'category_display',
            'version',
            'effective_date',
            'summary',
            'content',
            'is_active',
            'is_default',
            'sort_order',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'category_display', 'created_at', 'updated_at']

    def to_internal_value(self, data):
        if isinstance(data, dict) and data.get('effective_date') == '':
            data = data.copy()
            data['effective_date'] = None
        return super().to_internal_value(data)


class PDFTemplateSerializer(serializers.ModelSerializer):
    category_display = serializers.CharField(source='get_category_display', read_only=True)
    terms_policy_title = serializers.CharField(source='terms_policy.title', read_only=True, default=None)

    class Meta:
        model = PDFTemplate
        fields = [
            'id',
            'name',
            'category',
            'category_display',
            'document_title',
            'accent_color',
            'page_size',
            'html_template',
            'visible_fields',
            'pipeline_field_configs',
            'terms_policy',
            'terms_policy_title',
            'footer_motto',
            'show_logo',
            'show_signatures',
            'is_active',
            'is_default',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'category_display', 'terms_policy_title', 'created_at', 'updated_at']

    def to_internal_value(self, data):
        if isinstance(data, dict) and data.get('terms_policy') == '':
            data = data.copy()
            data['terms_policy'] = None
        return super().to_internal_value(data)

