from __future__ import annotations

from typing import ClassVar

from django.contrib import admin, messages
from django.db.models import QuerySet
from django.http import HttpRequest

from apps.bookings.models import Booking, BookingExtra
from apps.bookings.services import cancel_booking


class BookingExtraInline(admin.TabularInline):  # type: ignore[type-arg]
    model = BookingExtra
    extra = 0
    can_delete = False
    readonly_fields = ("extra", "name", "amount")

    def has_add_permission(self, request: HttpRequest, obj: object = None) -> bool:
        return False


@admin.register(Booking)
class BookingAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    """Fechas y precio no se editan aquí: cambiarlos sin mover las noches rompería el cupo."""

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
    search_fields = ("code", "guest_name", "guest_email")
    date_hierarchy = "check_in"
    list_select_related = ("room_type", "unit")
    inlines: ClassVar = [BookingExtraInline]
    actions = ("cancel_selected",)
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

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False

    def has_delete_permission(self, request: HttpRequest, obj: object = None) -> bool:
        return False

    @admin.action(description="Cancelar y liberar las noches")
    def cancel_selected(self, request: HttpRequest, queryset: QuerySet[Booking]) -> None:
        done = sum(cancel_booking(booking) for booking in queryset)
        self.message_user(request, f"Reservas canceladas: {done}.", messages.SUCCESS)
