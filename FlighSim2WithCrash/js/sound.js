'use strict';
// Procedural audio: layered turbofan (A330) / turboprop (cargo), wind, tyres, fire, impacts.
// Loudness follows the distance between camera and aircraft; the cockpit view is muffled; Doppler on fly-bys.

function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

const Sound = {
  ctx: null, profile: 'jet', nodes: null, voiceOn: true,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      const c = this.ctx = new C();
      const comp = c.createDynamicsCompressor(); comp.threshold.value = -22; comp.ratio.value = 3; comp.knee.value = 24; comp.attack.value = 0.01; comp.release.value = 0.25;
      this.master = c.createGain(); this.master.gain.value = 0.55;
      this.master.connect(comp); comp.connect(c.destination);
      const mk = (fn) => { const b = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), d = b.getChannelData(0); fn(d); return b; };
      this.white = mk(d => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
      this.brown = mk(d => { let l = 0; for (let i = 0; i < d.length; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 3.5; } });
      const N = this.nodes = {};
      const src = (buf) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, Math.random() * 3); return s; };
      const filt = (type, f, q) => { const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; if (q) n.Q.value = q; return n; };
      const gain = (v) => { const g = c.createGain(); g.gain.value = v; return g; };
      // engine bus: distance / cabin filtering lives here
      N.busLP = filt('lowpass', 12000, 0.5); N.bus = gain(0);
      N.shelf = filt('lowshelf', 190); N.shelf.gain.value = 5;                 // extra bass for the whole engine mix
      N.peak = filt('peaking', 70, 0.9); N.peak.gain.value = 2.5;
      N.busLP.connect(N.shelf); N.shelf.connect(N.peak); N.peak.connect(N.bus); N.bus.connect(this.master);
      // sub-bass: very low rumble noise + a sine "chest" tone
      N.subF = filt('lowpass', 80); N.subG = gain(0); src(this.brown).connect(N.subF); N.subF.connect(N.subG); N.subG.connect(N.busLP);
      N.subO = c.createOscillator(); N.subO.type = 'sine'; N.subO.frequency.value = 40; N.subOG = gain(0); N.subO.connect(N.subOG); N.subOG.connect(N.busLP); N.subO.start();
      // jet layers
      N.rumbleF = filt('lowpass', 160); N.rumbleG = gain(0); src(this.brown).connect(N.rumbleF); N.rumbleF.connect(N.rumbleG); N.rumbleG.connect(N.busLP);
      N.roarF = filt('bandpass', 1000, 0.6); N.roarG = gain(0); src(this.white).connect(N.roarF); N.roarF.connect(N.roarG); N.roarG.connect(N.busLP);
      N.hissF = filt('highpass', 3500); N.hissG = gain(0); src(this.white).connect(N.hissF); N.hissF.connect(N.hissG); N.hissG.connect(N.busLP);
      N.lfo = c.createOscillator(); N.lfo.frequency.value = 0.37; N.lfoG = gain(0.06); N.lfo.connect(N.lfoG); N.lfoG.connect(N.roarG.gain); N.lfo.start();
      // fan whine: blade-pass fundamental + harmonics, two engines slightly out of sync
      N.whine = [];
      for (let e = 0; e < 2; e++) {
        for (const h of [1, 2, 3]) {
          const o = c.createOscillator(); o.type = h === 1 ? 'sine' : 'triangle'; o.frequency.value = 800 * h;
          const g = gain(0); o.connect(g); g.connect(N.busLP); o.start();
          N.whine.push({ o, g, h, e });
        }
      }
      // buzz-saw (fan-tip shock noise at high thrust)
      N.buzz = c.createOscillator(); N.buzz.type = 'sawtooth'; N.buzz.frequency.value = 700;
      N.buzzF = filt('bandpass', 1400, 2); N.buzzG = gain(0); N.buzz.connect(N.buzzF); N.buzzF.connect(N.buzzG); N.buzzG.connect(N.busLP); N.buzz.start();
      // low thrum: two engines beating against each other
      N.thrA = c.createOscillator(); N.thrB = c.createOscillator(); N.thrA.frequency.value = 70; N.thrB.frequency.value = 72.5;
      N.thrG = gain(0); N.thrA.connect(N.thrG); N.thrB.connect(N.thrG); N.thrG.connect(N.busLP); N.thrA.start(); N.thrB.start();
      // turboprop layers
      N.prop = [];
      for (const k of [1, 1.013, 0.987, 1.006]) {
        const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 70 * k;
        const f = filt('lowpass', 520), g = gain(0); o.connect(f); f.connect(g); g.connect(N.busLP); o.start(); N.prop.push({ o, g, k });
      }
      N.propWhine = c.createOscillator(); N.propWhine.type = 'sine'; N.propWhine.frequency.value = 1900;
      N.propWhineG = gain(0); N.propWhine.connect(N.propWhineG); N.propWhineG.connect(N.busLP); N.propWhine.start();
      // wind, tyre rumble, fire
      N.windF = filt('bandpass', 900, 0.4); N.windG = gain(0); src(this.white).connect(N.windF); N.windF.connect(N.windG); N.windG.connect(this.master);
      N.rollF = filt('lowpass', 110); N.rollG = gain(0); src(this.brown).connect(N.rollF); N.rollF.connect(N.rollG); N.rollG.connect(this.master);
      N.fireF = filt('bandpass', 420, 0.5); N.fireG = gain(0); src(this.brown).connect(N.fireF); N.fireF.connect(N.fireG); N.fireG.connect(this.master);
    } catch (e) { this.ctx = null; }
  },
  setProfile(p) { this.profile = p; },

  // s: { thr, V, onGround, dist, cam, vr, active }
  update(s) {
    if (!this.ctx || !this.nodes) return;
    const N = this.nodes, t = this.ctx.currentTime, T = 0.08;
    const jet = this.profile === 'jet', th = s.thr, interior = s.cam === 1;
    let g, lp, dop = 1;
    if (interior) { g = 0.55; lp = 1500; }
    else {
      g = Math.pow(Math.min(1, 110 / Math.max(s.dist, 110)), 1.1);
      lp = clamp01(1 - s.dist / 6000) * 11000 + 700;
      dop = 1 / (1 - Math.max(-120, Math.min(120, s.vr || 0)) / 343);
    }
    const on = s.active === false ? 0 : 1;
    N.bus.gain.setTargetAtTime(on * g * 0.6, t, 0.12);
    N.busLP.frequency.setTargetAtTime(lp, t, 0.15);
    const jg = jet ? 1 : 0, pg = jet ? 0 : 1;
    N.rumbleG.gain.setTargetAtTime(jg * (0.4 + 0.5 * th) + pg * (0.3 + 0.45 * th), t, T);
    N.rumbleF.frequency.setTargetAtTime((150 + 380 * th) * dop, t, T);
    N.subG.gain.setTargetAtTime(jg * (0.35 + 0.5 * th) + pg * (0.25 + 0.35 * th), t, T);
    N.subO.frequency.setTargetAtTime((34 + 38 * th) * dop, t, T);
    N.subOG.gain.setTargetAtTime(jg * (0.05 + 0.12 * th) + pg * 0.04, t, T);
    N.roarG.gain.setTargetAtTime(jg * (0.02 + 0.38 * Math.pow(th, 1.7)) + pg * (0.03 + 0.12 * th), t, T);
    N.roarF.frequency.setTargetAtTime((650 + 1700 * th) * dop, t, T);
    N.hissG.gain.setTargetAtTime(jg * 0.07 * Math.pow(th, 2.2), t, T);
    const f0 = (650 + 2500 * th) * dop;
    for (const w of N.whine) {
      const detune = w.e ? 1.017 : 1;
      w.o.frequency.setTargetAtTime(f0 * w.h * detune, t, T);
      const base = jg * 0.014 * (0.35 + th) * (interior ? 0.45 : 1) / (w.h * w.h * 0.6);
      w.g.gain.setTargetAtTime(base * (0.5 + 0.5 * Math.min(1, th * 2.2)), t, T);
    }
    const buzz = Math.max(0, (th - 0.72) / 0.28);
    N.buzz.frequency.setTargetAtTime(f0 * 0.5, t, T);
    N.buzzF.frequency.setTargetAtTime(f0 * 1.1, t, T);
    N.buzzG.gain.setTargetAtTime(jg * buzz * buzz * 0.04, t, T);
    N.thrA.frequency.setTargetAtTime((42 + 52 * th) * dop, t, T);
    N.thrB.frequency.setTargetAtTime((42 + 52 * th) * 1.034 * dop, t, T);
    N.thrG.gain.setTargetAtTime(jg * (0.04 + 0.14 * th) * (interior ? 1.6 : 1), t, T);
    for (const p of N.prop) {
      p.o.frequency.setTargetAtTime(62 * (0.85 + 0.3 * th) * p.k * dop, t, T);
      p.g.gain.setTargetAtTime(pg * (0.03 + 0.1 * th), t, T);
    }
    N.propWhine.frequency.setTargetAtTime(1500 * (0.8 + 0.5 * th) * dop, t, T);
    N.propWhineG.gain.setTargetAtTime(pg * 0.01 * (0.4 + th), t, T);
    const wv = Math.min(0.4, (s.V / 250) * (s.V / 250) * 0.55);
    N.windG.gain.setTargetAtTime(on * wv * (interior ? 0.9 : 0.25 * g), t, 0.2);
    N.windF.frequency.setTargetAtTime(500 + s.V * 8, t, 0.2);
    N.rollG.gain.setTargetAtTime(on * (s.onGround ? Math.min(0.3, s.V / 80 * 0.3) * (interior ? 1 : g) : 0), t, 0.1);
  },
  silence() {
    if (!this.ctx || !this.nodes) return;
    const N = this.nodes, t = this.ctx.currentTime;
    for (const k of ['bus', 'windG', 'rollG', 'fireG']) N[k].gain.setTargetAtTime(0, t, 0.25);
  },
  // crash fire: constant roar + crackles, scaled by listener distance
  fireTick(level, dist, dt) {
    if (!this.ctx || !this.nodes) return;
    const g = 150 / (150 + dist);
    this.nodes.fireG.gain.setTargetAtTime(Math.min(0.5, level * 0.5 * g), this.ctx.currentTime, 0.3);
    if (Math.random() < level * dt * 22) this.noiseBurst(0.04 + Math.random() * 0.05, 0.18 * g * level, 7000, 1500, 0, dist);
  },
  beep(freq, dur) {
    if (!this.ctx) return;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'square'; o.frequency.value = freq;
    g.gain.value = 0.0001; g.gain.exponentialRampToValueAtTime(0.1, c.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    o.connect(g); g.connect(this.master); o.start(); o.stop(c.currentTime + dur + 0.05);
  },
  noiseBurst(dur, gain, f0, f1, delay, dist) {
    if (!this.ctx) return;
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.white;
    const att = dist ? 1 / (1 + dist / 700) : 1;
    const t0 = c.currentTime + (delay || 0);
    const f = c.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(Math.max(120, f0 * att), t0); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1 * att), t0 + dur);
    const g = c.createGain(); g.gain.setValueAtTime(Math.max(0.0002, gain), t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t0); s.stop(t0 + dur + 0.1);
  },
  boom(size, dist) {
    dist = dist || 0;
    const g = Math.min(1.2, 0.5 + size * 0.4) * (200 / (200 + dist));
    this.noiseBurst(2.5 + size, g, 1800, 60, Math.min(5, dist / 343), dist);
  },
  thump(v, dist) { dist = dist || 0; this.noiseBurst(0.25, Math.min(0.5, 0.1 + v * 0.06) * (120 / (120 + dist)), 500, 60, Math.min(4, dist / 343), dist); },
  squeal(dist) { dist = dist || 0; this.noiseBurst(0.35, 0.15 * (120 / (120 + dist)), 3000, 800, Math.min(4, dist / 343), dist); },
  say(text) {
    if (!this.voiceOn) return;
    try { const u = new SpeechSynthesisUtterance(text); u.rate = 1.15; u.volume = 0.8; u.pitch = 0.9; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) { }
  }
};
