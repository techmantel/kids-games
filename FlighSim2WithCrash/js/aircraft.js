'use strict';
// Aircraft configs + procedural 3D models. Nose points to -Z, right wing +X, up +Y.
// Every model is split into "parts" that can break off as rigid bodies in a crash.

const G = 9.81;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

function mat(color, o) {
  return new THREE.MeshPhongMaterial(Object.assign({ color: color, shininess: 45, specular: 0x333333 }, o || {}));
}
function Part(name, cx, cy, cz, mass, fuel) {
  const group = new THREE.Group();
  group.position.set(cx, cy, cz);
  return { name, group, cx, cy, cz, mass, fuel: !!fuel, pts: [], rad: 5 };
}
function put(part, obj, x, y, z) {
  obj.position.set(x - part.cx, y - part.cy, z - part.cz);
  part.group.add(obj);
  return obj;
}
function at(m, x, y, z) { m.position.set(x, y, z); return m; }
function ellip(rx, ry, rz, m, seg) {
  const me = new THREE.Mesh(new THREE.SphereGeometry(1, seg || 24, 14), m);
  me.scale.set(rx, ry, rz);
  return me;
}
function box(w, h, d, m) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m || mat(0x888888)); }
function strut(r0, r1, len, m) { return new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, len, 10), m); }
function wheel(r, w, m, hub) {
  const g = new THREE.CylinderGeometry(r, r, w, 18); g.rotateZ(Math.PI / 2);
  const me = new THREE.Mesh(g, m);
  if (hub) me.add(new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, w * 1.04, 12).rotateZ(Math.PI / 2), hub));
  return me;
}

// --- airfoil-lofted wing (right side; mirror with scale.x = -1). Origin = leading edge at the root.
function airfoilProfile(rt, camber) {
  const n = 12, top = [], bot = [];
  for (let i = 0; i <= n; i++) {
    const x = (1 + Math.cos(Math.PI * i / n)) / 2;
    const yt = 5 * rt * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x * x * x - 0.1036 * x * x * x * x);
    const yc = camber * Math.sin(Math.PI * Math.pow(x, 0.8));
    top.push([x, yc + yt]); bot.push([x, yc - yt]);
  }
  const prof = top.slice();
  for (let i = n - 1; i >= 0; i--) prof.push(bot[i]);
  return prof;
}
function loftWing(o, m, ta, tb, ns) {
  ta = ta || 0; tb = tb === undefined ? 1 : tb; ns = ns || 5;
  const verts = [], idx = [];
  let M = 0;
  for (let i = 0; i <= ns; i++) {
    const t = ta + (tb - ta) * i / ns;
    const c = o.c0 + (o.c1 - o.c0) * t;
    const rt = (o.t0 + (o.t1 - o.t0) * t) / c;
    const prof = airfoilProfile(rt, o.camber === undefined ? 0.02 : o.camber);
    const tw = (o.twist || 0) * t, cs = Math.cos(tw), sn = Math.sin(tw);
    const X = o.x0 + t * o.half, Y = t * o.dih, Z = t * o.sweep;
    M = prof.length;
    for (const [px, py] of prof) { const xa = px * c, ya = py * c; verts.push(X, Y + ya * cs - xa * sn, Z + xa * cs + ya * sn); }
  }
  for (let i = 0; i < ns; i++) for (let j = 0; j < M; j++) {
    const a = i * M + j, b = i * M + (j + 1) % M, c2 = (i + 1) * M + j, d = (i + 1) * M + (j + 1) % M;
    idx.push(a, c2, b, b, c2, d);
  }
  for (const ring of [0, ns]) {
    let cx = 0, cy = 0, cz = 0;
    for (let j = 0; j < M; j++) { cx += verts[(ring * M + j) * 3]; cy += verts[(ring * M + j) * 3 + 1]; cz += verts[(ring * M + j) * 3 + 2]; }
    const ci = verts.length / 3; verts.push(cx / M, cy / M, cz / M);
    for (let j = 0; j < M; j++) idx.push(ci, ring * M + j, ring * M + (j + 1) % M);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const mm = m.clone(); mm.side = THREE.DoubleSide;
  return new THREE.Mesh(g, mm);
}

// --- fuselage section lofted from a radius function fn(z) = {r, ry, yc}; optional vertex colours
function bodyGeo(fn, z0, z1, nz, nr, o) {
  o = o || {};
  const th0 = o.th0 || 0, th1 = o.th1 === undefined ? Math.PI * 2 : o.th1, sc = o.scale || 1;
  const pos = [], col = [], idx = [], row = nr + 1;
  for (let i = 0; i <= nz; i++) {
    const z = z0 + (z1 - z0) * i / nz, s = fn(z);
    for (let j = 0; j <= nr; j++) {
      const th = th0 + (th1 - th0) * j / nr, x = s.r * sc * Math.sin(th), y = s.yc + s.ry * sc * Math.cos(th);
      pos.push(x, y, z);
      if (o.color) { const c = o.color(z, x, y, s); col.push(c[0], c[1], c[2]); }
    }
  }
  for (let i = 0; i < nz; i++) for (let j = 0; j < nr; j++) { const a = i * row + j, b = a + 1, c = a + row, d = c + 1; idx.push(a, c, b, b, c, d); }
  if (th1 - th0 > 6.2) {
    for (const [i, z] of [[0, z0], [nz, z1]]) {
      const s = fn(z), ci = pos.length / 3;
      pos.push(0, s.yc, z); if (o.color) col.push(...o.color(z, 0, s.yc, s));
      for (let j = 0; j < nr; j++) idx.push(ci, i * row + j, i * row + j + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (o.color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function bodyMesh(fn, z0, z1, nz, nr, o, m) {
  const mm = m.clone(); mm.side = THREE.DoubleSide; if (o && o.color) mm.vertexColors = true;
  return new THREE.Mesh(bodyGeo(fn, z0, z1, nz, nr, o), mm);
}
function colorize(g, fn) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const k = fn(p.getX(i), p.getY(i), p.getZ(i)); c[i * 3] = k[0]; c[i * 3 + 1] = k[1]; c[i * 3 + 2] = k[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
}
function lathe(profile, seg) {
  const g = new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(p[0], p[1])), seg || 28);
  g.rotateX(Math.PI / 2); // lathe axis (y) -> +z
  return g;
}

function textTexture(text, w, h, color, font) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const x = cv.getContext('2d');
  x.fillStyle = color; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 4;
  return t;
}
function decal(tex, w, h) {
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
}
function fanTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const x = cv.getContext('2d');
  x.fillStyle = '#16181b'; x.fillRect(0, 0, 256, 256);
  x.translate(128, 128);
  for (let k = 0; k < 20; k++) {
    x.save(); x.rotate(k * Math.PI * 2 / 20);
    const g = x.createLinearGradient(0, 0, 120, 0); g.addColorStop(0, '#d5d9de'); g.addColorStop(1, '#7c838b');
    x.fillStyle = g; x.beginPath(); x.moveTo(14, -4); x.quadraticCurveTo(70, -34, 124, -10); x.lineTo(124, 6); x.quadraticCurveTo(70, -8, 14, 8); x.fill(); x.restore();
  }
  x.fillStyle = '#c9ced3'; x.beginPath(); x.arc(0, 0, 18, 0, 7); x.fill();
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 4; return t;
}
// instanced passenger windows following the fuselage surface
function windowRows(part, zs, fn, yRel, m) {
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.4, 0.3), m, zs.length * 2);
  const mm = new THREE.Matrix4(); let i = 0;
  for (const z of zs) {
    const s = fn(z), x = Math.sqrt(Math.max(0.01, s.r * s.r - yRel * yRel)) + 0.015;
    for (const sd of [-1, 1]) { mm.makeTranslation(sd * x - part.cx, s.yc + yRel - part.cy, z - part.cz); im.setMatrixAt(i++, mm); }
  }
  im.count = i; part.group.add(im);
}

function finishModel(id, cfg, root, parts, extra) {
  root.updateMatrixWorld(true);
  for (const p of parts) {
    const b = new THREE.Box3().setFromObject(p.group);
    const o = p.group.position;
    p.pts = [];
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z])
      p.pts.push(new THREE.Vector3(x - o.x, y - o.y, z - o.z));
    p.rad = Math.max(1.5, b.getSize(new THREE.Vector3()).length() / 2);
  }
  const model = Object.assign({ id, cfg, root, parts, gearGroups: [], props: [], fans: [], blinkers: [] }, extra);
  model.setGear = function (pos) {
    for (const g of model.gearGroups) { g.scale.y = Math.max(0.001, pos); g.visible = pos > 0.03; }
  };
  model.reset = function () {
    for (const p of parts) {
      root.add(p.group);
      p.group.position.set(p.cx, p.cy, p.cz);
      p.group.quaternion.set(0, 0, 0, 1);
    }
    root.visible = true;
    model.setGear(1);
  };
  return model;
}

// =================================================================================================
// Airbus A330-300, Finnair livery
// =================================================================================================
const A330_R = 2.8;
function a330Fn(z) {
  let r = A330_R, yc = 0;
  if (z < -19) {
    const u = Math.max(0, (z + 29) / 10);
    r = A330_R * Math.pow(Math.max(0, 1 - Math.pow(1 - u, 2.3)), 0.55);
    yc = -0.45 * Math.pow(1 - u, 1.6);
  } else if (z > 12) {
    const u = (z - 12) / 17;
    r = A330_R * (1 - 0.84 * Math.pow(u, 1.5)); yc = 2.0 * u * u;
  }
  return { r, ry: r, yc };
}
function a330Color(z, x, y, s) {
  if (z < -27.7) return [0.3, 0.32, 0.35];
  if (y - s.yc < -0.62 * s.ry) return [0.74, 0.76, 0.79];
  return [0.96, 0.97, 0.98];
}

function buildA330() {
  const cfg = AIRCRAFT.a330;
  const root = new THREE.Group();
  const white = mat(0xf3f5f7), blue = mat(0x0b2e74), dark = mat(0x0b0d10, { shininess: 120 }), grey = mat(0xa6abb2), steel = mat(0x80868d), tyre = mat(0x17181a, { shininess: 5 }), hub = mat(0xb5bac0);
  const body = mat(0xffffff);
  const nose = Part('nose', 0, 0, -18, 14000);
  const mid = Part('mid', 0, 0, 1, 52000, true);
  const aft = Part('aft', 0, 0, 19.5, 16000);
  const wRi = Part('wingRi', 11, -0.8, 1.5, 17000, true), wRo = Part('wingRo', 23, 0.4, 8.5, 7000, true);
  const wLi = Part('wingLi', -11, -0.8, 1.5, 17000, true), wLo = Part('wingLo', -23, 0.4, 8.5, 7000, true);
  const engL = Part('engL', -11, -2.8, -3.76, 6500), engR = Part('engR', 11, -2.8, -3.76, 6500);
  const parts = [nose, mid, aft, wRi, wRo, wLi, wLo, engL, engR];
  for (const p of parts) root.add(p.group);

  // fuselage sections (meshes are built in plane coordinates, so offset them back by the part centre)
  const at0 = (part, mesh) => { mesh.position.set(-part.cx, -part.cy, -part.cz); part.group.add(mesh); return mesh; };
  at0(nose, bodyMesh(a330Fn, -29, -8, 20, 36, { color: a330Color }, body));
  at0(mid, bodyMesh(a330Fn, -8, 10, 6, 36, { color: a330Color }, body));
  at0(aft, bodyMesh(a330Fn, 10, 29, 14, 36, { color: a330Color }, body));
  put(mid, ellip(2.55, 0.78, 8.8, grey), 0, -2.25, 2);
  // cockpit glazing
  for (const [t0, t1] of [[-0.66, -0.22], [-0.17, 0.17], [0.22, 0.66]]) at0(nose, new THREE.Mesh(bodyGeo(a330Fn, -26.6, -24.5, 3, 4, { th0: t0, th1: t1, scale: 1.008 }), dark));
  for (const sd of [-1, 1]) at0(nose, new THREE.Mesh(bodyGeo(a330Fn, -24.6, -23.3, 3, 3, { th0: sd * 0.95, th1: sd * 1.2, scale: 1.008 }), dark));
  // passenger windows + doors
  const wz = []; for (let z = -21; z <= 16; z += 1.12) wz.push(z);
  windowRows(nose, wz.filter(z => z < -8), a330Fn, 0.75, windowMat());
  windowRows(mid, wz.filter(z => z >= -8 && z <= 10), a330Fn, 0.75, windowMat());
  windowRows(aft, wz.filter(z => z > 10), a330Fn, 0.75, windowMat());
  for (const [part, z] of [[nose, -17.5], [mid, -4.5], [mid, 5.5], [aft, 12.2]]) for (const sd of [-1, 1]) {
    const s = a330Fn(z); put(part, box(0.07, 2.0, 1.15, mat(0x1d2024)), sd * (Math.sqrt(s.r * s.r - 0.09) + 0.01), s.yc + 0.3, z);
  }
  // livery
  const fin = textTexture('FINNAIR', 1024, 200, '#0b2e74', 'bold 170px "Segoe UI", Arial, sans-serif');
  for (const sd of [1, -1]) { const d = decal(fin, 13, 2.5); d.rotation.y = sd * Math.PI / 2; put(mid, d, sd * 2.83, 1.55, -3); }
  put(mid, box(0.1, 0.5, 0.7, grey), 0, 2.95, -2); put(mid, box(0.1, 0.4, 0.5, grey), 0, 2.9, 6);
  const beaconT = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 })); put(mid, beaconT, 0, 2.95, 4);
  const beaconB = beaconT.clone(); put(mid, beaconB, 0, -3.0, 4); beaconT.add(glowSprite(0xff2a2a, 3.2)); beaconB.add(glowSprite(0xff2a2a, 3.2));

  // wings (airfoil lofted), split inner/outer
  const wingO = { x0: 2.4, half: 30, c0: 10.8, c1: 3.0, sweep: 15, t0: 1.5, t1: 0.38, dih: 2.4, twist: -0.05, camber: 0.022 };
  const SPLIT = 0.45;
  for (const [pi, po, s] of [[wRi, wRo, 1], [wLi, wLo, -1]]) {
    const a = loftWing(wingO, white, 0, SPLIT, 4); a.scale.x = s; put(pi, a, 0, -1.3, -5);
    const b = loftWing(wingO, white, SPLIT, 1, 4); b.scale.x = s; put(po, b, 0, -1.3, -5);
    for (const [t, part] of [[0.2, pi], [0.38, pi], [0.55, po], [0.78, po]]) {   // flap-track fairings
      const c = wingO.c0 + (wingO.c1 - wingO.c0) * t, th = wingO.t0 + (wingO.t1 - wingO.t0) * t;
      put(part, ellip(0.2, 0.2, 1.7, white, 10), s * (wingO.x0 + wingO.half * t), -1.3 + wingO.dih * t - th * 0.5 - 0.1, -5 + wingO.sweep * t + c * 0.92);
    }
    const wg = new THREE.Group(); wg.scale.x = s;                                  // wingtip fence
    const wl = loftWing({ x0: 0, half: 2.7, c0: 2.7, c1: 1.2, sweep: 2.0, t0: 0.22, t1: 0.1, dih: 0, camber: 0 }, white, 0, 1, 2); wl.rotation.z = 1.4; wg.add(wl);
    put(po, wg, s * (wingO.x0 + wingO.half), -1.3 + wingO.dih + 0.05, -5 + wingO.sweep + 0.3);
    const ml = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), new THREE.MeshBasicMaterial({ color: s > 0 ? 0x22ff55 : 0xff2222 }));
    put(po, ml, s * (wingO.x0 + wingO.half + 0.2), -1.3 + wingO.dih + 0.3, -5 + wingO.sweep + 1.0); ml.add(glowSprite(s > 0 ? 0x22ff55 : 0xff3030, 3.4));
  }

  // wing panel lines: inboard / outboard flaps, aileron, spoiler row; overwing exits
  {
    const lm = mat(0x59616b);
    for (const [pi, po, s] of [[wRi, wRo, 1], [wLi, wLo, -1]]) {
      const line = (part, t0, t1, cf, thick) => {
        const tm = (t0 + t1) / 2, c = wingO.c0 + (wingO.c1 - wingO.c0) * tm, th = wingO.t0 + (wingO.t1 - wingO.t0) * tm;
        const len = (t1 - t0) * wingO.half / Math.cos(0.45);
        const yTop = -1.3 + wingO.dih * tm + 0.3 * th + 0.022 * c * 0.9 * (1 - cf * 0.35);
        const b = box(len, 0.03, thick || 0.07, lm);
        b.rotation.y = s * Math.atan(wingO.sweep / wingO.half) * 0.0 + s * -0.22;
        put(part, b, s * (wingO.x0 + wingO.half * tm), yTop + 0.02, -5 + wingO.sweep * tm + c * cf);
      };
      line(pi, 0.06, 0.45, 0.7); line(po, 0.47, 0.9, 0.74); line(po, 0.9, 0.99, 0.8);
      line(pi, 0.06, 0.45, 0.52); line(po, 0.47, 0.9, 0.55);
    }
    for (const sd of [-1, 1]) for (const z of [-0.8, 3.6]) { const sx = a330Fn(z); put(mid, box(0.07, 1.0, 0.7, mat(0x1d2024)), sd * (sx.r + 0.01), 0.35, z); }
  }

  // tail
  const fm = loftWing({ x0: 0, half: 10.5, c0: 11, c1: 4.6, sweep: 6.6, t0: 0.75, t1: 0.3, dih: 0, camber: 0 }, blue, 0, 1, 4);
  fm.rotation.z = Math.PI / 2; put(aft, fm, 0, 2.1, 14);
  put(aft, ellip(0.28, 0.85, 4.2, blue, 10), 0, 3.3, 15.2);
  // tail emblem: white circular mark with three swept "wing" blades, as on the Finnair fin
  const sn = canvasTex(512, 512, (x) => {
    x.clearRect(0, 0, 512, 512); x.translate(256, 256);
    x.fillStyle = '#fff';
    for (let i = 0; i < 3; i++) {
      x.save(); x.rotate(i * Math.PI * 2 / 3);
      x.beginPath(); x.moveTo(-22, -40); x.bezierCurveTo(-30, -150, 20, -215, 120, -232); x.bezierCurveTo(70, -190, 44, -120, 40, -40); x.closePath(); x.fill(); x.restore();
    }
    x.beginPath(); x.arc(0, 0, 34, 0, Math.PI * 2); x.fill();
    x.strokeStyle = '#fff'; x.lineWidth = 9; x.beginPath(); x.arc(0, 0, 238, 0, Math.PI * 2); x.stroke();
  });
  for (const sd of [1, -1]) { const d = decal(sn, 7.4, 7.4); d.rotation.y = sd * Math.PI / 2; put(aft, d, sd * 0.42, 7.4, 21.4); }
  const fw = textTexture('FINNAIR', 512, 120, '#ffffff', 'bold 96px "Segoe UI", Arial, sans-serif');
  for (const sd of [1, -1]) { const d = decal(fw, 7.0, 1.6); d.rotation.y = sd * Math.PI / 2; d.rotation.z = -sd * 0.0; put(aft, d, sd * 0.42, 3.6, 22.6); }
  // rudder / elevator hinge lines
  const lineM = mat(0x2a3a5a);
  for (const sd of [1, -1]) {
    put(aft, box(0.04, 8.2, 0.06, lineM), sd * 0.4, 6.9, 22.2 + 3.3);
    const ln = box(10.0, 0.03, 0.05, mat(0x9aa2ac)); ln.rotation.y = -0.4 * sd; put(aft, ln, sd * 6.2, 1.15 + 0.5, 23.6);
  }
  const stab = { x0: 0.9, half: 11, c0: 6.6, c1: 2.3, sweep: 5.9, t0: 0.55, t1: 0.2, dih: 0.9, camber: 0 };
  for (const sd of [1, -1]) { const m = loftWing(stab, white, 0, 1, 4); m.scale.x = sd; put(aft, m, 0, 0.9, 19.5); }
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  put(aft, strobe, 0, 12.7, 26.5); strobe.add(glowSprite(0xffffff, 4));
  put(aft, ellip(0.5, 0.5, 0.9, steel, 10), 0, 0.5, 29);

  // engines: nacelle with blue intake lip, grey core cowl and spinning fan
  const fanTex = fanTexture(), fans = [];
  const prof = [[0.98, -1.5], [1.02, -2.1], [1.06, -2.5], [1.22, -2.64], [1.34, -2.3], [1.42, -1.6], [1.43, -0.4], [1.25, 0.9], [1.02, 1.8], [0.9, 1.95], [0.82, 2.2], [0.6, 2.9], [0.22, 3.5], [0.0, 3.6]];
  const nac = lathe(prof, 30);
  colorize(nac, (x, y, z) => z < -2.45 ? [0.04, 0.2, 0.55] : z > 1.9 ? [0.5, 0.53, 0.57] : [0.95, 0.96, 0.97]);
  const nacMat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, side: THREE.DoubleSide, specular: 0x444444 });
  for (const [part, s] of [[engL, -1], [engR, 1]]) {
    const ex = s * 11, ey = -2.8, ez = -3.76;
    put(part, new THREE.Mesh(nac, nacMat), ex, ey, ez);
    const fg = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.0, 32), new THREE.MeshBasicMaterial({ map: fanTex, side: THREE.DoubleSide }));
    disc.rotation.y = Math.PI; fg.add(disc);
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.75, 14).rotateX(-Math.PI / 2), mat(0xe8eaed)); sp.position.z = -0.35; fg.add(sp);
    put(part, fg, ex, ey, ez - 1.5); fans.push(fg);
    put(part, box(0.42, 1.4, 4.8, white), ex, ey + 1.6, ez + 0.9);
  }

  // landing gear
  const nGear = new THREE.Group();
  nGear.add(at(strut(0.14, 0.14, 2.3, steel), 0, -1.15, 0));
  nGear.add(at(box(0.07, 1.0, 0.3, steel), 0, -0.9, 0.35));
  for (const sx of [-0.35, 0.35]) { const w = wheel(0.45, 0.28, tyre, hub); w.position.set(sx, -2.35, 0); nGear.add(w); }
  put(nose, nGear, 0, -2.0, -21);
  const mGears = [];
  for (const sx of [-5.3, 5.3]) {
    const g = new THREE.Group();
    g.add(at(strut(0.2, 0.17, 2.4, steel), 0, -1.2, 0));
    g.add(at(box(0.12, 1.6, 0.12, steel), sx > 0 ? -0.45 : 0.45, -1.0, -0.35));
    g.add(at(box(0.5, 0.3, 3.4, steel), 0, -2.35, 0));
    for (const dx of [-0.34, 0.34]) for (const dz of [-1.15, 1.15]) { const w = wheel(0.55, 0.38, tyre, hub); w.position.set(dx, -2.35, dz); g.add(w); }
    put(mid, g, sx, -1.9, 2);
    mGears.push(g);
  }

  const model = finishModel('a330', cfg, root, parts, {});
  model.gearGroups.push(nGear, ...mGears);
  model.fans = fans;
  model.blinkers.push({ mesh: strobe, period: 1.2, on: 0.1, phase: 0 }, { mesh: beaconT, period: 1.0, on: 0.12, phase: 0.3 }, { mesh: beaconB, period: 1.0, on: 0.12, phase: 0.3 });
  return model;
}

// =================================================================================================
// Namor NC-4 cargo hauler: four turboprops, high wing, T-tail
// =================================================================================================
const CG_R = 3.35;
function cargoFn(z) {
  let r = CG_R, ry = 3.4, yc = 0;
  if (z < -13) {
    const u = Math.max(0, (z + 19.5) / 6.5), k = Math.pow(Math.max(0, 1 - Math.pow(1 - u, 2.0)), 0.55);
    r = CG_R * k; ry = 3.4 * k; yc = -0.3 * (1 - u);
  } else if (z > 16) {
    const u = (z - 16) / 17, k = 1 - 0.7 * Math.pow(u, 1.4);
    r = CG_R * k; ry = 3.4 * k; yc = 3.2 * Math.pow(u, 1.7);
  }
  return { r, ry, yc };
}
function cargoColor(z, x, y, s) {
  if (z < -19.0) return [0.3, 0.32, 0.35];
  if (y - s.yc < -0.4 * s.ry) return [0.42, 0.47, 0.52];
  return [0.82, 0.84, 0.87];
}

function buildCargo() {
  const cfg = AIRCRAFT.cargo;
  const root = new THREE.Group();
  const hull = mat(0xcdd1d6), orange = mat(0xe8731a), teal = mat(0x0f4c5c), dark = mat(0x0b0d10, { shininess: 120 }), steel = mat(0x737980), tyre = mat(0x17181a, { shininess: 5 }), hub = mat(0xb5bac0), belly = mat(0x6b7782);
  const body = mat(0xffffff);
  const nose = Part('nose', 0, 0, -13, 12000);
  const mid = Part('mid', 0, 0, 4, 38000, true);
  const aft = Part('aft', 0, 0, 24, 14000);
  const wRi = Part('wingRi', 9, 3.2, -1, 8000, true), wRo = Part('wingRo', 21, 2.8, 3, 6000, true);
  const wLi = Part('wingLi', -9, 3.2, -1, 8000, true), wLo = Part('wingLo', -21, 2.8, 3, 6000, true);
  const eng = [Part('eng1', -15.5, 2.1, -8.5, 3200), Part('eng2', -7, 2.1, -8.5, 3200), Part('eng3', 7, 2.1, -8.5, 3200), Part('eng4', 15.5, 2.1, -8.5, 3200)];
  const parts = [nose, mid, aft, wRi, wRo, wLi, wLo, ...eng];
  for (const p of parts) root.add(p.group);
  const at0 = (part, mesh) => { mesh.position.set(-part.cx, -part.cy, -part.cz); part.group.add(mesh); return mesh; };

  at0(nose, bodyMesh(cargoFn, -19.5, -7, 14, 28, { color: cargoColor }, body));
  at0(mid, bodyMesh(cargoFn, -7, 15, 6, 28, { color: cargoColor }, body));
  at0(aft, bodyMesh(cargoFn, 15, 33, 14, 28, { color: cargoColor }, body));
  for (const [t0, t1] of [[-0.75, -0.25], [-0.2, 0.2], [0.25, 0.75]]) at0(nose, new THREE.Mesh(bodyGeo(cargoFn, -18.3, -16.2, 3, 4, { th0: t0, th1: t1, scale: 1.008 }), dark));
  for (const sd of [-1, 1]) at0(nose, new THREE.Mesh(bodyGeo(cargoFn, -16.4, -14.8, 3, 3, { th0: sd * 1.0, th1: sd * 1.25, scale: 1.008 }), dark));
  const lt = textTexture('NAMOR AIR CARGO', 1024, 160, '#0f4c5c', 'bold 120px "Segoe UI", Arial, sans-serif');
  for (const sd of [1, -1]) {
    const d = decal(lt, 15, 2.3); d.rotation.y = sd * Math.PI / 2; put(mid, d, sd * 3.38, 1.1, 1);
    put(mid, box(0.06, 0.45, 22, orange), sd * 3.33, -0.4, 3);
    put(mid, box(0.07, 2.6, 3.2, mat(0x2a2e33)), sd * 3.3, 0.2, 9.5);
    put(nose, box(0.07, 2.2, 1.2, mat(0x2a2e33)), sd * 3.0, 0.4, -9);
  }
  put(mid, box(0.3, 0.3, 0.6, steel), 0, 3.5, -4); put(mid, ellip(1.6, 0.35, 6, hull, 12), 0, 3.35, 3);
  const beaconT = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 })); put(mid, beaconT, 0, 3.7, 8);

  // high wing
  const wingO = { x0: 2.8, half: 27, c0: 8.8, c1: 4.4, sweep: 4, t0: 1.5, t1: 0.5, dih: -0.9, twist: -0.04, camber: 0.025 };
  const SPLIT = 0.45;
  for (const [pi, po, s] of [[wRi, wRo, 1], [wLi, wLo, -1]]) {
    const a = loftWing(wingO, hull, 0, SPLIT, 4); a.scale.x = s; put(pi, a, 0, 3.4, -6);
    const b = loftWing(wingO, hull, SPLIT, 1, 4); b.scale.x = s; put(po, b, 0, 3.4, -6);
    const ml = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), new THREE.MeshBasicMaterial({ color: s > 0 ? 0x22ff55 : 0xff2222 }));
    put(po, ml, s * (wingO.x0 + wingO.half + 0.1), 3.4 + wingO.dih, -6 + wingO.sweep + 1.0);
  }
  // T-tail
  const fm = loftWing({ x0: 0, half: 9.5, c0: 9, c1: 4, sweep: 6, t0: 0.8, t1: 0.3, dih: 0, camber: 0 }, teal, 0, 1, 4);
  fm.rotation.z = Math.PI / 2; put(aft, fm, 0, 3.0, 22);
  const tp = { x0: 0.5, half: 9.5, c0: 5, c1: 2.5, sweep: 3, t0: 0.55, t1: 0.2, dih: 0, camber: 0 };
  for (const s of [1, -1]) { const m = loftWing(tp, hull, 0, 1, 3); m.scale.x = s; put(aft, m, 0, 12.5, 27.5); }
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  put(aft, strobe, 0, 13.0, 33.6);

  // turboprops
  const props = [];
  const prof = [[0.55, -3.0], [0.8, -2.6], [0.93, -1.6], [0.95, 0.4], [0.82, 1.9], [0.5, 2.9], [0.12, 3.4], [0.0, 3.5]];
  const nacG = lathe(prof, 20);
  colorize(nacG, (x, y, z) => z < -2.3 ? [0.9, 0.45, 0.1] : [0.55, 0.58, 0.62]);
  const nacM = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 40, side: THREE.DoubleSide });
  for (const part of eng) {
    const ex = part.cx;
    put(part, new THREE.Mesh(nacG, nacM), ex, 2.1, -7.9);
    put(part, box(0.5, 1.2, 4.6, hull), ex, 3.0, -7.2);
    put(part, new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.2, 14).rotateX(-Math.PI / 2), orange), ex, 2.1, -11.8);
    const pg = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const bl = loftWing({ x0: 0.35, half: 2.9, c0: 0.5, c1: 0.28, sweep: 0.1, t0: 0.07, t1: 0.04, dih: 0, twist: 0.6, camber: 0.01 }, dark, 0, 1, 2);
      const bg = new THREE.Group(); bg.add(bl); bg.rotation.z = i * Math.PI / 2; pg.add(bg);
    }
    pg.add(new THREE.Mesh(new THREE.CircleGeometry(3.25, 28), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false })));
    put(part, pg, ex, 2.1, -11.2);
    props.push(pg);
  }

  // sponson pods + gear
  const gears = [];
  for (const s of [-1, 1]) {
    put(mid, ellip(1.35, 1.5, 6.8, belly, 16), s * 3.5, -2.2, 3.5);
    const g = new THREE.Group();
    g.add(at(box(0.4, 1.6, 0.4, steel), 0, -0.8, 0));
    for (const dz of [-1.3, 0, 1.3]) for (const dx of [-0.42, 0.42]) { const w = wheel(0.9, 0.4, tyre, hub); w.position.set(dx, -1.65, dz); g.add(w); }
    put(mid, g, s * 3.8, -2.75, 3);
    gears.push(g);
  }
  const nGear = new THREE.Group();
  nGear.add(at(box(0.3, 1.9, 0.3, steel), 0, -0.95, 0));
  for (const sx of [-0.4, 0.4]) { const w = wheel(0.65, 0.3, tyre, hub); w.position.set(sx, -1.85, 0); nGear.add(w); }
  put(nose, nGear, 0, -2.55, -12);

  const model = finishModel('cargo', cfg, root, parts, {});
  model.gearGroups.push(nGear, ...gears);
  model.props = props;
  model.blinkers.push({ mesh: strobe, period: 1.2, on: 0.1, phase: 0 }, { mesh: beaconT, period: 1.0, on: 0.12, phase: 0.3 });
  return model;
}

// =================================================================================================
const AIRCRAFT = {
  a330: {
    id: 'a330', name: 'Airbus A330-300', sub: 'Finnair', sound: 'jet',
    blurb: 'Wide-body twin jet. Fast, heavy and stable. Needs a long runway and respects its speeds.',
    mass: 170000, S: 361, span: 60, len: 58, thrust: 520000, vmax: 255,
    cd0: 0.024, k: 0.042, cl0: 0.25, a: 4.8, alphaS: 0.27,
    flapCL: [0, 0.3, 0.6, 0.9], flapCD: [0, 0.01, 0.025, 0.045], gearDrag: 0.02,
    vRef: 75, gLimit: 3.8, sinkCrash: 5.6, sinkHard: 3.2, rollRate: 0.42, rudder: 0.22,
    Ix: 3.4e7, Iy: 3.4e7, Iz: 6.5e6,
    vmo: 330, vfe: [330, 215, 196, 185], vle: 250,
    cruiseV: 110, vApp: 72,
    cam: { dist: 85, h: 21 }, cockpit: V3(0, 1.45, -24.5),
    rotate: '≈ 135 kt', approach: '≈ 140 kt', tailWarn: 9,
    blast: { type: 'jet', pts: [V3(-11, -2.8, 0.3), V3(11, -2.8, 0.3)] },
    debris: { skin: [0xf3f5f7, 0xdfe3e8, 0xf3f5f7, 0x0b2e74, 0xa6abb2], cargo: [0x2c4f9e, 0x1f6f55, 0x8a2e2e, 0x3a3f46, 0xc0a060] },
    contacts: [
      { type: 'wheel', name: 'left main gear', p: V3(-5.3, -4.8, 2), k: 2.6e6, c: 4.6e5, maxComp: 1.1, brake: true },
      { type: 'wheel', name: 'right main gear', p: V3(5.3, -4.8, 2), k: 2.6e6, c: 4.6e5, maxComp: 1.1, brake: true },
      { type: 'wheel', name: 'nose gear', p: V3(0, -4.8, -21), k: 0.9e6, c: 1.6e5, maxComp: 1.0, steer: true },
      { type: 'skid', name: 'belly', p: V3(0, -2.75, -12), k: 1.6e6, c: 3.5e5, maxComp: 0.6 },
      { type: 'skid', name: 'belly', p: V3(0, -2.8, 2), k: 1.6e6, c: 3.5e5, maxComp: 0.6 },
      { type: 'skid', name: 'belly', p: V3(0, -2.75, 12), k: 1.6e6, c: 3.5e5, maxComp: 0.6 },
      { type: 'skid', name: 'engine', p: V3(-11, -3.6, -4.0), k: 0.8e6, c: 2.5e5, maxComp: 1.3 },
      { type: 'skid', name: 'engine', p: V3(11, -3.6, -4.0), k: 0.8e6, c: 2.5e5, maxComp: 1.3 },
      { type: 'skid', name: 'belly', p: V3(-2.3, -2.6, 2), k: 1.6e6, c: 3.5e5, maxComp: 0.6 },
      { type: 'skid', name: 'belly', p: V3(2.3, -2.6, 2), k: 1.6e6, c: 3.5e5, maxComp: 0.6 },
      { type: 'skid', name: 'belly', p: V3(-2.1, -2.6, 10), k: 1.6e6, c: 3.5e5, maxComp: 0.6 },
      { type: 'skid', name: 'belly', p: V3(2.1, -2.6, 10), k: 1.6e6, c: 3.5e5, maxComp: 0.6 }
    ],
    hard: [
      { name: 'the nose', p: V3(0, -0.6, -28) }, { name: 'the tail', p: V3(0, 0.9, 28.8) },
      { name: 'the left wingtip', p: V3(-32.4, 2.4, 11) }, { name: 'the right wingtip', p: V3(32.4, 2.4, 11) },
      { name: 'the roof', p: V3(0, 2.9, 0) }, { name: 'the tail fin', p: V3(0, 12.8, 24) },
      { name: 'the left wing', p: V3(-18, 0.3, 4) }, { name: 'the right wing', p: V3(18, 0.3, 4) }
    ],
    build: buildA330
  },
  cargo: {
    id: 'cargo', name: 'Namor NC-4 Hauler', sub: 'Namor Air Cargo', sound: 'prop',
    blurb: 'Four-prop heavy freighter. Slow, tough and stable at low speed, with a short take-off roll.',
    mass: 105000, S: 230, span: 54, len: 66, thrust: 300000, vmax: 175,
    cd0: 0.031, k: 0.05, cl0: 0.28, a: 4.7, alphaS: 0.28,
    flapCL: [0, 0.35, 0.7, 1.05], flapCD: [0, 0.012, 0.03, 0.055], gearDrag: 0.025,
    vRef: 62, gLimit: 3.4, sinkCrash: 6.4, sinkHard: 3.6, rollRate: 0.45, rudder: 0.24,
    Ix: 2.1e7, Iy: 2.1e7, Iz: 4.5e6,
    vmo: 240, vfe: [240, 190, 170, 155], vle: 200,
    cruiseV: 80, vApp: 64,
    cam: { dist: 72, h: 18 }, cockpit: V3(0, 1.7, -17.2),
    rotate: '≈ 128 kt', approach: '≈ 133 kt', tailWarn: 10.5,
    blast: { type: 'prop', pts: [V3(-15.5, 2.1, -6), V3(-7, 2.1, -6), V3(7, 2.1, -6), V3(15.5, 2.1, -6)] },
    debris: { skin: [0xcdd1d6, 0xcdd1d6, 0x6b7782, 0x0f4c5c, 0xe8731a], cargo: [0xa0763c, 0xc58a45, 0x6b4f2a, 0x8c8f93, 0xd2b078] },
    contacts: [
      { type: 'wheel', name: 'left main gear', p: V3(-3.8, -4.4, 3), k: 2.2e6, c: 4.0e5, maxComp: 1.1, brake: true },
      { type: 'wheel', name: 'right main gear', p: V3(3.8, -4.4, 3), k: 2.2e6, c: 4.0e5, maxComp: 1.1, brake: true },
      { type: 'wheel', name: 'nose gear', p: V3(0, -4.4, -12), k: 0.8e6, c: 1.4e5, maxComp: 1.0, steer: true },
      { type: 'skid', name: 'belly', p: V3(0, -3.2, -10), k: 1.5e6, c: 3.0e5, maxComp: 0.6 },
      { type: 'skid', name: 'belly', p: V3(0, -3.3, 3), k: 1.5e6, c: 3.0e5, maxComp: 0.6 },
      { type: 'skid', name: 'belly', p: V3(0, -3.0, 15), k: 1.5e6, c: 3.0e5, maxComp: 0.6 },
      { type: 'skid', name: 'belly', p: V3(-3.5, -3.6, 1), k: 1.5e6, c: 3.0e5, maxComp: 0.6 },
      { type: 'skid', name: 'belly', p: V3(3.5, -3.6, 1), k: 1.5e6, c: 3.0e5, maxComp: 0.6 },
      { type: 'skid', name: 'belly', p: V3(-3.5, -3.6, 6), k: 1.5e6, c: 3.0e5, maxComp: 0.6 },
      { type: 'skid', name: 'belly', p: V3(3.5, -3.6, 6), k: 1.5e6, c: 3.0e5, maxComp: 0.6 }
    ],
    hard: [
      { name: 'the nose', p: V3(0, -1.0, -19.5) }, { name: 'the tail', p: V3(0, 3.0, 31.5) },
      { name: 'the left wingtip', p: V3(-29.5, 2.0, -2) }, { name: 'the right wingtip', p: V3(29.5, 2.0, -2) },
      { name: 'a propeller', p: V3(-15.5, -1.0, -11.4) }, { name: 'a propeller', p: V3(15.5, -1.0, -11.4) },
      { name: 'a propeller', p: V3(-7, -1.0, -11.4) }, { name: 'a propeller', p: V3(7, -1.0, -11.4) },
      { name: 'the roof', p: V3(0, 3.4, 2) }, { name: 'the tail fin', p: V3(0, 13, 28) },
      { name: 'the left wing', p: V3(-14, 2.4, 0) }, { name: 'the right wing', p: V3(14, 2.4, 0) }
    ],
    build: buildCargo
  }
};
