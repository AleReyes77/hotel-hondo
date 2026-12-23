from django.contrib import admin

from apps.hotel.models import Extra, RoomType, RoomUnit, Season

admin.site.site_header = "Hotel Hondo"
admin.site.site_title = "Hotel Hondo"
admin.site.index_title = "Panel del hotel"


class RoomUnitInline(admin.TabularInline):  # type: ignore[type-arg]
    model = RoomUnit
    extra = 0


@admin.register(RoomType)
class RoomTypeAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    list_display = ("name", "depth_m", "base_rate", "max_guests", "is_active")
    list_editable = ("base_rate", "is_active")
    inlines = (RoomUnitInline,)


@admin.register(Season)
class SeasonAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    list_display = ("name", "starts_on", "ends_on", "multiplier")
    list_editable = ("multiplier",)


@admin.register(Extra)
class ExtraAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    list_display = ("name", "price", "charge", "order", "is_active")
    list_editable = ("price", "order", "is_active")
