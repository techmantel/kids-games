'use strict';
// Generic parametrised airliner builder: B747-8F (Atlas Air, playable), B737, ATR-72, Falcon 900 (traffic).
// Same part structure as the hand-built models so everything can break apart in a crash.

let _glowTex = null;
function glowSprite(rgb, size) {
  if (!_glowTex) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d');
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64); _glowTex = new THREE.CanvasTexture(cv);
  }
  const m = new THREE.SpriteMaterial({ map: _glowTex, color: rgb, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
  const s = new THREE.Sprite(m); s.scale.set(size, size, 1);
  NIGHT.dyn.push((lvl) => { m.opacity = 0.18 + 0.82 * lvl; });
  return s;
}
let _winMat = null;
function windowMat() {
  if (!_winMat) { _winMat = new THREE.MeshLambertMaterial({ color: 0x0b0d10, emissive: 0xffd890, emissiveIntensity: 0 }); NIGHT.cabs.push(_winMat); }
  return _winMat;
}
const hexRGB = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

function buildGeneric(spec) {
  const cfg = spec.cfg, L = spec.len, R = spec.R, z0 = -L / 2, z1 = L / 2, col = spec.colors;
  const root = new THREE.Group();
  const white = mat(col.body), wingM = mat(col.wing || col.body), tailM = mat(col.tail), grey = mat(0xa6abb2), steel = mat(0x80868d), tyre = mat(0x17181a, { shininess: 5 }), hub = mat(0xb5bac0), dark = mat(0x0b0d10, { shininess: 120 });
  const body = mat(0xffffff);
  const bodyC = hexRGB(col.body), bellyC = hexRGB(col.belly || 0xbcc0c6);
  const fn = spec.fn || ((z) => {
    let r = R, yc = 0; const zn = z0 + spec.noseLen, zt = z1 - spec.tailLen;
    if (z < zn) { const u = Math.max(0, (z - z0) / spec.noseLen); r = R * Math.pow(Math.max(0, 1 - Math.pow(1 - u, 2.3)), 0.55); yc = -(spec.noseDroop || 0.2) * Math.pow(1 - u, 1.6); }
    else if (z > zt) { const u = (z - zt) / spec.tailLen; r = R * (1 - 0.84 * Math.pow(u, 1.5)); yc = spec.tailUp * u * u; }
    return { r, ry: r, yc };
  });
  const colorFn = (z, x, y, s) => (spec.radome !== false && z < z0 + 0.04 * L ? [0.3, 0.32, 0.35] : (y - s.yc < -(spec.bellyLine || 0.6) * s.ry ? bellyC : bodyC));
  const zN = z0 + L * 0.27, zT = z0 + L * 0.62;
  const nose = Part('nose', 0, 0, (z0 + zN) / 2, spec.m.nose), mid = Part('mid', 0, 0, (zN + zT) / 2, spec.m.mid, true), aft = Part('aft', 0, 0, (zT + z1) / 2, spec.m.aft);
  const partAt = (z) => (z < zN ? nose : z < zT ? mid : aft);
  const w = spec.wing, wing = { x0: w.x0, half: w.half, c0: w.c0, c1: w.c1, ext: w.ext, kink: w.kink, sweep: w.sweep, t0: w.t0, t1: w.t1, dih: w.dih, twist: w.twist || -0.04, camber: w.camber === undefined ? 0.022 : w.camber };
  const wc = (t) => ({ x: w.x0 + w.half * t, y: w.y + w.dih * t, z: w.z0 + w.sweep * t + (w.c0 + (w.c1 - w.c0) * t) * 0.5 });
  const a = wc(0.22), b = wc(0.72);
  const wRi = Part('wingRi', a.x, a.y, a.z, spec.m.wi, true), wRo = Part('wingRo', b.x, b.y, b.z, spec.m.wo, true);
  const wLi = Part('wingLi', -a.x, a.y, a.z, spec.m.wi, true), wLo = Part('wingLo', -b.x, b.y, b.z, spec.m.wo, true);
  const engs = spec.engines.map((e, i) => Part('eng' + i, e.x, e.y, e.z, spec.m.eng));
  const parts = [nose, mid, aft, wRi, wRo, wLi, wLo, ...engs];
  for (const p of parts) root.add(p.group);
  const at0 = (part, mesh) => { mesh.position.set(-part.cx, -part.cy, -part.cz); part.group.add(mesh); return mesh; };

  at0(nose, bodyMesh(fn, z0, zN, 26, 36, { color: colorFn, ease: 1.7 }, body));
  at0(mid, bodyMesh(fn, zN, zT, spec.fn ? 16 : 8, 36, { color: colorFn }, body));
  at0(aft, bodyMesh(fn, zT, z1, 14, 36, { color: colorFn }, body));
  // cockpit windows
  const wz = z0 + spec.noseLen * 0.62;
  const cw = spec.cockpitWin || { a: wz - L * 0.016, b: wz + L * 0.012, front: [[-0.7, -0.24], [-0.19, 0.19], [0.24, 0.7]], c: wz + L * 0.013, d: wz + L * 0.034, side: [0.95, 1.2] };
  for (const [t0, t1] of cw.front) at0(nose, new THREE.Mesh(bodyGeo(fn, cw.a, cw.b, 4, 4, { th0: t0, th1: t1, scale: 1.008 }), dark));
  for (const sd of [-1, 1]) at0(nose, new THREE.Mesh(skinPatch(fn, cw.c, cw.d, cw.side[0], cw.side[1], sd, 3, 3, 1.008), dark));
  // cabin windows (glow at night) and door outlines. Door: [z, width, y0, y1, side (0 = both), plain]
  const win = windowMat(), wy = R * 0.27;
  const doors = (spec.doors || []).map(d => (typeof d[0] === 'string' ? [d[1], 0.5 * R, -0.28 * R, 0.42 * R, 0] : d));
  if (spec.windows !== false) {
    const zs = []; for (let z = z0 + spec.noseLen * 0.9; z < z1 - spec.tailLen * 0.7; z += spec.winStep || 1.05) if (!doors.some(d => Math.abs(z - d[0]) < d[1] / 2 + 0.3)) zs.push(z);
    windowRows(nose, zs.filter(z => z < zN), fn, wy, win); windowRows(mid, zs.filter(z => z >= zN && z < zT), fn, wy, win); windowRows(aft, zs.filter(z => z >= zT), fn, wy, win);
  }
  if (spec.upperWin) windowRows(nose, spec.upperWin.z, fn, spec.upperWin.y, win);
  for (const part of [nose, mid, aft]) {
    const gs = [];
    for (const d of doors) if (partAt(d[0]) === part) for (const sd of [-1, 1]) if (!d[4] || d[4] === sd) gs.push(...doorFrame(fn, d[0], d[1], d[2], d[3], sd, d[5]));
    if (gs.length) at0(part, new THREE.Mesh(mergeGeos(gs), frameMat()));
  }
  // livery: titles wrapped onto the skin above the window line
  if (spec.text) {
    const tt = titleTexture(spec.text, col.text, 'bold 160px "Segoe UI", Arial, sans-serif', 8), ta = spec.textTh ? spec.textTh[0] : 0.45, tb = spec.textTh ? spec.textTh[1] : 1.08;
    for (const sd of [1, -1]) at0(partAt(spec.textZ), surfDecal(fn, spec.textZ, (tb - ta) * R * tt.aspect, ta, tb, sd, tt.tex));
  }
  put(mid, ellip(R * 0.9, R * 0.28, L * 0.12, mat(col.belly || 0xa6abb2), 14), 0, -R * 0.78, w.z0 + (w.c0 + (w.ext || 0)) * 0.4);
  // wings
  const surf = newSurf(), rk = spec.raked;
  for (const [pi, po, s] of [[wRi, wRo, 1], [wLi, wLo, -1]]) {
    buildWingHalf(wing, wingM, pi, po, s, w.y, w.z0, surf);
    for (const t of (spec.canoes || [])) {   // flap-track fairings
      const th = w.t0 + (w.t1 - w.t0) * t;
      put(t < 0.45 ? pi : po, ellip(0.07 * R, 0.085 * R, 0.8 * R, wingM, 10), s * (w.x0 + w.half * t), w.y + w.dih * t - th * 0.42 - 0.04 * R, w.z0 + w.sweep * t + wingChord(wing, t) * 0.86);
    }
    if (rk) {   // raked wingtip
      const g = new THREE.Group(); g.scale.x = s;
      g.add(loftWing({ x0: 0, half: rk.half, c0: w.c1, c1: rk.c1, sweep: rk.sweep, t0: w.t1, t1: 0.1, dih: rk.dih, twist: 0, camber: 0.015 }, wingM, 0, 1, 3));
      put(po, g, s * (w.x0 + w.half), w.y + w.dih, w.z0 + w.sweep);
    }
    const ml = new THREE.Mesh(new THREE.SphereGeometry(0.2 + R * 0.05, 8, 6), new THREE.MeshBasicMaterial({ color: s > 0 ? 0x22ff55 : 0xff2222 }));
    put(po, ml, s * (w.x0 + w.half + (rk ? rk.half : 0) + 0.1), w.y + w.dih + (rk ? rk.dih : 0) + 0.2, w.z0 + w.sweep + (rk ? rk.sweep : 0) + 0.6);
    const gs = glowSprite(s > 0 ? 0x22ff55 : 0xff3030, 2.4 + R * 0.5); ml.add(gs);
    if (spec.fence) { const g = new THREE.Group(); g.scale.x = s; const wl = loftWing({ x0: 0, half: spec.fence, c0: w.c1 * 0.9, c1: w.c1 * 0.4, sweep: 1.4, t0: 0.2, t1: 0.1, dih: 0, camber: 0 }, white, 0, 1, 2); wl.rotation.z = 1.4; g.add(wl); put(po, g, s * (w.x0 + w.half), w.y + w.dih + 0.05, w.z0 + w.sweep + 0.2); }
  }
  // tail
  const f = spec.fin;
  buildFin({ x0: 0, half: f.half, c0: f.c0, c1: f.c1, sweep: f.sweep, t0: f.t0, t1: f.t1, dih: 0, camber: 0 }, tailM, aft, f.y, f.z0, surf);
  if (spec.logo) {
    const lt = canvasTex(256, 256, spec.logo);
    for (const sd of [1, -1]) finDecal(aft, lt, f.half * 0.52, f, f.y + f.half * 0.5, f.z0 + f.sweep * 0.5 + f.c0 * 0.4, sd);
  }
  const st = spec.stab;
  for (const sd of [1, -1]) buildStabHalf({ x0: st.x0, half: st.half, c0: st.c0, c1: st.c1, sweep: st.sweep, t0: st.t0, t1: st.t1, dih: st.dih || 0, camber: 0 }, wingM, aft, sd, st.y, st.z0, surf);
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  put(aft, strobe, 0, f.y + f.half + 0.3, f.z0 + f.sweep + f.c1 + 0.3); strobe.add(glowSprite(0xffffff, 3.2));
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 })); put(mid, beacon, 0, R + 0.1, spec.beaconZ || 0); beacon.add(glowSprite(0xff2a2a, 3));

  // engines
  const fans = [], props = [];
  const cowl = hexRGB(col.body);
  const pprof = [[0.55, -3.0], [0.8, -2.6], [0.93, -1.6], [0.95, 0.4], [0.82, 1.9], [0.5, 2.9], [0.12, 3.4], [0.0, 3.5]];
  spec.engines.forEach((e, i) => {
    const part = engs[i];
    if (e.type === 'prop') {
      const s = e.r / 0.95, g = lathe(pprof.map(p => [p[0] * s, p[1] * s]), 18);
      colorize(g, (x, y, z) => z < -2.3 * s ? [0.9, 0.9, 0.9] : cowl);
      put(part, new THREE.Mesh(g, new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 40, side: THREE.DoubleSide })), e.x, e.y, e.z);
      put(part, new THREE.Mesh(new THREE.ConeGeometry(0.4 * s, 0.9 * s, 12).rotateX(-Math.PI / 2), mat(0xe8eaed)), e.x, e.y, e.z - 3.35 * s);
      const pg = new THREE.Group();
      for (let k = 0; k < (e.blades || 4); k++) {
        const bl = loftWing({ x0: 0.3 * s, half: e.pr, c0: 0.42 * s, c1: 0.24 * s, sweep: 0.1, t0: 0.06, t1: 0.035, dih: 0, twist: 0.6, camber: 0.01 }, dark, 0, 1, 2);
        const bg = new THREE.Group(); bg.add(bl); bg.rotation.z = k * Math.PI * 2 / (e.blades || 4); pg.add(bg);
      }
      pg.add(new THREE.Mesh(new THREE.CircleGeometry(e.pr * 1.04, 24), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false })));
      put(part, pg, e.x, e.y, e.z - 3.0 * s); props.push(pg);
      put(part, box(0.4 * s, 0.9 * s, 3.6 * s, white), e.x, e.y + e.r * 0.9, e.z + 0.2);
    } else {
      const s = e.r / 1.43, et = (Math.abs(e.x) - w.x0) / w.half;
      if (e.type === 'fan') buildTurbofan(part, e.x, e.y, e.z, e.r, cowl, white, w.z0 + w.sweep * et, w.y + w.dih * et, fans);
      else buildTurbofan(part, e.x, e.y, e.z, e.r, cowl, white, 0, undefined, fans);
      if (e.type !== 'fan') put(part, box(Math.abs(e.x) - R + 0.2, 0.4 * s, 3.0 * s, white), e.x * 0.5 - Math.sign(e.x) * 0.0 + Math.sign(e.x) * R * 0.5, e.y, e.z + 0.8 * s);
    }
  });

  // landing gear
  const gr = spec.gear, gy = gr.gy, gearGroups = [];
  const mkLeg = (x, z, wheels, wr, top) => {
    const g = new THREE.Group(), len = top - gy - wr;
    g.add(at(strut(0.16 + R * 0.03, 0.14 + R * 0.03, len, steel), 0, -len / 2, 0));
    const nz = wheels.length > 2 ? 2 : 1;
    if (wheels.length > 2) g.add(at(box(0.4, 0.25, 3.0 + R * 0.3, steel), 0, -len, 0));
    wheels.forEach(([dx, dz]) => { const wh = wheel(wr, wr * 0.55, tyre, hub); wh.position.set(dx, -len - (nz > 1 ? 0 : 0) , dz); g.add(wh); });
    put(mid, g, x, top, z); gearGroups.push(g);
    // nose leg and body gear (under the fuselage, e.g. 747) fold forward; wing gear folds inward
    g.userData.swing = Math.abs(x) < R ? 'x' : -Math.sign(x);
    return g;
  };
  const top = -R * 0.55;
  const nw = gr.noseWheels === 2 ? [[-0.32 - R * 0.05, 0], [0.32 + R * 0.05, 0]] : [[0, 0]];
  const ng = mkLeg(0, gr.noseZ, nw, gr.wr * 0.8, top); nose.group.add(ng); ng.position.set(0 - nose.cx, top - nose.cy, gr.noseZ - nose.cz);
  for (const [x, z] of gr.mains) {
    const ws = []; const nrow = gr.rows || 2; for (let r = 0; r < nrow; r++) for (const dx of [-0.6 * gr.wr, 0.6 * gr.wr]) ws.push([dx, (r - (nrow - 1) / 2) * gr.wr * 2.2]);
    mkLeg(x, z, ws.length > 1 ? ws : [[0, 0]], gr.wr, top);
  }
  const model = finishModel(cfg.id, cfg, root, parts, { surf });
  model.gearGroups.push(...gearGroups); model.fans = fans; model.props = props; model.rideH = -gy;
  model.blinkers.push({ mesh: strobe, period: 1.2, on: 0.1, phase: Math.random() }, { mesh: beacon, period: 1.0, on: 0.12, phase: 0.3 });
  return model;
}

// ---- logos drawn on the fin
const LOGO_ATLAS = (x, w, h) => {   // gold globe held up on an arch
  x.clearRect(0, 0, w, h); x.strokeStyle = '#e6b53c'; x.lineCap = 'round'; x.lineJoin = 'round';
  x.lineWidth = 9; x.beginPath(); x.arc(128, 80, 54, 0, 7); x.stroke();
  x.lineWidth = 5; x.beginPath(); x.ellipse(128, 80, 24, 54, 0, 0, 7); x.stroke(); x.beginPath(); x.moveTo(74, 80); x.lineTo(182, 80); x.stroke();
  x.beginPath(); x.moveTo(84, 52); x.quadraticCurveTo(128, 64, 172, 52); x.stroke(); x.beginPath(); x.moveTo(84, 108); x.quadraticCurveTo(128, 96, 172, 108); x.stroke();
  x.lineWidth = 20; x.beginPath(); x.moveTo(40, 236); x.lineTo(128, 150); x.lineTo(216, 236); x.stroke();
};
// 747 fuselage: a tall, narrower upper lobe (the hump) grows out of the nose and fairs away ahead of the wing
function b747Fn(z) {
  const R = 3.25, U = z + 38.15, sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  let r = R, yc = 0;
  if (U < 12) { const u = Math.max(0, U / 12); r = R * Math.pow(Math.max(0, 1 - Math.pow(1 - u, 2.2)), 0.52); yc = -0.85 * Math.pow(1 - u, 1.7); }
  else if (U > 54.3) { const u = (U - 54.3) / 22; r = R * (1 - 0.84 * Math.pow(u, 1.5)); yc = 3.0 * u * u; }
  const h = sm(1.0, 8.5, U) * (1 - sm(13, 29, U));
  return { r, ry: r, yc, ryT: r * (1 + 0.52 * h), k: 0.3 * h };
}
const LOGO_RING = (x, w, h) => { x.clearRect(0, 0, w, h); x.strokeStyle = '#fff'; x.lineWidth = 18; x.beginPath(); x.arc(128, 128, 96, 0, 7); x.stroke(); x.beginPath(); x.moveTo(60, 180); x.quadraticCurveTo(128, 60, 196, 180); x.stroke(); };

// =====================================================================================================
const SPEC = {};
SPEC.b747 = {
  len: 76.3, R: 3.25, noseLen: 15, tailLen: 22, noseDroop: 0.6, tailUp: 3.0, textZ: -8.5, beaconZ: -4,
  fn: b747Fn, radome: false, bellyLine: 0.72, windows: false,   // freighter: no cabin windows, only the upper deck
  upperWin: { z: [-28.6, -27.5, -26.4, -25.3], y: 3.45 },
  cockpitWin: { a: -33.7, b: -32.5, front: [[-0.78, -0.3], [-0.26, -0.02], [0.02, 0.26], [0.3, 0.78]], c: -32.42, d: -31.5, side: [0.62, 0.9] }, textTh: [0.4, 1.13],
  colors: { body: 0xf4f6f8, wing: 0xc9ced4, belly: 0xb0b6bd, tail: 0x12306a, text: '#12306a', lip: 0x12306a },
  text: 'ATLAS AIR', logo: LOGO_ATLAS,
  wing: { x0: 3.0, half: 28.6, c0: 12.0, c1: 3.6, ext: 3.6, kink: 0.3375, sweep: 21.2, t0: 2.0, t1: 0.5, dih: 3.1, y: -1.6, z0: -8 },
  raked: { half: 2.6, c1: 0.9, sweep: 4.0, dih: 0.4 }, canoes: [0.13, 0.27, 0.53, 0.68],
  fin: { half: 14, c0: 15, c1: 5.5, sweep: 11, t0: 0.9, t1: 0.35, y: 2.6, z0: 17 },
  stab: { x0: 1.0, half: 11.5, c0: 9, c1: 3.0, sweep: 9, t0: 0.6, t1: 0.2, dih: 1.6, y: 1.4, z0: 26.5 },
  engines: [
    { x: -11.8, y: -3.0, z: -4.8, r: 1.4, type: 'fan' }, { x: 11.8, y: -3.0, z: -4.8, r: 1.4, type: 'fan' },
    { x: -25.0, y: -1.5, z: 5.2, r: 1.35, type: 'fan' }, { x: 25.0, y: -1.5, z: 5.2, r: 1.35, type: 'fan' }
  ],
  gear: { noseZ: -27.5, mains: [[-5.8, 2], [5.8, 2], [-2.4, 5.5], [2.4, 5.5]], gy: -5.8, wr: 0.62, rows: 2, noseWheels: 2 },
  doors: [[-29.6, 1.1, -0.9, 1.1, 0], [15.5, 3.4, -0.9, 2.2, -1, true]],   // crew doors, side cargo door
  m: { nose: 30000, mid: 88000, aft: 26000, wi: 36000, wo: 14000, eng: 9000 }
};
SPEC.b737 = {
  len: 39.5, R: 1.88, noseLen: 6.5, tailLen: 11, noseDroop: 0.3, tailUp: 1.3, winStep: 0.78, textW: 9, textZ: -6, beaconZ: -1,
  colors: { body: 0xf3f5f7, belly: 0xc0c4ca, tail: 0xe86a10, text: '#d8560a', lip: 0xe86a10 },
  text: 'NAMOR AIRWAYS', logo: LOGO_RING,
  wing: { x0: 1.5, half: 16.4, c0: 7.0, c1: 1.7, sweep: 9.5, t0: 0.95, t1: 0.3, dih: 1.3, y: -0.9, z0: -3.5 },
  fence: 1.6,
  fin: { half: 7.4, c0: 7.2, c1: 2.8, sweep: 5.2, t0: 0.5, t1: 0.2, y: 1.5, z0: 11.0 },
  stab: { x0: 0.6, half: 6.8, c0: 4.2, c1: 1.5, sweep: 3.6, t0: 0.35, t1: 0.15, dih: 0.7, y: 0.7, z0: 15.0 },
  engines: [{ x: -5.9, y: -1.95, z: -4.4, r: 0.95, type: 'fan' }, { x: 5.9, y: -1.95, z: -4.4, r: 0.95, type: 'fan' }],
  gear: { noseZ: -13.5, mains: [[-2.8, 1.5], [2.8, 1.5]], gy: -3.55, wr: 0.5, rows: 1, noseWheels: 2 },
  doors: [['n', -9], ['m', 1], ['a', 9]],
  m: { nose: 4000, mid: 15000, aft: 5000, wi: 5500, wo: 2200, eng: 2400 }
};
SPEC.atr72 = {
  len: 27.2, R: 1.3, noseLen: 3.8, tailLen: 9, noseDroop: 0.15, tailUp: 1.1, winStep: 0.7, textW: 7.5, textZ: -4, beaconZ: 0,
  colors: { body: 0xf1f3f5, belly: 0xc0c4ca, tail: 0x1e7a5a, text: '#1e7a5a', lip: 0x1e7a5a },
  text: 'ALG REGIONAL', logo: LOGO_RING,
  wing: { x0: 1.2, half: 12.3, c0: 2.7, c1: 1.6, sweep: 0.9, t0: 0.55, t1: 0.3, dih: 0.1, y: 1.15, z0: -1.3, camber: 0.03 },
  fin: { half: 5.2, c0: 4.4, c1: 1.7, sweep: 3.2, t0: 0.4, t1: 0.2, y: 1.2, z0: 8.4 },
  stab: { x0: 0.3, half: 3.7, c0: 2.1, c1: 1.1, sweep: 1.0, t0: 0.25, t1: 0.12, dih: 0, y: 6.3, z0: 11.0 },
  engines: [{ x: -4.5, y: 0.65, z: -0.3, r: 0.7, type: 'prop', pr: 1.95, blades: 6 }, { x: 4.5, y: 0.65, z: -0.3, r: 0.7, type: 'prop', pr: 1.95, blades: 6 }],
  gear: { noseZ: -8.5, mains: [[-2.0, 0.4], [2.0, 0.4]], gy: -2.3, wr: 0.42, rows: 1, noseWheels: 2 },
  doors: [['n', -3.5], ['a', 7]],
  m: { nose: 1500, mid: 6000, aft: 2400, wi: 1700, wo: 800, eng: 1000 }
};
SPEC.falcon = {
  len: 20.2, R: 1.2, noseLen: 4.2, tailLen: 7.2, noseDroop: 0.12, tailUp: 0.7, winStep: 0.8, textW: 5.5, textZ: -2, beaconZ: 0,
  colors: { body: 0xf6f6f2, belly: 0xc8c8c8, tail: 0xb08a2e, text: '#7a5a14', lip: 0xb08a2e },
  text: 'ALG JET', logo: LOGO_RING,
  wing: { x0: 1.0, half: 8.7, c0: 3.9, c1: 1.3, sweep: 4.4, t0: 0.5, t1: 0.2, dih: 0.7, y: -0.7, z0: -0.6 },
  fence: 0.9,
  fin: { half: 3.8, c0: 3.9, c1: 1.5, sweep: 3.0, t0: 0.3, t1: 0.15, y: 0.8, z0: 6.6 },
  stab: { x0: 0.4, half: 3.6, c0: 2.4, c1: 1.0, sweep: 1.8, t0: 0.2, t1: 0.1, dih: 0.3, y: 0.7, z0: 8.4 },
  engines: [{ x: -2.15, y: 0.75, z: 6.4, r: 0.5, type: 'rear' }, { x: 2.15, y: 0.75, z: 6.4, r: 0.5, type: 'rear' }],
  gear: { noseZ: -6.0, mains: [[-1.6, 0.6], [1.6, 0.6]], gy: -2.05, wr: 0.36, rows: 1, noseWheels: 2 },
  doors: [['n', -4]],
  m: { nose: 900, mid: 3400, aft: 1400, wi: 1100, wo: 500, eng: 700 }
};

// ---- playable Boeing 747-8F (Atlas Air)
AIRCRAFT.b747 = {
  id: 'b747', name: 'Boeing 747-8F', sub: 'Atlas Air', sound: 'jet',
  blurb: 'Jumbo freighter with four engines. Huge, heavy and sluggish: long rotation, long roll.',
  mass: 330000, S: 525, span: 68.4, len: 76.3, thrust: 1.05e6, vmax: 270,
  cd0: 0.022, k: 0.04, cl0: 0.28, a: 5.0, alphaS: 0.27,
  flapCL: [0, 0.3, 0.6, 0.95], flapCD: [0, 0.01, 0.025, 0.045], gearDrag: 0.022,
  vRef: 80, gLimit: 3.3, sinkCrash: 5.4, sinkHard: 3.0, rollRate: 0.3, rudder: 0.2,
  Ix: 1.1e8, Iy: 1.1e8, Iz: 1.5e7,
  vmo: 365, vfe: [365, 230, 205, 185], vle: 270,
  cruiseV: 100, vApp: 77,
  cam: { dist: 110, h: 27 }, cockpit: V3(0, 3.45, -31.5),
  rotate: '≈ 150 kt', approach: '≈ 155 kt', tailWarn: 9.5,
  blast: { type: 'jet', pts: [V3(-11.8, -3.0, -1.5), V3(11.8, -3.0, -1.5), V3(-25, -1.5, 8.5), V3(25, -1.5, 8.5)] },
  debris: { skin: [0xf4f6f8, 0xdfe3e8, 0xf4f6f8, 0x12306a, 0xb0b6bd], cargo: [0xa0763c, 0xc58a45, 0x6b4f2a, 0x8c8f93, 0xd2b078] },
  contacts: [
    { type: 'wheel', name: 'left wing gear', p: V3(-5.8, -5.8, 2), k: 2.6e6, c: 5.4e5, maxComp: 1.1, brake: true },
    { type: 'wheel', name: 'right wing gear', p: V3(5.8, -5.8, 2), k: 2.6e6, c: 5.4e5, maxComp: 1.1, brake: true },
    { type: 'wheel', name: 'left body gear', p: V3(-2.4, -5.8, 5.5), k: 2.6e6, c: 5.4e5, maxComp: 1.1, brake: true },
    { type: 'wheel', name: 'right body gear', p: V3(2.4, -5.8, 5.5), k: 2.6e6, c: 5.4e5, maxComp: 1.1, brake: true },
    { type: 'wheel', name: 'nose gear', p: V3(0, -5.8, -27.5), k: 1.5e6, c: 2.6e5, maxComp: 1.0, steer: true },
    { type: 'skid', name: 'belly', p: V3(0, -3.2, -16), k: 2.4e6, c: 5e5, maxComp: 0.6 },
    { type: 'skid', name: 'belly', p: V3(0, -3.3, 3), k: 2.4e6, c: 5e5, maxComp: 0.6 },
    { type: 'skid', name: 'belly', p: V3(0, -3.2, 18), k: 2.4e6, c: 5e5, maxComp: 0.6 },
    { type: 'skid', name: 'belly', p: V3(-2.9, -3.0, 2), k: 2.4e6, c: 5e5, maxComp: 0.6 },
    { type: 'skid', name: 'belly', p: V3(2.9, -3.0, 2), k: 2.4e6, c: 5e5, maxComp: 0.6 },
    { type: 'skid', name: 'engine', p: V3(-11.8, -4.0, -5.2), k: 1.0e6, c: 3e5, maxComp: 1.4 },
    { type: 'skid', name: 'engine', p: V3(11.8, -4.0, -5.2), k: 1.0e6, c: 3e5, maxComp: 1.4 }
  ],
  hard: [
    { name: 'the nose', p: V3(0, -0.8, -38) }, { name: 'the tail', p: V3(0, 1.8, 37.5) },
    { name: 'the left wingtip', p: V3(-34.3, 4.2, 16.5) }, { name: 'the right wingtip', p: V3(34.3, 4.2, 16.5) },
    { name: 'the roof', p: V3(0, 5.2, -18) }, { name: 'the tail fin', p: V3(0, 17, 29) },
    { name: 'the left wing', p: V3(-20, 1.2, 8) }, { name: 'the right wing', p: V3(20, 1.2, 8) },
    { name: 'an outboard engine', p: V3(-25, -2.6, 3) }, { name: 'an outboard engine', p: V3(25, -2.6, 3) }
  ],
  build: () => buildGeneric(SPEC.b747)
};
SPEC.b747.cfg = AIRCRAFT.b747;

// ---- AI-only traffic types (kinematic, no flight model)
const AI_TYPES = {
  b737: { id: 'b737', name: 'Boeing 737-800', operator: 'Namor Airways', len: 39.5, span: 35.8, cruiseV: 215, mass: 65000, debris: { skin: [0xf3f5f7, 0xf3f5f7, 0xe86a10, 0xc0c4ca, 0xe86a10], cargo: [0x2c4f9e, 0x8a2e2e, 0x3a3f46, 0xc0a060, 0x1f6f55] } },
  atr72: { id: 'atr72', name: 'ATR 72-600', operator: 'Alg Regional', len: 27.2, span: 27.05, cruiseV: 120, mass: 22000, debris: { skin: [0xf1f3f5, 0xf1f3f5, 0x1e7a5a, 0xc0c4ca, 0x1e7a5a], cargo: [0x2c4f9e, 0x8a2e2e, 0x3a3f46, 0xc0a060, 0x1f6f55] } },
  falcon: { id: 'falcon', name: 'Dassault Falcon 900', operator: 'Alg Jet', len: 20.2, span: 19.3, cruiseV: 200, mass: 21000, debris: { skin: [0xf6f6f2, 0xf6f6f2, 0xb08a2e, 0xc8c8c8, 0xb08a2e], cargo: [0x6b4f2a, 0x3a3f46, 0xc0a060, 0x8a2e2e, 0x2c4f9e] } }
};
for (const k in AI_TYPES) { SPEC[k].cfg = AI_TYPES[k]; AI_TYPES[k].build = () => buildGeneric(SPEC[k]); }

// collision spheres (local points) for aircraft-vs-aircraft tests
function colPoints(len, span, wingZ) {
  const pts = [];
  for (let i = 0; i <= 6; i++) pts.push(new THREE.Vector3(0, 0, -len / 2 + len * i / 6));
  for (const f of [0.18, 0.34, 0.5]) for (const s of [-1, 1]) pts.push(new THREE.Vector3(s * span * f, 0, wingZ + span * f * 0.25));
  return pts;
}
// uniform builder for any aircraft id (playable or traffic)
function buildAircraftModel(id) {
  const cfgs = { a330: AIRCRAFT.a330, cargo: AIRCRAFT.cargo, b747: AIRCRAFT.b747, b737: AI_TYPES.b737, atr72: AI_TYPES.atr72, falcon: AI_TYPES.falcon };
  const cfg = cfgs[id], m = cfg.build();
  if (!cfg.colPts) { cfg.colPts = colPoints(cfg.len, cfg.span, 3); cfg.colR = Math.max(3.2, cfg.len * 0.065); }
  if (!m.rideH) m.rideH = id === 'a330' ? 4.8 : id === 'cargo' ? 4.4 : 3;
  return m;
}
