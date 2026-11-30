import math
import re
from typing import TypedDict


class LabFeatures(TypedDict):
    L: float
    a: float
    b: float


class ClassificationResult(TypedDict):
    season: str
    confidence: float
    scores: dict[str, float]


SEASON_CENTERS: dict[str, LabFeatures] = {
    "spring": {"L": 72, "a": 10, "b": 15},
    "summer": {"L": 68, "a": 0, "b": -5},
    "autumn": {"L": 50, "a": 14, "b": 20},
    "winter": {"L": 35, "a": -5, "b": -8},
}


def classify_season(lab: LabFeatures) -> ClassificationResult:
    distances: dict[str, float] = {}

    for season, center in SEASON_CENTERS.items():
        distance = math.sqrt(
            (lab["L"] - center["L"]) ** 2
            + (lab["a"] - center["a"]) ** 2 * 2
            + (lab["b"] - center["b"]) ** 2 * 2
        )
        distances[season] = distance

    best_season = min(distances, key=distances.get)
    worst_distance = max(distances.values())
    scores = {season: round((worst_distance - distance) / worst_distance, 3) for season, distance in distances.items()}
    total = sum(scores.values())
    confidence = round(scores[best_season] / total, 3) if total > 0 else 0.5

    return {
        "season": best_season,
        "confidence": confidence,
        "scores": scores,
    }


# --- hex 颜色支持（衣橱模块用）---

HEX_RE = re.compile(r"^#?[0-9a-fA-F]{6}$")

# 低饱和中性色阈值：chroma 低于此值（黑/白/灰/藏青/米色等）视为通用（universal），
# 数值可按实际效果微调。
NEUTRAL_CHROMA = 9.0


def hex_to_lab(hex_str: str) -> LabFeatures:
    """把 sRGB hex（如 '#F5DEB3'）转成 CIELAB（D65 参考白）。"""
    cleaned = hex_str.strip().lstrip("#").lower()
    if not HEX_RE.match(cleaned):
        raise ValueError(f"非法 hex 颜色: {hex_str!r}")

    value = int(cleaned, 16)
    r = ((value >> 16) & 0xFF) / 255.0
    g = ((value >> 8) & 0xFF) / 255.0
    b = (value & 0xFF) / 255.0

    def _linearize(channel: float) -> float:
        return channel / 12.92 if channel <= 0.04045 else ((channel + 0.055) / 1.055) ** 2.4

    r_l, g_l, b_l = _linearize(r), _linearize(g), _linearize(b)

    # sRGB -> XYZ（D65）
    x = r_l * 0.4124564 + g_l * 0.3575761 + b_l * 0.1804375
    y = r_l * 0.2126729 + g_l * 0.7151522 + b_l * 0.0721750
    z = r_l * 0.0193339 + g_l * 0.1191920 + b_l * 0.9503041

    # XYZ -> CIELAB（D65 参考白）
    delta = 6 / 29

    def _f(t: float) -> float:
        return t ** (1 / 3) if t > delta**3 else t / (3 * delta * delta) + 4 / 29

    f_x = _f(x / 0.95047)
    f_y = _f(y / 1.0)
    f_z = _f(z / 1.08883)

    return LabFeatures(
        L=round(116 * f_y - 16, 2),
        a=round(500 * (f_x - f_y), 2),
        b=round(200 * (f_y - f_z), 2),
    )


def chroma_of(lab: LabFeatures) -> float:
    """CIELAB 彩度 sqrt(a^2 + b^2)。"""
    return round(math.sqrt(lab["a"] ** 2 + lab["b"] ** 2), 2)


def classify_hex(hex_str: str) -> tuple[str, LabFeatures, float]:
    """hex -> CIELAB -> 季型。低饱和中性色归为 universal。

    返回 (season, lab, chroma)。
    """
    lab = hex_to_lab(hex_str)
    chroma = chroma_of(lab)
    season: str = classify_season(lab)["season"]
    if chroma < NEUTRAL_CHROMA:
        season = "universal"
    return season, lab, chroma
