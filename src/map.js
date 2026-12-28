/**
 * map.js — полигон для теста баннихопа.
 * Вся геометрия строится коробками: они же служат коллайдерами (AABB),
 * поэтому физика и картинка всегда совпадают.
 */
import * as THREE from '../vendor/three.module.js';
import { concrete, floorTexture, metal, painted, stripe, hazard, textPlate, snowTexture, TILE } from './textures.js';
import { FRAGPOINT_PNG } from './logo-data.js';

const ARENA = {
  xMin: -3900,
  xMax: 3900,
  zHalf: 720,
  wallH: 640,
  floorTop: 0,
  pitY: -600,
  stairsX: 2600,
  landingY: 144,
  finishX: 3760,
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
    [d, h], // +X
    [d, h], // -X
    [w, d], // +Y
    [w, d], // -Y
    [w, h], // +Z
    [w, h], // -Z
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

function plateGeo(w, d) {
  return new THREE.PlaneGeometry(w, d);
}

export function buildWorld(scene) {
  const colliders = [];
  const meshes = [];
  const decals = [];

  // ------------------------------------------------------------- материалы
  const fl = floorTexture(7);
  const wallTex = painted(5, [34, 30, 28], 1.3);
  const crateTex = painted(9, [62, 40, 20], 1.2);
  const panelTex = painted(13, [24, 21, 22], 0.7);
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
      roughness: 0.48,
      metalness: 0.45,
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
      emissiveIntensity: 3.2,
      roughness: 0.4,
    }),
    glowWarm: new THREE.MeshStandardMaterial({
      color: 0x1a1204,
      emissive: new THREE.Color(0xffc63a),
      emissiveIntensity: 3.0,
      roughness: 0.4,
    }),
    glowRed: new THREE.MeshStandardMaterial({
      color: 0x1a0503,
      emissive: new THREE.Color(0xff2c1a),
      emissiveIntensity: 3.4,
      roughness: 0.4,
    }),
    pit: new THREE.MeshStandardMaterial({
      map: pitTex.map,
      bumpMap: pitTex.bump,
      bumpScale: 0.8,
      roughness: 0.55,
      metalness: 0.2,
      color: 0x8a9096,
    }),
  };

  // ---------------------------------------------------------------- хелперы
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

  /** Плоская наклейка на полу (не участвует в коллизиях). */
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
    mesh.position.set(x, y + 0.4, z);
    mesh.receiveShadow = true;
    scene.add(mesh);
    decals.push(mesh);
    return mesh;
  }

  /** Табличка, висящая вертикально (например, над воротами). */
  function sign({ x, y, z, w, h, texture, rotY = 0 }) {
    const mat = new THREE.MeshStandardMaterial({
      map: texture,
      transparent: true,
      roughness: 0.7,
      metalness: 0.1,
      emissive: new THREE.Color(0x223038),
      emissiveIntensity: 0.35,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    scene.add(mesh);
    return mesh;
  }

  const S = ARENA;

  // ------------------------------------------------------------------- пол
  // стартовая площадка + прямая для разгона (одна плита)
  box({
    x: (S.xMin + 0) / 2,
    y: S.floorTop - 80,
    z: 0,
    w: 0 - S.xMin,
    h: 80,
    d: S.zHalf * 2,
    mat: mats.floor,
    name: 'floor-straight',
  });

  // стартовая зона чуть темнее (визуальный акцент)
  floorDecal({
    x: -3450,
    y: S.floorTop,
    z: 0,
    w: 900,
    d: 450,
    texture: textPlate('СТАРТ', {
      color: '#d9f7f2',
      bg: null,
      accent: null,
      font: 'bold 190px "Arial Narrow", Arial, sans-serif',
      w: 1024,
      h: 512,
    }),
    opacity: 0.42,
  });

  // ------------------------------------------------------- секция провалов
  const gapPlatforms = [
    { x0: 0, len: 400, top: 0 }, // нужно ~245 u/s
    { x0: 580, len: 400, top: 0 }, // провал 180
    { x0: 1200, len: 400, top: 24 }, // провал 220 (~300 u/s)
    { x0: 1860, len: 680, top: 24 }, // провал 260 (~355 u/s)
  ];
  gapPlatforms.forEach((p, i) => {
    box({
      x: p.x0 + p.len / 2,
      y: p.top - 80,
      z: 0,
      w: p.len,
      h: 80,
      d: S.zHalf * 2,
      mat: mats.floor,
      name: `gap-platform-${i}`,
    });
    // светящаяся кромка площадки
    box({
      x: p.x0 + p.len / 2,
      y: p.top,
      z: S.zHalf - 6,
      w: p.len,
      h: 3,
      d: 12,
      mat: mats.glow,
      collide: false,
      shadow: false,
    });
    box({
      x: p.x0 + p.len / 2,
      y: p.top,
      z: -S.zHalf + 6,
      w: p.len,
      h: 3,
      d: 12,
      mat: mats.glow,
      collide: false,
      shadow: false,
    });
  });

  // «яма» под провалами
  box({
    x: 1300,
    y: S.pitY - 80,
    z: 0,
    w: 3000,
    h: 80,
    d: S.zHalf * 2,
    mat: mats.pit,
    name: 'pit-floor',
  });

  // ---------------------------------------------------------- лестница
  const steps = 8;
  const stepH = S.landingY / steps; // 18
  const stepD = 60;
  for (let i = 0; i < steps; i++) {
    box({
      x: S.stairsX + i * stepD + stepD / 2,
      y: S.floorTop - 80,
      z: 0,
      w: stepD,
      h: 80 + (i + 1) * stepH,
      d: S.zHalf * 2,
      mat: mats.wall,
      name: `step-${i}`,
    });
  }

  // верхняя площадка
  const landingX0 = S.stairsX + steps * stepD;
  box({
    x: (landingX0 + S.xMax) / 2,
    y: S.landingY - 100,
    z: 0,
    w: S.xMax - landingX0,
    h: 100,
    d: S.zHalf * 2,
    mat: mats.floor,
    name: 'landing',
  });

  // --------------------------------------------------------------- стены
  const wallT = 80;
  [-1, 1].forEach((side) => {
    box({
      x: (S.xMin + S.xMax) / 2,
      y: -80,
      z: side * (S.zHalf + wallT / 2),
      w: S.xMax - S.xMin,
      h: S.wallH + 80,
      d: wallT,
      mat: mats.wall,
      name: 'side-wall',
    });
    // рёбра-пилястры
    for (let x = S.xMin + 200; x < S.xMax; x += 512) {
      box({
        x,
        y: 0,
        z: side * (S.zHalf - 30),
        w: 90,
        h: S.wallH,
        d: 60,
        mat: mats.panel,
        name: 'pillar',
      });
      // светящаяся вставка в пилястре
      box({
        x,
        y: 220,
        z: side * (S.zHalf - 62),
        w: 16,
        h: 200,
        d: 6,
        mat: mats.glow,
        collide: false,
        shadow: false,
      });
    }
    // верхняя светящаяся полоса вдоль стены
    box({
      x: (S.xMin + S.xMax) / 2,
      y: S.wallH - 26,
      z: side * (S.zHalf - 8),
      w: S.xMax - S.xMin,
      h: 14,
      d: 14,
      mat: mats.glow,
      collide: false,
      shadow: false,
    });
  });

  // торцевые стены
  box({
    x: S.xMin - wallT / 2,
    y: -80,
    z: 0,
    w: wallT,
    h: S.wallH + 80,
    d: S.zHalf * 2 + wallT * 2,
    mat: mats.wall,
    name: 'end-wall-start',
  });
  box({
    x: S.xMax + wallT / 2,
    y: -80,
    z: 0,
    w: wallT,
    h: S.wallH + 80,
    d: S.zHalf * 2 + wallT * 2,
    mat: mats.wall,
    name: 'end-wall-finish',
  });

  // ------------------------------------------------------------ ворота
  function gate(x, { y = 0, label = null, warm = false } = {}) {
    const mat = warm ? mats.glowWarm : mats.glow;
    // стойки
    [-1, 1].forEach((side) => {
      box({
        x,
        y,
        z: side * (S.zHalf - 40),
        w: 30,
        h: 380,
        d: 30,
        mat: mats.metal,
        name: 'gate-post',
      });
      box({
        x,
        y: y + 300,
        z: side * (S.zHalf - 40),
        w: 12,
        h: 70,
        d: 12,
        mat,
        collide: false,
        shadow: false,
      });
    });
    // перекладина
    box({
      x,
      y: y + 360,
      z: 0,
      w: 26,
      h: 26,
      d: S.zHalf * 2,
      mat: mats.metal,
      name: 'gate-beam',
    });
    box({
      x,
      y: y + 388,
      z: 0,
      w: 10,
      h: 8,
      d: S.zHalf * 2 - 80,
      mat,
      collide: false,
      shadow: false,
    });
    if (label) {
      sign({
        x,
        y: y + 300,
        z: 0,
        w: 300,
        h: 75,
        texture: textPlate(label, {
          color: '#eafcff',
          bg: 'rgba(10,14,16,0.85)',
          accent: warm ? '#ff8a3e' : '#3fe6cd',
          font: 'bold 110px "Arial Narrow", Arial, sans-serif',
          w: 512,
          h: 128,
        }),
      });
    }
  }

  gate(-3000, { label: 'START' });
  gate(-2400);
  gate(-1600);
  gate(-800);
  gate(0, { label: 'GAPS' });
  gate(S.xMax - 140, { y: S.landingY, label: 'FINISH', warm: true });

  // ------------------------------------------------- размеченные дистанции
  for (let x = -2400, i = 1; x <= 2000; x += 512, i++) {
    // метка у стены
    box({
      x,
      y: S.floorTop,
      z: -S.zHalf + 46,
      w: 6,
      h: 2,
      d: 70,
      mat: mats.glow,
      collide: false,
      shadow: false,
    });
    floorDecal({
      x,
      y: S.floorTop,
      z: S.zHalf - 120,
      w: 220,
      d: 110,
      texture: textPlate(`${(i * 512)}`, {
        color: '#9fd8cf',
        bg: null,
        accent: null,
        font: 'bold 150px "Arial Narrow", Arial, sans-serif',
        w: 512,
        h: 256,
      }),
      opacity: 0.35,
    });
  }

  // ------------------------------------------------- тренажёр приседа/прыжка
  const trainX = -3450;
  const trainZ = -520;
  [32, 45, 54, 72].forEach((h, i) => {
    const bx = trainX + i * 210;
    box({
      x: bx,
      y: S.floorTop,
      z: trainZ,
      w: 170,
      h,
      d: 170,
      mat: mats.crate,
      name: `crate-${h}`,
    });
    box({
      x: bx,
      y: S.floorTop + h,
      z: trainZ - 85,
      w: 170,
      h: 2,
      d: 4,
      mat: mats.glow,
      collide: false,
      shadow: false,
    });
    floorDecal({
      x: bx,
      y: S.floorTop,
      z: trainZ + 130,
      w: 170,
      d: 60,
      texture: textPlate(`${h}u`, {
        color: '#cfe9e4',
        bg: null,
        accent: null,
        font: 'bold 130px Arial, sans-serif',
        w: 512,
        h: 192,
      }),
      opacity: 0.4,
    });
  });

  // проём для приседа (высота 56 — только в присяде)
  const tunnelX = -3450;
  const tunnelZ = 520;
  box({
    x: tunnelX,
    y: S.floorTop + 56,
    z: tunnelZ,
    w: 380,
    h: 116,
    d: 200,
    mat: mats.wall,
    name: 'tunnel-lintel',
  });
  [-1, 1].forEach((side) =>
    box({
      x: tunnelX + side * 215,
      y: S.floorTop,
      z: tunnelZ,
      w: 50,
      h: 172,
      d: 200,
      mat: mats.hazard,
      name: 'tunnel-jamb',
    })
  );
  floorDecal({
    x: tunnelX,
    y: S.floorTop,
    z: tunnelZ + 300,
    w: 300,
    d: 80,
    texture: textPlate('CTRL', {
      color: '#ffd25e',
      bg: null,
      accent: null,
      font: 'bold 150px Arial, sans-serif',
      w: 512,
      h: 160,
    }),
    opacity: 0.5,
  });

  // ------------------------------------------------------------ декор
  // дальние «горы» за стенами
  const randMountain = (i) => {
    const a = (i * 137.5 * Math.PI) / 180;
    const dist = 7000 + ((i * 977) % 9000);
    const w = 2600 + ((i * 613) % 3600);
    const h = 700 + ((i * 421) % 1500);
    return { x: Math.cos(a) * dist, z: Math.sin(a) * dist, w, h };
  };
  const mountainMat = new THREE.MeshStandardMaterial({
    color: 0x2b3040,
    roughness: 1,
    metalness: 0,
    flatShading: true,
  });
  for (let i = 0; i < 22; i++) {
    const m = randMountain(i);
    if (Math.abs(m.x) < 5200 && Math.abs(m.z) < 5200) continue;
    const geo = new THREE.ConeGeometry(m.w / 2, m.h, 5 + (i % 3), 1);
    const mesh = new THREE.Mesh(geo, mountainMat);
    mesh.position.set(m.x, m.h / 2 - 300, m.z);
    mesh.rotation.y = (i * 1.7) % Math.PI;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    scene.add(mesh);
  }

  // ящики и бочки у стен — просто для «жизни» кадра
  const props = [
    [-2700, 300, 1],
    [-2680, 380, 0.8],
    [-1500, -560, 1.15],
    [-900, 620, 0.9],
    [1500, 600, 1],
    [2300, -600, 1.1],
  ];
  props.forEach(([x, z, s], i) => {
    box({
      x,
      y: S.floorTop,
      z,
      w: 120 * s,
      h: 120 * s,
      d: 120 * s,
      mat: mats.crate,
      name: `prop-crate-${i}`,
    });
    box({
      x: x + 70 * s,
      y: S.floorTop,
      z: z + 10,
      w: 90 * s,
      h: 90 * s,
      d: 90 * s,
      mat: mats.hazard,
      name: `prop-haz-${i}`,
    });
  });

  // лампы на полу (тёплые пятна)
  for (let x = -3300; x < 3600; x += 700) {
    const lamp = new THREE.Mesh(
      new THREE.CylinderGeometry(26, 30, 12, 12),
      new THREE.MeshStandardMaterial({
        color: 0x222426,
        emissive: new THREE.Color(0xffd9a8),
        emissiveIntensity: 2.2,
        roughness: 0.5,
      })
    );
    lamp.position.set(x, S.floorTop + 6, 0);
    lamp.castShadow = false;
    scene.add(lamp);
  }


  // -------------------------------------------------- зима и оформление клуба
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

  // снег шапками ложится на всё, у чего есть верх: ящики, стены, выступы
  for (const c of colliders) {
    const w = c.max.x - c.min.x;
    const d = c.max.z - c.min.z;
    const h = c.max.y - c.min.y;
    if (c.max.y < 40 || h < 40 || w < 40 || d < 40) continue; // мелочь пропускаем
    if (w > 900 && d > 300) continue; // огромные плиты пола не засыпаем целиком
    const cap = new THREE.Mesh(boxGeo(w * 1.04, 9, d * 1.04), snowCapMat);
    cap.position.set((c.min.x + c.max.x) / 2, c.max.y + 4.5, (c.min.z + c.max.z) / 2);
    cap.receiveShadow = true;
    cap.castShadow = false;
    scene.add(cap);
  }

  // сугробы вдоль стен — приплюснутые ледяные шары
  const driftGeo = new THREE.IcosahedronGeometry(1, 1);
  const rnd = (seed) => {
    let x = seed * 9301 + 49297;
    return () => {
      x = (x * 9301 + 49297) % 233280;
      return x / 233280;
    };
  };
  const rd = rnd(7);
  for (let i = 0; i < 64; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const x = -3800 + ((i * 137) % 7600);
    const z = side * (600 + rd() * 110);
    const drift = new THREE.Mesh(driftGeo, mats.snow);
    const w = 90 + rd() * 260;
    drift.scale.set(w, 26 + rd() * 46, w * (0.6 + rd() * 0.7));
    drift.position.set(x, S.floorTop - 4, z);
    drift.rotation.y = rd() * Math.PI;
    drift.castShadow = false;
    drift.receiveShadow = true;
    scene.add(drift);
  }

  // ёлки с огнями по обочинам
  const treeGreen = new THREE.MeshStandardMaterial({ color: 0x14321f, roughness: 0.9, metalness: 0.02 });
  const treeSnow = new THREE.MeshStandardMaterial({ color: 0xdfeaf8, roughness: 0.95, metalness: 0 });
  const lightPositions = [];
  const treeSpots = [];
  for (let i = 0; i < 18; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const x = -3500 + i * 400 + (rd() - 0.5) * 90;
    const z = side * (500 + rd() * 150);
    if (Math.abs(x) > 3820) continue;
    treeSpots.push([x, z]);
    const hgt = 190 + rd() * 150;
    const base = new THREE.Group();
    base.position.set(x, S.floorTop, z);
    for (let t = 0; t < 3; t++) {
      const r = (1 - t * 0.24) * (hgt * 0.3);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r, hgt * 0.52, 9, 1), t === 2 ? treeSnow : treeGreen);
      cone.position.y = hgt * 0.2 + t * hgt * 0.24;
      cone.castShadow = false;
      base.add(cone);
    }
    // ствол
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(9, 12, hgt * 0.25, 7), new THREE.MeshStandardMaterial({ color: 0x2a1d13, roughness: 1 }));
    trunk.position.y = hgt * 0.1;
    base.add(trunk);
    scene.add(base);
    // огоньки вокруг ёлки
    for (let l = 0; l < 9; l++) {
      const a = (l / 9) * Math.PI * 2 + rd();
      const rad = hgt * 0.22 + rd() * 20;
      lightPositions.push([x + Math.cos(a) * rad, S.floorTop + 40 + rd() * hgt * 0.75, z + Math.sin(a) * rad]);
    }
  }

  // гирлянды между ёлками вдоль обеих сторон
  for (const side of [1, -1]) {
    const row = treeSpots.filter(([, z]) => Math.sign(z) === side).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i + 1 < row.length; i++) {
      const [x0, z0] = row[i];
      const [x1, z1] = row[i + 1];
      const span = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(4, Math.round(span / 46));
      for (let k = 1; k < n; k++) {
        const t = k / n;
        const sag = Math.sin(t * Math.PI) * 90;
        lightPositions.push([
          x0 + (x1 - x0) * t,
          S.floorTop + 300 - sag + Math.sin(t * Math.PI * 3) * 12,
          z0 + (z1 - z0) * t,
        ]);
      }
    }
  }

  // сами лампочки — один InstancedMesh, чтобы не плодить дроуколлы
  const bulbGeo = new THREE.SphereGeometry(7, 6, 5);
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0x2a1204,
    emissive: new THREE.Color(0xffb23a),
    emissiveIntensity: 3.6,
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
  bulbs.castShadow = false;
  scene.add(bulbs);

  // ------------------------------------------------------- логотип Frag Point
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
      emissiveIntensity: 0.85,
      emissiveMap: logoTex,
      depthWrite: false,
    });

  function banner({ x, y, z, w, h, rotY = 0, tilt = 0 }) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), logoMat());
    mesh.position.set(x, y, z);
    mesh.rotation.set(tilt, rotY, 0);
    scene.add(mesh);
    // рамка
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(w * 1.06, h * 1.09, 6),
      new THREE.MeshStandardMaterial({ color: 0x14100f, roughness: 0.6, metalness: 0.4, emissive: new THREE.Color(0xff7a1a), emissiveIntensity: 0.25 }),
    );
    frame.position.set(x, y, z);
    frame.rotation.set(tilt, rotY, 0);
    frame.translateZ(-8);
    scene.add(frame);
    return mesh;
  }

  // над финишными воротами, на боковых стенах и у старта
  banner({ x: S.finishX - 24, y: 470, z: 0, w: 620, h: 372, rotY: -Math.PI / 2 });
  banner({ x: -2920, y: 430, z: 0, w: 520, h: 312, rotY: Math.PI / 2 });
  for (const [x, side] of [[-2400, 1], [-600, -1], [1200, 1], [2600, -1]]) {
    banner({ x, y: 380, z: side * (S.zHalf - 14), w: 460, h: 276, rotY: side > 0 ? Math.PI : 0 });
  }
  // неоновые дорожки по полу — читаются и днём, и в ночном свете
  for (const [z, mat] of [
    [-330, mats.glow],
    [-330 + 18, mats.glowRed],
    [330, mats.glow],
    [330 - 18, mats.glowRed],
  ]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(7400, 4, 8), mat);
    strip.position.set(0, S.floorTop + 3, z);
    strip.castShadow = false;
    strip.receiveShadow = false;
    scene.add(strip);
  }

  // логотип на полу у старта
  floorDecal({ x: -3300, y: S.floorTop, z: 0, w: 760, d: 456, texture: logoTex, opacity: 0.95, rotation: 0 });

  // --------------------------------------------------------------- триггеры
  const triggers = {
    start: { min: { x: -2960, y: -200, z: -900 }, max: { x: -2920, y: 400, z: 900 } },
    finish: { min: { x: 3600, y: S.landingY - 60, z: -900 }, max: { x: 3640, y: S.landingY + 400, z: 900 } },
  };

  return {
    colliders,
    meshes,
    triggers,
    spawn: { x: -3550, y: S.floorTop, z: 0, yaw: -Math.PI / 2 },
    eye: 64,
    pitY: S.pitY,
    fallLimit: S.pitY + 60,
    bounds: ARENA,
  };
}
