/**
 * viewmodel.js — штык-нож M9 от первого лица.
 *
 * Модель построена по реальному M9: клип-пойнт, зубчатый обух, овальное
 * отверстие у острия, кольцо-намушник на гарде, рукоять с пальцевыми
 * канавками, тёмное покрытие клинка с яркой заточенной кромкой.
 *
 * Анимация — ключевые позы (как запечённые анимации в CS2): набор кадров
 * pos/rot + нелинейные интерполяции, а не одна общая синусоида.
 */
import * as THREE from '../vendor/three.module.js';
import { knurl } from './textures.js';

// ------------------------------------------------------------------ утилиты
function capsule(radius, length, mat, radialSeg = 10) {
  return new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 4, radialSeg), mat);
}

function limb(a, b, r0, r1, mat) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r1, r0, len, 10, 1, false);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(va).add(vb).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

function roundedBox(w, h, d, radius, mat, seg = 2) {
  const geo = new THREE.BoxGeometry(w, h, d, seg + 1, seg + 1, seg + 1);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const inner = new THREE.Vector3(
      Math.max(-w / 2 + radius, Math.min(w / 2 - radius, v.x)),
      Math.max(-h / 2 + radius, Math.min(h / 2 - radius, v.y)),
      Math.max(-d / 2 + radius, Math.min(d / 2 - radius, v.z))
    );
    const dir = v.clone().sub(inner);
    if (dir.lengthSq() > 1e-6) {
      dir.normalize().multiplyScalar(radius);
      v.copy(inner).add(dir);
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}

// ------------------------------------------------------------- материалы
export function makeMaterials() {
  const bump = knurl();
  return {
    // тёмное покрытие клинка
    blade: new THREE.MeshStandardMaterial({
      color: 0x2b3034,
      metalness: 0.92,
      roughness: 0.38,
      envMapIntensity: 1.15,
    }),
    // заточенная кромка — полированная сталь
    edge: new THREE.MeshStandardMaterial({
      color: 0xdbe4ec,
      metalness: 1,
      roughness: 0.1,
      envMapIntensity: 1.9,
    }),
    // гарда, навершие, кольцо
    hardware: new THREE.MeshStandardMaterial({
      color: 0x3c4247,
      metalness: 0.95,
      roughness: 0.34,
      envMapIntensity: 1.2,
    }),
    hardwareDark: new THREE.MeshStandardMaterial({
      color: 0x212528,
      metalness: 0.9,
      roughness: 0.55,
    }),
    // рукоять: тёмный пластик с ромбовидным рифлением
    grip: new THREE.MeshStandardMaterial({
      color: 0x191c1e,
      metalness: 0.18,
      roughness: 0.74,
      bumpMap: bump,
      bumpScale: 0.09,
      envMapIntensity: 0.7,
    }),
    // перчатка
    glove: new THREE.MeshStandardMaterial({
      color: 0x4b5140,
      metalness: 0.04,
      roughness: 0.86,
      envMapIntensity: 0.55,
    }),
    gloveDark: new THREE.MeshStandardMaterial({
      color: 0x1b1e19,
      metalness: 0.08,
      roughness: 0.7,
      envMapIntensity: 0.6,
    }),
    gloveLight: new THREE.MeshStandardMaterial({
      color: 0x5f654e,
      metalness: 0.03,
      roughness: 0.9,
      envMapIntensity: 0.5,
    }),
    sleeve: new THREE.MeshStandardMaterial({
      color: 0x24282b,
      metalness: 0.02,
      roughness: 0.95,
    }),
    sleeveTrim: new THREE.MeshStandardMaterial({
      color: 0x101214,
      metalness: 0.05,
      roughness: 0.8,
    }),
  };
}

// --------------------------------------------------------------- клинок M9
const BLADE = {
  len: 18,
  spine: 0.35,
  teeth: 8,
  toothY0: 1.15,
  toothH: 0.95,
  toothDepth: 0.62,
  clipStartY: 12.35,
  point: [-1.78, 17.95],
  // кромка: от острия вниз к пяте
  edge: [
    [-1.78, 17.95],
    [-2.62, 16.4],
    [-3.02, 14.6],
    [-3.22, 12.6],
    [-3.32, 10.4],
    [-3.36, 8.0],
    [-3.3, 5.4],
    [-3.05, 2.9],
    [-2.6, 0.95],
    [-2.22, 0.4],
  ],
};

/** Профиль клинка с зубчатым обухом и отверстием у острия. */
function bladeShape() {
  const s = new THREE.Shape();
  const { spine, teeth, toothY0, toothH, toothDepth, clipStartY, point, edge } = BLADE;

  s.moveTo(spine, 0);
  // зубчики по обуху
  let y = toothY0;
  for (let i = 0; i < teeth; i++) {
    s.lineTo(spine, y + toothH * 0.5); // вершина зуба
    s.lineTo(spine - toothDepth, y + toothH); // впадина
    y += toothH;
  }
  s.lineTo(spine, y + 0.35);
  // прямой обух до начала скоса
  s.lineTo(spine, clipStartY);
  // клип-пойнт: длинный прямой скос (как у настоящего M9)
  s.lineTo(point[0], point[1]);
  // кромка обратно к пяте
  for (let i = 1; i < edge.length; i++) s.lineTo(edge[i][0], edge[i][1]);
  // низ клинка у гарды
  s.quadraticCurveTo(-1.1, 0.06, spine, 0);

  // отверстие у острия
  const hole = new THREE.Path();
  hole.absarc(-1.78, 14.15, 0.58, 0, Math.PI * 2, true);
  s.holes.push(hole);
  return s;
}

/** Полоса заточенной кромки (полированная фаска вдоль лезвия). */
function bevelShape() {
  const s = new THREE.Shape();
  const edge = BLADE.edge;
  // фаска сужается к острию — как на настоящем клинке
  const INWARD = [0.4, 0.55, 0.72, 0.86, 0.95, 0.95, 0.92, 0.86, 0.78, 0.68];
  const LIFT = [0.45, 0.16, 0, 0, 0, 0, 0, 0, 0, 0];
  const inner = (i) => {
    const [x, yy] = edge[i];
    return [x + INWARD[i], yy - LIFT[i]];
  };
  // обход CCW: вверх по внутреннему контуру, вниз по самому лезвию
  for (let i = edge.length - 1; i >= 0; i--) {
    const [x, yy] = inner(i);
    if (i === edge.length - 1) s.moveTo(x, yy);
    else s.lineTo(x, yy);
  }
  // вниз по лезвию — от острия к пяте (замыкает контур без самопересечения)
  for (let i = 0; i < edge.length; i++) s.lineTo(edge[i][0], edge[i][1]);
  s.closePath();
  return s;
}

/** Рукоять: тело вращения с профилем (palm swell + 5 пальцевых канавок). */
function gripGeometry(top, bottom, radius) {
  const pts = [];
  const N = 96;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = top + (bottom - top) * t;
    const swell = Math.sin(t * Math.PI) * 0.16;
    const groove = -(Math.sin(t * Math.PI * 5) ** 2) * 0.075;
    pts.push(new THREE.Vector2(radius + swell + groove, y));
  }
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.computeVertexNormals();
  return geo;
}

export function buildKnife(mats) {
  const knife = new THREE.Group();
  // клинок чуть шире «настоящего» — так силуэт читается как в CS2
  const bladeGroup = new THREE.Group();
  bladeGroup.scale.x = 1.18;
  knife.add(bladeGroup);

  // ---- клинок
  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape(), {
    depth: 0.44,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 2,
    curveSegments: 8,
  });
  bladeGeo.translate(0, 0, -0.22);
  const blade = new THREE.Mesh(bladeGeo, mats.blade);
  bladeGroup.add(blade);

  // ---- полированная кромка
  const bevelGeo = new THREE.ExtrudeGeometry(bevelShape(), {
    depth: 0.64,
    bevelEnabled: false,
  });
  bevelGeo.translate(0, 0, -0.32);
  bladeGroup.add(new THREE.Mesh(bevelGeo, mats.edge));

  // ---- дол: узкая впадина вдоль клинка
  for (const side of [1, -1]) {
    const fuller = new THREE.Mesh(new THREE.BoxGeometry(0.34, 7.2, 0.02), mats.hardwareDark);
    fuller.position.set(-1.15, 5.9, side * 0.305);
    bladeGroup.add(fuller);
  }

  // ---- гарда
  const guard = roundedBox(5.2, 0.95, 1.8, 0.34, mats.hardware);
  guard.position.set(-0.15, -0.42, 0);
  knife.add(guard);

  // кольцо-намушник на стороне обуха (визитная карточка M9)
  const ringTab = roundedBox(1.5, 0.55, 0.9, 0.16, mats.hardware);
  ringTab.position.set(2.5, -0.02, 0);
  knife.add(ringTab);
  const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.26, 12, 28), mats.hardware);
  muzzleRing.position.set(2.72, 1.15, 0);
  knife.add(muzzleRing);
  const ringInner = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.07, 8, 22), mats.hardwareDark);
  ringInner.position.set(2.72, 1.15, 0);
  knife.add(ringInner);

  // ---- рукоять
  const gripTop = -0.7;
  const gripBottom = -11.7;
  const grip = new THREE.Mesh(gripGeometry(gripTop, gripBottom, 1.5), mats.grip);
  knife.add(grip);

  // поперечные штифты
  for (const yy of [-3.4, -8.6]) {
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 3.06, 10), mats.hardware);
    pin.rotation.z = Math.PI / 2;
    pin.position.set(0, yy, 0);
    knife.add(pin);
  }

  // ---- навершие
  const butt = new THREE.Mesh(new THREE.CylinderGeometry(1.58, 1.5, 1.1, 24), mats.hardware);
  butt.position.set(0, gripBottom - 0.5, 0);
  knife.add(butt);
  const buttCap = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.38, 0.22, 24), mats.hardwareDark);
  buttCap.position.set(0, gripBottom - 1.08, 0);
  knife.add(buttCap);
  const lanyardHole = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 14), mats.grip);
  lanyardHole.position.set(0, gripBottom - 1.2, 0);
  knife.add(lanyardHole);

  return knife;
}

// ------------------------------------------------------------------- кисть
/**
 * Кисть в пространстве ножа: рукоять вдоль Y, клинок вверх.
 * Ладонь с тыльной стороны рукояти, пальцы обнимают её спереди,
 * большой палец лежит сверху — читается как настоящий хват.
 */
export function buildHand(mats, { scale = 1, gripY = -5.6 } = {}) {
  const hand = new THREE.Group();
  const y0 = gripY;
  const R = 2.38; // радиус обхвата рукояти

  // --- тыл ладони: широкая масса справа от рукояти
  const palm = roundedBox(3.4, 6.6, 4.5, 1.45, mats.glove, 3);
  palm.position.set(2.45, y0 - 0.1, 0.1);
  palm.rotation.set(-0.05, 0.16, -0.04);
  hand.add(palm);

  const pad = roundedBox(0.7, 5.3, 3.5, 0.3, mats.gloveDark, 2);
  pad.position.set(4.05, y0 - 0.2, 0.28);
  pad.rotation.set(-0.05, 0.16, -0.04);
  hand.add(pad);

  // --- костяшки по переднему краю ладони
  for (let i = 0; i < 4; i++) {
    const k = roundedBox(1.5, 1.2, 1.15, 0.52, mats.gloveLight, 2);
    k.position.set(1.55, y0 + 2.36 - i * 1.35, 1.42);
    k.rotation.y = -0.18;
    hand.add(k);
  }

  // --- пальцы: дуга от костяшек через перед к левому краю рукояти
  const fingers = [
    { y: 2.36, a1: 3.05, r: 0.84 },
    { y: 1.01, a1: 3.26, r: 0.87 },
    { y: -0.34, a1: 3.2, r: 0.82 },
    { y: -1.69, a1: 2.96, r: 0.72 },
  ];
  fingers.forEach((f) => {
    const pts = [];
    const a0 = 0.62;
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const a = a0 + (f.a1 - a0) * t;
      const rr = R * (1 - 0.05 * t + Math.sin(t * Math.PI) * 0.035);
      pts.push(new THREE.Vector3(
        Math.cos(a) * rr,
        y0 + f.y - t * 0.2 + Math.sin(t * Math.PI) * 0.09,
        Math.sin(a) * rr,
      ));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    hand.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, f.r, 8, false), mats.glove));
    const tip = new THREE.Mesh(new THREE.SphereGeometry(f.r * 0.94, 10, 8), mats.gloveLight);
    tip.position.copy(pts[pts.length - 1]);
    tip.scale.set(1, 0.92, 1);
    hand.add(tip);
  });

  // --- большой палец: от ладони поверх рукояти к её левому краю
  const thumbPts = [
    new THREE.Vector3(2.35, y0 + 2.95, 1.5),
    new THREE.Vector3(1.35, y0 + 3.5, 2.45),
    new THREE.Vector3(-0.25, y0 + 3.45, 2.4),
    new THREE.Vector3(-1.5, y0 + 2.95, 1.7),
  ];
  const thumbCurve = new THREE.CatmullRomCurve3(thumbPts);
  hand.add(new THREE.Mesh(new THREE.TubeGeometry(thumbCurve, 16, 0.88, 8, false), mats.glove));
  const thumbTip = new THREE.Mesh(new THREE.SphereGeometry(0.86, 10, 8), mats.gloveLight);
  thumbTip.position.copy(thumbPts[3]);
  thumbTip.scale.set(1.25, 0.9, 1);
  hand.add(thumbTip);
  // подушечка тенара
  const thenar = roundedBox(2.1, 2.9, 2.3, 0.95, mats.glove, 2);
  thenar.position.set(1.9, y0 + 2.55, 1.0);
  thenar.rotation.set(-0.2, 0.2, 0.15);
  hand.add(thenar);

  // --- манжета и рукав
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(2.95, 3.25, 2.5, 18), mats.gloveDark);
  cuff.position.set(3.1, y0 - 3.95, 0.4);
  cuff.rotation.set(-0.1, 0, 0.36);
  hand.add(cuff);

  hand.scale.setScalar(scale);
  return hand;
}

/**
 * Предплечье отдельно от кисти: при ударе оно не должно лететь вместе с ножом
 * и разворачиваться в камеру торцом.
 */
export function buildForearm(mats, { gripY = -5.6 } = {}) {
  const arm = new THREE.Group();
  const y0 = gripY;
  const wrist = [3.8, y0 - 4.9, 0.7];
  const elbow = [7.9, y0 - 11.4, 1.6];
  arm.add(limb(wrist, elbow, 2.85, 3.15, mats.sleeve));
  const strap = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.0, 0.55, 18), mats.sleeveTrim);
  strap.position.set(5.1, y0 - 6.9, 1.1);
  strap.rotation.set(-0.28, 0, 0.42);
  arm.add(strap);
  return arm;
}

// ------------------------------------------------------- анимация на позах
const EASE = {
  linear: (x) => x,
  in: (x) => x * x * x,
  out: (x) => 1 - Math.pow(1 - x, 3),
  inout: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  outQuint: (x) => 1 - Math.pow(1 - x, 5),
  outBack: (x) => {
    const c1 = 1.9;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  },
};

/** Поза: набор ключей {t, pos:[x,y,z], rot:[x,y,z], ease}. */
class PoseTrack {
  constructor(keys) {
    this.keys = keys;
  }

  sample(t) {
    const keys = this.keys;
    if (t <= keys[0].t) return { pos: keys[0].pos || [0, 0, 0], rot: keys[0].rot || [0, 0, 0] };
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i];
      const b = keys[i + 1];
      if (t <= b.t) {
        const ease = EASE[b.ease || 'inout'] || EASE.inout;
        const u = ease((t - a.t) / (b.t - a.t));
        const ap = a.pos || [0, 0, 0];
        const bp = b.pos || [0, 0, 0];
        const ar = a.rot || [0, 0, 0];
        const br = b.rot || [0, 0, 0];
        return {
          pos: [ap[0] + (bp[0] - ap[0]) * u, ap[1] + (bp[1] - ap[1]) * u, ap[2] + (bp[2] - ap[2]) * u],
          rot: [ar[0] + (br[0] - ar[0]) * u, ar[1] + (br[1] - ar[1]) * u, ar[2] + (br[2] - ar[2]) * u],
        };
      }
    }
    const last = keys[keys.length - 1];
    return { pos: last.pos || [0, 0, 0], rot: last.rot || [0, 0, 0] };
  }
}

// Позы сняты «по мотивам» CS2: удар — короткий замах и хлёсткий проход,
// осмотр — переворот ножа в кисти с показом клинка.
const ANIMS = {
  // горизонтальный удар справа налево
  slashA: {
    dur: 0.46,
    strikeAt: 0.26,
    track: new PoseTrack([
      { t: 0.0, pos: [0, 0, 0], rot: [0, 0, 0] },
      // замах: рука уходит вправо и к камере, клинок задирается
      { t: 0.16, pos: [3.2, 2.6, 4.2], rot: [-0.05, 0.35, -0.35], ease: 'out' },
      // удар: хлёсткий проход влево-вниз, клинок ложится плашмя
      { t: 0.26, pos: [-7, -2.5, 2.5], rot: [0.3, -0.35, 0.95], ease: 'outQuint' },
      // проводка
      { t: 0.38, pos: [-10, -4.5, 2.5], rot: [0.35, -0.55, 1.15], ease: 'out' },
      // возврат
      { t: 0.66, pos: [-3.5, -1.5, 1.5], rot: [0.15, -0.2, 0.5], ease: 'inout' },
      { t: 1.0, pos: [0, 0, 0], rot: [0, 0, 0], ease: 'out' },
    ]),
  },
  // обратный удар слева направо
  slashB: {
    dur: 0.44,
    strikeAt: 0.24,
    track: new PoseTrack([
      { t: 0.0, pos: [0, 0, 0], rot: [0, 0, 0] },
      // замах вверх-влево
      { t: 0.14, pos: [-3.5, 3.5, 3.5], rot: [-0.05, -0.35, 0.6], ease: 'out' },
      // хлёсткий проход вправо-вниз
      { t: 0.24, pos: [7, -2.5, 2.5], rot: [0.3, 0.35, -0.95], ease: 'outQuint' },
      { t: 0.36, pos: [10, -4.5, 2.5], rot: [0.35, 0.55, -1.15], ease: 'out' },
      { t: 0.64, pos: [3, -1.2, 1.2], rot: [0.12, 0.15, -0.4], ease: 'inout' },
      { t: 1.0, pos: [0, 0, 0], rot: [0, 0, 0], ease: 'out' },
    ]),
  },
  // достаём нож
  draw: {
    dur: 0.5,
    track: new PoseTrack([
      { t: 0.0, pos: [6, -34, 14], rot: [0.55, -0.35, 0.95] },
      { t: 0.62, pos: [-1.6, 3, -3], rot: [-0.12, 0.14, -0.2], ease: 'outBack' },
      { t: 0.82, pos: [0.8, -1.2, 0.8], rot: [0.05, -0.05, 0.07], ease: 'inout' },
      { t: 1.0, pos: [0, 0, 0], rot: [0, 0, 0], ease: 'inout' },
    ]),
  },
  // осмотр: поднять к центру и провернуть в кисти
  inspect: {
    dur: 3.0,
    track: new PoseTrack([
      { t: 0.0, pos: [0, 0, 0], rot: [0, 0, 0] },
      { t: 0.12, pos: [-3, 4, 6], rot: [0.12, 0.16, -0.1], ease: 'out' },
      { t: 0.22, pos: [-6, 7, 9], rot: [0.18, 0.26, -0.18], ease: 'out' },
      { t: 0.78, pos: [-6.5, 7.4, 9.2], rot: [0.18, 0.28, -0.2], ease: 'inout' },
      { t: 0.9, pos: [-1.5, 1.8, 2], rot: [0.04, 0.06, -0.05], ease: 'inout' },
      { t: 1.0, pos: [0, 0, 0], rot: [0, 0, 0], ease: 'inout' },
    ]),
    // проворот самого ножа вокруг оси рукояти
    spin: new PoseTrack([
      { t: 0.0, rot: [0, 0, 0] },
      { t: 0.24, rot: [0, 0.25, 0], ease: 'inout' },
      { t: 0.46, rot: [0, Math.PI * 0.9, 0.12], ease: 'inout' },
      { t: 0.68, rot: [0, Math.PI * 1.85, -0.1], ease: 'inout' },
      { t: 0.84, rot: [0, Math.PI * 2, 0], ease: 'out' },
      { t: 1.0, rot: [0, Math.PI * 2, 0], ease: 'linear' },
    ]),
  },
};

// ------------------------------------------------------------------ класс
export class ViewModel {
  constructor({ envMap = null } = {}) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.5, 600);
    if (envMap) this.scene.environment = envMap;

    const mats = makeMaterials();
    this.mats = mats;

    const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x2a2723, 1.0);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff2d8, 2.7);
    key.position.set(-9, 14, 8);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x86d9ff, 2.2);
    rim.position.set(12, 2, -10);
    this.scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffc48a, 0.75);
    fill.position.set(6, -8, 6);
    this.scene.add(fill);

    this.knife = buildKnife(mats);
    const rightHand = buildHand(mats, { mirror: 1, gripY: -5.6 });
    this.weapon = new THREE.Group();
    // пивот анимаций — центр кулака, а не гарда: иначе рука улетает при ударе
    this.knife.position.y = 6.2;
    rightHand.position.y = 6.2;
    this.weapon.add(this.knife);
    this.weapon.add(rightHand);

    this.root = new THREE.Group();
    this.root.add(this.weapon);
    this.scene.add(this.root);

    // предплечье живёт отдельно и повторяет движение кисти лишь частично
    this.armCarrier = new THREE.Group();
    const arm = buildForearm(mats, { gripY: -5.6 });
    arm.position.y = 6.2;
    this.armCarrier.add(arm);
    this.scene.add(this.armCarrier);

    // базовая поза (подбирается по кадру, см. tools/shot.mjs)
    this.basePos = new THREE.Vector3(10.196, -8.812, -41.964);
    this.baseRot = new THREE.Euler(-0.006, -0.021, -0.450, 'ZYX');

    this.t = 0;
    this.bobPhase = 0;
    this.bobAmount = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.springY = 0;
    this.springV = 0;
    this.landKick = 0;
    this.anim = null;
    this.animName = null;
    this.animTime = 0;
    this.slashIndex = 0;
    this.struck = false;
    this.onStrike = null;
    this.wasGrounded = true;
    this.prevVelY = 0;
    this.drawTime = 1;
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  get busy() {
    return this.anim !== null;
  }

  play(name) {
    this.animName = name;
    this.anim = ANIMS[name];
    this.animTime = 0;
    this.struck = false;
  }

  attackStart() {
    if (this.anim && this.animName !== 'draw') return undefined;
    const variant = this.slashIndex++ % 2;
    this.play(variant === 0 ? 'slashA' : 'slashB');
    return variant;
  }

  inspectStart() {
    if (this.anim) return;
    this.play('inspect');
  }

  drawStart() {
    this.drawTime = 0;
  }

  update(dt, st) {
    this.t += dt;
    const speedNorm = Math.min(1.5, st.speed / 250);
    const grounded = st.onGround;

    if (grounded && !this.wasGrounded) {
      const impact = Math.min(1, Math.abs(this.prevVelY) / 520);
      this.springV -= 5.6 * impact;
      this.landKick = Math.min(1, impact * 1.3);
    }
    this.wasGrounded = grounded;
    this.prevVelY = st.velY;

    const k = 140;
    const damp = 15;
    this.springV += (-k * this.springY - damp * this.springV) * dt;
    this.springY += this.springV * dt;

    // покачивание при ходьбе
    const targetBob = grounded ? Math.min(1.25, speedNorm) : 0;
    this.bobAmount += (targetBob - this.bobAmount) * Math.min(1, dt * 10);
    this.bobPhase += dt * (5.2 + speedNorm * 5.6);
    const bobX = Math.sin(this.bobPhase) * 0.8 * this.bobAmount;
    const bobY = Math.abs(Math.cos(this.bobPhase)) * -1.1 * this.bobAmount;
    const bobRotZ = Math.sin(this.bobPhase) * 0.035 * this.bobAmount;

    // инерция мыши
    const swayTargetX = THREE.MathUtils.clamp(-st.mdx * 0.03, -0.35, 0.35);
    const swayTargetY = THREE.MathUtils.clamp(st.mdy * 0.03, -0.3, 0.3);
    this.swayX += (swayTargetX - this.swayX) * Math.min(1, dt * 9);
    this.swayY += (swayTargetY - this.swayY) * Math.min(1, dt * 9);

    const pos = this.basePos.clone();
    const rot = this.baseRot.clone(); // порядок осей сохраняем

    // дыхание
    pos.y += Math.sin(this.t * 1.45) * 0.26;
    rot.z += Math.sin(this.t * 0.9) * 0.012;

    // ходьба
    pos.x += bobX;
    pos.y += bobY;
    rot.z += bobRotZ;
    rot.x += Math.abs(Math.cos(this.bobPhase)) * 0.02 * this.bobAmount;

    // присед
    const duck = st.duckFrac || 0;
    pos.y -= duck * 2.4;
    pos.z += duck * 1.2;
    rot.x += duck * 0.1;

    // приземление
    pos.y += this.springY * 1.5;
    rot.x += this.springY * 0.32;
    this.landKick *= Math.max(0, 1 - dt * 7);
    rot.z += this.landKick * 0.05;

    // воздух
    if (!grounded) {
      const rise = THREE.MathUtils.clamp(st.velY / 400, -1, 1);
      pos.y += 0.55 * rise;
      rot.x -= rise * 0.05;
    }

    // инерция мыши
    pos.x += this.swayX * 5.5;
    pos.y += this.swayY * 4.5;
    rot.z += this.swayX * 0.16;
    rot.x -= this.swayY * 0.12;
    rot.y -= this.swayX * 0.1;

    // ---- ключевая анимация (удар/осмотр)
    let knifeSpin = null;
    if (this.anim) {
      this.animTime += dt;
      const nt = Math.min(1, this.animTime / this.anim.dur);
      const pose = this.anim.track.sample(nt);
      pos.x += pose.pos[0];
      pos.y += pose.pos[1];
      pos.z += pose.pos[2];
      rot.x += pose.rot[0];
      rot.y += pose.rot[1];
      rot.z += pose.rot[2];

      if (this.anim.spin) knifeSpin = this.anim.spin.sample(nt).rot;

      if (this.anim.strikeAt !== undefined && !this.struck && nt >= this.anim.strikeAt) {
        this.struck = true;
        this.onStrike?.(this.animName);
      }
      if (nt >= 1) {
        this.anim = null;
        this.animName = null;
      }
    }

    // ---- доставание
    if (this.drawTime < 1) {
      this.drawTime = Math.min(1, this.drawTime + dt / 0.5);
      if (!this.anim) {
        const pose = ANIMS.draw.track.sample(easeOutDraw(this.drawTime));
        pos.x += pose.pos[0];
        pos.y += pose.pos[1];
        pos.z += pose.pos[2];
        rot.x += pose.rot[0];
        rot.y += pose.rot[1];
        rot.z += pose.rot[2];
      }
    }

    // проворот ножа в кисти
    this.knife.position.y = 6.2;
    if (knifeSpin) this.knife.rotation.set(knifeSpin[0], knifeSpin[1], knifeSpin[2]);
    else this.knife.rotation.set(0, 0, 0);

    this.root.position.copy(pos);
    this.root.rotation.set(rot.x, rot.y, rot.z);

    // предплечье тянется за кистью на треть амплитуды
    const follow = 1.0; // рука едет вместе с кистью, но амплитуды ударов ограничены
    this.armCarrier.position.set(
      this.basePos.x + (pos.x - this.basePos.x) * follow,
      this.basePos.y + (pos.y - this.basePos.y) * follow,
      this.basePos.z + (pos.z - this.basePos.z) * follow,
    );
    this.armCarrier.rotation.set(
      this.baseRot.x + (rot.x - this.baseRot.x) * follow,
      this.baseRot.y + (rot.y - this.baseRot.y) * follow,
      this.baseRot.z + (rot.z - this.baseRot.z) * follow,
      this.baseRot.order,
    );
  }

  render(renderer) {
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}

function easeOutDraw(x) {
  // небольшой перелёт при доставании
  const c1 = 1.2;
  const c3 = c1 + 1;
  const p = x - 1;
  return 1 + c3 * p * p * p + c1 * p * p;
}
