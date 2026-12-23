from typing import Any

from django.conf import settings
from django.http import HttpRequest


def hotel(request: HttpRequest) -> dict[str, Any]:
    """Datos que todas las plantillas necesitan."""
    return {
        "demo": settings.DEMO_MODE,
        "rules": settings.HOTEL,
        "canonical": request.build_absolute_uri(request.path),
        "origin": f"{request.scheme}://{request.get_host()}",
    }
