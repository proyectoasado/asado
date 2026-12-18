# Marca asado

**asado** — Ambiente de Software para Aprender a Desarrollar Online. Cada aplicación de asado (IDE
Online C23, Pampero SQL, Visualizador Algoritmos y Estructuras) conserva su nombre y toma la marca
con discreción (ícono en la barra superior, línea de color bajo la barra y "Acerca de").

## Originales

| Archivo | Uso |
|---|---|
| `favicon.ico` | Ícono (">a" sobre carbón). Fuente del favicon y del ícono de la barra. |
| `asado_isotipoconbajada.png` | Logo con la bajada "Ambiente de Software para Aprender a Desarrollar Online". Fuente de la paleta y del logo sin fondo. |
| `asado_navbar.png` | Logo sin bajada (reservado para la landing). |
| `asado_favicon.png` | Ícono en alta resolución. |

Los recursos web se generan con `python3 scripts/generar_marca.py` (requiere Pillow y NumPy) y
quedan en `frontend/public/` (favicons, manifest) y `frontend/src/assets/brand/`.

## Paleta

| Nombre | Color | Uso en el IDE |
|---|---|---|
| Carbón | `#1E1E1E` | Fondos del tema oscuro (`--brand-charcoal`) |
| Papel | `#F7F4F0` | Texto del tema oscuro, fondos cálidos del tema claro (`--brand-paper`) |
| Azul ">" | `#78AAD9` | Acento del tema oscuro (`--brand-blue`, 6,9:1 sobre `#1E1E1E`) |
| Azul profundo | `#2C6AA3` | Acento del tema claro (`--brand-blue-deep`, 5,7:1 sobre blanco) |
| Naranja llama | `#E9580A` | Solo detalles: línea de la barra, nota de marca (`--brand-flame`) |

Sobre el azul de marca el texto va oscuro (`--accent-contrast`): el blanco no alcanza el
contraste mínimo.
