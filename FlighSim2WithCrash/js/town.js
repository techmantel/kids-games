'use strict';
// The town of Namor: street grid, buildings with windows (lit at night), moving cars, street lights;
// plus the terminal car park.

function buildTown(scene, colliders) {
  let seed = 7771;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
  const R = (a, b) => a + rand() * (b - a);
  const VX = [-2150, -1800, -1450, -1100, -800], HZ = [-2600, -2200, -1800, -1400, -1000, -600, -200];
  const ZMIN = HZ[0], ZMAX = HZ[HZ.length - 1], XMIN = VX[0], XMAX = VX[VX.length - 1];
  const tints = [0xffffff, 0xf3e6d0, 0xd9e2ea, 0xe6d3c8, 0xcfd8c9, 0xe8e0f0];
  const offG = tints.map(() => ({ side: new Geo() })), houG = tints.map(() => ({ side: new Geo() }));
  const roofG = new Geo(), road = new Geo();
  const officeT = facadeSet('office'), houseT = facadeSet('house');

  // ---- roads
  for (const x of VX) groundQuad(road, x - 6, x + 6, ZMIN, ZMAX, 0.1, 1, (ZMAX - ZMIN) / 16);
  for (const z of HZ) groundQuad(road, XMIN, XMAX, z - 6, z + 6, 0.11, 1, (XMAX - XMIN) / 16, true);
  const roadMesh = road.mesh(polyMat(new THREE.MeshLambertMaterial({ map: makeRoadTexture() }), -3));
  scene.add(roadMesh);

  // ---- buildings
  const roofCols = [[0.45, 0.47, 0.5], [0.4, 0.42, 0.45], [0.55, 0.3, 0.25], [0.5, 0.25, 0.2], [0.32, 0.34, 0.38], [0.38, 0.22, 0.18]];
  const CX = -1475, CZ = -1400;
  for (let i = 0; i < VX.length - 1; i++) for (let j = 0; j < HZ.length - 1; j++) {
    const bx0 = VX[i] + 14, bx1 = VX[i + 1] - 14, bz0 = HZ[j] + 14, bz1 = HZ[j + 1] - 14;
    const nx = 4, nz = 4, lw = (bx1 - bx0) / nx, ld = (bz1 - bz0) / nz;
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
      if (rand() < 0.1) continue;
      const lx0 = bx0 + a * lw, lz0 = bz0 + b * ld, cx = lx0 + lw / 2, cz = lz0 + ld / 2;
      const r = Math.hypot(cx - CX, cz - CZ), t = (rand() * tints.length) | 0, uoff = rand();
      if (r < 1050) {
        const tall = r < 650;
        const w = R(32, lw - 12), d = R(30, ld - 14);
        const h = tall ? 24 + Math.pow(rand(), 0.7) * (1 - r / 700) * 80 + 10 : R(12, 28);
        addBlock(offG[t].side, roofG, cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, 0, h, officeT, uoff, roofCols[t]);
        addCollider(colliders, cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, 0, h, 'a building in Namor town');
      } else {
        for (let hx = 0; hx < 2; hx++) for (let hz = 0; hz < 2; hz++) {
          if (rand() < 0.15) continue;
          const w = R(10, 14), d = R(8, 11), px = lx0 + lw * (0.25 + 0.5 * hx), pz = lz0 + ld * (0.25 + 0.5 * hz);
          const hw = rand() < 0.5 ? 5.4 : 2.9;
          const t2 = (rand() * tints.length) | 0;
          addHouse(houG[t2].side, roofG, px - w / 2, px + w / 2, pz - d / 2, pz + d / 2, 0, hw, R(2.2, 3.6), houseT, rand(), roofCols[(rand() * roofCols.length) | 0]);
          addCollider(colliders, px - w / 2, px + w / 2, pz - d / 2, pz + d / 2, 0, hw + 3, 'a house in Namor town');
        }
      }
    }
  }
  tints.forEach((c, k) => {
    if (offG[k].side.p.length) scene.add(offG[k].side.mesh(facadeMat('office', c)));
    if (houG[k].side.p.length) scene.add(houG[k].side.mesh(facadeMat('house', c)));
  });
  scene.add(roofG.mesh(new THREE.MeshLambertMaterial({ vertexColors: true })));

  // ---- street lights
  const gl = new GlowBuilder(), gp = new GlowBuilder(), lamps = [];
  for (const x of VX) for (let z = ZMIN + 20; z < ZMAX; z += 55) lamps.push([x + (Math.round(z / 55) % 2 ? 8 : -8), z]);
  for (const z of HZ) for (let x = XMIN + 40; x < XMAX; x += 55) lamps.push([x, z + (Math.round(x / 55) % 2 ? 8 : -8)]);
  const poleG = new THREE.BoxGeometry(0.28, 8.5, 0.28); poleG.translate(0, 4.25, 0);
  const poles = new THREE.InstancedMesh(poleG, new THREE.MeshLambertMaterial({ color: 0x4a4f55 }), lamps.length), mm = new THREE.Matrix4();
  lamps.forEach(([x, z], i) => { mm.makeTranslation(x, 0, z); poles.setMatrixAt(i, mm); gl.add(x, 8.6, z, C_WARM, 3.0); gp.add(x, 0.5, z, [0.5, 0.36, 0.14], 30); });
  scene.add(poles); gl.build(scene, 0, 1.8); gp.build(scene, 0, 0);

  // ---- cars on the roads
  const NC = 170, roads = [];
  for (const x of VX) roads.push({ vert: true, c: x, a: ZMIN, len: ZMAX - ZMIN });
  for (const z of HZ) roads.push({ vert: false, c: z, a: XMIN, len: XMAX - XMIN });
  const carBody = new THREE.BoxGeometry(1.9, 0.9, 4.3); carBody.translate(0, 0.75, 0);
  const carTop = new THREE.BoxGeometry(1.7, 0.6, 2.2); carTop.translate(0, 1.5, -0.2);
  const bodies = new THREE.InstancedMesh(carBody, new THREE.MeshLambertMaterial({ color: 0xffffff }), NC);
  const tops = new THREE.InstancedMesh(carTop, new THREE.MeshLambertMaterial({ color: 0x20262e }), NC);
  const hlM = new THREE.MeshBasicMaterial({ color: 0x777766 }), tlM = new THREE.MeshBasicMaterial({ color: 0x552222 });
  const hl = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45, 0.22, 0.12), hlM, NC * 2), tl = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45, 0.2, 0.1), tlM, NC * 2);
  NIGHT.dyn.push((lvl) => { hlM.color.setRGB(0.5 + 0.5 * lvl, 0.5 + 0.5 * lvl, 0.4 + 0.45 * lvl); tlM.color.setRGB(0.35 + 0.65 * lvl, 0.05 + 0.05 * lvl, 0.05); });
  const cc = new THREE.Color(), colors = [0xc83030, 0x2c4f9e, 0xe8e8e8, 0x1d1f22, 0x9aa0a6, 0x2f7d4f, 0xe0b020, 0x7a4a2a, 0xf4f4f4];
  const cars = [];
  for (let i = 0; i < NC; i++) {
    const r = roads[(rand() * roads.length) | 0], dir = rand() < 0.5 ? 1 : -1;
    cars.push({ r, dir, s: rand() * r.len, v: R(7, 15) });
    cc.setHex(colors[(rand() * colors.length) | 0]); bodies.setColorAt(i, cc);
  }
  scene.add(bodies, tops, hl, tl);
  bodies.frustumCulled = tops.frustumCulled = hl.frustumCulled = tl.frustumCulled = false;
  const M = new THREE.Matrix4(), L = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  const lights = [[-0.65, 0.78, 2.18], [0.65, 0.78, 2.18]], tails = [[-0.65, 0.8, -2.18], [0.65, 0.8, -2.18]];
  function update(dt, camPos) {
    if (Math.abs(camPos.x - (XMIN + XMAX) / 2) > 5200 || Math.abs(camPos.z - (ZMIN + ZMAX) / 2) > 5200) return;
    for (let i = 0; i < NC; i++) {
      const c = cars[i], r = c.r;
      c.s += c.v * dt * c.dir; if (c.s > r.len) c.s -= r.len; if (c.s < 0) c.s += r.len;
      const lane = c.dir > 0 ? 2.9 : -2.9;
      let x, z, yaw;
      if (r.vert) { x = r.c - lane * (c.dir > 0 ? -1 : -1) * -1; z = r.a + c.s; yaw = c.dir > 0 ? 0 : Math.PI; x = r.c + (c.dir > 0 ? -2.9 : 2.9); }
      else { z = r.c + (c.dir > 0 ? 2.9 : -2.9); x = r.a + c.s; yaw = c.dir > 0 ? Math.PI / 2 : -Math.PI / 2; }
      q.setFromEuler(e.set(0, yaw, 0)); p.set(x, 0.1, z); M.compose(p, q, one);
      bodies.setMatrixAt(i, M); tops.setMatrixAt(i, M);
      for (let k = 0; k < 2; k++) {
        L.makeTranslation(lights[k][0], lights[k][1], lights[k][2]); L.premultiply(M); hl.setMatrixAt(i * 2 + k, L);
        L.makeTranslation(tails[k][0], tails[k][1], tails[k][2]); L.premultiply(M); tl.setMatrixAt(i * 2 + k, L);
      }
    }
    bodies.instanceMatrix.needsUpdate = tops.instanceMatrix.needsUpdate = hl.instanceMatrix.needsUpdate = tl.instanceMatrix.needsUpdate = true;
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
  }
  update(0, new THREE.Vector3(-1500, 0, -1400));
  return { update };
}

// car park + access road beside a terminal; O = airfield origin, z0..z1 = terminal span
function buildCarPark(scene, colliders, O, z0, z1) {
  const g = new Geo(), mm = new THREE.Matrix4(), q = new THREE.Quaternion();
  const x0 = 452, x1 = 560;
  groundQuad(g, x0 - 14, x0 - 2, z0 - 30, z1 + 30, 0.1, 1, (z1 - z0 + 60) / 16);
  groundQuad(g, x0, x1, z0, z1, 0.09, (x1 - x0) / 10, (z1 - z0) / 10);
  const m = g.mesh(polyMat(new THREE.MeshLambertMaterial({ map: makeApronTexture(), color: 0x6a6c72 }), -3));
  m.position.set(O.x, O.y, O.z); scene.add(m);
  const cols = [0xc83030, 0x2c4f9e, 0xe8e8e8, 0x1d1f22, 0x9aa0a6, 0x2f7d4f, 0xe0b020, 0xf4f4f4];
  const spots = [];
  for (let x = x0 + 8; x < x1 - 4; x += 5.6) { if (Math.abs(x - (x0 + 8 + 5.6 * 6)) < 3) continue; for (let z = z0 + 6; z < z1 - 4; z += 2.9) if (Math.random() < 0.55) spots.push([x, z]); }
  const body = new THREE.BoxGeometry(1.9, 0.9, 4.4); body.translate(0, 0.75, 0);
  const top = new THREE.BoxGeometry(1.7, 0.6, 2.2); top.translate(0, 1.5, -0.2);
  const bi = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial({ color: 0xffffff }), spots.length);
  const ti = new THREE.InstancedMesh(top, new THREE.MeshLambertMaterial({ color: 0x20262e }), spots.length), c = new THREE.Color();
  spots.forEach(([x, z], i) => { mm.makeRotationY(Math.PI / 2); mm.setPosition(O.x + x, O.y + 0.1, O.z + z); bi.setMatrixAt(i, mm); ti.setMatrixAt(i, mm); c.setHex(cols[(Math.random() * cols.length) | 0]); bi.setColorAt(i, c); });
  scene.add(bi, ti);
  const gl = new GlowBuilder(), gp = new GlowBuilder(), poleG = new THREE.BoxGeometry(0.3, 9, 0.3); poleG.translate(0, 4.5, 0); const lamps = [];
  for (let z = z0 - 20; z <= z1 + 30; z += 32) lamps.push([x0 - 16, z]);
  for (let z = z0 + 10; z <= z1; z += 36) for (const x of [x0 + 30, x0 + 75]) lamps.push([x, z]);
  const pi = new THREE.InstancedMesh(poleG, new THREE.MeshLambertMaterial({ color: 0x4a4f55 }), lamps.length);
  lamps.forEach(([x, z], i) => { mm.makeTranslation(O.x + x, O.y, O.z + z); pi.setMatrixAt(i, mm); gl.add(O.x + x, O.y + 9.2, O.z + z, C_WARM, 3.2); gp.add(O.x + x, O.y + 0.5, O.z + z, [0.5, 0.38, 0.16], 34); });
  scene.add(pi); gl.build(scene, 0, 1.8); gp.build(scene, 0, 0);
}
