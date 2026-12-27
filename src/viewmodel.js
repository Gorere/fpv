/**
 * viewmodel.js — вьюмодель M9 из пака (Rage of Dionysus), от первого лица.
 *
 * Модель и анимации не нарисованы руками: они сконвертированы из настоящей
 * модели CS:S/CS:GO (v_knife_t.mdl + .vvd + .dx90.vtx + .vtf) в
 * vendor/model/m9.glb скриптом tools/mdl2glb.py.
 *
 * Внутри — 51 кость, руки в перчатках CT и запечённые клипы:
 *   idle (270 кадров), draw, stab, stab_miss, midslash1, midslash2.
 * Здесь только проигрывание этих клипов + инерция/покачивание камеры.
 */
import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';

const MODEL_URL = new URL('../vendor/model/m9.glb', import.meta.url).href;

export class ViewModel {
  constructor({ envMap = null } = {}) {
    this.scene = new THREE.Scene();
    // 68 — как cl_viewmodel_fov в CS:GO/CS2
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

    // root — покачивание/инерция в системе координат камеры,
    // inside — разворот модели: в Source «вперёд» это +X, у камеры three это −Z.
    this.root = new THREE.Group();
    this.inside = new THREE.Group();
    this.inside.rotation.y = Math.PI / 2;
    this.root.add(this.inside);
    this.scene.add(this.root);

    this.ready = false;
    this.model = null;
    this.mixer = null;
    this.actions = {};
    this.idle = null;
    this.current = null;
    this.currentName = null;
    this.busy = false;

    this.actionT = 0;
    this.strikeAt = Infinity;
    this.struck = true;
    this.slashIndex = 0;
    this.onStrike = null;

    // инерция
    this.bobPhase = 0;
    this.bob = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.springY = 0;
    this.springV = 0;
    this.landKick = 0;
    this.wasGrounded = true;
    this.prevVelY = 0;
    this.duck = 0;

    this._load();
  }

  // ---------------------------------------------------------------- загрузка
  _load() {
    const loader = new GLTFLoader();
    loader.load(
      MODEL_URL,
      (gltf) => this._onLoad(gltf),
      undefined,
      (err) => console.error('[viewmodel] не удалось загрузить vendor/model/m9.glb', err),
    );
  }

  _onLoad(gltf) {
    const model = gltf.scene;
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false; // скелет уходит за пределы bbox — не отсекаем
      o.castShadow = false;
      o.receiveShadow = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        m.metalness = 0.08;
        m.roughness = 0.46;
        m.envMapIntensity = 0.85;
        m.side = THREE.FrontSide;
        m.needsUpdate = true;
      }
    });

    this.model = model;
    this.inside.add(model);

    this.mixer = new THREE.AnimationMixer(model);
    this.durations = {};
    for (const clip of gltf.animations) {
      this.actions[clip.name] = this.mixer.clipAction(clip);
      this.durations[clip.name] = clip.duration;
    }
    this.mixer.addEventListener('finished', (e) => {
      if (e.action !== this.idle) this._toIdle(0.22);
    });

    this.idle = this.actions.idle || null;
    if (this.idle) {
      this.idle.reset();
      this.idle.setLoop(THREE.LoopRepeat, Infinity);
      this.idle.setEffectiveWeight(1);
      this.idle.play();
      this.current = this.idle;
      this.currentName = 'idle';
    }

    this.ready = true;
    this.drawStart();
  }

  // ------------------------------------------------------------------ клипы
  _fadeTo(action, fade = 0.1) {
    if (!action || action === this.current) return;
    action.enabled = true;
    action.setEffectiveTimeScale(1);
    action.setEffectiveWeight(1);
    if (this.current) action.crossFadeFrom(this.current, fade, false);
    action.play();
    this.current = action;
  }

  _toIdle(fade = 0.2) {
    if (!this.idle) return;
    this.busy = false;
    this.idle.reset();
    this.idle.setLoop(THREE.LoopRepeat, Infinity);
    this.idle.setEffectiveTimeScale(1);
    this.idle.setEffectiveWeight(1);
    this.idle.crossFadeFrom(this.current, fade, false);
    this.idle.play();
    this.current = this.idle;
    this.currentName = 'idle';
  }

  _playOnce(name, { timeScale = 1, strikeFrac = 0, fade = 0.08 } = {}) {
    const act = this.actions[name];
    if (!act) return false;
    act.reset();
    act.setLoop(THREE.LoopOnce, 1);
    act.clampWhenFinished = true;
    act.setEffectiveTimeScale(timeScale);
    act.setEffectiveWeight(1);
    act.enabled = true;
    this._fadeTo(act, fade);
    this.busy = true;
    this.currentName = name;
    this.actionT = 0;
    const dur = act.getClip().duration;
    this.strikeAt = strikeFrac > 0 ? (dur * strikeFrac) / timeScale : Infinity;
    this.struck = false;
    return true;
  }

  // ------------------------------------------------------------- управление
  attackStart() {
    if (!this.ready || this.busy) return undefined;
    const variant = this.slashIndex++ % 2;
    // режем быстрее, чем записано: в CS клип ускоряется под удар
    const name = variant === 0 ? 'midslash1' : 'midslash2';
    if (!this._playOnce(name, { timeScale: 1.55, strikeFrac: 0.5 })) return undefined;
    return variant;
  }

  inspectStart() {
    if (!this.ready || this.busy) return;
    // отдельного клипа «осмотр» в модели нет — берём настоящий draw (подъём
    // ножа и разворот кисти), он читается как осмотр и не выдуман
    this._playOnce('draw', { timeScale: 0.85, fade: 0.12 });
  }

  drawStart() {
    if (!this.ready) return;
    this._playOnce('draw', { timeScale: 1.1, fade: 0.05 });
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  // ----------------------------------------------------------------- кадр
  update(dt, st = {}) {
    if (!this.ready) return;
    this.mixer.update(dt);

    if (this.busy) {
      this.actionT += dt;
      if (!this.struck && this.actionT >= this.strikeAt) {
        this.struck = true;
        if (this.onStrike) this.onStrike();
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

    // инерция от мыши: mdx/mdy — накопленные пиксели за кадр, поэтому жёстко
    // ограничиваем: иначе при резком развороте вьюмодель уносит за экран
    const clamp = (v, a) => (v > a ? a : v < -a ? -a : v);
    const tx = -clamp((st.mdx || 0) * 0.012, 0.5);
    const ty = -clamp((st.mdy || 0) * 0.009, 0.35);
    this.swayX += (tx - this.swayX) * Math.min(1, dt * 12);
    this.swayY += (ty - this.swayY) * Math.min(1, dt * 12);

    // присед
    const duckTarget = (st.duckFrac || 0) * -1.1;
    this.duck += (duckTarget - this.duck) * Math.min(1, dt * 10);

    this.root.position.set(
      clamp(this.swayX * 1.2, 0.7),
      clamp(this.bob * 0.75 + this.springY * 0.5 + this.duck, 1.6),
      clamp(this.landKick * 1.2, 1.2),
    );
    this.root.rotation.set(
      clamp(this.swayY * 0.05, 0.035),
      clamp(this.swayX * 0.05, 0.035),
      clamp(this.swayX * 0.06, 0.04),
    );
  }

  render(renderer) {
    if (!this.ready) return;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}
