/**
 * viewmodel.js — вьюмодели от первого лица: нож M9 и USP-S.
 *
 * Обе модели не нарисованы руками: они сконвертированы из настоящих моделей
 * Source (mdl + vvd + dx90.vtx + vtf) в .glb скриптом tools/mdl2glb.py.
 *
 *   vendor/model/m9.glb  — v_knife_t: 51 кость, клипы idle/draw/stab/stab_miss/
 *                          midslash1/midslash2, руки в перчатках CT;
 *   vendor/model/usp.glb — v_pist_usp: 44 кости, клипы idle/draw/reload/
 *                          shoot1/shoot2/shoot3/shootlast (+ варианты без глушителя).
 *
 * Здесь только проигрывание клипов, переключение стволов и покачивание.
 * Инерции от взгляда нет вовсе — модель стоит перед камерой намертво.
 */
import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';

const MODELS = {
  knife: {
    url: new URL('../vendor/model/m9.glb', import.meta.url).href,
    // разворот из Source (+X вперёд) в камеру three (−Z вперёд) и посадка
    basis: [0, Math.PI / 2, 0],
    offset: [0, 0, 0],
    swing: ['midslash1', 'midslash2'],
    drawTimeScale: 1.1,
    idle: 'idle',
    draw: 'draw',
  },
  usp: {
    url: new URL('../vendor/model/usp.glb', import.meta.url).href,
    // у этой модели рука короче, чем у ножа: отодвигаем и поднимаем,
    // иначе камера оказывается внутри рукава
    basis: [0, Math.PI / 2, 0],
    offset: [0, 0.5, -4],
    // 25 кадров @ 23 fps = 1.09 с; в CS доставание пистолета быстрее
    drawTimeScale: 1.25,
    idle: 'idle',
    draw: 'draw',
    reload: 'reload',
    reloadTimeScale: 1.35,
    // доли длительности клипа перезарядки, где начинаются настоящие звуки
    reloadCues: [
      { t: 0.1, name: 'usp_clipout' },
      { t: 0.52, name: 'usp_clipin' },
      { t: 0.72, name: 'usp_slideback' },
      { t: 0.86, name: 'usp_sliderelease' },
    ],
  },
};

export class ViewModel {
  constructor({ envMap = null } = {}) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.05, 800);
    if (envMap) {
      this.scene.environment = envMap;
      this.scene.environmentIntensity = 0.55;
    }

    const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x2a2723, 1.15);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff2d8, 2.4);
    key.position.set(-6, 12, 10);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x86d9ff, 2.0);
    rim.position.set(14, 2, -12);
    this.scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffc48a, 0.7);
    fill.position.set(6, -8, 6);
    this.scene.add(fill);

    this.world = new THREE.Group();
    this.scene.add(this.world);

    this.weapons = {};
    this.order = ['knife', 'usp'];
    this.current = 'knife';
    this.ready = false;
    this.loaded = 0;

    this.busy = false;
    this.actionT = 0;
    this.strikeAt = Infinity;
    this.struck = true;
    this.slashIndex = 0;
    this.shotIndex = 0;
    this.cues = [];

    // колбэки наружу
    this.onStrike = null; // нож попал в момент удара
    this.onSound = null; // (имя сэмпла) — звук оружия
    this.onReloadDone = null;

    // покачивание и просадка (без инерции от взгляда)
    this.bobPhase = 0;
    this.bob = 0;
    this.springY = 0;
    this.springV = 0;
    this.landKick = 0;
    this.wasGrounded = true;
    this.prevVelY = 0;
    this.duck = 0;

    for (const name of this.order) this._load(name);
  }

  // ---------------------------------------------------------------- загрузка
  _load(name) {
    const loader = new GLTFLoader();
    loader.load(
      MODELS[name].url,
      (gltf) => this._onLoad(name, gltf),
      undefined,
      (err) => console.error(`[viewmodel] не удалось загрузить ${MODELS[name].url}`, err),
    );
  }

  _onLoad(name, gltf) {
    const holder = new THREE.Group(); // сюда пишется покачивание
    const inside = new THREE.Group(); // разворот модели из Source в камеру three
    const basis = MODELS[name].basis;
    inside.rotation.set(basis[0], basis[1], basis[2]);
    holder.add(inside);

    const model = gltf.scene;
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false; // скелет уходит за bbox — не отсекаем
      o.castShadow = false;
      o.receiveShadow = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        m.metalness = name === 'knife' ? 0.08 : 0.16;
        m.roughness = name === 'knife' ? 0.46 : 0.5;
        m.envMapIntensity = 0.85;
        m.side = THREE.FrontSide;
        m.needsUpdate = true;
      }
    });
    inside.add(model);
    holder.visible = false;
    this.world.add(holder);

    const mixer = new THREE.AnimationMixer(model);
    const actions = {};
    const durations = {};
    for (const clip of gltf.animations) {
      actions[clip.name] = mixer.clipAction(clip);
      durations[clip.name] = clip.duration;
    }

    const cfg = MODELS[name];
    const idle = actions[cfg.idle] || null;
    if (idle) {
      idle.reset();
      idle.setLoop(THREE.LoopRepeat, Infinity);
      idle.setEffectiveWeight(1);
      idle.play();
    }

    const w = {
      name,
      cfg,
      holder,
      inside,
      model,
      mixer,
      actions,
      durations,
      idle,
      current: idle,
      currentName: idle ? cfg.idle : null,
      reloading: false,
    };

    mixer.addEventListener('finished', (e) => {
      // Клип, который уже перебит другим (выстрел во время перезарядки,
      // удар во время осмотра), не должен возвращать нас в idle.
      if (e.action !== w.current) return;
      if (this.weapons[name] && this.current === name) this._toIdle(w);
      else w.current = w.idle;
    });

    this.weapons[name] = w;
    this.loaded++;

    if (name === this.current) {
      holder.visible = true;
      this.ready = true;
      this._playOnce(w, cfg.draw, { timeScale: cfg.drawTimeScale, fade: 0.03 });
      this.busy = true;
    }
  }

  get active() {
    return this.weapons[this.current] || null;
  }

  // ------------------------------------------------------------------ клипы
  _toIdle(w, fade = 0.2) {
    if (!w.idle) return;
    this.busy = false;
    if (w.reloading && this.onReloadDone) this.onReloadDone();
    w.reloading = false;
    w.idle.reset();
    w.idle.setLoop(THREE.LoopRepeat, Infinity);
    w.idle.setEffectiveTimeScale(1);
    w.idle.setEffectiveWeight(1);
    if (w.current && w.current !== w.idle) w.idle.crossFadeFrom(w.current, fade, false);
    w.idle.play();
    w.current = w.idle;
    w.currentName = w.cfg.idle;
    this.cues = [];
  }

  _playOnce(w, name, { timeScale = 1, strikeFrac = 0, fade = 0.08, cues = null } = {}) {
    const act = w.actions[name];
    if (!act) return false;
    act.reset();
    act.setLoop(THREE.LoopOnce, 1);
    act.clampWhenFinished = true;
    act.setEffectiveTimeScale(timeScale);
    act.setEffectiveWeight(1);
    act.enabled = true;
    if (w.current && w.current !== act) act.crossFadeFrom(w.current, fade, false);
    act.play();
    w.current = act;
    w.currentName = name;

    const dur = act.getClip().duration / timeScale;
    this.actionT = 0;
    this.strikeAt = strikeFrac > 0 ? dur * strikeFrac : Infinity;
    this.struck = false;
    this.cues = cues ? cues.map((c) => ({ at: c.t * dur, name: c.name, done: false })) : [];
    return true;
  }

  // ------------------------------------------------------------- управление
  /** Переключение ствола: старый прячем, новый достаём клипом draw. */
  switchTo(name) {
    if (!this.ready || name === this.current) return false;
    const next = this.weapons[name];
    if (!next) return false;

    const prev = this.weapons[this.current];
    if (prev) {
      prev.holder.visible = false;
      prev.reloading = false;
      prev.current = prev.idle;
      prev.currentName = prev.cfg.idle;
      if (prev.idle) {
        prev.idle.reset();
        prev.idle.setLoop(THREE.LoopRepeat, Infinity);
        prev.idle.play();
      }
    }

    next.holder.visible = true;
    this.current = name;
    this.cues = [];
    if (next.idle) {
      next.idle.reset();
      next.idle.setLoop(THREE.LoopRepeat, Infinity);
      next.idle.setEffectiveWeight(1);
      next.idle.play();
      next.current = next.idle;
    }
    this.busy = true;
    this._playOnce(next, next.cfg.draw, { timeScale: next.cfg.drawTimeScale, fade: 0.03 });
    if (this.onSound && name === 'usp') this.onSound('usp_draw');
    return true;
  }

  attackStart() {
    const w = this.active;
    if (!this.ready || !w || this.busy) return undefined;
    if (w.name !== 'knife') return undefined;
    const variant = this.slashIndex++ % 2;
    const name = w.cfg.swing[variant];
    if (!this._playOnce(w, name, { timeScale: 1.55, strikeFrac: 0.5 })) return undefined;
    this.busy = true;
    return variant;
  }

  /**
   * Осмотр оружия. Отдельной секвенции «look» в моделях нет: осмотр — это
   * часть длинного idle (у ножа 270 кадров / 9 с), поэтому F проигрывает
   * idle один раз с начала. Удар или выстрел осмотр перебивают.
   */
  inspectStart() {
    const w = this.active;
    if (!this.ready || !w) return;
    const act = w.actions[w.cfg.inspect || w.cfg.idle];
    if (!act) return;
    const dur = act.getClip().duration;
    act.reset();
    act.setLoop(THREE.LoopOnce, 1);
    act.clampWhenFinished = true;
    act.setEffectiveTimeScale(1);
    act.setEffectiveWeight(1);
    act.enabled = true;
    act.play();
    w.current = act;
    w.currentName = 'inspect';
    this.actionT = 0;
    this.strikeAt = Infinity;
    this.struck = true;
    this.cues = [];
    this.busy = false; // осмотр можно перебить атакой
    return dur;
  }

  drawStart() {
    const w = this.active;
    if (!this.ready || !w) return;
    this._playOnce(w, w.cfg.draw, { timeScale: w.cfg.drawTimeScale, fade: 0.05 });
    this.busy = true;
  }

  /** Выстрел пистолета. isLast — последний патрон в магазине (затвор встаёт). */
  fire(isLast = false) {
    const w = this.active;
    if (!this.ready || !w || w.name !== 'usp') return false;
    if (w.reloading) return false;
    const names = isLast ? ['shootlast'] : ['shoot1', 'shoot2', 'shoot3'];
    const name = names[this.shotIndex++ % names.length];
    // стрельбу не блокируем: следующий выстрел перебивает текущий клип
    return this._playOnce(w, name, { timeScale: 2.6, fade: 0.02 });
  }

  reload() {
    const w = this.active;
    if (!this.ready || !w || w.name !== 'usp') return false;
    if (w.reloading) return false;
    const ok = this._playOnce(w, w.cfg.reload, {
      timeScale: w.cfg.reloadTimeScale,
      fade: 0.08,
      cues: w.cfg.reloadCues,
    });
    if (ok) {
      w.reloading = true;
      this.busy = false; // перезарядка не мешает бежать и целиться
    }
    return ok;
  }

  get reloading() {
    const w = this.active;
    return !!(w && w.reloading);
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  // ----------------------------------------------------------------- кадр
  update(dt, st = {}) {
    const w = this.active;
    if (!this.ready || !w) return;

    w.mixer.update(dt);

    this.actionT += dt;
    if (!this.struck && this.actionT >= this.strikeAt) {
      this.struck = true;
      if (this.onStrike) this.onStrike();
    }
    for (const c of this.cues) {
      if (!c.done && this.actionT >= c.at) {
        c.done = true;
        if (this.onSound) this.onSound(c.name);
      }
    }

    const speed = st.speed || 0;
    const grounded = st.onGround !== false;

    // приземление
    if (grounded && !this.wasGrounded) {
      const impact = Math.min(1, Math.abs(this.prevVelY) / 520);
      this.springV -= 5.2 * impact;
      this.landKick = Math.min(1, impact * 1.3);
    }
    this.wasGrounded = grounded;
    this.prevVelY = st.velY || 0;

    // пружина по вертикали
    this.springV += (-this.springY * 90 - this.springV * 12) * dt;
    this.springY += this.springV * dt;
    this.landKick *= Math.max(0, 1 - dt * 6);

    // покачивание при беге
    this.bobPhase += dt * (2.2 + speed * 0.055);
    const bobTarget = grounded ? Math.sin(this.bobPhase) * Math.min(1, speed / 250) * 0.9 : 0;
    this.bob += (bobTarget - this.bob) * Math.min(1, dt * 12);

    // Инерции от взгляда нет вообще: вьюмодель не смещается и не вращается
    // при повороте камеры (руки должны стоять перед лицом).
    const clampv = (v, a) => (v > a ? a : v < -a ? -a : v);

    // присед
    const duckTarget = (st.duckFrac || 0) * -1.1;
    this.duck += (duckTarget - this.duck) * Math.min(1, dt * 10);

    const off = w.cfg.offset || [0, 0, 0];
    w.holder.position.set(
      off[0],
      off[1] + clampv(this.bob * 0.75 + this.springY * 0.5 + this.duck, 1.6),
      off[2] + clampv(this.landKick * 1.2, 1.2),
    );
    w.holder.rotation.set(0, 0, 0);
  }

  render(renderer) {
    if (!this.ready) return;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}
