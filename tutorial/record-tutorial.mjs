/**
 * record-tutorial.mjs
 * Graba el videotutorial de Jincana en 4K (3840x2160) recorriendo un caso completo.
 *
 *   PLAYWRIGHT_MODULE=/ruta/a/playwright-core/index.mjs node tutorial/record-tutorial.mjs
 *
 * Necesita Google Chrome, ffmpeg y conexión (mapas, rutas y tipografías).
 * La app se captura a 1280x640 con escala 3 (3840x1920) y debajo se pega una
 * franja de 240 px con el rótulo de cada paso.
 *
 * Salida:
 *   tutorial/out/jincana-tutorial-youtube.mp4   4K, para subir a YouTube (no se versiona)
 *   tutorial/out/capitulos-youtube.txt          capítulos para la descripción
 *   tutorial/jincana-tutorial.mp4               1080p, el del repositorio
 *   tutorial/jincana-tutorial.gif               resumen acelerado para el README
 */
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile, rm, mkdtemp } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT = path.join(HERE, 'out');
const PORT = 8899;
const BASE = `http://localhost:${PORT}`;
const SPEED = 1.5; // ritmo del vídeo final respecto a la grabación
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

/* ------------------------------------------------------------------ datos */

const SALIDA = { latitude: 40.41695, longitude: -3.70355, accuracy: 18 }; // Puerta del Sol
const PLAZA = { lat: 40.41536, lng: -3.70740 };
const PALACIO = { lat: 40.41800, lng: -3.71230 };
const P1 = 'En la plaza de los soportales, un rey a caballo guarda el primer secreto.';
const P2 = 'En el escudo de Madrid, un oso se apoya en un árbol. ¿Qué árbol es?';
const CLAVE = 'madroño';
const P3 = 'Termina frente al palacio donde los reyes ya no duermen.';

/* --------------------------------------------------------------- servidor */

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jincana': 'application/json' };
const server = createServer(async (req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, BASE).pathname));
  try {
    if (!file.startsWith(ROOT + path.sep)) throw new Error('fuera');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': `${TYPES[path.extname(file)] || 'application/octet-stream'}; charset=utf-8` });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});

/* ------------------------------------------------------- captura y montaje */

const work = await mkdtemp(path.join(tmpdir(), 'jincana-video-'));
const segments = [];
const ENCODE = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', '30', '-video_track_timescale', '30000'];
// Todos los tramos salen en el mismo formato (BT.709, rango limitado): las capturas
// JPEG vienen en rango completo y mezclarlas con las cartelas hace que algunos
// reproductores cambien de color a mitad del vídeo.
const BT709 = 'out_color_matrix=bt709:out_range=tv';
const TAGS = 'format=yuv420p,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709';
const ffmpeg = (args) => run('ffmpeg', ['-y', '-loglevel', 'error', ...args], { maxBuffer: 1 << 26 });

const STYLE = `<link href="https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;600&family=Urbanist:wght@700&display=swap" rel="stylesheet">
<style>*{margin:0;padding:0;box-sizing:border-box}body{background:#111d20;color:#fff;font-family:'Open Sans',sans-serif;overflow:hidden}
h1,h2,b{font-family:Urbanist,sans-serif}</style>`;

async function still(browser, html, height) {
  const context = await browser.newContext({ viewport: { width: 1280, height }, deviceScaleFactor: 3 });
  const page = await context.newPage();
  await page.setContent(STYLE + html, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const file = path.join(work, `still-${segments.length}.png`);
  await page.screenshot({ path: file });
  await context.close();
  return file;
}

/** Cartela a pantalla completa con fundido de entrada y salida. */
async function card(browser, chapter, seconds, html) {
  const png = await still(browser, `<div style="height:720px;display:flex;flex-direction:column;justify-content:center;gap:22px;padding:0 110px">${html}</div>`, 720);
  const file = path.join(work, `${String(segments.length).padStart(2, '0')}.mp4`);
  await ffmpeg(['-loop', '1', '-t', String(seconds), '-i', png,
    '-vf', `fade=t=in:d=0.5,fade=t=out:st=${seconds - 0.5}:d=0.5,setpts=PTS/${SPEED},scale=${BT709},${TAGS}`, ...ENCODE, file]);
  segments.push({ chapter, file });
}

/** Graba lo que ocurra en `body` y le pega debajo el rótulo del paso. */
async function step(browser, page, number, title, text, body) {
  const caption = await still(browser, `
    <div style="height:80px;display:flex;align-items:center;gap:22px;padding:0 30px;border-top:2px solid #0c7f92">
      <b style="background:#0c7f92;border-radius:8px;padding:5px 13px;font-size:20px">${number}/11</b>
      <div><h2 style="font-size:25px;line-height:1.2">${title}</h2><div style="font-size:14.5px;color:#c4d6da">${text}</div></div>
    </div>`, 80);

  const dir = path.join(work, `frames-${number}`);
  await mkdir(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  const writes = [];
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = path.join(dir, `${String(frames.length).padStart(5, '0')}.jpg`);
    frames.push({ file, at: metadata.timestamp });
    writes.push(writeFile(file, data, 'base64'));
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  const started = Date.now() / 1000;
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: 3840, maxHeight: 1920 });
  await body();
  await sleep(1200);
  const remaining = 6 - (Date.now() / 1000 - started); // tiempo mínimo para leer el rótulo
  if (remaining > 0) await sleep(remaining * 1000);
  const ended = Date.now() / 1000;
  await cdp.send('Page.stopScreencast');
  await cdp.detach();
  await Promise.all(writes);

  const list = frames.map((f, i) => `file '${f.file}'\nduration ${Math.max(0.001, (frames[i + 1]?.at ?? ended) - f.at).toFixed(4)}`);
  list.push(`file '${frames.at(-1).file}'`);
  await writeFile(path.join(dir, 'list.txt'), list.join('\n'));
  const file = path.join(work, `${String(segments.length).padStart(2, '0')}.mp4`);
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'), '-i', caption,
    '-filter_complex', `[0:v]setpts=PTS/${SPEED},fps=30,scale=3840:1920:flags=lanczos:in_range=pc:in_color_matrix=bt601:${BT709},format=yuv420p,pad=3840:2160:0:0[app];[1:v]scale=${BT709},format=yuva420p[cap];[app][cap]overlay=0:1920,${TAGS}`, ...ENCODE, file]);
  await rm(dir, { recursive: true, force: true });
  segments.push({ chapter: title, file });
  console.log(`✓ ${number}/11 ${title} (${(ended - started).toFixed(0)} s)`);
}

/* --------------------------------------------------------------- acciones */

/** Cursor visible: la captura no incluye el puntero del sistema. */
function cursorScript() {
  addEventListener('DOMContentLoaded', () => {
    const dot = document.createElement('div');
    dot.id = 'demo-cursor';
    dot.style.cssText = 'position:fixed;z-index:2147483647;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;'
      + 'background:rgba(17,29,32,.75);border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.4);pointer-events:none;'
      + 'transition:transform .12s;left:640px;top:320px';
    document.body.appendChild(dot);
    const move = (e) => {
      // Un diálogo modal tapa todo lo que no esté dentro de él
      const host = document.querySelector('dialog[open]') || document.body;
      if (dot.parentNode !== host) host.appendChild(dot);
      dot.style.left = `${e.clientX}px`;
      dot.style.top = `${e.clientY}px`;
    };
    addEventListener('mousemove', move, true);
    addEventListener('mousedown', () => { dot.style.transform = 'scale(.6)'; }, true);
    addEventListener('mouseup', () => { dot.style.transform = ''; }, true);
  });
}

function actions(page) {
  const locate = (target) => (typeof target === 'string' ? page.locator(target).first() : target);
  const show = async (target) => {
    await locate(target).evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    await sleep(800);
  };
  const hover = async (x, y) => { await page.mouse.move(x, y, { steps: 28 }); await sleep(350); };
  const click = async (target, { scroll = true } = {}) => {
    const el = locate(target);
    const box = await el.boundingBox();
    if (scroll && (!box || box.y < 0 || box.y + box.height > 640)) await show(el);
    const b = await el.boundingBox();
    await hover(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await sleep(600);
  };
  const type = async (selector, text) => {
    await click(selector);
    await locate(selector).pressSequentially(text, { delay: 32 });
    await sleep(500);
  };
  const scrollTop = async (y = 0) => {
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'smooth' }), y);
    await sleep(900);
  };
  const view = async (lat, lng, zoom = 17) => {
    await page.evaluate(([a, o, z]) => adminMap.setView([a, o], z, { animate: true }), [lat, lng, zoom]);
    await sleep(1400);
  };
  const mapClick = async (lat, lng) => {
    const p = await page.evaluate(([a, o]) => {
      const rect = adminMap.getContainer().getBoundingClientRect();
      const point = adminMap.latLngToContainerPoint([a, o]);
      return { x: rect.left + point.x, y: rect.top + point.y };
    }, [lat, lng]);
    await hover(p.x, p.y);
    await page.mouse.click(p.x, p.y);
    await sleep(1800);
  };
  const choose = async (target, files) => {
    const chooser = page.waitForEvent('filechooser');
    await click(target);
    await (await chooser).setFiles(files);
    await sleep(1200);
  };
  return { show, hover, click, type, scrollTop, view, mapClick, choose };
}

/** Ilustración propia que hace de foto de la primera pista. */
async function drawPhoto(page) {
  const dataUrl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1280; c.height = 800;
    const g = c.getContext('2d');
    const box = (color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
    const dot = (color, x, y, r) => { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    const shape = (color, points) => { g.fillStyle = color; g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.fill(); };
    box('#9fd3e6', 0, 0, 1280, 800);
    dot('#ffe08a', 1090, 130, 62);
    box('#b5523b', 0, 250, 1280, 330);
    shape('#3d4a57', [[0, 250], [60, 180], [1220, 180], [1280, 250]]);
    for (let x = 40; x < 1280; x += 105) {
      for (const y of [285, 365]) { box('#f3e6cf', x, y, 46, 56); box('#2f3b45', x + 6, y + 6, 34, 50); }
      box('#e7d3ae', x - 14, 468, 74, 112); dot('#5b3326', x + 23, 505, 30); box('#5b3326', x - 7, 505, 60, 75);
    }
    box('#d8c3a0', 0, 580, 1280, 220);
    box('#9b8f7d', 520, 560, 240, 120); box('#857a69', 495, 675, 290, 30);
    const bronze = '#3f5a4c';
    g.fillStyle = bronze; g.beginPath(); g.ellipse(640, 445, 105, 52, 0, 0, 7); g.fill();
    for (const x of [565, 605, 675, 710]) box(bronze, x, 465, 18, 98);
    shape(bronze, [[700, 430], [770, 340], [805, 350], [820, 385], [770, 390], [735, 470]]);
    shape(bronze, [[545, 430], [500, 530], [530, 530], [570, 460]]);
    box(bronze, 620, 335, 42, 80); dot(bronze, 641, 312, 28); shape(bronze, [[610, 295], [641, 265], [672, 295]]);
    return c.toDataURL('image/jpeg', 0.92);
  });
  return { name: 'plaza.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(dataUrl.split(',')[1], 'base64') };
}

/** Simula que el jugador camina en línea recta hasta un punto. */
async function walk(context, from, to, steps = 9) {
  for (let i = 1; i <= steps; i++) {
    await context.setGeolocation({
      latitude: from.latitude + ((to.lat - from.latitude) * i) / steps,
      longitude: from.longitude + ((to.lng - from.longitude) * i) / steps,
      accuracy: 8,
    });
    await sleep(850);
  }
}

/* ------------------------------------------------------------------ guion */

await mkdir(OUT, { recursive: true });
await new Promise((resolve) => server.listen(PORT, resolve));
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--force-device-scale-factor=3', '--hide-scrollbars'] });

try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 640 }, deviceScaleFactor: 3, locale: 'es-ES',
    timezoneId: 'Europe/Madrid', permissions: ['geolocation'], geolocation: SALIDA, acceptDownloads: true,
  });
  await context.addInitScript(cursorScript);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const a = actions(page);
  const item = (n) => page.locator('.location-item').nth(n);
  const jincana = path.join(OUT, 'mi-jincana.jincana');
  const exportTo = async () => {
    const download = page.waitForEvent('download');
    await a.click('text=Exportar .jincana');
    await (await download).saveAs(jincana);
    await sleep(1500);
  };

  await card(browser, 'Qué es Jincana', 6, `
    <h1 style="font-size:104px;line-height:1">Jincana</h1>
    <p style="font-size:32px;color:#c4d6da;max-width:900px">Crea una ruta de pistas sobre el mapa, compártela en un archivo y juégala en la calle.</p>
    <p style="font-size:22px;color:#6fd0df">Fotos · acertijos con contraseña · recorrido y tiempos · edición</p>`);

  await page.goto(`${BASE}/admin.html`);
  await page.waitForSelector('.user-pin');
  await sleep(2500);
  const photo = await drawPhoto(page);

  await step(browser, page, 1, 'Sitúate en el mapa', 'Tu posición aparece con un pin. El botón «Mi ubicación» te devuelve a ella.', async () => {
    await a.scrollTop(150);
    await a.view(40.421, -3.715, 14);
    await a.click('.locate-button');
    await sleep(2000);
  });

  await step(browser, page, 2, 'Marca un punto, y deshazlo si te equivocas', 'Haz clic en el mapa. «Deshacer» vuelve atrás sin borrar lo que hayas escrito.', async () => {
    await a.view(PLAZA.lat, PLAZA.lng);
    await a.mapClick(PLAZA.lat + 0.0006, PLAZA.lng + 0.0009);
    await a.click('.point-popup button', { scroll: false });
    await sleep(900);
    await a.view(PLAZA.lat, PLAZA.lng);
    await a.mapClick(PLAZA.lat, PLAZA.lng);
    await sleep(800);
  });

  await step(browser, page, 3, 'Pista con foto y vista previa', 'Escribe la pista, añade una foto y comprueba cómo la verá quien juegue.', async () => {
    await a.type('#loc-pista', P1);
    await a.choose('#photo-field .photo-pick', photo);
    await a.show('#clue-preview .clue-card');
    await sleep(2500);
    await a.click('#btn-save');
    await sleep(1200);
  });

  await step(browser, page, 4, 'Pista de contraseña', 'Un acertijo que no necesita ubicación y bloquea el avance hasta acertarlo.', async () => {
    await a.click('[value="password"]');
    await a.type('#loc-pista', P2);
    await a.type('#loc-password', CLAVE);
    await a.show('#clue-preview .clue-card');
    await a.type('#clue-preview .clue-password-input', CLAVE);
    await a.click('#clue-preview .btn-clue-unlock');
    await sleep(2000);
    await a.click('#btn-save');
    await sleep(1200);
  });

  await step(browser, page, 5, 'El punto final', 'El radio de llegada decide a qué distancia se da por encontrado.', async () => {
    await a.scrollTop(150);
    await a.view(PALACIO.lat, PALACIO.lng);
    await a.mapClick(PALACIO.lat, PALACIO.lng);
    await a.type('#loc-pista', P3);
    await a.click('#btn-save');
    await sleep(1500);
  });

  await step(browser, page, 6, 'El recorrido completo, con tiempos', 'Sale de tu ubicación (punto 0). Compara andando, en bici, en coche y en transporte público.', async () => {
    // Encuadre con el mapa arriba del todo, para ver cada ruta junto a su selector
    // La columna del mapa es fija y tiene scroll propio: hay que devolverlo arriba
    const frameRoute = async () => {
      await page.evaluate(() => document.querySelector('.admin-side').scrollTo({ top: 0, behavior: 'smooth' }));
      await sleep(900);
    };
    await a.click('[data-action="fit"]');
    await frameRoute();
    await sleep(2500);
    for (const mode of ['bike', 'car', 'transit', 'foot']) {
      await a.click(`[data-mode="${mode}"]`, { scroll: false });
      await sleep(mode === 'transit' ? 5000 : 3000);
    }
    await a.show('.route-legs');
    await a.click(page.locator('.route-leg-main').first());
    await frameRoute();
    await sleep(3000);
  });

  await step(browser, page, 7, 'Revisa la lista y exporta', 'El ojo muestra cada pista. El archivo .jincana lleva las fotos dentro.', async () => {
    await a.show('#locations-list');
    await a.click(item(0).locator('[title="Vista previa"]'));
    await sleep(2500);
    await a.click('.preview-close', { scroll: false });
    await exportTo();
  });

  await page.goto(`${BASE}/admin.html`);
  await page.waitForSelector('.user-pin');
  await sleep(2000);
  await step(browser, page, 8, 'Edita una jincana que ya tienes', 'Impórtala, cambia lo que quieras y vuelve a exportarla.', async () => {
    await a.show('#locations-list');
    await a.choose('text=Importar .jincana', jincana);
    await a.show('#locations-list');
    await sleep(1500);
    await a.click(item(2).locator('[title="Editar"]'));
    await sleep(1200);
    await a.show('#loc-pista');
    await a.click('#loc-pista');
    await page.keyboard.press('End');
    await page.locator('#loc-pista').pressSequentially(' ¡Es la última!', { delay: 45 });
    await a.click('#btn-save');
    await exportTo();
  });

  await context.setGeolocation(SALIDA);
  await page.goto(`${BASE}/index.html`);
  await page.waitForSelector('#file-drop-zone');
  await sleep(1500);
  await step(browser, page, 9, 'A jugar: carga el archivo', 'Aparece la primera pista, con su foto y la distancia hasta el objetivo.', async () => {
    await a.choose('#file-drop-zone', jincana);
    await sleep(2500);
    await a.show('#game-map');
    await a.click('.locate-button');
    await sleep(1500);
    await a.show('.distance-card');
    await sleep(1500);
  });

  await step(browser, page, 10, 'Camina hasta el sitio y resuelve el acertijo', 'Al entrar en el radio se avanza solo. La contraseña desbloquea la siguiente pista.', async () => {
    await walk(context, SALIDA, PLAZA);
    await page.waitForSelector('#clue-card .clue-password-input');
    await sleep(1500);
    await a.scrollTop(0);
    await a.type('#clue-card .clue-password-input', 'encina');
    await a.click('#clue-card .btn-clue-unlock');
    await sleep(1800);
    await page.fill('#clue-card .clue-password-input', '');
    await a.type('#clue-card .clue-password-input', 'Madroño');
    await a.click('#clue-card .btn-clue-unlock');
    await sleep(2500);
  });

  await step(browser, page, 11, '¡Encontrado!', 'La última pista lleva al final de la ruta.', async () => {
    await a.scrollTop(0);
    await sleep(2000);
    await a.show('.distance-card');
    await walk(context, { latitude: PLAZA.lat, longitude: PLAZA.lng }, PALACIO);
    await page.waitForSelector('#victory-screen.active');
    await a.scrollTop(0);
    await sleep(3000);
  });

  await card(browser, 'Fin', 7, `
    <h1 style="font-size:88px;line-height:1.05">Ahora crea la tuya</h1>
    <p style="font-size:32px;color:#c4d6da">github.com/david-fm/jincana</p>
    <p style="font-size:20px;color:#7f9aa0">Mapas y datos © OpenStreetMap. Rutas de FOSSGIS y Transitous.</p>`);

  if (errors.length) throw new Error(`Errores en la app: ${errors.join(' / ')}`);
} finally {
  await browser.close();
  server.close();
}

/* ------------------------------------------------------------------ salida */

const master = path.join(OUT, 'jincana-tutorial-youtube.mp4');
await writeFile(path.join(work, 'all.txt'), segments.map((s) => `file '${s.file}'`).join('\n'));
await ffmpeg(['-f', 'concat', '-safe', '0', '-i', path.join(work, 'all.txt'), ...ENCODE, '-movflags', '+faststart', master]);

let at = 0;
const chapters = [];
for (const segment of segments) {
  chapters.push(`${Math.floor(at / 60)}:${String(Math.floor(at % 60)).padStart(2, '0')} ${segment.chapter}`);
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', segment.file]);
  at += Number(stdout);
}
// YouTube ignora los capítulos si alguno dura menos de 10 s: los cortos se unen al anterior.
const starts = chapters.map((c) => c.split(' ')[0].split(':').reduce((m, x) => m * 60 + Number(x), 0));
let last = 0;
const listed = chapters.filter((c, i) => {
  if (i && (starts[i] - last < 10 || at - starts[i] < 10)) return false;
  last = starts[i];
  return true;
});
await writeFile(path.join(OUT, 'capitulos-youtube.txt'), `${listed.join('\n')}\n`);

await ffmpeg(['-i', master, '-vf', 'scale=1920:1080:flags=lanczos', '-c:v', 'libx264', '-preset', 'slow', '-crf', '23',
  '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(HERE, 'jincana-tutorial.mp4')]);
await ffmpeg(['-i', master, '-vf',
  'setpts=PTS/4,fps=7,scale=560:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer:bayer_scale=4',
  path.join(HERE, 'jincana-tutorial.gif')]);
await rm(work, { recursive: true, force: true });
console.log(`✓ ${master} (${Math.round(at)} s)`);
