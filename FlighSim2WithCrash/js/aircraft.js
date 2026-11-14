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
// ca..cb = chord range (0..1). A partial range gives the fixed front box of a wing or a hinged trailing surface.
function airfoilProfile(rt, camber, ca, cb) {
  ca = ca || 0; cb = cb === undefined ? 1 : cb;
  const part = ca > 0, n = part ? 5 : 12, top = [], bot = [];
  for (let i = 0; i <= n; i++) {
    const x = ca + (cb - ca) * (part ? 1 - i / n : (1 + Math.cos(Math.PI * i / n)) / 2);
    const yt = 5 * rt * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x * x * x - 0.1036 * x * x * x * x);
    const yc = camber * Math.sin(Math.PI * Math.pow(x, 0.8));
    top.push([x, yc + yt]); bot.push([x, yc - yt]);
  }
  const prof = top.slice();
  for (let i = part ? n : n - 1; i >= 0; i--) prof.push(bot[i]);
  return prof;
}
// chord at span t. Optional trailing-edge kink: inboard of o.kink the chord grows by up to o.ext at the root
function wingChord(o, t) { return o.c0 + (o.c1 - o.c0) * t + (o.kink && t < o.kink ? o.ext * (1 - t / o.kink) : 0); }
function loftWing(o, m, ta, tb, ns, ca, cb) {
  ta = ta || 0; tb = tb === undefined ? 1 : tb; ns = ns || 5;
  const verts = [], idx = [];
  let M = 0;
  const ts = []; for (let i = 0; i <= ns; i++) ts.push(ta + (tb - ta) * i / ns);
  if (o.kink && o.kink > ta + 0.002 && o.kink < tb - 0.002 && !ts.some(t => Math.abs(t - o.kink) < 0.002)) { ts.push(o.kink); ts.sort((a, b) => a - b); }
  ns = ts.length - 1;
  for (let i = 0; i <= ns; i++) {
    const t = ts[i];
    const c = wingChord(o, t);
    const rt = (o.t0 + (o.t1 - o.t0) * t) / c;
    const prof = airfoilProfile(rt, o.camber === undefined ? 0.02 : o.camber, ca, cb);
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

// --- hinged control surfaces -----------------------------------------------------------------
const HINGE = 0.72;
// point on the wing reference surface at span t, chord fraction cf (ignores twist)
function wingPoint(o, t, cf, lift) {
  const c = wingChord(o, t), th = o.t0 + (o.t1 - o.t0) * t;
  return new THREE.Vector3(o.x0 + t * o.half, t * o.dih + (lift || 0) * th, t * o.sweep + cf * c);
}
// wraps a mesh (built in wing coordinates) in a pivot whose local X axis is the hinge line A->B
function hingePivot(mesh, A, B) {
  const dir = B.clone().sub(A).normalize(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir), qi = q.clone().invert();
  const p = mesh.geometry.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).sub(A).applyQuaternion(qi); p.setXYZ(i, v.x, v.y, v.z); }
  mesh.geometry.computeVertexNormals();
  const pivot = new THREE.Group(), inner = new THREE.Group();
  pivot.position.copy(A); pivot.quaternion.copy(q); pivot.add(inner); inner.add(mesh);
  pivot.userData.inner = inner;
  return pivot;
}
function hingedSurface(o, m, ta, tb, ca) {
  return hingePivot(loftWing(o, m, ta, tb, 2, ca, 1), wingPoint(o, ta, ca), wingPoint(o, tb, ca));
}
function newSurf() { return { flaps: [], ail: [], elev: [], rud: [], spoil: [] }; }
// One wing half built into the inner / outer parts: fixed front box, trailing-edge fillers,
// two flaps, an aileron and a spoiler panel. s = +1 right, -1 left.
function buildWingHalf(o, m, pi, po, s, wy, wz, surf, lay) {
  const SPLIT = 0.45;
  lay = lay || { fin: [0.07, o.kink || 0.44], fout: [0.47, 0.74], ail: [0.76, 0.96], sp: [0.5, 0.72] };
  const add = (part, obj) => { const g = new THREE.Group(); g.scale.x = s; g.add(obj); put(part, g, 0, wy, wz); return obj; };
  add(pi, loftWing(o, m, 0, SPLIT, 4, 0, HINGE)); add(po, loftWing(o, m, SPLIT, 1, 4, 0, HINGE));
  const fill = (part, a, b) => { if (b - a > 0.004) add(part, loftWing(o, m, a, b, 1, HINGE, 1)); };
  fill(pi, 0, lay.fin[0]); fill(pi, lay.fin[1], SPLIT); fill(po, SPLIT, lay.fout[0]); fill(po, lay.fout[1], lay.ail[0]); fill(po, lay.ail[1], 1);
  surf.flaps.push(add(pi, hingedSurface(o, m, lay.fin[0], lay.fin[1], HINGE)).userData.inner);
  surf.flaps.push(add(po, hingedSurface(o, m, lay.fout[0], lay.fout[1], HINGE)).userData.inner);
  surf.ail.push({ n: add(po, hingedSurface(o, m, lay.ail[0], lay.ail[1], HINGE)).userData.inner, s });
  // spoiler: thin panel on the upper surface, hinged along its front edge
  const A = wingPoint(o, lay.sp[0], 0.55, 0.42), B = wingPoint(o, lay.sp[1], 0.55, 0.42);
  A.y += 0.022 * wingChord(o, lay.sp[0]) + 0.03; B.y += 0.022 * wingChord(o, lay.sp[1]) + 0.03;
  const len = A.distanceTo(B), dep = 0.15 * wingChord(o, (lay.sp[0] + lay.sp[1]) / 2);
  const sg = new THREE.BoxGeometry(len, 0.05, dep); sg.translate(len / 2, 0, dep / 2);
  const sm = m.clone(); sm.color.multiplyScalar(0.86);
  const sp = new THREE.Mesh(sg, sm), dir = B.clone().sub(A).normalize();
  const pv = new THREE.Group(), inn = new THREE.Group(); pv.position.copy(A); pv.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir); pv.add(inn); inn.add(sp);
  add(po, pv); surf.spoil.push(inn);
}
// horizontal stabiliser half with elevator
function buildStabHalf(o, m, part, s, y, z, surf) {
  const g = new THREE.Group(); g.scale.x = s;
  g.add(loftWing(o, m, 0, 1, 4, 0, 0.66));
  g.add(loftWing(o, m, 0, 0.08, 1, 0.66, 1)); g.add(loftWing(o, m, 0.97, 1, 1, 0.66, 1));
  const e = hingedSurface(o, m, 0.08, 0.97, 0.66); g.add(e); surf.elev.push(e.userData.inner);
  put(part, g, 0, y, z);
}
// vertical fin with rudder (lofted along +X, then stood up)
function buildFin(o, m, part, y, z, surf) {
  const g = new THREE.Group(); g.rotation.z = Math.PI / 2;
  g.add(loftWing(o, m, 0, 1, 4, 0, 0.66));
  g.add(loftWing(o, m, 0, 0.06, 1, 0.66, 1)); g.add(loftWing(o, m, 0.95, 1, 1, 0.66, 1));
  const r = hingedSurface(o, m, 0.06, 0.95, 0.66); g.add(r); surf.rud.push(r.userData.inner);
  put(part, g, 0, y, z);
}
// simple flight-deck interior, shown only in the cockpit camera (eye at the group origin, looking -Z)
let _panelTex = null;
function buildCockpit() {
  const g = new THREE.Group(), dk = new THREE.MeshLambertMaterial({ color: 0x23272d }), dk2 = new THREE.MeshLambertMaterial({ color: 0x3a4048 });
  if (!_panelTex) {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256; const x = cv.getContext('2d');
    x.fillStyle = '#2b3037'; x.fillRect(0, 0, 1024, 256);
    const scr = (sx, sy, w, h, kind) => {
      x.fillStyle = '#05080c'; x.fillRect(sx, sy, w, h); x.strokeStyle = '#59616b'; x.lineWidth = 3; x.strokeRect(sx, sy, w, h);
      if (kind === 'pfd') { x.fillStyle = '#2d6fb5'; x.fillRect(sx + 20, sy + 14, w - 40, (h - 28) / 2); x.fillStyle = '#7a5a34'; x.fillRect(sx + 20, sy + 14 + (h - 28) / 2, w - 40, (h - 28) / 2); x.strokeStyle = '#ffd23a'; x.beginPath(); x.moveTo(sx + w / 2 - 26, sy + h / 2); x.lineTo(sx + w / 2 + 26, sy + h / 2); x.stroke(); }
      else if (kind === 'nd') { x.strokeStyle = '#3de0ff'; x.lineWidth = 2; for (const r of [30, 55, 80]) { x.beginPath(); x.arc(sx + w / 2, sy + h - 16, r, Math.PI, 0); x.stroke(); } x.strokeStyle = '#ff4fd8'; x.beginPath(); x.moveTo(sx + w / 2, sy + h - 16); x.lineTo(sx + w / 2 + 14, sy + 20); x.stroke(); }
      else { x.fillStyle = '#4be08a'; for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(sx + 26 + i * ((w - 52) / 3), sy + 44, 17, 0, 7); x.lineWidth = 3; x.strokeStyle = '#4be08a'; x.stroke(); } x.fillStyle = '#9fb4c9'; for (let i = 0; i < 5; i++) x.fillRect(sx + 14, sy + 78 + i * 13, w - 28 - i * 16, 5); }
    };
    scr(40, 40, 170, 176, 'pfd'); scr(226, 40, 170, 176, 'nd'); scr(427, 40, 170, 176, 'eng'); scr(628, 40, 170, 176, 'nd'); scr(814, 40, 170, 176, 'pfd');
    _panelTex = new THREE.CanvasTexture(cv);
  }
  const bx = (w, h, d, m, x, y, z, rx, rz) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); if (rx) b.rotation.x = rx; if (rz) b.rotation.z = rz; g.add(b); return b; };
  // everything straight ahead stays beyond the camera near plane (0.6 m) so it is not clipped away
  bx(2.7, 0.16, 0.45, dk, 0, -0.36, -1.3);                        // glareshield
  const pn = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.6), new THREE.MeshBasicMaterial({ map: _panelTex })); pn.position.set(0, -0.68, -1.0); pn.rotation.x = -0.25; g.add(pn);
  bx(2.7, 0.8, 0.5, dk2, 0, -1.4, -0.95);                         // lower panel / pedestal
  bx(0.5, 0.3, 1.2, dk2, 0, -0.95, 0.0);
  bx(0.03, 1.1, 0.03, dk, 0, 0.2, -1.7, -0.25);                   // centre windscreen post
  bx(0.09, 1.1, 0.09, dk, -1.05, 0.2, -1.1, -0.25, 0.2); bx(0.09, 1.1, 0.09, dk, 1.05, 0.2, -1.1, -0.25, -0.2);
  bx(2.9, 0.25, 0.9, dk, 0, 0.78, -0.85);                         // overhead
  bx(0.12, 0.6, 2.0, dk2, -1.35, -0.55, -0.2); bx(0.12, 0.6, 2.0, dk2, 1.35, -0.55, -0.2);   // side consoles
  bx(0.09, 1.0, 0.09, dk, -1.38, 0.2, -0.1); bx(0.09, 1.0, 0.09, dk, 1.38, 0.2, -0.1);        // side window posts
  g.visible = false;
  return g;
}

// --- fuselage cross-section. fn(z) = {r, ry, yc}: half-width, half-height and centre height.
// Optional ryT / k give a taller, narrower upper lobe (the 747 hump). th is the angle from the top.
function sectPoint(s, th, sc) {
  const sn = Math.sin(th), cs = Math.cos(th);
  if (cs > 0 && s.ryT) return [s.r * sc * sn * (1 - (s.k || 0) * cs * cs), s.yc + s.ryT * sc * cs];
  return [s.r * sc * sn, s.yc + s.ry * sc * cs];
}
function sectTh(s, y) { const d = y - s.yc; return Math.acos(Math.max(-1, Math.min(1, d / (d > 0 && s.ryT ? s.ryT : s.ry)))); }
function sectX(s, y) { return sectPoint(s, sectTh(s, y), 1)[0]; }
// --- fuselage section lofted from the section function; optional vertex colours
function bodyGeo(fn, z0, z1, nz, nr, o) {
  o = o || {};
  const th0 = o.th0 || 0, th1 = o.th1 === undefined ? Math.PI * 2 : o.th1, sc = o.scale || 1;
  const pos = [], col = [], idx = [], row = nr + 1;
  for (let i = 0; i <= nz; i++) {
    const z = z0 + (z1 - z0) * Math.pow(i / nz, o.ease || 1), s = fn(z);   // ease > 1 packs rings toward z0 (a round nose)
    for (let j = 0; j <= nr; j++) {
      const th = th0 + (th1 - th0) * j / nr, pt = sectPoint(s, th, sc), x = pt[0], y = pt[1];
      pos.push(x, y, z);
      if (o.color) { const c = o.color(z, x, y, s); col.push(c[0], c[1], c[2]); }
    }
  }
  for (let i = 0; i < nz; i++) for (let j = 0; j < nr; j++) { const a = i * row + j, b = a + 1, c = a + row, d = c + 1; idx.push(a, c, b, b, c, d); }
  if (th1 - th0 > 6.2) {
    for (const [i, z] of [[0, z0], [nz, z1]]) {
      const s = fn(z), ci = pos.length / 3;
      pos.push(0, s.yc, z); if (o.color) col.push(...o.color(z, 0, s.yc, s));
      // end caps get their own ring of vertices so they do not bend the skin's normals at the part joints
      for (let j = 0; j <= nr; j++) { const k = (i * row + j) * 3; pos.push(pos[k], pos[k + 1], pos[k + 2]); if (o.color) col.push(col[k], col[k + 1], col[k + 2]); }
      for (let j = 0; j < nr; j++) idx.push(ci, ci + 1 + j, ci + 2 + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (o.color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  // skin normals straight from the section function, so shading is continuous across separately built parts
  const nrm = g.attributes.normal, e = 0.02;
  for (let i = 0; i <= nz; i++) {
    const z = z0 + (z1 - z0) * Math.pow(i / nz, o.ease || 1), sa = fn(z - e), sb = fn(z + e), s = fn(z);
    for (let j = 0; j <= nr; j++) {
      const th = th0 + (th1 - th0) * j / nr, a = sectPoint(s, th - e, sc), b = sectPoint(s, th + e, sc), c = sectPoint(sa, th, sc), d = sectPoint(sb, th, sc);
      const tx = b[0] - a[0], ty = b[1] - a[1], zx = d[0] - c[0], zy = d[1] - c[1], zz = 2 * e;
      let nx = ty * zz, ny = -tx * zz, nzz = tx * zy - ty * zx; const l = Math.hypot(nx, ny, nzz);
      if (l < 1e-7 || s.r < 0.05) continue;
      const p = sectPoint(s, th, sc), sg = (nx * p[0] + ny * (p[1] - s.yc)) < 0 ? -1 : 1;
      nrm.setXYZ(i * row + j, sg * nx / l, sg * ny / l, sg * nzz / l);
    }
  }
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
    const s = fn(z), x = Math.max(0.1, sectX(s, s.yc + yRel)) + 0.015;
    for (const sd of [-1, 1]) { mm.makeTranslation(sd * x - part.cx, s.yc + yRel - part.cy, z - part.cz); im.setMatrixAt(i++, mm); }
  }
  im.count = i; part.group.add(im);
}

// --- surface details that follow the fuselage skin ------------------------------------------------
function mergeGeos(gs) {
  const pos = [], idx = []; let base = 0;
  for (const g of gs) {
    const p = g.attributes.position, ix = g.index;
    for (let i = 0; i < p.count; i++) pos.push(p.getX(i), p.getY(i), p.getZ(i));
    for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i));
    base += p.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// patch of skin between two heights (sd = +1 right side, -1 left side)
function skinPatch(fn, za, zb, ta, tb, sd, nz, nr, sc) {
  return bodyGeo(fn, za, zb, nz, nr, sd > 0 ? { th0: ta, th1: tb, scale: sc || 1.005 } : { th0: -tb, th1: -ta, scale: sc || 1.005 });
}
// door outline (thin frame + small window) from height y0 to y1 at station z
function doorFrame(fn, z, w, y0, y1, sd, noWin) {
  const s = fn(z), tA = sectTh(s, y1), tB = sectTh(s, y0), b = 0.055, bt = b / Math.max(0.5, s.r);
  const gs = [skinPatch(fn, z - w / 2, z - w / 2 + b, tA, tB, sd, 1, 6), skinPatch(fn, z + w / 2 - b, z + w / 2, tA, tB, sd, 1, 6),
    skinPatch(fn, z - w / 2, z + w / 2, tA, tA + bt, sd, 1, 1), skinPatch(fn, z - w / 2, z + w / 2, tB - bt, tB, sd, 1, 1)];
  if (!noWin) { const tw = tA + (tB - tA) * 0.3; gs.push(skinPatch(fn, z - 0.13, z + 0.13, tw, tw + 0.36 / Math.max(0.5, s.r), sd, 1, 2)); }
  return gs;
}
let _frameMat = null;
function frameMat() {
  if (!_frameMat) _frameMat = new THREE.MeshLambertMaterial({ color: 0x70767f, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  return _frameMat;
}
// airline titles: tightly cropped text texture, wrapped onto the skin between angles ta..tb (from the top)
function titleTexture(text, color, font, spacing) {
  const cv = document.createElement('canvas'), x = cv.getContext('2d'), H = 200;
  const set = () => { x.font = font; if (spacing && 'letterSpacing' in x) x.letterSpacing = spacing + 'px'; x.textAlign = 'left'; x.textBaseline = 'alphabetic'; };
  set(); const m = x.measureText(text), asc = m.actualBoundingBoxAscent || 150, w = Math.ceil(m.width) + 16;
  cv.width = w; cv.height = H; set(); x.fillStyle = color; x.fillText(text, 8, (H + asc) / 2);
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 8;
  return { tex: t, aspect: w / H };
}
function surfDecal(fn, zc, len, ta, tb, sd, tex) {
  const nz = 12, nt = 6, pos = [], uv = [], idx = [], row = nt + 1;
  for (let i = 0; i <= nz; i++) {
    const z = zc - len / 2 + len * i / nz, s = fn(z);
    for (let j = 0; j <= nt; j++) {
      const f = j / nt, th = sd > 0 ? ta + (tb - ta) * f : -tb + (tb - ta) * f, p = sectPoint(s, th, 1.006);
      pos.push(p[0], p[1], z); uv.push(sd > 0 ? 1 - i / nz : i / nz, sd > 0 ? 1 - f : f);
    }
  }
  for (let i = 0; i < nz; i++) for (let j = 0; j < nt; j++) { const a = i * row + j, b = a + 1, c = a + row, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
}
// logo on the fin: flat decal leaning with the fin's taper so it lies on the skin
function finDecal(part, tex, size, f, y, z, sd) {
  const d = decal(tex, size, size); d.rotation.y = sd * Math.PI / 2;
  const g = new THREE.Group(); g.add(d); g.rotation.z = sd * Math.atan((f.t0 - f.t1) / 2 / f.half);
  const tt = (y - f.y) / f.half;
  return put(part, g, sd * ((f.t0 + (f.t1 - f.t0) * tt) / 2 + 0.05), y, z);
}

// --- turbofan: nacelle with bare-metal intake lip, core cowl, exhaust plug, spinning fan, and a pylon
// reaching up and back to the wing (zLE / yC = wing leading edge and chord height at the engine station)
const NAC_PROF = [[0.98, -1.5], [1.03, -2.2], [1.1, -2.55], [1.19, -2.66], [1.28, -2.6], [1.36, -2.35], [1.42, -1.7], [1.44, -0.6], [1.4, 0.4], [1.3, 1.2], [1.17, 1.86], [1.1, 1.9],
  [0.88, 1.9], [0.86, 2.0], [0.74, 2.8], [0.58, 3.4], [0.5, 3.43], [0.34, 3.46], [0.12, 4.3], [0.0, 4.45]];
let _nacMat = null, _fanTex = null;
function buildTurbofan(part, ex, ey, ez, r, cowl, pylonM, zLE, yC, fans) {
  const s = r / 1.43, g = lathe(NAC_PROF.map(p => [p[0] * s, p[1] * s]), 30);
  colorize(g, (x, y, z) => {
    const rr = Math.hypot(x, y) / s, zz = z / s;
    if (zz > 3.44) return [0.27, 0.28, 0.3]; if (zz > 1.88) return [0.46, 0.48, 0.51];
    if (zz < -2.48) return [0.8, 0.82, 0.85]; if (rr < 1.15 && zz < -1.4) return [0.5, 0.52, 0.55];
    return cowl;
  });
  if (!_nacMat) _nacMat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 70, side: THREE.DoubleSide, specular: 0x555555 });
  if (!_fanTex) _fanTex = fanTexture();
  put(part, new THREE.Mesh(g, _nacMat), ex, ey, ez);
  const fg = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.0 * s, 32), new THREE.MeshBasicMaterial({ map: _fanTex, side: THREE.DoubleSide })); disc.rotation.y = Math.PI; fg.add(disc);
  const sp = new THREE.Mesh(new THREE.ConeGeometry(0.3 * s, 0.75 * s, 14).rotateX(-Math.PI / 2), mat(0xe8eaed)); sp.position.z = -0.35 * s; fg.add(sp);
  put(part, fg, ex, ey, ez - 1.5 * s); fans.push(fg);
  if (yC !== undefined) {
    const dz = zLE - ez, dy = Math.max(1.35 * s, yC - ey), sh = new THREE.Shape();
    sh.moveTo(-1.7 * s, 1.2 * s); sh.lineTo(dz - 0.35, dy - 0.12); sh.lineTo(dz + 0.4, dy); sh.lineTo(dz + 3.4 * s, dy);
    sh.lineTo(3.1 * s, 0.5 * s); sh.lineTo(1.6 * s, 0.6 * s); sh.lineTo(-1.7 * s, 1.0 * s);
    const w = 0.3 * s, pg = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: true, bevelThickness: 0.09 * s, bevelSize: 0.09 * s, bevelSegments: 2, steps: 1 });
    pg.translate(0, 0, -w / 2); pg.rotateY(-Math.PI / 2);
    put(part, new THREE.Mesh(pg, pylonM), ex, ey, ez);
  }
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
  const model = Object.assign({ id, cfg, root, parts, gearGroups: [], props: [], fans: [], blinkers: [], surf: newSurf() }, extra);
  // gear legs swing up (userData.swing: 'x' = nose leg forward, +1 / -1 = main leg inward); others telescope
  model.setGear = function (pos) {
    for (const g of model.gearGroups) {
      const sw = g.userData.swing, a = (1 - pos) * 1.5;
      if (sw === 'x') g.rotation.x = a; else if (sw) g.rotation.z = sw * a; else g.scale.y = Math.max(0.001, pos);
      g.visible = pos > 0.03;
    }
  };
  // control surface deflections: flap 0..1, ail / elev / rud -1..1, spoil 0..1
  model.setSurf = function (flap, ail, elev, rud, spoil) {
    const S = model.surf;
    for (const f of S.flaps) f.rotation.x = flap * 0.62;
    for (const a of S.ail) a.n.rotation.x = -ail * a.s * 0.38;
    for (const e of S.elev) e.rotation.x = -elev * 0.42;
    for (const r of S.rud) r.rotation.x = rud * 0.45;
    for (const s of S.spoil) s.rotation.x = -spoil * 0.85;
  };
  // flight deck: hides the nose shell so the view is clear
  model.cockpit = buildCockpit(); model.cockpit.position.copy(cfg.cockpit || new THREE.Vector3()); root.add(model.cockpit);
  model.setCockpit = function (on) { model.cockpit.visible = on; if (parts[0].group.parent === root) parts[0].group.visible = !on; else parts[0].group.visible = true; };
  model.reset = function () {
    for (const p of parts) {
      root.add(p.group);
      p.group.position.set(p.cx, p.cy, p.cz);
      p.group.quaternion.set(0, 0, 0, 1);
    }
    root.visible = true;
    parts[0].group.visible = true; model.cockpit.visible = false;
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
  if (y - s.yc < -0.8 * s.ry) return [0.86, 0.875, 0.895];
  return [0.96, 0.97, 0.98];
}

function buildA330() {
  const cfg = AIRCRAFT.a330;
  const root = new THREE.Group();
  const white = mat(0xf3f5f7), wingM = mat(0xcdd2d8), dark = mat(0x0b0d10, { shininess: 120 }), grey = mat(0xa6abb2), steel = mat(0x80868d), tyre = mat(0x17181a, { shininess: 5 }), hub = mat(0xb5bac0);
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
  at0(nose, bodyMesh(a330Fn, -29, -8, 26, 40, { color: a330Color, ease: 1.7 }, body));
  at0(mid, bodyMesh(a330Fn, -8, 10, 6, 40, { color: a330Color }, body));
  at0(aft, bodyMesh(a330Fn, 10, 29, 16, 40, { color: a330Color }, body));
  put(mid, ellip(2.6, 0.8, 9.4, mat(0xd3d7dc)), 0, -2.25, 2);
  // cockpit glazing
  for (const [t0, t1] of [[-0.88, -0.48], [-0.44, -0.025], [0.025, 0.44], [0.48, 0.88]]) at0(nose, new THREE.Mesh(bodyGeo(a330Fn, -26.75, -25.15, 4, 4, { th0: t0, th1: t1, scale: 1.008 }), dark));
  for (const sd of [-1, 1]) at0(nose, new THREE.Mesh(skinPatch(a330Fn, -25.05, -23.9, 0.86, 1.16, sd, 3, 3, 1.008), dark));
  // passenger windows + door outlines (four door pairs, as on the real aircraft)
  const doors = [[nose, -21.3, 1.07], [nose, -9.6, 1.07], [mid, 8.4, 0.75], [aft, 15.0, 1.07]];
  const wz = []; for (let z = -19.9; z <= 13.8; z += 1.12) if (!doors.some(d => Math.abs(z - d[1]) < d[2] / 2 + 0.35)) wz.push(z);
  windowRows(nose, wz.filter(z => z < -8), a330Fn, 0.75, windowMat());
  windowRows(mid, wz.filter(z => z >= -8 && z <= 10), a330Fn, 0.75, windowMat());
  windowRows(aft, wz.filter(z => z > 10), a330Fn, 0.75, windowMat());
  for (const part of [nose, mid, aft]) {
    const gs = []; for (const d of doors) if (d[0] === part) for (const sd of [-1, 1]) gs.push(...doorFrame(a330Fn, d[1], d[2], -0.8, d[2] < 1 ? 0.95 : 1.15, sd));
    if (gs.length) at0(part, new THREE.Mesh(mergeGeos(gs), frameMat()));
  }
  // livery: blue titles wrapped onto the forward fuselage above the windows
  const tt = titleTexture('FINNAIR', '#0b2e74', 'bold 170px "Segoe UI", Arial, sans-serif', 14);
  for (const sd of [1, -1]) at0(nose, surfDecal(a330Fn, -15.4, 0.7 * A330_R * tt.aspect, 0.42, 1.12, sd, tt.tex));
  put(mid, box(0.1, 0.5, 0.7, grey), 0, 2.95, -2); put(mid, box(0.1, 0.4, 0.5, grey), 0, 2.9, 6);
  const beaconT = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 })); put(mid, beaconT, 0, 2.95, 4);
  const beaconB = beaconT.clone(); put(mid, beaconB, 0, -3.0, 4); beaconT.add(glowSprite(0xff2a2a, 3.2)); beaconB.add(glowSprite(0xff2a2a, 3.2));

  // wings (airfoil lofted), split inner/outer
  const wingO = { x0: 2.4, half: 30, c0: 8.6, c1: 2.8, ext: 2.6, kink: 0.3375, sweep: 15, t0: 1.5, t1: 0.38, dih: 2.4, twist: -0.05, camber: 0.022 };
  const surf = newSurf();
  for (const [pi, po, s] of [[wRi, wRo, 1], [wLi, wLo, -1]]) {
    buildWingHalf(wingO, wingM, pi, po, s, -1.3, -5, surf);
    for (const [t, part] of [[0.16, pi], [0.33, pi], [0.53, po], [0.7, po]]) {   // flap-track fairings
      const c = wingChord(wingO, t), th = wingO.t0 + (wingO.t1 - wingO.t0) * t;
      put(part, ellip(0.22, 0.26, 2.3, wingM, 10), s * (wingO.x0 + wingO.half * t), -1.3 + wingO.dih * t - th * 0.42 - 0.12, -5 + wingO.sweep * t + c * 0.86);
    }
    const wg = new THREE.Group(); wg.scale.x = s;                                  // winglet
    const wl = loftWing({ x0: 0, half: 2.7, c0: 2.6, c1: 1.1, sweep: 2.2, t0: 0.22, t1: 0.1, dih: 0, camber: 0 }, white, 0, 1, 2); wl.rotation.z = 1.4; wg.add(wl);
    put(po, wg, s * (wingO.x0 + wingO.half), -1.3 + wingO.dih + 0.05, -5 + wingO.sweep + 0.3);
    const ml = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), new THREE.MeshBasicMaterial({ color: s > 0 ? 0x22ff55 : 0xff2222 }));
    put(po, ml, s * (wingO.x0 + wingO.half + 0.2), -1.3 + wingO.dih + 0.3, -5 + wingO.sweep + 1.0); ml.add(glowSprite(s > 0 ? 0x22ff55 : 0xff3030, 3.4));
  }

  // tail: white fin with a dark blue slanted "F"
  const finO = { x0: 0, half: 10.5, c0: 11, c1: 4.6, sweep: 6.6, t0: 0.75, t1: 0.3, dih: 0, camber: 0, y: 2.1 };
  buildFin(finO, white, aft, 2.1, 14, surf);
  const sn = canvasTex(512, 512, (x) => {
    x.clearRect(0, 0, 512, 512); x.fillStyle = '#0b2e74';
    x.transform(1, 0, -0.32, 1, 118, 0);
    x.fillRect(150, 66, 88, 390); x.fillRect(150, 66, 262, 86); x.fillRect(150, 224, 196, 78);
  });
  for (const sd of [1, -1]) finDecal(aft, sn, 4.9, finO, 6.9, 20.3, sd);
  const stab = { x0: 0.9, half: 11, c0: 6.6, c1: 2.3, sweep: 5.9, t0: 0.55, t1: 0.2, dih: 0.9, camber: 0 };
  for (const sd of [1, -1]) buildStabHalf(stab, wingM, aft, sd, 0.9, 19.5, surf);
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  put(aft, strobe, 0, 12.7, 26.5); strobe.add(glowSprite(0xffffff, 4));
  put(aft, ellip(0.3, 0.3, 0.7, steel, 10), 0, 2.0, 28.85);   // APU exhaust, on the tip of the tail cone

  // engines: white nacelles with metal intake lips, hung on pylons ahead of the wing
  const fans = [], et = (11 - wingO.x0) / wingO.half;
  for (const [part, s] of [[engL, -1], [engR, 1]]) buildTurbofan(part, s * 11, -2.8, -3.76, 1.43, [0.95, 0.96, 0.97], white, -5 + wingO.sweep * et, -1.3 + wingO.dih * et, fans);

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
    g.userData.swing = -Math.sign(sx);
    mGears.push(g);
  }
  nGear.userData.swing = 'x';

  const model = finishModel('a330', cfg, root, parts, { surf });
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
  const surf = newSurf();
  for (const [pi, po, s] of [[wRi, wRo, 1], [wLi, wLo, -1]]) {
    // centre section carrying the wing across the top of the fuselage (the halves start 2.8 m out)
    const cg = new THREE.Group(); cg.scale.x = s;
    cg.add(loftWing({ x0: 0, half: wingO.x0 + 0.05, c0: wingO.c0, c1: wingO.c0, sweep: 0, t0: wingO.t0, t1: wingO.t0, dih: 0, camber: wingO.camber }, hull, 0, 1, 1));
    put(mid, cg, 0, 3.4, -6);
    buildWingHalf(wingO, hull, pi, po, s, 3.4, -6, surf);
    const ml = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), new THREE.MeshBasicMaterial({ color: s > 0 ? 0x22ff55 : 0xff2222 }));
    put(po, ml, s * (wingO.x0 + wingO.half + 0.1), 3.4 + wingO.dih, -6 + wingO.sweep + 1.0);
  }
  // T-tail
  buildFin({ x0: 0, half: 9.5, c0: 9, c1: 4, sweep: 6, t0: 0.8, t1: 0.3, dih: 0, camber: 0 }, teal, aft, 3.0, 22, surf);
  const tp = { x0: 0.5, half: 9.5, c0: 5, c1: 2.5, sweep: 3, t0: 0.55, t1: 0.2, dih: 0, camber: 0 };
  for (const s of [1, -1]) buildStabHalf(tp, hull, aft, s, 12.5, 27.5, surf);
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

  const model = finishModel('cargo', cfg, root, parts, { surf });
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
