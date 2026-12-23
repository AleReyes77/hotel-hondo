from django.urls import path

from apps.hotel import views

app_name = "hotel"
urlpatterns = [
    path("", views.home, name="home"),
    path("habitaciones/<slug:slug>/", views.room, name="room"),
    path("privacidad/", views.privacy, name="privacy"),
    path("creditos/", views.credits, name="credits"),
    path("robots.txt", views.robots, name="robots"),
    path("salud/", views.health, name="health"),
    path("favicon.ico", views.favicon, name="favicon"),
]
