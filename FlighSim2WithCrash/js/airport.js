'use strict';
// Airports: runway / taxiway / apron, lighting for night, terminal, control tower, hangars, ground vehicles.
// buildAirfield() is parametrised and used for both Namor International and Alg International.

const NIGHT = { n: 0, lvl: 0, mats: [], cabs: [], dyn: [] };
const GLOW_U = { uNight: { value: 0 }, uScale: { value: 800 }, uTime: { value: 0 } };
const C_WHITE = [1, 0.95, 0.85], C_AMBER = [1, 0.62, 0.12], C_RED = [1, 0.08, 0.05], C_GREEN = [0.1, 1, 0.3], C_BLUE = [0.2, 0.35, 1], C_WARM = [1, 0.78, 0.45], C_COOL = [0.85, 0.92, 1];

function setNightLevel(n) {
  NIGHT.n = n; NIGHT.lvl = Math.max(0, Math.min(1, (n - 0.25) / 0.75));
  GLOW_U.uNight.value = NIGHT.lvl;
  for (const m of NIGHT.mats) m.emissiveIntensity = NIGHT.lvl;
  for (const m of NIGHT.cabs) m.emissiveIntensity = NIGHT.lvl * 0.9;
  for (const f of NIGHT.dyn) f(NIGHT.lvl);
}

// ---------- additive glow points (runway / street / apron lights); visible from far away, brighter at night
class GlowBuilder {
  constructor() { this.pos = []; this.col = []; this.size = []; this.flash = []; }
  add(x, y, z, c, size, flash) { this.pos.push(x, y, z); this.col.push(c[0], c[1], c[2]); this.size.push(size); this.flash.push(flash === undefined ? -1 : flash); }
  build(scene, dayLevel, minPx) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(this.size, 1));
    g.setAttribute('aFlash', new THREE.Float32BufferAttribute(this.flash, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uNight: GLOW_U.uNight, uScale: GLOW_U.uScale, uTime: GLOW_U.uTime, uDay: { value: dayLevel }, uMinPx: { value: minPx } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec3 aColor; attribute float aSize; attribute float aFlash; uniform float uNight, uScale, uTime, uDay, uMinPx; varying vec3 vC; varying float vI;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; float d = -mv.z;
          gl_PointSize = clamp(aSize * uScale / max(d, 1.0), uMinPx, 70.0);
          float inten = uDay + (1.0 - uDay) * uNight;
          if (aFlash >= 0.0) { float ph = fract(uTime - aFlash); inten *= ph < 0.1 ? 1.0 : 0.1; }
          vI = inten * (1.0 - smoothstep(9000.0, 16000.0, d)); vC = aColor; }`,
      fragmentShader: `varying vec3 vC; varying float vI;
        void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; float a = clamp(1.0 - r, 0.0, 1.0); a = a * a; a *= vI; if (a < 0.01) discard; gl_FragColor = vec4(vC, a); }`
    });
    const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 5; scene.add(p);
    return p;
  }
}

// ---------- merged-geometry helper
class Geo {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  quad(a, b, c, d, n, uv, col) {
    const k = this.p.length / 3;
    [a, b, c, d].forEach((v, j) => { this.p.push(v[0], v[1], v[2]); this.n.push(n[0], n[1], n[2]); this.u.push(uv[j * 2], uv[j * 2 + 1]); if (col) this.c.push(col[0], col[1], col[2]); });
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  tri(a, b, c, n, col) {
    const k = this.p.length / 3;
    [a, b, c].forEach(v => { this.p.push(v[0], v[1], v[2]); this.n.push(n[0], n[1], n[2]); this.u.push(0, 0); if (col) this.c.push(col[0], col[1], col[2]); });
    this.i.push(k, k + 1, k + 2);
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    if (this.c.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; return m;
  }
}

// ---------- facade textures: windows by day, randomly lit windows by night
const FAC = {};
const FAC_P = {
  office: { cols: 4, rows: 4, cw: 3.4, ch: 3.4, lit: 0.4, wall: '#dcdcdc', glass: '#2b3d52', inset: 0.2 },
  house: { cols: 2, rows: 2, cw: 3.2, ch: 2.8, lit: 0.42, wall: '#ebe3d3', glass: '#33485f', inset: 0.24 },
  glass: { cols: 6, rows: 3, cw: 2.6, ch: 3.2, lit: 0.55, wall: '#aeb8c2', glass: '#32506e', inset: 0.05 },
  slit: { cols: 4, rows: 8, cw: 2.2, ch: 2.6, lit: 0.45, wall: '#cdcdcd', glass: '#27384a', inset: 0.32 }
};
function facadeSet(kind) {
  if (FAC[kind]) return FAC[kind];
  const P = FAC_P[kind], S = 256, cv = document.createElement('canvas'), ce = document.createElement('canvas');
  cv.width = cv.height = ce.width = ce.height = S;
  const x = cv.getContext('2d'), e = ce.getContext('2d');
  x.fillStyle = P.wall; x.fillRect(0, 0, S, S); e.fillStyle = '#000'; e.fillRect(0, 0, S, S);
  const cw = S / P.cols, chh = S / P.rows, lits = ['#ffe6a8', '#ffd37a', '#cfe6ff', '#fff5d8', '#ffdca0'];
  for (let r = 0; r < P.rows; r++) for (let c = 0; c < P.cols; c++) {
    const wx = c * cw + cw * P.inset, wy = r * chh + chh * (P.inset * 0.9), ww = cw * (1 - 2 * P.inset), wh = chh * (1 - 1.8 * P.inset);
    const g = x.createLinearGradient(wx, wy, wx, wy + wh); g.addColorStop(0, P.glass); g.addColorStop(1, '#16222f');
    x.fillStyle = g; x.fillRect(wx, wy, ww, wh);
    x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(wx, wy, ww * 0.4, wh * 0.3);
    if (Math.random() < P.lit) { e.fillStyle = lits[(Math.random() * lits.length) | 0]; e.fillRect(wx, wy, ww, wh); }
  }
  const map = new THREE.CanvasTexture(cv), emap = new THREE.CanvasTexture(ce);
  for (const t of [map, emap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
  return FAC[kind] = { map, emap, tw: P.cols * P.cw, th: P.rows * P.ch };
}
function facadeMat(kind, tint, repeat) {
  const f = facadeSet(kind);
  let map = f.map, emap = f.emap;
  if (repeat) { map = map.clone(); emap = emap.clone(); map.repeat.set(repeat[0], repeat[1]); emap.repeat.set(repeat[0], repeat[1]); map.needsUpdate = emap.needsUpdate = true; }
  const m = new THREE.MeshLambertMaterial({ map, emissiveMap: emap, emissive: 0xffffff, emissiveIntensity: NIGHT.lvl, color: tint === undefined ? 0xffffff : tint });
  NIGHT.mats.push(m);
  return m;
}
// a box with 4 textured sides and a plain roof, written into merged geometries
function addBlock(side, roof, x0, x1, z0, z1, y0, y1, tile, uoff, roofCol) {
  const w = x1 - x0, d = z1 - z0, h = y1 - y0, T = tile, vh = h / T.th;
  const uw = w / T.tw, ud = d / T.tw;
  side.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [uoff, 0, uoff + uw, 0, uoff + uw, vh, uoff, vh]);
  side.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [uoff + 0.4, 0, uoff + 0.4 + uw, 0, uoff + 0.4 + uw, vh, uoff + 0.4, vh]);
  side.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [uoff + 0.2, 0, uoff + 0.2 + ud, 0, uoff + 0.2 + ud, vh, uoff + 0.2, vh]);
  side.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [uoff + 0.7, 0, uoff + 0.7 + ud, 0, uoff + 0.7 + ud, vh, uoff + 0.7, vh]);
  roof.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0], [0, 0, 0, 0, 0, 0, 0, 0], roofCol);
}
// small house: walls + gable roof
function addHouse(side, roof, x0, x1, z0, z1, y0, hw, rh, tile, uoff, roofCol) {
  const y1 = y0 + hw, xm = (x0 + x1) / 2, w = x1 - x0, d = z1 - z0, T = tile, vh = hw / T.th, uw = w / T.tw, ud = d / T.tw;
  side.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [uoff, 0, uoff + uw, 0, uoff + uw, vh, uoff, vh]);
  side.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [uoff + 0.4, 0, uoff + 0.4 + uw, 0, uoff + 0.4 + uw, vh, uoff + 0.4, vh]);
  side.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [uoff + 0.2, 0, uoff + 0.2 + ud, 0, uoff + 0.2 + ud, vh, uoff + 0.2, vh]);
  side.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [uoff + 0.7, 0, uoff + 0.7 + ud, 0, uoff + 0.7 + ud, vh, uoff + 0.7, vh]);
  const yr = y1 + rh, k = rh / (w / 2), nl = [-k, 1, 0], nr = [k, 1, 0], l = Math.hypot(k, 1);
  roof.quad([x0, y1, z1], [xm, yr, z1], [xm, yr, z0], [x0, y1, z0], [nl[0] / l, 1 / l, 0], [0, 0, 0, 0, 0, 0, 0, 0], roofCol);
  roof.quad([xm, yr, z1], [x1, y1, z1], [x1, y1, z0], [xm, yr, z0], [nr[0] / l, 1 / l, 0], [0, 0, 0, 0, 0, 0, 0, 0], roofCol);
  roof.tri([x0, y1, z1], [x1, y1, z1], [xm, yr, z1], [0, 0, 1], roofCol); roof.tri([x1, y1, z0], [x0, y1, z0], [xm, yr, z0], [0, 0, -1], roofCol);
}
function addCollider(list, x0, x1, z0, z1, base, top, name) { list.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, base, top, name }); }

// ---------- procedural ground textures
function canvasTex(w, h, draw, wrap) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 8; if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function makeRunwayTexture(label0, label1) {
  return canvasTex(256, 4096, (x, w, h) => {
    x.fillStyle = '#2d2f33'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 4000; i++) { const v = 36 + Math.random() * 22; x.fillStyle = `rgb(${v},${v + 1},${v + 4})`; x.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 4, 2 + Math.random() * 10); }
    x.fillStyle = 'rgba(10,10,10,0.35)'; x.fillRect(w / 2 - 40, h - 700, 80, 260); x.fillRect(w / 2 - 40, 440, 80, 260);
    x.fillStyle = '#e8e8e8'; x.fillRect(10, 0, 5, h); x.fillRect(w - 15, 0, 5, h);
    for (let y = 360; y < h - 360; y += 68) x.fillRect(w / 2 - 3, y, 6, 41);
    for (let i = 0; i < 6; i++) { x.fillRect(22 + i * 17, h - 110, 9, 70); x.fillRect(w - 31 - i * 17, h - 110, 9, 70); x.fillRect(22 + i * 17, 40, 9, 70); x.fillRect(w - 31 - i * 17, 40, 9, 70); }
    for (const yy of [h - 560, 480]) { x.fillRect(w / 2 - 55, yy, 16, 60); x.fillRect(w / 2 + 39, yy, 16, 60); x.fillRect(w / 2 - 75, yy + 90, 12, 50); x.fillRect(w / 2 + 63, yy + 90, 12, 50); }
    for (const yy of [h - 1010, 970]) { x.fillRect(w / 2 - 70, yy, 30, 120); x.fillRect(w / 2 + 40, yy, 30, 120); }
    x.font = 'bold 130px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(label0, w / 2, h - 250);
    x.save(); x.translate(w / 2, 250); x.rotate(Math.PI); x.fillText(label1, 0, 0); x.restore();
  });
}
function makeTaxiTexture() {
  return canvasTex(64, 128, (x, w, h) => {
    x.fillStyle = '#3a3c40'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 300; i++) { const v = 48 + Math.random() * 16; x.fillStyle = `rgb(${v},${v},${v + 3})`; x.fillRect(Math.random() * w, Math.random() * h, 2, 3); }
    x.fillStyle = '#e8c21a'; x.fillRect(w / 2 - 1.5, 0, 3, h);
    x.fillStyle = '#e8c21a'; for (let y = 0; y < h; y += 16) { x.fillRect(3, y, 2, 9); x.fillRect(w - 5, y, 2, 9); }
  }, true);
}
function makeApronTexture() {
  return canvasTex(128, 128, (x, w, h) => {
    x.fillStyle = '#7a7d84'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 500; i++) { const v = 112 + Math.random() * 22; x.fillStyle = `rgb(${v},${v},${v + 4})`; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    x.strokeStyle = 'rgba(40,40,45,0.45)'; x.lineWidth = 1.5; x.strokeRect(0.5, 0.5, w - 1, h - 1);
  }, true);
}
function makeRoadTexture() {
  return canvasTex(64, 128, (x, w, h) => {
    x.fillStyle = '#34363a'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 400; i++) { const v = 44 + Math.random() * 18; x.fillStyle = `rgb(${v},${v},${v + 3})`; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    x.fillStyle = '#e6e6e6'; x.fillRect(4, 0, 2, h); x.fillRect(w - 6, 0, 2, h);
    x.fillStyle = '#eec43a'; for (let y = 0; y < h; y += 32) x.fillRect(w / 2 - 1.5, y, 3, 16);
  }, true);
}
function groundQuad(geo, x0, x1, z0, z1, y, ur, vr, swap) {
  const uv = swap ? [0, 0, 0, vr, ur, vr, ur, 0] : [0, 0, ur, 0, ur, vr, 0, vr];
  geo.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], uv);
}
function polyMat(mat, f) { mat.polygonOffset = true; mat.polygonOffsetFactor = f; mat.polygonOffsetUnits = f; return mat; }

function textPlane(text, w, h, bg, fg, font, mw, mh) {
  const t = canvasTex(w, h, (x) => { x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = fg; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h / 2 + 4); });
  return new THREE.Mesh(new THREE.PlaneGeometry(mw, mh), new THREE.MeshBasicMaterial({ map: t }));
}

// =====================================================================================================
// Airfield builder. O = world origin {x,y,z} of the airfield's local frame (runway along local Z, terminal on +X)
// opt: {code, name, rwLen, termLen, gateZ[], towerZ, hangars:[z...], label0, label1}
// =====================================================================================================
function buildAirfield(scene, colliders, O, opt) {
  const HL = opt.rwLen / 2, TW = 36;
  const out = { O, opt, gates: [], updatables: [], snow: null };
  const WX = (x) => O.x + x, WZ = (z) => O.z + z, Y = O.y;
  const grp = new THREE.Group(); grp.position.set(O.x, O.y, O.z); scene.add(grp);   // everything local to the airfield
  out.group = grp;

  // ---- pavement
  const taxiMat = polyMat(new THREE.MeshLambertMaterial({ map: makeTaxiTexture() }), -2);
  const apronMat = polyMat(new THREE.MeshLambertMaterial({ map: makeApronTexture() }), -1);
  const plainMat = polyMat(new THREE.MeshLambertMaterial({ color: 0x3a3c40 }), -2);
  const taxi = new Geo(), apron = new Geo(), plain = new Geo(), snow = new Geo();
  const tx = 130, tLen = opt.rwLen - 300;
  groundQuad(taxi, tx - TW / 2, tx + TW / 2, -tLen / 2, tLen / 2, 0.04, 1, tLen / 25);
  const conn = opt.connectors || [-1300, -650, 0, 650, 1300].filter(z => Math.abs(z) < HL - 100);
  for (const z of conn) groundQuad(taxi, 24, tx - TW / 2, z - TW / 2, z + TW / 2, 0.045, 1, (tx - TW / 2 - 24) / 25, true);
  const ax0 = 190, ax1 = 450, az0 = opt.apronZ0, az1 = opt.apronZ1;
  groundQuad(apron, ax0, ax1, az0, az1, 0.03, (ax1 - ax0) / 14, (az1 - az0) / 14);
  groundQuad(taxi, tx + TW / 2, ax0, (az0 + az1) / 2 - TW / 2, (az0 + az1) / 2 + TW / 2, 0.045, 1, (ax0 - tx - TW / 2) / 25, true);
  groundQuad(plain, -22.5, 22.5, HL, HL + 150, 0.05, 1, 1); groundQuad(plain, -22.5, 22.5, -HL - 150, -HL, 0.05, 1, 1);
  grp.add(taxi.mesh(taxiMat)); grp.add(apron.mesh(apronMat)); grp.add(plain.mesh(plainMat));
  const rw = new THREE.Mesh(new THREE.PlaneGeometry(45, opt.rwLen).rotateX(-Math.PI / 2),
    polyMat(new THREE.MeshLambertMaterial({ map: makeRunwayTexture(opt.label0 || '36', opt.label1 || '18') }), -4));
  rw.position.set(0, 0.06, 0); grp.add(rw);
  // winter snow overlay
  const sm = new THREE.MeshLambertMaterial({ color: 0xf2f6fa, transparent: true, opacity: 0.55, depthWrite: false }); polyMat(sm, -9);
  groundQuad(snow, -22.5, 22.5, -HL - 150, HL + 150, 0.08, 1, 1);
  groundQuad(snow, tx - TW / 2, tx + TW / 2, -tLen / 2, tLen / 2, 0.07, 1, 1);
  for (const z of conn) groundQuad(snow, 24, tx - TW / 2, z - TW / 2, z + TW / 2, 0.07, 1, 1);
  groundQuad(snow, ax0, ax1, az0, az1, 0.06, 1, 1);
  out.snow = snow.mesh(sm); out.snow.visible = false; grp.add(out.snow);

  // ---- lights
  const gl = new GlowBuilder(), gp = new GlowBuilder();
  for (let z = -HL; z <= HL; z += 30) for (const sx of [-24, 24]) gl.add(sx, 0.4, z, Math.abs(z) > HL - 600 ? C_AMBER : C_WHITE, 1.8);
  for (let z = -HL + 10; z <= HL - 10; z += 15) {
    const e = HL - Math.abs(z); gl.add(0, 0.14, z, e < 300 ? C_RED : (e < 900 && Math.round(z / 15) % 2 ? C_RED : C_WHITE), 1.5);
  }
  for (const s of [-1, 1]) {
    for (let x = -22; x <= 22; x += 2.2) { gl.add(x, 0.14, s * (HL + 1.5), C_GREEN, 1.4); gl.add(x, 0.14, s * (HL + 4), C_RED, 1.2); }
    for (let d = 30; d <= 900; d += 30) {                       // approach lights with sequenced flashers
      const flashPhase = (1 - d / 900) * 0.45;
      gl.add(0, 0.6, s * (HL + d), C_WHITE, 2.3, flashPhase);
      if (d % 150 === 0) for (let x = -15; x <= 15; x += 3) if (x !== 0) gl.add(x, 0.6, s * (HL + d), C_WHITE, 1.7);
    }
    for (let i = 0; i < 4; i++) gl.add(-33 - i * 9, 0.5, s * (HL - 320), i < 2 ? C_RED : C_WHITE, 2.0);   // PAPI
  }
  for (let z = -tLen / 2; z <= tLen / 2; z += 30) for (const sx of [-1, 1]) gl.add(tx + sx * (TW / 2 + 0.5), 0.35, z, C_BLUE, 1.3);
  for (let z = -tLen / 2; z <= tLen / 2; z += 20) gl.add(tx, 0.12, z, C_GREEN, 1.1);
  for (const z of conn) {
    for (let x = 24; x < tx - TW / 2; x += 24) { gl.add(x, 0.35, z - TW / 2, C_BLUE, 1.3); gl.add(x, 0.35, z + TW / 2, C_BLUE, 1.3); }
    for (let x = 24; x < tx; x += 18) gl.add(x, 0.12, z, C_GREEN, 1.1);
  }
  const azm = (az0 + az1) / 2;
  for (let x = tx + TW / 2; x < ax0; x += 18) gl.add(x, 0.12, azm, C_GREEN, 1.1);
  // apron floodlight masts
  const mastGeo = new THREE.BoxGeometry(0.5, 24, 0.5); mastGeo.translate(0, 12, 0);
  const masts = [];
  for (let z = az0 + 20; z <= az1 - 20; z += (az1 - az0 - 40) / 4) for (const x of [215, 300, 385]) masts.push([x, z]);
  const mi = new THREE.InstancedMesh(mastGeo, new THREE.MeshLambertMaterial({ color: 0x777b80 }), masts.length), mm = new THREE.Matrix4();
  masts.forEach(([x, z], i) => { mm.makeTranslation(x, 0, z); mi.setMatrixAt(i, mm); gl.add(x, 24.5, z, C_COOL, 5.0); gp.add(x, 0.6, z, [0.55, 0.62, 0.7], 75); });
  grp.add(mi);

  // ---- terminal
  const tLen2 = opt.termLen, tz0 = (az0 + az1) / 2 - tLen2 / 2 + (opt.termShift || 0), tz1 = tz0 + tLen2, tcx = 400;
  {
    const side = new Geo(), roof = new Geo(), glass = facadeSet('glass');
    addBlock(side, roof, tcx - 30, tcx + 30, tz0, tz1, 0, 16, glass, 0.13, [0.45, 0.47, 0.5]);
    addBlock(side, roof, tcx - 20, tcx + 14, tz0 + 12, tz1 - 12, 16, 22, glass, 0.41, [0.5, 0.52, 0.55]);
    const tm = facadeMat('glass', 0xdfe6ee);
    grp.add(side.mesh(tm)); grp.add(roof.mesh(new THREE.MeshLambertMaterial({ vertexColors: true })));
    addCollider(colliders, WX(tcx - 30), WX(tcx + 30), WZ(tz0), WZ(tz1), Y, Y + 22, 'the terminal');
    // canopy + columns
    const can = new THREE.Mesh(new THREE.BoxGeometry(16, 0.7, tLen2 - 6), new THREE.MeshLambertMaterial({ color: 0x8a8f96 })); can.position.set(tcx - 38, 14, (tz0 + tz1) / 2); grp.add(can);
    const nCol = Math.floor((tLen2 - 6) / 12), colI = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 14, 0.7), new THREE.MeshLambertMaterial({ color: 0xc4c8cc }), nCol);
    for (let i = 0; i < nCol; i++) { mm.makeTranslation(tcx - 45, 7, tz0 + 6 + i * 12); colI.setMatrixAt(i, mm); }
    grp.add(colI);
    for (let z = tz0 + 4; z < tz1; z += 14) gl.add(tcx - 45, 13.5, z, C_WARM, 2.6);        // canopy lights
    const sign = textPlane((opt.name || 'NAMOR INTERNATIONAL').toUpperCase(), 1024, 160, '#0d2a4f', '#ffffff', 'bold 100px Arial, sans-serif', 90, 14);
    sign.rotation.y = -Math.PI / 2; sign.position.set(tcx - 30.7, 27, (tz0 + tz1) / 2 + (opt.signShift || 0)); grp.add(sign);
    const s2 = sign.clone(); s2.rotation.y = Math.PI / 2; s2.position.x = tcx + 14.6; s2.position.y = 25; grp.add(s2);
    for (const z of [-30, 30]) { const p = new THREE.Mesh(new THREE.BoxGeometry(1, 8, 1), new THREE.MeshLambertMaterial({ color: 0x555555 })); p.position.set(tcx - 30.5, 22, (tz0 + tz1) / 2 + z); grp.add(p); }
    for (const z of [-30, 30]) gl.add(tcx - 31, 24, (tz0 + tz1) / 2 + z * 1.4, C_COOL, 3.0);
  }
  out.terminal = { x0: tcx - 30, z0: tz0, z1: tz1 };

  // ---- gates: jet bridges (planes themselves are added by the traffic system)
  const bridgeMat = new THREE.MeshLambertMaterial({ color: 0xaab0b8 }), bridgeDark = new THREE.MeshLambertMaterial({ color: 0x59606a });
  (opt.gateZ || []).forEach((gz) => {
    const noseX = 357, bz = gz - 4.6;
    const b = new THREE.Mesh(new THREE.BoxGeometry(25, 3.0, 3.2), bridgeMat); b.position.set(357.5, 4.6, bz); grp.add(b);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(3.6, 3.4, 3.8), bridgeDark); cab.position.set(345, 4.6, bz); grp.add(cab);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 3.2, 8), bridgeDark); col.position.set(346, 1.6, bz); grp.add(col);
    gl.add(345, 6.8, bz, C_AMBER, 1.6);
    out.gates.push({ z: gz, noseX });
  });

  // ---- control tower
  {
    const tzp = opt.towerZ, tcx2 = 478;
    const shaftM = facadeMat('slit', 0xf0f0f0, [3, 5]);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5.8, 50, 14), shaftM); shaft.position.set(tcx2, 25, tzp); grp.add(shaft);
    const base = new THREE.Mesh(new THREE.BoxGeometry(22, 8, 22), new THREE.MeshLambertMaterial({ color: 0xcfd2d6 })); base.position.set(tcx2, 4, tzp); grp.add(base);
    const cabM = new THREE.MeshLambertMaterial({ color: 0x1b2a3a, emissive: 0xffc878, emissiveIntensity: NIGHT.lvl * 0.9, transparent: true, opacity: 0.93 });
    NIGHT.cabs.push(cabM);
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(9, 6.6, 6.5, 12), cabM); cab.position.set(tcx2, 53.3, tzp); grp.add(cab);
    const rf = new THREE.Mesh(new THREE.CylinderGeometry(10, 9.4, 1.0, 12), new THREE.MeshLambertMaterial({ color: 0xc8cacd })); rf.position.set(tcx2, 57.2, tzp); grp.add(rf);
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(9.8, 9.8, 1.0, 12, 1, true), new THREE.MeshLambertMaterial({ color: 0x777, side: THREE.DoubleSide })); rail.position.set(tcx2, 58.2, tzp); grp.add(rail);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 12, 6), new THREE.MeshLambertMaterial({ color: 0x888888 })); mast.position.set(tcx2, 63, tzp); grp.add(mast);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xf2f2f2 })); dome.position.set(tcx2 + 5, 58.7, tzp - 3); grp.add(dome);
    const radar = new THREE.Group(); radar.position.set(tcx2, 69.5, tzp);
    radar.add(new THREE.Mesh(new THREE.BoxGeometry(6, 1.6, 0.3), new THREE.MeshLambertMaterial({ color: 0x9a9fa6 }))); grp.add(radar);
    out.updatables.push((dt) => { radar.rotation.y += dt * 2.2; });
    addCollider(colliders, WX(tcx2 - 6.5), WX(tcx2 + 6.5), WZ(tzp - 6.5), WZ(tzp + 6.5), Y, Y + 58, 'the control tower');
    addCollider(colliders, WX(tcx2 - 11), WX(tcx2 + 11), WZ(tzp - 11), WZ(tzp + 11), Y, Y + 8, 'the tower building');
    gl.add(tcx2, 70.5, tzp, C_RED, 3.0, 0.0); gl.add(tcx2, 40, tzp + 5, C_RED, 2.0, 0.5);
    for (let a = 0; a < 6; a++) gl.add(tcx2 + Math.cos(a) * 9.5, 57.8, tzp + Math.sin(a) * 9.5, C_WARM, 1.0);
  }

  // ---- hangars + fuel tanks
  for (const z of opt.hangars || []) {
    const hm = new THREE.MeshLambertMaterial({ color: 0x8c9096 });
    const hb = new THREE.Mesh(new THREE.BoxGeometry(70, 14, 60), hm); hb.position.set(-230, 7, z); grp.add(hb);
    const hr = new THREE.Mesh(new THREE.BoxGeometry(72, 1.2, 62), new THREE.MeshLambertMaterial({ color: 0x6c7076 })); hr.position.set(-230, 14.6, z); grp.add(hr);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(50, 12), new THREE.MeshLambertMaterial({ color: 0x4a5058, emissive: 0xffd9a0, emissiveIntensity: 0 })); door.rotation.y = Math.PI / 2; door.position.set(-194.8, 6.5, z); grp.add(door);
    NIGHT.cabs.push(door.material);
    addCollider(colliders, WX(-265), WX(-195), WZ(z - 30), WZ(z + 30), Y, Y + 20, 'a hangar');
    gl.add(-194, 15, z - 20, C_COOL, 3.2); gl.add(-194, 15, z + 20, C_COOL, 3.2); gp.add(-185, 0.6, z, [0.5, 0.56, 0.62], 50);
  }

  out.glow = gl.build(scene, 0.0, 2.0);
  out.glow.position.set(O.x, O.y, O.z);
  const pools = gp.build(scene, 0.0, 0.0); pools.position.set(O.x, O.y, O.z);
  out.gl = gl; out.gp = gp;
  out.W = (lx, ly, lz) => new THREE.Vector3(O.x + lx, O.y + ly, O.z + lz);
  return out;
}

// =====================================================================================================
// Ground vehicles (all roughly real size)
// =====================================================================================================
function vmat(c) { return new THREE.MeshLambertMaterial({ color: c }); }
function vbox(w, h, d, c, x, y, z, parent) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof c === 'object' ? c : vmat(c)); m.position.set(x, y, z); if (parent) parent.add(m); return m; }
function vcyl(r, len, c, x, y, z, parent) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 14).rotateX(Math.PI / 2), vmat(c)); m.position.set(x, y, z); if (parent) parent.add(m); return m; }
function wheelsAt(parent, xs, zs, r) { const tm = vmat(0x17181a); for (const x of xs) for (const z of zs) { const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.35, 12).rotateZ(Math.PI / 2), tm); w.position.set(x, r, z); parent.add(w); } }
const BEACON_MATS = [];
function beacon(parent, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.25, 0.35), new THREE.MeshBasicMaterial({ color: 0x553300 })); m.position.set(x, y, z); parent.add(m);
  BEACON_MATS.push(m.material); return m;
}
NIGHT.dyn.push((lvl) => { for (const m of BEACON_MATS) m.color.setRGB(0.35 + 0.65 * lvl, 0.2 + 0.4 * lvl, 0.0); });

// vehicle origin at ground level, front toward -Z (same convention as aircraft)
function makeVehicle(kind) {
  const g = new THREE.Group();
  if (kind === 'bagTractor') {
    vbox(1.5, 1.1, 2.4, 0xe8b020, 0, 0.9, -0.2, g); vbox(1.4, 0.9, 1.1, 0x2a2e33, 0, 1.75, -0.9, g); vbox(1.5, 0.15, 1.2, 0xe8b020, 0, 2.25, -0.9, g);
    wheelsAt(g, [-0.65, 0.65], [-0.9, 0.9], 0.4); beacon(g, 0, 2.45, -0.9);
  } else if (kind === 'bagCart') {
    vbox(2.0, 0.25, 3.4, 0x666c73, 0, 0.55, 0, g); vbox(0.1, 1.0, 3.4, 0xb8bdc4, -0.95, 1.1, 0, g); vbox(0.1, 1.0, 3.4, 0xb8bdc4, 0.95, 1.1, 0, g); vbox(1.9, 1.0, 0.1, 0xb8bdc4, 0, 1.1, -1.65, g);
    for (let i = 0; i < 6; i++) vbox(0.8, 0.5, 0.6, [0x2c4f9e, 0x8a2e2e, 0x3a3f46, 0x1f6f55][i % 4], (i % 2 ? 0.4 : -0.4), 0.95, -1.0 + Math.floor(i / 2) * 1.0, g);
    wheelsAt(g, [-0.85, 0.85], [-1.2, 1.2], 0.3);
  } else if (kind === 'fuel') {
    vbox(2.5, 1.0, 9, 0x303338, 0, 0.9, 0, g); vbox(2.3, 1.7, 2.0, 0xd8dce0, 0, 1.8, -3.5, g);
    const tank = vcyl(1.25, 6.2, 0xe9edf0, 0, 2.3, 1.3, g); tank.material.color.setHex(0xe9edf0); vbox(2.55, 0.35, 6.3, 0xc03030, 0, 2.3, 1.3, g);
    wheelsAt(g, [-1.1, 1.1], [-3.2, 1.8, 3.3], 0.55); beacon(g, 0, 2.8, -3.5);
  } else if (kind === 'catering') {
    vbox(2.5, 1.0, 7, 0x3a3f46, 0, 0.9, 0, g); vbox(2.4, 1.4, 1.9, 0xdadfe3, 0, 1.9, -2.8, g); vbox(2.5, 2.8, 4.8, 0xf0f2f4, 0, 3.4, 1.0, g); vbox(2.55, 0.3, 4.9, 0x2c4f9e, 0, 2.2, 1.0, g);
    wheelsAt(g, [-1.1, 1.1], [-2.5, 2.5], 0.55); beacon(g, 0, 5.0, 1.0);
  } else if (kind === 'beltLoader') {
    vbox(2.1, 1.0, 4.2, 0xe8b020, 0, 0.8, 0.8, g); const b = vbox(1.0, 0.3, 6.6, 0x222427, 0, 2.2, -2.6, g); b.rotation.x = 0.38; vbox(1.2, 1.3, 1.4, 0x2a2e33, 0, 1.8, 2.1, g);
    wheelsAt(g, [-0.9, 0.9], [0, 2.2], 0.4); beacon(g, 0, 2.7, 2.1);
  } else if (kind === 'tug') {
    vbox(2.7, 0.9, 6.5, 0xd2d6da, 0, 0.7, 0, g); vbox(2.3, 1.0, 2.2, 0x2a2e33, 0, 1.55, 1.4, g); vbox(2.7, 0.2, 0.4, 0xc03030, 0, 0.95, -3.3, g);
    wheelsAt(g, [-1.2, 1.2], [-2.3, 2.4], 0.5); beacon(g, 0, 2.2, 1.4);
  } else if (kind === 'gpu') {
    vbox(1.4, 1.2, 2.6, 0x2c7fb8, 0, 0.85, 0, g); wheelsAt(g, [-0.6, 0.6], [-0.9, 0.9], 0.3);
  } else if (kind === 'stairs') {
    vbox(2.2, 1.0, 5.5, 0xe8e8e8, 0, 0.7, 0, g); const s = vbox(1.8, 0.2, 5.0, 0xb0b4ba, 0, 2.2, 0.5, g); s.rotation.x = 0.55; vbox(2.4, 0.15, 1.6, 0xb0b4ba, 0, 3.8, -2.5, g);
    wheelsAt(g, [-0.9, 0.9], [-1.8, 1.8], 0.4);
  } else if (kind === 'bus') {
    vbox(2.55, 2.9, 12, 0xd6dae0, 0, 1.9, 0, g); vbox(2.56, 0.9, 11, 0x1d2a38, 0, 2.5, 0, g); vbox(2.56, 0.3, 12, 0xc03030, 0, 1.0, 0, g);
    wheelsAt(g, [-1.1, 1.1], [-3.8, 3.8], 0.5); beacon(g, 0, 3.5, 0);
  } else if (kind === 'fire') {
    vbox(2.6, 1.3, 9, 0xc4271e, 0, 1.0, 0, g); vbox(2.5, 1.7, 2.6, 0xc4271e, 0, 2.2, -3.0, g); vbox(2.2, 1.0, 5.0, 0xd8d8d8, 0, 2.0, 1.8, g);
    wheelsAt(g, [-1.15, 1.15], [-3.2, 1.0, 3.4], 0.65); beacon(g, 0, 3.2, -3.0);
  }
  return g;
}
