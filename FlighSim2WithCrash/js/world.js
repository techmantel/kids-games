'use strict';
// Terrain, Namor International Airport, sky and clouds.

const WATER_Y = -3;

function hash2(ix, iz) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}
function fbm(x, z, oct) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, z * f); n += a; f *= 2; a *= 0.5; }
  return s / n;
}
function sstep(e0, e1, x) { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }

// Flat valley around Namor, mountains beyond, sea to the south.
function rawHeight(x, z) {
  const dx = Math.max(Math.abs(x) - 2300, 0), dz = Math.max(Math.abs(z) - 3200, 0);
  const d = Math.hypot(dx, dz);
  let h = 0;
  if (d > 0) {
    const m = Math.pow(sstep(0, 5500, d), 1.5);
    const b = fbm(x / 4000 + 11.3, z / 4000 + 7.7, 5);
    const r = fbm(x / 2500 - 3.1, z / 2500 + 5.9, 4);
    const ridge = 1 - Math.abs(2 * r - 1);
    h = (Math.pow(b, 1.6) * 1800 + ridge * ridge * ridge * 900) * m;
  }
  const s = sstep(3700, 5200, z);
  if (s > 0) h = h * (1 - s) + (-45) * s;
  return h;
}

// Alg International: a second airfield on the far side of the mountains. Its site is the flattest low ground
// found in a search region north-east of Namor; the terrain is levelled to a plateau around it.
const ALG = (() => {
  let best = null;
  for (let ax = 5000; ax <= 13000; ax += 500) for (let az = -19000; az <= -11000; az += 500) {
    let sum = 0, mx = -1e9, mn = 1e9;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const h = rawHeight(ax + i * 400, az + j * 650); sum += h; mx = Math.max(mx, h); mn = Math.min(mn, h); }
    const score = sum / 25 + (mx - mn) * 0.6;
    if (!best || score < best.score) best = { x: ax, z: az, h: Math.max(8, Math.round(sum / 25)), score };
  }
  return { x: best.x, z: best.z, h: best.h, hx: 1250, hz: 2000 };
})();
function terrainHeight(x, z) {
  let h = rawHeight(x, z);
  const dx = Math.max(Math.abs(x - ALG.x) - ALG.hx, 0), dz = Math.max(Math.abs(z - ALG.z) - ALG.hz, 0);
  if (dx < 2600 && dz < 2600) {
    const d = Math.hypot(dx, dz), k = 1 - sstep(0, 2600, d);
    h = h * (1 - k) + ALG.h * k;
  }
  return h;
}
function groundHeight(x, z) { return Math.max(terrainHeight(x, z), WATER_Y); }

class Terrain {
  constructor(scene) {
    this.size = 26000; this.seg = 260; this.cell = this.size / this.seg;
    const g = new THREE.PlaneGeometry(this.size, this.size, this.seg, this.seg);
    g.rotateX(-Math.PI / 2);
    const n = g.attributes.position.count;
    this.bx = new Float32Array(n); this.bz = new Float32Array(n);
    const p = g.attributes.position;
    for (let i = 0; i < n; i++) { this.bx[i] = p.getX(i); this.bz[i] = p.getZ(i); }
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.geo = g;
    this.mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    const tg = new THREE.ConeGeometry(3.6, 15, 6); tg.translate(0, 7.5, 0);
    this.treeMax = 7000;
    this.trees = new THREE.InstancedMesh(tg, new THREE.MeshLambertMaterial({ color: 0xffffff }), this.treeMax);
    this.trees.frustumCulled = false;
    scene.add(this.trees);

    this.water = new THREE.Mesh(new THREE.PlaneGeometry(90000, 90000).rotateX(-Math.PI / 2),
      new THREE.MeshPhongMaterial({ color: 0x1f6a96, shininess: 90, specular: 0x88aacc, transparent: true, opacity: 0.88 }));
    this.water.position.y = WATER_Y;
    scene.add(this.water);

    this.cx = 1e9; this.cz = 1e9;
    this.winter = false;
  }

  setWinter(w) {
    this.winter = w;
    this.water.material.color.set(w ? 0x3d5f78 : 0x1f6a96);
    this.regen(this.cx > 1e8 ? 0 : this.cx, this.cx > 1e8 ? 1400 : this.cz);
  }

  update(px, pz) {
    this.water.position.x = px; this.water.position.z = pz;
    if (Math.hypot(px - this.cx, pz - this.cz) > 3500) this.regen(px, pz);
  }

  regen(px, pz) {
    const s = this.cell;
    const cx = Math.round(px / s) * s, cz = Math.round(pz / s) * s;
    this.cx = cx; this.cz = cz;
    const pos = this.geo.attributes.position, col = this.geo.attributes.color, n = pos.count;
    for (let i = 0; i < n; i++) {
      const wx = cx + this.bx[i], wz = cz + this.bz[i];
      pos.setXYZ(i, wx, terrainHeight(wx, wz), wz);
    }
    this.geo.computeVertexNormals();
    const nor = this.geo.attributes.normal;
    for (let i = 0; i < n; i++) {
      const wx = pos.getX(i), h = pos.getY(i), wz = pos.getZ(i), ny = nor.getY(i);
      const v = vnoise(wx / 70, wz / 70) * 0.14 - 0.07;
      let r, g, b;
      if (this.winter) {
        if (h < WATER_Y + 1) { r = 0.45; g = 0.5; b = 0.55; }
        else if (h < 700) { const t = Math.min(1, h / 700); r = 0.93 - t * 0.1; g = 0.95 - t * 0.1; b = 0.98 - t * 0.08; }
        else { r = 0.93; g = 0.95; b = 0.98; }
        if (ny < 0.82 && h > 5) { const t = Math.min(1, (0.82 - ny) * 3.5); r += (0.42 - r) * t; g += (0.42 - g) * t; b += (0.44 - b) * t; }
        col.setXYZ(i, r + v * 0.6, g + v * 0.6, b + v * 0.6);
        continue;
      }
      if (h < WATER_Y + 1) { r = 0.55; g = 0.5; b = 0.38; }
      else if (wz > 3900 && h < 9) { r = 0.78; g = 0.72; b = 0.52; }
      else if (h < 350) { r = 0.27; g = 0.46; b = 0.19; }
      else if (h < 800) { const t = (h - 350) / 450; r = 0.27 + t * 0.15; g = 0.46 - t * 0.1; b = 0.19 + t * 0.08; }
      else { const t = Math.min(1, (h - 800) / 500); r = 0.42 + t * 0.5; g = 0.36 + t * 0.56; b = 0.27 + t * 0.65; }
      if (ny < 0.8 && h > 5) { const t = Math.min(1, (0.8 - ny) * 4); r += (0.46 - r) * t; g += (0.44 - g) * t; b += (0.4 - b) * t; }
      col.setXYZ(i, r + v, g + v, b + v);
    }
    pos.needsUpdate = true; col.needsUpdate = true; nor.needsUpdate = true;
    this.geo.computeBoundingSphere();

    // trees
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), tp = new THREE.Vector3(), c = new THREE.Color();
    let cnt = 0;
    const step = 75, R = 4800;
    const gx0 = Math.round((cx - R) / step), gx1 = Math.round((cx + R) / step);
    const gz0 = Math.round((cz - R) / step), gz1 = Math.round((cz + R) / step);
    for (let gx = gx0; gx <= gx1 && cnt < this.treeMax; gx++) {
      for (let gz = gz0; gz <= gz1 && cnt < this.treeMax; gz++) {
        const h1 = hash2(gx, gz);
        if (h1 > 0.42) continue;
        const x = gx * step + (hash2(gx + 7, gz) - 0.5) * step, z = gz * step + (hash2(gx, gz + 9) - 0.5) * step;
        if (Math.abs(x) < 2450 && Math.abs(z) < 3350) continue;
        if (Math.abs(x - ALG.x) < ALG.hx + 100 && Math.abs(z - ALG.z) < ALG.hz + 100) continue;
        const h = terrainHeight(x, z);
        if (h < 6 || h > 750) continue;
        const sl = Math.abs(terrainHeight(x + 12, z) - h) + Math.abs(terrainHeight(x, z + 12) - h);
        if (sl > 14) continue;
        const k = 0.8 + hash2(gx + 3, gz + 5) * 0.9;
        sc.set(k, k * (0.9 + hash2(gx + 1, gz + 2) * 0.6), k);
        tp.set(x, h - 0.5, z);
        m.compose(tp, q, sc);
        this.trees.setMatrixAt(cnt, m);
        const sh = hash2(gx + 11, gz + 13);
        if (this.winter) c.setRGB(0.62 + sh * 0.2, 0.7 + sh * 0.18, 0.7 + sh * 0.2);
        else c.setRGB(0.07 + sh * 0.08, 0.26 + sh * 0.14, 0.08 + sh * 0.05);
        this.trees.setColorAt(cnt, c);
        cnt++;
      }
    }
    this.trees.count = cnt;
    this.trees.instanceMatrix.needsUpdate = true;
    if (this.trees.instanceColor) this.trees.instanceColor.needsUpdate = true;
  }
}

// ---- sky: season + time-of-day palettes, stars, moon, sun
const SKY_PAL = {
  summer: { day: [0x2f6fc4, 0x7fb2e6, 0xc4dbec], dusk: [0x2b3d78, 0xb06a6a, 0xf5a45a], night: [0x02050f, 0x06101f, 0x0d1a2e] },
  winter: { day: [0x6f8fb3, 0xa4b9cd, 0xdfe6ec], dusk: [0x39476e, 0x9a8f9a, 0xe0b79a], night: [0x03060e, 0x0a121f, 0x121d2b] }
};
const TOD_LEVEL = { day: 0, dusk: 0.55, night: 1 };

function buildSky(scene) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(30000, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x2f6fc4) }, mid: { value: new THREE.Color(0x7fb2e6) }, hor: { value: new THREE.Color(0xc4dbec) } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 hor; varying vec3 vD;
      void main(){ float h = normalize(vD).y; vec3 c = h > 0.0 ? mix(hor, mix(mid, top, smoothstep(0.25, 0.9, h)), smoothstep(0.0, 0.3, h)) : hor;
        gl_FragColor = vec4(c, 1.0); }`
  }));
  sky.renderOrder = -10; sky.frustumCulled = false;
  scene.add(sky);
  const U = sky.material.uniforms;

  const glowTex = (inner) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const x = cv.getContext('2d'); const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, inner[0]); g.addColorStop(0.15, inner[1]); g.addColorStop(0.4, inner[2]); g.addColorStop(1, 'rgba(255,230,160,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(cv);
  };
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(['rgba(255,255,240,1)', 'rgba(255,245,200,0.9)', 'rgba(255,230,160,0.25)']), blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  sun.scale.set(5000, 5000, 1); sun.renderOrder = -9;
  scene.add(sun);
  // moon
  const mc = document.createElement('canvas'); mc.width = mc.height = 128;
  { const x = mc.getContext('2d'); const g = x.createRadialGradient(64, 64, 20, 64, 64, 62);
    g.addColorStop(0, 'rgba(245,248,255,1)'); g.addColorStop(0.55, 'rgba(235,240,255,0.95)'); g.addColorStop(0.62, 'rgba(200,215,255,0.35)'); g.addColorStop(1, 'rgba(160,185,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    x.fillStyle = 'rgba(150,160,190,0.35)'; for (const [a, b, r] of [[50, 50, 9], [78, 62, 7], [58, 80, 6], [74, 40, 5]]) { x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); } }
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(mc), depthWrite: false, fog: false, transparent: true }));
  moon.scale.set(1900, 1900, 1); moon.renderOrder = -9; moon.visible = false;
  scene.add(moon);
  // stars
  const N = 2400, sp = new Float32Array(N * 3), sc = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const u = Math.random(), v = Math.random() * 0.98 + 0.02, th = u * Math.PI * 2, y = v, r = Math.sqrt(1 - y * y);
    sp[i * 3] = Math.cos(th) * r * 28500; sp[i * 3 + 1] = y * 28500; sp[i * 3 + 2] = Math.sin(th) * r * 28500;
    const b = 0.5 + Math.random() * 0.5, tint = Math.random();
    sc[i * 3] = b * (tint < 0.2 ? 1 : 0.9); sc[i * 3 + 1] = b * 0.92; sc[i * 3 + 2] = b * (tint > 0.8 ? 0.8 : 1);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('color', new THREE.BufferAttribute(sc, 3));
  const stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: false }));
  stars.renderOrder = -9; stars.frustumCulled = false; stars.visible = false;
  scene.add(stars);

  const sunDir = new THREE.Vector3(-0.45, 0.5, -0.55).normalize();
  const moonDir = new THREE.Vector3(0.45, 0.55, 0.55).normalize();
  const cA = new THREE.Color(), cB = new THREE.Color();
  const pick = (pal, n, i) => {   // piecewise day -> dusk -> night
    if (n <= 0.55) { cA.set(pal.day[i]); cB.set(pal.dusk[i]); return cA.lerp(cB, n / 0.55); }
    cA.set(pal.dusk[i]); cB.set(pal.night[i]); return cA.lerp(cB, (n - 0.55) / 0.45);
  };
  // returns the night level 0..1
  const setEnv = (winter, tod) => {
    const n = TOD_LEVEL[tod], pal = SKY_PAL[winter ? 'winter' : 'summer'];
    U.top.value.copy(pick(pal, n, 0)); U.mid.value.copy(pick(pal, n, 1)); U.hor.value.copy(pick(pal, n, 2));
    if (scene.fog) {
      scene.fog.color.copy(U.hor.value);
      const fn = winter ? 1200 : 2500, ff = winter ? 11000 : 16000;
      scene.fog.near = fn * (1 - 0.4 * n); scene.fog.far = ff * (1 - 0.35 * n);
      if (tod === 'dusk') scene.fog.color.lerp(new THREE.Color(0xd9a07a), 0.25);
    }
    sunDir.set(-0.45 + (-0.05) * n / 0.55, n <= 0.55 ? 0.5 - 0.44 * (n / 0.55) : 0.06, -0.55 - 0.3 * Math.min(1, n / 0.55)).normalize();
    sun.visible = n < 0.9; sun.material.opacity = 1;
    sun.material.color.set(n > 0.2 ? 0xffb070 : 0xffffff);
    moon.visible = n > 0.7; stars.visible = n > 0.5; stars.material.opacity = clamp01((n - 0.5) / 0.5);
    return n;
  };
  return { sky, sun, moon, stars, setEnv, sunDir, moonDir };
}
function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

function buildClouds(scene) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const x = cv.getContext('2d');
  const g = x.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.5, 'rgba(250,252,255,0.55)'); g.addColorStop(1, 'rgba(250,252,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.8, depthWrite: false });
  const grp = new THREE.Group();
  let seed = 99;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return ((seed >>> 0) / 4294967296); };
  for (let i = 0; i < 90; i++) {
    const cx = (rand() - 0.5) * 38000, cz = (rand() - 0.5) * 38000, cy = 1300 + rand() * 1500;
    const k = 4 + Math.floor(rand() * 6);
    for (let j = 0; j < k; j++) {
      const s = new THREE.Sprite(mat);
      const sz = 500 + rand() * 900;
      s.scale.set(sz, sz * 0.55, 1);
      s.position.set(cx + (rand() - 0.5) * 1100, cy + (rand() - 0.5) * 160, cz + (rand() - 0.5) * 1100);
      grp.add(s);
    }
  }
  scene.add(grp);
  grp.userData.mat = mat;
  return grp;
}
