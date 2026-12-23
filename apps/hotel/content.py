"""Textos de la portada que no cambian con las reservas."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Question:
    ask: str
    answer: str


@dataclass(frozen=True, slots=True)
class Outing:
    name: str
    text: str
    photo: str
    alt: str


QUESTIONS = (
    Question(
        "¿Cómo se baja?",
        "En un ascensor seco o por la escalera en espiral. No hace falta nadar, ni bucear, ni "
        "mojarse el pelo.",
    ),
    Question(
        "¿Se siente la presión?",
        "No. El interior se mantiene a la misma presión que la superficie, desde la recepción "
        "hasta la última habitación. Puedes subir y bajar las veces que quieras.",
    ),
    Question(
        "¿Puedo volar al día siguiente?",
        "Sí. Dormir aquí no afecta a tu vuelo. Si además buceas, espera 18 horas antes de subir "
        "a un avión.",
    ),
    Question(
        "¿Y si me agobian los espacios cerrados?",
        "Empieza por Arrecife, la más luminosa y la más cercana a la superficie. La terraza de "
        "arriba está abierta toda la noche.",
    ),
    Question(
        "¿Pueden venir niños?",
        "A partir de los seis años, en Arrecife y Veril. Las ventanas no se abren y las esclusas "
        "tienen llave.",
    ),
    Question(
        "¿Qué pasa si hay tormenta?",
        "A ocho metros el oleaje casi no se nota. Si hay aviso de huracán cerramos, te "
        "trasladamos a tierra y te devolvemos el importe completo.",
    ),
)

OUTINGS = (
    Outing(
        "Apnea al amanecer",
        "Una hora con instructor, a pulmón, cuando el agua está más quieta.",
        "apnea",
        "Una persona hace apnea entre rayos de luz en agua azul oscura",
    ),
    Outing(
        "Buceo nocturno",
        "Sales por la esclusa con una linterna. Dos inmersiones y chocolate caliente al volver.",
        "mar-penumbra",
        "Siluetas de roca y coral bajo una luz que llega desde la superficie",
    ),
    Outing(
        "El vivero de coral",
        "Plantas un fragmento de coral cuerno de alce y te mandamos su foto cada año.",
        "cardumen",
        "Una buceadora en apnea junto a un cardumen sobre el arrecife",
    ),
)
