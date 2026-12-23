"""Vistas de reserva. Las mismas rutas sirven al formulario normal y al que usa JavaScript."""

from __future__ import annotations

from datetime import date, datetime
from uuid import UUID, uuid4

from django.http import HttpRequest, HttpResponse, HttpResponseRedirect, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET, require_POST

from apps.bookings.forms import BookingForm, LookupForm, StayForm
from apps.bookings.models import Booking
from apps.bookings.services import (
    NoAvailabilityError,
    cancel_booking,
    create_booking,
    free_units,
    month_calendar,
    quote_for,
)
from apps.bookings.throttle import throttle
from apps.hotel.models import RoomType

SOLD_OUT = (
    "Esa habitación acaba de ocuparse en esas fechas. Prueba otras noches u otra profundidad."
)


def wants_json(request: HttpRequest) -> bool:
    return request.headers.get("Accept", "").startswith("application/json")


def parse_month(raw: str) -> date | None:
    try:
        return datetime.strptime(raw, "%Y-%m").date()
    except ValueError:
        return None


@require_GET
@never_cache
def calendar_view(request: HttpRequest, slug: str) -> JsonResponse:
    room = get_object_or_404(RoomType.objects.active(), slug=slug)
    today = timezone.localdate()
    month = parse_month(request.GET.get("mes", today.strftime("%Y-%m")))
    if month is None or not today.year <= month.year <= today.year + 2:
        return JsonResponse({"errors": {"mes": ["Usa el formato AAAA-MM."]}}, status=400)
    return JsonResponse({"days": month_calendar(room, month.year, month.month)})


@require_GET
@never_cache
def quote_view(request: HttpRequest) -> JsonResponse:
    form = StayForm(request.GET)
    if not form.is_valid():
        return JsonResponse({"errors": form.errors}, status=400)
    stay = form.to_request()
    available = free_units(stay.room, stay.check_in, stay.check_out).exists()
    return JsonResponse({"available": available, **quote_for(stay).as_json()})


@throttle("booking", limit=10, seconds=60)
@never_cache
def book_view(request: HttpRequest) -> HttpResponse:
    if request.method != "POST":
        initial = {"idempotency_key": uuid4(), "guests": 2, "room": request.GET.get("habitacion")}
        return render(request, "bookings/book.html", {"form": BookingForm(initial=initial)})

    form = BookingForm(request.POST)
    if form.is_valid():
        try:
            booking = create_booking(form.to_request())
        except NoAvailabilityError:
            form.add_error(None, SOLD_OUT)
        else:
            url = booking.get_absolute_url()
            if wants_json(request):
                return JsonResponse({"url": url, "code": booking.code}, status=201)
            return HttpResponseRedirect(url)

    status = 409 if form.non_field_errors() else 400
    if wants_json(request):
        return JsonResponse({"errors": form.errors}, status=status)
    return render(request, "bookings/book.html", {"form": form}, status=status)


@require_GET
@never_cache
def detail_view(request: HttpRequest, token: UUID) -> HttpResponse:
    booking = get_object_or_404(
        Booking.objects.select_related("room_type", "unit").prefetch_related("extras"), token=token
    )
    return render(request, "bookings/detail.html", {"booking": booking})


@require_POST
def cancel_view(request: HttpRequest, token: UUID) -> HttpResponse:
    booking = get_object_or_404(Booking, token=token)
    if booking.can_be_cancelled:
        cancel_booking(booking)
    return redirect(booking)


@throttle("lookup", limit=8, seconds=60)
@never_cache
def lookup_view(request: HttpRequest) -> HttpResponse:
    form = LookupForm(request.POST or None)
    if request.method == "POST" and form.is_valid():
        booking = Booking.objects.filter(
            code=form.cleaned_data["code"], guest_email__iexact=form.cleaned_data["email"]
        ).first()
        if booking:
            return redirect(booking)
        form.add_error(None, "No encontramos una reserva con ese código y ese correo.")
    return render(request, "bookings/lookup.html", {"form": form})
