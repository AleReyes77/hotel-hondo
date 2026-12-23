from django.urls import path

from apps.bookings import views

app_name = "bookings"
urlpatterns = [
    path("reservar/", views.book_view, name="book"),
    path("mi-reserva/", views.lookup_view, name="lookup"),
    path("reserva/<uuid:token>/", views.detail_view, name="detail"),
    path("reserva/<uuid:token>/cancelar/", views.cancel_view, name="cancel"),
    path("api/calendario/<slug:slug>/", views.calendar_view, name="calendar"),
    path("api/cotizar/", views.quote_view, name="quote"),
]
