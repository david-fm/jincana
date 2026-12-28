# Style lock de Jincana

Generado con tastemaker: ánimo "playful", `generate_palette.py --mood playful --seed 3`.
Pantallas de aplicación (crear y jugar), sin landing. HTML, CSS y JS sin build.

## Palette
- Text: #111d20
- Background: #f3f9fa
- Surface: #ffffff
- Primary: #0c7f92
- On-primary: #ffffff
- Accent: #cd3f22
- Border: #d7e2e4

## Color (tokens en css/style.css)

| Token | Valor | Uso |
|---|---|---|
| primary | #0c7f92 | acciones, selección, tarjeta de pista, ruta |
| accent | #cd3f22 | posición del jugador, punto sin guardar, "casi estás" |
| success | #0f7a55 | llegada, GPS activo |
| danger | #b3261e | errores |
| warning | #8a5300 sobre #fff4dc | estimaciones |
| text / text-secondary | #111d20 / #4a5f63 | texto |

Parejas válidas para texto (>=4.5:1): text y text-secondary sobre blanco; blanco sobre
primary, accent, success y danger. Accent y primary sobre el fondo de aviso solo para
texto grande o iconos.

## Forma y tipo

Urbanist (títulos, pista, cifras) y Open Sans (resto). Radios 8, 12 y 16 px.
Bordes de 1px en lugar de sombras; sombra solo en lo que flota (avisos, diálogos).

## No hacer

Degradados, emojis como iconos, `transition: all`, movimiento decorativo.
Sin GSAP: son pantallas de aplicación y bastan transiciones CSS de 150 a 200 ms.
