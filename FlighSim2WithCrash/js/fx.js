'use strict';
// Particle systems (fire / smoke / sparks) and procedural sound.

const rnd = (a, b) => a + Math.random() * (b - a);

class Particles {
  constructor(scene, max, blending, gravity, drag) {
    this.max = max;
    this.gravity = gravity || 0;
    this.drag = drag || 0;
    this.head = 0;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max).fill(1);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    this.c0 = new Float32Array(max * 3);
    this.c1 = new Float32Array(max * 3);
    this.a0 = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.uniforms = { uScale: { value: 800 } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: blending,
      vertexShader: `
        attribute vec4 aColor; attribute float aSize; uniform float uScale; varying vec4 vColor;
        void main(){
          vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.5), 0.0, 400.0);
        }`,
      fragmentShader: `
        varying vec4 vColor;
        void main(){
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float k = max(0.0, 1.0 - d);
          float a = k * k * (3.0 - 2.0 * k) * k * vColor.a * 1.6;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vColor.rgb, a);
        }`
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emit(x, y, z, vx, vy, vz, life, s0, s1, c0, c1, alpha) {
    const i = this.head;
    this.head = (i + 1) % this.max;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.life[i] = life; this.maxLife[i] = life;
    this.s0[i] = s0; this.s1[i] = s1;
    this.c0[i3] = c0[0]; this.c0[i3 + 1] = c0[1]; this.c0[i3 + 2] = c0[2];
    this.c1[i3] = c1[0]; this.c1[i3 + 1] = c1[1]; this.c1[i3 + 2] = c1[2];
    this.a0[i] = alpha;
    this.size[i] = s0;
    this.col[i * 4 + 3] = 0;
  }

  clear() {
    this.life.fill(0);
    this.size.fill(0);
    this.col.fill(0);
    this.points.geometry.attributes.aSize.needsUpdate = true;
    this.points.geometry.attributes.aColor.needsUpdate = true;
  }

  update(dt) {
    const n = this.max, life = this.life, pos = this.pos, vel = this.vel, col = this.col;
    const dr = Math.max(0, 1 - this.drag * dt), gv = this.gravity * dt;
    for (let i = 0; i < n; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) { this.size[i] = 0; col[i * 4 + 3] = 0; continue; }
      const i3 = i * 3, i4 = i * 4;
      const t = 1 - life[i] / this.maxLife[i];
      vel[i3] *= dr; vel[i3 + 1] = vel[i3 + 1] * dr - gv; vel[i3 + 2] *= dr;
      pos[i3] += vel[i3] * dt; pos[i3 + 1] += vel[i3 + 1] * dt; pos[i3 + 2] += vel[i3 + 2] * dt;
      col[i4] = this.c0[i3] + (this.c1[i3] - this.c0[i3]) * t;
      col[i4 + 1] = this.c0[i3 + 1] + (this.c1[i3 + 1] - this.c0[i3 + 1]) * t;
      col[i4 + 2] = this.c0[i3 + 2] + (this.c1[i3 + 2] - this.c0[i3 + 2]) * t;
      col[i4 + 3] = this.a0[i] * Math.min(1, t * 10) * (1 - t);
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * Math.sqrt(t);
    }
    const g = this.points.geometry.attributes;
    g.position.needsUpdate = true; g.aColor.needsUpdate = true; g.aSize.needsUpdate = true;
  }

  setScale(s) { this.uniforms.uScale.value = s; }
}

const COL = {
  fire0: [1.0, 0.62, 0.16], fire1: [0.75, 0.07, 0.0],
  smoke0: [0.34, 0.32, 0.30], smoke1: [0.13, 0.13, 0.13],
  dust0: [0.55, 0.47, 0.34], dust1: [0.45, 0.4, 0.32],
  spark0: [1.0, 0.85, 0.35], spark1: [1.0, 0.3, 0.05],
  snow0: [0.97, 0.98, 1.0], snow1: [0.82, 0.87, 0.93],
  grit0: [0.62, 0.55, 0.4], grit1: [0.55, 0.5, 0.4]
};


const WIND = { x: 0, y: 0, z: 0, dir: 0, speed: 0, gust: 0 };   // current wind at the aircraft (m/s, world axes)
