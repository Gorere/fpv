/**
 * main.js — точка входа: рендер, ввод, фиксированный тик физики, HUD.
 */
import * as THREE from '../vendor/three.module.js';
import { Player, TICK, TICK_RATE } from './physics.js';
import { buildWorld } from './map.js';
import { ViewModel } from './viewmodel.js';
import { Sfx } from './audio.js';
import { skyEquirect, bulletHole } from './textures.js';
import { EffectComposer } from '../vendor/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/postprocessing/OutputPass.js';

const DEG = Math.PI / 180;

/** localStorage может быть недоступен (песочница/iframe) — не роняем игру. */
const store = {
  get(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (err) {
      return null;
    }
  },
  set(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (err) {
      /* игнорируем: рекорд просто не сохранится между сессиями */
    }
  },
};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

// --------------------------------------------------------------- рендерер
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
  stencil: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;

const scene = new THREE.Scene();
const skyTex = skyEquirect();
scene.background = skyTex;
scene.backgroundIntensity = 1.0;
scene.fog = new THREE.Fog(0x171320, 2200, 11500);

const pmrem = new THREE.PMREMGenerator(renderer);
pmrem.compileEquirectangularShader();
const envRT = pmrem.fromEquirectangular(skyTex);
scene.environment = envRT.texture;
scene.environmentIntensity = 0.4;

const camera = new THREE.PerspectiveCamera(90, window.innerWidth / window.innerHeight, 1, 40000);
camera.rotation.order = 'YXZ';

// --- постобработка: свечение неона, солнца и вспышек
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.26, // сила
  0.68, // радиус
  0.7, // порог: в свечение попадает только яркое
);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ------------------------------------------------------------------ свет
const hemi = new THREE.HemisphereLight(0x2a3a5e, 0x1a1410, 0.6);
scene.add(hemi);

// луна вместо солнца: холодный свет, длинные тени
const sun = new THREE.DirectionalLight(0xbfd4ff, 1.5);
sun.position.set(-2400, 3400, 1800);
sun.castShadow = true;
sun.shadow.mapSize.set(3072, 3072);
sun.shadow.camera.left = -3600;
sun.shadow.camera.right = 3600;
sun.shadow.camera.top = 3600;
sun.shadow.camera.bottom = -3600;
sun.shadow.camera.near = 400;
sun.shadow.camera.far = 9000;
sun.shadow.bias = -0.0007;
sun.shadow.normalBias = 1.4;
sun.shadow.camera.updateProjectionMatrix();
scene.add(sun);
scene.add(sun.target);

// тёплое зарево города с противоположной стороны
const fill = new THREE.DirectionalLight(0xff9a4a, 0.85);
fill.position.set(2200, 1200, -2000);
scene.add(fill);

// холодный контровой свет с противоположной стороны — отбивает силуэты от фона
const rim = new THREE.DirectionalLight(0x7fb0ff, 0.55);
rim.position.set(2600, 900, 2400);
scene.add(rim);

// ------------------------------------------------------------------ мир
const world = buildWorld(scene);
const player = new Player(world.spawn);
const viewmodel = new ViewModel({ envMap: envRT.texture });
viewmodel.resize(window.innerWidth / window.innerHeight);

const sfx = new Sfx();

// ------------------------------------------------------------------ ввод
const keys = new Set();
const settings = {
  sens: 1.0,
  autohop: true,
  volume: 0.55,
};
let degPerPx = 0.11 * settings.sens;

let yaw = world.spawn.yaw;
let pitch = 0;
let running = false;
let started = false;
let lockFailed = false; // iframe/браузер может запретить pointer lock — играем без него
let lockGraceUntil = 0; // до этого времени события мыши после захвата игнорируем
let mdxSway = 0;
let mdySway = 0;

// --- оружие ---------------------------------------------------------------
const MAG_SIZE = 12; // магазин USP-S
const FIRE_DELAY = 150; // мс между выстрелами (~400 в/м, как у USP-S)
let weapon = 'knife';
let mag = MAG_SIZE;
let nextShotAt = 0;

const el = (id) => document.getElementById(id);
const ui = {
  menu: el('menu'),
  pause: el('pause'),
  hud: el('hud'),
  speedVal: el('speedVal'),
  maxSpeed: el('maxSpeed'),
  speedFill: el('speedFill'),
  timerVal: el('timerVal'),
  bestVal: el('bestVal'),
  streakVal: el('streakVal'),
  jumpVal: el('jumpVal'),
  streakPanel: el('streakPanel'),
  vig: el('vig'),
  fps: el('fps'),
  toast: el('toast'),
  ammoVal: el('ammoVal'),
  ammoSub: el('ammoSub'),
  aimVal: el('aimVal'),
  aimAcc: el('aimAcc'),
  aimTime: el('aimTime'),
};

function setRunning(v) {
  running = v;
  ui.hud.classList.toggle('hidden', !started);
}

/** Запрос захвата мыши с откатом на режим «без lock», если браузер/iframe запретил. */
function tryLock() {
  if (!canvas.requestPointerLock) {
    onLockFail();
    return;
  }
  try {
    const res = canvas.requestPointerLock();
    if (res && typeof res.catch === 'function') res.catch(onLockFail);
  } catch (err) {
    onLockFail();
    return;
  }
  setTimeout(() => {
    if (document.pointerLockElement !== canvas) onLockFail();
  }, 500);
}

function onLockFail() {
  if (document.pointerLockElement === canvas) return;
  lockFailed = true;
  if (!started) return;
  ui.menu.classList.add('hidden');
  ui.pause.classList.add('hidden');
  ui.hud.classList.remove('hidden');
  setRunning(true);
  toast('Курсор не захвачен — просто води мышью');
}

function enterGame() {
  sfx.init();
  sfx.setVolume(settings.volume);
  started = true;
  ui.menu.classList.add('hidden');
  ui.pause.classList.add('hidden');
  ui.hud.classList.remove('hidden');
  viewmodel.drawStart();
  sfx.deploy();
  placeAimTarget();
  updateAmmoUi();
  tryLock();
}

function showPause() {
  if (!started) return;
  keys.clear();
  setRunning(false);
  ui.pause.classList.remove('hidden');
}

function resumeGame() {
  ui.pause.classList.add('hidden');
  sfx.init();
  if (lockFailed) {
    setRunning(true);
    ui.hud.classList.remove('hidden');
  } else {
    tryLock();
  }
}

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (locked) {
    lockFailed = false;
    lockGraceUntil = performance.now() + 200;
    resetLookBuffer();
    setRunning(true);
  } else if (started && !lockFailed) {
    resetLookBuffer();
    showPause();
  }
});

document.addEventListener('pointerlockerror', () => onLockFail());

// ------------------------------------------------------------ полный экран
function toggleFullscreen() {
  const doc = document;
  if (doc.fullscreenElement || doc.webkitFullscreenElement) {
    (doc.exitFullscreen || doc.webkitExitFullscreen || (() => {})).call(doc);
    return;
  }
  const rootEl = doc.documentElement;
  const req = rootEl.requestFullscreen || rootEl.webkitRequestFullscreen;
  if (!req) {
    toast('Браузер не умеет полный экран');
    return;
  }
  Promise.resolve(req.call(rootEl, { navigationUI: 'hide' })).catch(() => {
    toast('Браузер не дал полный экран — попробуй F11');
  });
}

document.addEventListener('fullscreenchange', () => {
  const on = !!document.fullscreenElement;
  const label = on ? 'СВЕРНУТЬ' : 'НА ВЕСЬ ЭКРАН';
  for (const id of ['btnFs', 'btnFs2']) {
    const b = document.getElementById(id);
    if (b) b.textContent = label;
  }
  // при смене режима Chrome может сбросить захват курсора — возвращаем
  if (running && !lockFailed && document.pointerLockElement !== canvas) tryLock();
});

el('btnPlay').addEventListener('click', enterGame);
el('btnResume').addEventListener('click', resumeGame);
el('btnRestart').addEventListener('click', () => {
  respawn();
  resumeGame();
});

for (const id of ['btnFs', 'btnFs2']) {
  const b = document.getElementById(id);
  if (b) b.addEventListener('click', toggleFullscreen);
}

const sensInput = el('sens');
const sensOut = el('sensOut');
sensInput.addEventListener('input', () => {
  settings.sens = parseFloat(sensInput.value);
  degPerPx = 0.11 * settings.sens;
  sensOut.textContent = settings.sens.toFixed(2);
});

const autohopInput = el('autohop');
autohopInput.addEventListener('change', () => {
  settings.autohop = autohopInput.checked;
});

const volInput = el('volume');
volInput.addEventListener('input', () => {
  settings.volume = parseFloat(volInput.value);
  sfx.setVolume(settings.volume);
});

function canLook() {
  return document.pointerLockElement === canvas || (lockFailed && running);
}

// --- обработка мыши -------------------------------------------------------
// Проблема, которую лечим: после захвата курсора браузер присылает события с
// огромным movementX/Y (скачок к центру экрана), а при подвисаниях — пачку
// событий сразу. Из-за этого камеру «разрывало». Теперь:
//   1) дельты складываются в буфер и применяются один раз за кадр;
//   2) одиночные выбросы отбрасываются по медиане последних событий;
//   3) после захвата курсора 200 мс движения игнорируются.
let pendDX = 0;
let pendDY = 0;
const recentMoves = [];

function median(arr) {
  if (!arr.length) return 0;
  const a = arr.slice().sort((x, y) => x - y);
  return a[a.length >> 1];
}

document.addEventListener('mousemove', (e) => {
  if (!canLook() || document.hidden) return;
  if (performance.now() < lockGraceUntil) return;
  const mx = e.movementX || 0;
  const my = e.movementY || 0;
  if (!mx && !my) return;

  const mag = Math.abs(mx) + Math.abs(my);
  const med = median(recentMoves);
  // выброс: резко больше и обычного движения, и медианы последних событий
  if (mag > 220 && mag > med * 8) return;
  recentMoves.push(mag);
  if (recentMoves.length > 15) recentMoves.shift();

  pendDX += mx;
  pendDY += my;
});

function consumeLook() {
  if (!pendDX && !pendDY) return;
  // страховка: за кадр поворачиваем не больше, чем на 45° — иначе это сбой
  const maxPx = 45 / (degPerPx || 1);
  let dx = pendDX;
  let dy = pendDY;
  pendDX = 0;
  pendDY = 0;
  dx = clamp(dx, -maxPx, maxPx);
  dy = clamp(dy, -maxPx, maxPx);
  yaw -= dx * degPerPx * DEG;
  pitch = clamp(pitch - dy * degPerPx * DEG, -89 * DEG, 89 * DEG);
  mdxSway += dx;
  mdySway += dy;
}

function resetLookBuffer() {
  pendDX = 0;
  pendDY = 0;
  recentMoves.length = 0;
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault();
  if (keys.has(e.code)) return;
  keys.add(e.code);

  // полный экран доступен и из меню
  if (e.code === 'Enter') {
    toggleFullscreen();
    if (!started) return;
  }

  if (!started) return;
  if (e.code === 'Escape' && lockFailed) {
    showPause();
    return;
  }
  if (e.code === 'KeyK') respawn();
  if (e.code === 'KeyQ') switchWeapon();
  if (e.code === 'KeyR') startReload();
  if (e.code === 'KeyM') {
    settings.volume = settings.volume > 0 ? 0 : 0.55;
    sfx.setVolume(settings.volume);
    if (volInput) volInput.value = String(settings.volume);
    toast(settings.volume > 0 ? 'Звук вкл' : 'Звук выкл');
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('mousedown', (e) => {
  if (!canLook()) return;
  if (e.button === 0) pullTrigger();
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ------------------------------------------------------------- оружие
function updateAmmoUi() {
  if (!ui.ammoVal) return;
  if (weapon === 'usp') {
    ui.ammoVal.textContent = String(mag);
    ui.ammoVal.classList.toggle('empty', mag === 0);
    ui.ammoSub.textContent = viewmodel.reloading ? 'ПЕРЕЗАРЯДКА' : 'USP-S';
  } else {
    ui.ammoVal.textContent = '—';
    ui.ammoVal.classList.remove('empty');
    ui.ammoSub.textContent = 'НОЖ M9';
  }
}

function switchWeapon() {
  if (!started) return;
  const next = weapon === 'knife' ? 'usp' : 'knife';
  if (!viewmodel.switchTo(next)) return;
  weapon = next;
  updateAmmoUi();
  toast(next === 'usp' ? 'USP-S · 12 патронов' : 'Нож M9');
}

function startReload() {
  if (weapon !== 'usp' || mag === MAG_SIZE || viewmodel.reloading) return;
  if (viewmodel.reload()) {
    sfx.weapon('usp_clipout', 0.5);
    updateAmmoUi();
  }
}

function pullTrigger() {
  if (weapon !== 'usp') {
    const variant = viewmodel.attackStart();
    if (variant !== undefined) {
      sfx.swoosh(variant);
      addRecoil(variant);
    }
    return;
  }
  if (viewmodel.reloading) return;
  const now = performance.now();
  if (now < nextShotAt) return;
  if (mag <= 0) {
    startReload();
    return;
  }
  const isLast = mag === 1;
  if (!viewmodel.fire(isLast)) return;
  mag--;
  aimShots++;
  nextShotAt = now + FIRE_DELAY;
  sfx.weapon('usp_fire', 0.9);
  // отдача: ствол уводит вверх, чуть в сторону
  cameraKick(-0.011 - Math.random() * 0.005, (Math.random() - 0.5) * 0.012);
  const hitsBefore = aimHits;
  fireBullet();
  if (aimHits === hitsBefore) aimStreak = 0;
  updateAimUi();
  updateAmmoUi();
}

function readCommand() {
  let forward = 0;
  let side = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) forward += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) forward -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) side += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) side -= 1;
  return {
    forward,
    side,
    jump: keys.has('Space'),
    duck: keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('KeyC'),
    yaw,
  };
}

// --------------------------------------------------------------- эффекты
function makeSparkTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,220,160,0.75)');
  grad.addColorStop(1, 'rgba(255,140,40,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

class Sparks {
  constructor(scene, max = 220) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.cursor = 0;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const mat = new THREE.PointsMaterial({
      size: 5.5,
      map: makeSparkTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      opacity: 0.95,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  burst(origin, normal, count = 16) {
    for (let i = 0; i < count; i++) {
      const i3 = this.cursor * 3;
      this.pos[i3] = origin.x + (Math.random() - 0.5) * 2;
      this.pos[i3 + 1] = origin.y + (Math.random() - 0.5) * 2;
      this.pos[i3 + 2] = origin.z + (Math.random() - 0.5) * 2;

      const sp = 160 + Math.random() * 420;
      const nx = normal ? normal.x : 0;
      const ny = normal ? normal.y : 1;
      const nz = normal ? normal.z : 0;
      const dir = new THREE.Vector3(
        nx + (Math.random() - 0.5) * 1.5,
        ny + (Math.random() - 0.5) * 1.5,
        nz + (Math.random() - 0.5) * 1.5
      ).normalize();
      this.vel[i3] = dir.x * sp;
      this.vel[i3 + 1] = Math.abs(dir.y) * sp * 0.8 + 60;
      this.vel[i3 + 2] = dir.z * sp;

      this.col[i3] = 1.0;
      this.col[i3 + 1] = 0.72 + Math.random() * 0.25;
      this.col[i3 + 2] = 0.35 + Math.random() * 0.3;

      const life = 0.24 + Math.random() * 0.4;
      this.life[this.cursor] = life;
      this.maxLife[this.cursor] = life;
      this.cursor = (this.cursor + 1) % this.max;
    }
  }

  update(dt) {
    const g = 1500;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) {
        this.col[i * 3] = 0;
        this.col[i * 3 + 1] = 0;
        this.col[i * 3 + 2] = 0;
        continue;
      }
      this.life[i] -= dt;
      const i3 = i * 3;
      this.vel[i3 + 1] -= g * dt;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      this.col[i3] = k;
      this.col[i3 + 1] = k * 0.7;
      this.col[i3 + 2] = k * 0.3;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

const sparks = new Sparks(scene);

// ------------------------------------------------------- удар ножом: трасса
const raycaster = new THREE.Raycaster();
raycaster.far = 92;
viewmodel.onStrike = () => {
  const origin = new THREE.Vector3(camera.position.x, camera.position.y, camera.position.z);
  const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  raycaster.set(origin, dir);
  const hits = raycaster.intersectObjects(world.meshes, false);
  if (hits.length) {
    const hit = hits[0];
    const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : dir.clone().negate();
    sparks.burst(hit.point, n, 18);
    sfx.knifeHitConcrete();
    cameraKick(-0.012, 0.006);
  }
};

viewmodel.onSound = (name) => {
  sfx.weapon(name, name === 'usp_fire' ? 0.9 : 0.8);
};
viewmodel.onReloadDone = () => {
  mag = MAG_SIZE;
  updateAmmoUi();
};

// ------------------------------------------------------ следы от пуль
const holeTex = bulletHole();
const holeMat = new THREE.MeshBasicMaterial({
  map: holeTex,
  transparent: true,
  opacity: 0.9,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -4,
  polygonOffsetUnits: -4,
});
const HOLE_GEO = new THREE.PlaneGeometry(1, 1);
const holes = [];
const HOLE_MAX = 72;

function addBulletHole(point, normal) {
  let mesh;
  if (holes.length < HOLE_MAX) {
    mesh = new THREE.Mesh(HOLE_GEO, holeMat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    holes.push(mesh);
  } else {
    mesh = holes.shift();
    holes.push(mesh);
  }
  const size = 5 + Math.random() * 4.5;
  mesh.scale.set(size, size, size);
  mesh.position.copy(point).addScaledVector(normal, 0.9);
  mesh.lookAt(point.clone().add(normal));
  mesh.rotateZ(Math.random() * Math.PI * 2);
  mesh.visible = true;
}

const shotRay = new THREE.Raycaster();
shotRay.far = 20000;

function fireBullet() {
  const origin = camera.position.clone();
  const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(pitch + landKickPitch + kickPitch, yaw, 0, 'YXZ'));
  shotRay.set(origin, dir);
  const targets = scene.children.filter((o) => o.isMesh || o.isInstancedMesh);
  const hits = shotRay.intersectObjects(targets, false);
  if (!hits.length) return;
  const hit = hits[0];
  if (hit.object === aimBall) {
    onAimHit(hit.point);
    return; // по шару дырку не ставим
  }
  const n = hit.face
    ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize()
    : dir.clone().negate();
  addBulletHole(hit.point, n);
  sparks.burst(hit.point, n, 8);
  sfx.knifeHitConcrete();
}


// ------------------------------------------------- мишень для тренировки аима
const aimBall = new THREE.Mesh(
  new THREE.SphereGeometry(26, 22, 16),
  new THREE.MeshStandardMaterial({
    color: 0x2a1204,
    emissive: new THREE.Color(0xff5a1e),
    emissiveIntensity: 1.4,
    roughness: 0.35,
    metalness: 0.1,
  }),
);
aimBall.frustumCulled = false;
scene.add(aimBall);

// ореол, чтобы цель читалась на фоне стены
const aimHalo = new THREE.Mesh(
  new THREE.SphereGeometry(40, 16, 12),
  new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.12 }),
);
aimHalo.frustumCulled = false;
aimHalo.raycast = () => {}; // по ореолу не цепляемся, только по шару
scene.add(aimHalo);

let aimHits = 0;
let aimShots = 0;
let aimStreak = 0;
let aimBestStreak = 0;
let aimLastHitAt = 0;
let aimFlickTime = 0;

const AIM_MIN_DIST = 380;
const AIM_MIN_ANGLE = 0.1; // ~6°: цель всегда вне прицела, но флик короткий
const AIM_MOVE_MIN = 90; // шар уезжает от прошлой точки не дальше этого
const AIM_MOVE_MAX = 240;
const clampNum = (v, a, b) => (v < a ? a : v > b ? b : v);

function placeAimTarget() {
  if (!world.aim) return;
  const cam = camera.position;
  const fwd = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  const prev = aimBall.position.clone();
  const minY = world.aim.min.y;
  const maxY = world.aim.max.y;
  const minZ = world.aim.min.z;
  const maxZ = world.aim.max.z;

  let best = null;
  let bestAngle = -1;
  for (let i = 0; i < 60; i++) {
    // новая точка — рядом с прошлой, чтобы флик был коротким
    const dir = Math.random() * Math.PI * 2;
    const radius = AIM_MOVE_MIN + Math.random() * (AIM_MOVE_MAX - AIM_MOVE_MIN);
    const p = new THREE.Vector3(
      world.aim.x,
      clampNum(prev.y + Math.sin(dir) * radius, minY, maxY),
      clampNum(prev.z + Math.cos(dir) * radius, minZ, maxZ),
    );
    if (p.distanceTo(prev) < AIM_MOVE_MIN * 0.5) continue;

    const toTarget = p.clone().sub(cam);
    if (toTarget.length() < AIM_MIN_DIST) continue;
    const angle = toTarget.normalize().angleTo(fwd);
    if (angle < AIM_MIN_ANGLE) continue;
    if (angle > bestAngle) {
      bestAngle = angle;
      best = p;
    }
  }

  // не нашлось «идеальной» — берём ближайшую точку в зоне рядом с прошлой
  if (!best) {
    const dir = Math.random() * Math.PI * 2;
    best = new THREE.Vector3(
      world.aim.x,
      clampNum(prev.y + Math.sin(dir) * AIM_MOVE_MAX, minY, maxY),
      clampNum(prev.z + Math.cos(dir) * AIM_MOVE_MAX, minZ, maxZ),
    );
  }

  aimBall.position.copy(best);
  aimHalo.position.copy(best);
}

function updateAimUi() {
  if (!ui.aimVal) return;
  ui.aimVal.textContent = String(aimHits);
  const acc = aimShots ? Math.round((aimHits / aimShots) * 100) : 0;
  ui.aimAcc.textContent = aimShots ? `${acc}%` : '—';
  ui.aimTime.textContent = aimFlickTime ? `${aimFlickTime.toFixed(2)} с` : '—';
}

function onAimHit(point) {
  aimHits++;
  aimStreak++;
  aimBestStreak = Math.max(aimBestStreak, aimStreak);
  const now = performance.now();
  if (aimLastHitAt) aimFlickTime = (now - aimLastHitAt) / 1000;
  aimLastHitAt = now;
  sparks.burst(point, new THREE.Vector3(0, 1, 0), 12);
  sfx.target();
  placeAimTarget(); // резкий перенос в новую точку
  updateAimUi();
}

placeAimTarget();
updateAimUi();

// camera kick
let kickPitch = 0;
let kickRoll = 0;
function cameraKick(p, r) {
  kickPitch += p;
  kickRoll += r;
}
function addRecoil(variant) {
  cameraKick(variant === 0 ? 0.008 : -0.006, variant === 0 ? -0.012 : 0.012);
}

// --------------------------------------------------------------- таймер
const bestKey = 'bhoplab.best';
let best = parseFloat(store.get(bestKey) || '');
if (!Number.isFinite(best)) best = null;

const run = { active: false, elapsed: 0, finished: false };
if (best !== null) ui.bestVal.textContent = best.toFixed(3);

function startRun() {
  run.active = true;
  run.finished = false;
  run.elapsed = 0;
}

function finishRun() {
  if (!run.active || run.finished) return;
  run.active = false;
  run.finished = true;
  if (best === null || run.elapsed < best) {
    best = run.elapsed;
    store.set(bestKey, String(best));
    ui.bestVal.textContent = best.toFixed(3);
    toast(`НОВЫЙ РЕКОРД — ${best.toFixed(3)}`);
  } else {
    toast(`ФИНИШ ${run.elapsed.toFixed(3)}`);
  }
  sfx.finish();
}

let toastTimer = 0;
function toast(text) {
  ui.toast.textContent = text;
  ui.toast.classList.add('show');
  toastTimer = 1.8;
}

function inBox(p, box) {
  return (
    p.x >= box.min.x && p.x <= box.max.x && p.y >= box.min.y && p.y <= box.max.y && p.z >= box.min.z && p.z <= box.max.z
  );
}

function respawn() {
  player.reset(world.spawn);
  yaw = world.spawn.yaw;
  pitch = 0;
  run.active = false;
  run.finished = false;
  run.elapsed = 0;
  ui.timerVal.textContent = '00.000';
  viewmodel.drawStart();
  sfx.deploy();
  sfx.respawn();
}

// ------------------------------------------------------------ покачивание
let bobPhase = 0;
let stepDist = 0;
let landKickPitch = 0;

// ------------------------------------------------------------------ цикл
let last = performance.now();
let acc = 0;
const MAX_STEPS = 12;
const prevSnap = { x: player.pos.x, y: player.pos.y, z: player.pos.z, eye: player.eye };

let fpsSmooth = 60;
let hudTimer = 0;
let elapsedTotal = 0;

function stepPhysics() {
  prevSnap.x = player.pos.x;
  prevSnap.y = player.pos.y;
  prevSnap.z = player.pos.z;
  prevSnap.eye = player.eye;

  const cmd = readCommand();
  player.step(cmd, world, settings.autohop);

  for (const ev of player.events) {
    if (ev === 'jump') {
      sfx.jump();
      cameraKick(0.006, 0);
    } else if (ev === 'land') {
      const impact = clamp(player.lastLandSpeed / 420, 0.2, 1);
      sfx.land(impact);
      landKickPitch -= impact * 0.055;
      if (impact > 0.5) cameraKick(0.006 * impact, 0.012 * impact);
    } else if (ev === 'bhop') {
      sfx.bhopTick();
    }
  }

  // проверка падения ниже ямы
  if (player.pos.y < world.fallLimit) {
    respawn();
    toast('В яму! R — вернуться на старт');
  }
}

function updateCamera(dt, alpha) {
  const px = lerp(prevSnap.x, player.pos.x, alpha);
  const py = lerp(prevSnap.y, player.pos.y, alpha);
  const pz = lerp(prevSnap.z, player.pos.z, alpha);
  const eye = lerp(prevSnap.eye, player.eye, alpha);

  const speedNorm = Math.min(1, player.speed / 250);
  const grounded = player.onGround;

  // шаги
  if (grounded && player.speed > 30) {
    stepDist += player.speed * dt;
    if (stepDist > 118) {
      stepDist = 0;
      sfx.footstep(player.speed, player.ducked);
    }
    bobPhase += dt * (6.2 + speedNorm * 5.4);
  } else {
    stepDist = Math.min(stepDist, 80);
    bobPhase += dt * 1.2;
  }

  const bob = grounded ? Math.sin(bobPhase) * 0.85 * speedNorm : Math.sin(bobPhase) * 0.25;
  const swayBob = grounded ? Math.cos(bobPhase * 0.5) * 0.7 * speedNorm : 0;

  // затухание толчков
  landKickPitch *= Math.max(0, 1 - dt * 6.5);
  kickPitch *= Math.max(0, 1 - dt * 9);
  kickRoll *= Math.max(0, 1 - dt * 9);

  const right = { x: Math.cos(yaw), z: -Math.sin(yaw) };
  camera.position.set(px + right.x * swayBob, py + eye + bob, pz + right.z * swayBob);
  camera.rotation.set(pitch + landKickPitch + kickPitch, yaw, kickRoll);

  // FOV слегка растёт со скоростью — это ощущается как разгон
  const targetFov = 90 + clamp((player.speed - 200) / 22, 0, 12);
  camera.fov = lerp(camera.fov, targetFov, Math.min(1, dt * 4));
  camera.updateProjectionMatrix();
}

function updateHud(dt) {
  hudTimer += dt;
  if (hudTimer < 0.06) return;
  hudTimer = 0;

  const speed = player.speed;
  ui.speedVal.textContent = Math.round(speed).toString();
  ui.maxSpeed.textContent = Math.round(player.maxSpeed).toString();
  ui.speedFill.style.width = `${clamp((speed / 600) * 100, 0, 100)}%`;
  ui.speedFill.classList.toggle('hot', speed > 320);

  ui.streakVal.textContent = String(player.bhopStreak);
  ui.streakPanel.classList.toggle('hot', player.bhopStreak >= 3);
  ui.jumpVal.textContent = String(player.jumpCount);

  if (run.active) {
    ui.timerVal.textContent = run.elapsed.toFixed(3);
  }

  const vig = clamp((speed - 270) / 340, 0, 0.6);
  ui.vig.style.opacity = vig.toFixed(3);

  ui.fps.textContent = `${Math.round(fpsSmooth)} fps · ${TICK_RATE} tick`;

  if (weapon === 'usp') updateAmmoUi();

  if (toastTimer > 0) {
    toastTimer -= 0.06;
    if (toastTimer <= 0) ui.toast.classList.remove('show');
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = (now - last) / 1000;
  last = now;
  const dt = Math.min(0.1, Math.max(0.0001, rawDt));
  fpsSmooth = fpsSmooth * 0.9 + (1 / dt) * 0.1;

  consumeLook();

  if (running) {
    elapsedTotal += dt;
    acc += dt;
    let steps = 0;
    while (acc >= TICK && steps < MAX_STEPS) {
      stepPhysics();
      acc -= TICK;
      steps++;
    }
    if (steps === MAX_STEPS) acc = 0;

    if (run.active) run.elapsed += dt;

    // триггеры трассы
    const center = { x: player.pos.x, y: player.pos.y + player.height * 0.5, z: player.pos.z };
    if (inBox(center, world.triggers.start) && !run.active && !run.finished) startRun();
    if (inBox(center, world.triggers.finish)) finishRun();
  } else {
    acc = 0;
  }

  const alpha = running ? clamp(acc / TICK, 0, 1) : 1;
  updateCamera(dt, alpha);

  // viewmodel
  const st = {
    speed: player.speed,
    maxSpeed: player.maxSpeed,
    onGround: player.onGround,
    velY: player.vel.y,
    duckFrac: player.duckFrac,
    mdx: mdxSway,
    mdy: mdySway,
  };
  viewmodel.update(dt, st);
  mdxSway *= Math.max(0, 1 - dt * 14);
  mdySway *= Math.max(0, 1 - dt * 14);

  sparks.update(dt);
  updateHud(dt);

  renderer.clear();
  composer.render();
  viewmodel.render(renderer);
}

// ---------------------------------------------------------------- ресайз
function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloom.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  viewmodel.resize(w / h);
}
window.addEventListener('resize', onResize);

// стартовые значения в меню
sensOut.textContent = settings.sens.toFixed(2);
ui.hud.classList.add('hidden');

requestAnimationFrame(frame);
