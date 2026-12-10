// Full-screen navigation map: departure → route waypoints → arrival, the track flown so far and the aircraft.
// Country outlines: Natural Earth (public domain).
import { worldToGeo } from './airports.js';

let GEO = null;
fetch('assets/geo/region.json').then((r) => r.json()).then((d) => (GEO = d)).catch(() => {});

export class RouteMap {
  constructor(canvas) { this.c = canvas; this.ctx = canvas.getContext('2d'); this.trail = []; this.lastTrail = 0; }
  reset() { this.trail.length = 0; this.lastTrail = 0; }
  record(t, pos) {
    if (t - this.lastTrail < 4) return;
    this.lastTrail = t; const g = worldToGeo(pos.x, pos.z); this.trail.push([g.lon, g.lat]);
    if (this.trail.length > 4000) this.trail.splice(0, 2);
  }
  draw(o, mini = false) {
    const c = this.c, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = c.clientWidth, H = c.clientHeight;
    if (!W || !H) return;
    if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const x = this.ctx; x.setTransform(dpr, 0, 0, dpr, 0, 0);
    // route in geo coordinates (sampled so the straight world-frame legs draw correctly)
    const pts = [o.dep, ...o.wps, o.arr];
    const route = [];
    for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < 8; k++) {
      const t = k / 8, a = pts[i], b = pts[i + 1];
      const g = worldToGeo(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t); route.push([g.lon, g.lat]);
    }
    const ge = (p) => { const g = worldToGeo(p.x, p.z); return [g.lon, g.lat]; };
    route.push(ge(o.arr));
    const ac = ge(o.pos), dep = ge(o.dep), arr = ge(o.arr);
    // view box
    let l0 = Math.min(dep[0], arr[0], ac[0]), l1 = Math.max(dep[0], arr[0], ac[0]);
    let b0 = Math.min(dep[1], arr[1], ac[1]), b1 = Math.max(dep[1], arr[1], ac[1]);
    const pf = mini ? 0.1 : 0.22, pm = mini ? 0.5 : 1.2;
    const padL = Math.max((l1 - l0) * pf, pm), padB = Math.max((b1 - b0) * pf, pm);
    l0 -= padL; l1 += padL; b0 -= padB; b1 += padB;
    const k = Math.cos(((b0 + b1) / 2) * Math.PI / 180);
    const top = mini ? 8 : 64, bottom = mini ? 8 : 74;
    const sc = Math.min((W - (mini ? 12 : 40)) / ((l1 - l0) * k), (H - top - bottom) / (b1 - b0));
    const cx = W / 2, cy = top + (H - top - bottom) / 2, ml = (l0 + l1) / 2, mb = (b0 + b1) / 2;
    const P = ([lon, lat]) => [cx + (lon - ml) * k * sc, cy - (lat - mb) * sc];
    // sea
    const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0a1a2c'); bg.addColorStop(1, '#07121f');
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    // land
    if (GEO) {
      x.lineJoin = 'round';
      for (const f of GEO) {
        x.beginPath();
        for (const r of f.r) { r.forEach((p, i) => { const [px, py] = P(p); i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.closePath(); }
        x.fillStyle = '#1c2b33'; x.fill(); x.strokeStyle = '#33495a'; x.lineWidth = 1; x.stroke();
      }
      x.font = '600 11px Inter, Segoe UI, sans-serif'; x.textAlign = 'center'; x.fillStyle = 'rgba(160,185,205,.45)';
      if (!mini) for (const f of GEO) { const [px, py] = P(f.c); if (f.a > 1.2 && px > 20 && px < W - 20 && py > top && py < H - bottom) x.fillText(f.n.toUpperCase(), px, py); }
    }
    // graticule
    x.strokeStyle = 'rgba(120,160,200,.10)'; x.lineWidth = 1; x.font = '10px monospace'; x.fillStyle = 'rgba(150,180,210,.45)'; x.textAlign = 'left';
    const step = (l1 - l0) > 20 ? 5 : (l1 - l0) > 8 ? 2 : 1;
    for (let lo = Math.ceil(l0 / step) * step; lo <= l1; lo += step) { const [px] = P([lo, 0]); x.beginPath(); x.moveTo(px, 0); x.lineTo(px, H); x.stroke(); if (!mini) x.fillText(lo + '°E', px + 3, H - bottom + 14); }
    for (let la = Math.ceil(b0 / step) * step; la <= b1; la += step) { const [, py] = P([0, la]); x.beginPath(); x.moveTo(0, py); x.lineTo(W, py); x.stroke(); if (!mini) x.fillText(la + '°N', 6, py - 3); }
    // other airports
    if (!mini) for (const a of o.airports) {
      if (a.id === o.depId || a.id === o.arrId) continue;
      const [px, py] = P([a.lon, a.lat]); if (px < 0 || px > W || py < 0 || py > H) continue;
      x.fillStyle = 'rgba(140,170,200,.7)'; x.beginPath(); x.arc(px, py, 2.5, 0, 7); x.fill();
      x.font = '10px Inter, sans-serif'; x.textAlign = 'left'; x.fillText(a.iata, px + 5, py + 3);
    }
    // planned route (magenta) and flown track (green)
    x.setLineDash([9, 7]); x.strokeStyle = '#ff5ce1'; x.lineWidth = 2.2; x.beginPath();
    route.forEach((p, i) => { const [px, py] = P(p); i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.stroke(); x.setLineDash([]);
    if (this.trail.length > 1) {
      x.strokeStyle = '#3dff8a'; x.lineWidth = 3; x.beginPath();
      [...this.trail, ac].forEach((p, i) => { const [px, py] = P(p); i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.stroke();
    }
    // waypoints
    x.font = '600 11px Inter, sans-serif';
    o.wps.forEach((w, i) => {
      const [px, py] = P(ge(w)); const act = i === o.activeWp;
      x.save(); x.translate(px, py); x.rotate(Math.PI / 4); x.fillStyle = act ? '#ff5ce1' : '#0a1a2c'; x.strokeStyle = act ? '#fff' : '#ff9cee'; x.lineWidth = 1.5;
      const q = mini ? 2.5 : 4; x.fillRect(-q, -q, 2 * q, 2 * q); x.strokeRect(-q, -q, 2 * q, 2 * q); x.restore();
      const near = [dep, arr].some((g) => { const [qx, qy] = P(g); return Math.hypot(qx - px, qy - py) < 40; });
      if (!near && !mini) { x.fillStyle = act ? '#fff' : '#ffb8f2'; x.textAlign = 'left'; x.fillText(w.name.replace(/^[A-Z]{4} /, ''), px + 8, py - 6); }
    });
    // airports dep / arr
    for (const [g, ap, col] of [[dep, o.depAp, '#7cc4ff'], [arr, o.arrAp, '#ffd36b']]) {
      const [px, py] = P(g);
      x.fillStyle = col; x.beginPath(); x.arc(px, py, mini ? 5 : 7, 0, 7); x.fill(); x.strokeStyle = '#06101b'; x.lineWidth = 2.5; x.stroke();
      if (mini) { x.font = '700 12px Inter, sans-serif'; x.fillStyle = '#fff'; x.textAlign = px > W / 2 ? 'right' : 'left'; x.fillText(ap.iata, px + (px > W / 2 ? -9 : 9), py - 7); continue; }
      x.font = '700 14px Inter, sans-serif'; x.textAlign = 'left'; x.fillStyle = '#fff'; x.fillText(`${ap.iata}  ${ap.city}`, px + 12, py - 4);
      x.font = '11px Inter, sans-serif'; x.fillStyle = 'rgba(220,235,250,.7)'; x.fillText(ap.id, px + 12, py + 11);
    }
    // aircraft
    { const [px, py] = P(ac); x.save(); x.translate(px, py); x.rotate(o.hdg * Math.PI / 180); if (mini) x.scale(0.75, 0.75);
      x.fillStyle = '#ffd400'; x.strokeStyle = '#000'; x.lineWidth = 1.5; x.beginPath();
      x.moveTo(0, -14); x.lineTo(2.5, -4); x.lineTo(13, 3); x.lineTo(13, 6); x.lineTo(2.5, 3); x.lineTo(2, 10); x.lineTo(6, 13); x.lineTo(6, 15); x.lineTo(0, 13.5);
      x.lineTo(-6, 15); x.lineTo(-6, 13); x.lineTo(-2, 10); x.lineTo(-2.5, 3); x.lineTo(-13, 6); x.lineTo(-13, 3); x.lineTo(-2.5, -4); x.closePath(); x.fill(); x.stroke(); x.restore(); }
    // scale bar
    if (!mini) { const nm = [50, 100, 200, 500].find((v) => v / 60 * sc > 70) || 500; const len = nm / 60 * sc;
      x.strokeStyle = '#cfe0f0'; x.lineWidth = 2; x.beginPath(); x.moveTo(W - 30 - len, H - bottom + 10); x.lineTo(W - 30, H - bottom + 10); x.stroke();
      x.fillStyle = '#cfe0f0'; x.font = '11px Inter, sans-serif'; x.textAlign = 'right'; x.fillText(nm + ' NM', W - 30, H - bottom + 24); }
  }
}
