"""Rutas del sitio."""

from django.contrib import admin
from django.contrib.sitemaps.views import sitemap
from django.urls import include, path

from apps.hotel.sitemaps import SITEMAPS

urlpatterns = [
    path("", include("apps.hotel.urls")),
    path("", include("apps.bookings.urls")),
    path("sitemap.xml", sitemap, {"sitemaps": SITEMAPS}, name="sitemap"),
    path("admin/", admin.site.urls),
]
