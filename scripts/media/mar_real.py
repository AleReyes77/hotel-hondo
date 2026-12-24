"""Prepara el mar y las medusas de la escena 3D a partir de grabaciones reales.

    python scripts/media/mar_real.py mar     <originales> <salida>
    python scripts/media/mar_real.py medusas <originales> <salida>

Deja un video sin pérdida (`mar.mkv`, `medusas.mkv`) y su primer cuadro en .webp. Las versiones
para la web se codifican después con `montar_mar.sh`. Los originales no se guardan en el
repositorio: están enlazados en docs/CREDITOS.md.

El mar es un solo video con dos tomas apiladas, para decodificar una vez en lugar de dos:
arriba, olas a ras de agua; abajo, el sol visto desde el fondo. Las medusas van en cuatro
celdas sobre negro, y la escena las suma a la luz del agua.
"""

import sys
from collections.abc import Callable, Iterator
from pathlib import Path

import cv2
import numpy as np

FPS = 24
FRAMES = 168  # siete segundos de bucle
FADE = 24  # el final se funde con el principio
WIDTH = 1280
ABOVE, BELOW = 528, 624

Frame = np.ndarray


def read(path: Path, start: float, end: float, use: Callable[[int, Frame], Frame]) -> list[Frame]:
    """Un tramo del clip, en segundos. Cada cuadro se reduce al leerlo: enteros no caben en memoria."""
    clip = cv2.VideoCapture(str(path))
    rate = clip.get(cv2.CAP_PROP_FPS)
    clip.set(cv2.CAP_PROP_POS_FRAMES, round(start * rate))
    frames = []
    for i in range(round((end - start) * rate)):
        ok, frame = clip.read()
        if not ok:
            break
        frames.append(use(i, frame))
    return frames


def between(a: Frame, b: Frame, t: float, flows: dict[str, Frame]) -> Frame:
    """Un cuadro intermedio siguiendo el movimiento, no mezclando: así la cámara lenta no se ve borrosa."""
    if t < 0.02:
        return a
    if not flows:
        # El movimiento se busca a media resolución: es igual de suave y cuatro veces más rápido.
        half = [
            cv2.resize(
                cv2.cvtColor(f, cv2.COLOR_BGR2GRAY),
                None,
                fx=0.5,
                fy=0.5,
                interpolation=cv2.INTER_AREA,
            )
            for f in (a, b)
        ]
        finder = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
        for name, (one, two) in {"ab": (half[0], half[1]), "ba": (half[1], half[0])}.items():
            flows[name] = cv2.resize(finder.calc(one, two, None), (a.shape[1], a.shape[0])) * 2
    h, w = a.shape[:2]
    x, y = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    ab, ba = flows["ab"], flows["ba"]
    left = cv2.remap(
        a, x - ab[..., 0] * t, y - ab[..., 1] * t, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE
    )
    right = cv2.remap(
        b,
        x - ba[..., 0] * (1 - t),
        y - ba[..., 1] * (1 - t),
        cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_REPLICATE,
    )
    return cv2.addWeighted(left, 1 - t, right, t, 0)


def loop(frames: list[Frame]) -> Iterator[Frame]:
    """Estira el tramo a la duración del bucle y funde el final con el principio."""
    total = FRAMES + FADE
    flows: dict[int, dict[str, Frame]] = {}

    def at(i: int) -> Frame:
        p = i / (total - 1) * (len(frames) - 1)
        k = min(int(p), len(frames) - 2)
        for old in [n for n in flows if n < k - 1 and i >= FADE]:
            del flows[old]
        return between(frames[k], frames[k + 1], p - k, flows.setdefault(k, {}))

    opening = [at(i) for i in range(FADE)]
    for i in range(FADE, total):
        frame = at(i)
        if i >= FRAMES:
            t = (i - FRAMES + 1) / (FADE + 1)
            t = t * t * (3 - 2 * t)
            frame = cv2.addWeighted(frame, 1 - t, opening[i - FRAMES], t, 0)
        yield frame


def level(frames: list[Frame], height: float) -> list[Frame]:
    """Nivela el horizonte y lo deja a la misma altura: la cámara flotaba. Conserva un poco de vaivén."""
    h, w = frames[0].shape[:2]
    xs = np.arange(8, w - 8, 16)
    fits = []
    for frame in frames:
        light = cv2.GaussianBlur(frame[..., 2].astype(np.float32), (0, 0), 3)
        top = int(h * 0.55)
        drop = np.diff(light[top : int(h * 0.92)], axis=0)[:, xs]
        ys = drop.argmin(0) + top
        keep = np.abs(ys - np.median(ys)) < h * 0.05
        fits.append(np.polyfit(xs[keep] - w / 2, ys[keep], 1))
    lines = np.array(fits)
    kernel = np.ones(9) / 9
    smooth = np.stack(
        [np.convolve(np.pad(lines[:, i], 4, mode="edge"), kernel, "valid") for i in range(2)], 1
    )
    out = []
    for frame, (slope, y) in zip(frames, smooth, strict=True):
        turn = cv2.getRotationMatrix2D((w / 2, y), np.degrees(np.arctan(slope)), 1.0)
        turn[1, 2] += (height * h - y) * 0.8
        out.append(
            cv2.warpAffine(
                frame, turn, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE
            )
        )
    return out


def grade(frame: Frame, gain: tuple[float, float, float], gamma: float, saturation: float) -> Frame:
    """Revelado: ganancia por canal (azul, verde, rojo), gamma y saturación."""
    x = np.clip(frame.astype(np.float32) / 255 * np.array(gain, np.float32), 0, 1) ** gamma
    gray = x @ np.array([0.114, 0.587, 0.299], np.float32)
    return np.clip((gray[..., None] + (x - gray[..., None]) * saturation) * 255, 0, 255).astype(
        np.uint8
    )


def sea(source: Path) -> Iterator[Frame]:
    def fit(_: int, frame: Frame) -> Frame:
        return cv2.resize(frame, (WIDTH, 720), interpolation=cv2.INTER_AREA)

    above = level(read(source / "10820163.mp4", 9.45, 13.05, fit), 0.70)
    below = read(source / "2632737.mp4", 3.0, 7.2, fit)
    for top, bottom in zip(loop(above), loop(below), strict=True):
        yield np.vstack(
            [
                grade(top[720 - 88 - ABOVE : 720 - 88], (1.0, 1.06, 1.0), 0.94, 0.9),
                grade(bottom[:BELOW], (1.06, 1.12, 0.98), 0.72, 1.12),
            ]
        )


# Clip, tramo, centro inicial, ancho del encuadre, negro del fondo y ganancia por canal (azul, verde, rojo).
# A la última la alumbraba un foco rojo: se toma solo su luz y se le da un tono coral.
JELLIES = (
    ("6865614", 0.0, 3.9, (560, 960), 800, 10, (1.0, 1.0, 1.0)),
    ("34990277", 0.0, 4.4, (786, 560), 400, 16, (1.5, 1.5, 1.6)),
    ("4443825", 0.0, 3.9, (540, 1240), 760, 26, (1.25, 1.25, 1.2)),
    ("8950635", 1.0, 8.0, (985, 760), 520, 14, (0.62, 0.58, 1.1)),
)
RED_LIGHT = "8950635"
CELL = (320, 448)


def jelly(
    source: Path,
    name: str,
    start: float,
    end: float,
    center: tuple[int, int],
    width: int,
    black: int,
    gain: tuple[float, float, float],
) -> Iterator[Frame]:
    """Sigue a una medusa y la deja centrada y sola sobre negro."""
    clip, spots, shapes = source / f"{name}.mp4", [], []
    x, y = center[0] / 4, center[1] / 4

    def track(_: int, frame: Frame) -> Frame:
        nonlocal x, y
        small = cv2.resize(frame, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
        mask = cv2.dilate((small.max(2) > black + 14).astype(np.uint8), np.ones((7, 7), np.uint8))
        count, labels, stats, middles = cv2.connectedComponentsWithStats(mask)
        own = min(
            (i for i in range(1, count) if stats[i][4] > width / 2),
            key=lambda i: float(np.hypot(middles[i][0] - x, middles[i][1] - y)),
        )
        x, y = middles[own]
        spots.append((x * 4, y * 4))
        shapes.append(cv2.GaussianBlur((labels == own).astype(np.float32), (0, 0), 2.5))
        return mask

    read(clip, start, end, track)
    kernel = np.ones(15) / 15
    path = np.stack(
        [
            np.convolve(np.pad(np.array(spots)[:, i], 7, mode="edge"), kernel, "valid")
            for i in range(2)
        ],
        1,
    )
    s = CELL[0] / width

    def cut(i: int, frame: Frame) -> Frame:
        def place(image: Frame, scale: float) -> Frame:
            cx, cy = path[i]
            move = np.array(
                [[scale, 0, CELL[0] / 2 - cx * s], [0, scale, CELL[1] / 2 - cy * s]], np.float32
            )
            return cv2.warpAffine(image, move, CELL, flags=cv2.INTER_LINEAR)

        picture = place(cv2.GaussianBlur(frame, (0, 0), max(0.1, 0.4 / s)), s).astype(np.float32)
        if name == RED_LIGHT:
            picture = np.repeat(picture.max(2, keepdims=True), 3, axis=2)
        light = (
            np.clip(picture - black, 0, None)
            * np.array(gain, np.float32)
            * place(shapes[i], s * 4)[..., None]
        )
        return np.clip(light, 0, 255).astype(np.uint8)

    cells = read(clip, start, end, cut)
    # Los bordes de la celda se apagan: en la escena no puede verse el corte.
    edge = np.minimum(np.linspace(0, 1, CELL[0])[None], np.linspace(0, 1, CELL[1])[:, None])
    edge = np.minimum(edge, edge[::-1, ::-1])
    edge = np.clip(edge / 0.05, 0, 1)[..., None]
    for cell in loop(cells):
        yield (cell * edge).astype(np.uint8)


def jellies(source: Path) -> Iterator[Frame]:
    for cells in zip(*(jelly(source, *spec) for spec in JELLIES), strict=True):
        yield np.hstack(cells)


def main() -> None:
    what, source, target = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
    target.mkdir(parents=True, exist_ok=True)
    writer = None
    for i, frame in enumerate({"mar": sea, "medusas": jellies}[what](source)):
        if writer is None:
            size = (frame.shape[1], frame.shape[0])
            writer = cv2.VideoWriter(
                str(target / f"{what}.mkv"), cv2.VideoWriter_fourcc(*"FFV1"), FPS, size
            )
            cv2.imwrite(str(target / f"{what}.webp"), frame, [cv2.IMWRITE_WEBP_QUALITY, 86])
        writer.write(frame)
        if i % 42 == 0:
            cv2.imwrite(str(target / f"{what}-{i:03}.jpg"), frame)
    if writer:
        writer.release()


if __name__ == "__main__":
    main()
