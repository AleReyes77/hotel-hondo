"""Revela las fotos con un mismo tratamiento de color y las exporta en WebP.

Las fotos vienen de autores distintos (ver docs/CREDITOS.md). Sin este paso, unas tiran a
violeta y otras a verde, y el sitio parece un banco de imágenes. Aquí todos los azules se
llevan al mismo turquesa y las sombras al mismo azul abismo.

Uso: python revelar_fotos.py <carpeta de originales> <carpeta de salida>
"""

from __future__ import annotations

import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

ABISMO = np.array([4, 19, 43], dtype=np.float32) / 255
ANCHOS = (1600, 800)

# nombre: (exposición, saturación, fuerza del tinte en sombras, sin corrección de tono)
AJUSTES: dict[str, tuple[float, float, float, bool]] = {
    "cama-arrecife": (0.82, 0.92, 0.55, True),
    "cama-veril": (0.92, 0.88, 0.70, True),
    "cama-penumbra": (1.12, 0.92, 0.70, True),
    "cama-fondo": (1.55, 1.05, 0.70, True),
    "plato": (1.05, 0.90, 0.70, True),
    "velas": (0.88, 0.80, 0.65, True),
    "arrecife-color": (1.02, 1.05, 0.10, True),
    "vista-veril": (0.92, 0.72, 0.60, False),
    "vista-fondo": (0.95, 0.80, 0.55, False),
}

# Recortes cuadrados para las ventanas de la escena 3D: centro (x, y) en fracción de la foto.
OJOS: dict[str, tuple[float, float]] = {
    "cama-arrecife": (0.45, 0.5),
    "cama-veril": (0.5, 0.56),
    "cama-penumbra": (0.5, 0.46),
    "cama-fondo": (0.52, 0.5),
    "vista-arrecife": (0.5, 0.68),
    "vista-veril": (0.5, 0.5),
    "vista-penumbra": (0.62, 0.5),
    "vista-fondo": (0.47, 0.5),
}


def corregir_tono(rgb: np.ndarray) -> np.ndarray:
    """Gira los azules violáceos hacia el turquesa sin tocar los cálidos."""
    maximo, minimo = rgb.max(-1), rgb.min(-1)
    croma = maximo - minimo + 1e-6
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    tono = (
        np.where(
            maximo == r,
            ((g - b) / croma) % 6,
            np.where(maximo == g, (b - r) / croma + 2, (r - g) / croma + 4),
        )
        * 60
    )
    # 200° es el azul de la marca; todo lo que cae entre 175° y 280° se comprime hacia él.
    peso = np.clip((tono - 170) / 15, 0, 1) * np.clip((290 - tono) / 15, 0, 1)
    nuevo = tono + (200 + (tono - 200) * 0.35 - tono) * peso
    h = (nuevo / 60) % 6
    x = croma * (1 - np.abs(h % 2 - 1))
    z = np.zeros_like(x)
    tramo = h.astype(int)
    canales = [
        (croma, x, z),
        (x, croma, z),
        (z, croma, x),
        (z, x, croma),
        (x, z, croma),
        (croma, z, x),
    ]
    salida = np.zeros_like(rgb)
    for i, (cr, cg, cb) in enumerate(canales):
        m = tramo == i
        salida[..., 0][m], salida[..., 1][m], salida[..., 2][m] = cr[m], cg[m], cb[m]
    return salida + minimo[..., None]


def revelar(origen: Path, destino: Path) -> str:
    exposicion, saturacion, tinte, conservar = AJUSTES.get(origen.stem, (0.97, 0.88, 0.5, False))
    foto = Image.open(origen).convert("RGB")
    if foto.width > ANCHOS[0]:
        foto = foto.resize((ANCHOS[0], round(foto.height * ANCHOS[0] / foto.width)), Image.LANCZOS)
    rgb = np.asarray(foto, dtype=np.float32) / 255
    if not conservar:
        rgb = corregir_tono(rgb)
    luz = (rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32))[..., None]
    rgb = luz + (rgb - luz) * saturacion
    rgb = np.clip(rgb * exposicion, 0, 1)
    sombra = np.clip(1 - luz * 3.2, 0, 1) ** 1.5 * tinte
    rgb = rgb * (1 - sombra * 0.6) + ABISMO * sombra
    final = Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8))
    for ancho in ANCHOS:
        copia = (
            final
            if final.width <= ancho
            else final.resize((ancho, round(final.height * ancho / final.width)), Image.LANCZOS)
        )
        copia.save(destino / f"{origen.stem}-{ancho}.webp", quality=78, method=5)
    if centro := OJOS.get(origen.stem):
        lado = min(final.size)
        izquierda = min(max(round(final.width * centro[0] - lado / 2), 0), final.width - lado)
        arriba = min(max(round(final.height * centro[1] - lado / 2), 0), final.height - lado)
        ventana = (izquierda, arriba, izquierda + lado, arriba + lado)
        final.crop(ventana).resize((1000, 1000), Image.LANCZOS).save(
            destino / f"{origen.stem}-ojo.webp", quality=80, method=5
        )
    return f"{origen.stem} {final.width}x{final.height}"


def main() -> None:
    origen, destino = Path(sys.argv[1]), Path(sys.argv[2])
    destino.mkdir(parents=True, exist_ok=True)
    fotos = sorted(origen.glob("*.jpg"))
    with ProcessPoolExecutor(max_workers=4) as grupo:
        for linea in grupo.map(revelar, fotos, [destino] * len(fotos)):
            print(linea)


if __name__ == "__main__":
    main()
