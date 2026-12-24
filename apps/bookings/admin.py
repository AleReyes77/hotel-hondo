"""El panel de la recepción."""

from __future__ import annotations

from collections.abc import Callable
from datetime import date, timedelta
from typing import Any, ClassVar
from uuid import uuid4

from django import forms
from django.contrib import admin, messages
from django.core.exceptions import PermissionDenied
from django.db.models import Model, QuerySet
from django.http import HttpRequest, HttpResponse, HttpResponseRedirect
from django.shortcuts import get_object_or_404, render
from django.urls import URLPattern, path, reverse
from django.utils import timezone
from django.utils.dateparse import parse_date

from apps.bookings import board
from apps.bookings.export import bookings_csv
from apps.bookings.forms import ChangeStayForm, ClosureForm, DeskBookingForm
from apps.bookings.models import Booking, BookingExtra, Closure
from apps.bookings.services import (
    CancelledBookingError,
    NoAvailabilityError,
    cancel_booking,
    change_booking,
    close_unit,
    create_booking,
    forget_guest,
)

BOARD_DAYS = 28
FULL = "No queda una misma habitación libre todas esas noches. Prueba otras fechas u otro tipo."


class BookingExtraInline(admin.TabularInline):  # type: ignore[type-arg]
    model = BookingExtra
    extra = 0
    can_delete = False
    readonly_fields = ("extra", "name", "amount")

    def has_add_permission(self, request: HttpRequest, obj: object = None) -> bool:
        return False


class DeskAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    """Pantallas cuyo formulario pasa por los servicios de reservas, no directo a la tabla."""

    def desk_page(
        self,
        request: HttpRequest,
        form: forms.BaseForm,
        save: Callable[[], Model],
        **context: Any,
    ) -> HttpResponse:
        if request.method == "POST" and form.is_valid():
            try:
                saved = save()
            except NoAvailabilityError:
                form.add_error(None, FULL)
            else:
                page = f"admin:{self.opts.app_label}_{self.opts.model_name}_change"
                return HttpResponseRedirect(reverse(page, args=[saved.pk]))
        context = {**self.admin_site.each_context(request), "opts": self.opts, **context}
        status = 400 if form.errors else 200
        return render(request, "admin/desk_form.html", {**context, "form": form}, status=status)


@admin.register(Booking)
class BookingAdmin(DeskAdmin):
    """Fechas y precio no se editan en la ficha: cambian juntos en «Cambiar estancia»."""

    list_display = (
        "code",
        "guest_name",
        "room_type",
        "unit",
        "check_in",
        "check_out",
        "total",
        "status",
    )
    list_filter = ("status", "room_type", "check_in")
    search_fields = ("code", "guest_name", "guest_email", "guest_phone")
    date_hierarchy = "check_in"
    list_select_related = ("room_type", "unit")
    inlines: ClassVar = [BookingExtraInline]
    actions = ("export_selected", "cancel_selected", "forget_selected")
    fieldsets = (
        (None, {"fields": ("code", "status", "created_at", "cancelled_at")}),
        ("Huésped", {"fields": ("guest_name", "guest_email", "guest_phone", "notes")}),
        ("Estancia", {"fields": ("room_type", "unit", "check_in", "check_out", "guests")}),
        (
            "Importe en dólares",
            {"fields": ("nights_total", "discount", "extras_total", "tax", "total")},
        ),
    )
    readonly_fields = (
        "code",
        "status",
        "room_type",
        "unit",
        "check_in",
        "check_out",
        "guests",
        "nights_total",
        "discount",
        "extras_total",
        "tax",
        "total",
        "created_at",
        "cancelled_at",
    )

    def has_delete_permission(self, request: HttpRequest, obj: object = None) -> bool:
        return False

    def get_urls(self) -> list[URLPattern]:
        wrap = self.admin_site.admin_view
        return [
            path("ocupacion/", wrap(self.board_view), name="bookings_board"),
            path("<int:pk>/estancia/", wrap(self.stay_view), name="bookings_stay"),
            *super().get_urls(),
        ]

    # --- Pantallas propias -----------------------------------------------------------------------

    def add_view(
        self, request: HttpRequest, form_url: str = "", extra_context: dict[str, Any] | None = None
    ) -> HttpResponse:
        if not self.has_add_permission(request):
            raise PermissionDenied
        initial = {
            "idempotency_key": uuid4(),
            "guests": 2,
            "check_in": _day(request.GET.get("entrada", "")),
            "room": request.GET.get("tipo"),
        }
        form = DeskBookingForm(request.POST or None, initial=initial)

        def save() -> Booking:
            booking = create_booking(form.to_request())
            self.log_addition(request, booking, "Reserva anotada en recepción.")
            messages.success(request, f"Reserva {booking.code} creada. Ya salió el correo.")
            return booking

        return self.desk_page(request, form, save, title="Nueva reserva", button="Reservar")

    def stay_view(self, request: HttpRequest, pk: int) -> HttpResponse:
        booking = get_object_or_404(Booking, pk=pk)
        if not self.has_change_permission(request, booking):
            raise PermissionDenied
        ficha = HttpResponseRedirect(reverse("admin:bookings_booking_change", args=[pk]))
        if booking.is_cancelled:
            messages.error(request, "Una reserva cancelada no se cambia: haz una nueva.")
            return ficha
        form = ChangeStayForm(request.POST or None, booking=booking)

        def save() -> Booking:
            changed = change_booking(booking, form.to_request())
            self.log_change(request, changed, "Estancia cambiada.")
            messages.success(
                request,
                f"Estancia cambiada: habitación {changed.unit}. "
                f"El total pasa de US${booking.total} a US${changed.total}.",
            )
            return changed

        try:
            return self.desk_page(
                request,
                form,
                save,
                title=f"Cambiar la estancia {booking.code}",
                button="Guardar el cambio",
                note="El precio se calcula otra vez con las tarifas de hoy.",
            )
        except CancelledBookingError:  # la cancelaron mientras esta página estaba abierta
            messages.error(request, "La reserva se canceló hace un momento.")
            return ficha

    def board_view(self, request: HttpRequest) -> HttpResponse:
        if not self.has_view_permission(request):
            raise PermissionDenied
        today = timezone.localdate()
        start = _day(request.GET.get("desde", "")) or today
        step = timedelta(days=BOARD_DAYS)
        context = {
            **self.admin_site.each_context(request),
            "opts": self.opts,
            "title": "Ocupación",
            "today": today,
            "board": board.board(start, BOARD_DAYS),
            "before": start - step,
            "after": start + step,
            "lists": [
                ("Llegan hoy", board.arrivals(today)),
                ("Salen hoy", board.departures(today)),
                ("Siguen alojados", board.sleeping(today)),
            ],
        }
        return render(request, "admin/board.html", context)

    # --- Acciones sobre la lista -----------------------------------------------------------------

    @admin.action(description="Descargar en una hoja de cálculo (CSV)", permissions=["view"])
    def export_selected(self, request: HttpRequest, queryset: QuerySet[Booking]) -> HttpResponse:
        return bookings_csv(queryset.select_related("room_type", "unit"))

    @admin.action(description="Cancelar y liberar las noches", permissions=["change"])
    def cancel_selected(self, request: HttpRequest, queryset: QuerySet[Booking]) -> None:
        done = sum(cancel_booking(booking) for booking in queryset)
        self.message_user(request, f"Reservas canceladas: {done}.", messages.SUCCESS)

    @admin.action(description="Borrar los datos personales", permissions=["change"])
    def forget_selected(self, request: HttpRequest, queryset: QuerySet[Booking]) -> None:
        results = [forget_guest(booking) for booking in queryset]
        self.message_user(request, f"Reservas sin datos personales: {sum(results)}.")
        if kept := results.count(False):
            self.message_user(
                request,
                f"Sin tocar: {kept}. Su estancia no ha terminado; cancélalas primero.",
                messages.WARNING,
            )


def _day(text: str) -> date | None:
    """Una fecha escrita en la dirección, si es válida y razonable."""
    try:
        day = parse_date(text)
    except ValueError:  # bien escrita pero imposible, como 2026-02-31
        return None
    return day if day and 2000 <= day.year <= 2100 else None


@admin.register(Closure)
class ClosureAdmin(DeskAdmin):
    """Un cierre se crea o se borra; al borrarlo, sus noches vuelven a la venta."""

    list_display = ("unit", "starts_on", "ends_on", "reason")
    list_filter = ("unit__room_type",)
    list_select_related = ("unit",)
    date_hierarchy = "starts_on"

    def has_change_permission(self, request: HttpRequest, obj: object = None) -> bool:
        return False

    def add_view(
        self, request: HttpRequest, form_url: str = "", extra_context: dict[str, Any] | None = None
    ) -> HttpResponse:
        if not self.has_add_permission(request):
            raise PermissionDenied
        form = ClosureForm(request.POST or None)

        def save() -> Closure:
            closure = close_unit(form.save(commit=False))
            self.log_addition(request, closure, "Habitación cerrada.")
            messages.success(request, f"La habitación {closure.unit} no se vende esos días.")
            return closure

        return self.desk_page(request, form, save, title="Cerrar una habitación", button="Cerrar")
