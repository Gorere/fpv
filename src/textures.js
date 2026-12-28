/**
 * textures.js — все текстуры генерируются процедурно в canvas.
 * Никаких внешних файлов: игра остаётся самодостаточной.
 */
import * as THREE from '../vendor/three.module.js';

const TILE = 256; // один тайл текстуры = 256 юнитов мира

function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finish(canvas, { repeat = 1, srgb = true, aniso = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = aniso;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Бетон: пятна, крошка, трещины. Возвращает { map, bump }. */
export function concrete(seed = 1, base = [148, 150, 146], size = 512) {
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const rand = prng(seed);

  g.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
  g.fillRect(0, 0, size, size);

  // крупные разводы
  for (let i = 0; i < 90; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = size * (0.05 + rand() * 0.22);
    const dark = rand() > 0.45;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const a = 0.05 + rand() * 0.12;
    grad.addColorStop(0, dark ? `rgba(60,60,58,${a})` : `rgba(220,220,214,${a})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // мелкая крошка
  const img = g.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * 34;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  g.putImageData(img, 0, 0);

  // трещины
  g.strokeStyle = 'rgba(48,48,46,0.35)';
  for (let i = 0; i < 7; i++) {
    g.lineWidth = 0.6 + rand() * 1.4;
    let x = rand() * size;
    let y = rand() * size;
    g.beginPath();
    g.moveTo(x, y);
    const steps = 8 + Math.floor(rand() * 12);
    for (let s = 0; s < steps; s++) {
      x += (rand() - 0.5) * 60;
      y += (rand() - 0.5) * 60;
      g.lineTo(x, y);
    }
    g.stroke();
  }

  return {
    map: finish(c),
    bump: finish(c, { srgb: false }),
  };
}

/** Пол: бетон + сетка швов (шаг 1/2 тайла). */
export function floorTexture(seed = 7) {
  const size = 512;
  const { map } = concrete(seed + 100, [138, 140, 138], size);
  const src = map.image;
  const g = src.getContext('2d');

  // швы-плиты
  g.strokeStyle = 'rgba(38,40,42,0.55)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, 0.5);
  g.lineTo(size, 0.5);
  g.moveTo(0.5, 0);
  g.lineTo(0.5, size);
  g.moveTo(0, size / 2);
  g.lineTo(size, size / 2);
  g.moveTo(size / 2, 0);
  g.lineTo(size / 2, size);
  g.stroke();

  // лёгкий блик по шву
  g.strokeStyle = 'rgba(255,255,255,0.06)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, 3.5);
  g.lineTo(size, 3.5);
  g.moveTo(3.5, 0);
  g.lineTo(3.5, size);
  g.stroke();

  map.needsUpdate = true;
  return map;
}

/** Металл с вертикальной шлифовкой. */
export function metal(seed = 3, base = [92, 96, 102]) {
  const size = 256;
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const rand = prng(seed);
  g.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 900; i++) {
    const x = rand() * size;
    const h = 20 + rand() * size;
    const y = rand() * size;
    g.strokeStyle = `rgba(${rand() > 0.5 ? 255 : 0},${rand() > 0.5 ? 255 : 0},255,${0.02 + rand() * 0.05})`;
    g.lineWidth = 0.5 + rand();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x, y + h);
    g.stroke();
  }
  return { map: finish(c), bump: finish(c, { srgb: false }) };
}

/** Крашеная панель (стены, коробки). */
export function painted(seed = 5, rgb = [70, 92, 110], scuff = 0.6) {
  const size = 256;
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const rand = prng(seed);
  g.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  g.fillRect(0, 0, size, size);

  // потёртости
  for (let i = 0; i < 120 * scuff; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 2 + rand() * 26;
    g.strokeStyle = `rgba(180,180,175,${0.03 + rand() * 0.1})`;
    g.lineWidth = 0.5 + rand() * 1.5;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + w, y + (rand() - 0.5) * 4);
    g.stroke();
  }
  // тёмные потёки снизу
  for (let i = 0; i < 18; i++) {
    const x = rand() * size;
    const h = 20 + rand() * 90;
    const grad = g.createLinearGradient(x, size - h, x, size);
    grad.addColorStop(0, 'rgba(20,22,24,0)');
    grad.addColorStop(1, 'rgba(20,22,24,0.22)');
    g.fillStyle = grad;
    g.fillRect(x, size - h, 3 + rand() * 9, h);
  }
  // болты по краю
  g.fillStyle = 'rgba(30,32,34,0.5)';
  for (let i = 0; i < 6; i++) {
    const t = 12 + i * 46;
    g.beginPath();
    g.arc(t, 12, 2.4, 0, Math.PI * 2);
    g.arc(t, size - 12, 2.4, 0, Math.PI * 2);
    g.fill();
  }
  return { map: finish(c), bump: finish(c, { srgb: false }) };
}

/** Светящаяся полоса (для акцентов и «ворот»). */
export function stripe(rgb = [80, 240, 220], seed = 11) {
  const size = 128;
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const rand = prng(seed);
  g.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(255,255,255,${0.03 + rand() * 0.12})`;
    g.fillRect(0, rand() * size, size, 0.5 + rand() * 2);
  }
  return finish(c);
}

/** Диагональная «опасная» разметка. */
export function hazard(rgb = [240, 190, 60]) {
  const size = 128;
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const rand = prng(21);
  g.fillStyle = '#1a1c1e';
  g.fillRect(0, 0, size, size);
  g.strokeStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  g.lineWidth = 14;
  for (let i = -size; i < size * 2; i += 34) {
    g.beginPath();
    g.moveTo(i, -10);
    g.lineTo(i + size, size + 10);
    g.stroke();
  }
  for (let i = 0; i < 200; i++) {
    g.fillStyle = `rgba(0,0,0,${rand() * 0.12})`;
    g.fillRect(rand() * size, rand() * size, 2 + rand() * 6, 1 + rand() * 3);
  }
  return finish(c);
}

/** Текст на табличке/полу. */
export function textPlate(text, opts = {}) {
  const {
    color = '#e9f6ff',
    bg = 'rgba(14,17,20,0.92)',
    accent = '#37e0c8',
    font = 'bold 130px "Arial Narrow", Arial, sans-serif',
    w = 1024,
    h = 256,
    sub = '',
  } = opts;
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
  }
  if (accent) {
    g.fillStyle = accent;
    g.fillRect(0, 0, w, 8);
    g.fillRect(0, h - 8, w, 8);
  }
  g.fillStyle = color;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, sub ? h * 0.42 : h / 2);
  if (sub) {
    g.font = '500 46px Arial, sans-serif';
    g.fillStyle = 'rgba(200,225,235,0.75)';
    g.fillText(sub, w / 2, h * 0.74);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Эквиректангулярный градиент неба для фона и отражений на металле. */
export function skyEquirect() {
  const w = 2048;
  const h = 1024;
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  const rand = prng(99);

  // небо: глубокая синева в зените, тёплая дымка у горизонта
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#122238');
  grad.addColorStop(0.22, '#2f5680');
  grad.addColorStop(0.42, '#6d97bd');
  grad.addColorStop(0.5, '#b9cfe0');
  grad.addColorStop(0.54, '#e2d3b6');
  grad.addColorStop(0.6, '#8d8477');
  grad.addColorStop(0.75, '#3d3b38');
  grad.addColorStop(1.0, '#232323');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);

  // солнце: ядро + широкое гало + горизонтальная дымка
  const sx = w * 0.72;
  const sy = h * 0.235;
  const halo = g.createRadialGradient(sx, sy, 0, sx, sy, 520);
  halo.addColorStop(0, 'rgba(255,246,222,0.55)');
  halo.addColorStop(0.25, 'rgba(255,232,190,0.2)');
  halo.addColorStop(1, 'rgba(255,220,170,0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, w, h);

  const core = g.createRadialGradient(sx, sy, 0, sx, sy, 150);
  core.addColorStop(0, 'rgba(255,255,248,1)');
  core.addColorStop(0.18, 'rgba(255,247,222,0.92)');
  core.addColorStop(1, 'rgba(255,232,190,0)');
  g.fillStyle = core;
  g.fillRect(0, 0, w, h);

  // облачные полосы: плотнее у горизонта, почти прозрачные в зените
  for (let i = 0; i < 220; i++) {
    const y = h * (0.12 + rand() * 0.36);
    const x = rand() * w;
    const rw = 60 + rand() * 420;
    const rh = 5 + rand() * 26;
    const alpha = (0.015 + rand() * 0.085) * (0.4 + (y / h) * 1.6);
    g.fillStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
    g.beginPath();
    g.ellipse(x, y, rw, rh, 0, 0, Math.PI * 2);
    g.fill();
  }

  // дымка на линии горизонта — смягчает стык неба и земли
  const haze = g.createLinearGradient(0, h * 0.44, 0, h * 0.6);
  haze.addColorStop(0, 'rgba(226,213,186,0)');
  haze.addColorStop(0.5, 'rgba(226,213,186,0.5)');
  haze.addColorStop(1, 'rgba(160,150,135,0)');
  g.fillStyle = haze;
  g.fillRect(0, h * 0.44, w, h * 0.16);

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export { TILE };

/** Ромбовидное рифление рукояти (bump-карта для стали/пластика). */
export function knurl(size = 512, rows = 18) {
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const rand = prng(77);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, size, size);
  const cell = size / rows;
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = 1.6;
  for (let i = -rows; i < rows * 2; i++) {
    g.beginPath();
    g.moveTo(i * cell, 0);
    g.lineTo(i * cell + size, size);
    g.stroke();
    g.beginPath();
    g.moveTo(i * cell, size);
    g.lineTo(i * cell + size, 0);
    g.stroke();
  }
  // тень в «ячейках»
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < rows; x++) {
      const cx = (x + 0.5) * cell;
      const cy = (y + 0.5) * cell;
      const grad = g.createRadialGradient(cx, cy, 0, cx, cy, cell * 0.5);
      grad.addColorStop(0, 'rgba(40,40,40,0.5)');
      grad.addColorStop(1, 'rgba(40,40,40,0)');
      g.fillStyle = grad;
      g.fillRect(cx - cell * 0.5, cy - cell * 0.5, cell, cell);
    }
  }
  for (let i = 0; i < 2200; i++) {
    g.fillStyle = `rgba(0,0,0,${rand() * 0.05})`;
    g.fillRect(rand() * size, rand() * size, 1 + rand() * 3, 1 + rand() * 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3);
  return tex;
}
