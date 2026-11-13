'use strict';
// Moving map: pre-rendered terrain / coastline image, airports, player and other traffic.

const MapView = (() => {
  const B = { x0: -22000, x1: 22000, z0: -26000, z1: 18000 }, N = 320;
  const cell = (B.x1 - B.x0) / N;
  let img = null;

  function build() {
    const hs = new Float32Array((N + 2) * (N + 2));
    for (let j = 0; j < N + 2; j++) for (let i = 0; i < N + 2; i++) hs[j * (N + 2) + i] = terrainHeight(B.x0 + (i - 0.5) * cell, B.z0 + (j - 0.5) * cell);
    const cv = document.createElement('canvas'); cv.width = cv.height = N;
    const x = cv.getContext('2d'), id = x.createImageData(N, N);
    const ramp = (h) => {
      if (h < 120) return [88, 142, 72]; if (h < 400) { const t = (h - 120) / 280; return [88 + 40 * t, 142 + 5 * t, 72 + 10 * t]; }
      if (h < 900) { const t = (h - 400) / 500; return [128 + 22 * t, 147 - 30 * t, 82 + 5 * t]; }
      if (h < 1600) { const t = (h - 900) / 700; return [150 - 5 * t, 117 + 28 * t, 87 + 58 * t]; }
      const t = Math.min(1, (h - 1600) / 500); return [145 + 105 * t, 145 + 105 * t, 145 + 108 * t];
    };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const h = hs[(j + 1) * (N + 2) + i + 1], k = (j * N + i) * 4;
      let c;
      if (h <= WATER_Y + 0.5) { const d = Math.min(1, (WATER_Y - h) / 45); c = [34 - 14 * d, 100 - 36 * d, 160 - 50 * d]; }
      else if (h < 8 && B.z0 + j * cell > 3500) c = [214, 200, 150];
      else {
        c = ramp(h);
        const dh = hs[j * (N + 2) + i] - hs[(j + 2) * (N + 2) + i + 2], sh = Math.max(0.62, Math.min(1.35, 1 + dh * 0.0009));
        c = [c[0] * sh, c[1] * sh, c[2] * sh];
      }
      id.data[k] = c[0]; id.data[k + 1] = c[1]; id.data[k + 2] = c[2]; id.data[k + 3] = 255;
    }
    x.putImageData(id, 0, 0);
    img = cv;
  }

  // view: {cx, cz, scale (px per metre)}
  function draw(ctx, W, H, view, st) {
    if (!img) build();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#10202c'; ctx.fillRect(0, 0, W, H);
    const S = view.scale, sx = (x) => W / 2 + (x - view.cx) * S, sy = (z) => H / 2 + (z - view.cz) * S;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(S * cell, 0, 0, S * cell, W / 2 + (B.x0 - view.cx) * S, H / 2 + (B.z0 - view.cz) * S);
    ctx.drawImage(img, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (st.winter) { ctx.fillStyle = 'rgba(235,242,250,0.22)'; ctx.fillRect(0, 0, W, H); }
    // km grid
    ctx.strokeStyle = 'rgba(255,255,255,0.13)'; ctx.lineWidth = 1; ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = '10px sans-serif';
    const gStep = view.grid || 5000;
    for (let gx = Math.ceil((view.cx - W / 2 / S) / gStep) * gStep; gx < view.cx + W / 2 / S; gx += gStep) { ctx.beginPath(); ctx.moveTo(sx(gx), 0); ctx.lineTo(sx(gx), H); ctx.stroke(); if (!view.mini) ctx.fillText((gx / 1000) + ' km E', sx(gx) + 3, H - 4); }
    for (let gz = Math.ceil((view.cz - H / 2 / S) / gStep) * gStep; gz < view.cz + H / 2 / S; gz += gStep) { ctx.beginPath(); ctx.moveTo(0, sy(gz)); ctx.lineTo(W, sy(gz)); ctx.stroke(); if (!view.mini) ctx.fillText((-gz / 1000) + ' km N', 4, sy(gz) - 3); }
    // airports
    const airports = [{ x: 0, z: 0, len: 3000, code: 'NMR', name: 'Namor Intl' }, { x: ALG.x, z: ALG.z, len: 2400, code: 'ALG', name: 'Alg Intl' }];
    for (const a of airports) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(2.5, 45 * S); ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.moveTo(sx(a.x), sy(a.z - a.len / 2)); ctx.lineTo(sx(a.x), sy(a.z + a.len / 2)); ctx.stroke();
      ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(sx(a.x), sy(a.z), Math.max(8, 600 * S), 0, 7); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = (view.mini ? 'bold 10px' : 'bold 12px') + ' sans-serif';
      ctx.fillText(a.code + (view.mini ? '' : ' · ' + a.name), sx(a.x) + 12 + 600 * S * 0.6, sy(a.z) + 4);
    }
    // traffic
    for (const m of st.markers) {
      const x = sx(m.x), y = sy(m.z);
      if (x < -10 || y < -10 || x > W + 10 || y > H + 10) continue;
      if (m.dead) { ctx.strokeStyle = '#ff4030'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4); ctx.moveTo(x + 4, y - 4); ctx.lineTo(x - 4, y + 4); ctx.stroke(); continue; }
      if (m.kind === 'air') { plane(ctx, x, y, m.psi, '#3de0ff', 6.5); if (!view.mini) { ctx.fillStyle = '#bff3ff'; ctx.font = '10px sans-serif'; ctx.fillText(m.name, x + 8, y + 3); } }
      else if (m.kind === 'taxi') plane(ctx, x, y, m.psi, '#ffb020', 5);
      else if (S > 0.004) { ctx.fillStyle = '#9fb0c0'; ctx.fillRect(x - 1.5, y - 1.5, 3, 3); }
    }
    // trail + player
    if (st.trail && st.trail.length > 1) { ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.5; ctx.beginPath(); st.trail.forEach(([tx, tz], i) => { i ? ctx.lineTo(sx(tx), sy(tz)) : ctx.moveTo(sx(tx), sy(tz)); }); ctx.stroke(); }
    plane(ctx, sx(st.px), sy(st.pz), st.psi, '#ff4fd8', 9);
    // compass
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.arc(W - 22, 22, 14, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('N', W - 22, 18);
    ctx.beginPath(); ctx.moveTo(W - 22, 22); ctx.lineTo(W - 25, 30); ctx.lineTo(W - 19, 30); ctx.fill(); ctx.textAlign = 'left';
  }
  function plane(ctx, x, y, psi, color, s) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(psi);
    ctx.fillStyle = color; ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.8, s * 0.8); ctx.lineTo(0, s * 0.35); ctx.lineTo(-s * 0.8, s * 0.8); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  return { draw, B, build };
})();
