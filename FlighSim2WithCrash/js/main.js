'use strict';
(function () {
  const $ = id => document.getElementById(id);
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  const approach = (v, t, r) => v < t ? Math.min(t, v + r) : Math.max(t, v - r);
  const wrapPi = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  const KT = 1.94384, FT = 3.28084, FPM = 196.85;
  const Vec = THREE.Vector3, Quat = THREE.Quaternion;
  const IDS = ['a330', 'b747', 'cargo'];
  AIRCRAFT.a330.ride = 4.5; AIRCRAFT.cargo.ride = 4.2; AIRCRAFT.b747.ride = 5.5;

  // ---------------------------------------------------------------- options (persisted)
  const opts = Object.assign({ winter: false, tod: 'day', wind: 'calm', gfx: 'high', mouse: false, auto: false, voice: true },
    (() => { try { return JSON.parse(localStorage.getItem('namorOpts') || '{}'); } catch (e) { return {}; } })());
  const saveOpts = () => { try { localStorage.setItem('namorOpts', JSON.stringify(opts)); } catch (e) { } };

  // ---------------------------------------------------------------- scene
  const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xc4dbec, 2500, 16000);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.6, 60000);
  const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x5a6b45, 0.85); scene.add(hemi);
  const sunLight = new THREE.DirectionalLight(0xfff0d4, 0.95); scene.add(sunLight);
  const moonLight = new THREE.DirectionalLight(0x7f93c8, 0); scene.add(moonLight);
  // sun shadows: one shadow map that follows the aircraft (or the wreck)
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sunLight.castShadow = true; scene.add(sunLight.target);
  sunLight.shadow.mapSize.set(2048, 2048); sunLight.shadow.bias = -0.0006; sunLight.shadow.normalBias = 0.25;
  { const sc = sunLight.shadow.camera; sc.left = -170; sc.right = 170; sc.top = 170; sc.bottom = -170; sc.near = 50; sc.far = 1400; sc.updateProjectionMatrix(); }
  function shadowize(root) {
    root.traverse(o => {
      if (!o.isMesh) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (m && (m.isMeshLambertMaterial || m.isMeshPhongMaterial) && !m.transparent) { o.castShadow = true; o.receiveShadow = true; }
    });
  }

  const skyObj = buildSky(scene);
  const terrain = new Terrain(scene);
  terrain.regen(0, 1400);
  const colliders = [];
  const namor = buildAirfield(scene, colliders, { x: 0, y: 0, z: 0 }, { code: 'NMR', name: 'Namor International', rwLen: 3000, termLen: 220, gateZ: [60, 140, 215], towerZ: -110, hangars: [300, 460, 620], apronZ0: -60, apronZ1: 360 });
  const alg = buildAirfield(scene, colliders, { x: ALG.x, y: ALG.h, z: ALG.z }, { code: 'ALG', name: 'Alg International', rwLen: 2400, termLen: 150, gateZ: [-60, 30], towerZ: -140, hangars: [250], apronZ0: -220, apronZ1: 200, connectors: [-900, -300, 300, 900] });
  const town = buildTown(scene, colliders);
  buildCarPark(scene, colliders, { x: 0, y: 0, z: 0 }, namor.terminal.z0, namor.terminal.z1);
  for (const z of [-760, -720, -680]) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 16, 20), new THREE.MeshLambertMaterial({ color: 0xe8e8e8 })); t.position.set(-320, 8, z); scene.add(t);
    addCollider(colliders, -332, -308, z - 12, z + 12, 0, 16, 'a fuel tank');
  }
  // windsock: swings to the wind direction and lifts with wind speed
  const sockPivot = new THREE.Group(), sockTilt = new THREE.Group();
  { const pole = new THREE.Mesh(new THREE.BoxGeometry(0.5, 10, 0.5), new THREE.MeshLambertMaterial({ color: 0xdddddd })); pole.position.set(55, 5, 1200); scene.add(pole);
    const sock = new THREE.Mesh(new THREE.ConeGeometry(1.1, 5, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 2.5), new THREE.MeshLambertMaterial({ color: 0xff7a1a, side: THREE.DoubleSide }));
    sockTilt.add(sock); sockPivot.add(sockTilt); sockPivot.position.set(55, 9.8, 1200); scene.add(sockPivot); }
  const clouds = buildClouds(scene);

  const FX = {
    fire: new Particles(scene, 4500, THREE.AdditiveBlending, -3, 0.6),
    smoke: new Particles(scene, 5000, THREE.NormalBlending, -1.2, 0.3),
    sparks: new Particles(scene, 2500, THREE.AdditiveBlending, 9.8, 0.05),
    blast: new Particles(scene, 8000, THREE.NormalBlending, 2.5, 0.75),
    flakes: new Particles(scene, 3500, THREE.NormalBlending, 0, 0),
    light: new THREE.PointLight(0xff7a2a, 0, 700, 1)
  };
  scene.add(FX.light);
  FX.smoke.points.renderOrder = 1; FX.blast.points.renderOrder = 1; FX.flakes.points.renderOrder = 1;
  FX.fire.points.renderOrder = 2; FX.sparks.points.renderOrder = 3;
  Wreck.listener = camera.position; Wreck.colliders = colliders;

  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
  scene.add(shadow);
  // landing-light pool on the ground ahead of the aircraft (night)
  const beamTex = canvasTex(128, 128, (x) => { const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,244,214,0.95)'); g.addColorStop(0.5, 'rgba(255,236,190,0.35)'); g.addColorStop(1, 'rgba(255,230,170,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); });
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 }));
  beam.visible = false; scene.add(beam);

  const models = { a330: buildAircraftModel('a330'), b747: buildAircraftModel('b747'), cargo: buildAircraftModel('cargo') };
  for (const k in models) scene.add(models[k].root);
  const traffic = new Traffic(scene, namor, alg, colliders);
  shadowize(scene);
  terrain.mesh.castShadow = false; terrain.trees.receiveShadow = false;

  // ---------------------------------------------------------------- post-processing: bloom (lights, fire, sun glints)
  const Post = (() => {
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), sc = new THREE.Scene(); sc.add(quad);
    const vs = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    const mk = (uniforms, fs) => new THREE.ShaderMaterial({ uniforms, vertexShader: vs, fragmentShader: fs, depthTest: false, depthWrite: false });
    const mBright = mk({ t: { value: null }, thr: { value: 0.8 } }, 'uniform sampler2D t; uniform float thr; varying vec2 vUv; void main(){ vec3 c = texture2D(t, vUv).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(thr, thr + 0.3, l), 1.0); }');
    const mBlur = mk({ t: { value: null }, d: { value: new THREE.Vector2() } }, `uniform sampler2D t; uniform vec2 d; varying vec2 vUv;
      void main(){ vec3 c = texture2D(t, vUv).rgb * 0.227;
        c += (texture2D(t, vUv + d * 1.385).rgb + texture2D(t, vUv - d * 1.385).rgb) * 0.316;
        c += (texture2D(t, vUv + d * 3.231).rgb + texture2D(t, vUv - d * 3.231).rgb) * 0.0703; gl_FragColor = vec4(c, 1.0); }`);
    const mFinal = mk({ a: { value: null }, b: { value: null }, s: { value: 0.5 } }, 'uniform sampler2D a; uniform sampler2D b; uniform float s; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(a, vUv).rgb + texture2D(b, vUv).rgb * s, 1.0); }');
    let main = null, A = null, B = null, W = 0, Hh = 0, ok = true;
    const v2 = new THREE.Vector2();
    function size() {
      renderer.getDrawingBufferSize(v2);
      if (v2.x === W && v2.y === Hh && main) return;
      W = v2.x; Hh = v2.y;
      for (const r of [main, A, B]) if (r) r.dispose();
      main = renderer.capabilities.isWebGL2 ? new THREE.WebGLMultisampleRenderTarget(W, Hh) : new THREE.WebGLRenderTarget(W, Hh);
      if (main.isWebGLMultisampleRenderTarget) main.samples = 4;
      const o = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
      A = new THREE.WebGLRenderTarget(Math.max(2, W >> 2), Math.max(2, Hh >> 2), o); B = new THREE.WebGLRenderTarget(Math.max(2, W >> 2), Math.max(2, Hh >> 2), o);
    }
    const pass = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(sc, cam); };
    function render(scn, camr, strength, thr) {
      if (!ok) { renderer.render(scn, camr); return; }
      try {
        size();
        renderer.setRenderTarget(main); renderer.render(scn, camr);
        mBright.uniforms.t.value = main.texture; mBright.uniforms.thr.value = thr; pass(mBright, A);
        for (let i = 0; i < 2; i++) {
          mBlur.uniforms.t.value = A.texture; mBlur.uniforms.d.value.set((1 + i) / A.width, 0); pass(mBlur, B);
          mBlur.uniforms.t.value = B.texture; mBlur.uniforms.d.value.set(0, (1 + i) / A.height); pass(mBlur, A);
        }
        mFinal.uniforms.a.value = main.texture; mFinal.uniforms.b.value = A.texture; mFinal.uniforms.s.value = strength; pass(mFinal, null);
      } catch (e) { ok = false; renderer.setRenderTarget(null); renderer.render(scn, camr); }
    }
    return { render };
  })();

  // ---------------------------------------------------------------- environment: season + time of day
  const lerp3 = (a, n) => n <= 0.55 ? a[0] + (a[1] - a[0]) * (n / 0.55) : a[1] + (a[2] - a[1]) * ((n - 0.55) / 0.45);
  const _c1 = new THREE.Color(), _c2 = new THREE.Color();
  const col3 = (hexes, n, out) => { if (n <= 0.55) { _c1.set(hexes[0]); _c2.set(hexes[1]); out.copy(_c1).lerp(_c2, n / 0.55); } else { _c1.set(hexes[1]); _c2.set(hexes[2]); out.copy(_c1).lerp(_c2, (n - 0.55) / 0.45); } };
  let nightLevel = 0;
  function applyEnv() {
    const w = opts.winter;
    if (terrain.winter !== w) terrain.setWinter(w);
    const n = nightLevel = skyObj.setEnv(w, opts.tod);
    setNightLevel(n);
    namor.snow.visible = w; alg.snow.visible = w;
    hemi.intensity = lerp3([w ? 0.95 : 0.85, 0.5, 0.24], n);
    col3([w ? 0xdfe8f2 : 0xcfe3ff, 0xffd8b0, 0x5a6fa0], n, hemi.color); col3([w ? 0x9aa3ad : 0x5a6b45, 0x3a3440, 0x1a2030], n, hemi.groundColor);
    sunLight.intensity = lerp3([w ? 0.75 : 0.95, 0.55, 0], n); col3([0xfff0d4, 0xff9a58, 0x222222], n, sunLight.color);
    sunLight.position.copy(skyObj.sunDir).multiplyScalar(1000);
    moonLight.intensity = n > 0.55 ? 0.55 * (n - 0.55) / 0.45 : 0; moonLight.position.copy(skyObj.moonDir).multiplyScalar(1000);
    col3([w ? 0xcdd3da : 0xffffff, 0xf0b898, 0x232c40], n, clouds.userData.mat.color);
    clouds.userData.mat.opacity = w ? 0.92 : 0.8;
    terrain.water.material.color.set(w ? 0x3d5f78 : 0x1f6a96).multiplyScalar(1 - 0.78 * n);
    FX.flakes.clear();
    syncOptUI();
  }

  // ---------------------------------------------------------------- state
  let mode = 'menu';           // menu | flying | crashed
  let selected = 'a330';
  let P = null, cfg = null, model = null, wreck = null;
  let paused = false, camMode = 0, helpUntil = 0, mapMode = 0;
  const camQ = new Quat();
  let wreckCam = { angle: 0, dist: 110, center: new Vec() };
  let menuAngle = 0, crashT = 0, orbitAngle = 0;
  const mouse = { x: 0, y: 0 };
  const look = { yaw: 0, pitch: 0, on: false };
  const trail = []; let trailT = 0;
  const fr = []; let frT = 0;          // flight recorder: last ~10 s of flight for the crash replay
  let replay = null;
  const WIND_SPEED = { calm: 0, breeze: 4.5, strong: 9 };
  const windV = new Vec(), _va = new Vec();

  // wind at the aircraft: steady part (weaker near the ground) + gusts + some vertical turbulence
  function updateWind() {
    const base = WIND_SPEED[opts.wind] || 0;
    if (!base) { windV.set(0, 0, 0); WIND.x = WIND.y = WIND.z = 0; WIND.speed = 0; return; }
    const agl = Math.max(0, P.pos.y - groundHeight(P.pos.x, P.pos.z)), t = P.time;
    const sp = base * (0.6 + 0.4 * Math.min(1, agl / 250)), psi = P.windFrom;
    const g1 = vnoise(t * 0.31, 3.7) - 0.5, g2 = vnoise(t * 0.27, 9.1) - 0.5, g3 = vnoise(t * 0.45, 5.3) - 0.5;
    const s = sp * (1 + g1 * 0.7), turb = base * 0.45;
    windV.set(-Math.sin(psi) * s + g2 * turb, agl > 8 ? g3 * turb * 0.7 * Math.min(1, agl / 60) : 0, Math.cos(psi) * s + g1 * turb * 0.5);
    WIND.x = windV.x; WIND.y = windV.y; WIND.z = windV.z; WIND.speed = s; WIND.dir = psi;
  }

  function newState(id) {
    selected = id;
    cfg = AIRCRAFT[id]; model = models[id];
    P = {
      id, pos: new Vec(0, cfg.ride, 1380), quat: new Quat(), vel: new Vec(), w: new Vec(),
      thr: 0, throttle: 0, flaps: 2, gearPos: 1, gearTarget: 1,
      inPitch: 0, inRoll: 0, inRudder: 0, trim: 0.08, assist: true, parkBrake: true, brake: 0, steer: 0, autoBrake: false,
      onGround: true, wheelOn: false, airT: 0, nz: 1, nzAero: 1, alpha: 0, beta: 0, V: 0, CL: 0, time: 0,
      cs: cfg.contacts.map(() => ({ in: false })), gpws: 0, lastBeep: 0, collT: 0, landed: false, c1: false, c2: false,
      A: 0, flapPos: 2, rev: 0, revCmd: false, sb: 0, sbCmd: false, spoilVis: 0, windFrom: Math.random() * Math.PI * 2
    };
    fr.length = 0;
    windV.set(0, 0, 0);
    camQ.copy(P.quat);
    for (const k in models) models[k].root.visible = (k === id);
    model.reset();
    model.setGear(1);
    Sound.setProfile(cfg.sound);
    trail.length = 0;
    syncModel();
  }

  function syncModel() {
    model.root.position.copy(P.pos);
    model.root.quaternion.copy(P.quat);
  }
  const camDist = pt => camera.position.distanceTo(pt);

  // ---------------------------------------------------------------- V-speeds (MSFS-style bugs / limits)
  function vSpeeds() {
    const c = cfg, fl = P.flaps;
    const clmax = c.cl0 + c.flapCL[fl] + c.a * (c.alphaS + fl * 0.008);
    const vs = Math.sqrt(2 * c.mass * G / (1.225 * c.S * clmax)) * KT;
    const vr = vs * 1.18;
    return { vs, vsw: vs * 1.08, v1: vr - 5, vr, v2: vr + 8, vmax: Math.min(c.vmo, c.vfe[fl], P.gearPos > 0.05 ? c.vle : 999) };
  }

  // ---------------------------------------------------------------- input
  const keys = {};
  const PREVENT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'PageUp', 'PageDown']);
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey) return;
    keys[e.code] = true;
    if (!e.repeat) onKey(e.code);
    if (PREVENT.has(e.code)) e.preventDefault();
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; look.on = false; });
  addEventListener('wheel', e => {
    if (mode === 'flying' && !paused && !AP.on) P.throttle = clamp(P.throttle - Math.sign(e.deltaY) * 0.05, 0, 1);
    if (mode === 'replay' && replay) replay.dist = clamp(replay.dist + Math.sign(e.deltaY) * 14, 30, 450);
  }, { passive: true });
  addEventListener('contextmenu', e => { if (mode !== 'menu') e.preventDefault(); });
  addEventListener('mousedown', e => { if (e.button === 2 && mode !== 'menu') look.on = true; });
  addEventListener('mouseup', e => { if (e.button === 2) look.on = false; });
  addEventListener('mousemove', e => {
    mouse.x = clamp((e.clientX / window.innerWidth - 0.5) * 2, -1, 1);
    mouse.y = clamp((e.clientY / window.innerHeight - 0.5) * 2, -1, 1);
    if (look.on) { look.yaw = clamp(look.yaw + e.movementX * 0.0045, -3.0, 3.0); look.pitch = clamp(look.pitch - e.movementY * 0.0045, -1.3, 1.3); }
  });
  const stickCurve = v => { const dz = 0.07, a = Math.abs(v); return a < dz ? 0 : Math.sign(v) * Math.pow((a - dz) / (1 - dz), 1.4); };
  const CAM_NAMES = ['Chase camera', 'Cockpit camera', 'Control tower camera', 'Orbit camera'], AP_CAM_NAMES = ['Cinematic (auto)', 'Chase camera', 'Cockpit camera', 'Control tower camera', 'Orbit camera'];

  function onKey(k) {
    if (mode === 'menu') {
      if (k === 'Enter') startFlight();
      if (k === 'ArrowLeft' || k === 'ArrowRight') selectAircraft(IDS[(IDS.indexOf(selected) + (k === 'ArrowRight' ? 1 : IDS.length - 1)) % IDS.length]);
      return;
    }
    if (mode === 'replay') { if (k === 'KeyR') restart(); else if (k === 'Escape' || k === 'Space' || k === 'Enter') endReplay(); return; }
    if (mode === 'crashed' && k === 'Enter') { startReplay(); return; }
    if (k === 'KeyR') { restart(); return; }
    if (k === 'Escape') { showMenu(); return; }
    if (k === 'KeyH') { helpUntil = helpUntil > performance.now() ? 0 : performance.now() + 1e9; updateHelp(); return; }
    if (k === 'KeyM') { mapMode = (mapMode + 1) % 3; syncMapUI(); return; }
    if (k === 'KeyC') {
      if (AP.on) { AP.camSel = (AP.camSel + 1) % 5; toast(AP_CAM_NAMES[AP.camSel]); }
      else { setCam((camMode + 1) % 4); toast(CAM_NAMES[camMode]); }
      return;
    }
    if (k === 'KeyT') { opts.winter = !opts.winter; saveOpts(); applyEnv(); toast(opts.winter ? 'Winter' : 'Summer'); return; }
    if (k === 'KeyN') { opts.tod = { day: 'dusk', dusk: 'night', night: 'day' }[opts.tod]; saveOpts(); applyEnv(); toast({ day: 'Daytime', dusk: 'Dusk', night: 'Night' }[opts.tod]); return; }
    if (mode !== 'flying') return;
    if (k === 'KeyP') { paused = !paused; $('paused').classList.toggle('hidden', !paused); return; }
    if (k === 'KeyX') { if (AP.on) apStop('Auto-flight off — you have control'); else apStart(); return; }
    if (k === 'KeyO') { opts.mouse = !opts.mouse; saveOpts(); syncOptUI(); toast(opts.mouse ? 'Mouse control ON — move the mouse from the screen centre' : 'Mouse control OFF'); return; }
    if (AP.on) return;
    if (k === 'KeyG') {
      if (P.gearTarget === 1 && P.onGround) { toast('Gear stays down on the ground'); return; }
      P.gearTarget = 1 - P.gearTarget; toast(P.gearTarget ? 'Gear DOWN' : 'Gear UP'); return;
    }
    if (k === 'KeyF') { P.flaps = Math.min(3, P.flaps + 1); toast('Flaps ' + P.flaps); }
    if (k === 'KeyV') { P.flaps = Math.max(0, P.flaps - 1); toast('Flaps ' + P.flaps); }
    if (k === 'KeyB') { P.parkBrake = !P.parkBrake; toast(P.parkBrake ? 'Parking brake ON' : 'Parking brake OFF'); }
    if (k === 'KeyK') { P.sbCmd = !P.sbCmd; toast(P.sbCmd ? 'Speedbrake / spoilers OUT' : 'Speedbrake / spoilers IN'); }
    if (k === 'KeyY') { P.assist = !P.assist; toast(P.assist ? 'Flight assist ON (fly-by-wire)' : 'Flight assist OFF — manual flying, stalls possible'); }
    if (k === 'Comma') P.trim = clamp(P.trim - 0.02, -0.5, 0.5);
    if (k === 'Period') P.trim = clamp(P.trim + 0.02, -0.5, 0.5);
    if (k.startsWith('Digit')) { const n = parseInt(k.slice(5), 10); if (n >= 1) P.throttle = (n - 1) / 8; else P.throttle = 0; }
  }
  function setCam(m) { if (camMode !== m) { camMode = m; camera.fov = 62; camera.updateProjectionMatrix(); lastDist = -1; } }

  function updateControls(dt) {
    let pi = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0);
    let ro = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    const ru = (keys.KeyE || keys.ArrowRight ? 1 : 0) - (keys.KeyQ || keys.ArrowLeft ? 1 : 0);
    if (AP.on) {
      if (pi !== 0 || ro !== 0) apStop('Auto-flight off — you have control');
      else { apUpdate(dt); P.brake = approach(P.brake, P.autoBrake ? 1 : 0, 6 * dt); systems(dt); return; }
    }
    P.revCmd = !!keys.KeyZ;
    if (opts.mouse && !look.on) { pi = clamp(pi + stickCurve(mouse.y), -1, 1); ro = clamp(ro + stickCurve(mouse.x), -1, 1); }
    P.inPitch = approach(P.inPitch, pi, (pi !== 0 ? 2.2 : 4) * dt * (opts.mouse ? 2 : 1));
    P.inRoll = approach(P.inRoll, ro, (ro !== 0 ? 2.6 : 4) * dt * (opts.mouse ? 2 : 1));
    P.inRudder = approach(P.inRudder, ru, (ru !== 0 ? 2.5 : 4) * dt);
    if (keys.ArrowUp || keys.ShiftLeft || keys.ShiftRight || keys.PageUp || keys.Equal || keys.NumpadAdd) P.throttle = Math.min(1, P.throttle + 0.5 * dt);
    if (keys.ArrowDown || keys.PageDown || keys.Minus || keys.NumpadSubtract) P.throttle = Math.max(0, P.throttle - 0.5 * dt);
    P.brake = approach(P.brake, keys.Space ? 1 : 0, 6 * dt);
    if (P.parkBrake && P.throttle > 0.4) { P.parkBrake = false; toast('Parking brake released'); }
    systems(dt);
  }
  // slow-moving systems: thrust reversers, speedbrake, flap travel, landing gear
  function systems(dt) {
    const cmd = P.revCmd && P.wheelOn;
    if (cmd) P.throttle = 0.75; else if (P.revWas) P.throttle = 0;
    P.revWas = cmd;
    P.rev = approach(P.rev, cmd ? 1 : 0, dt * 1.4);
    P.sb = approach(P.sb, P.sbCmd ? 1 : 0, dt * 1.6);
    P.flapPos = approach(P.flapPos, P.flaps, dt * 0.5);
    P.gearPos = approach(P.gearPos, P.gearTarget, dt / 5);
  }

  // ---------------------------------------------------------------- auto-flight
  // Takeoff -> climb -> left-hand circuit over the valley and the sea -> ILS-style approach -> landing -> stop.
  const AP = { on: false, phase: 'off', wp: 0, t: 0, camT: 0, ci: 0, camSel: 0 };
  const WPS = [
    { x: 0, z: -3300, alt: 1220, spd: 1.0 }, { x: -4600, z: -3600, alt: 1220, spd: 1.0 },
    { x: -4600, z: 9500, alt: 1000, spd: 0.95 }, { x: -2600, z: 12600, alt: 700, spd: 0.8 }
  ];
  const PHASE_TXT = { roll: 'Take-off roll', rotate: 'Rotate', nav: 'Climb / circuit', final: 'Final approach', rollout: 'Landing roll', done: 'Complete' };
  function apStart() {
    AP.on = true; AP.wp = 0; AP.t = 0; AP.camT = 0; AP.ci = 0; AP.camSel = 0;
    AP.phase = P.onGround && P.V < 8 ? 'roll' : (P.pos.z < 0 ? 'nav' : 'final');
    if (AP.phase === 'nav') AP.wp = P.pos.x > -2000 ? 1 : 2;
    P.assist = true; P.parkBrake = false;
    toast('Auto-flight engaged — sit back and watch  (C = choose camera)', 4000);
  }
  function apStop(msg) { AP.on = false; AP.phase = 'off'; P.autoBrake = false; P.revCmd = false; if (msg) toast(msg, 3000); }
  function apBearing(x, z) { return Math.atan2(x - P.pos.x, -(z - P.pos.z)); }
  // ground steering on the runway; the beta term holds rudder against weathervaning in a crosswind
  function apSteer(hdg) { P.inRudder = clamp(-(P.pos.x * 0.012) - P.vel.x * 0.08 - wrapPi(hdg) * 3.0 - clamp(P.beta, -0.3, 0.3) * 1.6 / cfg.rudder * clamp((P.A / cfg.vRef) ** 2, 0, 1), -1, 1); }

  function apUpdate(dt) {
    const c = cfg, V = P.A, GS = P.V, kt = V * KT;     // V = airspeed, GS = ground speed
    fwdW.set(0, 0, -1).applyQuaternion(P.quat); rW.set(1, 0, 0).applyQuaternion(P.quat);
    const hdg = Math.atan2(fwdW.x, -fwdW.z), pitch = Math.asin(clamp(fwdW.y, -1, 1)), bank = Math.asin(clamp(-rW.y, -1, 1));
    const gh = groundHeight(P.pos.x, P.pos.z), agl = P.pos.y - gh - c.ride, alt = P.pos.y - c.ride, vs = P.vel.y;
    const vsp = vSpeeds(), v2 = vsp.v2 / KT;
    AP.t += dt;
    P.parkBrake = false; P.autoBrake = false; P.revCmd = false; P.sbCmd = false;
    apCamera(dt, agl);
    let vsT = 0, hdgT = hdg, spdT = c.cruiseV, fixedThr = -1;

    if (AP.phase === 'roll') {
      P.throttle = 1; P.inPitch = 0; P.inRoll = 0; apSteer(hdg);
      if (kt >= vsp.vr) AP.phase = 'rotate';
      return;
    }
    if (AP.phase === 'rotate') {
      P.throttle = 1; P.inRoll = 0; apSteer(hdg);
      P.inPitch = clamp((12 - pitch * 57.3) * 0.06, 0, 0.55);
      if (!P.onGround) { AP.phase = 'nav'; AP.t = 0; AP.wp = 0; }
      return;
    }
    if (AP.phase === 'rollout') {
      P.throttle = 0; P.inRoll = 0; apSteer(hdg); P.inPitch = -0.1;
      P.autoBrake = GS > 1.5; P.revCmd = GS > 32;
      if (GS < 1.5) { AP.phase = 'done'; P.parkBrake = true; apStop('Landed — auto-flight complete. Press R to fly again.'); }
      return;
    }

    if (AP.phase === 'nav') {
      const wp = WPS[AP.wp];
      hdgT = apBearing(wp.x, wp.z);
      let altT = wp.alt; spdT = c.cruiseV * wp.spd;
      for (let t = 5; t <= 45; t += 5) { const th = terrainHeight(P.pos.x + P.vel.x * t, P.pos.z + P.vel.z * t); if (th + 380 > altT) altT = th + 380; }
      if (AP.wp === 0 && agl < 450) { vsT = Math.min(clamp(8 + (V - v2) * 0.35, 2, 13), 1 + AP.t * 1.2); fixedThr = 1; }
      else vsT = clamp((altT - alt) * 0.1, -6, 12);
      if (P.gearTarget === 1 && agl > 30 && vs > 1) P.gearTarget = 0;
      if (P.flaps >= 2 && agl > 150 && kt > vsp.v2 + 8) P.flaps = 1;
      if (P.flaps === 1 && agl > 350 && kt > vsp.v2 + 28) P.flaps = 0;
      if (Math.hypot(wp.x - P.pos.x, wp.z - P.pos.z) < (AP.wp === 0 ? 1900 : 1500)) { AP.wp++; if (AP.wp >= WPS.length) AP.phase = 'final'; }
    } else if (AP.phase === 'final') {
      const zrem = P.pos.z - 1500, x = P.pos.x;
      // localiser: steer the ground track (not the nose) so the aircraft crabs into a crosswind and stays on the centreline
      const trk = GS > 20 ? Math.atan2(P.vel.x, -P.vel.z) : hdg;
      const trkT = clamp(-0.0016 * x, -0.6, 0.6);
      hdgT = hdg + wrapPi(trkT - trk);
      spdT = c.vApp + clamp((zrem - 3000) / 9000, 0, 1) * 25;
      if (zrem < 13500 && P.flaps < 1) P.flaps = 1;
      if (zrem < 9500 && P.flaps < 2) P.flaps = 2;
      if (zrem < 6500 && P.flaps < 3) P.flaps = 3;
      if (zrem < 10500) P.gearTarget = 1;
      const gs = Math.max(0, zrem) * 0.0559 + 12;
      if (zrem > 12800) vsT = clamp((700 - alt) * 0.1, -6, 6);
      else vsT = clamp(-GS * 0.0559 + (gs - alt) * 0.12, -8, 3);
      if (agl < 16) vsT = -(0.45 + agl * 0.1);
      if (P.onGround && agl < 3) { AP.phase = 'rollout'; return; }
    }
    const bankT = AP.phase === 'final' ? clamp(wrapPi(hdgT - hdg) * 2.0, -0.4, 0.4) : clamp(wrapPi(hdgT - hdg) * 1.4, -0.5, 0.5);
    P.inRoll = clamp((bankT - bank) * 3, -1, 1);
    P.inPitch = clamp((vsT - vs) * 0.35, -1, 1);
    if (pitch * 57.3 > (agl < 40 ? 10 : 16) && P.inPitch > 0) P.inPitch = 0;
    P.inRudder = 0;
    P.throttle = fixedThr >= 0 ? fixedThr : clamp(0.3 + 0.032 * vsT + (spdT - V) * 0.05, 0.1, 1);
    if (AP.phase === 'final') { P.throttle = clamp(0.32 + (spdT - V) * 0.06 + (vsT > 0 ? vsT * 0.02 : 0), 0, 1); if (agl < 7) P.throttle = 0; }
    // crosswind landing: kick the nose straight with rudder just before touchdown, wings level
    if (AP.phase === 'final' && agl < 9) { P.inRudder = clamp(-wrapPi(hdg) * 4, -1, 1); P.inRoll = clamp((clamp(-P.vel.x * 0.05 - P.pos.x * 0.003, -0.08, 0.08) - bank) * 3, -1, 1); }
  }

  function apCamera(dt, agl) {
    AP.camT += dt;
    if (AP.camSel > 0) { setCam(AP.camSel - 1); return; }
    let m = camMode;
    if (AP.phase === 'roll') m = 0;
    else if (AP.phase === 'rotate' || (AP.phase === 'nav' && AP.wp === 0 && AP.t < 14)) m = 2;
    else if ((AP.phase === 'final' && agl < 150) || AP.phase === 'rollout') m = 2;
    else {
      const cyc = [0, 3, 1, 0, 3], dur = [22, 14, 12, 18, 12];
      if (AP.camT > dur[AP.ci]) { AP.ci = (AP.ci + 1) % cyc.length; AP.camT = 0; }
      m = cyc[AP.ci];
    }
    setCam(m);
  }

  // ---------------------------------------------------------------- physics
  const H = 1 / 120;
  const qInv = new Quat(), vb = new Vec(), fwdW = new Vec(), rW = new Vec(), uW = new Vec(), vd = new Vec(), liftDir = new Vec(),
    F = new Vec(), tau = new Vec(), aeroF = new Vec(), tb = new Vec(), _ax2 = new Vec(), _dq2 = new Quat(),
    _p = new Vec(), _rr = new Vec(), _vpt = new Vec(), _fw = new Vec(), _lat = new Vec(), _wW = new Vec(), _fc = new Vec(), _tc = new Vec();

  function physics(h) {
    const c = cfg, q = P.quat;
    P.time += h;
    qInv.copy(q).invert();
    const GS = P.vel.length(); P.V = GS;
    updateWind();
    _va.copy(P.vel).sub(windV);
    const V = _va.length(); P.A = V;       // V = airspeed from here on
    vb.copy(_va).applyQuaternion(qInv);
    let alpha = 0, beta = 0;
    if (V > 3) { alpha = Math.atan2(-vb.y, Math.max(-vb.z, 0.5)); beta = Math.atan2(vb.x, Math.max(-vb.z, 0.5)); }
    P.alpha = alpha; P.beta = beta;
    fwdW.set(0, 0, -1).applyQuaternion(q); rW.set(1, 0, 0).applyQuaternion(q); uW.set(0, 1, 0).applyQuaternion(q);
    const rho = 1.225 * Math.exp(-Math.max(P.pos.y, 0) / 8500);
    const qd = 0.5 * rho * V * V;
    const fp = P.flapPos, fi = Math.min(2, Math.floor(fp)), ff = fp - fi;
    const cl0 = c.cl0 + c.flapCL[fi] + (c.flapCL[fi + 1] - c.flapCL[fi]) * ff, flapCD = c.flapCD[fi] + (c.flapCD[fi + 1] - c.flapCD[fi]) * ff;
    const aS = c.alphaS + fp * 0.008;
    let CL;
    if (alpha > aS) CL = Math.max(0.45, cl0 + c.a * aS - (alpha - aS) * 3.0);
    else if (alpha < -aS) CL = Math.min(0, cl0 - c.a * aS + (-aS - alpha) * 3.0);
    else CL = cl0 + c.a * alpha;
    const spoil = P.wheelOn && (P.thr < 0.25 || P.rev > 0.5 || P.sb > 0.5);
    if (spoil) CL *= 0.35; else CL *= 1 - 0.18 * P.sb;
    P.spoil = spoil;
    P.CL = CL;
    const stalled = Math.abs(alpha) > aS;
    const CD = c.cd0 + c.k * CL * CL + flapCD + P.gearPos * c.gearDrag + (spoil ? 0.07 : 0.05 * P.sb) + (stalled ? (Math.abs(alpha) - aS) * 2.0 : 0);

    F.set(0, -c.mass * G, 0); tau.set(0, 0, 0);
    aeroF.set(0, 0, 0);
    if (V > 0.5) {
      vd.copy(_va).multiplyScalar(1 / V);
      liftDir.crossVectors(rW, vd);
      const ll = liftDir.length();
      if (ll > 0.1) aeroF.copy(liftDir).multiplyScalar(qd * c.S * CL / ll);
      aeroF.addScaledVector(rW, -qd * c.S * 0.9 * clamp(beta, -0.5, 0.5));
      F.add(aeroF);
      F.addScaledVector(vd, -qd * c.S * CD);
    }
    P.thr += clamp(P.throttle - P.thr, -0.9 * h, 0.35 * h);
    const T = P.thr * c.thrust * Math.max(0, 1 - (V / c.vmax) * (V / c.vmax)) * Math.pow(rho / 1.225, 0.75);
    F.addScaledVector(fwdW, T * (1 - 1.5 * P.rev));

    groundForces(h);
    if (mode !== 'flying') return;

    const auth = clamp((V / c.vRef) * (V / c.vRef), 0, 1.25);
    const elev = P.inPitch;
    let qT;
    const bank = Math.asin(clamp(-rW.y, -1, 1));
    if (P.onGround) {
      qT = elev * 0.2 * auth;
    } else if (P.assist) {
      const gam = V > 20 ? Math.asin(clamp(_va.y / V, -1, 1)) : 0;
      const cb = Math.max(0.5, Math.sqrt(Math.max(0, 1 - rW.y * rW.y)));
      const nT = clamp(Math.cos(gam) / cb + elev * (elev > 0 ? 1.6 : 1.2), -0.3, 0.8 * c.gLimit);
      const ar = clamp((nT * c.mass * G / Math.max(qd * c.S, 5e3) - cl0) / c.a, -0.12, 0.9 * aS);
      qT = clamp(auth * 2.0 * (ar - alpha), -0.4, 0.4);
    } else {
      const ac = clamp(elev + P.trim, -1, 1) * 0.3;
      qT = clamp(auth * 2.0 * (ac - alpha), -0.4, 0.4);
    }
    if (alpha > aS && !P.onGround) qT -= (alpha - aS) * 3.0;
    let pT;
    if (P.assist) {
      if (Math.abs(P.inRoll) > 0.03) { pT = P.inRoll * c.rollRate; if (bank * P.inRoll > 0 && Math.abs(bank) > 1.15) pT = 0; }
      else pT = Math.abs(bank) > 0.6 ? -Math.sign(bank) * 0.3 * Math.min(1, (Math.abs(bank) - 0.6) * 3) : 0;
    } else pT = P.inRoll * c.rollRate;
    pT *= auth;
    const rT = auth * (P.inRudder * c.rudder + beta * 1.6);
    const kk = 3 * auth + 0.25;
    P.w.x += (qT - P.w.x) * Math.min(1, kk * h);
    P.w.z += (-pT - P.w.z) * Math.min(1, kk * h);
    P.w.y += (-rT - P.w.y) * Math.min(1, kk * h);
    tb.copy(tau).applyQuaternion(qInv);
    P.w.x += tb.x / c.Ix * h; P.w.y += tb.y / c.Iy * h; P.w.z += tb.z / c.Iz * h;

    P.vel.addScaledVector(F, h / c.mass);
    P.pos.addScaledVector(P.vel, h);
    const wl = P.w.length();
    if (wl > 1e-6) { _ax2.copy(P.w).multiplyScalar(1 / wl); _dq2.setFromAxisAngle(_ax2, wl * h); q.multiply(_dq2).normalize(); }

    const nzAero = aeroF.dot(uW) / (c.mass * G);
    P.nzAero += (nzAero - P.nzAero) * Math.min(1, 12 * h);
    P.nz += ((F.dot(uW) + c.mass * G * uW.y) / (c.mass * G) - P.nz) * Math.min(1, 10 * h);
    if (!P.onGround) { P.airT += h; if (P.airT > 3) P.landed = false; }

    if (checkHard()) return;
    if (P.nzAero > c.gLimit * 1.18 && !P.onGround) { crash('The wings failed under ' + P.nzAero.toFixed(1) + ' g of load', true); return; }
    if (P.nzAero < -c.gLimit * 0.5 && !P.onGround) { crash('The wings failed under negative g-load', true); return; }
    if (V > c.vmax * 1.3) { crash('The aircraft broke up — far over its maximum speed', true); return; }
    if (P.pos.y > 16000) { crash('The aircraft flew far too high and lost control', true); return; }
  }

  function groundForces(h) {
    const c = cfg, q = P.quat;
    _wW.copy(P.w).applyQuaternion(q);
    let anyWheel = false, anyAny = false;
    const brake = Math.max(P.brake, P.parkBrake ? 1 : 0);
    const grip = opts.winter ? 0.72 : 1;
    for (let i = 0; i < c.contacts.length; i++) {
      const ct = c.contacts[i], st = P.cs[i];
      if (ct.type === 'wheel' && P.gearPos < 0.97) { st.in = false; continue; }
      _p.copy(ct.p).applyQuaternion(q).add(P.pos);
      const gh = groundHeight(_p.x, _p.z);
      const comp = gh - _p.y;
      if (comp <= 0) { st.in = false; continue; }
      _rr.copy(_p).sub(P.pos);
      _vpt.crossVectors(_wW, _rr).add(P.vel);
      _fw.set(0, 0, -1);
      if (ct.steer) _fw.applyAxisAngle(_ax2.set(0, 1, 0), -P.steer);
      _fw.applyQuaternion(q); _fw.y = 0;
      if (_fw.lengthSq() < 1e-6) _fw.set(0, 0, -1);
      _fw.normalize();
      _lat.set(-_fw.z, 0, _fw.x);
      const vf = _vpt.x * _fw.x + _vpt.z * _fw.z, vl = _vpt.x * _lat.x + _vpt.z * _lat.z;
      if (!st.in) {
        st.in = true;
        const sink = -_vpt.y, cd = camDist(_p);
        if (ct.type === 'wheel') {
          const slope = Math.abs(terrainHeight(_p.x + 8, _p.z) - gh) + Math.abs(terrainHeight(_p.x, _p.z + 8) - gh);
          if (sink > c.sinkCrash) { crash('The landing gear collapsed on a ' + Math.round(sink * FPM) + ' ft/min impact', false); return; }
          if (Math.abs(vl) > 11 && P.V > 15) { crash('The landing gear sheared off — touched down sideways', false); return; }
          if (slope > 3 && P.V > 40 && gh > 2 && !airfieldAt(_p.x, _p.z)) { crash('Hit rising terrain at ' + Math.round(P.V * KT) + ' kt', false); return; }
          if (P.airT > 1.5 && !P.landed) {
            P.landed = true;
            const fp = Math.round(sink * FPM);
            toast(sink < 0.8 ? 'Butter! ' + fp + ' ft/min' : sink < 1.6 ? 'Smooth touchdown — ' + fp + ' ft/min' : sink < c.sinkHard ? 'Firm landing — ' + fp + ' ft/min' : 'HARD LANDING — ' + fp + ' ft/min', 3200);
          }
          if (P.airT > 1.5) { P.airT = 0; }
          Sound.thump(sink, cd); Sound.squeal(cd);
          const sn = opts.winter;
          for (let k = 0; k < 8; k++) FX.smoke.emit(_p.x + rnd(-1, 1), gh + 0.3, _p.z + rnd(-1, 1), rnd(-2, 2) + P.vel.x * 0.1, rnd(0.5, 2), rnd(-2, 2) + P.vel.z * 0.1, rnd(1.5, 3), 1.5, 7, sn ? COL.snow0 : [0.8, 0.8, 0.8], sn ? COL.snow1 : [0.7, 0.7, 0.7], 0.5);
        } else {
          if (sink > 4.5) { crash('Crashed on a gear-up landing at ' + Math.round(sink * FPM) + ' ft/min', false); return; }
          Sound.thump(sink, cd);
        }
      }
      if (comp > ct.maxComp) { crash(ct.type === 'wheel' ? 'The ' + ct.name + ' collapsed' : ct.name === 'belly' ? 'The belly slammed into the ground' : 'The engine dug into the ground and the aircraft cartwheeled', false); return; }
      let Fn = ct.k * comp - ct.c * _vpt.y;
      if (Fn < 0) Fn = 0;
      _fc.set(0, Fn, 0);
      if (ct.type === 'wheel') {
        anyWheel = true;
        const Fl = -clamp(vl * c.mass * 4, -grip * Fn, grip * Fn);
        const mu = (0.025 + (ct.brake ? 0.5 * brake : 0)) * (ct.brake && opts.winter ? 0.7 : 1);
        const Ff = -vf / (Math.abs(vf) + 0.3) * mu * Fn;
        _fc.x += _fw.x * Ff + _lat.x * Fl; _fc.z += _fw.z * Ff + _lat.z * Fl;
        if (opts.winter && P.V > 12 && Math.random() < 0.35) {
          FX.blast.emit(_p.x, gh + 0.3, _p.z, _lat.x * rnd(-5, 5) - P.vel.x * 0.1, rnd(1, 4), _lat.z * rnd(-5, 5) - P.vel.z * 0.1, rnd(0.8, 1.6), 0.8, 3, COL.snow0, COL.snow1, 0.5);
        }
      } else {
        const sp = Math.hypot(_vpt.x, _vpt.z);
        if (sp > 0.01) {
          const Ft = Math.min(0.5 * Fn, sp * c.mass * 3);
          _fc.x -= _vpt.x / sp * Ft; _fc.z -= _vpt.z / sp * Ft;
          if (sp > 8 && Math.random() < 0.5) FX.sparks.emit(_p.x, gh + 0.2, _p.z, rnd(-5, 5) - P.vel.x * 0.2, rnd(2, 9), rnd(-5, 5) - P.vel.z * 0.2, rnd(0.3, 0.8), 0.6, 0.2, COL.spark0, COL.spark1, 1);
        }
      }
      anyAny = true;
      F.add(_fc);
      tau.add(_tc.crossVectors(_rr, _fc));
    }
    P.wheelOn = anyWheel; P.onGround = anyAny;
  }
  const airfieldAt = (x, z) => (Math.abs(x) < 700 && Math.abs(z) < 2800) || (Math.abs(x - ALG.x) < 700 && Math.abs(z - ALG.z) < 1800);

  let hardMsgT = 0;
  function checkHard() {
    const q = P.quat;
    const pts = cfg.hard;
    for (let i = 0; i < pts.length + cfg.contacts.length; i++) {
      let name, lp;
      if (i < pts.length) { name = pts[i].name; lp = pts[i].p; }
      else { const ct = cfg.contacts[i - pts.length]; if (ct.type !== 'wheel') continue; name = 'the ' + ct.name; lp = ct.p; }
      _p.copy(lp).applyQuaternion(q).add(P.pos);
      let hit = null, gh = 0;
      if (i < pts.length) {
        gh = groundHeight(_p.x, _p.z);
        if (_p.y < gh) hit = terrainHeight(_p.x, _p.z) < WATER_Y ? 'water' : 'ground';
      }
      if (!hit) {
        for (let k = 0; k < colliders.length; k++) {
          const cl = colliders[k];
          if (_p.x > cl.minX && _p.x < cl.maxX && _p.z > cl.minZ && _p.z < cl.maxZ && _p.y < cl.top && _p.y > cl.base - 5) { hit = cl; break; }
        }
      }
      if (!hit) continue;
      const V = P.V;
      if (V > 6) {
        const kt = Math.round(V * KT);
        let cause;
        if (hit === 'water') cause = 'You crashed into the sea at ' + kt + ' kt';
        else if (hit === 'ground') {
          const th = terrainHeight(_p.x, _p.z);
          cause = th > 40 && !airfieldAt(_p.x, _p.z) ? 'Flew into the mountains at ' + kt + ' kt' : (name.charAt(0).toUpperCase() + name.slice(1)) + ' hit the ground at ' + kt + ' kt';
        } else cause = 'You flew into ' + hit.name + ' at ' + kt + ' kt';
        crash(cause, false);
        return true;
      }
      P.vel.multiplyScalar(0.2); P.w.multiplyScalar(0.2);
      if (hit === 'ground' || hit === 'water') P.pos.y += (gh - _p.y) + 0.02;
      else P.pos.addScaledVector(fwdW, -0.4);
      if (performance.now() - hardMsgT > 2500) { hardMsgT = performance.now(); toast('Collision — slow bump'); }
    }
    return false;
  }

  // ---------------------------------------------------------------- crash
  function crash(cause, inAir) {
    if (mode !== 'flying') return;
    mode = 'crashed';
    AP.on = false; AP.phase = 'off';
    syncModel();
    model.setCockpit(false);
    model.root.updateMatrixWorld(true);
    const speed = P.vel.length();
    wreck = new Wreck(scene, FX, model, P, { inAir });
    wreckCam.center.copy(P.pos);
    wreckCam.angle = Math.atan2(camera.position.x - P.pos.x, camera.position.z - P.pos.z);
    wreckCam.dist = 85;
    crashT = 0;
    $('crashCause').textContent = cause;
    $('crashStats').textContent = 'Speed ' + Math.round(speed * KT) + ' kt · Vertical ' + Math.round(P.vel.y * FPM) + ' ft/min · ' + cfg.name + ' (' + cfg.sub + ')';
    Sound.silence();
    document.body.classList.remove('flying'); $('minimap').classList.add('hidden');
    $('warn').textContent = ''; $('hud').classList.add('hidden');
    if (inAir) toast('MAYDAY — structural failure!', 3000);
  }

  function clearFX() { FX.fire.clear(); FX.smoke.clear(); FX.sparks.clear(); FX.blast.clear(); FX.flakes.clear(); FX.light.intensity = 0; }

  // ---------------------------------------------------------------- crash replay (slow motion, free camera)
  function startReplay() {
    if (!wreck || mode !== 'crashed') return;
    const ws = [wreck, ...traffic.wrecks];
    for (const w of ws) w.beginReplay();
    clearFX();
    const pre = Math.min(8, fr.length / 30), dur = wreck.rec.length ? wreck.rec[wreck.rec.length - 1].t : 0;
    replay = { t: -pre, ws, speed: 0.4, end: Math.min(12, dur), angle: wreckCam.angle, dist: 120, center: new Vec().copy(fr.length ? new Vec().fromArray(fr[Math.max(0, fr.length - 1 - Math.round(pre * 30))].p) : wreck.start.pos) };
    mode = 'replay';
    $('crash').classList.add('hidden'); $('replayBar').classList.remove('hidden'); $('flash').style.opacity = 0;
  }
  function endReplay() {
    if (!replay) return;
    for (const w of replay.ws) w.endReplay();
    replay = null; mode = 'crashed'; crashT = 10;
    $('replayBar').classList.add('hidden'); $('crash').classList.remove('hidden');
  }
  function updateReplay(dt) {
    const r = replay, sdt = dt * r.speed;
    r.t += sdt;
    if (r.t < 0) {
      wreck.showAt(-1);
      const s = fr[clamp(fr.length - 1 + Math.round(r.t * 30), 0, fr.length - 1)];
      if (s) { model.root.position.fromArray(s.p); model.root.quaternion.fromArray(s.q); model.setGear(s.g); model.setSurf(s.f, s.a, s.e, s.r, s.s); r.center.lerp(model.root.position, Math.min(1, dt * 6)); }
      for (const w of traffic.wrecks) { w.showAt(-1); w.model.root.position.copy(w.start.pos).addScaledVector(w.start.vel, r.t); w.model.root.quaternion.copy(w.start.quat); }
    } else {
      for (const w of r.ws) { w.showAt(r.t); w.emitFire(sdt); w.flash = Math.max(0, w.flash - dt * 1.4); }
      r.center.lerp(wreck.center.p, Math.min(1, dt * 3));
      $('flash').style.opacity = wreck.flash;
    }
    $('replayTime').textContent = (r.t < 0 ? '−' : '+') + Math.abs(r.t).toFixed(1) + ' s';
    if (r.t >= r.end) endReplay();
    return sdt;
  }

  function restart() {
    if (replay) endReplay();
    if (wreck) { wreck.dispose(); wreck = null; }
    traffic.reset();
    shadowize(traffic.taxi.model.root);
    clearFX();
    $('crash').classList.add('hidden'); $('flash').style.opacity = 0;
    paused = false; $('paused').classList.add('hidden');
    AP.on = false; AP.phase = 'off'; AP.camSel = 0;
    newState(selected);
    mode = 'flying';
    setCam(0);
    document.body.classList.add('flying');
    $('hud').classList.remove('hidden');
    syncOptUI(); syncMapUI();
    toast('Runway 36 — a ' + traffic.taxi.cfg.name + ' is taxiing on the parallel taxiway. Rotate at ' + cfg.rotate, 5500);
    if (opts.auto) apStart();
  }

  // ---------------------------------------------------------------- menu
  function showMenu() {
    if (replay) endReplay();
    if (wreck) { wreck.dispose(); wreck = null; }
    traffic.reset();
    shadowize(traffic.taxi.model.root);
    clearFX();
    $('crash').classList.add('hidden'); $('hud').classList.add('hidden'); $('flash').style.opacity = 0;
    $('paused').classList.add('hidden'); $('minimap').classList.add('hidden'); $('bigmapWrap').classList.add('hidden'); paused = false;
    document.body.classList.remove('flying');
    Sound.silence();
    AP.on = false; AP.phase = 'off';
    mode = 'menu';
    newState(selected);
    camera.fov = 62; camera.updateProjectionMatrix();
    $('menu').classList.remove('hidden');
    markCards(); syncOptUI();
  }
  function selectAircraft(id) { selected = id; newState(id); markCards(); }
  function markCards() {
    for (const el of document.querySelectorAll('.card')) el.classList.toggle('sel', el.dataset.id === selected);
  }
  function syncOptUI() {
    $('segSummer').classList.toggle('on', !opts.winter); $('segWinter').classList.toggle('on', opts.winter);
    for (const t of ['day', 'dusk', 'night']) $('seg' + t[0].toUpperCase() + t.slice(1)).classList.toggle('on', opts.tod === t);
    for (const t of ['calm', 'breeze', 'strong']) $('wind_' + t).classList.toggle('on', opts.wind === t);
    for (const t of ['high', 'low']) $('gfx_' + t).classList.toggle('on', opts.gfx === t);
    $('optAuto').checked = opts.auto; $('optMouse').checked = opts.mouse; $('optVoice').checked = opts.voice;
    Sound.voiceOn = opts.voice;
    $('yoke').classList.toggle('hidden', !(opts.mouse && mode === 'flying'));
  }
  function syncMapUI() {
    const flying = mode === 'flying';
    $('minimap').classList.toggle('hidden', !(flying && mapMode === 1));
    $('bigmapWrap').classList.toggle('hidden', mapMode !== 2 || mode === 'menu');
  }
  function startFlight() {
    Sound.init();
    $('menu').classList.add('hidden');
    restart();
    helpUntil = performance.now() + 14000; updateHelp();
  }
  for (const el of document.querySelectorAll('.card')) el.addEventListener('click', () => selectAircraft(el.dataset.id));
  $('startBtn').addEventListener('click', startFlight);
  $('againBtn').addEventListener('click', restart);
  $('menuBtn').addEventListener('click', showMenu);
  $('segSummer').addEventListener('click', () => { opts.winter = false; saveOpts(); applyEnv(); });
  $('segWinter').addEventListener('click', () => { opts.winter = true; saveOpts(); applyEnv(); });
  for (const t of ['day', 'dusk', 'night']) $('seg' + t[0].toUpperCase() + t.slice(1)).addEventListener('click', () => { opts.tod = t; saveOpts(); applyEnv(); });
  for (const t of ['calm', 'breeze', 'strong']) $('wind_' + t).addEventListener('click', () => { opts.wind = t; saveOpts(); syncOptUI(); });
  for (const t of ['high', 'low']) $('gfx_' + t).addEventListener('click', () => { opts.gfx = t; saveOpts(); syncOptUI(); });
  $('replayBtn').addEventListener('click', startReplay);
  $('optAuto').addEventListener('change', e => { opts.auto = e.target.checked; saveOpts(); });
  $('optMouse').addEventListener('change', e => { opts.mouse = e.target.checked; saveOpts(); syncOptUI(); });
  $('optVoice').addEventListener('change', e => { opts.voice = e.target.checked; saveOpts(); syncOptUI(); });
  function updateHelp() { $('help').classList.toggle('hidden', performance.now() > helpUntil); }

  // ---------------------------------------------------------------- HUD
  let toastTimer = 0;
  function toast(msg, ms) {
    const t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms || 2200);
  }
  const adi = $('adi').getContext('2d'), spdCtx = $('spdTape').getContext('2d'), altCtx = $('altTape').getContext('2d'), yokeCtx = $('yoke').getContext('2d');
  function drawADI(pitch, roll) {
    const w = 180, h = 180;
    adi.clearRect(0, 0, w, h);
    adi.save();
    adi.beginPath(); adi.arc(w / 2, h / 2, 86, 0, Math.PI * 2); adi.clip();
    adi.translate(w / 2, h / 2); adi.rotate(-roll);
    const pp = 120 / (30 * Math.PI / 180), off = pitch * pp;
    adi.fillStyle = '#3d86cf'; adi.fillRect(-200, -400 + off, 400, 400);
    adi.fillStyle = '#7a5a34'; adi.fillRect(-200, off, 400, 400);
    adi.strokeStyle = '#fff'; adi.fillStyle = '#fff'; adi.lineWidth = 2; adi.font = '11px sans-serif'; adi.textAlign = 'center';
    adi.beginPath(); adi.moveTo(-200, off); adi.lineTo(200, off); adi.stroke();
    for (let d = -30; d <= 30; d += 10) {
      if (d === 0) continue;
      const y = off - d * Math.PI / 180 * pp, wd = d % 20 === 0 ? 34 : 20;
      adi.beginPath(); adi.moveTo(-wd, y); adi.lineTo(wd, y); adi.stroke();
      if (d % 20 === 0) adi.fillText(Math.abs(d), wd + 12, y + 4);
    }
    adi.restore();
    adi.strokeStyle = 'rgba(255,255,255,0.55)'; adi.lineWidth = 3;
    adi.beginPath(); adi.arc(w / 2, h / 2, 86, 0, Math.PI * 2); adi.stroke();
    adi.strokeStyle = '#ffd23a'; adi.lineWidth = 4;
    adi.beginPath(); adi.moveTo(w / 2 - 50, h / 2); adi.lineTo(w / 2 - 18, h / 2); adi.lineTo(w / 2 - 18, h / 2 + 8);
    adi.moveTo(w / 2 + 50, h / 2); adi.lineTo(w / 2 + 18, h / 2); adi.lineTo(w / 2 + 18, h / 2 + 8); adi.stroke();
    adi.fillStyle = '#ffd23a'; adi.fillRect(w / 2 - 2, h / 2 - 2, 4, 4);
  }

  let trendKt = 0, prevKt = 0;
  function drawSpeedTape(kt, vsp, bugs, dt) {
    const w = 100, h = 230, ppu = 2.4, ctx = spdCtx;
    ctx.clearRect(0, 0, w, h); ctx.fillStyle = 'rgba(18,22,28,0.85)'; ctx.fillRect(0, 0, w, h);
    const yOf = v => h / 2 - (v - kt) * ppu;
    const band = (v0, v1, fn) => { const a = Math.max(0, yOf(v1)), b = Math.min(h, yOf(v0)); if (b > a) fn(a, b); };
    const pole = (a, b, c1, base) => {
      ctx.save(); ctx.beginPath(); ctx.rect(w - 11, a, 9, b - a); ctx.clip();
      for (let y = a - 12; y < b + 12; y += 6) { ctx.fillStyle = (Math.floor((y - base) / 6) & 1) ? c1 : '#111'; ctx.fillRect(w - 11, y, 9, 6); }
      ctx.restore();
    };
    band(0, vsp.vs, (a, b) => pole(a, b, '#e02020', yOf(0)));
    band(vsp.vs, vsp.vsw, (a, b) => { ctx.fillStyle = '#e8a800'; ctx.fillRect(w - 11, a, 9, b - a); });
    band(vsp.vsw, vsp.vmax, (a, b) => { ctx.fillStyle = '#2fbf5b'; ctx.fillRect(w - 11, a, 9, b - a); });
    band(vsp.vmax, vsp.vmax + 500, (a, b) => pole(a, b, '#e02020', yOf(vsp.vmax)));
    ctx.font = '12px "Segoe UI", sans-serif'; ctx.textAlign = 'right'; ctx.fillStyle = '#e6edf5'; ctx.strokeStyle = '#e6edf5'; ctx.lineWidth = 1.5;
    const lo = Math.max(0, Math.floor((kt - h / 2 / ppu) / 5) * 5);
    for (let v = lo; v <= kt + h / 2 / ppu + 5; v += 5) {
      const y = yOf(v), major = v % 10 === 0;
      ctx.beginPath(); ctx.moveTo(w - 13, y); ctx.lineTo(w - 13 - (major ? 14 : 7), y); ctx.stroke();
      if (v % 20 === 0) ctx.fillText(v, w - 33, y + 4);
    }
    if (bugs) {
      ctx.textAlign = 'center'; ctx.font = 'bold 12px "Segoe UI", sans-serif';
      for (const [v, label, col] of bugs) {
        const y = yOf(v); if (y < 6 || y > h - 6) continue;
        ctx.fillStyle = col; ctx.fillRect(w - 24, y - 1.5, 11, 3);
        ctx.beginPath(); ctx.arc(w - 40, y, 8, 0, 7); ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = col; ctx.stroke();
        ctx.fillStyle = col; ctx.fillText(label, w - 40, y + 4);
      }
    }
    trendKt += ((kt - prevKt) / Math.max(dt, 0.001) * 6 - trendKt) * Math.min(1, dt * 2); prevKt = kt;
    if (Math.abs(trendKt) > 1.5) { const ty = yOf(kt + clamp(trendKt, -40, 40)); ctx.strokeStyle = '#ff4fd8'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(w - 6, h / 2); ctx.lineTo(w - 6, ty); ctx.stroke(); }
    const atVr = bugs && kt >= vsp.vr;
    ctx.fillStyle = '#000'; ctx.fillRect(2, h / 2 - 15, 54, 30);
    ctx.strokeStyle = atVr ? '#2fe36a' : '#ffd23a'; ctx.lineWidth = 2; ctx.strokeRect(2, h / 2 - 15, 54, 30);
    ctx.beginPath(); ctx.moveTo(56, h / 2 - 8); ctx.lineTo(w - 12, h / 2); ctx.lineTo(56, h / 2 + 8); ctx.fillStyle = atVr ? '#2fe36a' : '#ffd23a'; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 22px "Segoe UI", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(Math.round(kt), 29, h / 2 + 8);
  }
  function drawAltTape(altFt, gndFt, vsFpm) {
    const w = 100, h = 230, ppu = 0.45, ctx = altCtx;
    ctx.clearRect(0, 0, w, h); ctx.fillStyle = 'rgba(18,22,28,0.85)'; ctx.fillRect(0, 0, w, h);
    const yOf = v => h / 2 - (v - altFt) * ppu;
    const gy = yOf(gndFt);
    if (gy < h) { ctx.fillStyle = 'rgba(120,84,40,0.85)'; ctx.fillRect(0, Math.max(0, gy), w, h - Math.max(0, gy)); }
    ctx.font = '12px "Segoe UI", sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#e6edf5'; ctx.strokeStyle = '#e6edf5'; ctx.lineWidth = 1.5;
    const lo = Math.floor((altFt - h / 2 / ppu) / 20) * 20;
    for (let v = lo; v <= altFt + h / 2 / ppu + 20; v += 20) {
      const y = yOf(v), major = v % 100 === 0;
      ctx.beginPath(); ctx.moveTo(2, y); ctx.lineTo(2 + (major ? 14 : 7), y); ctx.stroke();
      if (major) ctx.fillText(v, 20, y + 4);
    }
    ctx.fillStyle = '#000'; ctx.fillRect(w - 66, h / 2 - 15, 64, 30);
    ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = 2; ctx.strokeRect(w - 66, h / 2 - 15, 64, 30);
    ctx.beginPath(); ctx.moveTo(w - 66, h / 2 - 8); ctx.lineTo(18, h / 2); ctx.lineTo(w - 66, h / 2 + 8); ctx.fillStyle = '#ffd23a'; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 20px "Segoe UI", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(Math.round(altFt / 10) * 10, w - 34, h / 2 + 7);
    const vy = h / 2 - clamp(vsFpm, -3000, 3000) * 0.03;
    ctx.strokeStyle = '#4be08a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(w - 6, h / 2); ctx.lineTo(w - 6, vy); ctx.stroke();
  }
  function drawYoke() {
    const c = yokeCtx, s = 100;
    c.clearRect(0, 0, s, s); c.fillStyle = 'rgba(10,16,26,0.55)'; c.fillRect(0, 0, s, s);
    c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 1; c.strokeRect(0.5, 0.5, s - 1, s - 1);
    c.beginPath(); c.moveTo(s / 2, 0); c.lineTo(s / 2, s); c.moveTo(0, s / 2); c.lineTo(s, s / 2); c.stroke();
    c.beginPath(); c.arc(s / 2, s / 2, s * 0.035 * 5, 0, 7); c.stroke();
    c.fillStyle = AP.on || look.on ? '#777' : '#4fb3ff'; c.beginPath(); c.arc(s / 2 + stickCurve(mouse.x) * 44, s / 2 + stickCurve(mouse.y) * 44, 5, 0, 7); c.fill();
    c.fillStyle = '#9fb4c9'; c.font = '10px sans-serif'; c.fillText('MOUSE YOKE', 18, 11);
  }

  const el = {}; for (const id of ['vs', 'hdg', 'thrBar', 'thrTxt', 'flp', 'gear', 'brk', 'gl', 'acname', 'assist', 'warn', 'vsp', 'apState']) el[id] = $(id);
  function updateHUD(dt) {
    const c = cfg;
    fwdW.set(0, 0, -1).applyQuaternion(P.quat); rW.set(1, 0, 0).applyQuaternion(P.quat);
    const pitch = Math.asin(clamp(fwdW.y, -1, 1));
    const roll = Math.atan2(-rW.y, uW.set(0, 1, 0).applyQuaternion(P.quat).y);
    let hdg = Math.atan2(fwdW.x, -fwdW.z) * 180 / Math.PI; if (hdg < 0) hdg += 360;
    const gh = groundHeight(P.pos.x, P.pos.z);
    const agl = P.pos.y - gh;
    const kt = P.A * KT, vsp = vSpeeds();
    const lowPhase = P.onGround || agl < 300;
    const bugs = (lowPhase && agl < 400 && P.throttle > 0) || P.onGround ? [[vsp.v1, '1', '#3de0ff'], [vsp.vr, 'R', '#3de0ff'], [vsp.v2, '2', '#3de0ff']] : null;
    drawSpeedTape(kt, vsp, bugs, dt);
    drawAltTape(Math.max(0, (P.pos.y - c.ride) * FT), Math.max(0, gh * FT), P.vel.y * FPM);
    el.vs.textContent = Math.round(P.vel.y * FPM / 50) * 50;
    el.hdg.textContent = String(Math.round(hdg) % 360).padStart(3, '0') + '°';
    el.thrBar.style.width = Math.round(P.thr * 100) + '%';
    el.thrTxt.textContent = Math.round(P.throttle * 100) + '%';
    el.flp.textContent = P.flaps;
    el.gear.textContent = P.gearPos > 0.97 ? 'DOWN' : P.gearPos < 0.03 ? 'UP' : 'MOVING';
    el.gear.className = P.gearPos > 0.97 ? 'ok' : P.gearPos < 0.03 ? '' : 'warnc';
    el.brk.textContent = P.rev > 0.5 ? 'REV' : P.parkBrake ? 'PARK' : P.brake > 0.1 ? 'ON' : 'off';
    el.gl.textContent = P.nz.toFixed(1);
    el.acname.textContent = c.name + ' — ' + c.sub;
    el.assist.textContent = 'Flight assist ' + (P.assist ? 'ON' : 'OFF') + ' · ' + ['Chase', 'Cockpit', 'Tower', 'Orbit'][camMode] + ' cam' + (AP.on && AP.camSel === 0 ? ' (auto)' : '') + ' · ' + (opts.winter ? 'Winter' : 'Summer') + ' ' + opts.tod + (WIND.speed > 0.5 ? ' · Wind ' + String(Math.round(((WIND.dir * 57.3) % 360 + 360) % 360)).padStart(3, '0') + '°/' + Math.round(WIND.speed * KT) + ' kt' : '') + ' · GS ' + Math.round(P.V * KT) + ' kt' + (P.sb > 0.5 ? ' · SPEEDBRAKE' : '');
    el.apState.textContent = AP.on ? 'AUTO-FLIGHT: ' + (PHASE_TXT[AP.phase] || '') + '  (X to take over)' : '';
    el.vsp.innerHTML = bugs
      ? '<b style="color:#3de0ff">V1 ' + Math.round(vsp.v1) + '</b> · <b style="color:#3de0ff">VR ' + Math.round(vsp.vr) + '</b> · <b style="color:#3de0ff">V2 ' + Math.round(vsp.v2) + '</b> · VMAX ' + Math.round(vsp.vmax)
      : 'VS ' + Math.round(vsp.vs) + ' · VMAX ' + Math.round(vsp.vmax) + (P.gearPos > 0.05 ? ' (gear)' : '');
    drawADI(pitch, roll);
    if (opts.mouse) drawYoke();

    if (P.onGround && P.throttle > 0.7 && P.V > 5) {
      if (!P.c1 && kt >= vsp.v1) { P.c1 = true; Sound.say('V one'); toast('V1', 1200); }
      if (!P.c2 && kt >= vsp.vr) { P.c2 = true; Sound.say('Rotate'); toast('ROTATE', 1600); }
    }
    if (P.V < 10) { P.c1 = false; P.c2 = false; }

    let w = '', red = false;
    P.gpws = 0;
    if (!P.onGround && P.V > 40) {
      for (let t = 1; t <= 9; t++) {
        const x = P.pos.x + P.vel.x * t, z = P.pos.z + P.vel.z * t, y = P.pos.y + P.vel.y * t;
        const th = terrainHeight(x, z);
        if (th > 40 && y < th + 35 && !airfieldAt(x, z)) { P.gpws = t <= 5 ? 2 : 1; break; }
      }
    }
    if (P.onGround && pitch * 57.3 > c.tailWarn && P.V > 20) { w = 'TAIL STRIKE RISK'; red = true; }
    else if (P.gpws === 2) { w = 'PULL UP'; red = true; }
    else if (!P.onGround && P.alpha > c.alphaS * 0.95 && P.A > 15) { w = 'STALL'; red = true; }
    else if (!P.onGround && P.assist && P.alpha > c.alphaS * 0.8 && P.A > 15) { w = 'LOW SPEED'; red = true; }
    else if (!P.onGround && kt > vsp.vmax + 4) { w = P.gearPos > 0.05 && kt > c.vle ? 'GEAR OVERSPEED' : 'OVERSPEED'; red = true; }
    else if (P.V > c.vmax * 0.97) { w = 'OVERSPEED'; red = true; }
    else if (P.gpws === 1) { w = 'TERRAIN'; }
    else if (!P.onGround && P.gearPos < 0.9 && agl < 260 && P.vel.y < -1 && (P.flaps >= 2 || P.thr < 0.35)) { w = 'GEAR NOT DOWN'; red = true; }
    else if (!P.onGround && agl < 250 && P.vel.y < -9) { w = 'SINK RATE'; red = true; }
    el.warn.textContent = w; el.warn.className = red ? 'red' : '';
    if (red && performance.now() - P.lastBeep > 450) { P.lastBeep = performance.now(); Sound.beep(w === 'STALL' ? 1100 : 780, 0.18); }
    if (helpUntil && performance.now() > helpUntil) updateHelp();
  }

  // ---------------------------------------------------------------- moving map
  const miniCtx = $('minimap').getContext('2d'), bigCtx = $('bigmap').getContext('2d');
  let mapT = 0;
  function updateMap(dt) {
    trailT += dt; if (trailT > 1.5 && mode === 'flying') { trailT = 0; trail.push([P.pos.x, P.pos.z]); if (trail.length > 300) trail.shift(); }
    mapT += dt; if (mapT < 0.12 || mapMode === 0 || mode === 'menu') return; mapT = 0;
    fwdW.set(0, 0, -1).applyQuaternion(P.quat);
    const st = { px: P.pos.x, pz: P.pos.z, psi: Math.atan2(fwdW.x, -fwdW.z), markers: traffic.markers(), trail, winter: opts.winter };
    if (mapMode === 1 && mode === 'flying') MapView.draw(miniCtx, 220, 220, { cx: P.pos.x, cz: P.pos.z, scale: 220 / 14000, mini: true, grid: 5000 }, st);
    if (mapMode === 2) MapView.draw(bigCtx, 720, 720, { cx: 0, cz: -4000, scale: 720 / 44000, grid: 5000 }, st);
  }

  // ---------------------------------------------------------------- engine blast: snow in winter, dust on grass in summer
  const _bw = new Vec(), _bb = new Vec(), _br = new Vec();
  function updateBlast(dt) {
    if (P.thr < 0.12) return;
    const bl = cfg.blast, win = opts.winter;
    fwdW.set(0, 0, -1).applyQuaternion(P.quat);
    _bb.set(-fwdW.x, 0, -fwdW.z); if (_bb.lengthSq() < 1e-4) return; _bb.normalize();
    _br.set(-_bb.z, 0, _bb.x).multiplyScalar(-1);
    const c0 = win ? COL.snow0 : COL.grit0, c1 = win ? COL.snow1 : COL.grit1, alpha = win ? 0.5 : 0.26;
    for (const lp of bl.pts) {
      _bw.copy(lp).applyQuaternion(P.quat).add(P.pos);
      const gh = groundHeight(_bw.x, _bw.z), agl = _bw.y - gh;
      const jet = bl.type === 'jet';
      const k = clamp(1 - agl / (jet ? 34 : 26), 0, 1);
      if (!win) { const pave = (Math.abs(_bw.x) < 30 && Math.abs(_bw.z) < 1580) || Math.abs(_bw.x - 130) < 20; if (pave) continue; }
      const thr = P.thr;
      if (k > 0.02) {
        const n = (jet ? 210 : 150) * thr * thr * k * dt, cnt = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
        for (let i = 0; i < cnt; i++) {
          const back = rnd(3, 30), side = rnd(-1, 1) * (2 + back * (jet ? 0.22 : 0.35));
          const sp = rnd(8, 38) * thr;
          FX.blast.emit(_bw.x + _bb.x * back + _br.x * side, gh + rnd(0.2, 2), _bw.z + _bb.z * back + _br.z * side,
            _bb.x * sp + _br.x * side * 0.8 + P.vel.x * 0.1, rnd(1.5, 9) * thr + 0.5, _bb.z * sp + _br.z * side * 0.8 + P.vel.z * 0.1,
            rnd(1.4, 3.4), rnd(1.2, 2.6), rnd(6, 15), c0, c1, alpha);
        }
      }
      if (win && jet && agl < 70) {
        const n = 100 * thr * dt * (0.3 + k), cnt = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
        for (let i = 0; i < cnt; i++) {
          const sp = rnd(25, 65) * thr;
          FX.blast.emit(_bw.x - fwdW.x * rnd(0, 3), _bw.y - fwdW.y * rnd(0, 3), _bw.z - fwdW.z * rnd(0, 3),
            -fwdW.x * sp + rnd(-3, 3) + P.vel.x * 0.2, -fwdW.y * sp + rnd(-1, 3), -fwdW.z * sp + rnd(-3, 3) + P.vel.z * 0.2,
            rnd(0.8, 2.0), rnd(1.2, 2.2), rnd(5, 11), c0, c1, 0.4);
        }
      }
    }
  }
  function updateFlakes(dt) {
    if (!opts.winter) return;
    const n = 420 * dt, cnt = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0), cp = camera.position;
    for (let i = 0; i < cnt; i++) {
      FX.flakes.emit(cp.x + rnd(-150, 150), cp.y + rnd(-30, 70), cp.z + rnd(-150, 150), rnd(1, 3), -rnd(3, 6), rnd(-1, 1), 9, 0.45, 0.45, COL.snow0, COL.snow0, 0.85);
    }
  }
  function updateBeam() {
    if (mode !== 'flying' || nightLevel < 0.3) { beam.visible = false; return; }
    fwdW.set(0, 0, -1).applyQuaternion(P.quat);
    const gh0 = groundHeight(P.pos.x, P.pos.z), agl = P.pos.y - gh0 - cfg.ride;
    if (agl > 500) { beam.visible = false; return; }
    const hl = Math.hypot(fwdW.x, fwdW.z) || 1, d = clamp(agl * 2.6 + 55, 55, 460);
    const x = P.pos.x + fwdW.x / hl * d, z = P.pos.z + fwdW.z / hl * d;
    beam.visible = true; beam.position.set(x, groundHeight(x, z) + 0.35, z);
    beam.rotation.y = Math.atan2(-fwdW.x, -fwdW.z);
    beam.scale.set(50 + d * 0.22, 1, 90 + d * 0.7);
    beam.material.opacity = 0.62 * clamp((nightLevel - 0.3) / 0.7, 0, 1) * clamp(1 - agl / 500, 0, 1);
  }

  // ---------------------------------------------------------------- camera
  const _co = new Vec(), _ct = new Vec(), _up = new Vec(), _lq = new Quat(), _le = new THREE.Euler(), UPV = new Vec(0, 1, 0);
  function updateCamera(dt) {
    if (mode === 'replay' && replay) {
      const r = replay; r.angle += 0.12 * dt - look.yaw * 0.03;
      camera.position.set(r.center.x + Math.sin(r.angle) * r.dist, r.center.y + r.dist * 0.2 + look.pitch * r.dist * 0.6, r.center.z + Math.cos(r.angle) * r.dist);
      const gh = groundHeight(camera.position.x, camera.position.z) + 3;
      if (camera.position.y < gh) camera.position.y = gh;
      camera.up.set(0, 1, 0); camera.lookAt(r.center);
      return;
    }
    if (mode === 'crashed' && wreck) {
      const f = wreck.center.p;
      wreckCam.center.lerp(f, 1 - Math.exp(-2 * dt));
      wreckCam.angle += 0.08 * dt - look.yaw * 0.02;
      wreckCam.dist = Math.min(wreckCam.dist + 2.5 * dt, 150);
      camera.position.set(wreckCam.center.x + Math.sin(wreckCam.angle) * wreckCam.dist, wreckCam.center.y + 18 + wreckCam.dist * 0.1 + look.pitch * 40, wreckCam.center.z + Math.cos(wreckCam.angle) * wreckCam.dist);
      const gh = groundHeight(camera.position.x, camera.position.z) + 4;
      if (camera.position.y < gh) camera.position.y = gh;
      camera.up.set(0, 1, 0);
      camera.lookAt(wreckCam.center.x, wreckCam.center.y + 6, wreckCam.center.z);
      return;
    }
    if (mode === 'menu') {
      menuAngle += dt * 0.25;
      const d = cfg.span * 1.45;
      camera.position.set(P.pos.x + Math.sin(menuAngle) * d, P.pos.y + 16 + Math.sin(menuAngle * 0.7) * 5, P.pos.z + Math.cos(menuAngle) * d);
      camera.up.set(0, 1, 0);
      camera.lookAt(P.pos.x, P.pos.y - 15, P.pos.z - 2);
      return;
    }
    const c = cfg;
    _lq.setFromEuler(_le.set(look.pitch, -look.yaw, 0, 'YXZ'));
    const looking = Math.abs(look.yaw) + Math.abs(look.pitch) > 0.02;
    if (camMode === 1) {
      _co.copy(c.cockpit).applyQuaternion(P.quat);
      camera.position.copy(P.pos).add(_co);
      camera.quaternion.copy(P.quat).multiply(_lq);
    } else if (camMode === 2) {
      camera.position.set(468, 66, -100);
      const dist = camera.position.distanceTo(P.pos);
      const fov = clamp(Math.atan(45 / Math.max(dist, 30)) * 2 * 57.3, 6, 62);
      if (Math.abs(fov - camera.fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
      camera.up.set(0, 1, 0);
      camera.lookAt(P.pos);
      if (looking) { camera.rotateOnWorldAxis(UPV, -look.yaw); camera.rotateX(look.pitch); }
    } else if (camMode === 3) {
      orbitAngle += dt * 0.32;
      const R = c.span * 1.7;
      const a = orbitAngle - look.yaw;
      camera.position.set(P.pos.x + Math.sin(a) * R, P.pos.y + R * 0.16 + look.pitch * R * 0.8, P.pos.z + Math.cos(a) * R);
      const gh = groundHeight(camera.position.x, camera.position.z) + 3;
      if (camera.position.y < gh) camera.position.y = gh;
      camera.up.set(0, 1, 0);
      camera.lookAt(P.pos);
    } else {
      camQ.slerp(P.quat, 1 - Math.exp(-4.5 * dt));
      _co.set(0, c.cam.h, c.cam.dist).applyQuaternion(_lq).applyQuaternion(camQ);
      camera.position.copy(P.pos).add(_co);
      _up.set(0, 1, 0).applyQuaternion(camQ);
      camera.up.set(0, 1, 0).lerp(_up, 0.55).normalize();
      if (looking) _ct.copy(P.pos); else _ct.set(0, -8, -45).applyQuaternion(camQ).add(P.pos);
      const gh = groundHeight(camera.position.x, camera.position.z) + 3;
      if (camera.position.y < gh) camera.position.y = gh;
      camera.lookAt(_ct);
    }
    if (!P.onGround && P.alpha > cfg.alphaS * 0.9 && P.A > 15) {
      camera.position.x += rnd(-0.25, 0.25); camera.position.y += rnd(-0.25, 0.25);
    }
  }

  // ---------------------------------------------------------------- loop
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize); resize();

  newState('a330');
  applyEnv();
  showMenu();

  let last = performance.now(), acc = 0, time = 0, lastDist = -1, vrSm = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    time += dt;
    GLOW_U.uTime.value = time;

    terrain.update(camera.position.x, camera.position.z);
    if (!look.on) { const k = Math.exp(-dt * 5); look.yaw *= k; look.pitch *= k; }

    if (mode === 'flying' && !paused) {
      updateControls(dt);
      const steerIn = P.inRudder + (P.V < 25 ? P.inRoll : 0);
      P.steer = clamp(steerIn, -1, 1) * 0.6 / (1 + P.V / 12);
      acc += dt;
      let n = 0;
      while (acc >= H && n++ < 6 && mode === 'flying') { physics(H); acc -= H; }
      if (acc > H * 6) acc = 0;
      if (mode === 'flying') {
        syncModel();
        model.setGear(P.gearPos);
        updateHUD(dt);
        updateBlast(dt);
        // moving control surfaces, cockpit interior, flight recorder
        P.spoilVis += (Math.max(P.sb, P.spoil ? 1 : 0) - P.spoilVis) * Math.min(1, dt * 6);
        model.setSurf(P.flapPos / 3, P.inRoll, P.inPitch, P.inRudder, P.spoilVis);
        model.setCockpit(camMode === 1);
        frT += dt;
        if (frT >= 1 / 30) { frT = 0; fr.push({ p: P.pos.toArray(), q: P.quat.toArray(), g: P.gearPos, f: P.flapPos / 3, a: P.inRoll, e: P.inPitch, r: P.inRudder, s: P.spoilVis }); if (fr.length > 300) fr.shift(); }
        // collision with other aircraft: both burn
        const hit = traffic.collide(P, cfg);
        if (hit) {
          const air = hit.kind === 'air';
          traffic.crashPlane(hit, FX);
          crash(air ? 'Mid-air collision with a ' + hit.cfg.name + ' (' + (hit.cfg.operator || 'private') + ')' : 'You collided with a parked or taxiing ' + hit.cfg.name, !P.onGround);
        }
      }
    }
    if (mode === 'flying') {
      const d = camera.position.distanceTo(P.pos);
      if (lastDist < 0) lastDist = d;
      vrSm += (clamp((lastDist - d) / Math.max(dt, 0.001), -150, 150) - vrSm) * Math.min(1, dt * 5); lastDist = d;
      Sound.update({ thr: P.thr, V: P.A, onGround: P.onGround, dist: d, cam: camMode, vr: vrSm, active: !paused });
    }
    if (mode === 'crashed' && wreck) {
      crashT += dt;
      wreck.update(dt);
      if (crashT > 2.2) $('crash').classList.remove('hidden');
      $('flash').style.opacity = wreck.flash;
    }
    let fxDt = dt;
    if (mode === 'replay' && replay) fxDt = updateReplay(dt);
    // windsock
    { const ws = WIND_SPEED[opts.wind] || 0; sockPivot.rotation.y = -P.windFrom; sockTilt.rotation.x = (1 - Math.min(1, ws / 8)) * 1.25 + Math.sin(time * 3) * 0.04 * ws; }
    if (mode !== 'menu') updateFlakes(dt);
    traffic.update(dt, camera.position);
    town.update(dt, camera.position);
    for (const f of namor.updatables) f(dt);
    updateBeam();
    updateMap(dt);

    if (model) {
      for (const b of model.blinkers) b.mesh.visible = ((time + b.phase) % b.period) < b.on;
      if (mode !== 'crashed') {
        const spin = mode === 'flying' ? P.thr : 0.05;
        for (const p of model.props) p.rotation.z += dt * (6 + 70 * spin);
        for (const f of model.fans) f.rotation.z += dt * (4 + 60 * spin);
      }
    }
    FX.fire.update(fxDt); FX.smoke.update(fxDt); FX.sparks.update(fxDt); FX.blast.update(fxDt); FX.flakes.update(dt);
    if (mode === 'replay') FX.light.intensity = Math.max(0, FX.light.intensity - dt * 3);
    else if (mode !== 'crashed' && !traffic.wrecks.length) FX.light.intensity = 0;
    const sc = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360));
    FX.fire.setScale(sc); FX.smoke.setScale(sc); FX.sparks.setScale(sc); FX.blast.setScale(sc); FX.flakes.setScale(sc); GLOW_U.uScale.value = sc;

    // real sun shadows (high graphics, sun well above the horizon); otherwise a simple blob shadow.
    // At dusk the sun is so low that real shadows are invisible on the ground, so the blob is used then too.
    const shOn = opts.gfx === 'high' && nightLevel < 0.8 && skyObj.sunDir.y > 0.12;
    sunLight.castShadow = shOn;
    if (shOn) {
      const f = mode === 'crashed' && wreck ? wreckCam.center : mode === 'replay' && replay ? replay.center : P.pos;
      sunLight.target.position.copy(f); sunLight.position.copy(f).addScaledVector(skyObj.sunDir, 600);
    } else { sunLight.target.position.set(0, 0, 0); sunLight.position.copy(skyObj.sunDir).multiplyScalar(1000); }
    if (mode === 'flying' || mode === 'menu') {
      const gh = groundHeight(P.pos.x, P.pos.z);
      const alt = Math.max(0, P.pos.y - gh);
      shadow.visible = nightLevel < 0.9 && !shOn;
      shadow.position.set(P.pos.x, gh + 0.3, P.pos.z);
      fwdW.set(0, 0, -1).applyQuaternion(P.quat);
      shadow.rotation.y = Math.atan2(-fwdW.x, -fwdW.z);
      shadow.scale.set(cfg.span * 0.5 * (1 + alt * 0.0006), 1, cfg.len * 0.45);
      shadow.material.opacity = (opts.winter ? 0.14 : 0.22) * (1 - nightLevel * 0.9) * clamp(1 - alt / 900, 0, 1);
    } else shadow.visible = false;

    updateCamera(dt);
    skyObj.sky.position.copy(camera.position);
    skyObj.sun.position.copy(camera.position).addScaledVector(skyObj.sunDir, 25000);
    skyObj.moon.position.copy(camera.position).addScaledVector(skyObj.moonDir, 25000);
    skyObj.stars.position.copy(camera.position);
    if (opts.gfx === 'high') Post.render(scene, camera, 0.16 + 0.85 * nightLevel, (opts.winter ? 0.97 : 0.9) - 0.5 * nightLevel);
    else renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);

  // test helper: advance the simulation without waiting for the render loop
  function advance(sec) {
    const n = Math.round(sec / H);
    for (let i = 0; i < n; i++) {
      if (mode === 'flying') {
        updateControls(H);
        P.steer = clamp(P.inRudder + (P.V < 25 ? P.inRoll : 0), -1, 1) * 0.6 / (1 + P.V / 12);
        physics(H);
      } else if (mode === 'crashed' && wreck) wreck.update(H);
    }
    if (mode === 'flying') { syncModel(); model.setGear(P.gearPos); }
    traffic.update(sec, camera.position);
  }
  window.__sim = {
    _advance: advance, renderer, scene, terrain, FX, AP, opts, apStart, apStop, applyEnv, traffic, namor, alg, look, get P() { return P; }, get mode() { return mode; }, crash, keys,
    startFlight, restart, get wreck() { return wreck; }, camera, get cfg() { return cfg; }, models, vSpeeds, setCam, selectAircraft, colliders, Post, sunLight
  };
})();
