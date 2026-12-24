"""Recorta peces reales de las grabaciones y los reúne en una sola imagen con transparencia.

    python scripts/media/recortar_peces.py <originales> <salida.webp>

Cada pez queda horizontal, mirando a la izquierda, en una celda de 512 × 256. La escena 3D pega
cada celda sobre un cuerpo curvo y lo hace nadar. Los originales están en docs/CREDITOS.md.
"""

import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

CELL = (512, 256)
COLUMNS = 2

# archivo, cuadro, recorte (x, y, ancho, alto), giro en grados, exposición y contorno a mano dentro del recorte.
# El contorno solo guía: el borde fino sale de la propia foto.
JACKS, BARRACUDAS = "8837876.mp4", "34158735.mp4"
FISH = (
    (
        JACKS,
        183,
        (1110, 400, 800, 360),
        0.0,
        1.25,
        """31,188 55,155 90,125 130,102 180,85 240,77 300,75 345,79 385,66
        430,60 460,63 462,72 435,80 405,92 440,105 490,135 530,162 560,183 590,183 615,170 650,140 700,110 755,92 772,95
        765,108 725,130 690,160 662,192 656,205 675,245 710,285 745,318 738,326 715,318 675,290 640,250 612,215 592,208
        560,208 520,228 480,255 440,278 430,288 470,298 480,305 465,311 430,308 390,296 350,284 300,280 250,280 200,274
        150,262 100,248 60,225 33,208""",
    ),
    (
        JACKS,
        246,
        (430, 370, 700, 330),
        0.0,
        1.25,
        """33,150 38,133 50,110 80,82 120,62 170,49 220,46 280,50 335,58 370,44
        425,39 434,47 425,56 390,66 430,90 470,122 505,152 530,166 548,166 575,145 620,112 660,94 668,100 655,115 625,140
        600,170 598,180 615,225 650,280 645,291 625,286 590,245 560,205 545,192 520,192 490,202 445,228 400,247 425,272
        430,288 415,294 380,282 345,262 300,250 240,247 180,237 120,220 75,198 45,175""",
    ),
    (
        JACKS,
        24,
        (20, 190, 660, 290),
        0.0,
        1.4,
        """14,180 18,155 28,130 50,108 90,82 140,65 200,55 260,51 305,52 340,42 380,38
        386,45 365,58 345,66 395,82 440,108 475,125 505,128 520,122 540,95 565,60 590,38 600,42 590,70 572,100 563,125
        570,148 600,180 634,208 630,215 605,210 565,185 530,152 505,147 480,157 430,187 395,205 430,226 435,235 420,240
        385,234 340,228 290,225 230,227 247,245 243,253 225,250 195,228 140,220 80,208 30,197 15,188""",
    ),
    (
        JACKS,
        48,
        (420, 160, 520, 300),
        0.0,
        1.5,
        """42,180 46,160 56,130 80,108 120,90 170,79 230,76 290,79 320,62 350,55 357,62
        340,75 325,88 370,108 410,138 435,143 450,125 462,85 475,45 482,36 486,42 476,90 462,130 460,155 470,190 491,235
        485,240 475,235 455,200 438,162 425,158 400,175 355,203 315,226 350,240 367,250 362,257 340,253 305,235 260,228
        215,232 212,253 203,257 190,245 172,228 120,218 80,205 45,190""",
    ),
    (
        BARRACUDAS,
        320,
        (1240, 20, 560, 250),
        16.0,
        1.0,
        """48,216 75,197 105,175 150,155 200,135 260,108 320,90 380,77 430,68
        455,63 490,40 520,25 517,35 500,55 478,75 475,85 500,98 535,106 540,112 510,108 475,97 455,92 420,103 370,118
        310,138 250,160 200,183 150,202 100,212 60,219""",
    ),
    (
        BARRACUDAS,
        16,
        (1090, 30, 560, 200),
        -3.0,
        1.0,
        """76,75 100,69 130,64 150,58 180,58 230,55 300,56 360,60 385,53 405,48
        402,55 390,65 430,78 465,84 495,75 532,60 530,70 508,90 498,103 508,130 520,152 512,150 492,125 475,108 450,105
        400,108 330,108 260,106 200,103 150,99 110,85 82,79""",
    ),
    (
        BARRACUDAS,
        200,
        (1080, 0, 540, 170),
        10.0,
        1.0,
        """54,128 80,112 110,95 150,78 200,65 250,52 310,44 370,40 425,40 445,37
        465,22 490,8 487,20 465,38 450,52 470,65 492,84 485,83 455,68 435,62 400,68 340,80 280,95 220,110 160,122
        110,129 70,131""",
    ),
    ("surgeon.jpg", 0, (700, 560, 1940, 1010), 0.0, 1.15, ""),
)


def load(path: Path, frame: int) -> np.ndarray:
    if path.suffix == ".jpg":
        return cv2.imread(str(path))
    clip = cv2.VideoCapture(str(path))
    clip.set(cv2.CAP_PROP_POS_FRAMES, frame)
    return clip.read()[1]


def biggest(mask: np.ndarray) -> np.ndarray:
    """La mancha principal, sin agujeros: fuera motas de polvo y otros peces."""
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    out = np.zeros_like(mask)
    cv2.drawContours(out, [max(contours, key=cv2.contourArea)], -1, 1, -1)
    return out


def matte(image: np.ndarray, outline: str) -> np.ndarray:
    """Transparencia del pez. En la franja del borde compara cada punto con el pez y el agua más cercanos."""
    h, w = image.shape[:2]
    if outline:
        points = np.array([[float(n) for n in p.split(",")] for p in outline.split()], np.float32)
        shape = np.zeros((h, w), np.uint8)
        cv2.fillPoly(shape, [np.round(points).astype(np.int32)], 1)
    else:
        mask = np.zeros((h, w), np.uint8)
        margin = (round(w * 0.06), round(h * 0.08), round(w * 0.88), round(h * 0.84))
        cv2.grabCut(
            image, mask, margin, np.zeros((1, 65)), np.zeros((1, 65)), 7, cv2.GC_INIT_WITH_RECT
        )
        shape = np.isin(mask, (cv2.GC_FGD, cv2.GC_PR_FGD)).astype(np.uint8)
        shape = biggest(cv2.morphologyEx(shape, cv2.MORPH_OPEN, np.ones((9, 9), np.uint8)))
    r = max(2, round(w / 200))
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    inner, outer = cv2.erode(shape, disc), cv2.dilate(shape, disc)

    def near(where: np.ndarray) -> np.ndarray:
        weight = where.astype(np.float32)
        total = cv2.GaussianBlur(image.astype(np.float32) * weight[..., None], (0, 0), r * 2)
        return total / np.maximum(cv2.GaussianBlur(weight, (0, 0), r * 2), 1e-4)[..., None]

    fish, water = near(inner), near(1 - outer)
    axis = fish - water
    alpha = ((cv2.GaussianBlur(image, (0, 0), 0.8) - water) * axis).sum(2) / np.maximum(
        (axis**2).sum(2), 60
    )
    # Donde pez y agua se parecen, manda el contorno.
    trust = np.clip(np.linalg.norm(axis, axis=2) / 60, 0, 1)
    drawn = cv2.GaussianBlur(shape.astype(np.float32), (0, 0), r * 0.5)
    alpha = np.clip(alpha * 1.25 - 0.1, 0, 1) * trust + drawn * (1 - trust)
    return np.where(inner > 0, 1, np.where(outer > 0, alpha, 0)).astype(np.float32)


def bleed(image: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """Extiende el color del pez hacia afuera: sin esto, el borde arrastra el color del fondo original."""
    inside = (cv2.erode((alpha > 0.9).astype(np.uint8), np.ones((3, 3), np.uint8))).astype(
        np.float32
    )
    color, weight = image.astype(np.float32) * inside[..., None], inside.copy()
    total, seen = color.copy(), weight.copy()
    for size in (2, 4, 8, 16, 32, 64):
        wide = cv2.GaussianBlur(color, (0, 0), size)
        base = cv2.GaussianBlur(weight, (0, 0), size)
        fill = (seen < 0.5) & (base > 1e-3)
        total[fill] = wide[fill] / base[fill][..., None]
        seen[fill] = 1
    return np.where(inside[..., None] > 0, image, total)


def fish(
    source: Path,
    name: str,
    frame: int,
    box: tuple[int, int, int, int],
    turn: float,
    light: float,
    outline: str,
) -> np.ndarray:
    x, y, w, h = box
    image = load(source / name, frame)[y : y + h, x : x + w]
    alpha = matte(image, outline)
    image = np.clip(bleed(image, alpha) * light, 0, 255)
    spin = cv2.getRotationMatrix2D((image.shape[1] / 2, image.shape[0] / 2), -turn, 1)
    size = (image.shape[1], image.shape[0])
    image = cv2.warpAffine(
        image.astype(np.float32), spin, size, flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
    )
    alpha = cv2.warpAffine(alpha, spin, size, flags=cv2.INTER_LINEAR)
    ys, xs = np.where(alpha > 0.2)
    cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
    s = min((CELL[0] - 24) / np.ptp(xs), (CELL[1] - 16) / np.ptp(ys))
    move = np.array([[s, 0, CELL[0] / 2 - cx * s], [0, s, CELL[1] / 2 - cy * s]], np.float32)
    if s < 0.7:
        image, alpha = (cv2.GaussianBlur(layer, (0, 0), 0.4 / s) for layer in (image, alpha))
    image = cv2.warpAffine(
        image, move, CELL, flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
    )
    alpha = cv2.warpAffine(alpha, move, CELL, flags=cv2.INTER_LINEAR)
    return np.dstack([np.clip(image, 0, 255), np.clip(alpha, 0, 1) * 255]).astype(np.uint8)


def main() -> None:
    source, target = Path(sys.argv[1]), Path(sys.argv[2])
    cells = [fish(source, *spec) for spec in FISH]
    rows = [np.hstack(cells[i : i + COLUMNS]) for i in range(0, len(cells), COLUMNS)]
    sheet = np.vstack(rows)
    # `exact` conserva el color bajo la transparencia: la tarjeta gráfica lo mezcla en el borde.
    Image.fromarray(cv2.cvtColor(sheet, cv2.COLOR_BGRA2RGBA)).save(
        target, quality=84, alpha_quality=90, method=6, exact=True
    )


if __name__ == "__main__":
    main()
