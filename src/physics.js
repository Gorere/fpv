/**
 * physics.js — движение, воспроизводящее CS2 / Source (CGameMovement).
 *
 * Значения cvar'ов и порядок операций взяты из Source SDK:
 *   CGameMovement::FullWalkMove -> CheckJumpButton / Friction / Accelerate / AirAccelerate / TryPlayerMove
 *
 * Ключевые особенности, которые дают «тот самый» баннихоп:
 *  - фиксированный тик 1/128 c;
 *  - трение применяется ТОЛЬКО когда игрок на земле;
 *  - прыжок обрабатывается ДО трения, поэтому при зажатом пробеле
 *    (sv_autobunnyhopping 1) скорость на приземлении не теряется;
 *  - в воздухе используется AirAccelerate с капом wishspeed = 30 и
 *    accelspeed = airaccelerate * wishspeed * dt — именно это позволяет
 *    разгоняться стрейфами выше 250 u/s.
 *
 * Все расстояния — в юнитах Source (1 unit = 1 inch ≈ 2.54 см).
 */

export const TICK_RATE = 128;
export const TICK = 1 / TICK_RATE;

/** Значения по умолчанию, как в CS2. */
export const CV = {
  gravity: 800,
  maxSpeed: 250, // sv_maxspeed (с ножом)
  friction: 5.2, // sv_friction
  stopSpeed: 80, // sv_stopspeed
  accelerate: 5.5, // sv_accelerate
  airAccelerate: 12, // sv_airaccelerate
  maxVelocity: 3500, // sv_maxvelocity
  jumpImpulse: 301.993, // sqrt(2 * 800 * 57)
  duckSpeedScale: 0.34, // скорость в присяде
  stepSize: 18, // высота ступеньки, на которую игрок «заходит» без прыжка
  halfWidth: 16, // радиус коллизии (hull 32x32)
  standHeight: 72,
  duckHeight: 54,
  eyeStand: 64,
  eyeDuck: 30,
  airWishCap: 30, // кап wishspeed в воздухе
  maxBhopGainFrames: 8,
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Игрок. Позиция pos — центр ступней (низ hull'а). */
export class Player {
  constructor(spawn = { x: 0, y: 0, z: 0, yaw: 0 }) {
    this.pos = { x: 0, y: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.spawn = { ...spawn };
    this.yaw = spawn.yaw ?? 0;
    this.pitch = 0;

    this.onGround = true;
    this.ducked = false;
    this.duckFrac = 0; // 0..1, для камеры/модели
    this.height = CV.standHeight;
    this.eye = CV.eyeStand;

    // телеметрия для HUD
    this.jumpCount = 0;
    this.bhopStreak = 0;
    this.maxSpeed = 0;
    this.lastLandSpeed = 0;
    this.airTime = 0;
    this.lastAirTime = 0; // сколько длился последний полёт (до приземления)
    this.timeOnGround = 0;
    this.speed = 0;
    this.events = []; // 'jump' | 'land' | 'bhop' — читает main.js для звука/эффектов

    this.reset(this.spawn);
  }

  reset(spawn = this.spawn) {
    this.spawn = { ...spawn };
    this.pos = { x: spawn.x, y: spawn.y, z: spawn.z };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = spawn.yaw ?? 0;
    this.pitch = 0;
    this.onGround = true;
    this.ducked = false;
    this.duckFrac = 0;
    this.height = CV.standHeight;
    this.eye = CV.eyeStand;
    this.speed = 0;
    this.airTime = 0;
    this.lastAirTime = 0;
    this.timeOnGround = 0;
    this.bhopStreak = 0;
  }

  // ---------------------------------------------------------------- коллизии

  /** Пересечение hull'а игрока с коробкой (box = {min:{x,y,z}, max:{x,y,z}}). */
  hitsBox(box, px = this.pos.x, py = this.pos.y, pz = this.pos.z) {
    const h = CV.halfWidth;
    return (
      px + h > box.min.x &&
      px - h < box.max.x &&
      pz + h > box.min.z &&
      pz - h < box.max.z &&
      py + this.height > box.min.y &&
      py < box.max.y
    );
  }

  collidesAt(world, px = this.pos.x, py = this.pos.y, pz = this.pos.z) {
    const boxes = world.colliders;
    for (let i = 0; i < boxes.length; i++) {
      if (this.hitsBox(boxes[i], px, py, pz)) return true;
    }
    return false;
  }

  /** Есть ли твёрдая поверхность прямо под ногами (в пределах dist). */
  groundProbe(world, dist = 2) {
    if (this.vel.y > 0.1) return false;
    const boxes = world.colliders;
    const h = CV.halfWidth;
    const yTop = this.pos.y;
    const testY = yTop - dist;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.max.y <= testY || b.max.y > yTop + 0.5) continue;
      if (
        this.pos.x + h > b.min.x &&
        this.pos.x - h < b.max.x &&
        this.pos.z + h > b.min.z &&
        this.pos.z - h < b.max.z
      ) {
        return true;
      }
    }
    return false;
  }

  /** Страховка: если игрок оказался внутри геометрии — выдавливаем вверх. */
  unstuck(world) {
    for (let dy = 2; dy <= 200; dy += 2) {
      if (!this.collidesAt(world, this.pos.x, this.pos.y + dy, this.pos.z)) {
        this.pos.y += dy;
        this.vel.y = 0;
        this.onGround = true;
        return true;
      }
    }
    return false;
  }

  /** Сдвиг по одной оси с поиском точки контакта. true — движение не заблокировано. */
  sweep(axis, amount, world) {
    if (amount === 0) return true;
    const start = this.pos[axis];
    this.pos[axis] = start + amount;
    if (!this.collidesAt(world)) return true;

    // бинарный поиск точки контакта
    let lo = 0;
    let hi = amount;
    this.pos[axis] = start;
    for (let i = 0; i < 10; i++) {
      const mid = (lo + hi) * 0.5;
      this.pos[axis] = start + mid;
      if (this.collidesAt(world)) hi = mid;
      else lo = mid;
    }
    this.pos[axis] = start + lo;
    return false;
  }

  /** Опустить игрока на землю (не более maxDrop). true — земля найдена. */
  dropToGround(world, maxDrop) {
    const startY = this.pos.y;
    const free = this.sweep('y', -maxDrop, world); // true => пролетели без опоры
    if (free) {
      this.pos.y = startY;
      return false;
    }
    return true;
  }

  // ------------------------------------------------------------- утилиты CS

  friction(world) {
    const speed = Math.hypot(this.vel.x, this.vel.z, this.vel.y);
    if (speed < 0.1) return;
    const control = speed < CV.stopSpeed ? CV.stopSpeed : speed;
    const drop = control * CV.friction * TICK;
    let newspeed = speed - drop;
    if (newspeed < 0) newspeed = 0;
    newspeed /= speed;
    this.vel.x *= newspeed;
    this.vel.y *= newspeed;
    this.vel.z *= newspeed;
  }

  /** CGameMovement::Accelerate — разгон на земле. */
  accelerate(wx, wz, wishspeed, accel) {
    const current = this.vel.x * wx + this.vel.z * wz;
    const addspeed = wishspeed - current;
    if (addspeed <= 0) return;
    let accelspeed = accel * wishspeed * TICK;
    if (accelspeed > addspeed) accelspeed = addspeed;
    this.vel.x += accelspeed * wx;
    this.vel.z += accelspeed * wz;
  }

  /** CGameMovement::AirAccelerate — стрейф-разгон в воздухе. */
  airAccelerate(wx, wz, wishspeed, accel) {
    if (accel <= 0) return;
    const wishspd = Math.min(wishspeed, CV.airWishCap);
    const current = this.vel.x * wx + this.vel.z * wz;
    const addspeed = wishspd - current;
    if (addspeed <= 0) return;
    let accelspeed = accel * wishspeed * TICK;
    if (accelspeed > addspeed) accelspeed = addspeed;
    this.vel.x += accelspeed * wx;
    this.vel.z += accelspeed * wz;
  }

  clampVelocity() {
    const x = clamp(this.vel.x, -CV.maxVelocity, CV.maxVelocity);
    const y = clamp(this.vel.y, -CV.maxVelocity, CV.maxVelocity);
    const z = clamp(this.vel.z, -CV.maxVelocity, CV.maxVelocity);
    this.vel.x = x;
    this.vel.y = y;
    this.vel.z = z;
  }

  /** Присед: hull укорачивается сверху, при выходе проверяется место над головой. */
  setDuck(want, world) {
    if (want === this.ducked) return;
    if (want) {
      this.ducked = true;
      this.height = CV.duckHeight;
      return;
    }
    // попытка встать — есть ли место?
    const saved = this.height;
    this.height = CV.standHeight;
    if (this.collidesAt(world)) {
      this.height = saved;
      this.ducked = true;
      return;
    }
    this.ducked = false;
  }

  // ---------------------------------------------------------------- главный

  /** Один тик симуляции. cmd = {yaw, forward, side, jump, duck} */
  step(cmd, world, autobhop = true) {
    this.events.length = 0;
    if (this.collidesAt(world)) this.unstuck(world);
    const wasGround = this.onGround;

    this.yaw = cmd.yaw;
    this.setDuck(!!cmd.duck, world);

    // 1. Земля / прыжок (ДО трения — иначе зажатый пробел терял бы скорость)
    this.onGround = this.groundProbe(world);
    if (this.onGround) {
      this.timeOnGround += TICK;
      if (this.vel.y < 0) this.vel.y = 0;
      // серия баннихопов рвётся, только если игрок реально постоял на земле
      if (this.timeOnGround > 0.15) this.bhopStreak = 0;
    } else {
      this.timeOnGround = 0;
    }

    const jumpHeld = !!cmd.jump;
    let jumped = false;
    if (jumpHeld && this.onGround && (autobhop || !this.jumpLatch)) {
      this.vel.y = CV.jumpImpulse;
      this.onGround = false;
      jumped = true;
      this.jumpCount++;
      this.events.push('jump');
      // чистый баннихоп: приземлился и сразу прыгнул, не потеряв скорость
      if (this.lastAirTime > 0.1) {
        this.bhopStreak++;
        this.maxStreak = Math.max(this.maxStreak || 0, this.bhopStreak);
        this.events.push('bhop');
      }
      this.lastAirTime = 0;
    }
    this.jumpLatch = jumpHeld;

    // 2. Направление желаемого движения (yaw: 0 => взгляд в -Z)
    const sin = Math.sin(cmd.yaw);
    const cos = Math.cos(cmd.yaw);
    const fx = -sin;
    const fz = -cos;
    const rx = cos;
    const rz = -sin;
    let wx = fx * (cmd.forward || 0) + rx * (cmd.side || 0);
    let wz = fz * (cmd.forward || 0) + rz * (cmd.side || 0);
    const wlen = Math.hypot(wx, wz);
    if (wlen > 0) {
      wx /= wlen;
      wz /= wlen;
    }

    const maxSpeed = CV.maxSpeed * (this.ducked ? CV.duckSpeedScale : 1);

    // 3. Трение — только на земле
    if (this.onGround) this.friction(world);

    // 4. Разгон
    if (this.onGround) this.accelerate(wx, wz, maxSpeed, CV.accelerate);
    else this.airAccelerate(wx, wz, maxSpeed, CV.airAccelerate);

    // 5. Гравитация
    if (!this.onGround) this.vel.y -= CV.gravity * TICK;
    this.clampVelocity();

    // 6. Перемещение с коллизиями и «ступеньками»
    this.move(world, wasGround);

    // 7. Пост-обработка: приземление
    const nowGround = this.groundProbe(world);
    if (nowGround && !wasGround) {
      const landSpeed = Math.hypot(this.vel.x, this.vel.z);
      this.lastLandSpeed = landSpeed;
      this.lastAirTime = this.airTime;
      this.events.push('land');
    }
    this.onGround = nowGround;
    if (this.onGround) this.airTime = 0;
    else this.airTime += TICK;

    this.speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.speed > this.maxSpeed) this.maxSpeed = this.speed;

    // сглаживание приседа для камеры
    const target = this.ducked ? 1 : 0;
    const k = 1 - Math.exp(-TICK * 16);
    this.duckFrac += (target - this.duckFrac) * k;
    this.eye = CV.eyeStand + (CV.eyeDuck - CV.eyeStand) * this.duckFrac;
  }

  /** Перемещение с обработкой стен, пола и ступенек высотой sv_stepsize. */
  move(world, wasGround) {
    const dx = this.vel.x * TICK;
    const dy = this.vel.y * TICK;
    const dz = this.vel.z * TICK;

    // --- вертикаль
    if (!this.sweep('y', dy, world)) {
      if (dy < 0) this.landedThisTick = true;
      this.vel.y = 0;
    }

    // --- горизонталь с попыткой «шагнуть» на ступеньку
    const sx = this.pos.x;
    const sy = this.pos.y;
    const sz = this.pos.z;

    let okX = true;
    let okZ = true;
    if (dx !== 0) okX = this.sweep('x', dx, world);
    if (dz !== 0) okZ = this.sweep('z', dz, world);

    if (!okX || !okZ) {
      const canStep = wasGround || this.groundProbe(world, 4);
      if (canStep) {
        const px = this.pos.x;
        const pz = this.pos.z;
        this.pos.x = sx;
        this.pos.y = sy;
        this.pos.z = sz;
        const stepped = this.tryStep(world, dx, dz, sy);
        if (!stepped) {
          this.pos.x = sx;
          this.pos.y = sy;
          this.pos.z = sz;
          // всё равно применяем то, что смогли (скольжение вдоль стены)
          if (okX) this.sweep('x', dx, world);
          if (okZ) this.sweep('z', dz, world);
        }
      }
      if (!okX) this.vel.x = 0;
      if (!okZ) this.vel.z = 0;
    }

    // --- «прилипание» к полу при спуске со ступенек
    if ((wasGround || this.onGround) && this.vel.y <= 0) {
      const beforeY = this.pos.y;
      const savedGround = this.onGround;
      this.onGround = this.groundProbe(world, CV.stepSize + 2);
      if (!this.onGround) this.onGround = savedGround;
    }

    // страховка от падения за пределы карты
    if (this.pos.y < -4000) this.reset();
  }

  tryStep(world, dx, dz, baseY) {
    // поднимаем игрока на высоту ступеньки
    this.pos.y = baseY + CV.stepSize;
    if (this.collidesAt(world)) return false;

    if (dx !== 0) this.sweep('x', dx, world);
    if (dz !== 0) this.sweep('z', dz, world);

    const movedX = this.pos.x;
    const movedZ = this.pos.z;

    // опускаемся обратно на поверхность
    if (!this.dropToGround(world, CV.stepSize + 2)) {
      this.pos.x = movedX;
      this.pos.z = movedZ;
      return false;
    }
    if (this.pos.y > baseY + CV.stepSize) return false;
    return true;
  }
}

/** Прогноз позиции через N тиков без рендера — используется для предикта камеры. */
export function simulate(player, cmd, world, ticks, autobhop = true) {
  for (let i = 0; i < ticks; i++) player.step(cmd, world, autobhop);
}
