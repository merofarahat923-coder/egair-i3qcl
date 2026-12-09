// Cairo International rebuilt from real map data (© OpenStreetMap contributors, ODbL):
// real runway, taxiway, apron, stand, jet-bridge, road and building geometry, extruded and textured.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, makeCanvas } from './util.js';

const L = (u, w) => [w, -u];
let ZONE = { cu: -1300, cw: -650, ru: 5500, rw: 3300 };
const inZone = (u, w) => ((u - ZONE.cu) / ZONE.ru) ** 2 + ((w - ZONE.cw) / ZONE.rw) ** 2 < 1.0;
export const zoneOf = (D) => D.zone;
const area = (pts) => { let a = 0; for (let i = 0; i < pts.length; i++) { const [u1, w1] = pts[i], [u2, w2] = pts[(i + 1) % pts.length]; a += u1 * w2 - u2 * w1; } return Math.abs(a / 2); };
const centroid = (pts) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

export async function loadOsm(icao) {
  try { const r = await fetch(`assets/osm/${icao}.json`); if (!r.ok) return null; return await r.json(); } catch { return null; }
}
const len2 = (r) => Math.hypot(r.pts[1][0] - r.pts[0][0], r.pts[1][1] - r.pts[0][1]);

// Convert OSM data into the layout object used by buildAirport()
export function osmLayout(D) {
  // main runways: long and parallel to the primary (u axis); primary first
  const main = D.runways.filter((r) => len2(r) > 1800 && Math.abs(r.pts[1][1] - r.pts[0][1]) < len2(r) * 0.12);
  main.sort((a, b) => Math.abs((a.pts[0][1] + a.pts[1][1]) / 2) - Math.abs((b.pts[0][1] + b.pts[1][1]) / 2));
  D.secondary = D.runways.filter((r) => !main.includes(r));
  // airport zone from runways + aprons + terminals
  const P = [...main.flatMap((r) => r.pts), ...D.aprons.flat(), ...D.buildings.filter((b) => b.kind === 'terminal').flatMap((b) => b.pts)]
    .filter(([u, w]) => Math.abs(u) < 9000 && Math.abs(w) < 7000);
  const us = P.map((p) => p[0]), ws = P.map((p) => p[1]);
  const minU = Math.min(...us), maxU = Math.max(...us), minW = Math.min(...ws), maxW = Math.max(...ws);
  ZONE = { cu: (minU + maxU) / 2, cw: (minW + maxW) / 2, ru: (maxU - minU) / 2 * 1.18 + 500, rw: (maxW - minW) / 2 * 1.25 + 500 };
  D.zone = { ...ZONE, minU, maxU, minW, maxW };
  const runways = main.map((r, i) => {
    const [p0, p1] = r.pts;
    return { id: 'ABC'[i], name: r.name, u0: Math.min(p0[0], p1[0]), u1: Math.max(p0[0], p1[0]), w: (p0[1] + p1[1]) / 2, width: r.width };
  });
  // taxiway segments
  const taxi = [];
  for (const line of D.taxiways) {
    if (!line.some(([u, w]) => inZone(u, w))) continue;
    for (let i = 0; i < line.length - 1; i++) taxi.push([line[i], line[i + 1]]);
  }
  // hold-short points where taxiways cross the runway protection line
  const holdPts = [];
  for (const rw of runways) for (const side of [-1, 1]) {
    const Lw = rw.w + side * (rw.width / 2 + 60);
    for (const [[u1, w1], [u2, w2]] of taxi) {
      if ((w1 - Lw) * (w2 - Lw) >= 0) continue;
      const t = (Lw - w1) / (w2 - w1), u = u1 + t * (u2 - u1);
      if (u > rw.u0 - 80 && u < rw.u1 + 80 && !holdPts.some(([hu, hw]) => Math.abs(hu - u) < 30 && Math.abs(hw - Lw) < 5)) holdPts.push([u, Lw]);
    }
  }
  // stands from parking-position lead-in lines
  const stands = [];
  for (const s of D.stands) {
    const [a, b] = s.pts;
    const du = b[0] - a[0], dw = b[1] - a[1], len = Math.hypot(du, dw);
    if (len < 8 || !inZone(b[0], b[1])) continue;
    const fu = du / len, fw = dw / len;
    const u = b[0] - fu * 13.6, w = b[1] - fw * 13.6;
    if (stands.some((o) => Math.hypot(o.u - u, o.w - w) < 30)) continue;
    const near = D.bridges.some((br) => br.some(([bu, bw]) => Math.hypot(bu - b[0], bw - b[1]) < 30));
    stands.push({ u, w, fwd: [fu, fw], stop: b, line: s.pts, bridge: near, term: near ? 'T' : 'R' });
  }
  const terms = D.buildings.filter((b) => b.kind === 'terminal' && inZone(...centroid(b.pts)));
  const big = terms.sort((a, b) => area(b.pts) - area(a.pts))[0];
  const t3 = D.buildings.find((b) => /Terminal 3/.test(b.name) && inZone(...centroid(b.pts))) || big;
  const t3c = t3 ? centroid(t3.pts) : [0, -800];
  // apron light masts along apron perimeters
  const mastPts = [];
  for (const ap of D.aprons) {
    if (area(ap) < 25000 || !inZone(...ap[0])) continue;
    let acc = 0;
    for (let i = 0; i < ap.length - 1; i++) {
      const [u1, w1] = ap[i], [u2, w2] = ap[i + 1], seg = Math.hypot(u2 - u1, w2 - w1);
      for (let d = 0; d < seg; d += 10) { acc += 10; if (acc >= 170) { acc = 0; const t = d / seg; mastPts.push([u1 + (u2 - u1) * t, w1 + (w2 - w1) * t]); } }
    }
  }
  return {
    detailed: true, osm: D, runways, taxi, holdPts, stands, standW: 0, nodeR: 12,
    aprons: [], apronPolys: D.aprons.filter((a) => inZone(...a[0])),
    terminals: [], hangars: [], roads: [], parks: [], palms: null,
    tower: D.tower || [t3c[0] + 500, t3c[1] - 300], radar: [maxU - 600, maxW + 300],
    service: [t3c[0], t3c[1]], mastPts,
    fence: [[minU - 700, minW - 500], [maxU + 700, minW - 500], [maxU + 700, maxW + 500], [minU - 700, maxW + 500]],
    signs: [], t3c,
  };
}

function canvasTex(w, h, draw, rep = [1, 1]) {
  const [c, ctx] = makeCanvas(w, h); draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); return t;
}

// textures for building facades
function facadeTextures() {
  const r = rng(17);
  const glass = canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#2b3d4f'; ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const v = 34 + r() * 30; ctx.fillStyle = `rgb(${v},${v + 18},${v + 34})`; ctx.fillRect(x * 64 + 3, y * 64 + 3, 58, 58); }
    ctx.fillStyle = '#d4d8dc'; for (let i = 0; i <= 8; i++) { ctx.fillRect(i * 64 - 2, 0, 4, h); ctx.fillRect(0, i * 64 - 2, w, 3); }
    ctx.fillStyle = '#c0c6cc'; for (let i = 0; i <= 2; i++) ctx.fillRect(0, i * 256 - 7, w, 14);
  });
  const glassEm = canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (r() < 0.8) { ctx.fillStyle = `rgba(255,${205 + r() * 40},${150 + r() * 60},1)`; ctx.fillRect(x * 64 + 3, y * 64 + 3, 58, 58); }
  });
  const office = canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#d9ccb2'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1500; i++) { ctx.fillStyle = `rgba(80,60,40,${r() * 0.05})`; ctx.fillRect(r() * w, r() * h, 3, 3); }
    for (let f = 0; f < 4; f++) for (let k = 0; k < 6; k++) { ctx.fillStyle = '#3a4650'; ctx.fillRect(14 + k * 84, 30 + f * 128, 56, 62); ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(14 + k * 84, 30 + f * 128, 56, 6); }
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; for (let f = 0; f < 4; f++) ctx.fillRect(0, 112 + f * 128, w, 6);
  });
  const officeEm = canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    for (let f = 0; f < 4; f++) for (let k = 0; k < 6; k++) if (r() < 0.45) { ctx.fillStyle = '#ffd9a0'; ctx.fillRect(14 + k * 84, 30 + f * 128, 56, 62); }
  });
  const metal = canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#b9c0c6'; ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 8) { ctx.fillStyle = x % 16 ? '#a8afb5' : '#c8ced3'; ctx.fillRect(x, 0, 4, h); }
    ctx.fillStyle = 'rgba(60,60,60,0.25)'; ctx.fillRect(0, h - 18, w, 18);
  });
  const roof = canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#8f9091'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 3000; i++) { const v = 110 + r() * 60; ctx.fillStyle = `rgb(${v},${v},${v - 4})`; ctx.fillRect(r() * w, r() * h, 2, 2); }
    ctx.fillStyle = '#6d6f71'; ctx.fillRect(40, 60, 50, 30); ctx.fillRect(160, 150, 40, 40);
  });
  return { glass, glassEm, office, officeEm, metal, roof };
}

// walls + roof of an extruded footprint, UVs in metres / tile size
function prism(pts, h, base, tileU, tileV) {
  const pos = [], uv = [];
  let acc = 0;
  for (let i = 0; i < pts.length; i++) {
    const [u1, w1] = pts[i], [u2, w2] = pts[(i + 1) % pts.length];
    const [x1, z1] = L(u1, w1), [x2, z2] = L(u2, w2);
    const len = Math.hypot(x2 - x1, z2 - z1);
    const a = acc / tileU, b = (acc + len) / tileU, vh = h / tileV;
    pos.push(x1, base, z1, x2, base, z2, x2, base + h, z2, x1, base, z1, x2, base + h, z2, x1, base + h, z1);
    uv.push(a, 0, b, 0, b, vh, a, 0, b, vh, a, vh);
    acc += len;
  }
  const walls = new THREE.BufferGeometry();
  walls.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  walls.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  walls.computeVertexNormals();
  const shape = new THREE.Shape(pts.map(([u, w]) => new THREE.Vector2(w, u)));
  const roof = new THREE.ShapeGeometry(shape);
  roof.rotateX(-Math.PI / 2); roof.translate(0, base + h, 0);
  const p = roof.attributes.position, ruv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { ruv[i * 2] = p.getX(i) / 40; ruv[i * 2 + 1] = p.getZ(i) / 40; }
  roof.setAttribute('uv', new THREE.BufferAttribute(ruv, 2));
  return { walls, roof };
}

function strip(pts, width, y) {
  const geos = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ua, wa] = pts[i], [ub, wb] = pts[i + 1];
    const len = Math.hypot(ub - ua, wb - wa); if (len < 0.5) continue;
    const g = new THREE.PlaneGeometry(width, len); g.rotateX(-Math.PI / 2);
    g.rotateY(Math.atan2(wb - wa, -(ub - ua)));
    const [x, z] = L((ua + ub) / 2, (wa + wb) / 2); g.translate(x, y, z);
    geos.push(g);
    if (i > 0) { const c = new THREE.CircleGeometry(width / 2, 10); c.rotateX(-Math.PI / 2); const [cx, cz] = L(ua, wa); c.translate(cx, y - 0.001, cz); geos.push(c); }
  }
  return geos;
}

export function buildOsmScenery(root, LY, mats, { playerStand, nightMats, quality }) {
  const D = LY.osm;
  ZONE = D.zone;
  const T = facadeTextures();
  const M = {
    glass: new THREE.MeshStandardMaterial({ map: T.glass, emissiveMap: T.glassEm, emissive: 0x000000, metalness: 0.4, roughness: 0.12, side: THREE.DoubleSide }),
    office: new THREE.MeshStandardMaterial({ map: T.office, emissiveMap: T.officeEm, emissive: 0x000000, roughness: 0.85, side: THREE.DoubleSide }),
    metal: new THREE.MeshStandardMaterial({ map: T.metal, metalness: 0.55, roughness: 0.4, side: THREE.DoubleSide }),
    roofWhite: new THREE.MeshStandardMaterial({ color: 0xe9ecef, metalness: 0.55, roughness: 0.3, side: THREE.DoubleSide }),
    roof: new THREE.MeshStandardMaterial({ map: T.roof, roughness: 0.95, side: THREE.DoubleSide }),
    canopy: new THREE.MeshStandardMaterial({ color: 0xf2f2f0, metalness: 0.3, roughness: 0.35, side: THREE.DoubleSide }),
    bridge: new THREE.MeshStandardMaterial({ color: 0xcfd3d6, metalness: 0.45, roughness: 0.4 }),
    bridgeGlass: new THREE.MeshStandardMaterial({ color: 0x1e2c38, metalness: 0.7, roughness: 0.1 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xe0ac10, roughness: 0.65 }),
  };
  nightMats.push(M.glass, M.office);
  const buckets = new Map();
  const push = (mat, g) => { if (!buckets.has(mat)) buckets.set(mat, []); buckets.get(mat).push(g); };
  const r = rng(99);

  // ---------- buildings ----------
  let towerPos = LY.tower;
  for (const b of D.buildings) {
    const [cu, cw] = centroid(b.pts);
    if (!inZone(cu, cw) || b.pts.length < 3) continue;
    if (b.h >= 100) { towerPos = [cu, cw]; continue; }
    const A = area(b.pts);
    let h, wall, roof, tileU = 16, tileV = 16;
    if (b.kind === 'terminal') {
      h = A > 40000 ? 26 : A > 12000 ? 20 : A > 3000 ? 15 : 11;
      wall = M.glass; roof = M.roofWhite;
    } else if (b.kind === 'hangar') { h = A > 6000 ? 26 : 16; wall = M.metal; roof = M.roofWhite; tileU = 12; tileV = 12; }
    else if (b.kind === 'roof') { // open canopy on columns
      const { roof: rg } = prism(b.pts, 0.6, 7.5, 16, 16); push(M.canopy, rg);
      const { walls } = prism(b.pts, 0.6, 7.5, 16, 16); push(M.canopy, walls);
      continue;
    } else if (b.kind === 'parking') { h = 14; wall = M.office; roof = M.roof; tileU = 24; tileV = 14; }
    else if (b.kind === 'construction') continue;
    else { h = Math.min(30, 6 + (r() * 10 | 0) + (A > 3000 ? 6 : 0)); wall = M.office; roof = M.roof; tileU = 24; tileV = 14; }
    if (b.lv) h = Math.max(h, (+b.lv || 2) * 3.6);
    const { walls, roof: rg } = prism(b.pts, h, 0, tileU, tileV);
    push(wall, walls); push(roof, rg);
    // white sculpted roof edge on the big terminals
    if (b.kind === 'terminal' && A > 12000) {
      const { walls: fascia } = prism(b.pts, 2.2, h, 16, 16);
      push(M.roofWhite, fascia);
    }
  }
  for (const [mat, list] of buckets) {
    const m = new THREE.Mesh(mergeGeometries(list.map((g) => stripAttrs(g.index ? g.toNonIndexed() : g))), mat);
    m.castShadow = true; m.receiveShadow = true; root.add(m);
  }
  buckets.clear();

  // ---------- jet bridges (real alignment) ----------
  const ps = playerStand >= 0 ? LY.stands[playerStand] : null;
  const legs = [];
  for (const br of D.bridges) {
    if (!inZone(...br[0])) continue;
    if (ps && br.some(([u, w]) => Math.hypot(u - ps.stop[0], w - ps.stop[1]) < 32)) continue;
    for (let i = 0; i < br.length - 1; i++) {
      const [ua, wa] = br[i], [ub, wb] = br[i + 1];
      const [x1, z1] = L(ua, wa), [x2, z2] = L(ub, wb);
      const len = Math.hypot(x2 - x1, z2 - z1); if (len < 0.5) continue;
      const g = new THREE.BoxGeometry(3.2, 2.9, len);
      g.rotateY(Math.atan2(x2 - x1, z2 - z1)); g.translate((x1 + x2) / 2, 4.75, (z1 + z2) / 2);
      push(M.bridge, g);
      const gl = new THREE.BoxGeometry(3.26, 0.7, len * 0.94);
      gl.rotateY(Math.atan2(x2 - x1, z2 - z1)); gl.translate((x1 + x2) / 2, 5.3, (z1 + z2) / 2);
      push(M.bridgeGlass, gl);
      legs.push([x2, z2]);
    }
    const [x0, z0] = L(...br[0]);
    const rot = new THREE.CylinderGeometry(1.4, 1.4, 3.2, 14); rot.translate(x0, 4.7, z0); push(M.bridge, rot);
    const col = new THREE.CylinderGeometry(0.6, 0.8, 3.3, 10); col.translate(x0, 1.65, z0); push(M.bridge, col);
  }
  for (const [x, z] of legs) { const g = new THREE.BoxGeometry(0.4, 3.3, 0.4); g.translate(x, 1.65, z); push(M.bridge, g); }

  // ---------- stand lead-in lines and stop bars ----------
  for (const s of LY.stands) {
    for (const g of strip(s.line, 0.3, 0.068)) push(M.yellow, g);
    const [su, sw] = s.stop, [fu, fw] = s.fwd;
    const g = new THREE.PlaneGeometry(6, 0.45); g.rotateX(-Math.PI / 2); g.rotateY(Math.atan2(fw, -fu));
    const [x, z] = L(su, sw); g.translate(x, 0.069, z); push(M.yellow, g);
  }

  // ---------- disused / secondary runways ----------
  for (const rw of D.secondary || []) {
    for (const g of strip(rw.pts, rw.width, 0.028)) push(mats.asphaltTaxi, g);
  }

  // ---------- landside roads & car parks ----------
  for (const rd of D.roads) {
    const pts = rd.pts.filter(([u, w]) => inZone(u, w));
    if (pts.length < 2) continue;
    for (const g of strip(pts, rd.w, 0.018 + (rd.w > 10 ? 0.002 : 0))) push(mats.road, g);
  }
  const carSpots = [];
  for (const pk of D.parks) {
    if (!inZone(...pk[0])) continue;
    const shape = new THREE.Shape(pk.map(([u, w]) => new THREE.Vector2(w, u)));
    const g = new THREE.ShapeGeometry(shape); g.rotateX(-Math.PI / 2); g.translate(0, 0.021, 0);
    const p = g.attributes.position, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i); uv[i * 2 + 1] = p.getZ(i); }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    push(mats.road, g);
    // sample car positions inside the polygon
    const us = pk.map((q) => q[0]), ws = pk.map((q) => q[1]);
    const minU = Math.min(...us), maxU = Math.max(...us), minW = Math.min(...ws), maxW = Math.max(...ws);
    for (let i = 0; i < Math.min(300, area(pk) / 40); i++) {
      const u = minU + r() * (maxU - minU), w = minW + r() * (maxW - minW);
      if (pointIn(pk, u, w)) carSpots.push([u, w]);
    }
  }

  for (const [mat, list] of buckets) {
    const m = new THREE.Mesh(mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)).map(stripAttrs)), mat);
    m.castShadow = mat === M.bridge; m.receiveShadow = true; root.add(m);
  }

  // cars
  if (carSpots.length) {
    const cars = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 1.4, 4.4).translate(0, 0.7, 0), new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.6 }), carSpots.length);
    const pal = [0xffffff, 0x101010, 0x8a8f96, 0xb02020, 0x1a3060, 0xc8c8c8, 0xe8d040];
    const m4 = new THREE.Matrix4(), cc = new THREE.Color();
    carSpots.forEach(([u, w], i) => { const [x, z] = L(u, w); m4.makeRotationY((r() < 0.5 ? 0 : Math.PI / 2) + (r() - 0.5) * 0.1); m4.setPosition(x, 0.02, z); cars.setMatrixAt(i, m4); cars.setColorAt(i, cc.setHex(pal[Math.floor(r() * pal.length)])); });
    cars.castShadow = true; root.add(cars);
  }
  return { towerPos };
}

function stripAttrs(g) {
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}
function pointIn(poly, u, w) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ui, wi] = poly[i], [uj, wj] = poly[j];
    if ((wi > w) !== (wj > w) && u < ((uj - ui) * (w - wi)) / (wj - wi) + ui) inside = !inside;
  }
  return inside;
}
