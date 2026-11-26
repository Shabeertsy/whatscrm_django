"""
URL configuration for config project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/5.2/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""

from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/accounts/", include("apps.accounts.urls")),
    path("api/messaging/", include("apps.messaging.urls")),
    path("api/automation/", include("apps.automation.urls")),
    path("api/campaigns/", include("apps.campaigns.urls")),
    path("api/voice/", include("apps.voice.urls")),
    path("api/billing/", include("apps.billing.urls")),
    path("api/core/", include("apps.core.urls")),
    path("api/whatsapp/", include("apps.whatsapp.urls")),
    path("api/contacts/", include("apps.contacts.urls")),
    path("api/ai/", include("apps.ai.urls")),
    path("api/flows/", include("apps.flows.urls")),
    path("api/evolution/", include("apps.evolution.urls")),
    path("api/notifications/", include("apps.notifications.urls")),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
