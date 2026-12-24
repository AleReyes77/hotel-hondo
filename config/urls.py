"""Rutas del sitio."""

from django.contrib import admin
from django.contrib.sitemaps.views import sitemap
from django.urls import include, path

from apps.bookings.throttle import throttle
from apps.hotel.sitemaps import SITEMAPS

urlpatterns = [
    path("", include("apps.hotel.urls")),
    path("", include("apps.bookings.urls")),
    path("sitemap.xml", sitemap, {"sitemaps": SITEMAPS}, name="sitemap"),
    # Va antes que el panel: frena a quien prueba contraseñas.
    path("admin/login/", throttle("login", limit=10, seconds=300)(admin.site.login)),
    path("admin/", admin.site.urls),
]
