// نموذج طائرة ركاب ضيقة البدن (فئة A320) مبني إجرائياً بأسطح تحكم متحركة وأضواء وعجلات
// الإحداثيات: المقدمة نحو -Z، مركز الثقل عند الأصل، محور البدن y=0، الأرض عند y=-3.65
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCanvas, roundRect, clamp, DEG } from './util.js';

export const GEAR_Y = -3.65;
export const NOSE_GEAR_Z = -13.6, MAIN_GEAR_Z = 1.3, MAIN_GEAR_X = 3.8;
const Z_NOSE = -18.6, Z_TAIL = 19.0;

// ---------- مقطع البدن ----------
export function fuselageSection(z) {
  const R = 1.98, RY = 2.06;
  if (z < -11.5) {
    const t = clamp((z - Z_NOSE) / (-11.5 - Z_NOSE), 0, 1);
    const off = -0.5 * (1 - t) * (1 - t);
    const top = off + RY * Math.pow(1 - Math.pow(1 - t, 3.5), 0.5);
    const bot = off - RY * Math.pow(1 - Math.pow(1 - t, 2.2), 0.5);
    return { rx: R * Math.pow(1 - Math.pow(1 - t, 2.6), 0.5), cy: (top + bot) / 2, ry: Math.max((top - bot) / 2, 0.001) };
  }
  if (z > 7) {
    const t = clamp((z - 7) / (Z_TAIL - 7), 0, 1);
    const bot = -RY + 2.72 * Math.pow(t, 1.3);
    const top = RY - 1.15 * Math.pow(t, 2.3);
    const rx = R * (1 - 0.84 * Math.pow(t, 1.25));
    return { rx, cy: (top + bot) / 2, ry: Math.max((top - bot) / 2, 0.12) };
  }
  return { rx: R, cy: 0, ry: RY };
}
export function fuselageTopY(z) { const s = fuselageSection(z); return s.cy + s.ry; }

function buildFuselageGeo() {
  const NS = 140, NR = 64;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= NS; i++) {
    let t = i / NS;
    // تكثيف المقاطع عند المقدمة والذيل
    t = t < 0.5 ? 0.5 * Math.pow(t * 2, 1.35) : 1 - 0.5 * Math.pow((1 - t) * 2, 1.2);
    const z = Z_NOSE + (Z_TAIL - Z_NOSE) * t;
    const s = fuselageSection(z);
    for (let j = 0; j <= NR; j++) {
      const th = (j / NR) * Math.PI * 2; // 0 = أسفل، π/2 = يمين، π = أعلى
      const x = s.rx * Math.sin(th), y = s.cy - s.ry * Math.cos(th);
      pos.push(i === 0 ? 0 : x, i === 0 ? s.cy : y, z);
      uv.push(t, j / NR);
    }
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) {
    const a = i * (NR + 1) + j, b = a + NR + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------- مقطع جناح (NACA) ----------
// حلقة مقطع: [x(0..1), upper?] من الحافة الخلفية العلوية -> الأمامية -> الخلفية السفلية
function airfoilRing(n) {
  const ring = [];
  const xs = [];
  for (let i = 0; i <= n; i++) xs.push((1 - Math.cos((i / n) * Math.PI)) / 2);
  for (let i = n; i >= 0; i--) ring.push([xs[i], true]);
  for (let i = 1; i <= n; i++) ring.push([xs[i], false]);
  return ring;
}
// sections: [{le:[x,y,z], chord, thick, camber, cStart, cEnd, td:[x,y,z], v}]  الوتر دائماً باتجاه +z
function loft(sections, n = 20) {
  const pos = [], uv = [], idx = [];
  const ringLen = 2 * n + 1;
  const ring = airfoilRing(n);
  sections.forEach((s, si) => {
    const c0 = s.cStart || 0, c1 = s.cEnd ?? 1;
    const td = s.td || [0, 1, 0];
    for (const [x, upper] of ring) {
      const c = c0 + (c1 - c0) * x;
      const tt = thicknessAt(Math.min(c, 1), s.thick, s.camber || 0, upper);
      pos.push(s.le[0] + td[0] * tt * s.chord, s.le[1] + td[1] * tt * s.chord, s.le[2] + c * s.chord + td[2] * tt * s.chord);
      uv.push(x, s.v ?? si / (sections.length - 1));
    }
  });
  for (let i = 0; i < sections.length - 1; i++) {
    for (let k = 0; k < ringLen - 1; k++) {
      const a = i * ringLen + k, b = a + ringLen;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    // إغلاق الحافة الخلفية
    const a = i * ringLen + ringLen - 1, b = a + ringLen, a0 = i * ringLen, b0 = a0 + ringLen;
    idx.push(a, b, a0, a0, b, b0);
  }
  // أغطية الطرفين
  for (const [si, flip] of [[0, true], [sections.length - 1, false]]) {
    const base = si * ringLen;
    for (let k = 1; k < ringLen - 2; k++) {
      const a = base, b = base + k, c = base + k + 1;
      if (flip) idx.push(a, b, c); else idx.push(a, c, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
function thicknessAt(x, thick, camber, upper) {
  const yt = 5 * thick * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  const yc = camber * 4 * x * (1 - x);
  return upper ? yc + yt : yc - yt;
}

// ---------- هندسة الجناح ----------
const TAN_SW = Math.tan(27 * DEG), TAN_DH = Math.tan(5.1 * DEG);
function wingLE(x) { return [x, -1.25 + (x - 1.6) * TAN_DH, -3.9 + (x - 1.6) * TAN_SW]; }
function wingChord(x) {
  if (x <= 6.3) return 7.2 + (4.6 - 7.2) * (x - 1.6) / 4.7;
  return 4.6 + (1.6 - 4.6) * (x - 6.3) / 10.7;
}
function wingThick(x) { return x <= 6.3 ? 0.15 - 0.03 * (x - 1.6) / 4.7 : 0.12 - 0.025 * (x - 6.3) / 10.7; }
function wSec(x, cStart = 0, cEnd = 1) { return { le: wingLE(x), chord: wingChord(x), thick: wingThick(x), camber: 0.018, cStart, cEnd }; }
export function wingUpperY(x, cf) { const le = wingLE(x); return le[1] + thicknessAt(cf, wingThick(x), 0.018, true) * wingChord(x); }

// ---------- الدهان (ليفري خيالي: EgAir) ----------
function makeLivery(scheme) {
  const W = 4096, H = 1024;
  const [c, ctx] = makeCanvas(W, H);
  const [rc, rctx] = makeCanvas(1024, 256); // roughness(G)/metal(B)
  const [ec, ectx] = makeCanvas(2048, 512); // إضاءة النوافذ ليلاً
  const L = Z_TAIL - Z_NOSE;
  // تحويل مستمر (نفس التكثيف في الهندسة)
  const zToT = (z) => {
    let t = (z - Z_NOSE) / L; // تقريب ثم تصحيح بالبحث
    let lo = 0, hi = 1;
    for (let k = 0; k < 30; k++) {
      const m = (lo + hi) / 2;
      const tt = m < 0.5 ? 0.5 * Math.pow(m * 2, 1.35) : 1 - 0.5 * Math.pow((1 - m) * 2, 1.2);
      if (tt < t) lo = m; else hi = m;
    }
    return (lo + hi) / 2;
  };
  const X = (z) => zToT(z) * W;
  // زاوية -> y على الخريطة لارتفاع معين على الجانب
  const thToY = (th) => (th / (Math.PI * 2)) * H;
  const sideY = (yh, side, z = 0) => {
    const s = fuselageSection(z);
    const cth = clamp(-(yh - s.cy) / s.ry, -1, 1);
    const th = Math.acos(cth); // 0..π (يمين)
    return side > 0 ? thToY(th) : thToY(Math.PI * 2 - th);
  };
  // الأساس
  ctx.fillStyle = scheme.body; ctx.fillRect(0, 0, W, H);
  // البطن رمادي
  ctx.fillStyle = scheme.belly;
  ctx.fillRect(0, 0, W, thToY(0.62)); ctx.fillRect(0, H - thToY(0.62), W, thToY(0.62));
  // خط الزينة (cheatline)
  for (const side of [1, -1]) {
    const y1 = sideY(-0.55, side), y2 = sideY(-0.85, side);
    ctx.fillStyle = scheme.stripe1; ctx.fillRect(X(-15.5), Math.min(y1, y2), X(16) - X(-15.5), Math.abs(y2 - y1));
    const y3 = sideY(-0.95, side), y4 = sideY(-1.05, side);
    ctx.fillStyle = scheme.stripe2; ctx.fillRect(X(-14), Math.min(y3, y4), X(15) - X(-14), Math.abs(y4 - y3));
  }
  // نوافذ الركاب
  rctx.fillStyle = 'rgb(0,110,0)'; rctx.fillRect(0, 0, 1024, 256);
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, 2048, 512);
  const winZ = [];
  for (let z = -12.6; z < 9.8; z += 0.53) {
    if (Math.abs(z - (-0.45)) < 0.35 || Math.abs(z - 0.45) < 0.35) { winZ.push(z); continue; }
    if (z > -12.2 && z < -11.2) continue;
    winZ.push(z);
  }
  for (const side of [1, -1]) {
    const yc = sideY(0.42, side);
    for (const z of winZ) {
      const x = X(z);
      ctx.fillStyle = '#16191d'; roundRect(ctx, x - 13, yc - 15, 26, 30, 9); ctx.fill();
      ctx.strokeStyle = 'rgba(120,120,120,0.6)'; ctx.lineWidth = 2; roundRect(ctx, x - 15, yc - 17, 30, 34, 10); ctx.stroke();
      rctx.fillStyle = 'rgb(0,10,180)'; rctx.fillRect(x / 4 - 4, yc / 4 - 4, 8, 8);
      if (Math.random() < 0.85) { ectx.fillStyle = 'rgba(255,220,160,1)'; ectx.fillRect(x / 2 - 6, yc / 2 - 7, 12, 14); }
    }
    // الأبواب
    ctx.strokeStyle = 'rgba(70,70,70,0.9)'; ctx.lineWidth = 3;
    for (const [z, w, h0, h1] of [[-14.25, 0.85, -1.2, 1.1], [9.75, 0.85, -1.2, 1.1]]) {
      const ya = sideY(h1, side), yb = sideY(h0, side);
      roundRect(ctx, X(z - w / 2), Math.min(ya, yb), X(z + w / 2) - X(z - w / 2), Math.abs(yb - ya), 14); ctx.stroke();
      // نافذة الباب
      const yw = sideY(0.55, side);
      ctx.fillStyle = '#16191d'; ctx.beginPath(); ctx.arc(X(z), yw, 11, 0, 7); ctx.fill();
    }
    for (const z of [-0.45, 0.45]) {
      const ya = sideY(0.75, side), yb = sideY(0.05, side);
      roundRect(ctx, X(z - 0.27), Math.min(ya, yb), X(z + 0.27) - X(z - 0.27), Math.abs(yb - ya), 10); ctx.stroke();
    }
    // باب الشحن
    if (side > 0) { const ya = sideY(-1.0, 1), yb = sideY(-1.9, 1); ctx.strokeRect(X(-9.5), Math.min(ya, yb), X(-7.7) - X(-9.5), Math.abs(yb - ya)); ctx.strokeRect(X(5.2), Math.min(ya, yb), X(7.0) - X(5.2), Math.abs(yb - ya)); }
  }
  // نوافذ قمرة القيادة (6 ألواح)
  const nose = fuselageSection(-16.4);
  for (const side of [1, -1]) {
    const pts = [[-17.55, 0.95], [-16.95, 1.42], [-16.35, 1.5], [-16.25, 0.92]];
    const pts2 = [[-16.2, 0.92], [-16.3, 1.52], [-15.75, 1.55], [-15.45, 1.0]];
    const pts3 = [[-15.35, 1.0], [-15.7, 1.55], [-15.25, 1.55], [-15.0, 1.05]];
    for (const pp of [pts, pts2, pts3]) {
      ctx.beginPath();
      pp.forEach(([z, y], i) => { const px = X(z), py = sideY(y, side, z); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
      ctx.closePath(); ctx.fillStyle = '#0c0f13'; ctx.fill();
      ctx.strokeStyle = '#2a2d31'; ctx.lineWidth = 5; ctx.stroke();
      rctx.beginPath(); pp.forEach(([z, y], i) => { const px = X(z) / 4, py = sideY(y, side, z) / 4; i ? rctx.lineTo(px, py) : rctx.moveTo(px, py); });
      rctx.closePath(); rctx.fillStyle = 'rgb(0,8,200)'; rctx.fill();
    }
  }
  // النصوص: الاسم الإنجليزي والعربي
  const drawTitle = (side) => {
    const yc = sideY(1.15, side);
    ctx.save();
    ctx.translate(X(-4.5), yc);
    if (side > 0) ctx.rotate(Math.PI); // الجانب الأيمن مقلوب في الخريطة
    ctx.scale(1, 1.25);
    ctx.fillStyle = scheme.title; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `italic bold 112px "Segoe UI", Arial, sans-serif`;
    ctx.fillText(scheme.name, 0, 0);
    ctx.restore();
    ctx.save();
    ctx.translate(X(4.8), sideY(1.12, side));
    if (side > 0) ctx.rotate(Math.PI);
    ctx.scale(1, 1.2);
    ctx.fillStyle = scheme.title2; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = 'italic 600 70px "Segoe UI", Arial, sans-serif';
    ctx.fillText(scheme.arabic, 0, 0);
    ctx.restore();
    // التسجيل
    ctx.save(); ctx.translate(X(13.5), sideY(-0.2, side, 13.5)); if (side > 0) ctx.rotate(Math.PI);
    ctx.fillStyle = '#333'; ctx.font = 'bold 34px Arial'; ctx.textAlign = 'center'; ctx.fillText(scheme.reg, 0, 0); ctx.restore();
  };
  drawTitle(1); drawTitle(-1);
  // أوساخ خفيفة واقعية
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = `rgba(60,55,50,${Math.random() * 0.025})`;
    ctx.fillRect(Math.random() * W, Math.random() * H, 20 + Math.random() * 160, 2 + Math.random() * 6);
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = 16;
  const rtex = new THREE.CanvasTexture(rc); rtex.flipY = false;
  const etex = new THREE.CanvasTexture(ec); etex.flipY = false; etex.colorSpace = THREE.SRGBColorSpace;
  return { tex, rtex, etex };
}

function makeTailTex(scheme) {
  const [c, ctx] = makeCanvas(1024, 1024);
  // u = على طول الوتر (0 أمام -> 1 خلف)، v = الارتفاع (0 قاعدة -> 1 قمة)
  const g = ctx.createLinearGradient(0, 1024, 1024, 0);
  g.addColorStop(0, scheme.tail1); g.addColorStop(1, scheme.tail2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, 1024);
  // شعار خيالي: شمس ذهبية وهرم
  ctx.save(); ctx.translate(520, 560);
  ctx.fillStyle = scheme.logo;
  ctx.beginPath(); ctx.arc(70, -150, 120, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = scheme.tail1;
  ctx.beginPath(); ctx.arc(70, -150, 92, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = scheme.logo;
  ctx.beginPath(); ctx.moveTo(-180, 170); ctx.lineTo(60, -110); ctx.lineTo(300, 170); ctx.closePath(); ctx.fill();
  ctx.fillStyle = scheme.tail2;
  ctx.beginPath(); ctx.moveTo(60, -110); ctx.lineTo(300, 170); ctx.lineTo(150, 170); ctx.closePath(); ctx.globalAlpha = 0.35; ctx.fill(); ctx.globalAlpha = 1;
  for (let i = 0; i < 10; i++) { ctx.strokeStyle = scheme.logo; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(70 + Math.cos(i * 0.63) * 130, -150 + Math.sin(i * 0.63) * 130); ctx.lineTo(70 + Math.cos(i * 0.63) * 175, -150 + Math.sin(i * 0.63) * 175); ctx.stroke(); }
  ctx.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  return t;
}

export const LIVERIES = {
  egair: { name: 'EgAir', arabic: 'Wings of Egypt', reg: 'SU-EGA', body: '#f6f6f4', belly: '#d9dcdf', stripe1: '#b3121f', stripe2: '#c9a227', title: '#0f2a5c', title2: '#b3121f', tail1: '#9e0f1b', tail2: '#5e0610', logo: '#e6c25a', engine: '#9e0f1b' },
  nile: { name: 'NileJet', arabic: 'Fly the Nile', reg: 'SU-NJB', body: '#f4f4f4', belly: '#3a6aa8', stripe1: '#1f4f8f', stripe2: '#36a6d6', title: '#1f4f8f', title2: '#1f4f8f', tail1: '#1d4a8a', tail2: '#36a6d6', logo: '#ffffff', engine: '#1f4f8f' },
  desert: { name: 'SandWings', arabic: 'Desert Spirit', reg: 'SU-SWC', body: '#f7f3ea', belly: '#c8a96a', stripe1: '#c8a96a', stripe2: '#6b4a1f', title: '#6b4a1f', title2: '#6b4a1f', tail1: '#c8a96a', tail2: '#6b4a1f', logo: '#fff7e0', engine: '#6b4a1f' },
  green: { name: 'DeltaNile', arabic: 'Delta Connect', reg: 'SU-DNA', body: '#ffffff', belly: '#e0e0e0', stripe1: '#0e7a4a', stripe2: '#9ccf3a', title: '#0e7a4a', title2: '#0e7a4a', tail1: '#0e7a4a', tail2: '#064a2b', logo: '#9ccf3a', engine: '#0e7a4a' },
  red: { name: 'Pharaoh Air', arabic: 'Royal Class', reg: 'SU-PHE', body: '#ffffff', belly: '#ffffff', stripe1: '#202020', stripe2: '#d0a030', title: '#202020', title2: '#d0a030', tail1: '#202020', tail2: '#000000', logo: '#d0a030', engine: '#202020' },
};

// ذاكرة مشتركة للهندسة
let GEO = null;
function geometry() {
  if (GEO) return GEO;
  GEO = {};
  GEO.fuselage = buildFuselageGeo();
  // الجناح الأيمن (بدون أسطح التحكم)
  const xs = [1.6, 2.0, 4.0, 6.3, 9.0, 12.5, 15.8, 15.85, 17.0];
  GEO.wing = loft(xs.map((x) => wSec(x, 0, x > 1.9 && x < 15.82 ? 0.76 : 1)), 22);
  // الشاركلت
  const tip = wSec(17.0);
  GEO.sharklet = loft([
    { le: tip.le, chord: tip.chord, thick: 0.1, td: [0, 1, 0] },
    { le: [17.45, 0.55, 4.45], chord: 1.35, thick: 0.1, td: [-0.6, 0.8, 0] },
    { le: [17.7, 1.25, 4.95], chord: 1.0, thick: 0.1, td: [-0.97, 0.25, 0] },
    { le: [17.8, 2.55, 5.55], chord: 0.55, thick: 0.1, td: [-1, 0, 0] },
  ], 14);
  // أسطح التحكم (تُبنى بمحور مفصلي عند الأصل لاحقاً)
  GEO.flapIn = loft([wSec(2.0, 0.76, 1), wSec(6.3, 0.76, 1)], 10);
  GEO.flapOut = loft([wSec(6.35, 0.76, 1), wSec(12.45, 0.76, 1)], 10);
  GEO.aileron = loft([wSec(12.55, 0.76, 1), wSec(15.75, 0.76, 1)], 10);
  // الذيل الأفقي
  const hs = (x) => ({ le: [x, 0.55 + (x - 0.6) * Math.tan(6 * DEG), 13.4 + (x - 0.6) * Math.tan(30 * DEG)], chord: 3.7 + (1.45 - 3.7) * (x - 0.6) / 5.6, thick: 0.1 });
  GEO.hstab = loft([0.4, 0.6, 3.5, 6.2].map((x) => ({ ...hs(x), cEnd: 0.7 })), 16);
  GEO.elevator = loft([{ ...hs(0.7), cStart: 0.7 }, { ...hs(6.1), cStart: 0.7 }], 8);
  // الذيل العمودي
  const vs = (y) => ({ le: [0, y, 9.6 + (y - 1.5) * Math.tan(36 * DEG)], chord: 6.0 + (2.0 - 6.0) * (y - 1.5) / 6.6, thick: 0.11, td: [1, 0, 0], v: (y - 1.2) / 6.9 });
  GEO.vs = vs;
  GEO.fin = loft([1.2, 1.5, 4.5, 8.1].map((y) => ({ ...vs(y), cEnd: 0.7 })), 16);
  GEO.rudder = loft([{ ...vs(1.9), cStart: 0.7 }, { ...vs(8.0), cStart: 0.7 }], 8);
  GEO.vsPts = { root: vs(1.5), tip: vs(8.1) };
  GEO.hsPts = { root: hs(0.7), tip: hs(6.1) };
  return GEO;
}

// محرك CFM56 مبسّط واقعي
function buildEngine(scheme, mats) {
  const g = new THREE.Group();
  const prof = [[0.0, 0.92], [0.06, 1.02], [0.2, 1.07], [0.6, 1.08], [1.6, 1.07], [2.6, 0.98], [3.3, 0.86], [3.55, 0.78]];
  const outer = new THREE.LatheGeometry(prof.map(([z, r]) => new THREE.Vector2(r, z)), 48);
  outer.rotateX(Math.PI / 2);
  const cowl = new THREE.Mesh(outer, mats.engine);
  g.add(cowl);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.075, 12, 48), mats.chrome);
  lip.position.z = 0.02; g.add(lip);
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 1.0, 48, 1, true).rotateX(Math.PI / 2), mats.darkMetal);
  inner.position.z = 0.5; inner.material = mats.innerCowl; g.add(inner);
  // المروحة
  const fan = new THREE.Group(); fan.position.z = 0.75;
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.7, 32).rotateX(-Math.PI / 2), mats.spinner);
  spinner.position.z = -0.25; fan.add(spinner);
  const blades = [];
  for (let i = 0; i < 24; i++) {
    const b = new THREE.BoxGeometry(0.06, 0.6, 0.2);
    b.translate(0, 0.6, 0); b.rotateY(0.45); b.rotateZ((i / 24) * Math.PI * 2);
    blades.push(b);
  }
  fan.add(new THREE.Mesh(mergeGeometries(blades), mats.fanBlade));
  const disk = new THREE.Mesh(new THREE.CircleGeometry(0.9, 48), mats.fanDisk); disk.position.z = 0.15; fan.add(disk);
  g.add(fan);
  // العادم
  const core = new THREE.LatheGeometry([[3.4, 0.62], [3.9, 0.55], [4.25, 0.48]].map(([z, r]) => new THREE.Vector2(r, z)), 32);
  core.rotateX(Math.PI / 2);
  g.add(new THREE.Mesh(core, mats.exhaust));
  const plug = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.0, 24).rotateX(Math.PI / 2), mats.exhaust);
  plug.position.z = 4.6; g.add(plug);
  // عاكس الدفع
  const rev = new THREE.Mesh(new THREE.CylinderGeometry(1.075, 1.075, 0.5, 48, 1, true).rotateX(Math.PI / 2), mats.darkMetal);
  rev.position.z = 2.0; rev.visible = false; g.add(rev);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { group: g, fan, rev, cowl };
}

function buildWheel(r, w, mats) {
  const g = new THREE.Group();
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(r - w * 0.38, w * 0.42, 14, 32), mats.tyre);
  tyre.rotation.y = Math.PI / 2; tyre.scale.set(1, 1, 1.15);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, w * 0.9, 24).rotateZ(Math.PI / 2), mats.hub);
  g.add(tyre, hub);
  return g;
}

function buildGear(mats) {
  const parts = {};
  // الرئيسية
  for (const side of [1, -1]) {
    const leg = new THREE.Group(); leg.position.set(side * MAIN_GEAR_X, -1.35, MAIN_GEAR_Z);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.4, 12), mats.gearMetal); strut.position.y = -0.7;
    const slider = new THREE.Group(); slider.position.y = -1.4;
    const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.9, 12), mats.chrome); piston.position.y = -0.3;
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.2, 8).rotateZ(Math.PI / 2), mats.gearMetal); axle.position.y = -0.51;
    const wheels = [];
    for (const dx of [-0.45, 0.45]) { const w = buildWheel(0.585, 0.42, mats); w.position.set(dx, -0.51, 0); slider.add(w); wheels.push(w); }
    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.8, 8), mats.gearMetal);
    brace.position.set(-side * 0.7, -0.6, 0); brace.rotation.z = side * 0.75;
    slider.add(piston, axle); leg.add(strut, slider, brace);
    parts[side > 0 ? 'mainR' : 'mainL'] = { leg, slider, wheels };
  }
  // الأمامية
  {
    const leg = new THREE.Group(); leg.position.set(0, -1.6, NOSE_GEAR_Z);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.2, 12), mats.gearMetal); strut.position.y = -0.6;
    const steer = new THREE.Group(); steer.position.y = -1.2;
    const slider = new THREE.Group(); steer.add(slider);
    const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.7, 10), mats.chrome); piston.position.y = -0.2;
    const wheels = [];
    const piston2 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 8), mats.chrome); piston2.position.y = -0.55; slider.add(piston2);
    for (const dx of [-0.24, 0.24]) { const w = buildWheel(0.38, 0.26, mats); w.position.set(dx, -0.67, 0); slider.add(w); wheels.push(w); }
    const taxiLight = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), mats.lightWhite); taxiLight.position.set(0, 0.25, -0.18);
    slider.add(piston, taxiLight); leg.add(strut, steer);
    parts.nose = { leg, slider, wheels, steer };
  }
  return parts;
}

// ---------- إنشاء طائرة ----------
export function createAircraft(scheme = LIVERIES.egair, opts = {}) {
  const G = geometry();
  const liv = makeLivery(scheme);
  const paintBase = { clearcoat: 1, clearcoatRoughness: 0.08, roughness: 0.32, metalness: 0.05 };
  const mats = {
    body: new THREE.MeshPhysicalMaterial({ map: liv.tex, roughnessMap: liv.rtex, metalnessMap: liv.rtex, emissiveMap: liv.etex, emissive: 0x000000, ...paintBase, roughness: 1, metalness: 1 }),
    wing: new THREE.MeshPhysicalMaterial({ color: 0xc9ced3, ...paintBase, roughness: 0.42, metalness: 0.25 }),
    wingTop: new THREE.MeshPhysicalMaterial({ color: 0xbfc5cb, ...paintBase, roughness: 0.5 }),
    tail: new THREE.MeshPhysicalMaterial({ map: makeTailTex(scheme), ...paintBase }),
    tailPlain: new THREE.MeshPhysicalMaterial({ color: scheme.tail1, ...paintBase }),
    engine: new THREE.MeshPhysicalMaterial({ color: scheme.engine, ...paintBase }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xe8e8e8, metalness: 1, roughness: 0.15 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x2a2d30, metalness: 0.8, roughness: 0.45 }),
    innerCowl: new THREE.MeshStandardMaterial({ color: 0x55595e, metalness: 0.6, roughness: 0.5, side: THREE.BackSide }),
    spinner: new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.9, roughness: 0.25 }),
    fanBlade: new THREE.MeshStandardMaterial({ color: 0x8d9298, metalness: 1, roughness: 0.3 }),
    fanDisk: new THREE.MeshStandardMaterial({ color: 0x101112, metalness: 0.5, roughness: 0.6 }),
    exhaust: new THREE.MeshStandardMaterial({ color: 0x6b5e52, metalness: 0.9, roughness: 0.55 }),
    gearMetal: new THREE.MeshStandardMaterial({ color: 0xb8bcc0, metalness: 0.8, roughness: 0.35 }),
    tyre: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.85 }),
    hub: new THREE.MeshStandardMaterial({ color: 0x9a9ea2, metalness: 0.9, roughness: 0.3 }),
    lightWhite: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    fairing: new THREE.MeshPhysicalMaterial({ color: scheme.belly, ...paintBase, roughness: 0.4 }),
  };
  const root = new THREE.Group();
  const model = new THREE.Group(); root.add(model);
  const fus = new THREE.Mesh(G.fuselage, mats.body); model.add(fus);
  // عاكس الجناح-البدن
  const fair = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), mats.fairing);
  fair.scale.set(2.35, 0.95, 7.2); fair.position.set(0, -1.45, 0.4); model.add(fair);

  const surfaces = { flapIn: [], flapOut: [], aileron: [], spoilers: [], elevator: [], rudder: null };
  const wings = [];
  for (const side of [1, -1]) {
    const w = new THREE.Group(); w.scale.x = side; model.add(w);
    w.add(new THREE.Mesh(G.wing, mats.wing));
    w.add(new THREE.Mesh(G.sharklet, mats.tailPlain));
    // أسطح التحكم بمحور مفصلي
    const mk = (geo, x0, x1, key) => {
      const a = wingLE(x0), b = wingLE(x1);
      const ha = [a[0], a[1] + 0.0, a[2] + 0.76 * wingChord(x0)], hb = [b[0], b[1], b[2] + 0.76 * wingChord(x1)];
      const pivot = new THREE.Group(); pivot.position.set(...ha);
      const axis = new THREE.Vector3(hb[0] - ha[0], hb[1] - ha[1], hb[2] - ha[2]).normalize();
      const m = new THREE.Mesh(geo.clone().translate(-ha[0], -ha[1], -ha[2]), mats.wing);
      pivot.add(m); w.add(pivot);
      surfaces[key].push({ pivot, axis, side, base: pivot.position.clone() });
    };
    mk(G.flapIn, 2.0, 6.3, 'flapIn'); mk(G.flapOut, 6.35, 12.45, 'flapOut'); mk(G.aileron, 12.55, 15.75, 'aileron');
    // المفسدات (spoilers)
    for (let i = 0; i < 5; i++) {
      const x0 = 3.2 + i * 1.9, x1 = x0 + 1.75;
      const xm = (x0 + x1) / 2, cf = 0.58;
      const le = wingLE(xm);
      const len = (0.76 - cf) * wingChord(xm);
      const sp = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.03, len).translate(0, 0, len / 2), mats.wingTop);
      const piv = new THREE.Group();
      piv.position.set(xm, wingUpperY(xm, cf) + 0.012, le[2] + cf * wingChord(xm));
      piv.rotation.y = -Math.atan(TAN_SW * 0.45);
      piv.add(sp); w.add(piv);
      surfaces.spoilers.push(piv);
    }
    // المحرك
    const eng = buildEngine(scheme, mats);
    eng.group.position.set(5.75, -1.95, -5.8);
    w.add(eng.group);
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.9, 4.2), mats.wing);
    pylon.position.set(5.75, -1.05, -3.4); pylon.rotation.x = 0.06; w.add(pylon);
    // أضواء الملاحة على الطرف
    const nav = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: side > 0 ? 0x30ff50 : 0xff2020 }));
    nav.position.set(17.05, 0.2, 4.4); w.add(nav);
    const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    strobe.position.set(17.1, 0.25, 4.9); w.add(strobe);
    const land = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    land.position.set(2.3, -1.45, -3.9); w.add(land);
    wings.push({ group: w, eng, nav, strobe, land, side });
  }
  // الذيل
  const hstabR = new THREE.Group(), hstabL = new THREE.Group(); hstabL.scale.x = -1;
  for (const h of [hstabR, hstabL]) {
    h.add(new THREE.Mesh(G.hstab, mats.wing));
    const r = G.hsPts.root, t = G.hsPts.tip;
    const ha = [r.le[0], r.le[1], r.le[2] + 0.7 * r.chord], hb = [t.le[0], t.le[1], t.le[2] + 0.7 * t.chord];
    const pivot = new THREE.Group(); pivot.position.set(...ha);
    pivot.add(new THREE.Mesh(G.elevator.clone().translate(-ha[0], -ha[1], -ha[2]), mats.wing));
    h.add(pivot);
    surfaces.elevator.push({ pivot, axis: new THREE.Vector3(hb[0] - ha[0], hb[1] - ha[1], hb[2] - ha[2]).normalize() });
    model.add(h);
  }
  const fin = new THREE.Mesh(G.fin, mats.tail);
  // UV للذيل: u=وتر v=ارتفاع -> مناسب للخامة
  model.add(fin);
  {
    const sa = G.vs(1.9), sb = G.vs(8.0);
    const ha = [0, 1.9, sa.le[2] + 0.7 * sa.chord];
    const hb = [0, 8.0, sb.le[2] + 0.7 * sb.chord];
    const pivot = new THREE.Group(); pivot.position.set(...ha);
    pivot.add(new THREE.Mesh(G.rudder.clone().translate(-ha[0], -ha[1], -ha[2]), mats.tail));
    model.add(pivot);
    surfaces.rudder = { pivot, axis: new THREE.Vector3(hb[0] - ha[0], hb[1] - ha[1], hb[2] - ha[2]).normalize() };
  }
  // زعنفة ظهرية صغيرة
  const dorsal = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.6, 3), mats.tail);
  dorsal.position.set(0, fuselageTopY(8.5) + 0.05, 8.5); dorsal.rotation.x = 0.18; model.add(dorsal);
  // هوائيات
  for (const [z, y] of [[-6, 1], [3, 1], [-3, -1]]) {
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.35, 0.3), mats.darkMetal);
    a.position.set(0, y > 0 ? fuselageTopY(z) + 0.15 : -2.2, z); model.add(a);
  }
  // البيكون
  const beaconTop = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff1a00 }));
  beaconTop.position.set(0, fuselageTopY(0) + 0.06, 0); model.add(beaconTop);
  const beaconBot = beaconTop.clone(); beaconBot.position.set(0, -2.42, 2); model.add(beaconBot);
  const tailLight = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  tailLight.position.set(0, 0.72, 19.0); model.add(tailLight);

  // العجلات
  const gear = buildGear(mats);
  model.add(gear.mainR.leg, gear.mainL.leg, gear.nose.leg);

  model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  // توهج الأضواء (sprites) للبلوم
  const glowTex = (() => {
    const [c, ctx] = makeCanvas(128, 128);
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.15, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const glow = (color, size, parent, pos) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    s.scale.set(size, size, 1); s.position.copy(pos); parent.add(s); return s;
  };
  const glows = {
    navR: glow(0x30ff50, 1.4, wings[0].group, wings[0].nav.position),
    navL: glow(0xff2020, 1.4, wings[1].group, wings[1].nav.position),
    strobeR: glow(0xffffff, 5, wings[0].group, wings[0].strobe.position),
    strobeL: glow(0xffffff, 5, wings[1].group, wings[1].strobe.position),
    beaconT: glow(0xff2000, 2.2, model, beaconTop.position),
    beaconB: glow(0xff2000, 2.2, model, beaconBot.position),
    tail: glow(0xffffff, 1.2, model, tailLight.position),
    landR: glow(0xfff4e0, 4, wings[0].group, wings[0].land.position),
    landL: glow(0xfff4e0, 4, wings[1].group, wings[1].land.position),
  };

  // أضواء حقيقية للهبوط (للطائرة الرئيسية فقط)
  let landingSpot = null, taxiSpot = null;
  if (opts.player) {
    landingSpot = new THREE.SpotLight(0xfff1dc, 0, 900, 14 * DEG, 0.5, 1.2);
    landingSpot.position.set(0, -1.6, -4); landingSpot.target.position.set(0, -6, -80);
    model.add(landingSpot, landingSpot.target);
    taxiSpot = new THREE.SpotLight(0xfff1dc, 0, 200, 30 * DEG, 0.6, 1.5);
    taxiSpot.position.set(0, -2.6, -14); taxiSpot.target.position.set(0, -3.6, -40);
    model.add(taxiSpot, taxiSpot.target);
  }

  const q = new THREE.Quaternion();
  const state = { wheelRot: 0, fanRot: [0, 0] };
  function setHinge(s, angle) { s.pivot.quaternion.setFromAxisAngle(s.axis, angle); }

  return {
    root, model, mats, wings, gear, surfaces,
    // تحديث الرسوم من حالة المحاكاة
    update(st, dt, t) {
      // الأسطح
      const flapAng = [0, 10, 15, 20, 35][Math.round(st.flapIdx ?? 0)] ?? 0;
      const fa = (st.flapPos ?? 0) * 40 * DEG; // flapPos 0..1
      for (const s of surfaces.flapIn) { setHinge(s, fa * 0.85); s.pivot.position.copy(s.base).add(new THREE.Vector3(0, -0.15 * (st.flapPos ?? 0), 0.9 * (st.flapPos ?? 0))); }
      for (const s of surfaces.flapOut) { setHinge(s, fa); s.pivot.position.copy(s.base).add(new THREE.Vector3(0, -0.12 * (st.flapPos ?? 0), 0.7 * (st.flapPos ?? 0))); }
      for (const s of surfaces.aileron) setHinge(s, (st.aileron ?? 0) * 22 * DEG * s.side);
      for (const e of surfaces.elevator) setHinge(e, -(st.elevator ?? 0) * 25 * DEG);
      setHinge(surfaces.rudder, (st.rudder ?? 0) * 25 * DEG);
      // المفسدات (+ دعم الجنيحات عند الالتفاف)
      surfaces.spoilers.forEach((p, i) => {
        const side = i < 5 ? 1 : -1;
        const roll = Math.max(0, -(st.aileron ?? 0) * side) * 0.5 * (i % 5 > 0 ? 1 : 0);
        const a = Math.max(st.spoiler ?? 0, roll) * 50 * DEG;
        p.rotation.x = -a;
      });
      // المحركات
      wings.forEach((w, i) => {
        state.fanRot[i] += (st.n1?.[i] ?? 0) / 100 * 85 * dt;
        w.eng.fan.rotation.z = state.fanRot[i] * (i === 0 ? 1 : -1);
        w.eng.rev.visible = (st.reverser ?? 0) > 0.3;
      });
      // العجلات والدواليب
      const g = st.gear ?? 1;
      const vis = g > 0.02;
      gear.mainR.leg.visible = gear.mainL.leg.visible = gear.nose.leg.visible = vis;
      gear.mainR.leg.rotation.z = -(1 - g) * Math.PI / 2;
      gear.mainL.leg.rotation.z = (1 - g) * Math.PI / 2;
      gear.nose.leg.rotation.x = (1 - g) * Math.PI / 2 * 1.05;
      const comp = st.comp || [0, 0, 0];
      gear.nose.slider.position.y = Math.min(comp[0], 0.45);
      gear.mainL.slider.position.y = -1.4 + Math.min(comp[1], 0.5);
      gear.mainR.slider.position.y = -1.4 + Math.min(comp[2], 0.5);
      gear.nose.steer.rotation.y = -(st.steer ?? 0);
      state.wheelRot += (st.groundSpeed ?? 0) * dt;
      for (const w of gear.mainR.wheels.concat(gear.mainL.wheels)) w.rotation.x = -state.wheelRot / 0.585;
      for (const w of gear.nose.wheels) w.rotation.x = -state.wheelRot / 0.38;
      // الأضواء
      const L = st.lights || {};
      const strobeOn = L.strobe && (t % 1.2 < 0.05 || (t % 1.2 > 0.12 && t % 1.2 < 0.16));
      const beaconOn = L.beacon && (t % 1.0 < 0.12);
      glows.navR.visible = glows.navL.visible = glows.tail.visible = !!L.nav;
      glows.strobeR.visible = glows.strobeL.visible = !!strobeOn;
      glows.beaconT.visible = glows.beaconB.visible = !!beaconOn;
      glows.landR.visible = glows.landL.visible = !!L.landing;
      const night = st.night ?? 0;
      for (const k of ['navR', 'navL', 'tail', 'beaconT', 'beaconB']) glows[k].material.opacity = 0.35 + night * 0.65;
      mats.body.emissive.setHex(night > 0.3 ? 0xffffff : 0x000000); mats.body.emissiveIntensity = night * 0.9;
      if (landingSpot) {
        landingSpot.intensity = L.landing ? 9000 * (0.3 + night) : 0;
        taxiSpot.intensity = L.taxi && g > 0.9 ? 2500 * (0.3 + night) : 0;
      }
    },
    dispose() {},
  };
}
