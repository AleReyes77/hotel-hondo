from __future__ import annotations

import json
from decimal import Decimal
from typing import Any

from django import template
from django.templatetags.static import static
from django.utils.html import format_html
from django.utils.safestring import SafeString, mark_safe

from apps.bookings import metrics
from apps.hotel.models import RoomType

register = template.Library()


@register.filter
def usd(value: Decimal | float) -> str:
    """1234.5 → «US$1,234.50»; los importes enteros van sin decimales."""
    amount = Decimal(value)
    return f"US${amount:,.0f}" if amount == amount.to_integral_value() else f"US${amount:,.2f}"


@register.simple_tag
def photo(
    name: str, alt: str, sizes: str = "100vw", loading: str = "lazy", css: str = ""
) -> SafeString:
    """Una foto en dos tamaños. `alt` es obligatorio: sin él no se puede olvidar."""
    small, large = static(f"img/{name}-800.webp"), static(f"img/{name}-1600.webp")
    return format_html(
        '<img src="{}" srcset="{} 800w, {} 1600w" sizes="{}" alt="{}" class="{}" '
        'loading="{}" decoding="async">',
        large,
        small,
        large,
        sizes,
        alt,
        css,
        loading,
    )


@register.simple_tag
def eye_photo(kind: str, room: RoomType) -> str:
    """Recorte cuadrado que la escena 3D pinta en la ventana de cada habitación."""
    return static(f"img/{kind}-{room.slug}-ojo.webp")


@register.simple_tag
def json_ld(data: dict[str, Any]) -> SafeString:
    """Datos estructurados para buscadores. `<` va escapado: no pueden cerrar la etiqueta."""
    body = json.dumps(data, ensure_ascii=False).replace("<", "\\u003c")
    return mark_safe(f'<script type="application/ld+json">{body}</script>')  # noqa: S308


@register.inclusion_tag("admin/_summary.html", takes_context=True)
def hotel_summary(context: dict[str, Any]) -> dict[str, Any]:
    """Los ingresos solo los ve quien puede cambiar tarifas; la recepción ve la ocupación."""
    user = context["request"].user
    return {
        "summary": metrics.summary(),
        "sees_bookings": user.has_perm("bookings.view_booking"),
        "sees_money": user.has_perm("hotel.change_roomtype"),
    }
