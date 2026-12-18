#!/usr/bin/env python3
"""
Genera los recursos web de la marca asado a partir de los originales de brand/.

    python3 scripts/generar_marca.py

Requiere Pillow y NumPy (solo para desarrollo; no forman parte de la imagen).

Salidas:
- frontend/public/: favicon.ico (16-64 px), favicon-32.png, icon-192.png,
  icon-512.png y apple-touch-icon.png (opaco, 180 px).
- frontend/src/assets/brand/: asado-icon.png (128 px, barra superior) y el
  logo con bajada sin fondo en dos variantes: asado-logo-light.png (letras
  carbón, para fondo claro) y asado-logo-dark.png (letras papel, para fondo
  oscuro).

El logo original tiene un fondo de papel con textura: en lugar de recortar
colores, cada píxel se clasifica (azul del ">", naranja de la llama o carbón
del texto) y se pinta con el color plano de la paleta; la transparencia sale
de la distancia al papel, con un umbral que ignora la textura.
"""

from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
BRAND = ROOT / "brand"
PUBLIC = ROOT / "frontend" / "public"
ASSETS = ROOT / "frontend" / "src" / "assets" / "brand"

BLUE, ORANGE, CHARCOAL, PAPER = (120, 170, 217), (233, 88, 10), (30, 30, 30), (247, 244, 240)


def icons() -> None:
    ico = Image.open(BRAND / "favicon.ico")
    ico.load()
    ico = ico.convert("RGBA")
    ico = ico.crop(ico.getbbox())
    side = max(ico.size)
    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    square.paste(ico, ((side - ico.width) // 2, (side - ico.height) // 2))
    square.save(PUBLIC / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
    for size, path in [(32, PUBLIC / "favicon-32.png"), (192, PUBLIC / "icon-192.png"),
                       (512, PUBLIC / "icon-512.png"), (128, ASSETS / "asado-icon.png")]:
        square.resize((size, size), Image.LANCZOS).save(path, optimize=True)
    apple = Image.new("RGBA", (180, 180), CHARCOAL + (255,))
    apple.alpha_composite(square.resize((180, 180), Image.LANCZOS))
    apple.convert("RGB").save(PUBLIC / "apple-touch-icon.png", optimize=True)


def logos() -> None:
    src = np.asarray(Image.open(BRAND / "asado_isotipoconbajada.png").convert("RGB")).astype(np.float64)
    light = src.min(axis=2) > 200
    paper = np.median(src[light], axis=0)
    dist = np.max(np.abs(src - paper), axis=2)
    alpha = np.clip((dist - 40) / (120 - 40), 0, 1)
    r, g, b = src[..., 0], src[..., 1], src[..., 2]
    blue = b > r + 25
    orange = (r > g + 50) & (r > b + 80)
    ys, xs = np.where(alpha > 0.5)
    pad = 20
    box = (xs.min() - pad, ys.min() - pad, xs.max() + pad, ys.max() + pad)
    for name, text_color in [("light", CHARCOAL), ("dark", PAPER)]:
        out = np.zeros(src.shape[:2] + (4,), np.uint8)
        out[..., :3] = text_color
        out[blue, :3] = BLUE
        out[orange, :3] = ORANGE
        out[..., 3] = (alpha * 255).astype(np.uint8)
        image = Image.fromarray(out, "RGBA").crop(box)
        image.thumbnail((900, 900), Image.LANCZOS)
        image.save(ASSETS / f"asado-logo-{name}.png", optimize=True)


if __name__ == "__main__":
    PUBLIC.mkdir(parents=True, exist_ok=True)
    ASSETS.mkdir(parents=True, exist_ok=True)
    icons()
    logos()
    print("Recursos de marca generados en frontend/public y frontend/src/assets/brand.")
