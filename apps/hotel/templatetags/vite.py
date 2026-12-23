"""Enlaza en las plantillas los archivos que genera Vite."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from django import template
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.utils.html import format_html, format_html_join
from django.utils.safestring import SafeString

register = template.Library()


@lru_cache(maxsize=4)
def _read(path: Path, _modified: float) -> dict[str, Any]:
    data: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    return data


def manifest() -> dict[str, Any]:
    path: Path = settings.VITE_MANIFEST
    if not path.exists():
        raise ImproperlyConfigured("Falta compilar la interfaz: ejecuta «npm run build».")
    return _read(path, path.stat().st_mtime)


@register.simple_tag
def vite(entry: str) -> SafeString:
    """CSS, precargas y script de una entrada.

    No pasa por `static()`: los módulos se importan entre sí por el nombre que les dio Vite, y
    servir la entrada con otro nombre cargaría el mismo módulo dos veces.
    """
    data = manifest()
    chunk = data[entry]
    base = f"{settings.STATIC_URL}dist/"
    imports = [data[name] for name in chunk.get("imports", [])]
    styles = [css for part in [*imports, chunk] for css in part.get("css", [])]
    return format_html(
        "{}{}{}",
        format_html_join(
            "", '<link rel="stylesheet" href="{}{}">', ((base, css) for css in styles)
        ),
        format_html_join(
            "", '<link rel="modulepreload" href="{}{}">', ((base, part["file"]) for part in imports)
        ),
        format_html('<script type="module" src="{}{}"></script>', base, chunk["file"]),
    )


@register.simple_tag
def vite_font(ending: str) -> SafeString:
    """Precarga una fuente buscándola por el final de su ruta original."""
    for source, chunk in manifest().items():
        if source.endswith(ending):
            return format_html(
                '<link rel="preload" as="font" type="font/woff2" href="{}dist/{}" crossorigin>',
                settings.STATIC_URL,
                chunk["file"],
            )
    return SafeString("")
