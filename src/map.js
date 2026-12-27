/**
 * map.js — полигон для теста баннихопа.
 * Вся геометрия строится коробками: они же служат коллайдерами (AABB),
 * поэтому физика и картинка всегда совпадают.
 */
import * as THREE from '../vendor/three.module.js';
import { concrete, floorTexture, metal, painted, stripe, hazard, textPlate, TILE } from './textures.js';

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
  const wallTex = painted(5, [64, 72, 78], 0.8);
  const crateTex = painted(9, [88, 74, 52], 1.1);
  const panelTex = painted(13, [52, 60, 68], 0.5);
  const met = metal(3);
  const haz = hazard([232, 178, 52]);
  const glow = stripe([64, 232, 212]);
  const glowWarm = stripe([255, 138, 62]);
  const pitTex = concrete(31, [58, 60, 62]);

  const mats = {
    floor: new THREE.MeshStandardMaterial({ map: fl, roughness: 0.93, metalness: 0.06 }),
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
      roughness: 0.6,
      metalness: 0.35,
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
      color: 0x0b1a1a,
      emissive: new THREE.Color(0x3fe6cd),
      emissiveIntensity: 1.6,
      roughness: 0.4,
    }),
    glowWarm: new THREE.MeshStandardMaterial({
      color: 0x1a0f06,
      emissive: new THREE.Color(0xff8a3e),
      emissiveIntensity: 1.7,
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
    color: 0x6d7f92,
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
