// تفاصيل واقعية للمطار: لافتات الممرات، أعمدة إنارة الساحة، معدات الخدمة الأرضية، مناطق الانفجار، أرقام المواقف، سياج
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, makeCanvas } from './util.js';

const L = (u, w) => [w, -u];

function canvasTex(w, h, draw) {
  const [c, ctx] = makeCanvas(w, h); draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// قطعة ملونة (vertex colors) للدمج في نموذج واحد
function part(geo, color, x = 0, y = 0, z = 0, ry = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const wheel = (r, w) => new THREE.CylinderGeometry(r, r, w, 12).rotateZ(Math.PI / 2);

// نماذج معدات الخدمة الأرضية (طول المركبة على محور z)
function gseModels() {
  const M = {};
  const wheels4 = (r, w, x, z, y = r) => [[-x, -z], [x, -z], [-x, z], [x, z]].map(([a, b]) => part(wheel(r, w), 0x151515, a, y, b));
  M.fuel = mergeGeometries([
    part(box(2.4, 1.3, 2.2), 0xe9e9e6, 0, 1.4, -3.4), part(box(2.2, 0.9, 1.4), 0x1a2633, 0, 2.3, -3.6),
    part(new THREE.CylinderGeometry(1.25, 1.25, 7.0, 20).rotateX(Math.PI / 2), 0xf1f1ef, 0, 1.95, 1.4),
    part(box(2.4, 0.4, 9.6), 0x303030, 0, 0.75, -0.6), part(box(2.6, 0.2, 0.4), 0xd8b000, 0, 1.0, 5.0),
    ...wheels4(0.55, 0.45, 1.05, 3.6, 0.55), ...wheels4(0.55, 0.45, 1.05, 2.2, 0.55),
  ]);
  M.catering = mergeGeometries([
    part(box(2.3, 1.4, 2.0), 0xffffff, 0, 1.3, -3.0), part(box(2.1, 0.8, 1.3), 0x1a2633, 0, 2.2, -3.2),
    part(box(2.5, 2.6, 4.4), 0xf4f4f4, 0, 3.9, 0.9), part(box(2.52, 0.4, 4.42), 0x0f5aa0, 0, 2.8, 0.9),
    part(box(1.6, 2.4, 0.4), 0x888888, 0, 1.8, 0.9),
    part(box(2.4, 0.4, 7.4), 0x303030, 0, 0.75, -0.6), ...wheels4(0.5, 0.4, 1.0, 2.8, 0.5),
  ]);
  M.tug = mergeGeometries([
    part(box(1.4, 0.9, 2.4), 0xf2c200, 0, 0.75, 0), part(box(1.2, 0.9, 0.9), 0x1a2633, 0, 1.6, 0.4),
    ...wheels4(0.35, 0.3, 0.7, 0.8, 0.35),
  ]);
  M.cart = mergeGeometries([
    part(box(1.5, 0.15, 2.6), 0x3c3c3c, 0, 0.55, 0), part(box(1.5, 1.1, 2.6), 0x2a5fa8, 0, 1.2, 0),
    part(box(1.3, 0.9, 2.3), 0x6b4a2b, 0, 1.15, 0.05), part(box(0.6, 0.06, 0.06), 0x222222, 0, 0.5, -1.6),
    ...wheels4(0.25, 0.18, 0.65, 0.9, 0.25),
  ]);
  M.belt = mergeGeometries([
    part(box(1.8, 0.8, 4.0), 0xf2c200, 0, 0.7, 0), part(box(0.9, 0.12, 7.0).rotateX(-0.3), 0x222222, 0, 2.0, -1.6),
    part(box(1.1, 0.25, 7.0).rotateX(-0.3), 0xc8c8c8, 0, 1.85, -1.6), ...wheels4(0.35, 0.3, 0.85, 1.4, 0.35),
  ]);
  M.gpu = mergeGeometries([part(box(1.4, 1.3, 2.2), 0xf0f0f0, 0, 0.85, 0), part(box(1.42, 0.25, 2.22), 0xe8a000, 0, 1.3, 0), ...wheels4(0.25, 0.2, 0.6, 0.8, 0.25)]);
  M.bus = mergeGeometries([
    part(box(2.9, 2.6, 13.5), 0xf4f4f4, 0, 1.75, 0), part(box(2.95, 1.0, 13.0), 0x1d2a38, 0, 2.15, 0),
    part(box(2.92, 0.35, 13.52), 0x0f5aa0, 0, 0.75, 0), ...wheels4(0.5, 0.4, 1.3, 5.0, 0.5),
  ]);
  M.cone = mergeGeometries([part(new THREE.ConeGeometry(0.18, 0.7, 10), 0xff5a10, 0, 0.35, 0), part(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 10), 0xffffff, 0, 0.4, 0), part(box(0.4, 0.04, 0.4), 0x222222, 0, 0.02, 0)]);
  M.chock = mergeGeometries([part(box(0.25, 0.18, 0.5), 0xe0b000, 0, 0.09, 0)]);
  return M;
}

export function addAirportDetails(root, { STANDS, STAND_W, RUNWAYS, LY, addLight, playerStand, parkedSet, quality }) {
  const R = rng(1234);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
  const models = gseModels();
  const placements = {};
  const put = (type, u, w, rot, y = 0) => { (placements[type] = placements[type] || []).push([u, w, rot, y]); };
  // place relative to a stand: du = to the aircraft's right, dw = toward its tail (legacy frame: nose toward -w)
  let cur = null;
  const putS = (type, du, dw, rot, y = 0) => {
    const s = cur, [fu, fw] = s.fwd || [0, -1];
    const cu = s.u, cw = s.w ?? STAND_W;
    const ru = -fw, rw = fu; // right vector
    const theta = Math.atan2(-fu, -fw);
    put(type, cu + ru * du - fu * dw, cw + rw * du - fw * dw, rot + theta, y);
  };

  // ---- معدات حول كل طائرة متوقفة (المقدمة نحو -w، اليسار نحو -u) ----
  STANDS.forEach((s, i) => {
    cur = s;
    if (i === playerStand) {
      putS('gpu', 6, -10, 0); putS('cone', 20, 2, 0); put('cone', s.u - 20, STAND_W + 2, 0);
      return;
    }
    const occupied = parkedSet.has(i);
    if (!occupied) { if (R() < 0.5) putS('gpu', 0, -22, Math.PI / 2); return; }
    // شاحنة وقود تحت الجناح الأيمن
    if (R() < 0.6) putS('fuel', 9.5, 1.5, 0.15);
    // شاحنة تموين عند الباب الخلفي الأيمن
    if (R() < 0.5) putS('catering', 5.5, 9.5, Math.PI / 2 + 0.1);
    // سير الحقائب عند باب الشحن الأمامي الأيمن
    putS('belt', 4.6, -9.0, -Math.PI / 2 + 0.25);
    // جرار بعربات حقائب
    putS('tug', 13, -4, 0);
    for (let k = 0; k < 3; k++) putS('cart', 13, -1 + k * 3.2, 0);
    putS('gpu', 3.5, -17, 0.3);
    // أقماع الأمان والحواجز
    for (const [du, dw] of [[-17.5, 4], [17.5, 4], [0, -21], [0, 21], [-5.5, -5.5], [5.5, -5.5]]) putS('cone', du, dw, 0);
    for (const [du, dw] of [[-3.8, 1.3], [3.8, 1.3], [0, -13.6]]) { putS('chock', du, dw - 0.75, 0); putS('chock', du, dw + 0.75, 0); }
  });
  // حافلات ومعدات في منطقة الخدمة خلف المواقف
  const [su, sw] = LY.service;
  for (let i = 0; i < 10; i++) put('bus', su + i * 30, sw, Math.PI / 2);
  for (let i = 0; i < 14; i++) put(i % 2 ? 'tug' : 'cart', su + 400 + i * 6, sw, 0);
  for (let i = 0; i < 6; i++) put('fuel', su + 700 + i * 10, sw - 10, 0);

  for (const [type, list] of Object.entries(placements)) {
    const inst = new THREE.InstancedMesh(models[type], mat, list.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    list.forEach(([u, w, rot, y], i) => {
      const [x, z] = L(u, w);
      q.setFromAxisAngle(up, rot);
      m4.compose(new THREE.Vector3(x, y + 0.03, z), q, one);
      inst.setMatrixAt(i, m4);
    });
    inst.castShadow = true; inst.receiveShadow = true;
    root.add(inst);
  }

  // ---- أعمدة إنارة الساحة ----
  const mastGeo = mergeGeometries([
    part(new THREE.CylinderGeometry(0.25, 0.45, 28, 10), 0xb8bcc0, 0, 14, 0),
    part(box(4.2, 1.0, 1.2), 0x3a3d40, 0, 28.3, 0), part(box(4.0, 0.6, 0.1), 0xfff8e8, 0, 28.0, 0.62),
  ]);
  const masts = [];
  if (LY.mastPts) masts.push(...LY.mastPts);
  else for (let u = LY.masts.u0; u <= LY.masts.u1; u += 125) masts.push([u, LY.masts.w]);
  if (LY.masts && LY.masts.extra) for (let u = LY.masts.extra[0][0]; u <= LY.masts.extra[1][0]; u += 150) masts.push([u, LY.masts.extra[0][1]]);
  const mi = new THREE.InstancedMesh(mastGeo, mat, masts.length);
  masts.forEach(([u, w], i) => {
    const [x, z] = L(u, w); const m4 = new THREE.Matrix4().makeRotationY(Math.PI / 2); m4.setPosition(x, 0, z); mi.setMatrixAt(i, m4);
    for (const d of [-1.5, -0.5, 0.5, 1.5]) addLight(u + d, w + 0.8, 28, new THREE.Color(0xfff1d6), 2.8);
  });
  mi.castShadow = true; root.add(mi);

  // ---- لافتات الممرات (أصفر/أسود للموقع، أحمر للمدرج) ----
  const signTex = (txt, kind) => canvasTex(512, 128, (ctx, w, h) => {
    const parts = txt.split('|');
    const pw = w / parts.length;
    parts.forEach((p, i) => {
      const red = kind === 'rwy' && i === 0, loc = kind === 'loc' || (kind === 'rwy' && i > 0);
      ctx.fillStyle = red ? '#c4121a' : loc ? '#111' : '#f1c40f';
      ctx.fillRect(i * pw, 0, pw, h);
      ctx.fillStyle = red ? '#fff' : loc ? '#f1c40f' : '#111';
      ctx.font = 'bold 84px "Arial Narrow", Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(p, i * pw + pw / 2, h / 2 + 4);
      if (loc) { ctx.strokeStyle = '#f1c40f'; ctx.lineWidth = 6; ctx.strokeRect(i * pw + 10, 10, pw - 20, h - 20); }
    });
  });
  const signs = LY.signs || [];
  const signFrame = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 });
  for (const [u, w, txt, kind] of signs) {
    const t = signTex(txt, kind);
    const n = txt.split('|').length;
    const g = new THREE.Group();
    const face = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.0 });
    face.userData.sign = true;
    const b = new THREE.Mesh(new THREE.BoxGeometry(1.5 * n, 1.0, 0.35), [signFrame, signFrame, signFrame, signFrame, face, face]);
    b.position.y = 0.85; b.castShadow = true; g.add(b);
    for (const dx of [-0.6 * n, 0.6 * n]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.4, 6), signFrame); l.position.set(dx, 0.2, 0); g.add(l); }
    const [x, z] = L(u, w); g.position.set(x, 0, z); g.rotation.y = Math.PI / 2;
    root.add(g);
  }

  // ---- مناطق الانفجار عند أطراف المدرج (أسهم صفراء) ----
  const chevTex = canvasTex(256, 512, (ctx, w, h) => {
    ctx.fillStyle = '#4b4b4b'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#e0ac10'; ctx.lineWidth = 16;
    for (let y = 40; y < h; y += 110) { ctx.beginPath(); ctx.moveTo(0, y + 70); ctx.lineTo(w / 2, y); ctx.lineTo(w, y + 70); ctx.stroke(); }
  });
  const chevMat = new THREE.MeshStandardMaterial({ map: chevTex, roughness: 0.9 });
  for (const rw of RUNWAYS) for (const end of [0, 1]) {
    const len = 120, uc = end === 0 ? rw.u0 - 30 - len / 2 : rw.u1 + 30 + len / 2;
    const geo = new THREE.PlaneGeometry(rw.width, len); geo.rotateX(-Math.PI / 2);
    if (end === 1) geo.rotateY(Math.PI);
    const [x, z] = L(uc, rw.w); geo.translate(x, 0.028, z);
    const m = new THREE.Mesh(geo, chevMat); m.receiveShadow = true; root.add(m);
  }

  // ---- أرقام المواقف المرسومة على الأرض ----
  if (!LY.osm) STANDS.forEach((s, i) => {
    const num = (s.term === 'T3' ? 'C' : s.term === 'T2' ? 'B' : 'A') + String(i % 12 + 1).padStart(2, '0');
    const t = canvasTex(256, 128, (ctx, w, h) => { ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#f0c020'; ctx.font = 'bold 96px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(num, w / 2, h / 2); });
    const geo = new THREE.PlaneGeometry(8, 4); geo.rotateX(-Math.PI / 2); geo.rotateY(-Math.PI / 2);
    const [x, z] = L(s.u, STAND_W + 48); geo.translate(x, 0.07, z);
    root.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.4, roughness: 0.7 })));
  });

  // ---- سياج المطار ----
  {
    const pts = LY.fence;
    const posts = [], wire = [];
    for (let i = 0; i < 4; i++) {
      const [ua, wa] = pts[i], [ub, wb] = pts[(i + 1) % 4];
      const len = Math.hypot(ub - ua, wb - wa), n = Math.floor(len / 6);
      for (let k = 0; k < n; k += quality >= 2 ? 1 : 2) { const t = k / n; posts.push([ua + (ub - ua) * t, wa + (wb - wa) * t]); }
      wire.push([ua, wa, ub, wb, len]);
    }
    const pi = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 5).translate(0, 1.3, 0), new THREE.MeshStandardMaterial({ color: 0x8a8d90, metalness: 0.6, roughness: 0.5 }), posts.length);
    posts.forEach(([u, w], i) => { const [x, z] = L(u, w); pi.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, z)); });
    root.add(pi);
    const fenceTex = canvasTex(64, 64, (ctx) => { ctx.clearRect(0, 0, 64, 64); ctx.strokeStyle = 'rgba(160,165,170,0.9)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(64, 64); ctx.moveTo(64, 0); ctx.lineTo(0, 64); ctx.stroke(); });
    fenceTex.wrapS = fenceTex.wrapT = THREE.RepeatWrapping;
    for (const [ua, wa, ub, wb, len] of wire) {
      const t = fenceTex.clone(); t.repeat.set(len / 0.6, 4); t.needsUpdate = true;
      const geo = new THREE.PlaneGeometry(len, 2.4);
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.6 }));
      const [x1, z1] = L(ua, wa), [x2, z2] = L(ub, wb);
      m.position.set((x1 + x2) / 2, 1.3, (z1 + z2) / 2); m.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
      root.add(m);
    }
  }

  // ---- أعمدة أضواء الاقتراب (هياكل معدنية) ----
  {
    const geo = new THREE.CylinderGeometry(0.06, 0.08, 1, 6).translate(0, 0.5, 0);
    const list = [];
    for (const rw of RUNWAYS) for (const end of [0, 1]) {
      const thr = end === 0 ? rw.u0 : rw.u1, dir = end === 0 ? 1 : -1;
      for (let d = 60; d <= 900; d += 30) list.push([thr - dir * d, rw.w, 1.0 + d * 0.004]);
    }
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xd94020, roughness: 0.6 }), list.length);
    list.forEach(([u, w, h], i) => { const [x, z] = L(u, w); inst.setMatrixAt(i, new THREE.Matrix4().makeScale(1, h, 1).setPosition(x, 0, z)); });
    root.add(inst);
  }

  return {
    setNight(n) {
      root.traverse((o) => { if (o.isMesh && Array.isArray(o.material)) for (const m of o.material) if (m.userData.sign) m.emissiveIntensity = n * 0.9; });
    },
  };
}
