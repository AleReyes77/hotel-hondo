"""Recorta el lomo y el vientre de una mantarraya real y los deja en la misma postura.

    python scripts/media/recortar_manta.py <originales> <salida.webp>

Salen dos celdas de 768 × 512, una sobre otra: arriba el lomo, abajo el vientre, con la cabeza hacia
arriba. La escena 3D las pega a las dos caras de una lámina que aletea. Los originales están en
docs/CREDITOS.md.
"""

import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from recortar_peces import bleed, matte

CELL = (768, 512)

# archivo; puntas de las alas, boca y arranque de la cola en la foto; dónde caen en la celda; cuánto se
# iguala la luz de un lado a otro; tonos que pasan a negro y a blanco; y contorno a mano.
SIDES = (
    (
        "lomo.jpg",
        ((331, 690), (1566, 608), (998, 293), (945, 905)),
        ((12, 314), (756, 314), (384, 100), (384, 470)),
        0.0,
        (6, 190),
        """835,153 855,165 862,190 860,225 880,240 900,265
        925,290 1000,293 1070,290 1083,262 1076,225 1075,170 1087,155 1102,175 1108,235 1135,262 1150,300 1155,320 1180,355
        1210,395 1270,438 1340,480 1420,520 1500,553 1545,575 1566,600 1562,611 1530,602 1480,602 1400,620 1320,642
        1250,665 1210,700 1150,760 1080,820 1020,862 985,885 955,905 930,903 905,880 850,840 790,790 740,740 700,700
        640,672 560,655 480,648 420,655 370,675 335,694 331,685 345,650 380,605 430,565 500,522 600,470 700,418 740,385
        780,340 810,310 815,265 830,245 815,215 822,165""",
    ),
    (
        "vientre.jpg",
        ((206, 1640), (1576, 1122), (638, 1030), (893, 2000)),
        ((12, 330), (756, 330), (384, 150), (384, 470)),
        0.75,
        (-20, 42),
        """556,938 602,959 624,1005 624,1030 653,1028
        638,1005 634,949 653,903 694,872 806,860 877,872 923,903 938,954 979,995 1040,1051 1102,1097 1173,1125 1275,1148
        1397,1166 1479,1168 1530,1153 1561,1134 1576,1119 1571,1142 1530,1188 1448,1265 1367,1336 1275,1428 1214,1520
        1153,1622 1102,1703 1040,1816 979,1918 938,1964 903,2004 887,1994 867,2009 816,1994 734,1948 653,1892 581,1826
        510,1765 408,1709 306,1673 219,1647 202,1632 240,1622 286,1561 337,1484 398,1397
        428,1306 449,1224 452,1183 437,1132 439,1081 474,1020 490,979 525,944""",
    ),
)


Points = tuple[tuple[int, int], ...]


def side(
    photo: Path, marks: Points, pose: Points, even: float, tones: tuple[int, int], outline: str
) -> np.ndarray:
    image = cv2.imread(str(photo))
    alpha = matte(image, outline)
    # El fondo de roca deja migas en el borde: la mediana las quita sin redondear las puntas.
    alpha = cv2.medianBlur((alpha * 255).astype(np.uint8), 13).astype(np.float32) / 255
    image = bleed(image, alpha).astype(np.float32)
    turn = cv2.getPerspectiveTransform(np.array(marks, np.float32), np.array(pose, np.float32))
    image, alpha = (cv2.GaussianBlur(layer, (0, 0), 0.8) for layer in (image, alpha))
    image = cv2.warpPerspective(
        image, turn, CELL, flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE
    )
    alpha = cv2.warpPerspective(alpha, turn, CELL, flags=cv2.INTER_LINEAR)
    # Solo el dibujo de la piel: el color lo pone el agua a la profundidad a la que nada.
    skin = cv2.cvtColor(np.clip(image, 0, 255).astype(np.uint8), cv2.COLOR_BGR2GRAY)
    skin = cv2.bilateralFilter(skin, 7, 22, 4).astype(np.float32)
    if even:
        inside = np.clip(alpha, 0, 1)
        around = cv2.GaussianBlur(skin * inside, (0, 0), 70) / np.maximum(
            cv2.GaussianBlur(inside, (0, 0), 70), 1e-3
        )
        skin -= around * even + (1 - even) * float(np.median(skin[inside > 0.9]))
    dark, pale = tones
    skin = np.clip((skin - dark) / (pale - dark), 0, 1) * 255
    return np.dstack([skin, skin, skin, np.clip(alpha, 0, 1) * 255]).astype(np.uint8)


def main() -> None:
    source, target = Path(sys.argv[1]), Path(sys.argv[2])
    sheet = np.vstack([side(source / name, *rest) for name, *rest in SIDES])
    Image.fromarray(sheet).save(target, quality=82, alpha_quality=90, method=6, exact=True)


if __name__ == "__main__":
    main()
