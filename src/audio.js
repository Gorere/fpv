/**
 * audio.js — звук через WebAudio.
 * Клинок (доставание, взмах, удар) — настоящие сэмплы CS из vendor/sfx/;
 * остальное синтезируется на лету. Если файлы не загрузились, играется синтез.
 */
export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.volume = 0.55;
    this.noise = null;
    this.samples = {};
  }

  /** Подтягивает wav-сэмплы ножа; молча живёт без них. */
  async loadSamples() {
    const names = [
      'deploy', 'slash1', 'slash2', 'stab', 'hit1', 'hitwall1',
      // USP-S: выстрел (с глушителем), доставание, перезарядка — всё из пака модели
      'usp_fire', 'usp_draw', 'usp_clipout', 'usp_clipin', 'usp_slideback', 'usp_sliderelease',
    ];
    await Promise.all(names.map(async (n) => {
      try {
        const res = await fetch(`vendor/sfx/${n}.wav`);
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        this.samples[n] = await new Promise((ok, fail) => {
          const p = this.ctx.decodeAudioData(buf, ok, fail);
          if (p && p.then) p.then(ok, fail);
        });
      } catch (err) {
        /* нет файла — останется синтез */
      }
    }));
  }

  /** Сэмпл оружия по имени файла из vendor/sfx (usp_fire, usp_clipin, ...). */
  weapon(name, gain = 1, rate = 1) {
    return this._sample(name, gain, rate);
  }

  /** Играет сэмпл, если он есть. Возвращает false, чтобы вызывающий сыграл синтез. */
  _sample(name, gain = 1, rate = 1) {
    const buf = this.samples[name];
    if (!buf || !this.ctx) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    g.connect(this.master);
    src.start(0);
    return true;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      this.ctx = new Ctx();
    } catch (err) {
      this.ctx = null; // звука не будет, но игра работает
      return;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);

    // буфер белого шума
    const len = Math.floor(this.ctx.sampleRate * 1.2);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buf;

    this.startAmbience();
    this.loadSamples();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  get now() {
    return this.ctx.currentTime;
  }

  /** Низкий гул помещения — тихо, почти на грани слышимости. */
  startAmbience() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    lp.Q.value = 0.6;

    const g = ctx.createGain();
    g.gain.value = 0.05;

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.02;
    lfo.connect(lfoGain).connect(g.gain);

    src.connect(lp).connect(g).connect(this.master);
    src.start();
    lfo.start();
    this.ambience = g;
  }

  _noiseBurst({ dur = 0.12, type = 'lowpass', f0 = 800, f1 = 400, q = 1, gain = 0.3, delay = 0 }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = this.now + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 1;
    src.loop = true;

    const filt = ctx.createBiquadFilter();
    filt.type = type;
    filt.Q.value = q;
    filt.frequency.setValueAtTime(f0, t);
    filt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.02, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(filt).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  _tone({ f0 = 440, f1 = 220, dur = 0.15, type = 'sine', gain = 0.2, delay = 0 }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = this.now + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  footstep(speed = 250, crouch = false) {
    const s = Math.min(1, speed / 250);
    const pitch = 0.75 + Math.random() * 0.5;
    this._noiseBurst({
      dur: 0.09 + Math.random() * 0.03,
      type: 'lowpass',
      f0: (520 + s * 500) * pitch,
      f1: 190 * pitch,
      q: 1.2,
      gain: (crouch ? 0.05 : 0.11) + s * 0.05,
    });
    this._tone({ f0: 130 * pitch, f1: 70 * pitch, dur: 0.07, gain: crouch ? 0.03 : 0.06 });
  }

  jump() {
    this._noiseBurst({ dur: 0.16, type: 'bandpass', f0: 900, f1: 320, q: 1.1, gain: 0.1 });
    this._tone({ f0: 210, f1: 120, dur: 0.1, gain: 0.05 });
  }

  land(impact = 0.6) {
    const i = Math.max(0.15, Math.min(1, impact));
    this._noiseBurst({ dur: 0.13, type: 'lowpass', f0: 620, f1: 150, q: 0.9, gain: 0.16 * i });
    this._tone({ f0: 120, f1: 48, dur: 0.16, gain: 0.18 * i });
  }

  /** Щелчок по мишени: короткий восходящий блип. */
  target() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(760, t);
    o.frequency.exponentialRampToValueAtTime(1720, t + 0.06);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + 0.22);
  }

  bhopTick() {
    this._tone({ f0: 1500, f1: 1250, dur: 0.05, type: 'triangle', gain: 0.045 });
  }

  swoosh(variant = 0) {
    const name = variant % 2 === 0 ? 'slash1' : 'slash2';
    if (this._sample(name, 0.75, 0.97 + Math.random() * 0.07)) return;
    this._noiseBurst({ dur: 0.22, type: 'bandpass', f0: 2100, f1: 380, q: 0.9, gain: 0.16 });
  }

  /** Достаём нож. */
  deploy() {
    if (this._sample('deploy', 0.7)) return;
    this._noiseBurst({ dur: 0.18, type: 'bandpass', f0: 900, f1: 2400, q: 1.1, gain: 0.1 });
  }

  knifeHitConcrete() {
    if (this._sample('hitwall1', 0.6, 0.95 + Math.random() * 0.1)) return;
    this._noiseBurst({ dur: 0.1, type: 'highpass', f0: 1800, f1: 700, q: 0.7, gain: 0.14 });
    this._tone({ f0: 2400, f1: 1500, dur: 0.09, type: 'triangle', gain: 0.07 });
    this._tone({ f0: 3200, f1: 2100, dur: 0.13, type: 'sine', gain: 0.05, delay: 0.005 });
    this._tone({ f0: 90, f1: 55, dur: 0.09, gain: 0.1 });
  }

  /** Звук «фальстарта»/телепорта в начало. */
  respawn() {
    this._tone({ f0: 180, f1: 620, dur: 0.22, type: 'sawtooth', gain: 0.05 });
  }

  finish() {
    this._tone({ f0: 660, f1: 990, dur: 0.18, type: 'triangle', gain: 0.09 });
    this._tone({ f0: 990, f1: 1320, dur: 0.3, type: 'triangle', gain: 0.07, delay: 0.14 });
  }
}
