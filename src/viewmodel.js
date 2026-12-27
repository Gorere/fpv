/**
 * viewmodel.js — M9 bayonet + руки от первого лица.
 *
 * Модель собрана из примитивов (капсулы, экструзия профиля клинка) в отдельной
 * сцене, которая рендерится поверх мира со своей камерой и своим FOV (как
 * viewmodel_fov в CS). Анимация процедурная: слои складываются аддитивно.
 */
import * as THREE from '../vendor/three.module.js';

const DEG = Math.PI / 180;

// ---------------------------------------------------------------- утилиты
function capsule(radius, length, mat, radialSeg = 10) {
  const geo = new THREE.CapsuleGeometry(radius, length, 4, radialSeg);
  const mesh = new THREE.Mesh(geo, mat);
  return mesh;
}

/** Капсула между двумя точками. */
function limb(a, b, radius, mat) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const mesh = capsule(radius, Math.max(0.01, len), mat);
  mesh.position.copy(va).add(vb).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

function roundedBox(w, h, d, radius, mat) {
  // скруглённая коробка из капсулы нулевой длины + масштаб (дёшево и сердито)
  const geo = new THREE.BoxGeometry(w, h, d, 2, 2, 2);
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
function makeMaterials() {
  const steel = new THREE.MeshStandardMaterial({
    color: 0x9ba4ad,
    metalness: 1,
    roughness: 0.24,
    envMapIntensity: 1.35,
  });
  const steelEdge = new THREE.MeshStandardMaterial({
    color: 0xe4edf4,
    metalness: 1,
    roughness: 0.1,
    envMapIntensity: 1.8,
  });
  const darkSteel = new THREE.MeshStandardMaterial({
    color: 0x6d757e,
    metalness: 1,
    roughness: 0.42,
    envMapIntensity: 1.1,
  });
  const grip = new THREE.MeshStandardMaterial({
    color: 0x1d2024,
    metalness: 0.25,
    roughness: 0.78,
    envMapIntensity: 0.7,
  });
  const glove = new THREE.MeshStandardMaterial({
    color: 0x5d6247,
    metalness: 0.05,
    roughness: 0.88,
    envMapIntensity: 0.5,
  });
  const gloveDark = new THREE.MeshStandardMaterial({
    color: 0x171a16,
    metalness: 0.1,
    roughness: 0.72,
    envMapIntensity: 0.6,
  });
  const gloveLight = new THREE.MeshStandardMaterial({
    color: 0x7d8062,
    metalness: 0.05,
    roughness: 0.9,
    envMapIntensity: 0.45,
  });
  const sleeve = new THREE.MeshStandardMaterial({
    color: 0x262a2c,
    metalness: 0.02,
    roughness: 0.95,
  });
  const sleeveTrim = new THREE.MeshStandardMaterial({
    color: 0x111315,
    metalness: 0.05,
    roughness: 0.8,
  });
  return { steel, steelEdge, darkSteel, grip, glove, gloveDark, gloveLight, sleeve, sleeveTrim };
}

// ---------------------------------------------------------------- клинок
/**
 * Профиль M9 в плоскости XY:
 *  x — от обуха (0) влево к лезвию (отрицательные),
 *  y — от рукояти (0) вверх к острию (18).
 * Зубчики (serrations) вырезаны по обуху ближе к рукояти.
 */
function m9BladeShape() {
  const s = new THREE.Shape();
  const L = 18;
  s.moveTo(0.15, 0);
  // обух с зубчиками до середины
  let y = 0;
  const teeth = 7;
  const toothH = 0.85;
  for (let i = 0; i < teeth; i++) {
    const y0 = 1.6 + i * toothH;
    s.lineTo(0.15, y0);
    s.lineTo(-0.32, y0 + toothH * 0.5);
    y = y0 + toothH;
  }
  s.lineTo(0.12, y);
  // прямой обух до начала скоса (clip point)
  s.lineTo(0.02, 12.2);
  // скос к острию
  s.bezierCurveTo(-0.9, 14.6, -2.1, 16.6, -3.0, L);
  // лезвие обратно вниз (слегка выпуклое)
  s.bezierCurveTo(-3.15, 15.2, -3.35, 12.0, -3.3, 9.4);
  s.bezierCurveTo(-3.26, 6.2, -2.95, 2.6, -2.5, 0.55);
  s.quadraticCurveTo(-1.4, 0.05, 0.15, 0);
  return s;
}

function buildKnife(mats) {
  const knife = new THREE.Group();

  // --- клинок (экструзия с фаской)
  const shape = m9BladeShape();
  const bladeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.09,
    bevelSegments: 2,
    curveSegments: 10,
  });
  bladeGeo.translate(0, 0, -0.21);
  const blade = new THREE.Mesh(bladeGeo, mats.steel);
  knife.add(blade);

  // --- заточенная кромка (тонкая полоса по лезвию)
  const edgeShape = new THREE.Shape();
  edgeShape.moveTo(-2.55, 0.5);
  edgeShape.bezierCurveTo(-2.95, 2.6, -3.28, 6.2, -3.32, 9.4);
  edgeShape.bezierCurveTo(-3.36, 12.0, -3.2, 15.2, -3.0, 18);
  edgeShape.lineTo(-3.02, 18);
  edgeShape.bezierCurveTo(-3.12, 15.0, -3.22, 12.0, -3.18, 9.4);
  edgeShape.bezierCurveTo(-3.14, 6.4, -2.84, 2.7, -2.42, 0.62);
  edgeShape.closePath();
  const edgeGeo = new THREE.ExtrudeGeometry(edgeShape, { depth: 0.5, bevelEnabled: false });
  edgeGeo.translate(0, 0, -0.25);
  const edge = new THREE.Mesh(edgeGeo, mats.steelEdge);
  knife.add(edge);

  // --- дол / гравировка на голомени
  const fullerGeo = new THREE.BoxGeometry(0.02, 8.5, 0.12);
  const fuller = new THREE.Mesh(fullerGeo, mats.darkSteel);
  fuller.position.set(-1.55, 5.4, 0.24);
  knife.add(fuller);
  const fuller2 = fuller.clone();
  fuller2.position.z = -0.24;
  knife.add(fuller2);

  // --- гарда
  const guard = roundedBox(4.6, 0.8, 1.5, 0.25, mats.darkSteel);
  guard.position.set(-0.5, -0.35, 0);
  knife.add(guard);
  const guardRing = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.16, 8, 16), mats.darkSteel);
  guardRing.position.set(-0.9, -1.05, 0);
  guardRing.rotation.y = Math.PI / 2;
  knife.add(guardRing);

  // --- рукоять: чуть суженный кверху «бочонок» с кольцевыми проточками
  const handleLen = 11.2;
  const handleGeo = new THREE.CylinderGeometry(1.34, 1.5, handleLen, 20, 1, false);
  const handle = new THREE.Mesh(handleGeo, mats.grip);
  handle.position.set(-0.15, -handleLen / 2 - 0.7, 0);
  knife.add(handle);

  // проточки (пальцевые канавки)
  for (let i = 0; i < 5; i++) {
    const g = new THREE.Mesh(new THREE.TorusGeometry(1.44, 0.1, 6, 20), mats.gloveDark);
    g.position.set(-0.15, -2.2 - i * 1.35, 0);
    g.rotation.x = Math.PI / 2;
    knife.add(g);
  }

  // --- навершие с кольцом под шомпол (визитная карточка M9)
  const pommelY = -handleLen - 0.9;
  const pommel = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.35, 1.3, 20), mats.darkSteel);
  pommel.position.set(-0.15, pommelY, 0);
  knife.add(pommel);
  const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.34, 10, 22), mats.darkSteel);
  muzzleRing.position.set(-0.15, pommelY - 1.1, 0);
  muzzleRing.rotation.y = Math.PI / 2;
  knife.add(muzzleRing);

  // --- шпенёк/винт на рукояти
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.9, 8), mats.steelEdge);
  pin.position.set(-0.15, -4.6, 0);
  pin.rotation.z = Math.PI / 2;
  knife.add(pin);

  return knife;
}

// ------------------------------------------------------------------- рука
/**
 * Рука в «ножевом» пространстве: рукоять вдоль Y, клинок вверх.
 * Кисть обхватывает рукоять, пальцы закручены вокруг оси Y.
 */
function buildHand(mats, { mirror = 1, scale = 1, gripY = -5.4 } = {}) {
  const hand = new THREE.Group();
  const R = 2.55; // радиус обхвата: пальцы ложатся ПОВЕРХ рукояти
  const sign = mirror;

  // ладонь — скруглённый блок, прижатый к рукояти сбоку
  const palm = roundedBox(2.9, 5.9, 4.5, 1.3, mats.glove);
  palm.position.set(sign * 3.15, gripY, 0.5);
  palm.rotation.z = sign * 0.1;
  palm.rotation.y = sign * -0.16;
  hand.add(palm);

  // подушечка у основания большого пальца
  const thenar = roundedBox(1.5, 2.4, 1.7, 0.7, mats.glove);
  thenar.position.set(sign * 2.65, gripY + 2.1, 1.5);
  thenar.rotation.z = sign * 0.2;
  hand.add(thenar);

  // тыльная накладка и кастет
  const padBase = roundedBox(0.85, 4.8, 3.9, 0.4, mats.gloveDark);
  padBase.position.set(sign * 4.6, gripY - 0.1, 0.45);
  padBase.rotation.z = sign * 0.1;
  hand.add(padBase);
  for (let i = 0; i < 4; i++) {
    const knuckle = roundedBox(0.85, 1.0, 0.95, 0.3, mats.gloveDark);
    knuckle.position.set(sign * 4.85, gripY + 1.85 - i * 1.28, 1.85);
    knuckle.rotation.y = sign * 0.12;
    hand.add(knuckle);
  }

  // пальцы: дуга вокруг рукояти, каждый — три фаланги
  const fingers = [
    { y: 2.05, rad: 0.9 },
    { y: 0.78, rad: 0.95 },
    { y: -0.5, rad: 0.92 },
    { y: -1.75, rad: 0.8 },
  ];
  fingers.forEach((f, idx) => {
    const y = gripY + f.y;
    const a0 = sign * 0.62;
    const a1 = sign * -2.25;
    const segs = 3;
    let prev = null;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const a = a0 + (a1 - a0) * t;
      const rr = R * (1 + Math.sin(t * Math.PI) * 0.08);
      const p = [Math.cos(a) * rr, y + Math.sin(t * Math.PI) * 0.12, Math.sin(a) * rr];
      if (prev) {
        // первая фаланга — перчатка, последняя — светлее (пальцы)
        const mat = t > 0.9 ? mats.gloveLight : mats.glove;
        hand.add(limb(prev, p, f.rad * (1 - t * 0.14), mat));
      }
      prev = p;
    }
    const tip = new THREE.Mesh(new THREE.SphereGeometry(f.rad * 0.82, 10, 8), mats.gloveLight);
    tip.position.set(...prev);
    tip.scale.set(1, 0.85, 1);
    hand.add(tip);
  });

  // большой палец: идёт по передней стороне рукояти, поверх пальцев
  const thumbPts = [
    [sign * 2.9, gripY + 2.9, 1.7],
    [sign * 0.9, gripY + 3.15, 2.5],
    [sign * -1.1, gripY + 2.5, 2.15],
  ];
  hand.add(limb(thumbPts[0], thumbPts[1], 1.02, mats.glove));
  hand.add(limb(thumbPts[1], thumbPts[2], 0.88, mats.glove));
  const thumbTip = new THREE.Mesh(new THREE.SphereGeometry(0.84, 10, 8), mats.gloveLight);
  thumbTip.position.set(...thumbPts[2]);
  thumbTip.scale.set(1, 1, 0.9);
  hand.add(thumbTip);

  // манжета
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.75, 2.3, 18), mats.gloveDark);
  cuff.position.set(sign * 3.7, gripY - 4.0, 0.85);
  cuff.rotation.z = sign * 0.26;
  hand.add(cuff);

  // рукав до края экрана
  const wrist = [sign * 4.0, gripY - 4.9, 1.1];
  const elbow = [sign * 7.2, gripY - 16.5, 4.2];
  hand.add(limb(wrist, elbow, 2.65, mats.sleeve));
  const trim = new THREE.Mesh(new THREE.CylinderGeometry(2.78, 2.78, 0.6, 18), mats.sleeveTrim);
  trim.position.set(sign * 5.4, gripY - 9.8, 2.5);
  trim.rotation.z = sign * 0.21;
  hand.add(trim);

  hand.scale.setScalar(scale);
  return hand;
}

// ------------------------------------------------------------------ класс
export class ViewModel {
  constructor({ envMap = null } = {}) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.5, 600);
    this.camera.position.set(0, 0, 0);

    if (envMap) this.scene.environment = envMap;

    const mats = makeMaterials();
    this.mats = mats;

    // свет: тёплый ключевой + холодный контровой, чтобы металл «играл»
    const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x2a2723, 1.15);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff2d8, 2.6);
    key.position.set(-9, 14, 8);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x86d9ff, 2.0);
    rim.position.set(12, 2, -10);
    this.scene.add(rim);

    const fill = new THREE.DirectionalLight(0xffc48a, 0.7);
    fill.position.set(6, -8, 6);
    this.scene.add(fill);

    const knife = buildKnife(mats);

    const rightHand = buildHand(mats, { mirror: 1, scale: 1, gripY: -5.4 });
    const leftHand = buildHand(mats, { mirror: -1, scale: 0.9, gripY: -1.2 });
    leftHand.position.set(-1.6, -10.6, 0.6);
    leftHand.rotation.set(0.25, 0.5, -0.2);

    // «оружие» = клинок + правая кисть; левая держит навершие
    this.weapon = new THREE.Group();
    this.weapon.add(knife);
    this.weapon.add(rightHand);
    this.weapon.add(leftHand);

    this.root = new THREE.Group();
    this.root.add(this.weapon);
    this.scene.add(this.root);

    // базовая поза (подобрана под CS-шный idle: клинок вверх-влево)
    this.basePos = new THREE.Vector3(18, -9.75, -28.5);
    this.baseRot = new THREE.Euler(0.18, -0.75, 0.56, 'XYZ');

    // состояние анимации
    this.t = 0;
    this.bobPhase = 0;
    this.bobAmount = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.springY = 0;
    this.springV = 0;
    this.landKick = 0;
    this.attack = null;
    this.attackIndex = 0;
    this.inspect = null;
    this.drawT = 1; // 1 — оружие «достали»
    this.strikeFired = false;
    this.onStrike = null;
    this.wasGrounded = true;
    this.prevVelY = 0;
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  attackStart() {
    if (this.attack || this.inspect) return;
    const idx = this.attackIndex++ % 2;
    this.attack = { t: 0, dur: idx === 0 ? 0.52 : 0.46, variant: idx };
    this.strikeFired = false;
    return idx;
  }

  inspectStart() {
    if (this.attack || this.inspect) return;
    this.inspect = { t: 0, dur: 1.9 };
  }

  drawStart() {
    this.drawT = 0;
  }

  /**
   * @param {number} dt секунды
   * @param {object} st {speed, maxSpeed, onGround, velY, duckFrac, mdx, mdy, moving}
   */
  update(dt, st) {
    this.t += dt;
    const speedNorm = Math.min(1.5, st.speed / 250);
    const grounded = st.onGround;

    // приземление -> пружина
    if (grounded && !this.wasGrounded) {
      const impact = Math.min(1, Math.abs(this.prevVelY) / 520);
      this.springV -= 5.5 * impact;
      this.landKick = Math.min(1, impact * 1.3);
    }
    this.wasGrounded = grounded;
    this.prevVelY = st.velY;

    // пружина (демпфер)
    const k = 140;
    const damp = 15;
    this.springV += (-k * this.springY - damp * this.springV) * dt;
    this.springY += this.springV * dt;

    // покачивание при ходьбе
    const targetBob = grounded ? Math.min(1.25, speedNorm) : 0;
    this.bobAmount += (targetBob - this.bobAmount) * Math.min(1, dt * 10);
    this.bobPhase += dt * (5.2 + speedNorm * 5.6);
    const bobX = Math.sin(this.bobPhase) * 0.75 * this.bobAmount;
    const bobY = Math.abs(Math.cos(this.bobPhase)) * -1.05 * this.bobAmount;
    const bobRotZ = Math.sin(this.bobPhase) * 0.035 * this.bobAmount;

    // инерция от мыши (сглаженное отставание)
    const swayTargetX = THREE.MathUtils.clamp(-st.mdx * 0.03, -0.35, 0.35);
    const swayTargetY = THREE.MathUtils.clamp(st.mdy * 0.03, -0.3, 0.3);
    this.swayX += (swayTargetX - this.swayX) * Math.min(1, dt * 9);
    this.swayY += (swayTargetY - this.swayY) * Math.min(1, dt * 9);

    // базовая поза + слои
    const pos = this.basePos.clone();
    const rot = new THREE.Euler(this.baseRot.x, this.baseRot.y, this.baseRot.z, 'XYZ');

    // дыхание
    const breathe = Math.sin(this.t * 1.45) * 0.28;
    pos.y += breathe;
    rot.z += Math.sin(this.t * 0.9) * 0.012;

    // ходьба
    pos.x += bobX * 0.9;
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

    // в воздухе — лёгкий подъём и наклон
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

    // --- атака
    if (this.attack) {
      const a = this.attack;
      a.t += dt;
      const p = Math.min(1, a.t / a.dur);
      const v = a.variant === 0 ? 1 : -1;

      if (p < 0.34) {
        // замах
        const k2 = easeOutCubic(p / 0.34);
        pos.x -= 3.2 * k2 * v;
        pos.y += 2.4 * k2;
        pos.z += 1.6 * k2;
        rot.z += 0.5 * k2 * v;
        rot.x -= 0.35 * k2;
        rot.y += 0.5 * k2 * v;
      } else if (p < 0.56) {
        // резкий удар
        const k2 = easeOutQuint((p - 0.34) / 0.22);
        pos.x += 12.5 * k2 * v;
        pos.y -= 6.5 * k2;
        pos.z -= 5.5 * k2;
        rot.z -= 1.45 * k2 * v;
        rot.y -= 1.05 * k2 * v;
        rot.x += 0.55 * k2;
        if (!this.strikeFired && k2 > 0.55) {
          this.strikeFired = true;
          this.onStrike?.();
        }
      } else {
        // возврат
        const k2 = easeInOutCubic((p - 0.56) / 0.44);
        const back = 1 - k2;
        pos.x += 12.5 * back * v * 0.55;
        pos.y -= 6.5 * back * 0.5;
        pos.z -= 5.5 * back * 0.45;
        rot.z -= 1.45 * back * v * 0.5;
        rot.y -= 1.05 * back * v * 0.45;
        rot.x += 0.55 * back * 0.4;
      }

      if (p >= 1) this.attack = null;
    }

    // --- осмотр оружия
    if (this.inspect) {
      const ins = this.inspect;
      ins.t += dt;
      const p = Math.min(1, ins.t / ins.dur);
      const w = Math.sin(p * Math.PI) ** 0.8;
      pos.y += 4.2 * w;
      pos.z += 5.5 * w;
      pos.x -= 5.5 * w;
      rot.z -= 0.85 * w;
      rot.y += 1.15 * w;
      rot.x += 0.35 * w;
      if (p >= 1) this.inspect = null;
    }

    // --- достали оружие
    if (this.drawT < 1) {
      this.drawT = Math.min(1, this.drawT + dt / 0.55);
      const p = this.drawT;
      const e = easeOutBack(p);
      pos.y -= (1 - e) * 16;
      rot.z -= (1 - e) * 0.75;
      rot.x += (1 - e) * 0.5;
    }

    this.root.position.copy(pos);
    this.root.rotation.set(rot.x, rot.y, rot.z);
  }

  render(renderer) {
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}

// ------------------------------------------------------------------ easing
function easeOutCubic(x) {
  return 1 - Math.pow(1 - x, 3);
}
function easeInOutCubic(x) {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}
function easeOutQuint(x) {
  return 1 - Math.pow(1 - x, 5);
}
function easeOutBack(x) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}
