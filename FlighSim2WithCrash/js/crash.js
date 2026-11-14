'use strict';
// Crash physics: the aircraft breaks into parts (rigid bodies), and hundreds of smaller fragments
// (skin panels, ribs, seats, luggage/crates, tyres, shards) are flung out. Every hard impact sheds more.
// Everything tumbles, bounces, slides and burns. Fire / smoke / sparks come from the shared systems in FX.

const _ax = new THREE.Vector3(), _dq = new THREE.Quaternion(), _pw = new THREE.Vector3(), _r = new THREE.Vector3(),
  _vp = new THREE.Vector3(), _rxn = new THREE.Vector3(), _t3 = new THREE.Vector3(), _t4 = new THREE.Vector3(), _q1 = new THREE.Quaternion();

// ---- shared fragment geometry pool
const FragPool = {
  ready: false, key: '',
  build(cfg) {
    const key = cfg.id;
    if (this.ready && this.key === key) return;
    this.key = key; this.ready = true;
    const sk = cfg.debris.skin, cg = cfg.debris.cargo;
    const pm = (c, o) => new THREE.MeshPhongMaterial(Object.assign({ color: c, side: THREE.DoubleSide, shininess: 40, specular: 0x333333 }, o || {}));
    this.skinMats = sk.map(c => pm(c)); this.burnt = [pm(0x1c1a19), pm(0x2b2622), pm(0x3a332d)];
    this.silver = [pm(0xb9bec4, { shininess: 90 }), pm(0x8b9096, { shininess: 90 })]; this.dark = [pm(0x2a2d32), pm(0x15171a)];
    this.cargoMats = cg.map(c => pm(c));
    const jitter = (g, k) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (1 + rnd(-k, k)), p.getY(i) * (1 + rnd(-k, k)), p.getZ(i) * (1 + rnd(-k, k))); g.computeVertexNormals(); return g; };
    this.skin = []; this.panel = []; this.beam = []; this.chunk = []; this.tyre = []; this.cases = []; this.shard = []; this.seat = [];
    for (let i = 0; i < 7; i++) {   // curved fuselage skin
      const r = 2.7 + rnd(0, 0.7), len = rnd(0.8, 3.8), arc = rnd(0.3, 1.0);
      const g = new THREE.CylinderGeometry(r, r, len, 7, 1, true, 0, arc);
      g.translate(-r * Math.sin(arc / 2), 0, -r * Math.cos(arc / 2)); g.rotateX(Math.PI / 2); this.skin.push(g);
    }
    for (let i = 0; i < 7; i++) this.panel.push(new THREE.BoxGeometry(rnd(0.6, 3.5), rnd(0.03, 0.07), rnd(0.5, 2.5)));
    for (let i = 0; i < 5; i++) this.beam.push(new THREE.BoxGeometry(rnd(0.1, 0.25), rnd(0.1, 0.25), rnd(1.5, 6)));
    for (let i = 0; i < 6; i++) this.chunk.push(jitter(new THREE.BoxGeometry(rnd(0.3, 1.3), rnd(0.3, 1.0), rnd(0.3, 1.3)), 0.25));
    for (let i = 0; i < 2; i++) this.tyre.push(new THREE.CylinderGeometry(0.55, 0.55, 0.4, 12).rotateZ(Math.PI / 2));
    for (let i = 0; i < 4; i++) this.cases.push(new THREE.BoxGeometry(rnd(0.4, 0.8), rnd(0.25, 0.45), rnd(0.6, 1.0)));
    for (let i = 0; i < 5; i++) this.shard.push(new THREE.TetrahedronGeometry(rnd(0.15, 0.5)));
    for (let i = 0; i < 2; i++) this.seat.push(new THREE.BoxGeometry(0.5, 0.9, 0.55));
    for (const k of ['skin', 'panel', 'beam', 'chunk', 'tyre', 'cases', 'shard', 'seat']) for (const g of this[k]) g.computeBoundingBox();
  },
  pick(arr) { return arr[(Math.random() * arr.length) | 0]; },
  // returns {geo, mat, density}
  random() {
    const r = Math.random();
    if (r < 0.30) return { geo: this.pick(this.skin), mat: Math.random() < 0.12 ? this.pick(this.burnt) : this.pick(this.skinMats), d: 20 };
    if (r < 0.48) return { geo: this.pick(this.panel), mat: Math.random() < 0.3 ? this.pick(this.silver) : this.pick(this.skinMats), d: 60 };
    if (r < 0.58) return { geo: this.pick(this.beam), mat: Math.random() < 0.6 ? this.pick(this.silver) : this.pick(this.dark), d: 120 };
    if (r < 0.68) return { geo: this.pick(this.chunk), mat: this.pick(this.burnt), d: 90 };
    if (r < 0.71) return { geo: this.pick(this.tyre), mat: this.pick(this.dark), d: 200 };
    if (r < 0.84) return { geo: this.pick(this.cases), mat: this.pick(this.cargoMats), d: 80 };
    if (r < 0.88) return { geo: this.pick(this.seat), mat: this.pick(this.dark), d: 60 };
    return { geo: this.pick(this.shard), mat: this.pick(this.silver), d: 80 };
  }
};

class Wreck {
  // P: {pos, quat, vel, w(body rates)}, info: {inAir, cause}
  constructor(scene, FX, model, P, info) {
    this.scene = scene; this.FX = FX; this.model = model;
    this.t = 0; this.bodies = []; this.frags = []; this.scorches = []; this.acc = 0;
    this.flash = 0;
    const speed = P.vel.length();
    this.speed = speed;
    this.inAir = !!info.inAir;
    // buildings close enough for debris to hit, building fires, and the replay recording
    this.near = (Wreck.colliders || []).filter(c => P.pos.x > c.minX - 900 && P.pos.x < c.maxX + 900 && P.pos.z > c.minZ - 900 && P.pos.z < c.maxZ + 900);
    this.fires = []; this.rec = []; this.events = []; this.recT = 0; this.replaying = false; this.intact = false; this.evIdx = 0;
    this.start = { pos: P.pos.clone(), quat: P.quat.clone(), vel: P.vel.clone() };
    FragPool.build(model.cfg);
    const wWorld = P.w.clone().applyQuaternion(P.quat);
    model.root.updateMatrixWorld(true);
    const scatter = Math.min(speed, 130);
    for (const part of model.parts) {
      scene.attach(part.group);
      const b = {
        part, p: part.group.position, q: part.group.quaternion,
        v: new THREE.Vector3(), w: new THREE.Vector3(),
        m: part.mass, pts: part.pts, rad: part.rad,
        sleep: false, rest: 0, cool: 0, boomed: false, boomAt: -1,
        accF: 0, accS: 0, fireSize: part.fuel ? 1.0 : 0.55, isFrag: false
      };
      b.invM = 1 / b.m;
      const ri = Math.max(1.5, b.rad * 0.45);
      b.invI = 1 / (0.4 * b.m * ri * ri);
      _r.copy(b.p).sub(P.pos);
      b.v.copy(P.vel).addScaledVector(_t3.crossVectors(wWorld, _r), 1);
      b.v.x += rnd(-1, 1) * scatter * 0.18; b.v.z += rnd(-1, 1) * scatter * 0.18; b.v.y += rnd(0, 1) * scatter * 0.12;
      const spin = Math.min(1.6, 0.25 + speed / 70);
      b.w.copy(wWorld).add(_t3.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(spin));
      if (!this.inAir) b.v.multiplyScalar(0.8);
      if (part.fuel && speed > 30 && !this.inAir) b.boomAt = rnd(0.12, 1.6);
      this.bodies.push(b);
    }
    this.nParts = this.bodies.length;
    this.center = this.bodies[1] || this.bodies[0];
    // the bulk of the debris cloud
    const nFrag = Math.round(Math.max(40, Math.min(230, 30 + speed * 1.2)) * (this.inAir ? 1.2 : 1));
    for (let i = 0; i < nFrag; i++) this.spawnFromParts(P.vel, wWorld, P.pos, speed);
    if (!this.inAir && speed > 14) this.boom(P.pos, Math.min(2.6, 0.35 + speed / 55));
    if (!this.inAir) this.scorch(P.pos.x, P.pos.z, 8 + speed * 0.4);
  }

  dist(pos) { return Wreck.listener ? Wreck.listener.distanceTo(pos) : 0; }

  // create one fragment at a world position with a world velocity
  spawnFragment(pos, vel, spin, big) {
    if (this.frags.length >= 520) return null;
    const f = FragPool.random();
    const mesh = new THREE.Mesh(f.geo, f.mat);
    const sc = (big ? 1.2 : 0.7) * rnd(0.6, 1.5);
    mesh.scale.setScalar(sc);
    mesh.position.copy(pos);
    mesh.quaternion.setFromEuler(new THREE.Euler(rnd(0, 6.28), rnd(0, 6.28), rnd(0, 6.28)));
    this.scene.add(mesh);
    const bb = f.geo.boundingBox, sx = bb.max.x * sc, sy = bb.max.y * sc, sz = bb.max.z * sc;
    const vol = Math.max(0.02, 8 * Math.abs(bb.max.x * bb.max.y * bb.max.z) * sc * sc * sc);
    const m = Math.max(3, Math.min(900, vol * f.d * 6)), rad = Math.max(0.25, Math.hypot(sx, sy, sz));
    const pts = [];
    for (const [a, b, c] of [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]]) pts.push(new THREE.Vector3(a * sx, b * sy, c * sz));
    const body = {
      part: { fuel: false, name: 'frag' }, p: mesh.position, q: mesh.quaternion, v: vel.clone(), w: spin.clone(),
      m, pts, rad, sleep: false, rest: 0, cool: 0, boomed: true, boomAt: -1, accF: 0, accS: 0,
      isFrag: true, mesh, invM: 1 / m, invI: 1 / (0.4 * m * rad * rad * 0.35),
      drag: 0.25 + 0.5 / (1 + m / 30), fireSize: 0, burnEnd: 0
    };
    if (Math.random() < 0.3 && this.frags.length < 90) { body.fireSize = rnd(0.15, 0.4); body.burnEnd = this.t + rnd(10, 55); }
    this.frags.push(body); this.bodies.push(body);
    return body;
  }
  // fragments torn from random points of the main parts, flung outward
  spawnFromParts(vel, wWorld, centre, speed) {
    const b = this.bodies[(Math.random() * this.nParts) | 0];
    const pts = b.pts;
    let mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9, mnz = 1e9, mxz = -1e9;
    for (const q of pts) { mnx = Math.min(mnx, q.x); mxx = Math.max(mxx, q.x); mny = Math.min(mny, q.y); mxy = Math.max(mxy, q.y); mnz = Math.min(mnz, q.z); mxz = Math.max(mxz, q.z); }
    _t4.set(rnd(mnx, mxx), rnd(mny, mxy), rnd(mnz, mxz)).applyQuaternion(b.q).add(b.p);
    _r.copy(_t4).sub(centre);
    const v = _t3.copy(vel).addScaledVector(_ax.crossVectors(wWorld, _r), 1).clone();
    const burst = rnd(2, 8 + speed * 0.2) * (Math.random() < 0.15 ? 2.2 : 1);
    _ax.set(rnd(-1, 1), rnd(-0.2, 1.2), rnd(-1, 1)).normalize();
    v.addScaledVector(_ax, burst);
    if (!this.inAir) v.multiplyScalar(0.75);
    this.spawnFragment(_t4, v, new THREE.Vector3(rnd(-8, 8), rnd(-8, 8), rnd(-8, 8)), true);
  }
  // debris shed when a big part hits the ground hard
  shed(pos, base, count, power) {
    for (let i = 0; i < count; i++) {
      _ax.set(rnd(-1, 1), rnd(0.2, 1.3), rnd(-1, 1)).normalize();
      const v = base.clone().multiplyScalar(0.4).addScaledVector(_ax, rnd(3, 6 + power));
      _t4.copy(pos).add(_ax.set(rnd(-1.5, 1.5), rnd(0.2, 1.5), rnd(-1.5, 1.5)));
      this.spawnFragment(_t4, v, new THREE.Vector3(rnd(-10, 10), rnd(-10, 10), rnd(-10, 10)), false);
    }
  }

  boom(pos, size) {
    const F = this.FX, s = Math.sqrt(size);
    for (let i = 0; i < 90 * size; i++) {
      _ax.set(rnd(-1, 1), rnd(-0.3, 1), rnd(-1, 1)).normalize();
      const sp = rnd(3, 24) * s;
      F.fire.emit(pos.x + _ax.x * 2, pos.y + _ax.y * 2 + 2, pos.z + _ax.z * 2, _ax.x * sp, _ax.y * sp + 4, _ax.z * sp,
        rnd(0.8, 2.0), rnd(5, 9) * s, rnd(16, 28) * s, COL.fire0, COL.fire1, 0.55);
    }
    for (let i = 0; i < 22 * size; i++) {
      _ax.set(rnd(-1, 1), rnd(0, 1), rnd(-1, 1)).normalize();
      const sp = rnd(2, 14) * s;
      F.smoke.emit(pos.x + _ax.x * 3, pos.y + _ax.y * 3 + 3, pos.z + _ax.z * 3, _ax.x * sp, _ax.y * sp + 5, _ax.z * sp,
        rnd(5, 9), rnd(5, 9) * s, rnd(22, 45) * s, COL.smoke0, COL.smoke1, 0.38);
    }
    for (let i = 0; i < 90 * size; i++) {
      _ax.set(rnd(-1, 1), rnd(0, 1.2), rnd(-1, 1)).normalize();
      const sp = rnd(15, 55) * s;
      F.sparks.emit(pos.x, pos.y + 1, pos.z, _ax.x * sp, _ax.y * sp, _ax.z * sp, rnd(0.8, 2.6), rnd(0.5, 1.1), 0.2, COL.spark0, COL.spark1, 1);
    }
    F.light.position.set(pos.x, pos.y + 8, pos.z);
    F.light.intensity = Math.max(F.light.intensity, 7 * Math.min(size, 2));
    this.flash = Math.max(this.flash, Math.min(0.8, 0.25 + size * 0.2) * (60 / (60 + this.dist(pos) * 0.3)));
    Sound.boom(size, this.dist(pos));
    if (!this.replaying) this.events.push({ t: this.t, x: pos.x, y: pos.y, z: pos.z, size });
  }

  // ---- water: splash on entry
  splash(b) {
    const F = this.FX, n = Math.min(22, 4 + Math.round(b.rad * 2)), sp = Math.min(30, b.v.length());
    for (let i = 0; i < n; i++) {
      const r = b.rad * 0.5;
      F.smoke.emit(b.p.x + rnd(-r, r), WATER_Y + 0.3, b.p.z + rnd(-r, r), rnd(-3, 3), rnd(3, 6 + sp * 0.3), rnd(-3, 3), rnd(1.2, 2.6), 1.5 + r * 0.3, 5 + r * 1.2, COL.snow0, COL.snow1, 0.6);
    }
    if (!b.isFrag) Sound.thump(sp * 0.5, this.dist(b.p));
  }
  // ---- buildings: push the body out of any collider box it has entered; returns true when resting on a roof
  hitBuildings(b, h) {
    const r = Math.min(b.rad * 0.5, 6);
    for (const c of this.near) {
      if (b.p.x < c.minX - r || b.p.x > c.maxX + r || b.p.z < c.minZ - r || b.p.z > c.maxZ + r || b.p.y > c.top + r || b.p.y < c.base - 2) continue;
      const dx0 = b.p.x - (c.minX - r), dx1 = (c.maxX + r) - b.p.x, dz0 = b.p.z - (c.minZ - r), dz1 = (c.maxZ + r) - b.p.z, dy = (c.top + r) - b.p.y;
      const m = Math.min(dx0, dx1, dz0, dz1, dy);
      let nx = 0, ny = 0, nz = 0;
      if (m === dy) ny = 1; else if (m === dx0) nx = -1; else if (m === dx1) nx = 1; else if (m === dz0) nz = -1; else nz = 1;
      b.p.x += nx * m; b.p.y += ny * m; b.p.z += nz * m;
      const vn = b.v.x * nx + b.v.y * ny + b.v.z * nz;
      if (vn < 0) {
        const e = b.isFrag ? 0.3 : 0.12;
        b.v.x -= (1 + e) * vn * nx; b.v.y -= (1 + e) * vn * ny; b.v.z -= (1 + e) * vn * nz;
        b.v.multiplyScalar(0.8); b.w.multiplyScalar(0.7);
        if (-vn > 8 && b.cool <= 0) {
          b.cool = 0.3; _t4.copy(b.p); this.impact(b, _t4, -vn);
          if (!b.isFrag && this.fires.length < 8) this.fires.push({ x: b.p.x, y: Math.min(b.p.y, c.top), z: b.p.z, t: this.t, acc: 0 });
        }
      }
      if (ny === 1) { b.v.x *= 1 - 1.5 * h; b.v.z *= 1 - 1.5 * h; b.w.multiplyScalar(1 - 2 * h); return true; }
      return false;
    }
    return false;
  }

  // ---- replay support: recorded transforms of every body for the first seconds after the crash
  record(dt) {
    this.recT += dt;
    if (this.t > 14 || this.recT < 1 / 30) return;
    this.recT = 0;
    const n = this.bodies.length, a = new Float32Array(n * 7);
    for (let i = 0; i < n; i++) { const b = this.bodies[i], k = i * 7; a[k] = b.p.x; a[k + 1] = b.p.y; a[k + 2] = b.p.z; a[k + 3] = b.q.x; a[k + 4] = b.q.y; a[k + 5] = b.q.z; a[k + 6] = b.q.w; }
    this.rec.push({ t: this.t, n, a });
  }
  setIntact(on) {
    if (on === this.intact) return;
    this.intact = on;
    if (on) this.model.reset(); else for (let i = 0; i < this.nParts; i++) this.scene.attach(this.bodies[i].part.group);
  }
  beginReplay() {
    const n = this.bodies.length; this.final = new Float32Array(n * 7);
    for (let i = 0; i < n; i++) { const b = this.bodies[i], k = i * 7; this.final.set([b.p.x, b.p.y, b.p.z, b.q.x, b.q.y, b.q.z, b.q.w], k); }
    this.replaying = true; this.evIdx = 0;
  }
  // show the wreck as it was t seconds after the crash (t < 0: aircraft still intact)
  showAt(t) {
    if (t < 0 || !this.rec.length) {
      this.setIntact(true);
      for (const f of this.frags) f.mesh.visible = false;
      return;
    }
    this.setIntact(false);
    const fi = Math.min(this.rec.length - 1, Math.floor(t * 30)), A = this.rec[fi], B = this.rec[Math.min(this.rec.length - 1, fi + 1)];
    const u = Math.min(1, Math.max(0, t * 30 - fi));
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i], k = i * 7;
      if (i >= A.n) { if (b.mesh) b.mesh.visible = false; continue; }
      if (b.mesh) b.mesh.visible = true;
      b.p.set(A.a[k], A.a[k + 1], A.a[k + 2]); b.q.set(A.a[k + 3], A.a[k + 4], A.a[k + 5], A.a[k + 6]);
      if (i < B.n && u > 0) { b.p.lerp(_t4.set(B.a[k], B.a[k + 1], B.a[k + 2]), u); b.q.slerp(_q1.set(B.a[k + 3], B.a[k + 4], B.a[k + 5], B.a[k + 6]), u); }
    }
    while (this.evIdx < this.events.length && this.events[this.evIdx].t <= t) { const e = this.events[this.evIdx++]; this.boom(_t4.set(e.x, e.y, e.z), e.size); }
  }
  endReplay() {
    this.setIntact(false);
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i], k = i * 7;
      if (b.mesh) b.mesh.visible = true;
      if (k + 6 < this.final.length) { b.p.set(this.final[k], this.final[k + 1], this.final[k + 2]); b.q.set(this.final[k + 3], this.final[k + 4], this.final[k + 5], this.final[k + 6]); }
    }
    this.replaying = false;
  }

  scorch(x, z, r) {
    if (this.scorches.length > 6) return;
    const gh = groundHeight(x, z);
    if (gh <= WATER_Y + 0.5) return;
    const m = new THREE.Mesh(new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x070605, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
    m.position.set(x, gh + 0.25, z);
    m.scale.setScalar(2);
    this.scene.add(m);
    this.scorches.push({ mesh: m, target: r, age: 0 });
  }

  update(dt) {
    this.t += dt;
    this.acc += dt;
    const H = 1 / 90;
    let n = 0;
    while (this.acc >= H && n++ < 6) { for (let i = 0; i < this.bodies.length; i++) this.stepBody(this.bodies[i], H); this.acc -= H; }
    if (this.acc > H * 6) this.acc = 0;
    this.record(dt);
    this.emitFire(dt);
    for (const b of this.bodies) {
      if (b.boomAt >= 0 && !b.boomed && this.t >= b.boomAt) { b.boomed = true; this.boom(b.p, 0.5 + Math.min(1.1, this.speed / 80)); }
    }
    for (const s of this.scorches) { s.age += dt; const k = Math.min(1, s.age / 25); s.mesh.scale.setScalar(2 + (s.target - 2) * (1 - (1 - k) * (1 - k))); }
    this.flash = Math.max(0, this.flash - dt * 1.4);
    const F = this.FX, burn = this.burn();
    F.light.position.lerp(_t3.set(this.center.p.x, this.center.p.y + 6, this.center.p.z), Math.min(1, dt * 4));
    F.light.intensity = Math.max(0, F.light.intensity - dt * 5);
    const base = 1.8 * burn * (0.75 + Math.random() * 0.5);
    if (F.light.intensity < base) F.light.intensity = base;
    Sound.fireTick(burn, this.dist(this.center.p), dt);
  }

  burn() { return Math.max(0.14, Math.exp(-this.t / 150)); }

  emitFire(dt) {
    const F = this.FX, burn = this.burn(), wx = WIND.x * 0.7, wz = WIND.z * 0.7;
    for (const f of this.fires) {       // buildings set alight by the wreckage
      const k = Math.max(0, 1 - (this.t - f.t) / 90); if (k <= 0) continue;
      f.acc += k * 45 * dt;
      while (f.acc >= 1) {
        f.acc -= 1;
        F.fire.emit(f.x + rnd(-5, 5), f.y + rnd(-2, 3), f.z + rnd(-5, 5), rnd(-1.5, 1.5), rnd(3, 9), rnd(-1.5, 1.5), rnd(0.6, 1.4), 4, 11, COL.fire0, COL.fire1, 0.45);
        if (Math.random() < 0.3) F.smoke.emit(f.x + rnd(-5, 5), f.y + 4, f.z + rnd(-5, 5), wx + rnd(-1, 1), rnd(4, 9), wz + rnd(-1, 1), rnd(4.5, 8), 6, 30, COL.smoke0, COL.smoke1, 0.3);
      }
    }
    for (const b of this.bodies) {
      if (b.fireSize === 0 || (b.mesh && !b.mesh.visible)) continue;
      if (b.isFrag && this.t > b.burnEnd) continue;
      const moving = !b.sleep;
      const fs = b.fireSize * (b.isFrag ? 1 : burn);
      b.accF += fs * (moving ? 70 : 50) * dt * (0.5 + b.rad / 14);
      b.accS += fs * 13 * dt * (0.5 + b.rad / 14);
      const rr = Math.min(b.rad * 0.5, 10);
      const vx = b.v.x * 0.3, vy = b.v.y * 0.3, vz = b.v.z * 0.3;
      while (b.accF >= 1) {
        b.accF -= 1;
        F.fire.emit(b.p.x + rnd(-rr, rr), b.p.y + rnd(-rr * 0.3, rr * 0.5), b.p.z + rnd(-rr, rr),
          vx + rnd(-1.5, 1.5), vy + rnd(3, 9), vz + rnd(-1.5, 1.5),
          rnd(0.6, 1.4), 2.5 + rr * 0.3, 6 + rr * 0.8, COL.fire0, COL.fire1, 0.45);
      }
      while (b.accS >= 1) {
        b.accS -= 1;
        F.smoke.emit(b.p.x + rnd(-rr, rr), b.p.y + rr * 0.4, b.p.z + rnd(-rr, rr),
          vx * 0.5 + rnd(-1, 1) + wx, vy * 0.3 + rnd(4, 9), vz * 0.5 + rnd(-1, 1) + wz,
          rnd(4.5, 8), 4 + rr * 0.4, 14 + rr * 1.8, COL.smoke0, COL.smoke1, 0.3);
      }
    }
  }

  stepBody(b, h) {
    if (b.sleep) return;
    const F = this.FX;
    b.cool -= h;
    b.v.y -= G * h;
    b.v.multiplyScalar(1 - (b.drag || 0.04) * h);
    b.p.addScaledVector(b.v, h);
    const wl = b.w.length();
    if (wl > 1e-5) { _ax.copy(b.w).multiplyScalar(1 / wl); _dq.setFromAxisAngle(_ax, wl * h); b.q.premultiply(_dq).normalize(); }
    // water: heavy parts sink slowly to the sea bed, light fragments float; fires go out
    const th0 = terrainHeight(b.p.x, b.p.z);
    if (th0 < WATER_Y - 0.3 && b.p.y - b.rad * 0.25 < WATER_Y) {
      if (!b.wet) { b.wet = true; b.wetT = 0; this.splash(b); }
      b.wetT += h;
      const floats = b.isFrag && b.m < 70;
      b.v.multiplyScalar(1 - 2.6 * h); b.w.multiplyScalar(1 - 2.2 * h);
      b.v.y += floats ? (G + (WATER_Y - b.p.y) * 6) * h : G * 0.86 * h;
      b.fireSize *= 1 - 1.2 * h; if (b.fireSize < 0.03) b.fireSize = 0;
      if (floats && b.wetT > 5) { b.sleep = true; return; }
    }
    if (this.hitBuildings(b, h)) {
      if (b.v.lengthSq() < 0.3 && b.w.lengthSq() < 0.08) { b.rest += h; if (b.rest > 0.6) { b.sleep = true; b.v.set(0, 0, 0); b.w.set(0, 0, 0); } }
      return;
    }
    if (b.p.y - b.rad > th0 + 1) { b.rest = 0; return; }   // well above ground: no contact tests
    let maxPen = 0, contact = false, sliding = 0;
    for (const pl of b.pts) {
      _pw.copy(pl).applyQuaternion(b.q).add(b.p);
      const gh = terrainHeight(_pw.x, _pw.z);
      const pen = gh - _pw.y;
      if (pen <= 0) continue;
      contact = true; if (pen > maxPen) maxPen = pen;
      _r.copy(_pw).sub(b.p);
      _vp.crossVectors(b.w, _r).add(b.v);
      if (_vp.y < 0) {
        _rxn.set(-_r.z, 0, _r.x);
        _t3.copy(_rxn).multiplyScalar(b.invI).cross(_r);
        const denom = b.invM + _t3.y;
        const vn = -_vp.y;
        const e = b.isFrag ? 0.3 : (vn > 12 ? 0.22 : 0.08);
        const j = (1 + e) * vn / denom;
        b.v.y += j * b.invM;
        b.w.addScaledVector(_rxn, j * b.invI);
        const vt = Math.hypot(_vp.x, _vp.z);
        if (vt > 0.01) {
          const jt = Math.min(0.55 * j, vt / (b.invM + b.invI * _r.lengthSq() * 0.6));
          const dx = -_vp.x / vt, dz = -_vp.z / vt;
          b.v.x += dx * jt * b.invM; b.v.z += dz * jt * b.invM;
          b.w.x += b.invI * _r.y * dz * jt; b.w.y += b.invI * (_r.z * dx - _r.x * dz) * jt; b.w.z -= b.invI * _r.y * dx * jt;
          if (vt > sliding) sliding = vt;
        }
        if (vn > 6 && b.cool <= 0) { b.cool = b.isFrag ? 0.4 : 0.2; this.impact(b, _pw, vn); }
      }
    }
    if (contact) {
      b.p.y += maxPen * 0.9;
      b.w.multiplyScalar(1 - (b.isFrag ? 2.2 : 1.4) * h);
      const fr = b.isFrag ? 1.2 : 0.3;
      b.v.x *= 1 - fr * h; b.v.z *= 1 - fr * h;
      if (!b.isFrag && sliding > 6 && Math.random() < 0.25) {
        F.sparks.emit(_pw.x, _pw.y + 0.3, _pw.z, rnd(-4, 4), rnd(2, 9), rnd(-4, 4), rnd(0.3, 0.9), 0.5, 0.15, COL.spark0, COL.spark1, 1);
        if (Math.random() < 0.4) F.smoke.emit(_pw.x, _pw.y + 0.5, _pw.z, rnd(-2, 2), rnd(1, 4), rnd(-2, 2), rnd(1.5, 3), 2.5, 9, COL.dust0, COL.dust1, 0.4);
      }
      if (b.v.lengthSq() < 0.3 && b.w.lengthSq() < 0.08) { b.rest += h; if (b.rest > (b.isFrag ? 0.4 : 0.7)) { b.sleep = true; b.v.set(0, 0, 0); b.w.set(0, 0, 0); } } else b.rest = 0;
    } else b.rest = 0;
  }

  impact(b, pos, vn) {
    const F = this.FX;
    if (b.isFrag) {
      if (Math.random() < 0.5) F.smoke.emit(pos.x, pos.y + 0.3, pos.z, rnd(-2, 2), rnd(1, 3), rnd(-2, 2), rnd(1.2, 2.5), 1.2, 5, COL.dust0, COL.dust1, 0.35);
      if (Math.random() < 0.3) F.sparks.emit(pos.x, pos.y + 0.2, pos.z, rnd(-4, 4), rnd(2, 8), rnd(-4, 4), rnd(0.3, 0.8), 0.4, 0.15, COL.spark0, COL.spark1, 1);
      if (vn > 12 && Math.random() < 0.25) Sound.thump(vn * 0.3, this.dist(pos));
      return;
    }
    const n = Math.min(14, 3 + Math.floor(vn));
    for (let i = 0; i < n; i++) {
      F.smoke.emit(pos.x + rnd(-2, 2), pos.y + 0.5, pos.z + rnd(-2, 2), rnd(-5, 5), rnd(1, 6), rnd(-5, 5), rnd(2, 4.5), 3, 14 + vn * 0.5, COL.dust0, COL.dust1, 0.5);
      F.sparks.emit(pos.x, pos.y + 0.3, pos.z, rnd(-8, 8), rnd(3, 14), rnd(-8, 8), rnd(0.5, 1.4), 0.6, 0.2, COL.spark0, COL.spark1, 1);
    }
    Sound.thump(vn, this.dist(pos));
    if (b.part.fuel && !b.boomed && vn > 9 && this.speed > 18) { b.boomed = true; this.boom(pos, 0.5 + Math.min(1.2, vn / 30)); }
    if (vn > 10) this.scorch(pos.x, pos.z, 6 + b.rad * 0.8);
    if (vn > 12) this.shed(pos, b.v, Math.min(34, Math.round(vn * 0.9)), vn * 0.4);
  }

  dispose() {
    for (const s of this.scorches) { this.scene.remove(s.mesh); s.mesh.geometry.dispose(); s.mesh.material.dispose(); }
    this.scorches = [];
    for (const f of this.frags) this.scene.remove(f.mesh);
    this.frags = [];
    this.FX.light.intensity = 0;
  }
}
Wreck.listener = null;
