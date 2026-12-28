/**
 * map.js — bhop-курс в духе классических CS bhop-карт: линейная трасса из
 * площадок, балок и ступеней с провалами между ними. Промахнулся — упал и
 * начинаешь сначала. Вся геометрия — коробки, они же AABB-коллайдеры,
 * поэтому картинка и физика совпадают всегда.
 */
import * as THREE from '../vendor/three.module.js';
import {
  concrete,
  floorTexture,
  metal,
  painted,
  stripe,
  hazard,
  textPlate,
  snowTexture,
  TILE,
} from './textures.js';
import { FRAGPOINT_PNG } from './logo-data.js';

// профиль трассы
const ARENA = {
  startX: -3800,
  wallH: 640,
  floorTop: 0,
  pitY: -420,
  platformThick: 90,
};

const boxGeoCache = new Map();

/** BoxGeometry с UV, пропорциональными размеру грани (текстура не «плывёт»). */
function boxGeo(w, h, d) {
  const key = `${w.toFixed(1)}|${h.toFixed(1)}|${d.toFixed(1)}`;
  const cached = boxGeoCache.get(key);
  if (cached) return cached;
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const faces = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    const [fw, fh] = faces[f];
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      uv.setXY(idx, uv.getX(idx) * (fw / TILE), uv.getY(idx) * (fh / TILE));
    }
  }
  uv.needsUpdate = true;
  boxGeoCache.set(key, geo);
  return geo;
}

const plateGeo = (w, d) => new THREE.PlaneGeometry(w, d);

export function buildWorld(scene) {
  const colliders = [];
  const meshes = [];
  const decals = [];
  const S = ARENA;

  // ------------------------------------------------------------- материалы
  const fl = floorTexture(7);
  const wallTex = painted(5, [34, 30, 28], 1.3);
  const crateTex = painted(9, [62, 40, 20], 1.2);
  const panelTex = painted(13, [26, 22, 22], 0.7);
  const met = metal(3, [78, 66, 58]);
  const haz = hazard([250, 178, 40]);
  const glow = stripe([255, 122, 26]);
  const glowWarm = stripe([255, 198, 58]);
  const glowRed = stripe([255, 44, 30]);
  const pitTex = concrete(31, [40, 34, 32]);

  const mats = {
    floor: new THREE.MeshStandardMaterial({ map: fl, color: 0x8e8580, roughness: 0.82, metalness: 0.1 }),
    wall: new THREE.MeshStandardMaterial({
      map: wallTex.map,
      bumpMap: wallTex.bump,
      bumpScale: 0.6,
      roughness: 0.85,
      metalness: 0.12,
    }),
    crate: new THREE.MeshStandardMaterial({
      map: crateTex.map,
      bumpMap: crateTex.bump,
      bumpScale: 0.5,
      roughness: 0.8,
      metalness: 0.05,
    }),
    panel: new THREE.MeshStandardMaterial({
      map: panelTex.map,
      roughness: 0.5,
      metalness: 0.4,
    }),
    metal: new THREE.MeshStandardMaterial({
      map: met.map,
      bumpMap: met.bump,
      bumpScale: 0.4,
      roughness: 0.42,
      metalness: 0.85,
    }),
    hazard: new THREE.MeshStandardMaterial({ map: haz, roughness: 0.7, metalness: 0.2 }),
    glow: new THREE.MeshStandardMaterial({
      color: 0x1a0d04,
      emissive: new THREE.Color(0xff7a1a),
      emissiveIntensity: 3.0,
      roughness: 0.4,
    }),
    glowWarm: new THREE.MeshStandardMaterial({
      color: 0x1a1204,
      emissive: new THREE.Color(0xffc63a),
      emissiveIntensity: 2.8,
      roughness: 0.4,
    }),
    glowRed: new THREE.MeshStandardMaterial({
      color: 0x1a0503,
      emissive: new THREE.Color(0xff2c1a),
      emissiveIntensity: 3.2,
      roughness: 0.4,
    }),
    pit: new THREE.MeshStandardMaterial({
      map: pitTex.map,
      bumpMap: pitTex.bump,
      bumpScale: 0.8,
      roughness: 0.55,
      metalness: 0.2,
      color: 0x6a6068,
    }),
  };

  // --------------------------------------------------------------- хелперы
  function box({ x, y, z, w, h, d, mat = mats.wall, collide = true, shadow = true, name = '' }) {
    const mesh = new THREE.Mesh(boxGeo(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.name = name;
    scene.add(mesh);
    meshes.push(mesh);
    if (collide) {
      colliders.push({
        min: { x: x - w / 2, y, z: z - d / 2 },
        max: { x: x + w / 2, y: y + h, z: z + d / 2 },
        name,
      });
    }
    return mesh;
  }

  function floorDecal({ x, y, z, w, d, texture, opacity = 1, rotation = 0 }) {
    const mat = new THREE.MeshStandardMaterial({
      map: texture,
      transparent: true,
      opacity,
      roughness: 0.9,
      metalness: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(plateGeo(w, d), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = rotation;
    mesh.position.set(x, y + 0.6, z);
    mesh.receiveShadow = true;
    scene.add(mesh);
    decals.push(mesh);
    return mesh;
  }

  // ------------------------------------------------------- курс: площадки
  /**
   * Площадка трассы. Курсор идёт по +X, каждая следующая площадка ставится
   * через gap. Возвращает координаты центра — их используем для декора.
   */
  let cursor = S.startX;
  const pads = [];

  function pad({ w, d, y, z = 0, gap = 0, mat = mats.panel, edge = true, name = 'pad' }) {
    const x = cursor + gap + w / 2;
    cursor += gap + w;
    const top = y;
    box({ x, y: top - S.platformThick, z, w, h: S.platformThick, d, mat, name });
    // неоновая кромка по краю площадки — фирменный вид bhop-карт
    if (edge) {
      const em = new THREE.Mesh(new THREE.BoxGeometry(w, 5, 10), mats.glow);
      em.position.set(x, top + 1.5, z + d / 2 - 5);
      scene.add(em);
      const em2 = em.clone();
      em2.position.z = z - d / 2 + 5;
      scene.add(em2);
    }
    const p = { x, y: top, z, w, d };
    pads.push(p);
    return p;
  }

  // 1. стартовая площадка
  const startPad = pad({ w: 940, d: 1080, y: 0, mat: mats.floor, name: 'start-pad' });

  // 2. две прямые для разгона
  pad({ w: 1000, d: 680, y: 0, mat: mats.floor, edge: false, gap: 0, name: 'run-1' });
  pad({ w: 1100, d: 560, y: 0, mat: mats.floor, edge: false, gap: 0, name: 'run-2' });

  // 3. первые прыжки — площадки вразножку
  const zig = [];
  for (let i = 0; i < 6; i++) {
    const z = i % 2 === 0 ? -190 : 190;
    zig.push(pad({ w: 280, d: 300, y: 0, z, gap: 190, name: `zig-${i}` }));
  }

  // 4. ступени вверх (по 40 — прыжок берёт 57)
  let stepY = 0;
  for (let i = 0; i < 4; i++) {
    stepY += 40;
    pad({ w: 320, d: 340, y: stepY, gap: 180, name: `step-${i}` });
  }

  // 5. длинный участок после подъёма
  pad({ w: 1300, d: 460, y: stepY, gap: 200, mat: mats.floor, name: 'highway' });

  // 6. узкие балки
  for (let i = 0; i < 4; i++) {
    pad({ w: 460, d: 130, y: stepY, gap: 240, mat: mats.metal, name: `beam-${i}` });
  }

  // 7. сброс вниз на широкую площадку
  const dropY = 40;
  pad({ w: 720, d: 640, y: dropY, gap: 300, mat: mats.floor, name: 'drop-pad' });

  // 8. пропасть с островками
  for (let i = 0; i < 5; i++) {
    const z = i % 2 === 0 ? 210 : -210;
    pad({ w: 280, d: 280, y: dropY, z, gap: 250, name: `void-${i}` });
  }

  // 9. финишная площадка
  const finishPad = pad({ w: 1000, d: 1100, y: dropY, gap: 250, mat: mats.floor, name: 'finish-pad' });
  const courseEnd = cursor;

  // неоновые дорожки по прямым разгона
  for (const [z, mat] of [
    [-170, mats.glow],
    [-152, mats.glowRed],
    [170, mats.glow],
    [152, mats.glowRed],
  ]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(2100, 4, 8), mat);
    strip.position.set(-2180, S.floorTop + 3, z);
    strip.castShadow = false;
    scene.add(strip);
  }

  // ------------------------------------------------- декор: город вокруг
  // тёмные башни с горящими окнами по обочинам — они и дают глубину кадра
  const towerMat = new THREE.MeshStandardMaterial({ color: 0x14100f, roughness: 0.9, metalness: 0.1 });
  const winMat = new THREE.MeshStandardMaterial({
    color: 0x2a1204,
    emissive: new THREE.Color(0xffa63a),
    emissiveIntensity: 2.2,
    roughness: 0.5,
  });
  const winMatRed = new THREE.MeshStandardMaterial({
    color: 0x1a0503,
    emissive: new THREE.Color(0xff3a1a),
    emissiveIntensity: 2.2,
    roughness: 0.5,
  });
  const rnd = (seed) => {
    let s = seed;
    return () => {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
  };
  const rd = rnd(17);

  for (let i = 0; i < 26; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const x = S.startX + (i * 780) % (courseEnd - S.startX);
    const z = side * (1500 + rd() * 2600);
    const h = 900 + rd() * 2600;
    const w = 420 + rd() * 700;
    const d = 420 + rd() * 700;
    box({
      x,
      y: -700,
      z,
      w,
      h,
      d,
      mat: towerMat,
      collide: false,
      shadow: false,
      name: 'tower',
    });
    // окна
    const rows = Math.floor(h / 260);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < 3; c++) {
        if (rd() > 0.55) continue;
        const win = new THREE.Mesh(
          new THREE.BoxGeometry(60, 90, 6),
          rd() > 0.75 ? winMatRed : winMat,
        );
        win.position.set(
          x - w / 2 + 80 + c * (w / 3.4),
          -700 + 160 + r * 260,
          z + (side > 0 ? -d / 2 - 4 : d / 2 + 4),
        );
        scene.add(win);
      }
    }
  }

  // дальние горы
  const mountainMat = new THREE.MeshStandardMaterial({
    color: 0x232838,
    roughness: 1,
    metalness: 0,
    flatShading: true,
  });
  for (let i = 0; i < 24; i++) {
    const a = (i * 137.5 * Math.PI) / 180;
    const dist = 8000 + ((i * 977) % 9000);
    const w = 2600 + ((i * 613) % 3600);
    const h = 700 + ((i * 421) % 1500);
    const x = Math.cos(a) * dist;
    const z = Math.sin(a) * dist;
    if (Math.abs(x) < 6000 && Math.abs(z) < 6000) continue;
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(w / 2, h, 5 + (i % 3), 1), mountainMat);
    mesh.position.set(x, h / 2 - 300, z);
    mesh.rotation.y = (i * 1.7) % Math.PI;
    scene.add(mesh);
  }

  // ------------------------------------------------------------ зима
  const snowTex = snowTexture(23);
  snowTex.repeat.set(1.5, 1.5);
  mats.snow = new THREE.MeshStandardMaterial({
    map: snowTex,
    color: 0xdfe9f7,
    roughness: 0.92,
    metalness: 0.02,
  });
  const snowCapMat = new THREE.MeshStandardMaterial({
    map: snowTex,
    color: 0xeaf2ff,
    roughness: 0.95,
    metalness: 0,
  });

  // снег ложится на верх всех площадок и выступов
  for (const c of colliders) {
    const w = c.max.x - c.min.x;
    const d = c.max.z - c.min.z;
    const h = c.max.y - c.min.y;
    if (h < 40 || w < 60 || d < 60) continue;
    // тонкий слой по краям, чтобы не закрывать неоновые кромки
    const cap = new THREE.Mesh(boxGeo(w * 0.96, 7, d * 0.9), snowCapMat);
    cap.position.set((c.min.x + c.max.x) / 2, c.max.y + 3.5, (c.min.z + c.max.z) / 2);
    cap.receiveShadow = true;
    cap.castShadow = false;
    scene.add(cap);
  }

  // сугробы на широких площадках
  const driftGeo = new THREE.IcosahedronGeometry(1, 1);
  const bigPads = pads.filter((p) => p.w > 600 && p.d > 500);
  for (const p of bigPads) {
    for (let i = 0; i < 7; i++) {
      const drift = new THREE.Mesh(driftGeo, mats.snow);
      const size = 60 + rd() * 150;
      drift.scale.set(size, 20 + rd() * 34, size * 0.7);
      drift.position.set(
        p.x + (rd() - 0.5) * (p.w - 160),
        p.y - 6,
        p.z + (rd() - 0.5) * (p.d - 160),
      );
      drift.rotation.y = rd() * Math.PI;
      drift.receiveShadow = true;
      scene.add(drift);
    }
  }

  // ёлки вдоль трассы + огоньки и гирлянды между ними
  const treeGreen = new THREE.MeshStandardMaterial({ color: 0x14321f, roughness: 0.9, metalness: 0.02 });
  const treeSnow = new THREE.MeshStandardMaterial({ color: 0xdfeaf8, roughness: 0.95, metalness: 0 });
  const lightPositions = [];
  const treeSpots = [];
  for (let i = 0; i < 22; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const x = S.startX + 300 + i * 700;
    const z = side * (760 + rd() * 380);
    const hgt = 200 + rd() * 180;
    const mound = new THREE.Mesh(driftGeo, mats.snow);
    mound.scale.set(190 + rd() * 90, 70, 190 + rd() * 90);
    mound.position.set(x, -120, z);
    mound.receiveShadow = true;
    scene.add(mound);
    const base = new THREE.Group();
    base.position.set(x, -60, z);
    for (let t = 0; t < 3; t++) {
      const r = (1 - t * 0.24) * (hgt * 0.3);
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(r, hgt * 0.52, 9, 1),
        t === 2 ? treeSnow : treeGreen,
      );
      cone.position.y = 40 + hgt * 0.2 + t * hgt * 0.24;
      base.add(cone);
    }
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(9, 12, hgt * 0.25, 7),
      new THREE.MeshStandardMaterial({ color: 0x2a1d13, roughness: 1 }),
    );
    trunk.position.y = 45;
    base.add(trunk);
    scene.add(base);
    treeSpots.push([x, z]);
    for (let l = 0; l < 9; l++) {
      const a = (l / 9) * Math.PI * 2 + rd();
      const rad = hgt * 0.22 + rd() * 20;
      lightPositions.push([x + Math.cos(a) * rad, 60 + rd() * hgt * 0.8, z + Math.sin(a) * rad]);
    }
  }

  // гирлянды между ёлками по каждой стороне
  for (const side of [1, -1]) {
    const row = treeSpots.filter(([, z]) => Math.sign(z) === side).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i + 1 < row.length; i++) {
      const [x0, z0] = row[i];
      const [x1, z1] = row[i + 1];
      const span = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(4, Math.round(span / 50));
      for (let k = 1; k < n; k++) {
        const t = k / n;
        lightPositions.push([
          x0 + (x1 - x0) * t,
          260 + 120 - Math.sin(t * Math.PI) * 90,
          z0 + (z1 - z0) * t,
        ]);
      }
    }
  }

  const bulbGeo = new THREE.SphereGeometry(7, 6, 5);
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0x2a1204,
    emissive: new THREE.Color(0xffb23a),
    emissiveIntensity: 3.2,
    roughness: 0.4,
  });
  const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lightPositions.length);
  const mtx = new THREE.Matrix4();
  const col = new THREE.Color();
  const palette = [0xffb23a, 0xff7a1a, 0xff2c1a, 0xffe08a];
  lightPositions.forEach((p, i) => {
    mtx.makeTranslation(p[0], p[1], p[2]);
    bulbs.setMatrixAt(i, mtx);
    col.setHex(palette[i % palette.length]);
    bulbs.setColorAt(i, col);
  });
  bulbs.instanceMatrix.needsUpdate = true;
  if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;
  scene.add(bulbs);

  // ------------------------------------------------- логотипы Frag Point
  const logoCanvas = document.createElement('canvas');
  logoCanvas.width = 200;
  logoCanvas.height = 120;
  const logoTex = new THREE.CanvasTexture(logoCanvas);
  logoTex.colorSpace = THREE.SRGBColorSpace;
  if (typeof Image !== 'undefined') {
    const img = new Image();
    img.onload = () => {
      const g2 = logoCanvas.getContext('2d');
      g2.clearRect(0, 0, 200, 120);
      g2.drawImage(img, 0, 0, 200, 120);
      logoTex.needsUpdate = true;
    };
    img.src = FRAGPOINT_PNG;
  }

  const logoMat = () =>
    new THREE.MeshStandardMaterial({
      map: logoTex,
      transparent: true,
      side: THREE.DoubleSide,
      roughness: 0.5,
      metalness: 0.1,
      emissive: new THREE.Color(0xff5522),
      emissiveIntensity: 0.9,
      emissiveMap: logoTex,
      depthWrite: false,
    });

  function banner({ x, y, z, w, h, rotY = 0 }) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), logoMat());
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    scene.add(mesh);
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(w * 1.06, h * 1.09, 8),
      new THREE.MeshStandardMaterial({
        color: 0x14100f,
        roughness: 0.6,
        metalness: 0.4,
        emissive: new THREE.Color(0xff7a1a),
        emissiveIntensity: 0.3,
      }),
    );
    frame.position.copy(mesh.position);
    frame.rotation.y = rotY;
    frame.translateZ(-10);
    scene.add(frame);
    return mesh;
  }

  // арка над финишем
  {
    const fx = finishPad.x;
    const fz = finishPad.z;
    const d = finishPad.d;
    for (const side of [-1, 1]) {
      box({
        x: fx + 60,
        y: -40,
        z: fz + side * (d / 2 - 90),
        w: 90,
        h: 780,
        d: 90,
        mat: mats.metal,
        collide: false,
        name: 'finish-pillar',
      });
    }
    box({
      x: fx + 60,
      y: 740,
      z: fz,
      w: 110,
      h: 110,
      d: d - 120,
      mat: mats.metal,
      collide: false,
      name: 'finish-arch',
    });
    banner({ x: fx + 8, y: 800, z: fz, w: 760, h: 456, rotY: -Math.PI / 2 });
    banner({ x: fx - 420, y: 300, z: fz, w: 460, h: 276, rotY: -Math.PI / 2 });
  }

  // большой логотип и таблички по трассе
  banner({ x: startPad.x, y: 300, z: startPad.z - 520, w: 520, h: 312, rotY: 0 });
  banner({ x: startPad.x - 430, y: 260, z: startPad.z + 520, w: 460, h: 276, rotY: Math.PI });
  for (let i = 0; i < 4; i++) {
    const p = pads[Math.floor((i + 1) * (pads.length / 5))];
    if (!p) continue;
    banner({ x: p.x, y: p.y + 240, z: p.z - p.d / 2 - 120, w: 380, h: 228, rotY: 0 });
  }
  floorDecal({
    x: startPad.x,
    y: startPad.y,
    z: startPad.z,
    w: 700,
    d: 420,
    texture: logoTex,
    opacity: 0.95,
  });

  // номер секции на финише
  const finishTex = textPlate('FINISH', { size: 256, color: '#ffb23a', bg: '#140f0d' });
  const finishSign = new THREE.Mesh(
    new THREE.PlaneGeometry(520, 140),
    new THREE.MeshStandardMaterial({
      map: finishTex,
      transparent: true,
      emissive: new THREE.Color(0xffb23a),
      emissiveIntensity: 1.2,
      emissiveMap: finishTex,
    }),
  );
  finishSign.position.set(finishPad.x - 260, finishPad.y + 300, finishPad.z);
  finishSign.rotation.y = Math.PI / 2;
  scene.add(finishSign);

  // дно пропасти — чтобы провал читался как бездна, а не пустота
  mats.pit.color = new THREE.Color(0x1c1a20);
  box({
    x: (S.startX + courseEnd) / 2,
    y: S.pitY - 900,
    z: 0,
    w: courseEnd - S.startX + 6000,
    h: 60,
    d: 12000,
    mat: mats.pit,
    collide: false,
    shadow: false,
    name: 'void-floor',
  });


  // ---------------------------------------------- тир для тренировки аима
  // Площадка за спиной на спавне: стена-мишень и объём, в котором прыгает шар.
  const aimBackX = S.startX - 1150;
  const aimFrontX = S.startX + 40; // внахлёст со стартовой площадкой, без щели в полу
  // пол
  box({
    x: (aimBackX + aimFrontX) / 2,
    y: -S.platformThick,
    z: 0,
    w: aimFrontX - aimBackX,
    h: S.platformThick,
    d: 1800,
    mat: mats.floor,
    name: 'aim-floor',
  });
  // задняя стена и борта
  box({ x: aimBackX, y: -60, z: 0, w: 110, h: 900, d: 1800, mat: mats.wall, name: 'aim-wall' });
  for (const side of [-1, 1]) {
    box({
      x: (aimBackX + aimFrontX) / 2,
      y: -60,
      z: side * 900,
      w: aimFrontX - aimBackX,
      h: 900,
      d: 90,
      mat: mats.wall,
      name: 'aim-side',
    });
  }
  // ------------------------------------------------------ зона мишени
  // шар появляется только внутри этого прямоугольника на стене
  const aimFaceX = aimBackX + 55; // лицевая плоскость стены
  const aimRect = { yMin: 70, yMax: 430, zMin: -740, zMax: 740 };
  const aimBallX = aimFaceX + 34; // шар висит чуть впереди стены

  // ровно та рамка, внутри которой может появиться шар
  const frameW = aimRect.zMax - aimRect.zMin;
  const frameH = aimRect.yMax - aimRect.yMin;
  const barMat = mats.glowWarm;
  for (const y of [aimRect.yMin, aimRect.yMax]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(8, 9, frameW), barMat);
    bar.position.set(aimFaceX + 6, y, 0);
    scene.add(bar);
  }
  for (const z of [aimRect.zMin, aimRect.zMax]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(8, frameH, 9), mats.glowRed);
    bar.position.set(aimFaceX + 6, (aimRect.yMin + aimRect.yMax) / 2, z);
    scene.add(bar);
  }
  // подсветка самой зоны — тусклый прямоугольник, чтобы область читалась
  const zoneMat = new THREE.MeshBasicMaterial({
    color: 0xff7a1a,
    transparent: true,
    opacity: 0.07,
    depthWrite: false,
  });
  const zone = new THREE.Mesh(new THREE.PlaneGeometry(frameW, frameH), zoneMat);
  zone.position.set(aimFaceX + 4, (aimRect.yMin + aimRect.yMax) / 2, 0);
  zone.rotation.y = Math.PI / 2;
  scene.add(zone);

  // подпись
  const aimTex = textPlate('AIM TRAINING', { size: 256, color: '#ffb23a', bg: '#140f0d' });
  const aimSign = new THREE.Mesh(
    new THREE.PlaneGeometry(900, 220),
    new THREE.MeshStandardMaterial({
      map: aimTex,
      transparent: true,
      emissive: new THREE.Color(0xffb23a),
      emissiveIntensity: 1.1,
      emissiveMap: aimTex,
    }),
  );
  aimSign.position.set(aimFaceX + 10, 640, 0);
  aimSign.rotation.y = Math.PI / 2;
  scene.add(aimSign);

  // объём, по которому прыгает цель
  const aim = {
    // плоскость: шар всегда на одной оси X, гуляет только по прямоугольнику
    x: aimBallX,
    min: { y: aimRect.yMin + 40, z: aimRect.zMin + 40 },
    max: { y: aimRect.yMax - 40, z: aimRect.zMax - 40 },
    rect: aimRect,
    anchor: { x: aimFrontX - 120, y: 0, z: 0 },
  };

  // ---------------------------------------------------------- триггеры
  const triggers = {
    start: {
      min: { x: startPad.x - 120, y: -200, z: -900 },
      max: { x: startPad.x + 120, y: 500, z: 900 },
    },
    finish: {
      min: { x: finishPad.x - 140, y: finishPad.y - 200, z: finishPad.z - 900 },
      max: { x: finishPad.x + 140, y: finishPad.y + 700, z: finishPad.z + 900 },
    },
  };

  return {
    colliders,
    meshes,
    triggers,
    spawn: { x: startPad.x - 260, y: startPad.y, z: startPad.z, yaw: -Math.PI / 2 },
    eye: 64,
    pitY: S.pitY,
    fallLimit: S.pitY + 80,
    aim,
    bounds: { xMin: S.startX, xMax: courseEnd, zHalf: 900, wallH: S.wallH, floorTop: 0, pitY: S.pitY },
    course: { startX: S.startX, endX: courseEnd, pads },
  };
}
