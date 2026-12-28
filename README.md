# Jincana

**Jincana** es una geocaching de pistas: el jugador recibe una descripción
 textual y tiene que llegar al lugar exacto que describe. El mapa no enseña la
solución, solo la distancia; el GPS hace el resto.

La app es estática y funciona en cualquier navegador: **crea** una jincana
marcando puntos en el mapa, **expórtala** a un archivo `.jincana` y compártelo.
Quien lo recibe lo **carga** y juega.

[![Ver el tutorial de Jincana en YouTube](tutorial/portada.png)](https://youtu.be/8C6HOQewcpM)

[Ver el tutorial en YouTube](https://youtu.be/8C6HOQewcpM) · [Generar el vídeo en local](#el-tutorial-en-vídeo).

La interfaz está disponible en español e inglés. El selector de idioma aparece en **Jugar** y **Crear**.

---

## Índice

- [Puesta en marcha](#puesta-en-marcha)
- [Cómo se usa](#cómo-se-usa)
- [El formato `.jincana`](#el-formato-jincana)
- [Estructura del proyecto](#estructura-del-proyecto)
- [El tutorial en vídeo](#el-tutorial-en-vídeo)
- [Detalles de implementación](#detalles-de-implementación)
- [Licencia](#licencia)

---

## Puesta en marcha

La app es HTML + CSS + JavaScript sin build. Necesita un servidor HTTP local:
abriendo los archivos directamente, OpenStreetMap puede bloquear los mapas y el
navegador puede no tener permiso para leer el resto de la carpeta. En macOS
basta con hacer doble clic en `abrir.command` (usa Vite, requiere Node.js).

```bash
# Con Python
python3 -m http.server 8765

# O con Node
npx serve -l 8765
```

Y abre <http://localhost:8765/index.html>.

Requisitos:

- Un navegador moderno (Chrome, Safari, Firefox, Edge).
- **Conexión a internet**: Leaflet 1.9.4, las tipografías
  y canvas-confetti se cargan desde CDN. Las rutas se piden a
  routing.openstreetmap.de, Valhalla (FOSSGIS) y [Transitous](https://transitous.org/sources/).
- **Permiso de ubicación** del navegador para jugar (la pestaña *Crear* también
  intenta centrar el mapa en tu posición actual, pero funciona sin GPS).

> En un móvil real, la app necesita servirse por **HTTPS** (o `localhost`) para
> que el navegador conceda la geolocalización.

---

## Cómo se usa

### 1. Crear (`admin.html`)

1. **Elige el tipo de pista**: *Llegar a un sitio* (ubicación y radio) o
   *Contraseña* (acertijo que bloquea el avance; la ubicación es opcional).
2. **Haz clic en el mapa** para marcar el punto. Puedes deshacerlo.
3. **Escribe la pista**, añade una foto si quieres y mira la vista previa.
4. **Guardar localización**. Arrastra en la lista para cambiar el orden.
5. En **Recorrido** ves la ruta y los tiempos andando, en bici, coche o
   transporte público, saliendo del punto 0 (tu ubicación, que no se exporta).
6. **Exportar .jincana** descarga el archivo con las fotos incluidas, e
   **Importar .jincana** lo abre de nuevo para seguir editándolo.

### 2. Jugar (`index.html`)

1. Arrastra el archivo `.jincana` (o `.json`) sobre la zona de importación, o
   pulsa **Cargar jincana de ejemplo** para probar con la demo de Madrid.
2. La app lee el GPS y muestra la **pista actual**, la **distancia** al
   objetivo y tu posición en el mapa. La ubicación objetivo **no** se dibuja.
3. Al entrar en el radio de llegada se avanza solo (con confeti); también
   puedes forzarlo con **He llegado**. Las pistas de contraseña solo se superan
   acertándola.
4. El progreso se guarda en el navegador, así que puedes cerrar y volver.

---

## El formato `.jincana`

Un `.jincana` es JSON con esta estructura:

```json
{
  "version": "1.0",
  "nombre": "Mi Jincana",
  "localizaciones": [
    {
      "id": "tutorial-1",
      "pista": "Busca la fuente más antigua de la plaza principal.",
      "lat": 40.41689,
      "lng": -3.70379,
      "radio_metros": 20,
      "orden": 1,
      "password": "opcional"
    }
  ]
}
```

| Campo              | Tipo     | Obligatorio | Descripción                                                        |
| ------------------ | -------- | ----------- | ------------------------------------------------------------------ |
| `version`          | string   | sí          | `1.0`, `1.1` (con fotos) o `1.2` (puntos sin ubicación).           |
| `nombre`           | string   | sí          | Título de la jincana, se muestra en la cabecera del juego.         |
| `localizaciones`   | array    | sí          | Lista de puntos, al menos uno.                                      |
| `….id`            | string   | no          | Identificador del punto (se genera al crearlo).                     |
| `….pista`         | string   | sí, o foto  | Texto de la pista.                                                 |
| `….foto`          | string   | no          | Imagen incrustada (data URL JPEG, PNG o WebP).                     |
| `….lat`           | number   | sí*         | Latitud en grados decimales. *Opcional en las de contraseña.        |
| `….lng`           | number   | sí*         | Longitud en grados decimales. *Opcional en las de contraseña.       |
| `….radio_metros`  | number   | no          | Radio de llegada en metros (por defecto `20`, entre `5` y `500`).   |
| `….orden`         | number   | no          | Posición en la secuencia de juego (1 = primera pista).              |
| `….password`      | string   | no          | Si está, es una pista de contraseña: solo se avanza acertándola.   |

La validación la hace `validateJincanaData()` en `js/utils.js`: exige
`version`, `nombre` y un array no vacío de localizaciones, y que cada una tenga
pista o foto, y coordenadas numéricas salvo en las de contraseña.

---

## Estructura del proyecto

```
.
├── index.html            # Vista de juego: importar y jugar
├── admin.html            # Vista de creación: mapa, formulario y exportación
├── css/
│   ├── style.css         # Tokens de diseño, reset y componentes base
│   ├── game.css          # Pantallas de juego, mapa, GPS, distancia
│   └── admin.css         # Estadísticas, formulario y lista de localizaciones
├── js/
│   ├── utils.js          # Haversine, localStorage, validación, descarga, XSS
│   ├── maps.js           # Envoltorio de Leaflet (mapa, marcadores, círculos)
│   ├── app.js            # Modal de confirmación y toasts (compartido)
│   ├── game.js           # Importación, GPS, distancia, llegada y victoria
│   └── admin.js          # CRUD de localizaciones, drag & drop y exportación
├── datos/
│   └── ejemplo.jincana   # Jincana de ejemplo (Madrid, 3 puntos): la que carga
│                         # el botón «Cargar jincana de ejemplo»
└── tutorial/
    ├── portada.png            # Portada del vídeo (1920×1080)
    ├── jincana-tutorial.gif   # Resumen acelerado para este README
    ├── record-tutorial.mjs    # Graba y monta el vídeo
    └── out/                   # .jincana del ejemplo, capítulos y máster 4K
```

---

## El tutorial en vídeo

Recorre un caso completo: marcar y deshacer puntos, pista con foto, acertijo
con contraseña, recorrido con tiempos, exportar, volver a editar y jugar hasta
el final (con la ubicación simulada en Madrid).

Se genera con un solo comando:

```bash
npm i --no-save playwright-core
PLAYWRIGHT_MODULE=$PWD/node_modules/playwright-core/index.mjs node tutorial/record-tutorial.mjs
```

Necesita Google Chrome, `ffmpeg` y conexión. Además de generar el MP4 local (sin versionar) y el
GIF, deja en `tutorial/out/` el máster 4K para YouTube
(`jincana-tutorial-youtube.mp4`, no se versiona) y los capítulos para la
descripción (`capitulos-youtube.txt`).

---

## Detalles de implementación

- **Distancia**: fórmula de Haversine (`utils.js`), radio terrestre 6 371 000 m.
  El mapa muestra la distancia en metros hasta 1 km y en kilómetros a partir de
  ahí.
- **Radio de llegada**: si la distancia es menor que `radio_metros`, la app
  avanza sola (`checkAutoArrival`); el botón *He llegado* fuerza el avance tras
  un modal de confirmación.
- **Contraseñas**: el texto y la foto son el acertijo; la respuesta no
  distingue mayúsculas. Va sin cifrar dentro del archivo.
- **Progreso**: `localStorage` (clave `jincana_progress`); la jincana, con sus
  fotos, se guarda en IndexedDB.
- **Hash de jincana**: `hashJincana()` genera un identificador corto a partir de
  las localizaciones, para detectar si el archivo cargado es el mismo.
- **Seguridad**: el texto de las pistas se inserta con `escapeHtml()` para evitar
  XSS, y el archivo importado se valida antes de usarse.
- **Mapa**: Leaflet con teselas de OpenStreetMap. El mapa del juego se inicializa
  con el contenedor oculto (`display: none`), por lo que `startGame()` llama a
  `invalidateSize()` antes de arrancar el GPS: sin ese recálculo, Leaflet se
  queda con un tamaño 0×0 y ni pinta teselas ni centra el mapa.

---

## Licencia

MIT — ver [LICENSE](LICENSE).
