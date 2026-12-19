from django.contrib import admin
from .models import ProxyURL, UserActiveProxy, CompanyDetails, TermsAndConditions, PDFTemplate

@admin.register(ProxyURL)
class ProxyURLAdmin(admin.ModelAdmin):
    list_display = ('name', 'url', 'created_at', 'updated_at')
    search_fields = ('name', 'url')
    ordering = ('-created_at',)

@admin.register(UserActiveProxy)
class UserActiveProxyAdmin(admin.ModelAdmin):
    list_display = ('user', 'proxy', 'created_at', 'updated_at')
    list_select_related = ('user', 'proxy')
    search_fields = ('user__email', 'proxy__name', 'proxy__url')
    ordering = ('-created_at',)
    autocomplete_fields = ('user', 'proxy')


@admin.register(CompanyDetails)
class CompanyDetailsAdmin(admin.ModelAdmin):
    list_display = ('company_name', 'legal_name', 'email', 'phone', 'owner', 'updated_at')
    search_fields = ('company_name', 'legal_name', 'email', 'tax_id')
    ordering = ('-updated_at',)


@admin.register(TermsAndConditions)
class TermsAndConditionsAdmin(admin.ModelAdmin):
    list_display = ('title', 'category', 'version', 'is_active', 'is_default', 'owner', 'updated_at')
    list_filter = ('category', 'is_active', 'is_default')
    search_fields = ('title', 'summary', 'content')
    ordering = ('sort_order', '-updated_at')


@admin.register(PDFTemplate)
class PDFTemplateAdmin(admin.ModelAdmin):
    list_display = ('name', 'category', 'document_title', 'page_size', 'is_active', 'is_default', 'owner', 'updated_at')
    list_filter = ('category', 'page_size', 'is_active', 'is_default')
    search_fields = ('name', 'document_title')
    ordering = ('-is_default', '-updated_at')
