// شاشات قمرة القيادة الإلكترونية: PFD و ND و ECAM و SD و FCU
import { clamp, DEG, RAD } from './util.js';

const GREEN = '#19e14b', CYAN = '#2ee6f0', AMBER = '#ffad1f', MAG = '#ff40ff', WHITE = '#f2f2f2', RED = '#ff3030', YEL = '#ffe600';

function txt(ctx, s, x, y, col = WHITE, size = 22, align = 'center', base = 'middle') {
  ctx.fillStyle = col; ctx.font = `${size}px "Consolas","Courier New",monospace`;
  ctx.textAlign = align; ctx.textBaseline = base; ctx.fillText(s, x, y);
}

export function drawPFD(ctx, s) {
  const W = 512, H = 512;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const cx = 250, cy = 240, PPD = 7.2;
  // ---- الأفق الاصطناعي ----
  ctx.save();
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(cx - 130, cy - 135, 260, 270, 18) : ctx.rect(cx - 130, cy - 135, 260, 270); ctx.clip();
  ctx.translate(cx, cy); ctx.rotate(-s.roll * DEG); ctx.translate(0, s.pitch * PPD);
  ctx.fillStyle = '#1d84d8'; ctx.fillRect(-500, -900, 1000, 900);
  ctx.fillStyle = '#7a4b22'; ctx.fillRect(-500, 0, 1000, 900);
  ctx.strokeStyle = WHITE; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(-500, 0); ctx.lineTo(500, 0); ctx.stroke();
  ctx.lineWidth = 2;
  for (let p = -30; p <= 30; p += 2.5) {
    if (p === 0) continue;
    const y = -p * PPD, w = p % 10 === 0 ? 60 : p % 5 === 0 ? 34 : 14;
    if (Math.abs(p - s.pitch) > 22) continue;
    ctx.beginPath(); ctx.moveTo(-w, y); ctx.lineTo(w, y); ctx.stroke();
    if (p % 10 === 0) { txt(ctx, String(Math.abs(p)), -w - 18, y, WHITE, 16); txt(ctx, String(Math.abs(p)), w + 18, y, WHITE, 16); }
  }
  ctx.restore();
  // مقياس الميلان
  ctx.save(); ctx.translate(cx, cy);
  ctx.strokeStyle = WHITE; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, 120, (-90 - 45) * DEG, (-90 + 45) * DEG); ctx.stroke();
  for (const a of [-45, -30, -20, -10, 0, 10, 20, 30, 45]) {
    const r0 = 120, r1 = a % 30 === 0 ? 136 : 128;
    const ang = (a - 90) * DEG;
    ctx.beginPath(); ctx.moveTo(Math.cos(ang) * r0, Math.sin(ang) * r0); ctx.lineTo(Math.cos(ang) * r1, Math.sin(ang) * r1); ctx.stroke();
  }
  ctx.fillStyle = YEL;
  ctx.beginPath(); ctx.moveTo(0, -122); ctx.lineTo(-9, -138); ctx.lineTo(9, -138); ctx.closePath(); ctx.fill();
  ctx.rotate(-s.roll * DEG);
  ctx.fillStyle = s.roll > 33 || s.roll < -33 ? AMBER : YEL;
  ctx.beginPath(); ctx.moveTo(0, -118); ctx.lineTo(-10, -102); ctx.lineTo(10, -102); ctx.closePath(); ctx.fill();
  // مؤشر الانزلاق الجانبي
  ctx.fillRect(-10 + clamp(s.beta * RAD * 4, -30, 30), -98, 20, 5);
  ctx.restore();
  // رمز الطائرة
  ctx.fillStyle = '#000'; ctx.strokeStyle = YEL; ctx.lineWidth = 4;
  for (const sx of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(cx + sx * 95, cy); ctx.lineTo(cx + sx * 45, cy); ctx.lineTo(cx + sx * 45, cy + 14); ctx.stroke();
  }
  ctx.fillStyle = YEL; ctx.fillRect(cx - 5, cy - 5, 10, 10);
  // ILS
  if (s.ils) {
    ctx.fillStyle = MAG;
    const lx = cx + clamp(s.ils.locDeg * 40, -110, 110), gy = cy + clamp(-s.ils.gsDeg * 70, -110, 110);
    ctx.beginPath(); ctx.moveTo(lx, cy + 150); ctx.lineTo(lx - 9, cy + 158); ctx.lineTo(lx, cy + 166); ctx.lineTo(lx + 9, cy + 158); ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx + 150, gy); ctx.lineTo(cx + 158, gy - 9); ctx.lineTo(cx + 166, gy); ctx.lineTo(cx + 158, gy + 9); ctx.fill();
    txt(ctx, s.ils.name, cx - 120, cy + 125, MAG, 16, 'left');
  }
  // ---- شريط السرعة ----
  const sx0 = 18, sw = 70, PPK = 3.6;
  ctx.fillStyle = '#2b2f33'; ctx.fillRect(sx0, cy - 140, sw, 280);
  ctx.save(); ctx.beginPath(); ctx.rect(sx0, cy - 140, sw + 14, 280); ctx.clip();
  ctx.strokeStyle = WHITE; ctx.lineWidth = 2;
  for (let k = Math.floor((s.ias - 40) / 10) * 10; k <= s.ias + 40; k += 10) {
    if (k < 30) continue;
    const y = cy - (k - s.ias) * PPK;
    ctx.beginPath(); ctx.moveTo(sx0 + sw - 12, y); ctx.lineTo(sx0 + sw, y); ctx.stroke();
    if (k % 20 === 0) txt(ctx, String(k), sx0 + sw - 18, y, WHITE, 18, 'right');
  }
  // شريط الانهيار
  if (!s.onGround) {
    const vls = s.vls, ys = cy - (vls - s.ias) * PPK;
    ctx.fillStyle = AMBER; ctx.fillRect(sx0 + sw - 4, ys, 4, 40 * PPK);
    const yst = cy - (s.vstall - s.ias) * PPK;
    for (let y = yst; y < cy + 150; y += 12) { ctx.fillStyle = RED; ctx.fillRect(sx0 + sw - 8, y, 8, 6); ctx.fillStyle = '#000'; ctx.fillRect(sx0 + sw - 8, y + 6, 8, 6); }
  }
  const yo = cy - (s.vmax - s.ias) * PPK;
  for (let y = yo; y > cy - 150; y -= 12) { ctx.fillStyle = RED; ctx.fillRect(sx0 + sw - 8, y - 6, 8, 6); ctx.fillStyle = '#000'; ctx.fillRect(sx0 + sw - 8, y - 12, 8, 6); }
  if (s.athr || s.apOn) { const y = cy - (s.apSpd - s.ias) * PPK; ctx.fillStyle = MAG; ctx.beginPath(); ctx.moveTo(sx0 + sw, y); ctx.lineTo(sx0 + sw + 12, y - 8); ctx.lineTo(sx0 + sw + 12, y + 8); ctx.fill(); }
  ctx.restore();
  // سهم الاتجاه
  if (Math.abs(s.iasTrend) > 1) { ctx.strokeStyle = YEL; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(sx0 + sw + 4, cy); ctx.lineTo(sx0 + sw + 4, cy - s.iasTrend * 10 * PPK); ctx.stroke(); }
  ctx.fillStyle = YEL; ctx.fillRect(sx0 - 2, cy - 2, sw + 22, 4);
  // ---- شريط الارتفاع ----
  const ax0 = 400, aw = 72, PPF = 0.32;
  ctx.fillStyle = '#2b2f33'; ctx.fillRect(ax0, cy - 140, aw, 280);
  ctx.save(); ctx.beginPath(); ctx.rect(ax0, cy - 140, aw, 280); ctx.clip();
  ctx.strokeStyle = WHITE;
  for (let a = Math.floor((s.alt - 500) / 100) * 100; a <= s.alt + 500; a += 100) {
    const y = cy - (a - s.alt) * PPF;
    ctx.beginPath(); ctx.moveTo(ax0, y); ctx.lineTo(ax0 + 10, y); ctx.stroke();
    if (a % 500 === 0) txt(ctx, String(a / 100 | 0).padStart(3, '0'), ax0 + 14, y, WHITE, 18, 'left');
  }
  // الأرض
  const gy = cy - (s.alt - s.ra - s.alt) * PPF;
  ctx.fillStyle = 'rgba(200,50,20,0.65)'; ctx.fillRect(ax0, gy, aw, 300);
  if (s.apOn || s.apAlt) { const y = cy - (s.apAlt - s.alt) * PPF; ctx.strokeStyle = CYAN; ctx.lineWidth = 3; ctx.strokeRect(ax0 + 2, clamp(y, cy - 140, cy + 140) - 8, 16, 16); }
  ctx.restore();
  ctx.fillStyle = '#000'; ctx.strokeStyle = YEL; ctx.lineWidth = 2;
  ctx.fillRect(ax0 + 6, cy - 18, aw + 8, 36); ctx.strokeRect(ax0 + 6, cy - 18, aw + 8, 36);
  txt(ctx, String(Math.round(s.alt / 20) * 20), ax0 + aw + 10, cy, GREEN, 24, 'right');
  // ---- السرعة العمودية ----
  const vx = 485;
  ctx.fillStyle = '#2b2f33'; ctx.fillRect(vx, cy - 120, 24, 240);
  const vsY = cy - clamp(Math.sign(s.vs) * Math.sqrt(Math.abs(s.vs)) * 2.1, -115, 115);
  ctx.strokeStyle = Math.abs(s.vs) > 6000 ? AMBER : GREEN; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(vx + 30, cy); ctx.lineTo(vx + 4, vsY); ctx.stroke();
  if (Math.abs(s.vs) > 200) txt(ctx, String(Math.round(Math.abs(s.vs) / 100)), vx + 12, s.vs > 0 ? cy - 130 : cy + 130, GREEN, 16);
  // ---- البوصلة ----
  const hy = 430;
  ctx.fillStyle = '#2b2f33'; ctx.fillRect(cx - 130, hy, 260, 44);
  ctx.save(); ctx.beginPath(); ctx.rect(cx - 130, hy, 260, 44); ctx.clip();
  for (let d = Math.floor(s.hdg - 30); d <= s.hdg + 30; d++) {
    if (d % 5) continue;
    const x = cx + (d - s.hdg) * 8;
    ctx.strokeStyle = WHITE; ctx.beginPath(); ctx.moveTo(x, hy); ctx.lineTo(x, hy + (d % 10 ? 8 : 14)); ctx.stroke();
    if (d % 10 === 0) txt(ctx, String(((d % 360) + 360) % 360 / 10 | 0), x, hy + 28, WHITE, 18);
  }
  const tx = cx + (((s.track - s.hdg + 540) % 360) - 180) * 8;
  ctx.fillStyle = GREEN; ctx.beginPath(); ctx.moveTo(tx, hy + 2); ctx.lineTo(tx - 6, hy + 14); ctx.lineTo(tx + 6, hy + 14); ctx.fill();
  if (s.apOn) { const hx = cx + (((s.apHdg - s.hdg + 540) % 360) - 180) * 8; ctx.fillStyle = CYAN; ctx.fillRect(hx - 3, hy, 6, 12); }
  ctx.restore();
  ctx.fillStyle = YEL; ctx.fillRect(cx - 2, hy - 8, 4, 18);
  // ---- لوحة الأوضاع FMA ----
  ctx.strokeStyle = '#555'; ctx.lineWidth = 1; ctx.beginPath();
  for (const x of [100, 200, 300, 400]) { ctx.moveTo(x, 4); ctx.lineTo(x, 50); }
  ctx.stroke();
  txt(ctx, s.athr ? (s.vnavPhase === 'CLB' ? 'THR CLB' : s.retard ? 'RETARD' : 'SPEED') : s.thrMode, 50, 16, GREEN, 17);
  txt(ctx, s.apOn ? (s.apMode === 'APPR' ? (s.vnavPhase === 'FLARE' ? 'FLARE' : 'G/S') : s.apMode === 'NAV' ? ({ CLB: 'CLB', DES: 'DES', CRZ: 'ALT CRZ' }[s.vnavPhase] || 'ALT') : 'ALT') : '', 150, 16, GREEN, 17);
  txt(ctx, s.apOn ? (s.apMode === 'APPR' ? 'LOC' : s.apMode === 'NAV' ? 'NAV' : 'HDG') : '', 250, 16, GREEN, 17);
  txt(ctx, s.apOn ? (s.autoland ? 'AP1 LAND' : 'AP1') : '', 350, 16, WHITE, 17);
  txt(ctx, s.athr ? 'A/THR' : '', 350, 38, WHITE, 17);
  txt(ctx, s.law, 450, 16, s.law === 'NORMAL' ? GREEN : AMBER, 15);
  // ارتفاع الرادار
  if (s.ra < 2500 && !s.onGround) txt(ctx, String(Math.round(s.ra / (s.ra > 50 ? 10 : 1)) * (s.ra > 50 ? 10 : 1)), cx, cy + 110, s.ra < 400 ? AMBER : GREEN, 26);
  // تحذيرات
  if (s.warn) txt(ctx, s.warn, cx, cy - 100, RED, 30);
  txt(ctx, 'M.' + String(Math.round(s.mach * 1000)).padStart(3, '0'), sx0 + 30, cy + 165, GREEN, 18);
}

export function drawND(ctx, s, rangeNM = 10) {
  const W = 512, H = 512, cx = 256, cy = 400, R = 330;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const pxPerM = R / (rangeNM * 1852);
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R + 2, Math.PI, 2 * Math.PI); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.clip();
  // تحويل نقطة عالمية إلى الشاشة
  const hr = s.hdg * DEG;
  const toScr = (x, z) => {
    const dx = x - s.x, dz = z - s.z;
    // الإحداثيات: أمام = اتجاه heading
    const fwd = dx * Math.sin(hr) - dz * Math.cos(hr);
    const rgt = dx * Math.cos(hr) + dz * Math.sin(hr);
    return [cx + rgt * pxPerM, cy - fwd * pxPerM];
  };
  // النيل
  ctx.strokeStyle = 'rgba(40,120,220,0.8)'; ctx.lineWidth = 3; ctx.beginPath();
  for (let z = -40000; z <= 50000; z += 1000) { const [x, y] = toScr(-17400 + 700 * Math.sin(z / 6000) + 300 * Math.sin(z / 2300 + 1) - 800, z - 1157); z === -40000 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
  ctx.stroke();
  // المدارج
  for (const [ax, az, bx, bz] of s.rwyLines || []) {
    const [x1, y1] = toScr(ax, az), [x2, y2] = toScr(bx, bz);
    ctx.strokeStyle = WHITE; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  // flight plan route
  if (s.route && s.route.length) {
    ctx.strokeStyle = s.apOn && s.apMode === 'NAV' ? '#19e14b' : '#ff40ff'; ctx.lineWidth = 3; ctx.beginPath();
    s.route.forEach((w, i) => { const [x, y] = toScr(w.x, w.z); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.stroke();
    s.route.forEach((w, i) => {
      const [x, y] = toScr(w.x, w.z);
      ctx.fillStyle = i === s.activeWp ? '#ffffff' : '#19e14b';
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4); ctx.fillRect(-5, -5, 10, 10); ctx.restore();
      if (w.name) txt(ctx, w.name, x + 10, y - 10, i === s.activeWp ? WHITE : GREEN, 14, 'left');
    });
  }
  // خط الاقتراب ILS
  if (s.ilsThr) {
    const [x1, y1] = toScr(s.ilsThr.x, s.ilsThr.z);
    const hh = s.ilsHdg * DEG;
    const [x2, y2] = toScr(s.ilsThr.x - Math.sin(hh) * 18000, s.ilsThr.z + Math.cos(hh) * 18000);
    ctx.strokeStyle = MAG; ctx.setLineDash([10, 8]); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]);
  }
  // الأهرامات
  const [px, py] = toScr(-27800, 14343);
  ctx.strokeStyle = AMBER; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px, py - 9); ctx.lineTo(px - 9, py + 7); ctx.lineTo(px + 9, py + 7); ctx.closePath(); ctx.stroke();
  txt(ctx, 'GIZA', px + 14, py, AMBER, 15, 'left');
  for (const a of s.apLabels || []) { const [hx, hy] = toScr(a.x, a.z); txt(ctx, a.id, hx + 16, hy - 12, CYAN, 16, 'left'); }
  // خط المسار
  const tr = (s.track - s.hdg) * DEG;
  ctx.strokeStyle = GREEN; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.sin(tr) * R, cy - Math.cos(tr) * R); ctx.stroke();
  ctx.restore();
  // قوس البوصلة
  ctx.strokeStyle = WHITE; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R, Math.PI * 1.17, Math.PI * 1.83); ctx.stroke();
  ctx.setLineDash([6, 8]); ctx.beginPath(); ctx.arc(cx, cy, R / 2, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke(); ctx.setLineDash([]);
  for (let d = Math.ceil((s.hdg - 60) / 5) * 5; d <= s.hdg + 60; d += 5) {
    const a = (d - s.hdg) * DEG - Math.PI / 2;
    if (Math.abs(d - s.hdg) > 56) continue;
    const r1 = d % 10 ? R - 10 : R - 18;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.stroke();
    if (d % 30 === 0) txt(ctx, String((((d % 360) + 360) % 360) / 10 | 0), cx + Math.cos(a) * (R - 34), cy + Math.sin(a) * (R - 34), WHITE, 20);
  }
  if (s.apOn) { const a = ((s.apHdg - s.hdg + 540) % 360 - 180) * DEG - Math.PI / 2; ctx.fillStyle = CYAN; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * (R + 6), cy + Math.sin(a) * (R + 6), 6, 0, 7); ctx.fill(); }
  ctx.fillStyle = YEL; ctx.fillRect(cx - 2, cy - R - 16, 4, 18);
  // رمز الطائرة
  ctx.strokeStyle = YEL; ctx.lineWidth = 4; ctx.beginPath();
  ctx.moveTo(cx, cy - 22); ctx.lineTo(cx, cy + 20); ctx.moveTo(cx - 22, cy - 4); ctx.lineTo(cx + 22, cy - 4); ctx.moveTo(cx - 9, cy + 16); ctx.lineTo(cx + 9, cy + 16); ctx.stroke();
  // معلومات
  txt(ctx, `GS ${Math.round(s.gs)}  TAS ${Math.round(s.tas)}`, 10, 18, WHITE, 18, 'left');
  const wd = Math.round(s.windDir), ws = Math.round(s.windKt);
  txt(ctx, `${String(wd).padStart(3, '0')}°/${ws}`, 10, 42, GREEN, 18, 'left');
  txt(ctx, `${rangeNM} NM`, 500, 18, CYAN, 16, 'right');
  if (s.destId) { txt(ctx, s.destId, 500, 66, WHITE, 16, 'right'); txt(ctx, `${Math.round(s.destNm)} NM  ${s.eta}`, 500, 88, GREEN, 15, 'right'); }
  txt(ctx, `HDG ${String(Math.round(s.hdg) % 360).padStart(3, '0')}`, 500, 42, GREEN, 16, 'right');
}

function arcGauge(ctx, x, y, r, v, vmax, label, col, valStr, redline) {
  ctx.strokeStyle = WHITE; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, r, Math.PI * 0.8, Math.PI * 2.05); ctx.stroke();
  if (redline) { ctx.strokeStyle = RED; ctx.beginPath(); ctx.arc(x, y, r, Math.PI * (0.8 + 1.25 * redline), Math.PI * 2.05); ctx.stroke(); }
  const a = Math.PI * 0.8 + clamp(v / vmax, 0, 1) * Math.PI * 1.25;
  ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * (r + 6), y + Math.sin(a) * (r + 6)); ctx.stroke();
  ctx.strokeStyle = '#666'; ctx.lineWidth = 1; ctx.strokeRect(x - 6, y + 4, r + 4, 30);
  txt(ctx, valStr, x + r - 4, y + 20, col, 24, 'right');
  txt(ctx, label, x - r, y + r * 0.85, '#bbb', 15, 'left');
}

export function drawEWD(ctx, s) {
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2; i++) {
    const x = 140 + i * 230;
    const e = s.eng[i];
    arcGauge(ctx, x, 95, 62, e.n1, 105, 'N1 %', e.running ? GREEN : AMBER, e.n1.toFixed(1), 0.95);
    arcGauge(ctx, x, 245, 46, e.egt, 1100, 'EGT °C', e.running ? GREEN : AMBER, String(Math.round(e.egt)), 0.85);
    txt(ctx, `N2 ${e.n2.toFixed(1)}`, x, 330, GREEN, 18);
    txt(ctx, `FF ${Math.round(e.ff * 3600)}`, x, 355, GREEN, 18);
    if (e.starting) txt(ctx, 'START', x, 30, AMBER, 18);
  }
  txt(ctx, s.thrMode, 256, 30, CYAN, 18);
  txt(ctx, `FOB: ${Math.round(s.fuel)} KG`, 20, 395, GREEN, 20, 'left');
  // اللواحق
  txt(ctx, 'S', 330, 395, WHITE, 18); txt(ctx, 'F', 460, 395, WHITE, 18);
  ctx.strokeStyle = '#666'; ctx.beginPath(); ctx.moveTo(345, 400); ctx.lineTo(445, 420); ctx.stroke();
  const fx = 345 + s.flapPos * 100, fy = 400 + s.flapPos * 20;
  ctx.fillStyle = GREEN; ctx.fillRect(fx - 6, fy - 6, 12, 12);
  txt(ctx, s.flapName === '0' ? '' : s.flapName, 395, 440, GREEN, 20);
  // المذكرات
  let y = 470;
  const memos = [];
  if (s.parkBrake) memos.push(['PARK BRK', GREEN]);
  if (s.spoilerArmed) memos.push(['GND SPLRS ARMED', GREEN]);
  if (s.apu) memos.push(['APU AVAIL', GREEN]);
  if (s.lights.landing) memos.push(['LDG LT', GREEN]);
  if (s.pushback) memos.push(['PUSHBACK', CYAN]);
  for (const w of s.warnings) memos.unshift([w, RED]);
  memos.slice(0, 2).forEach(([m, c], i) => txt(ctx, m, 20, y + i * 22, c, 18, 'left'));
}

export function drawSD(ctx, s) {
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 512, 512);
  txt(ctx, 'WHEEL', 256, 24, WHITE, 22);
  const tri = (x, y, down, transit) => {
    ctx.fillStyle = transit ? RED : down ? GREEN : '#333';
    ctx.beginPath(); ctx.moveTo(x - 22, y - 14); ctx.lineTo(x + 22, y - 14); ctx.lineTo(x, y + 18); ctx.closePath(); ctx.fill();
  };
  const down = s.gear > 0.98, transit = s.gear > 0.02 && s.gear < 0.98;
  tri(256, 90, down, transit); tri(130, 190, down, transit); tri(382, 190, down, transit);
  txt(ctx, 'NOSE', 256, 130, WHITE, 14);
  for (const [x, i] of [[130, 1], [382, 2]]) {
    txt(ctx, `${Math.round(s.brakeTemp[i - 1])}°C`, x, 245, s.brakeTemp[i - 1] > 300 ? AMBER : GREEN, 18);
    txt(ctx, s.comp[i] > 0.01 ? 'COMP' : 'EXT', x, 270, '#aaa', 14);
  }
  txt(ctx, 'BRAKES', 256, 245, '#aaa', 14);
  txt(ctx, `GW ${Math.round(s.mass)} KG`, 20, 330, GREEN, 18, 'left');
  txt(ctx, `CG 28.5%`, 20, 355, GREEN, 18, 'left');
  txt(ctx, `TAT ${Math.round(25 - s.alt / 400)}°C`, 20, 380, GREEN, 18, 'left');
  const d = new Date();
  txt(ctx, `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, 490, 380, GREEN, 18, 'right');
  txt(ctx, `SPD BRK ${Math.round(s.spoiler * 100)}%`, 20, 430, s.spoiler > 0.05 ? AMBER : '#888', 18, 'left');
  txt(ctx, `REV ${s.reverser > 0.9 ? 'DEPLOYED' : '—'}`, 20, 455, s.reverser > 0.9 ? GREEN : '#888', 18, 'left');
  txt(ctx, `STEER ${Math.round(s.steer)}°`, 490, 455, CYAN, 18, 'right');
}

export function drawFCU(ctx, s) {
  ctx.fillStyle = '#111'; ctx.fillRect(0, 0, 1024, 128);
  const box = (x, label, val, on) => {
    txt(ctx, label, x, 22, '#ccc', 18);
    ctx.fillStyle = '#050505'; ctx.fillRect(x - 85, 40, 170, 60);
    txt(ctx, val, x, 72, on ? '#ffb347' : '#7a5a2a', 40);
  };
  box(130, 'SPD', String(Math.round(s.apSpd)), s.athr);
  box(380, 'HDG', String(Math.round(s.apHdg) % 360).padStart(3, '0'), s.apOn);
  box(640, 'ALT', String(Math.round(s.apAlt / 100) * 100).padStart(5, '0'), s.apOn);
  box(880, 'V/S', s.apMode === 'APPR' ? 'G/S' : '-----', s.apOn);
  ctx.fillStyle = s.apOn ? '#30ff60' : '#224422'; ctx.fillRect(500, 112, 40, 8);
  ctx.fillStyle = s.athr ? '#30ff60' : '#224422'; ctx.fillRect(760, 112, 40, 8);
}
