'use strict';
// Other aircraft and vehicles: parked at the gates, taxiing, and flying kinematic routes.
// Collisions with the player (or each other's wreckage) turn both aircraft into burning debris.

const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const MAP_NAMES = { a330: 'A330', cargo: 'NC-4', b747: 'B747', b737: 'B737', atr72: 'ATR72', falcon: 'F900' };

class Traffic {
  constructor(scene, namor, alg, colliders) {
    this.scene = scene; this.namor = namor; this.alg = alg; this.colliders = colliders;
    this.planes = []; this.vehicles = []; this.wrecks = []; this.taxi = null; this.time = 0;
    const q = new THREE.Quaternion();
    // ---- parked aircraft at Namor
    const parkAt = (af, id, lx, lz, yaw) => this.addPlane(af, id, 'gate', lx, lz, yaw);
    const gTypes = ['b737', 'a330', 'atr72'];
    namor.gates.forEach((g, i) => { const cfg = this.cfgOf(gTypes[i]); parkAt(namor, gTypes[i], g.noseX - cfg.len / 2, g.z, -Math.PI / 2); });
    parkAt(namor, 'b747', 357 - 76.3 / 2, 312, -Math.PI / 2);
    parkAt(namor, 'falcon', 232, 40, 0);
    // ---- parked aircraft at Alg
    alg.gates.forEach((g, i) => { const t = ['atr72', 'b737'][i % 2]; parkAt(alg, t, g.noseX - this.cfgOf(t).len / 2, g.z, -Math.PI / 2); });
    // ---- ground vehicles at the Namor gates
    this.populateGates(namor);
    this.populateGates(alg);
    // ---- baggage trains + bus on the apron
    this.addTrain(namor, [[272, 40], [346, 30]], 6.5); this.addTrain(namor, [[300, 120], [345, 150]], 5.5); this.addTrain(namor, [[285, 230], [346, 214]], 6);
    this.addBus(namor, [[250, 280], [250, 60], [330, 60]]);
    // ---- airborne traffic
    const hi = 3750;
    this.addAir('atr72', [[-2000, -2800], [2200, -2800], [2200, 6000], [-2000, 6000]], 700, 95);
    this.addAir('falcon', [[-4500, -2200], [3600, -3500], [4300, 1800], [-3200, 2700]], 1700, 140);
    this.addAir('b737', [[1500, -6500], [ALG.x - 2500, ALG.z + 3500], [ALG.x + 3000, ALG.z - 2500], [ALG.x + 800, ALG.z + 5500], [2500, -4200]], hi, 190);
    this.addAir('a330', [[-8000, -6000], [9000, -9500], [10500, 3000], [-6500, 6500]], 4400, 215);
    this.addAir('b747', [[-9000, 9000], [9000, 9500], [9000, 16000], [-9000, 16000]], 1800, 160);
    this.addAir('falcon', [[2500, -9500], [-1500, 9000], [3000, 5000], [5000, -8000]], 3900, 205);
    this.resetTaxi();
  }

  cfgOf(id) { return { a330: AIRCRAFT.a330, cargo: AIRCRAFT.cargo, b747: AIRCRAFT.b747, b737: AI_TYPES.b737, atr72: AI_TYPES.atr72, falcon: AI_TYPES.falcon }[id]; }

  addPlane(af, id, kind, lx, lz, yaw) {
    const m = buildAircraftModel(id), cfg = this.cfgOf(id);
    this.scene.add(m.root);
    const p = { id, kind, model: m, cfg, dead: false, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), vel: new THREE.Vector3(), w: new THREE.Vector3(), yaw, af, name: MAP_NAMES[id] };
    p.pos.copy(af.W(lx, m.rideH, lz));
    p.quat.setFromEuler(new THREE.Euler(0, yaw, 0));
    p.home = { pos: p.pos.clone(), quat: p.quat.clone() };
    m.root.position.copy(p.pos); m.root.quaternion.copy(p.quat); m.setGear(1);
    this.planes.push(p);
    // collision boxes so the player can fly into parked aircraft
    return p;
  }

  populateGates(af) {
    const add = (kind, lx, lz, yaw) => {
      const v = makeVehicle(kind); v.position.copy(af.W(lx, 0, lz)); v.rotation.y = yaw; this.scene.add(v);
      addCollider(this.colliders, af.O.x + lx - 2.2, af.O.x + lx + 2.2, af.O.z + lz - 2.2, af.O.z + lz + 2.2, af.O.y, af.O.y + 3.5, 'a ground vehicle');
      return v;
    };
    af.gates.forEach((g, i) => {
      const pl = this.planes.find(p => p.af === af && Math.abs(p.pos.z - (af.O.z + g.z)) < 3 && p.kind === 'gate');
      if (!pl) return;
      const len = pl.cfg.len, R = Math.max(2.2, len * 0.05), xc = g.noseX - len / 2;
      add('gpu', g.noseX + 4, g.z + 3, Math.PI / 2);
      add('fuel', xc + len * 0.1, g.z + pl.cfg.span * 0.33 + 3, -Math.PI / 2);
      add('catering', g.noseX - len * 0.78, g.z + R + 3.2, 0);
      add('beltLoader', g.noseX - len * 0.5, g.z + R + 4.2, Math.PI);
    });
    if (af === this.namor) {   // remote stand: 747 + stairs, tug, fire truck standing by
      add('stairs', 357 - 76.3 * 0.1, 312 - 4.5, 0); add('beltLoader', 357 - 76.3 * 0.55, 312 + 7, Math.PI); add('fuel', 357 - 76.3 * 0.4, 312 + 22, -Math.PI / 2);
      add('tug', 357 + 6, 312, Math.PI / 2); add('fire', 214, 150, 0);
    }
  }

  addTrain(af, pts, speed) {
    const g = new THREE.Group(), t = makeVehicle('bagTractor'); g.add(t);
    for (let i = 0; i < 3; i++) { const c = makeVehicle('bagCart'); c.position.z = 3.6 + i * 4.1; g.add(c); }
    this.scene.add(g);
    this.vehicles.push({ g, af, pts, speed, idx: 1, x: pts[0][0], z: pts[0][1], hdg: 0, wait: 0 });
  }
  addBus(af, pts) {
    const g = makeVehicle('bus'); this.scene.add(g);
    this.vehicles.push({ g, af, pts, speed: 7, idx: 1, x: pts[0][0], z: pts[0][1], hdg: 0, wait: 0, loop: true });
  }

  addAir(id, wps, alt, speed) {
    const m = buildAircraftModel(id), cfg = this.cfgOf(id);
    this.scene.add(m.root); m.setGear(0);
    const p = { id, kind: 'air', model: m, cfg, dead: false, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), vel: new THREE.Vector3(), w: new THREE.Vector3(), name: MAP_NAMES[id], wps, alt, speed, wp: 0, psi: 0, bank: 0, pitch: 0 };
    p.start = () => {
      p.wp = (Math.random() * wps.length) | 0; const a = wps[p.wp], b = wps[(p.wp + 1) % wps.length], t = Math.random();
      p.pos.set(a[0] + (b[0] - a[0]) * t, alt, a[1] + (b[1] - a[1]) * t); p.wp = (p.wp + 1) % wps.length;
      p.psi = Math.atan2(b[0] - a[0], -(b[1] - a[1])); p.bank = 0; p.pitch = 0; p.dead = false;
    };
    p.start(); this.apply(p);
    this.planes.push(p);
  }

  resetTaxi() {
    if (this.taxi) { this.scene.remove(this.taxi.model.root); this.planes.splice(this.planes.indexOf(this.taxi), 1); }
    const id = ['atr72', 'b737', 'falcon'][(Math.random() * 3) | 0];
    const af = this.namor, hl = af.opt.rwLen / 2 - 250;
    const p = this.addPlane(af, id, 'taxi', 130, -hl * 0.4, 0);
    p.zA = -hl; p.zB = hl; p.dirS = Math.random() < 0.5 ? 1 : -1; p.psi = p.dirS > 0 ? Math.PI : 0; p.turn = 0; p.speedT = 9;
    p.pos.set(af.O.x + 130, af.O.y + p.model.rideH, af.O.z + (Math.random() * 2 - 1) * hl * 0.3);
    this.taxi = p; this.apply(p);
  }

  apply(p) {
    const m = p.model;
    if (p.kind === 'air') {
      const f = _tf.set(Math.sin(p.psi), 0, -Math.cos(p.psi));
      p.quat.setFromEuler(_te.set(p.pitch, -p.psi, -p.bank, 'YXZ'));
      p.vel.copy(f).multiplyScalar(p.speed * Math.cos(p.pitch)); p.vel.y = p.speed * Math.sin(p.pitch);
    } else if (p.kind === 'taxi') {
      p.quat.setFromEuler(_te.set(0, -p.psi, 0, 'YXZ'));
    }
    m.root.position.copy(p.pos); m.root.quaternion.copy(p.quat);
  }

  update(dt, camPos) {
    this.time += dt;
    const spin = (p, thr) => { for (const pr of p.model.props) pr.rotation.z += dt * (6 + 60 * thr); for (const f of p.model.fans) f.rotation.z += dt * (4 + 50 * thr); };
    for (const p of this.planes) {
      if (p.dead) continue;
      for (const b of p.model.blinkers) b.mesh.visible = ((this.time + b.phase) % b.period) < b.on;
      if (p.kind === 'air') {
        const wp = p.wps[p.wp], dx = wp[0] - p.pos.x, dz = wp[1] - p.pos.z;
        if (Math.hypot(dx, dz) < 2000) p.wp = (p.wp + 1) % p.wps.length;
        const err = wrap(Math.atan2(dx, -dz) - p.psi), wmax = 9.81 * Math.tan(0.42) / p.speed;
        const rate = Math.max(-wmax, Math.min(wmax, err * 0.6));
        p.psi += rate * dt; p.bank += (Math.atan(p.speed * rate / 9.81) - p.bank) * Math.min(1, dt * 1.5);
        // keep well above terrain ahead
        let alt = p.alt;
        for (const t of [10, 25, 45]) { const th = terrainHeight(p.pos.x + Math.sin(p.psi) * p.speed * t, p.pos.z - Math.cos(p.psi) * p.speed * t) + 400; if (th > alt) alt = th; }
        const vy = Math.max(-7, Math.min(8, (alt - p.pos.y) * 0.15));
        p.pitch += (Math.asin(vy / p.speed) - p.pitch) * Math.min(1, dt);
        p.pos.x += Math.sin(p.psi) * p.speed * dt; p.pos.z -= Math.cos(p.psi) * p.speed * dt; p.pos.y += vy * dt;
        this.apply(p); spin(p, 0.7);
      } else if (p.kind === 'taxi') {
        const af = p.af, tz = af.O.z + (p.dirS > 0 ? p.zB : p.zA), want = p.dirS > 0 ? Math.PI : 0;
        const err = wrap(want - p.psi);
        if (Math.abs(err) > 0.03) { p.psi += Math.sign(err) * Math.min(Math.abs(err), 0.28 * dt); spin(p, 0.15); }
        else {
          const dz = tz - p.pos.z; p.psi = want;
          if (Math.abs(dz) < 8) p.dirS = -p.dirS;
          else { const sp = Math.min(p.speedT, Math.abs(dz) * 0.6 + 2); p.pos.z += Math.sign(dz) * sp * dt; spin(p, 0.3); }
          p.speedNow = p.speedT;
        }
        p.vel.set(0, 0, p.dirS * p.speedT * 0.8);
        this.apply(p);
      } else spin(p, 0.0);
    }
    // ground vehicles
    for (const v of this.vehicles) {
      const a = v.pts[v.idx], ax = v.af.O.x + a[0], az = v.af.O.z + a[1];
      const px = v.af.O.x + v.x, pz = v.af.O.z + v.z, dx = ax - px, dz = az - pz, d = Math.hypot(dx, dz);
      if (v.wait > 0) { v.wait -= dt; continue; }
      if (d < 3) { v.idx = v.loop ? (v.idx + 1) % v.pts.length : (v.idx === 0 ? 1 : 0); v.wait = v.loop ? 0 : 6; continue; }
      const want = Math.atan2(-dx, -dz);     // model front is -Z
      let e = wrap(want - v.hdg); v.hdg += Math.sign(e) * Math.min(Math.abs(e), 1.2 * dt);
      const sp = Math.abs(e) > 0.6 ? v.speed * 0.3 : v.speed;
      v.x += -Math.sin(v.hdg) * sp * dt; v.z += -Math.cos(v.hdg) * sp * dt;
      v.g.position.set(v.af.O.x + v.x, v.af.O.y, v.af.O.z + v.z); v.g.rotation.y = v.hdg;
    }
    for (const w of this.wrecks) if (!w.replaying) w.update(dt);
  }

  // test player vs every other aircraft; returns the aircraft hit (or null)
  collide(P, cfg) {
    for (const p of this.planes) {
      if (p.dead) continue;
      const lim = (cfg.len + p.cfg.len) * 0.6;
      if (P.pos.distanceToSquared(p.pos) > lim * lim) continue;
      const rr = (cfg.colR + p.cfg.colR) * (cfg.colR + p.cfg.colR);
      for (const a of cfg.colPts) {
        _ca.copy(a).applyQuaternion(P.quat).add(P.pos);
        for (const b of p.cfg.colPts) { _cb.copy(b).applyQuaternion(p.quat).add(p.pos); if (_ca.distanceToSquared(_cb) < rr) return p; }
      }
    }
    return null;
  }
  crashPlane(p, FX) {
    if (p.dead) return;
    p.dead = true; p.model.root.updateMatrixWorld(true);
    const w = new Wreck(this.scene, FX, p.model, { pos: p.pos, quat: p.quat, vel: p.vel, w: p.w }, { inAir: p.kind === 'air' });
    this.wrecks.push(w); return w;
  }
  reset() {
    for (const w of this.wrecks) w.dispose();
    this.wrecks = [];
    for (const p of this.planes) {
      if (p === this.taxi) continue;
      p.model.reset();
      if (p.kind === 'air') { p.model.setGear(0); p.start(); this.apply(p); } else { p.dead = false; p.pos.copy(p.home.pos); p.quat.copy(p.home.quat); p.model.root.position.copy(p.pos); p.model.root.quaternion.copy(p.quat); p.model.setGear(1); }
      p.dead = false;
    }
    this.resetTaxi();
  }
  // data for the map
  markers() { return this.planes.map(p => ({ x: p.pos.x, z: p.pos.z, kind: p.kind, name: p.name, dead: p.dead, psi: p.psi, yaw: p.yaw })); }
}
const _tf = new THREE.Vector3(), _te = new THREE.Euler(), _ca = new THREE.Vector3(), _cb = new THREE.Vector3();
