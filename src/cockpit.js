// قمرة القيادة ثلاثية الأبعاد (نمط إيرباص A320): لوحة العدادات، واقي الوهج وFCU، القاعدة الوسطى وأذرع الدفع،
// اللوحة العلوية، الكونسولات الجانبية وعصي التحكم، المقاعد، المساحات — مع شاشات حية
import * as THREE from 'three';
import { makeCanvas, DEG, clamp, rng } from './util.js';
import { drawPFD, drawND, drawEWD, drawSD, drawFCU } from './instruments.js';

export const EYE = new THREE.Vector3(-0.52, 1.2, -15.85);

function makeScreen(w, h) {
  const [c, ctx] = makeCanvas(w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return { c, ctx, tex };
}
function canvasTex(w, h, draw) {
  const [c, ctx] = makeCanvas(w, h); draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// خريطة نتوءات دقيقة (ملمس البلاستيك المحبب)
function noiseNormal(seed = 1, size = 256, strength = 40) {
  const [c, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size), r = rng(seed);
  const h = new Float32Array(size * size).map(() => r());
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = h[y * size + ((x + 1) % size)] - h[y * size + ((x + size - 1) % size)];
    const dy = h[((y + 1) % size) * size + x] - h[((y + size - 1) % size) * size + x];
    const i = (y * size + x) * 4;
    img.data[i] = 128 + dx * strength; img.data[i + 1] = 128 + dy * strength; img.data[i + 2] = 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 6); return t;
}
// صندوق بحواف مستديرة
function roundBox(w, h, d, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(d - 2 * r, 0.001), bevelEnabled: true, bevelThickness: r, bevelSize: r * 0.9, bevelSegments: 4, curveSegments: 6 });
  g.translate(0, 0, -(d - 2 * r) / 2);
  g.computeVertexNormals();
  return g;
}
// مقطع مبثوق: profile بنقاط (z,y) ويُمد على محور x بعرض w
function extrudeProfile(pts, w) {
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(-z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
  g.rotateY(Math.PI / 2); g.translate(-w / 2, 0, 0);
  g.computeVertexNormals();
  return g;
}
function xOn(sec, z, y) {
  const s = sec(z);
  const c = clamp((y - s.cy) / s.ry, -1, 1);
  return s.rx * Math.sqrt(1 - c * c);
}

// standby instrument (attitude / speed / altitude)
function drawIESI(ctx, s) {
  const W = 256, H = 256, cx = 128, cy = 132;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.beginPath(); ctx.rect(40, 30, 176, 196); ctx.clip();
  ctx.translate(cx, cy); ctx.rotate(-(s.roll || 0) * Math.PI / 180);
  const py = (s.pitch || 0) * 3.2;
  ctx.fillStyle = '#2f7fd6'; ctx.fillRect(-200, -400 + py, 400, 400);
  ctx.fillStyle = '#8a5a2b'; ctx.fillRect(-200, py, 400, 400);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-200, py); ctx.lineTo(200, py); ctx.stroke();
  for (let p = -20; p <= 20; p += 10) if (p) { ctx.beginPath(); ctx.moveTo(-20, py - p * 3.2); ctx.lineTo(20, py - p * 3.2); ctx.stroke(); }
  ctx.restore();
  ctx.strokeStyle = '#ffd400'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(cx - 50, cy); ctx.lineTo(cx - 18, cy); ctx.moveTo(cx + 18, cy); ctx.lineTo(cx + 50, cy); ctx.stroke();
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 40, H); ctx.fillRect(216, 0, 40, H);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 20px monospace'; ctx.textAlign = 'center';
  ctx.fillText(Math.round(s.ias || 0), 20, cy + 7); ctx.fillText(Math.round((s.alt || 0) / 100), 236, cy + 7);
  ctx.fillStyle = '#0f0'; ctx.font = '14px monospace'; ctx.fillText('1013', cx, 248);
}

export function buildCockpit(fuselageSection) {
  const g = new THREE.Group();
  g.name = 'cockpit';
  const nrm = noiseNormal(3);
  const nrmFine = noiseNormal(7, 256, 70); nrmFine.repeat.set(14, 14);
  const M = {
    grey: new THREE.MeshStandardMaterial({ color: 0x6a7884, roughness: 0.62, normalMap: nrm, normalScale: new THREE.Vector2(0.25, 0.25) }),
    greyLight: new THREE.MeshStandardMaterial({ color: 0x8a96a0, roughness: 0.7, normalMap: nrm, normalScale: new THREE.Vector2(0.2, 0.2) }),
    dark: new THREE.MeshStandardMaterial({ color: 0x23272c, roughness: 0.55 }),
    bezel: new THREE.MeshStandardMaterial({ color: 0x15181b, roughness: 0.45, metalness: 0.2 }),
    fabric: new THREE.MeshStandardMaterial({ color: 0x1b1e22, roughness: 0.97, normalMap: nrmFine, normalScale: new THREE.Vector2(0.6, 0.6) }),
    metal: new THREE.MeshStandardMaterial({ color: 0xb9bfc5, roughness: 0.3, metalness: 0.85 }),
    knob: new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.35, metalness: 0.3 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x2a3038, roughness: 0.9, normalMap: nrmFine, normalScale: new THREE.Vector2(0.8, 0.8) }),
    sheep: new THREE.MeshStandardMaterial({ color: 0xcfc4b0, roughness: 1, normalMap: nrmFine, normalScale: new THREE.Vector2(1.5, 1.5) }),
    carpet: new THREE.MeshStandardMaterial({ color: 0x2d3640, roughness: 1, normalMap: nrmFine, normalScale: new THREE.Vector2(1, 1) }),
    red: new THREE.MeshStandardMaterial({ color: 0xc02020, roughness: 0.5 }),
  };
  const add = (geo, mat, x = 0, y = 0, z = 0, parent = g) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };

  // ================= الهيكل الداخلي =================
  const SILL = 0.93, ROOF = 1.58, WIN_END = -15.05;
  {
    const shellMat = new THREE.MeshStandardMaterial({ color: 0x7a8792, roughness: 0.8, side: THREE.BackSide, normalMap: nrm, normalScale: new THREE.Vector2(0.3, 0.3) });
    const NS = 120, NR = 160, z0 = -18.4, z1 = -13.4;
    const pos = [], idx = [], uv = [];
    for (let i = 0; i <= NS; i++) {
      const z = z0 + (z1 - z0) * (i / NS);
      const s = fuselageSection(z);
      for (let j = 0; j <= NR; j++) {
        const th = (j / NR) * Math.PI * 2;
        pos.push(s.rx * Math.sin(th) * 0.965, s.cy - s.ry * Math.cos(th) * 0.965, z);
        uv.push(i / NS * 2, j / NR * 4);
      }
    }
    for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) {
      const k = (i * (NR + 1) + j) * 3, k2 = ((i + 1) * (NR + 1) + j + 1) * 3;
      const my = (pos[k + 1] + pos[k2 + 1]) / 2, mz = (pos[k + 2] + pos[k2 + 2]) / 2;
      if (mz < WIN_END && my > SILL) continue;
      const A = i * (NR + 1) + j, B = A + NR + 1;
      idx.push(A, A + 1, B, A + 1, B + 1, B);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, shellMat));
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x3a434c, roughness: 0.5, normalMap: nrm, normalScale: new THREE.Vector2(0.2, 0.2) });
    const post = (a, b, w = 0.06, d = 0.07, mat = frameMat) => {
      const pa = new THREE.Vector3(...a), pb = new THREE.Vector3(...b);
      const m = new THREE.Mesh(roundBox(w, d, pa.distanceTo(pb), Math.min(w, d) * 0.3), mat);
      m.position.copy(pa).add(pb).multiplyScalar(0.5); m.lookAt(pb); g.add(m); return m;
    };
    const halfW = (z) => fuselageSection(z).rx * 0.95;
    const X = (z, y) => Math.max(xOn(fuselageSection, z, y) * 0.95, 0.05);
    const CZ0 = -17.4;
    // السقف
    const shape = new THREE.Shape();
    const zs = []; for (let z = CZ0; z <= WIN_END + 0.3; z += 0.1) zs.push(z);
    shape.moveTo(-halfW(zs[0]) * 0.5, zs[0]);
    for (const z of zs) shape.lineTo(halfW(z), z);
    for (const z of zs.slice().reverse()) shape.lineTo(-halfW(z), z);
    const cg = new THREE.ShapeGeometry(shape); cg.rotateX(Math.PI / 2);
    add(cg, new THREE.MeshStandardMaterial({ color: 0x7d8a95, roughness: 0.85, side: THREE.DoubleSide, normalMap: nrm, normalScale: new THREE.Vector2(0.3, 0.3) }), 0, ROOF, 0);
    // الأعمدة والإطارات
    post([0, SILL - 0.02, -17.5], [0, ROOF, CZ0 + 0.05], 0.05, 0.06);
    for (const sd of [1, -1]) {
      post([sd * X(-16.9, SILL), SILL, -16.9], [sd * halfW(-16.72), ROOF, -16.72], 0.06, 0.09);
      for (const zz of [-15.95, -15.3]) post([sd * X(zz, SILL), SILL, zz], [sd * halfW(zz + 0.12), ROOF, zz + 0.12], 0.06, 0.09);
      // إطارات علوية وسفلية ناعمة (أنابيب على منحنى)
      const tube = (pts, r) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 60, r, 8, false), frameMat);
      tube(zs.map((z) => [sd * halfW(z), ROOF - 0.015, z]), 0.03);
      tube(zs.map((z) => [sd * X(z, SILL), SILL, z]), 0.028);
      // مقبض فتح النافذة الجانبية
      add(new THREE.TorusGeometry(0.035, 0.008, 6, 16), M.dark, sd * (X(-15.6, 1.05) - 0.04), 1.05, -15.6).rotation.y = Math.PI / 2;
      // واقي الشمس
      const visor = add(new THREE.PlaneGeometry(0.42, 0.22), new THREE.MeshStandardMaterial({ color: 0x3a2a12, transparent: true, opacity: 0.55, side: THREE.DoubleSide, roughness: 0.2 }), sd * (halfW(-16.4) - 0.12), ROOF - 0.14, -16.4);
      visor.rotation.y = sd * Math.PI / 2.4; visor.rotation.x = -0.2;
    }
    post([-halfW(CZ0), ROOF - 0.01, CZ0], [halfW(CZ0), ROOF - 0.01, CZ0], 0.06, 0.06);
    // المساحات (خارج الزجاج)
    for (const sd of [1, -1]) {
      const wp = new THREE.Group(); wp.position.set(sd * 0.55, SILL + 0.03, -17.45);
      const arm = add(new THREE.BoxGeometry(0.02, 0.012, 0.6), M.dark, 0, 0, -0.0, wp);
      arm.rotation.y = sd * 1.35; arm.position.x = -sd * 0.28;
      g.add(wp);
    }
  }

  // ================= الأرضية والدواسات =================
  add(new THREE.PlaneGeometry(2.6, 4.6).rotateX(-Math.PI / 2), M.carpet, 0, -0.15, -15.6);
  for (const x of [-0.52, 0.52]) for (const dx of [-0.11, 0.11]) {
    const p = add(roundBox(0.07, 0.16, 0.025, 0.008), M.metal, x + dx, -0.02, -16.85); p.rotation.x = -0.55;
  }

  // ================= لوحة العدادات الرئيسية =================
  const panelMat = M.grey;
  const panelTex = (() => {
    const W = 2048, H = 606;
    const [c, ctx] = makeCanvas(W, H);
    const X = (x) => (x + 1.05) / 2.1 * W, Y = (y) => (0.31 - y) / 0.62 * H, S = W / 2.1;
    ctx.fillStyle = '#5d6c78'; ctx.fillRect(0, 0, W, H);
    const r = rng(21);
    for (let i = 0; i < 3000; i++) { ctx.fillStyle = `rgba(0,0,0,${r() * 0.04})`; ctx.fillRect(r() * W, r() * H, 2, 2); }
    // فواصل الألواح
    ctx.strokeStyle = 'rgba(20,25,30,0.7)'; ctx.lineWidth = 3;
    for (const x of [-0.92, -0.65, -0.39, -0.14, 0.14, 0.39, 0.65, 0.92]) { ctx.beginPath(); ctx.moveTo(X(x), 0); ctx.lineTo(X(x), H); ctx.stroke(); }
    const btn = (x, y, label, lit) => {
      const bx = X(x), by = Y(y);
      ctx.fillStyle = '#1b1e21'; ctx.fillRect(bx - 22, by - 16, 44, 32);
      ctx.fillStyle = '#3a3f44'; ctx.fillRect(bx - 22, by - 16, 44, 3);
      if (lit) { ctx.fillStyle = lit; ctx.font = 'bold 10px Arial'; ctx.textAlign = 'center'; ctx.fillText(lit === '#ffb000' ? 'FAULT' : 'ON', bx, by + 10); }
      ctx.fillStyle = '#e8e8e8'; ctx.font = '11px Arial'; ctx.textAlign = 'center'; ctx.fillText(label, bx, by - 22);
    };
    const knob = (x, y, rad, label) => {
      const bx = X(x), by = Y(y);
      const g = ctx.createRadialGradient(bx - rad * 0.3, by - rad * 0.3, 1, bx, by, rad);
      g.addColorStop(0, '#5a5f64'); g.addColorStop(1, '#141618');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bx, by, rad, 0, 7); ctx.fill();
      ctx.strokeStyle = '#ddd'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx, by - rad); ctx.stroke();
      if (label) { ctx.fillStyle = '#e8e8e8'; ctx.font = '12px Arial'; ctx.textAlign = 'center'; ctx.fillText(label, bx, by + rad + 14); }
    };
    // أزرار جانبية للطيارين
    btn(-1.0, 0.2, 'MASTER WARN', '#ff2a10'); btn(-1.0, 0.1, 'MASTER CAUT', '#ffb000'); btn(-1.0, -0.02, 'CHRONO'); btn(-1.0, -0.14, 'SIDE STICK');
    btn(1.0, 0.2, 'MASTER WARN'); btn(1.0, 0.1, 'MASTER CAUT'); btn(1.0, -0.02, 'CHRONO'); btn(1.0, -0.14, 'SIDE STICK');
    knob(-0.65, -0.18, 14, 'PFD BRT'); knob(-0.39, -0.18, 14, 'ND BRT'); knob(0.39, -0.18, 14, 'ND BRT'); knob(0.65, -0.18, 14, 'PFD BRT');
    // عدادات احتياطية (ISIS) والساعة
    const isis = (x, y) => {
      const bx = X(x), by = Y(y), sz = 0.1 * S;
      ctx.fillStyle = '#0a0a0a'; ctx.fillRect(bx - sz / 2 - 8, by - sz / 2 - 8, sz + 16, sz + 16);
      ctx.save(); ctx.beginPath(); ctx.rect(bx - sz / 2, by - sz / 2, sz, sz); ctx.clip();
      ctx.fillStyle = '#1d84d8'; ctx.fillRect(bx - sz / 2, by - sz / 2, sz, sz / 2);
      ctx.fillStyle = '#7a4b22'; ctx.fillRect(bx - sz / 2, by, sz, sz / 2);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(bx - sz / 2, by); ctx.lineTo(bx + sz / 2, by); ctx.stroke();
      ctx.strokeStyle = '#ffe600'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(bx - 30, by); ctx.lineTo(bx - 10, by); ctx.moveTo(bx + 10, by); ctx.lineTo(bx + 30, by); ctx.stroke();
      ctx.restore();
    };
    isis(-0.27, 0.08);
    knob(-0.27, -0.12, 26, 'CLOCK');
    // الفرامل الآلية والعجلات
    btn(0.24, 0.2, 'LO'); btn(0.30, 0.2, 'MED'); btn(0.36, 0.2, 'MAX');
    ctx.fillStyle = '#e8e8e8'; ctx.font = 'bold 13px Arial'; ctx.textAlign = 'center'; ctx.fillText('AUTO BRK', X(0.30), Y(0.26));
    ctx.fillText('LDG GEAR', X(0.32), Y(0.04));
    for (const [x, y] of [[0.27, -0.12], [0.32, -0.12], [0.37, -0.12]]) { ctx.fillStyle = '#123a1c'; ctx.beginPath(); ctx.moveTo(X(x) - 14, Y(y) - 10); ctx.lineTo(X(x) + 14, Y(y) - 10); ctx.lineTo(X(x), Y(y) + 12); ctx.fill(); }
    ctx.fillStyle = '#e8e8e8'; ctx.fillText('BRK FAN', X(-0.12), Y(-0.24)); btn(-0.12, -0.18, '');
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  })();
  const panelFace = new THREE.MeshStandardMaterial({ map: panelTex, roughness: 0.65, normalMap: nrm, normalScale: new THREE.Vector2(0.15, 0.15) });
  const panel = new THREE.Group();
  panel.position.set(0, 0.6, -16.8); panel.rotation.x = -14 * DEG;
  g.add(panel);
  add(new THREE.BoxGeometry(2.1, 0.62, 0.14), [panelMat, panelMat, panelMat, panelMat, panelFace, panelMat], 0, -0.035, -0.07, panel);
  // جناحا اللوحة المائلان للخارج
  for (const sd of [1, -1]) {
    const w = add(new THREE.BoxGeometry(0.25, 0.5, 0.1), panelMat, sd * 1.15, -0.06, 0.06, panel);
    w.rotation.y = -sd * 0.6;
  }
  // الشاشات
  const screens = {};
  const scrMat = (tex) => new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const screenGlass = new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.18, clearcoat: 1, clearcoatRoughness: 0.05, depthWrite: false });
  const addScreen = (name, x, y, size = 0.205, parent = panel) => {
    const s = makeScreen(512, 512);
    const bz = add(roundBox(size + 0.05, size + 0.05, 0.03, 0.008), M.bezel, x, y, 0.005, parent);
    add(new THREE.PlaneGeometry(size, size), scrMat(s.tex), x, y, 0.022, parent);
    add(new THREE.PlaneGeometry(size, size), screenGlass, x, y, 0.024, parent);
    // مقابض السطوع
    add(new THREE.CylinderGeometry(0.009, 0.01, 0.015, 12).rotateX(Math.PI / 2), M.knob, x + size / 2 + 0.01, y - size / 2 - 0.005, 0.03, parent);
    screens[name] = s;
  };
  addScreen('pfd', -0.78, 0.0); addScreen('nd', -0.52, 0.0);
  addScreen('ewd', 0.0, 0.105, 0.19); addScreen('sd', 0.0, -0.145, 0.19);
  addScreen('nd2', 0.52, 0.0); addScreen('pfd2', 0.78, 0.0);
  // ذراع العجلات (بمقبض على شكل عجلة)
  const gearLever = new THREE.Group(); gearLever.position.set(0.32, -0.04, 0.02); panel.add(gearLever);
  add(new THREE.BoxGeometry(0.012, 0.08, 0.012), M.metal, 0, 0, 0.03, gearLever);
  add(new THREE.CylinderGeometry(0.022, 0.022, 0.015, 16).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4 }), 0, 0.045, 0.03, gearLever);
  // عدادات احتياطية: مفاتيح
  add(new THREE.CylinderGeometry(0.014, 0.016, 0.02, 16).rotateX(Math.PI / 2), M.knob, -0.27, -0.12, 0.02, panel);

  // ================= واقي الوهج وFCU =================
  const glareGeo = extrudeProfile([[-17.4, 0.84], [-17.4, 0.93], [-16.8, 0.952], [-16.66, 0.948], [-16.585, 0.93], [-16.57, 0.84]], 1.98);
  add(glareGeo, M.fabric);
  const fcuTex = makeScreen(1024, 128);
  const efisTex = canvasTex(512, 160, (ctx, w, h) => {
    ctx.fillStyle = '#5d6c78'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e8e8e8'; ctx.font = 'bold 15px Arial'; ctx.textAlign = 'center';
    ['CSTR', 'WPT', 'VOR.D', 'NDB', 'ARPT'].forEach((t, i) => { ctx.fillStyle = '#1b1e21'; ctx.fillRect(20 + i * 62, 20, 50, 36); ctx.fillStyle = '#e8e8e8'; ctx.fillText(t, 45 + i * 62, 75); });
    ['FD', 'LS'].forEach((t, i) => { ctx.fillStyle = '#1b1e21'; ctx.fillRect(360 + i * 64, 20, 50, 36); ctx.fillStyle = '#2bd94e'; ctx.fillRect(370 + i * 64, 26, 30, 4); ctx.fillStyle = '#e8e8e8'; ctx.fillText(t, 385 + i * 64, 75); });
    ctx.fillText('QNH  hPa  inHg', 120, 130); ctx.fillText('ROSE  ARC  NAV  PLAN', 390, 130);
  });
  {
    const fcuPanel = new THREE.Group(); fcuPanel.position.set(0, 0.905, -16.565); fcuPanel.rotation.x = -0.18; g.add(fcuPanel);
    add(new THREE.BoxGeometry(0.66, 0.11, 0.02), M.grey, 0, 0, -0.01, fcuPanel);
    add(new THREE.PlaneGeometry(0.64, 0.08), new THREE.MeshBasicMaterial({ map: fcuTex.tex, toneMapped: false }), 0, 0, 0.002, fcuPanel);
    for (const x of [-0.2, -0.06, 0.1, 0.25]) {
      add(new THREE.CylinderGeometry(0.016, 0.018, 0.025, 20).rotateX(Math.PI / 2), M.knob, x, -0.03, 0.015, fcuPanel);
    }
    for (const sd of [1, -1]) {
      const ef = add(new THREE.PlaneGeometry(0.3, 0.094), new THREE.MeshStandardMaterial({ map: efisTex, roughness: 0.6 }), sd * 0.56, 0.905, -16.568);
      ef.rotation.x = -0.18;
      add(new THREE.CylinderGeometry(0.014, 0.016, 0.02, 16).rotateX(Math.PI / 2), M.knob, sd * 0.56 - 0.1, 0.89, -16.55).rotation.x = Math.PI / 2 - 0.18;
      add(new THREE.CylinderGeometry(0.014, 0.016, 0.02, 16).rotateX(Math.PI / 2), M.knob, sd * 0.56 + 0.1, 0.89, -16.55).rotation.x = Math.PI / 2 - 0.18;
    }
    screens.fcu = fcuTex;
    // بوصلة احتياطية فوق الزجاج الأوسط
    add(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 20).rotateX(Math.PI / 2), M.dark, 0, ROOF - 0.12, -17.15);
  }

  // ================= القاعدة الوسطى =================
  add(extrudeProfile([[-16.62, -0.15], [-16.62, 0.47], [-16.15, 0.43], [-15.25, 0.37], [-15.25, -0.15]], 0.52), M.grey);
  const slopePlane = (tex, z0, y0, z1, y1, w = 0.5) => {
    const len = Math.hypot(z1 - z0, y1 - y0);
    const m = add(new THREE.PlaneGeometry(w, len), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, normalMap: nrm, normalScale: new THREE.Vector2(0.1, 0.1) }), 0, (y0 + y1) / 2 + 0.002, (z0 + z1) / 2);
    m.rotation.x = -Math.PI / 2 + Math.atan2(y0 - y1, z1 - z0);
    return m;
  };
  const mcduTex = canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#5d6c78'; ctx.fillRect(0, 0, w, h);
    for (const x0 of [8, 262]) {
      ctx.fillStyle = '#1c1f22'; ctx.fillRect(x0, 10, 242, 490);
      ctx.fillStyle = '#020403'; ctx.fillRect(x0 + 26, 22, 190, 150);
      ctx.font = 'bold 13px Consolas, monospace'; ctx.textAlign = 'left';
      [['      INIT A', '#fff'], [' CO RTE    FROM/TO', '#fff'], ['MSRMSR1   HECA/OMDB', '#2ee6f0'], [' ALTN/CO RTE', '#fff'], ['OEJN/NONE', '#2ee6f0'], [' FLT NBR', '#fff'], ['EGA101', '#2ee6f0'], [' COST INDEX  CRZ FL', '#fff'], ['35        FL350', '#2ee6f0']]
        .forEach(([l, c], i) => { ctx.fillStyle = c; ctx.fillText(l, x0 + 30, 40 + i * 15); });
      for (let r = 0; r < 6; r++) { ctx.fillStyle = '#d8d8d8'; ctx.fillRect(x0 + 6, 32 + r * 22, 16, 9); ctx.fillRect(x0 + 220, 32 + r * 22, 16, 9); }
      const keys = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      for (let r = 0; r < 3; r++) for (let k = 0; k < 6; k++) { ctx.fillStyle = '#2f3337'; ctx.fillRect(x0 + 12 + k * 37, 190 + r * 30, 32, 22); ctx.fillStyle = '#ddd'; ctx.font = '9px Arial'; ctx.fillText(['DIR', 'PROG', 'PERF', 'INIT', 'DATA', 'BRT', 'F-PLN', 'RAD', 'FUEL', 'SEC', 'ATC', 'MENU', 'AIR', '↑', '→', '↓', '←', 'OVFY'][r * 6 + k] || '', x0 + 15 + k * 37, 204 + r * 30); }
      for (let i = 0; i < 26; i++) { const k = i % 5, r = Math.floor(i / 5); ctx.fillStyle = '#2f3337'; ctx.fillRect(x0 + 100 + k * 28, 290 + r * 30, 24, 24); ctx.fillStyle = '#fff'; ctx.font = 'bold 12px Arial'; ctx.fillText(keys[i], x0 + 107 + k * 28, 307 + r * 30); }
      for (let i = 0; i < 12; i++) { const k = i % 3, r = Math.floor(i / 3); ctx.fillStyle = '#2f3337'; ctx.beginPath(); ctx.arc(x0 + 30 + k * 26, 302 + r * 30, 11, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText('123456789.0-'[i], x0 + 26 + k * 26, 306 + r * 30); }
    }
  });
  const quadTex = canvasTex(512, 900, (ctx, w, h) => {
    ctx.fillStyle = '#5d6c78'; ctx.fillRect(0, 0, w, h);
    const r = rng(5); for (let i = 0; i < 1500; i++) { ctx.fillStyle = `rgba(0,0,0,${r() * 0.05})`; ctx.fillRect(r() * w, r() * h, 2, 2); }
    // ربع الدفع
    ctx.fillStyle = '#26292c'; ctx.fillRect(150, 30, 212, 330);
    ctx.fillStyle = '#0c0d0e'; ctx.fillRect(195, 40, 18, 310); ctx.fillRect(300, 40, 18, 310);
    ctx.fillStyle = '#e8e8e8'; ctx.font = 'bold 17px Arial'; ctx.textAlign = 'right';
    [['TOGA', 50], ['FLX MCT', 105], ['CL', 160], ['IDLE', 250], ['REV', 330]].forEach(([l, y]) => { ctx.fillText(l, 142, y); ctx.fillRect(150, y - 6, 20, 3); });
    ctx.textAlign = 'center'; ctx.fillStyle = '#e8e8e8';
    ctx.fillText('SPEED BRAKE', 75, 390); ctx.fillText('FLAPS', 437, 390);
    ['RET', '1/2', 'FULL'].forEach((t, i) => ctx.fillText(t, 40, 40 + i * 110));
    ['0', '1', '2', '3', 'FULL'].forEach((t, i) => ctx.fillText(t, 470, 40 + i * 75));
    // مفاتيح المحركات
    ctx.fillText('ENG 1', 175, 430); ctx.fillText('ENG 2', 335, 430);
    for (const x of [175, 335]) { ctx.fillStyle = '#0d0d0d'; ctx.fillRect(x - 32, 445, 64, 100); ctx.fillStyle = '#c81e1e'; ctx.fillRect(x - 12, 460, 24, 70); }
    ctx.fillStyle = '#e8e8e8'; ctx.fillText('MASTER', 255, 500);
    ctx.fillText('ENG MODE:  CRANK   NORM   IGN/START', 256, 590);
    ctx.fillStyle = '#121416'; ctx.beginPath(); ctx.arc(256, 640, 26, 0, 7); ctx.fill();
    // لوحات الراديو
    for (const x0 of [10, 262]) {
      ctx.fillStyle = '#1c1f22'; ctx.fillRect(x0, 690, 240, 190);
      ctx.fillStyle = '#060606'; ctx.fillRect(x0 + 20, 705, 90, 34); ctx.fillRect(x0 + 130, 705, 90, 34);
      ctx.fillStyle = '#ffad1f'; ctx.font = 'bold 22px Consolas'; ctx.fillText('118.100', x0 + 65, 730); ctx.fillText('121.900', x0 + 175, 730);
      for (let i = 0; i < 8; i++) { ctx.fillStyle = '#2f3337'; ctx.fillRect(x0 + 15 + (i % 4) * 56, 760 + Math.floor(i / 4) * 52, 46, 36); }
    }
    ctx.fillStyle = '#e8e8e8'; ctx.font = 'bold 14px Arial';
    ctx.fillText('PARK BRK', 256, 670);
  });
  slopePlane(mcduTex, -16.61, 0.47, -16.16, 0.43);
  slopePlane(quadTex, -16.14, 0.43, -15.26, 0.37);
  // أذرع الدفع (بمقابض T)
  const levers = [];
  for (const x of [-0.055, 0.055]) {
    const piv = new THREE.Group(); piv.position.set(x, 0.38, -15.95);
    add(roundBox(0.02, 0.17, 0.035, 0.006), M.metal, 0, 0.085, 0, piv);
    const grip = add(roundBox(0.085, 0.035, 0.045, 0.012), M.dark, x > 0 ? -0.015 : 0.015, 0.175, 0, piv);
    add(new THREE.BoxGeometry(0.03, 0.006, 0.02), M.metal, x > 0 ? -0.015 : 0.015, 0.195, 0, piv);
    g.add(piv); levers.push(piv);
    grip.userData.lever = true;
  }
  const flapLever = new THREE.Group(); flapLever.position.set(0.2, 0.39, -15.98);
  add(new THREE.BoxGeometry(0.014, 0.12, 0.014), M.metal, 0, 0.06, 0, flapLever);
  add(roundBox(0.06, 0.03, 0.04, 0.008), new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.4 }), 0, 0.125, 0, flapLever);
  g.add(flapLever);
  const spdLever = new THREE.Group(); spdLever.position.set(-0.2, 0.39, -16.0);
  add(new THREE.BoxGeometry(0.012, 0.11, 0.012), M.metal, 0, 0.055, 0, spdLever);
  add(roundBox(0.05, 0.025, 0.03, 0.008), M.dark, 0, 0.115, 0, spdLever);
  g.add(spdLever);
  add(new THREE.CylinderGeometry(0.024, 0.026, 0.03, 20), M.dark, 0, 0.385, -15.62);
  for (const x of [-0.07, 0.07]) add(new THREE.CylinderGeometry(0.008, 0.008, 0.04, 8), M.red, x, 0.4, -15.73).rotation.x = 0.5;

  // ================= الكونسولات الجانبية وعصي التحكم =================
  const sticks = [];
  const sideTex = canvasTex(256, 512, (ctx, w, h) => {
    ctx.fillStyle = '#5d6c78'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#26292c'; ctx.beginPath(); ctx.arc(128, 150, 60, 0, 7); ctx.fill();
    ctx.fillStyle = '#e8e8e8'; ctx.font = 'bold 14px Arial'; ctx.textAlign = 'center';
    ctx.fillText('OXY MASK', 128, 330); ctx.fillStyle = '#26292c'; ctx.fillRect(40, 345, 176, 120);
    ctx.fillStyle = '#f0c020'; ctx.fillRect(60, 360, 136, 8);
    ctx.fillStyle = '#e8e8e8'; ctx.fillText('NOSE WHEEL STEERING', 128, 40);
  });
  for (const sd of [-1, 1]) {
    const cx = sd * 0.98;
    add(roundBox(0.32, 0.5, 1.25, 0.03), M.grey, cx, 0.2, -15.75);
    const top = add(new THREE.PlaneGeometry(0.3, 1.2), new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.65 }), cx, 0.452, -15.75);
    top.rotation.x = -Math.PI / 2;
    // عصا التحكم (sidestick) بقبضة منحنية
    const piv = new THREE.Group(); piv.position.set(cx, 0.46, -16.05 + 0.25);
    add(new THREE.CylinderGeometry(0.035, 0.05, 0.02, 20), new THREE.MeshStandardMaterial({ color: 0x0f1012, roughness: 0.95 }), 0, 0.005, 0, piv);
    const gripPts = [[0.0, 0], [0.018, 0.0], [0.02, 0.04], [0.026, 0.09], [0.03, 0.13], [0.026, 0.16], [0.015, 0.175], [0.0, 0.18]].map(([r, y]) => new THREE.Vector2(r, y));
    const grip = add(new THREE.LatheGeometry(gripPts, 20), M.knob, 0, 0.012, 0, piv);
    grip.scale.set(1, 1, 1.3); grip.rotation.x = 0.15;
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.01, 10), M.red, 0.012 * -sd, 0.185, 0.02, piv); // زر فصل الطيار الآلي
    g.add(piv); sticks.push(piv);
    // عجلة توجيه العجلة الأمامية (tiller)
    const til = add(new THREE.TorusGeometry(0.06, 0.012, 8, 24), M.dark, cx + sd * 0.02, 0.48, -16.15);
    til.rotation.x = -Math.PI / 2 + 0.3;
  }

  // ================= المقاعد =================
  for (const x of [-0.52, 0.52]) {
    const seat = new THREE.Group(); seat.position.set(x, 0, -15.15); g.add(seat);
    add(new THREE.CylinderGeometry(0.05, 0.08, 0.35, 12), M.metal, 0, 0.02, 0, seat);
    add(roundBox(0.52, 0.12, 0.5, 0.05), M.seat, 0, 0.28, 0, seat);
    add(roundBox(0.46, 0.04, 0.46, 0.02), M.sheep, 0, 0.35, 0, seat);
    const back = add(roundBox(0.5, 0.78, 0.13, 0.05), M.seat, 0, 0.72, 0.24, seat); back.rotation.x = -0.14;
    const sb = add(roundBox(0.44, 0.7, 0.03, 0.015), M.sheep, 0, 0.72, 0.17, seat); sb.rotation.x = -0.14;
    add(roundBox(0.3, 0.2, 0.12, 0.04), M.seat, 0, 1.18, 0.31, seat).rotation.x = -0.14;
    for (const sx of [-0.28, 0.28]) add(roundBox(0.06, 0.05, 0.38, 0.02), M.seat, sx, 0.52, 0.03, seat);
  }

  // ================= اللوحة العلوية =================
  const ovTex = canvasTex(1024, 1400, (ctx, w, h) => {
    ctx.fillStyle = '#5d6c78'; ctx.fillRect(0, 0, w, h);
    const r = rng(9);
    const sections = [['ELEC', 30, 30, 460, 300], ['HYD', 520, 30, 470, 300], ['FUEL', 30, 360, 460, 250], ['AIR COND', 520, 360, 470, 250], ['ANTI ICE', 30, 640, 300, 200], ['APU', 360, 640, 260, 200], ['SIGNS', 650, 640, 340, 200], ['EXT LT', 30, 870, 960, 220], ['CABIN PRESS', 30, 1120, 470, 240], ['ENG', 530, 1120, 460, 240]];
    for (const [name, x, y, sw, sh] of sections) {
      ctx.strokeStyle = '#e8e8e8'; ctx.lineWidth = 3; ctx.strokeRect(x, y + 14, sw, sh - 14);
      ctx.fillStyle = '#5d6c78'; ctx.fillRect(x + sw / 2 - 70, y, 140, 28);
      ctx.fillStyle = '#e8e8e8'; ctx.font = 'bold 20px Arial'; ctx.textAlign = 'center'; ctx.fillText(name, x + sw / 2, y + 22);
      const cols = Math.floor(sw / 78), rows = Math.floor((sh - 40) / 86);
      for (let rr = 0; rr < rows; rr++) for (let k = 0; k < cols; k++) {
        const bx = x + 20 + k * 78, by = y + 44 + rr * 86;
        if (r() < 0.2) { // مفتاح دوار
          ctx.fillStyle = '#141618'; ctx.beginPath(); ctx.arc(bx + 26, by + 26, 20, 0, 7); ctx.fill();
          ctx.strokeStyle = '#e8e8e8'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(bx + 26, by + 26); ctx.lineTo(bx + 26 + Math.cos(r() * 6) * 18, by + 26 + Math.sin(r() * 6) * 18); ctx.stroke();
        } else { // زر ضاغط بإضاءة
          ctx.fillStyle = '#16191b'; ctx.fillRect(bx, by, 54, 46);
          ctx.fillStyle = '#2a2e32'; ctx.fillRect(bx + 3, by + 3, 48, 40);
          const st = r();
          ctx.font = 'bold 11px Arial'; ctx.textAlign = 'center';
          if (st < 0.12) { ctx.fillStyle = '#ffb000'; ctx.fillText('FAULT', bx + 27, by + 18); }
          if (st > 0.75) { ctx.fillStyle = '#e8e8e8'; ctx.fillText('OFF', bx + 27, by + 36); }
          else if (st > 0.55) { ctx.fillStyle = '#2bd94e'; ctx.fillText('ON', bx + 27, by + 36); }
        }
        ctx.fillStyle = '#e8e8e8'; ctx.font = '11px Arial'; ctx.textAlign = 'center';
        ctx.fillText(['GEN', 'BAT', 'PUMP', 'BLEED', 'PACK', 'XFEED', 'ENG', 'WING', 'BEACON', 'STROBE', 'NAV', 'LAND', 'TAXI', 'SEAT', 'MODE', 'IGN'][Math.floor(r() * 16)], bx + 27, by + 62);
      }
    }
    // نقاط مسامير
    for (let i = 0; i < 80; i++) { ctx.fillStyle = '#3a454f'; ctx.beginPath(); ctx.arc(r() * w, r() * h, 3, 0, 7); ctx.fill(); }
  });
  const ovMat = new THREE.MeshStandardMaterial({ map: ovTex, roughness: 0.65, normalMap: nrm, normalScale: new THREE.Vector2(0.1, 0.1) });
  const overhead = add(new THREE.BoxGeometry(0.92, 0.06, 1.15), [M.grey, M.grey, M.grey, ovMat, M.grey, M.grey], 0, ROOF - 0.06, -15.7);
  overhead.rotation.x = -0.1;
  // مفاتيح صغيرة بارزة على اللوحة العلوية
  {
    const r = rng(12); const sw = new THREE.CylinderGeometry(0.006, 0.006, 0.03, 6);
    const inst = new THREE.InstancedMesh(sw, M.metal, 60); const m4 = new THREE.Matrix4();
    for (let i = 0; i < 60; i++) { m4.makeTranslation((r() - 0.5) * 0.8, ROOF - 0.105, -15.2 - r() * 1.0); inst.setMatrixAt(i, m4); }
    g.add(inst);
  }

  // ================= زجاج القمرة: أتربة دقيقة وآثار المساحات وانعكاس خفيف =================
  const dirtTex = canvasTex(1024, 640, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const r = rng(31);
    for (let i = 0; i < 2600; i++) { const a = r() * 0.25; ctx.fillStyle = `rgba(255,248,235,${a})`; ctx.beginPath(); ctx.arc(r() * w, r() * h, r() * 1.4 + 0.3, 0, 7); ctx.fill(); }
    // أقواس المساحات
    ctx.strokeStyle = 'rgba(255,250,240,0.10)'; ctx.lineWidth = 2;
    for (let k = 0; k < 26; k++) { ctx.beginPath(); ctx.arc(w * 0.5, h * 1.05, h * (0.55 + k * 0.012), Math.PI * 1.12, Math.PI * 1.88); ctx.stroke(); }
    // بقايا حشرات وبقع
    for (let i = 0; i < 40; i++) { ctx.fillStyle = `rgba(230,220,200,${0.25 + r() * 0.3})`; ctx.beginPath(); ctx.ellipse(r() * w, h * 0.65 + r() * h * 0.35, 2 + r() * 3, 1 + r() * 2, r() * 3, 0, 7); ctx.fill(); }
    const g = ctx.createLinearGradient(0, h, 0, 0); g.addColorStop(0, 'rgba(255,255,255,0.06)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  });
  const glassMat = new THREE.MeshBasicMaterial({ map: dirtTex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const glassPanes = [];
  for (const sd of [-1, 1]) {
    const front = add(new THREE.PlaneGeometry(1.05, 0.72), glassMat, sd * 0.52, 1.22, -17.12);
    front.rotation.order = 'YXZ'; front.rotation.y = -sd * 0.42; front.rotation.x = -0.95;
    const side = add(new THREE.PlaneGeometry(0.62, 0.6), glassMat, sd * 1.12, 1.24, -16.3);
    side.rotation.y = -sd * Math.PI / 2 + sd * 0.2;
    glassPanes.push(front, side);
  }

  // ================= إضاءة داخلية =================
  const dome = new THREE.PointLight(0xffe6c0, 0, 3, 2); dome.position.set(0, 1.45, -15.6); g.add(dome);
  const flood = new THREE.PointLight(0xffd7a0, 0, 2.5, 2); flood.position.set(0, 1.0, -16.3); g.add(flood);

  g.traverse((o) => { if (o.isMesh || o.isInstancedMesh) { o.receiveShadow = true; o.castShadow = !(o.material && (o.material.isMeshBasicMaterial || o.material.transparent)); } });

  let acc = 0, deck = null;
  const iesi = makeScreen(256, 256);
  return {
    group: g, screens,
    // swap the procedural cockpit for the detailed flight deck model
    useDeck(d) {
      deck = d;
      for (const c of [...g.children]) if (!c.isLight) c.visible = false;
      g.add(d.root);
      const scr = (tex) => new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
      for (const [k, node] of Object.entries(d.screenNodes)) {
        if (!node) continue;
        if (k === 'ewd2') { node.visible = false; continue; }
        const src = k === 'iesi' ? iesi : screens[k];
        const t = new THREE.CanvasTexture(src.c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8;
        src.deckTex = t;
        node.material = scr(t); node.castShadow = false;
      }
    },
    update(dt, s, ndRange) {
      if (deck) deck.pose(s);
      for (const st of sticks) { st.rotation.x = -s.pitchIn * 0.28; st.rotation.z = -s.rollIn * 0.28; }
      levers.forEach((l) => { l.rotation.x = s.reverse ? 0.75 - s.throttle * 0.3 : 0.45 - s.throttle * 0.9; });
      flapLever.position.z = -16.08 + s.flapIdx * 0.04;
      spdLever.position.z = s.spoilerHandle > 0.1 ? -15.85 : -16.0;
      spdLever.position.y = s.spoilerArmed ? 0.41 : 0.39;
      gearLever.position.y = s.gearHandle ? -0.08 : -0.0;
      dome.intensity = s.night * 0.5;
      glassMat.opacity = 0.25 + (1 - s.night) * 0.35;
      flood.intensity = s.night * 0.7;
      acc += dt;
      if (acc < 1 / 24) return;
      acc = 0;
      drawPFD(screens.pfd.ctx, s); screens.pfd.tex.needsUpdate = true;
      drawND(screens.nd.ctx, s, ndRange); screens.nd.tex.needsUpdate = true;
      screens.pfd2.ctx.drawImage(screens.pfd.c, 0, 0); screens.pfd2.tex.needsUpdate = true;
      screens.nd2.ctx.drawImage(screens.nd.c, 0, 0); screens.nd2.tex.needsUpdate = true;
      drawEWD(screens.ewd.ctx, s); screens.ewd.tex.needsUpdate = true;
      drawSD(screens.sd.ctx, s); screens.sd.tex.needsUpdate = true;
      drawFCU(screens.fcu.ctx, s); screens.fcu.tex.needsUpdate = true;
      if (deck) {
        for (const k of ['pfd', 'pfd2', 'nd', 'nd2', 'ewd', 'sd']) if (screens[k].deckTex) screens[k].deckTex.needsUpdate = true;
        drawIESI(iesi.ctx, s); if (iesi.deckTex) iesi.deckTex.needsUpdate = true;
      }
    },
  };
}
