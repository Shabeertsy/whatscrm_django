from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    HotelsProxyView, RoomsProxyView, 
    RoomConfigProxyView, PropertyConfigProxyView,
    CRMRoomsProxyView, ProxyURLViewSet, DashboardMetricsView, DashboardLogsView,
    CompanyDetailsAPIView, TermsAndConditionsViewSet, PDFTemplateViewSet,
    DownloadPDFAPIView,
)

router = DefaultRouter()
router.register(r'proxy-urls', ProxyURLViewSet, basename='proxy-urls')
router.register(r'terms-conditions', TermsAndConditionsViewSet, basename='terms-conditions')
router.register(r'pdf-templates', PDFTemplateViewSet, basename='pdf-templates')


urlpatterns = [
    path('hotels/', HotelsProxyView.as_view(), name='hotels_proxy'),
    path('rooms/', RoomsProxyView.as_view(), name='rooms_proxy'),
    path('room-config/', RoomConfigProxyView.as_view(), name='room_config_proxy'),
    path('property-config/', PropertyConfigProxyView.as_view(), name='property_config_proxy'),
    path('crm-rooms/', CRMRoomsProxyView.as_view(), name='crm_rooms_proxy'),
    path('crm-rooms/<str:uuid>/', CRMRoomsProxyView.as_view(), name='crm_rooms_proxy_detail'),
    path('dashboard/metrics/', DashboardMetricsView.as_view(), name='dashboard_metrics'),
    path('dashboard/logs/', DashboardLogsView.as_view(), name='dashboard_logs'),
    path('company-details/', CompanyDetailsAPIView.as_view(), name='company_details'),
    path('pdf/download/', DownloadPDFAPIView.as_view(), name='pdf_download'),
    path('', include(router.urls)),
]
