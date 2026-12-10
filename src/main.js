// EgAir Flight Simulator — الملف الرئيسي
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { DEG, RAD, KT, FT, clamp, lerp, approach, rng } from './util.js';
import { loadTextures } from './textures.js';
import { buildTerrain, buildNile, buildCity, buildPyramids, buildClouds, getHeight, AIRPORT_ELEV_FT, FAR, TEXO, PATCHES, inCairo, buildFarGround, buildPatch, buildSea, buildTown, waterMaterial , EARTH } from './world.js';
import { buildAirport, CAIRO_LAYOUT } from './airport.js';
import { loadOsm, osmLayout } from './osmAirport.js';
const OSM = {};
import { AIRPORTS, airportById, apToWorld, genericLayout, planFlight, localTimeString, tzOffsetLabel, sunPosition, worldToGeo, gcDistance, geoToWorld } from './airports.js';
import { createAircraft, LIVERIES, fuselageSection } from './aircraft.js';
import { FlightModel, FLAP_NAMES } from './flight.js';
import { buildCockpit, EYE } from './cockpit.js';
import { loadFlightdeck, FD_EYE } from './flightdeck.js';
import { RouteMap } from './routemap.js';
import { drawPFD, drawND } from './instruments.js';
import { SoundEngine } from './audio.js';

// ---------------- الإعدادات ----------------
let saved = {};
try { saved = JSON.parse(localStorage.getItem('egair.settings') || '{}'); } catch { saved = {}; }
const IS_TOUCH = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const settings = Object.assign({ start: 'gate', time: 'real', weather: '1', wind: '0', quality: '3', livery: 'egair', dep: 'HECA', arr: 'OMDB' }, saved);
if (!['gate', 'runway', 'approach'].includes(settings.start)) settings.start = 'gate';
if (IS_TOUCH && !saved.quality) settings.quality = '1';
// crash guard: if the last build never reached a stable frame (e.g. a phone ran out of GPU memory), fall back to Medium
let crashedQ = null;
try { crashedQ = localStorage.getItem('egair.building'); if (crashedQ && +crashedQ > 1) { settings.quality = '1'; saved.quality = '1'; localStorage.setItem('egair.settings', JSON.stringify({ ...saved, quality: '1' })); } localStorage.removeItem('egair.building'); } catch {}
let autoStart = false;
try { autoStart = sessionStorage.getItem('egair.autostart') === '1'; sessionStorage.removeItem('egair.autostart'); } catch {}
const $ = (id) => document.getElementById(id);

// ---------------- العارض ----------------
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance', stencil: false });
const Qn = +settings.quality;
// phones/tablets have far less GPU memory: same look, lighter buffers
const MOB = IS_TOUCH;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, MOB ? [1, 1, 1.15, 1.3][Qn] : Qn >= 3 ? 2 : Qn === 2 ? 1.5 : 1));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.05, 600000);
scene.add(camera);

// ما بعد المعالجة: MSAA + Bloom + ACES
const rt = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, { type: THREE.HalfFloatType, samples: MOB ? 0 : Qn >= 2 ? 4 : 0 });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(renderer.getPixelRatio());
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth / 2, window.innerHeight / 2), 0.25, 0.5, 0.92);
composer.addPass(bloom);
composer.addPass(new OutputPass());
// تدرج لوني سينمائي + تظليل الأطراف + حبيبات خفيفة
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVig: { value: 0.28 }, uSat: { value: 1.06 }, uCon: { value: 1.06 }, uWarm: { value: 0.015 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uVig, uSat, uCon, uWarm; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      float l = dot(col, vec3(0.2126,0.7152,0.0722));
      col = mix(vec3(l), col, uSat);
      col = (col - 0.5) * uCon + 0.5;
      col += vec3(uWarm, uWarm*0.4, -uWarm);
      vec2 d = vUv - 0.5; col *= 1.0 - uVig * dot(d, d) * 2.2;
      col += (h(vUv * 1000.0 + uTime) - 0.5) * 0.012;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
    }`,
});
composer.addPass(grade);

// الشمس
const sun = new THREE.DirectionalLight(0xfff2e0, 3.2);
sun.castShadow = true;
const SH = MOB ? [1024, 1024, 1536, 2048][Qn] : Qn >= 3 ? 4096 : Qn === 2 ? 2048 : 1024;
sun.shadow.mapSize.set(SH, SH);
sun.shadow.camera.left = -110; sun.shadow.camera.right = 110; sun.shadow.camera.top = 110; sun.shadow.camera.bottom = -110;
sun.shadow.camera.near = 10; sun.shadow.camera.far = 4000;
sun.shadow.bias = -0.00015; sun.shadow.normalBias = 0.06;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x8a7350, 0.0);
scene.add(hemi);
const sunDir = new THREE.Vector3(0.4, 0.7, 0.3).normalize();

// ---------------- تحميل الموارد ----------------
let TEX, HDR = {}, world = null;
const pmrem = new THREE.PMREMGenerator(renderer);
function setLoad(p, t) { $('loadbar').style.width = Math.round(p * 100) + '%'; if (t) $('loadtxt').textContent = t; }

function findSun(tex) {
  const { data, width: W, height: H } = tex.image;
  let best = -1, bi = 0;
  for (let y = 0; y < H / 2; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4; const l = data[i] + data[i + 1] + data[i + 2];
    if (l > best) { best = l; bi = y * W + x; }
  }
  const px = bi % W, py = Math.floor(bi / W);
  const u = (px + 0.5) / W, v = 1 - (py + 0.5) / H;
  const phi = (u - 0.5) * Math.PI * 2, lat = (v - 0.5) * Math.PI;
  // لون الأفق للضباب
  let r = 0, g = 0, b = 0, n = 0;
  const hy = Math.floor(H * 0.49);
  for (let x = 0; x < W; x += 4) { const i = (hy * W + x) * 4; r += data[i]; g += data[i + 1]; b += data[i + 2]; n++; }
  const hz = new THREE.Color(r / n, g / n, b / n);
  return { dir: new THREE.Vector3(Math.cos(lat) * Math.cos(phi), Math.sin(lat), Math.cos(lat) * Math.sin(phi)).normalize(), horizon: hz };
}

async function loadAll() {
  setLoad(0.02, 'Loading high-resolution runway and desert textures...');
  TEX = await loadTextures(renderer, (p) => setLoad(0.05 + p * 0.6));
  // satellite base map + land/water mask for the whole flying region
  try {
    const tl = new THREE.TextureLoader(), sfx = MOB ? '_m' : '';
    const [em, ew] = await Promise.all([tl.loadAsync('assets/earth/color' + sfx + '.jpg'), tl.loadAsync('assets/earth/water' + sfx + '.png')]);
    em.colorSpace = THREE.SRGBColorSpace; em.anisotropy = MOB ? 2 : 8; ew.anisotropy = MOB ? 2 : 4;
    EARTH.map.value = em; EARTH.water.value = ew; EARTH.on.value = 1;
  } catch (e) { console.warn('satellite map not loaded', e); }
  setLoad(0.7, 'Loading HDRI sky...');
  const loader = new RGBELoader().setDataType(THREE.FloatType);
  for (const [k, f] of [['day', 'sky.hdr'], ['sunset', 'sunset.hdr']]) {
    let t, info;
    try {
      t = await loader.loadAsync('assets/hdri/' + f);
      t.mapping = THREE.EquirectangularReflectionMapping;
      info = findSun(t);
    } catch {
      // low-dynamic-range fallback (JPEG sky) for hosts without the .hdr files
      t = await new THREE.TextureLoader().loadAsync('assets/hdri/' + f.replace('.hdr', '.jpg'));
      t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
      const c = document.createElement('canvas'); c.width = 512; c.height = 256;
      const cx = c.getContext('2d'); cx.drawImage(t.image, 0, 0, 512, 256);
      const px = cx.getImageData(0, 0, 512, 256).data, lin = new Float32Array(px.length);
      for (let i = 0; i < px.length; i++) lin[i] = Math.pow(px[i] / 255, 2.2) * (i % 4 === 3 ? 1 : 1);
      info = findSun({ image: { data: lin, width: 512, height: 256 } });
    }
    HDR[k] = { tex: t, env: pmrem.fromEquirectangular(t).texture, ...info };
    setLoad(k === 'day' ? 0.85 : 0.95);
  }
  setLoad(0.97, 'Loading real airport layouts (OpenStreetMap)...');
  await Promise.all(AIRPORTS.map(async (a) => {
    const d = await loadOsm(a.id);
    if (!d) return;
    OSM[a.id] = d;
    a.lat = d.origin[0]; a.lon = d.origin[1]; a.hdg = d.hdg;
    const pr = d.runways.slice().sort((x, y) => Math.abs(x.pts[0][1] + x.pts[1][1]) - Math.abs(y.pts[0][1] + y.pts[1][1]))[0];
    if (pr) a.rwyName = pr.name[0];
    const p = geoToWorld(a.lat, a.lon); a.x = p.x; a.z = p.z;
  }));
  setLoad(1, 'Ready');
}

// ---------------- بناء العالم ----------------
const fm = new FlightModel();
let player, cockpit, airport, nile, city, clouds, tug, stars;
const parked = [];
let playerStand = 4;

function bakeStatic(group) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  group.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    let vis = true; let p = o; while (p) { if (!p.visible) vis = false; p = p.parent; }
    if (!vis) return;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    g.applyMatrix4(m);
    if (m.determinant() < 0) { // عكس الاتجاه للأجزاء المعكوسة
      const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
      for (let i = 0; i < p.count; i += 3) for (const a of [p, n, u]) { for (let c = 0; c < a.itemSize; c++) { const t = a.array[(i + 1) * a.itemSize + c]; a.array[(i + 1) * a.itemSize + c] = a.array[(i + 2) * a.itemSize + c]; a.array[(i + 2) * a.itemSize + c] = t; } }
    }
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(g);
  });
  const out = new THREE.Group();
  for (const [mat, arr] of buckets) {
    const mesh = new THREE.Mesh(mergeGeometries(arr), mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    out.add(mesh);
  }
  return out;
}

function L(u, w) { return [w, -u]; }
function jetbridge(root, u, retracted, SW = -633) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xd4d7da, metalness: 0.4, roughness: 0.45 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x223040, metalness: 0.8, roughness: 0.1 });
  const g = new THREE.Group();
  const seg = (a, b, w = 3.0, h = 2.8, y = 3.4) => {
    const [x1, z1] = L(a[0], a[1]), [x2, z2] = L(b[0], b[1]);
    const len = Math.hypot(x2 - x1, z2 - z1);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, len), mat);
    m.position.set((x1 + x2) / 2, y + h / 2, (z1 + z2) / 2);
    m.rotation.y = Math.atan2(x2 - x1, z2 - z1);
    const gl = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.6, len * 0.96), glass); gl.position.y = 0.3; m.add(gl);
    m.castShadow = true; m.receiveShadow = true; g.add(m);
  };
  const rot = [u - 16, SW - 22];
  seg([u - 16, SW - 32.5], rot, 3.4, 3.0, 3.3);
  const door = retracted ? [u - 9, SW - 24] : [u - 3.4, SW - 14.25];
  seg(rot, door, 3.0, 2.7, 3.35);
  const [rx, rz] = L(rot[0], rot[1]);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.2, 3.4, 16), mat); col.position.set(rx, 1.7, rz); col.castShadow = true; g.add(col);
  const [dx, dz] = L(door[0], door[1]);
  const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3.3, 0.4), mat); leg.position.set(dx, 1.65, dz); g.add(leg);
  for (const s of [-0.8, 0.8]) { const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.4, 12).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x111111 })); wh.position.set(dx + s, 0.45, dz); g.add(wh); }
  root.add(g);
}

function buildTug() {
  const g = new THREE.Group();
  const y = new THREE.MeshStandardMaterial({ color: 0xf2c200, roughness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.1, 5.2), y); body.position.y = 0.95; g.add(body);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.9, 1.3), new THREE.MeshStandardMaterial({ color: 0x223344, metalness: 0.7, roughness: 0.15 })); cab.position.set(0.5, 1.9, 1.2); g.add(cab);
  for (const [x, z] of [[-1.2, -1.7], [1.2, -1.7], [-1.2, 1.7], [1.2, 1.7]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.45, 16).rotateZ(Math.PI / 2), dark); w.position.set(x, 0.55, z); g.add(w); }
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 3.6), dark); bar.position.set(0, 0.6, -4.2); g.add(bar);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffa000 })); beacon.position.set(0.5, 2.42, 1.2); g.add(beacon);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// tyre smoke on touchdown
const smoke = [];
let smokeMat = null;
function spawnTyreSmoke(k) {
  if (!smokeMat) {
    const c = document.createElement('canvas'); c.width = c.height = 128; const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64); g.addColorStop(0, 'rgba(235,235,235,0.9)'); g.addColorStop(0.5, 'rgba(210,210,210,0.35)'); g.addColorStop(1, 'rgba(200,200,200,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    smokeMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
  }
  player.root.updateMatrixWorld();
  for (const sx of [-3.8, 3.8]) for (let i = 0; i < 7; i++) {
    const sp = new THREE.Sprite(smokeMat.clone());
    sp.position.copy(player.root.localToWorld(new THREE.Vector3(sx + (Math.random() - 0.5) * 0.8, -3.5, 1.3 + i * 0.8)));
    sp.userData = { age: 0, life: 2.2 + Math.random() * 1.2, v: new THREE.Vector3((Math.random() - 0.5) * 2, 0.6 + Math.random() * 0.8, (Math.random() - 0.5) * 2).add(fm.vel.clone().multiplyScalar(0.12)), k };
    sp.scale.setScalar(1.2); scene.add(sp); smoke.push(sp);
  }
}
function updateSmoke(dt) {
  for (let i = smoke.length - 1; i >= 0; i--) {
    const sp = smoke[i], u = sp.userData;
    u.age += dt; sp.position.addScaledVector(u.v, dt); u.v.multiplyScalar(Math.exp(-dt * 0.8));
    const t = u.age / u.life;
    sp.scale.setScalar((1.5 + t * 9) * u.k); sp.material.opacity = (1 - t) * 0.55 * u.k;
    if (t >= 1) { scene.remove(sp); sp.material.dispose(); smoke.splice(i, 1); }
  }
}

function buildStars() {
  const n = 4000, p = new Float32Array(n * 3), r = rng(4);
  for (let i = 0; i < n; i++) {
    const t = r() * Math.PI * 2, z = r() * 0.95 + 0.05, s = Math.sqrt(1 - z * z);
    p.set([Math.cos(t) * s * 300000, z * 300000, Math.sin(t) * s * 300000], i * 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const s = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }));
  s.frustumCulled = false; return s;
}

const airports = {}; // id -> built airport
let farGround = null, waterMats = [];
// one baked prototype per livery; parked aircraft are merged per material (few draw calls)
const PROTOS = {};
function proto(liv) {
  if (PROTOS[liv]) return PROTOS[liv];
  const ac = createAircraft(LIVERIES[liv]);
  ac.update({ gear: 1, comp: [0.17, 0.17, 0.17], flapPos: 0, n1: [0, 0], lights: { nav: false } }, 0, 0);
  return (PROTOS[liv] = bakeStatic(ac.root));
}
function placeParked(root, list) { // list: [{liv, x, z, rot}]
  const buckets = new Map();
  for (const it of list) {
    const P = proto(it.liv);
    const m = new THREE.Matrix4().makeRotationY(it.rot).setPosition(it.x, 3.68, it.z);
    for (const mesh of P.children) {
      const g = mesh.geometry.clone().applyMatrix4(m);
      if (!buckets.has(mesh.material)) buckets.set(mesh.material, []);
      buckets.get(mesh.material).push(g);
    }
  }
  for (const [mat, arr] of buckets) {
    const mesh = new THREE.Mesh(mergeGeometries(arr), mat);
    mesh.castShadow = true; mesh.receiveShadow = true; root.add(mesh);
  }
}
function standPose(LY, s) {
  const [fu, fw] = s.fwd || [0, -1];
  return { u: s.u, w: s.w ?? LY.standW, fu, fw };
}
function choosePlayerStand(LY) {
  if (!LY.osm) return 4;
  const c = LY.t3c;
  let best = 0, bd = Infinity;
  LY.stands.forEach((s, i) => { if (!s.bridge) return; const d = Math.hypot(s.u - c[0], s.w - c[1]); if (d < bd) { bd = d; best = i; } });
  return best;
}
function populateAirport(apData, LY, isDep) {
  const q = MOB ? 1 : +settings.quality;
  const r = rng(Math.abs(apData.x | 0) + 77);
  const others = Object.keys(LIVERIES).filter((k) => k !== settings.livery);
  if (isDep) playerStand = choosePlayerStand(LY);
  const pStand = isDep ? playerStand : -1;
  const parkedSet = new Set(), parkedLiv = {};
  const maxParked = [12, 22, 34, 46][q] || 34;
  LY.stands.forEach((s, i) => {
    if (i === pStand || parkedSet.size >= maxParked) return;
    const p = LY.osm ? (s.bridge ? 0.72 : 0.3) : (LY.detailed ? 0.65 : 0.55);
    if (r() < p) { parkedSet.add(i); parkedLiv[i] = others[Math.floor(r() * others.length)]; }
  });
  const A = buildAirport(scene, TEX, q, apData, LY, { playerStand: pStand, parkedSet });
  const list = [];
  LY.stands.forEach((s, i) => {
    if (!LY.osm) jetbridge(A.root, s.u, i === pStand, LY.standW);
    if (!parkedSet.has(i)) return;
    const P = standPose(LY, s);
    const [x, z] = L(P.u, P.w);
    list.push({ liv: parkedLiv[i], x, z, rot: Math.atan2(-P.fu, -P.fw) + Math.PI / 2 });
  });
  if (LY.detailed && !LY.osm) for (const [u, w, rot] of [[-1350, 560, -Math.PI / 2], [-1050, 520, -Math.PI / 2]]) { const [x, z] = L(u, w); list.push({ liv: others[Math.floor(r() * others.length)], x, z, rot }); }
  placeParked(A.root, list);
  return A;
}

function buildWorld() {
  const q = MOB ? 1 : +settings.quality;
  buildTerrain(scene, TEX, q);
  nile = buildNile(scene);
  city = buildCity(scene, q);
  buildPyramids(scene, TEX);
  farGround = buildFarGround(scene, TEX);
  clouds = buildClouds(scene, +settings.weather);
  stars = buildStars(); scene.add(stars);
  // airports: Cairo (always, detailed) + departure + arrival
  const ids = new Set(['HECA', settings.dep, settings.arr]);
  for (const id of ids) {
    const apData = airportById(id);
    const LY = OSM[id] ? osmLayout(OSM[id]) : apData.detailed ? CAIRO_LAYOUT : genericLayout(apData);
    if (!apData.detailed) {
      buildPatch(scene, apData, TEX, q);
      buildSea(scene, apData);
      const town = buildTown(scene, apData, q, city.uni);
    }
    airports[id] = populateAirport(apData, LY, id === settings.dep);
  }
  PATCHES.forEach((p, i) => { if (i < 6) farGround.holes[i].set(p.x, p.z, p.r, 0); });
  player = createAircraft(LIVERIES[settings.livery] || LIVERIES.egair, { player: true });
  scene.add(player.root);
  cockpit = buildCockpit(fuselageSection);
  cockpit.group.visible = false;
  {
    const ck = cockpit;
    loadFlightdeck('assets/cockpit/', { castShadow: !MOB, anisotropy: MOB ? 2 : 8, lowTex: MOB })
      .then((d) => { ck.useDeck(d); ck.eye = FD_EYE; })
      .catch((e) => console.warn('flight deck model not loaded, using built-in cockpit', e));
  }
  player.model.add(cockpit.group);
  tug = buildTug(); tug.visible = false; player.model.add(tug);
  world = true;
}

// ---------------- time of day (real sun position) ----------------
let night = 0, timeCat = '', simClockStart = Date.now(), simElapsed = 0;
const simNow = () => new Date(simClockStart + simElapsed * 1000);
function timeCategory() {
  if (settings.time !== 'real') return { cat: settings.time, sun: null };
  const g = worldToGeo(fm.pos.x, fm.pos.z);
  const sp = sunPosition(simNow(), g.lat, g.lon);
  const cat = sp.el > 9 ? 'day' : sp.el > -5 ? 'sunset' : 'night';
  return { cat, sun: sp };
}
function applyTime(force) {
  const { cat: t, sun: sp } = timeCategory();
  const changed = t !== timeCat;
  timeCat = t;
  const h = t === 'night' ? HDR.day : HDR[t] || HDR.day;
  if (changed || force) {
    scene.background = h.tex; scene.environment = h.env;
    if (t === 'night') {
      night = 1;
      scene.background = new THREE.Color(0x02040a);
      scene.environmentIntensity = 0.06;
      sun.color.setHex(0x9db4ff); sun.intensity = 0.12;
      scene.fog = new THREE.FogExp2(0x05070c, 0.000032); scene.fog.base = 0.000032;
      bloom.strength = 0.85; bloom.threshold = 0.6; bloom.radius = 0.55;
      renderer.toneMappingExposure = 1.15;
      stars.visible = true; hemi.intensity = 0.05;
    } else {
      night = 0;
      scene.environmentIntensity = 1.0; scene.backgroundIntensity = 1.0;
      sun.color.setHex(t === 'sunset' ? 0xffc89a : 0xfff2e0);
      sun.intensity = t === 'sunset' ? 2.6 : 3.4;
      const fc = h.horizon.clone(); fc.multiplyScalar(t === 'sunset' ? 0.9 : 0.95);
      const hsl = {}; fc.getHSL(hsl); fc.setHSL(hsl.h, hsl.s * 0.8, Math.min(0.85, hsl.l));
      scene.fog = new THREE.FogExp2(fc, settings.weather === '2' ? 0.00005 : 0.000027); scene.fog.base = scene.fog.density;
      bloom.strength = 0.22; bloom.threshold = 0.95; bloom.radius = 0.4;
      renderer.toneMappingExposure = t === 'sunset' ? 1.0 : 0.92;
      stars.visible = false; hemi.intensity = 0;
    }
    if (settings.weather === '2' && t !== 'night') { sun.intensity *= 0.55; scene.environmentIntensity = 0.8; }
    for (const A of Object.values(airports)) A.setNight(night);
    city.uni.night.value = night;
    clouds.visible = +settings.weather > 0;
    clouds.traverse((o) => { if (o.material) o.material.color.setHex(night ? 0x222833 : t === 'sunset' ? 0xffe2c8 : 0xffffff); });
  }
  // sun direction: real azimuth/elevation when live, HDR sun otherwise; rotate the sky so its sun matches
  if (sp && t !== 'night') {
    const el = Math.max(sp.el, 4) * DEG, az = sp.az * DEG;
    sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
    const hdrAz = Math.atan2(h.dir.x, -h.dir.z);
    const rot = hdrAz - az;
    scene.backgroundRotation.set(0, rot, 0); scene.environmentRotation.set(0, rot, 0);
  } else if (t === 'night') { sunDir.set(-0.3, 0.8, 0.4).normalize(); }
  else { sunDir.copy(h.dir); if (sunDir.y < 0.12) sunDir.y = 0.12; sunDir.normalize(); scene.backgroundRotation.set(0, 0, 0); scene.environmentRotation.set(0, 0, 0); }
}

// ---------------- scenarios / flight plan ----------------
let guideSteps = null, plan = null, depAp = null, arrAp = null;
function ilsFor(id) {
  const A = airports[id], rw = A.runways[0];
  const p = A.toWorld(rw.u0, rw.w);
  return { thr: { x: p.x, z: p.z }, hdg: A.ap.hdg, y: A.ap.y, name: `ILS ${rw.name[0]} ${id}`, id };
}
function buildRoute() {
  const D = airports[settings.dep], Aa = airports[settings.arr];
  const dr = D.runways[0];
  const ils = ilsFor(settings.arr);
  const wps = [];
  const out = D.toWorld(dr.u1 + 9000, dr.w); wps.push({ ...out, name: settings.dep + ' DEP' });
  const h = ils.hdg * DEG;
  const iff = { x: ils.thr.x - Math.sin(h) * 30000, z: ils.thr.z + Math.cos(h) * 30000 };
  // great-circle-ish intermediate points (straight in the projection)
  const n = Math.max(0, Math.floor(Math.hypot(iff.x - out.x, iff.z - out.z) / 150000));
  for (let i = 1; i <= n; i++) { const t = i / (n + 1); wps.push({ x: out.x + (iff.x - out.x) * t, z: out.z + (iff.z - out.z) * t, name: 'WP' + i }); }
  wps.push({ ...iff, name: 'IF' });
  const faf = { x: ils.thr.x - Math.sin(h) * 12000, z: ils.thr.z + Math.cos(h) * 12000, name: 'FAF' };
  wps.push(faf);
  return { wps, dest: ils.thr, destElevFt: Aa.ap.elev, cruiseFt: plan.cruiseFt, destId: settings.arr };
}

function startScenario(name) {
  const f = fm;
  Object.assign(f, new FlightModel());
  depAp = airports[settings.dep]; arrAp = airports[settings.arr];
  plan = planFlight(depAp.ap, arrAp.ap);
  f.fuel = plan.fuel;
  f.ils = ilsFor(settings.arr);
  const wv = +settings.wind;
  if (wv) {
    const from = (arrAp.ap.hdg + (wv === 1 ? -10 : 25) + 360) % 360, spd = (wv === 1 ? 8 : 16) / KT;
    f.wind.set(-Math.sin(from * DEG) * spd, 0, Math.cos(from * DEG) * spd);
    f.turbulence = wv === 2 ? 1.6 : 0.3;
  }
  guideSteps = null;
  rmap.reset();
  simElapsed = 0; simClockStart = Date.now(); simRate = 1;
  const D = depAp, dHdg = D.ap.hdg;
  if (name === 'gate') {
    const s = D.LY.stands[playerStand];
    const P = standPose(D.LY, s);
    const p = D.toWorld(P.u, P.w);
    f.placeOnGround(p.x, p.z, (dHdg + Math.atan2(P.fw, P.fu) * RAD + 720) % 360);
    f.parkBrake = true; f.apu.on = true; f.apu.n = 100;
    f.lights = { nav: true, beacon: false, strobe: false, landing: false, taxi: false };
    f.flapIdx = 0; f.ctl.throttle = 0;
    setCamera('chase'); camState.az = 35 * DEG; camState.el = 14 * DEG; camState.dist = 75;
    const rw = D.runways[0].name[0];
    guideSteps = [
      { t: 'Beacon & nav lights: Shift + L', ok: () => f.lights.beacon },
      { t: 'Release parking brake: P', ok: () => !f.parkBrake },
      { t: 'Start pushback: B (steer Q / E)', ok: () => f.pushback },
      { t: 'Start engines during pushback: I', ok: () => f.engines.every((e) => e.running) },
      { t: 'Stop the tug: B, then set parking brake P', ok: () => !f.pushback && f.engines.every((e) => e.running) },
      { t: 'Flaps 2: press ] twice', ok: () => f.flapIdx >= 2 },
      { t: 'Arm spoilers: /', ok: () => f.spoilerArmed },
      { t: `Release brake P, ~25% thrust (R), taxi to runway ${rw}`, ok: () => f.groundSpeed > 3 },
      { t: 'On the runway: L lights, F4 take-off thrust', ok: () => f.ctl.throttle > 0.9 },
      { t: 'At 145 kt rotate gently: ↓', ok: () => !f.onGround && f.radioAltFt > 30 },
      { t: `Engage autopilot Z — it will fly you to ${settings.arr}`, ok: () => f.ap.on },
      { t: 'Use Y to speed up time during cruise. Enjoy the flight!', ok: () => simRate > 1 || f.vnavPhase === 'CRZ' },
    ];
  } else if (name === 'runway') {
    const rw = D.runways[0];
    const p = D.toWorld(rw.u0 + 25, rw.w);
    f.placeOnGround(p.x, p.z, dHdg);
    f.startEnginesInstant(); f.parkBrake = false; f.flapIdx = 2; f.flapPos = 0.45; f.spoilerArmed = true;
    f.lights = { nav: true, beacon: true, strobe: true, landing: true, taxi: true };
    setCamera('chase'); camState.az = 20 * DEG; camState.el = 8 * DEG; camState.dist = 55;
    guideSteps = [
      { t: 'Take-off thrust: F4 (or hold R)', ok: () => f.ctl.throttle > 0.9 },
      { t: 'At 145 kt rotate gently with ↓ to ~15°', ok: () => !f.onGround && f.radioAltFt > 30 },
      { t: `Engage autopilot Z — managed flight to ${settings.arr}`, ok: () => f.ap.on },
      { t: 'Speed up the cruise with Y', ok: () => simRate > 1 || f.vnavPhase === 'CRZ' },
    ];
  } else if (name === 'approach') {
    const dist = 15000, il = f.ils, h = il.hdg * DEG;
    const x = il.thr.x - Math.sin(h) * dist, z = il.thr.z + Math.cos(h) * dist;
    const alt = il.y + Math.tan(3 * DEG) * (dist + 300) + 4.8;
    f.placeInAir(x, alt, z, il.hdg, 72, -3, 1.5);
    f.flapIdx = 3; f.flapPos = 0.65; f.gearHandle = true; f.gear = 1; f.spoilerArmed = true;
    f.ctl.throttle = 0.42; f.athrDemand = 0.42;
    for (const e of f.engines) e.n1 = 52;
    f.lights = { nav: true, beacon: true, strobe: true, landing: true, taxi: false };
    f.ap = { on: true, athr: true, mode: 'APPR', hdg: il.hdg, alt: 3000, spd: 140, vs: 0, autoland: true, managed: true, gsCap: true };
    setCamera('cockpit');
    guideSteps = [
      { t: 'Autopilot is flying the ILS with AUTOLAND — flaps FULL: ]', ok: () => f.flapIdx === 4 },
      { t: 'Watch the flare and touchdown (or take over with the stick)', ok: () => f.onGround },
      { t: 'Autobrake is stopping the aircraft — T + R for reverse', ok: () => f.onGround && f.groundSpeed < 15 },
    ];
  }
  f.setRoute(buildRoute());
  if (name === 'approach') f.fms.wp = f.fms.wps.length - 1;
  camState.smoothHdg = f.euler.hdg * DEG;
  f.ap.hdg = f.ap.hdg || Math.round(f.euler.hdg);
  f.ap.alt = f.ap.alt || plan.cruiseFt;
  renderGuide();
  $('crash').classList.add('hidden');
  accum = 0;
  touchdownShown = 0;
  applyTime(true);
}

// ---------------- الكاميرات ----------------
const CAMS = ['cockpit', 'chase', 'tower', 'wing', 'flyby', 'cabin'];
const CAM_NAMES = { cockpit: 'Cockpit', chase: 'Chase', tower: 'Tower', wing: 'Wing', flyby: 'Fly-by', cabin: 'Cabin window' };
const camState = { mode: 'chase', az: Math.PI, el: 10 * DEG, dist: 60, lookYaw: 0, lookPitch: -8 * DEG, fov: 60, flyPos: new THREE.Vector3(), smoothQ: new THREE.Quaternion(), smoothHdg: 0 };
function setCamera(m) {
  camState.mode = m;
  $('camName').textContent = '📷 ' + CAM_NAMES[m];
  if (m === 'cockpit') { camState.lookYaw = 0; camState.lookPitch = -9 * DEG; camState.fov = 62; }
  else camState.fov = 55;
  if (m === 'flyby') placeFlyby();
  $('cabinMask').classList.toggle('on', m === 'cabin');
  document.body.classList.toggle('cockpit', m === 'cockpit');
}
function placeFlyby() {
  const fwd = fm.vel.clone(); if (fwd.length() < 5) fwd.set(Math.sin(fm.euler.hdg * DEG), 0, -Math.cos(fm.euler.hdg * DEG)).multiplyScalar(20);
  const side = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize().multiplyScalar(25 + Math.random() * 20);
  camState.flyPos.copy(fm.pos).addScaledVector(fwd, 6).add(side);
  const gh = getHeight(camState.flyPos.x, camState.flyPos.z);
  camState.flyPos.y = Math.max(fm.pos.y + (Math.random() - 0.3) * 10, gh + 1.8);
}

const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();
function updateCamera(dt) {
  const m = camState.mode;
  const inside = m === 'cockpit';
  cockpit.group.visible = inside;
  player.model.children.forEach((c) => { if (c !== cockpit.group && c !== tug) c.visible = !inside; });
  // إبقاء العجلات الرئيسية ظاهرة حسب حالتها
  if (!inside) { const g = fm.gear > 0.02; player.gear.mainR.leg.visible = player.gear.mainL.leg.visible = player.gear.nose.leg.visible = g; }
  camera.near = inside || m === 'cabin' ? 0.05 : 0.5;
  if (m === 'cockpit') {
    const q = player.root.quaternion;
    camera.position.copy(cockpit.eye || EYE).applyQuaternion(q).add(player.root.position);
    // حركة الرأس مع التسارع والاهتزاز على الأرض والمطبات
    const acc = fm.vel.clone().sub(camState.prevVel || fm.vel).multiplyScalar(1 / Math.max(dt, 0.001));
    camState.prevVel = fm.vel.clone();
    const accB = acc.applyQuaternion(q.clone().invert());
    camState.head = camState.head || new THREE.Vector3();
    camState.head.lerp(new THREE.Vector3(clamp(-accB.x * 0.004, -0.04, 0.04), clamp(-accB.y * 0.003, -0.04, 0.04), clamp(-accB.z * 0.006, -0.06, 0.06)), Math.min(1, dt * 3));
    camera.position.add(camState.head.clone().applyQuaternion(q));
    if (camState.shake > 0.01) { camera.position.y += (Math.random() - 0.5) * camState.shake * 0.05; camera.position.x += (Math.random() - 0.5) * camState.shake * 0.02; camState.shake *= Math.exp(-dt * 4); }
    if (fm.onGround && fm.groundSpeed > 2) camera.position.y += (Math.sin(performance.now() * 0.05) + Math.sin(performance.now() * 0.031)) * Math.min(fm.groundSpeed / 60, 1) * 0.006;
    tmpE.set(camState.lookPitch, camState.lookYaw, 0, 'YXZ');
    camera.quaternion.copy(q).multiply(tmpQ.setFromEuler(tmpE));
  } else if (m === 'cabin') {
    const q = player.root.quaternion;
    camera.position.set(1.55, 0.45, 1.0).applyQuaternion(q).add(player.root.position);
    tmpE.set(-0.15 + camState.lookPitch * 0.3, -Math.PI / 2 + 0.45 + camState.lookYaw * 0.3, 0, 'YXZ');
    camera.quaternion.copy(q).multiply(tmpQ.setFromEuler(tmpE));
  } else if (m === 'wing') {
    const q = player.root.quaternion;
    camera.position.set(-2.4, 2.4, 5).applyQuaternion(q).add(player.root.position);
    tmpE.set(-0.22 + camState.lookPitch * 0.5, -2.1 + camState.lookYaw * 0.5, 0, 'YXZ');
    camera.quaternion.copy(q).multiply(tmpQ.setFromEuler(tmpE));
  } else if (m === 'chase') {
    // تتبع الاتجاه بنعومة
    const hdg = fm.euler.hdg * DEG;
    let d = hdg - camState.smoothHdg; d = Math.atan2(Math.sin(d), Math.cos(d));
    camState.smoothHdg += d * Math.min(1, dt * 1.8);
    const a = camState.az - camState.smoothHdg;
    const off = new THREE.Vector3(Math.sin(a) * Math.cos(camState.el), Math.sin(camState.el), Math.cos(a) * Math.cos(camState.el)).multiplyScalar(camState.dist);
    const tgt = player.root.position.clone().add(new THREE.Vector3(0, 2, 0));
    camera.position.copy(tgt).add(off);
    const gh = getHeight(camera.position.x, camera.position.z) + 1.2;
    if (camera.position.y < gh) camera.position.y = gh;
    camera.up.set(0, 1, 0);
    camera.lookAt(tgt);
  } else if (m === 'tower') {
    camera.position.copy(nearestAirport().towerTop());
    camera.up.set(0, 1, 0);
    camera.lookAt(player.root.position);
    const dist = camera.position.distanceTo(player.root.position);
    camState.fov = clamp(2 * Math.atan(60 / dist) * RAD, 1.5, 60);
  } else if (m === 'flyby') {
    if (camState.flyPos.distanceTo(fm.pos) > 900) placeFlyby();
    camera.position.copy(camState.flyPos);
    camera.up.set(0, 1, 0);
    camera.lookAt(player.root.position);
    const dist = camera.position.distanceTo(player.root.position);
    camState.fov = clamp(2 * Math.atan(45 / dist) * RAD, 4, 60);
  }
  camera.fov = lerp(camera.fov, camState.fov, Math.min(1, dt * 6));
  camera.updateProjectionMatrix();
}

// ---------------- الإدخال ----------------
const keys = new Set();
const input = { pitch: 0, roll: 0, yaw: 0 };
let hudOn = true, ndRange = 10, paused = true, running = false;
const sound = new SoundEngine();

function showMsg(t, dur = 2.5, color = '#fff') {
  const m = $('msg'); m.textContent = t; m.style.color = color; m.style.opacity = 1;
  clearTimeout(showMsg.tm); showMsg.tm = setTimeout(() => (m.style.opacity = 0), dur * 1000);
}

window.addEventListener('keydown', (e) => {
  if (!running) return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'F1', 'F2', 'F3', 'F4', 'Slash', 'Quote', 'Tab'].includes(e.code)) e.preventDefault();
  sound.resume();
  if (e.repeat && !['Comma', 'Period', 'Semicolon', 'Quote', 'Minus', 'Equal'].includes(e.code)) { keys.add(e.code); return; }
  keys.add(e.code);
  const f = fm;
  switch (e.code) {
    case 'Escape': togglePause(); break;
    case 'KeyH': $('help').classList.toggle('hidden'); break;
    case 'KeyC': setCamera(CAMS[(CAMS.indexOf(camState.mode) + 1) % CAMS.length]); break;
    case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': case 'Digit5': case 'Digit6': setCamera(CAMS[+e.code.slice(5) - 1]); break;
    case 'KeyG':
      if (!f.gearHandle || !f.onGround) { f.gearHandle = !f.gearHandle; showMsg(f.gearHandle ? 'GEAR DOWN ▼' : 'GEAR UP ▲'); sound.chime(600); }
      break;
    case 'BracketRight': if (f.flapIdx < 4) { f.flapIdx++; showMsg('FLAPS ' + FLAP_NAMES[f.flapIdx]); } break;
    case 'BracketLeft': if (f.flapIdx > 0) { f.flapIdx--; showMsg('FLAPS ' + FLAP_NAMES[f.flapIdx]); } break;
    case 'KeyP': f.parkBrake = !f.parkBrake; showMsg(f.parkBrake ? 'PARKING BRAKE SET' : 'PARKING BRAKE RELEASED'); break;
    case 'Slash':
      if (e.shiftKey || (!f.spoilerArmed && f.spoilerHandle === 0)) { f.spoilerArmed = true; f.spoilerHandle = 0; showMsg('SPOILERS ARMED'); }
      else if (f.spoilerArmed || f.spoilerHandle === 0) { f.spoilerArmed = false; f.spoilerHandle = 1; showMsg('SPEED BRAKES EXTENDED'); }
      else { f.spoilerHandle = 0; showMsg('SPEED BRAKES RETRACTED'); }
      break;
    case 'KeyT':
      if (f.onGround) { f.reverse = !f.reverse; f.ctl.throttle = 0; showMsg(f.reverse ? 'REVERSE THRUST — use R' : 'REVERSE STOWED'); }
      break;
    case 'KeyI': { const r = f.toggleEngineStart(); showMsg(r === 'off' ? 'ENGINES SHUT DOWN' : 'ENGINE START... (APU → ENG 2 → ENG 1)'); break; }
    case 'KeyB':
      if (f.onGround && f.groundSpeed < 3) {
        f.pushback = !f.pushback;
        if (f.pushback) { f.parkBrake = false; showMsg('PUSHBACK — steer Q / E · tug speed R / F'); sound.say('Pushback approved'); }
        else showMsg('PUSHBACK COMPLETE');
      }
      break;
    case 'KeyL':
      if (e.shiftKey) { const on = !f.lights.beacon; f.lights.nav = true; f.lights.beacon = on; f.lights.strobe = on && !f.onGround ? true : on; showMsg(on ? 'BEACON + STROBES ON' : 'BEACON + STROBES OFF'); }
      else { const on = !f.lights.landing; f.lights.landing = on; f.lights.taxi = on; showMsg(on ? 'LANDING LIGHTS ON' : 'LANDING LIGHTS OFF'); }
      break;
    case 'KeyZ':
      if (f.onGround) { showMsg('Autopilot can be engaged once airborne', 2, '#ffb000'); break; }
      f.ap.on = !f.ap.on;
      if (f.ap.on && f.fms) {
        if (f.ap.mode !== 'APPR') f.ap.mode = 'NAV';
        f.ap.managed = true; f.ap.autoland = true; f.ap.athr = true; f.athrDemand = f.thrustDemand; f.ap.gsCap = f.ap.gsCap || false;
        sound.chime(1000); showMsg(`AP1 + A/THR — MANAGED: NAV to ${settings.arr} · AUTOLAND`, 3, '#5dff8a');
      } else if (f.ap.on) { f.ap.mode = 'HDG'; f.ap.hdg = Math.round(f.euler.hdg); f.ap.alt = Math.round(f.altMSLft / 100) * 100; sound.chime(1000); showMsg('AP1 ON (HDG / ALT)', 2, '#5dff8a'); }
      else { f.ap.managed = false; sound.chime(500, 3); showMsg('AUTOPILOT DISCONNECTED', 2, '#ffb000'); }
      break;
    case 'KeyX':
      f.ap.athr = !f.ap.athr;
      if (f.ap.athr) { f.ap.spd = Math.max(140, Math.round(f.ias * KT)); f.athrDemand = f.ctl.throttle; showMsg('A/THR ON'); } else { f.ctl.throttle = f.thrustDemand; showMsg('A/THR OFF', 2, '#ffb000'); }
      break;
    case 'KeyN':
      if (f.onGround) break;
      f.ap.on = true; f.ap.mode = 'APPR'; f.ap.holdY = f.pos.y; f.ap.gsCap = false; f.ap.autoland = true; f.ap.managed = true; f.ap.athr = true;
      showMsg(`APPR — ${f.ils.name} armed`, 2.5, '#ff7cff'); sound.chime(1000);
      break;
    case 'KeyV':
      if (f.onGround) break;
      f.ap.on = true; f.ap.managed = false; f.ap.mode = 'HDG'; f.ap.hdg = Math.round(f.euler.hdg); f.ap.alt = Math.round(f.altMSLft / 100) * 100;
      showMsg('AP1 basic modes: HDG / ALT HOLD', 2, '#5dff8a'); sound.chime(1000);
      break;
    case 'KeyY': {
      const rates = [1, 2, 4, 8, 16];
      let i = (rates.indexOf(simRate) + 1) % rates.length;
      if (f.onGround || f.radioAltFt < 2500) i = Math.min(i, 1);
      simRate = rates[i];
      showMsg(`SIM RATE ×${simRate}`, 1.5, '#ffd36b');
      break;
    }
    case 'Comma': f.ap.hdg = (f.ap.hdg + 359) % 360; break;
    case 'Period': f.ap.hdg = (f.ap.hdg + 1) % 360; break;
    case 'Semicolon': f.ap.alt = Math.max(1000, f.ap.alt - 100); break;
    case 'Quote': f.ap.alt = Math.min(39000, f.ap.alt + 100); break;
    case 'Minus': f.ap.spd = Math.max(120, f.ap.spd - 2); break;
    case 'Equal': f.ap.spd = Math.min(340, f.ap.spd + 2); break;
    case 'F1': f.ctl.throttle = 0; break;
    case 'F4': if (!f.reverse) f.ctl.throttle = 1; break;
    case 'F2': f.ctl.throttle = Math.max(0, f.ctl.throttle - 0.1); break;
    case 'F3': f.ctl.throttle = Math.min(1, f.ctl.throttle + 0.1); break;
    case 'KeyM': ndRange = { 5: 10, 10: 20, 20: 40, 40: 80, 80: 5 }[ndRange]; showMsg('ND RANGE ' + ndRange + ' NM'); break;
    case 'KeyU': hudOn = !hudOn; break;
    case 'KeyK': toggleRouteMap(); break;
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

// الماوس
let drag = null;
canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); sound.resume(); });
canvas.addEventListener('pointerup', () => (drag = null));
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag = { x: e.clientX, y: e.clientY };
  if (['cockpit', 'cabin', 'wing'].includes(camState.mode)) {
    camState.lookYaw = clamp(camState.lookYaw - dx * 0.004, -2.6, 2.6);
    camState.lookPitch = clamp(camState.lookPitch - dy * 0.004, -1.2, 1.2);
  } else { camState.az -= dx * 0.006; camState.el = clamp(camState.el + dy * 0.004, -0.15, 1.45); }
});
canvas.addEventListener('dblclick', () => { camState.lookYaw = 0; camState.lookPitch = -9 * DEG; });
canvas.addEventListener('wheel', (e) => {
  if (camState.mode === 'chase') camState.dist = clamp(camState.dist * (e.deltaY > 0 ? 1.1 : 0.9), 22, 600);
  else if (['cockpit', 'cabin', 'wing'].includes(camState.mode)) camState.fov = clamp(camState.fov * (e.deltaY > 0 ? 1.06 : 0.94), 25, 90);
}, { passive: true });

// ---------------- Touch / mobile UI ----------------
const ICONS = {
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
  cam: '<rect x="3" y="6" width="13" height="12" rx="3"/><path d="M16 10l5-3v10l-5-3"/>',
  gauge: '<path d="M4 17a8 8 0 1 1 16 0"/><path d="M12 17l4-5"/><circle cx="12" cy="17" r="1.4"/>',
  ff: '<path d="M4 6l7 6-7 6zM13 6l7 6-7 6z"/>',
  full: '<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.6 2.6 0 1 1 3.6 2.4c-.7.3-1.1.9-1.1 1.6v.5"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>',
  brake: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.2"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2"/>',
  gear: '<path d="M12 3v7"/><circle cx="12" cy="15.5" r="5"/><circle cx="12" cy="15.5" r="1.8"/>',
  minus: '<path d="M5 12h14"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  ap: '<path d="M12 3l2.2 6.2H21l-5.4 4 2 6.3L12 15.6 6.4 19.5l2-6.3L3 9.2h6.8z"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  fan: '<circle cx="12" cy="12" r="9"/><path d="M12 12c0-4 2-6 4-5s0 4-4 5zM12 12c4 0 6 2 5 4s-4 0-5-4zM12 12c0 4-2 6-4 5s0-4 4-5zM12 12c-4 0-6-2-5-4s4 0 5 4z"/>',
  truck: '<path d="M3 15V8h10v7M13 11h4l3 3v1h-7"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
  park: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M10 17V7h3a3 3 0 0 1 0 6h-3"/>',
  spoiler: '<path d="M3 16h18"/><path d="M6 16l4-7M11 16l4-7M16 16l3-5"/>',
  rev: '<path d="M20 12H5M10 6l-6 6 6 6"/><path d="M20 7v10"/>',
  beacon: '<path d="M8 17h8M9 17V11a3 3 0 0 1 6 0v6"/><path d="M12 3v2M4.5 6l1.5 1.5M19.5 6 18 7.5M3 12h2M19 12h2"/>',
  light: '<path d="M14 6c-4 0-6 3-6 6s2 6 6 6z"/><path d="M17 8h4M17 12h4M17 16h4"/>',
  ils: '<path d="M12 21V9"/><path d="M5 21l5-12M19 21l-5-12"/><path d="M9 4h6"/>',
  athr: '<path d="M7 20V9M12 20V5M17 20v-8"/><circle cx="7" cy="9" r="1.6"/><circle cx="12" cy="5" r="1.6"/><circle cx="17" cy="12" r="1.6"/>',
  hdg: '<circle cx="12" cy="12" r="9"/><path d="M12 6l3 7h-6z"/>',
  radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6-6"/>',
  map: '<path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
};
const svgIcon = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[n] || ''}</svg>`;
let touchStick = null, thrDrag = false, glassOn = true, guideOn = true;
function sendKey(code, type = 'keydown', shift = false) { window.dispatchEvent(new KeyboardEvent(type, { code, shiftKey: shift })); }
function goLandscape() {
  if (!IS_TOUCH) return;
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  const lock = () => { try { screen.orientation?.lock?.('landscape').catch(() => {}); } catch {} };
  if (req && !document.fullscreenElement && !document.webkitFullscreenElement) {
    try { const r = req.call(el, { navigationUI: 'hide' }); if (r?.then) r.then(lock, () => {}); else lock(); } catch {}
  } else lock();
}
function setupTouch() {
  if (!IS_TOUCH) return;
  document.body.classList.add('touch');
  $('touch').classList.remove('hidden');
  for (const b of document.querySelectorAll('#touch [data-ic]')) b.insertAdjacentHTML('afterbegin', svgIcon(b.dataset.ic));
  // stick
  const zone = $('stickZone'), knob = $('stickKnob');
  const stickAt = (e) => {
    const r = zone.getBoundingClientRect(), R = r.width / 2;
    let x = (e.clientX - r.left - R) / (R * 0.78), y = (e.clientY - r.top - R) / (R * 0.78);
    const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    touchStick = { x: Math.sign(x) * x * x * 0.35 + x * 0.65, y: Math.sign(y) * y * y * 0.35 + y * 0.65 };
    knob.style.transform = `translate(${x * R * 0.62}px, ${y * R * 0.62}px)`;
  };
  zone.addEventListener('pointerdown', (e) => { zone.setPointerCapture(e.pointerId); zone.classList.add('act'); sound.resume(); stickAt(e); });
  zone.addEventListener('pointermove', (e) => { if (zone.classList.contains('act')) stickAt(e); });
  const rel = () => { touchStick = null; zone.classList.remove('act'); knob.style.transform = ''; };
  zone.addEventListener('pointerup', rel); zone.addEventListener('pointercancel', rel);
  // throttle lever
  const tz = $('thrZone'), track = $('thrTrack');
  const thrAt = (e) => { const r = track.getBoundingClientRect(); const v = clamp(1 - (e.clientY - r.top) / r.height, 0, 1); fm.ctl.throttle = v < 0.03 ? 0 : v > 0.97 ? 1 : v; setThrUI(fm.ctl.throttle); };
  tz.addEventListener('pointerdown', (e) => { tz.setPointerCapture(e.pointerId); thrDrag = true; sound.resume(); thrAt(e); });
  tz.addEventListener('pointermove', (e) => { if (thrDrag) thrAt(e); });
  tz.addEventListener('pointerup', () => (thrDrag = false)); tz.addEventListener('pointercancel', () => (thrDrag = false));
  // buttons
  for (const b of document.querySelectorAll('#touch button')) {
    const { k, hold, rep, act } = b.dataset;
    if (k) b.addEventListener('pointerdown', (e) => { e.preventDefault(); sound.resume(); sendKey(k, 'keydown', !!b.dataset.shift); setTimeout(() => sendKey(k, 'keyup'), 60); if (navigator.vibrate) navigator.vibrate(8); });
    if (hold) {
      const up = () => { b.classList.remove('held'); sendKey(hold, 'keyup'); };
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('held'); sound.resume(); sendKey(hold); });
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
    }
    if (rep) {
      let tm = null, iv = null;
      const stop = () => { clearTimeout(tm); clearInterval(iv); };
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); sendKey(rep); tm = setTimeout(() => (iv = setInterval(() => sendKey(rep), 45)), 350); });
      b.addEventListener('pointerup', stop); b.addEventListener('pointercancel', stop); b.addEventListener('pointerleave', stop);
    }
    if (act) b.addEventListener('click', () => {
      if (act === 'sheet') $('sheet').classList.toggle('hidden');
      else if (act === 'guide') { guideOn = !guideOn; $('guide').classList.toggle('off', !guideOn); b.classList.toggle('on', guideOn); }
      else if (act === 'glass') { glassOn = !glassOn; $('glass').classList.toggle('off', !glassOn); b.classList.toggle('on', glassOn); }
      else if (act === 'fs') { if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document); else goLandscape(); }
      else if (act === 'help') $('help').classList.remove('hidden');
      else if (act === 'map') toggleRouteMap();
      else if (act === 'menu') togglePause(true);
    });
  }
  $('sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') $('sheet').classList.add('hidden'); });
  document.querySelector('[data-act="guide"]').classList.add('on');
  document.querySelector('[data-act="glass"]').classList.add('on');
  // pinch to zoom the camera
  const pts = new Map(); let pinch0 = 0;
  canvas.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, e); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); } });
  canvas.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e);
    if (pts.size === 2 && pinch0) {
      const [a, b] = [...pts.values()]; const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), r = pinch0 / d; pinch0 = d;
      if (camState.mode === 'chase') camState.dist = clamp(camState.dist * r, 22, 600);
      else camState.fov = clamp(camState.fov * r, 25, 90);
      drag = null;
    }
  });
  const pe = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch0 = 0; };
  canvas.addEventListener('pointerup', pe); canvas.addEventListener('pointercancel', pe);
}
function setThrUI(v, rev) {
  $('thrFill').style.height = v * 100 + '%';
  $('thrHandle').style.bottom = v * 100 + '%';
  $('thrHandle').classList.toggle('rev', !!rev);
  $('thrPct').textContent = (rev ? 'R' : '') + Math.round(v * 100);
}
function updateTouchHUD(s) {
  const f = fm;
  $('mIas').textContent = Math.round(s.ias);
  $('mAlt').textContent = Math.round(s.alt).toLocaleString('en');
  $('mVs').textContent = (s.vs > 0 ? '+' : '') + Math.round(s.vs / 10) * 10;
  $('mHdg').textContent = String(Math.round(s.hdg) % 360).padStart(3, '0');
  $('mFlp').textContent = FLAP_NAMES[f.flapIdx];
  $('mState').textContent = f.ap.on ? (f.ap.mode === 'NAV' ? 'AP ' + (f.vnavPhase || 'NAV') : 'AP ' + f.ap.mode) : f.pushback ? 'PUSHBACK' : f.onGround ? (f.parkBrake ? 'PARKED' : 'GROUND') : 'MANUAL';
  const thr = f.reverse ? f.ctl.throttle : f.ap.athr && !f.onGround ? f.thrustDemand : f.ctl.throttle;
  if (!thrDrag) setThrUI(thr, f.reverse);
  const t = (id, on, cls = 'on') => { const el = $(id); if (el) { el.classList.toggle(cls, !!on); } };
  t('qGear', f.gear > 0.98); t('qGear', f.gear > 0.02 && f.gear < 0.98, 'trans'); t('qAp', f.ap.on);
  t('sEng', f.engines.every((e) => e.running)); t('sPush', f.pushback); t('sPark', f.parkBrake); t('sSpl', f.spoilerArmed || f.spoilerHandle > 0);
  t('sRev', f.reverse); t('sBcn', f.lights.beacon); t('sLnd', f.lights.landing); t('sAppr', f.ap.on && f.ap.mode === 'APPR'); t('sAthr', f.ap.athr);
  $('aHdg').textContent = String(f.ap.hdg).padStart(3, '0'); $('aAlt').textContent = f.ap.alt; $('aSpd').textContent = Math.round(f.ap.spd);
}

function readInput(dt) {
  const k = (c) => keys.has(c);
  let tp = 0, tr = 0, ty = 0;
  if (k('ArrowDown') || k('KeyS')) tp += 1;
  if (k('ArrowUp') || k('KeyW')) tp -= 1;
  if (k('ArrowLeft') || k('KeyA')) tr -= 1;
  if (k('ArrowRight') || k('KeyD')) tr += 1;
  if (k('KeyQ')) ty -= 1;
  if (k('KeyE')) ty += 1;
  // يد التحكم
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) {
    if (!p) continue;
    const dz = (v) => (Math.abs(v) < 0.08 ? 0 : v);
    if (dz(p.axes[0]) || dz(p.axes[1])) { tr = dz(p.axes[0]); tp = dz(p.axes[1]); }
    if (p.axes.length > 2 && dz(p.axes[2])) ty = dz(p.axes[2]);
    if (p.buttons[7]?.value > 0.05) fm.ctl.throttle = Math.min(1, fm.ctl.throttle + p.buttons[7].value * dt * 0.5);
    if (p.buttons[6]?.value > 0.05) fm.ctl.throttle = Math.max(0, fm.ctl.throttle - p.buttons[6].value * dt * 0.5);
    fm.ctl.brake = p.buttons[0]?.pressed ? 1 : fm.ctl.brake;
  }
  if (touchStick) { tr = touchStick.x; tp = touchStick.y; }
  const rate = (cur, tgt) => approach(cur, tgt, tgt === 0 ? 4 : Math.sign(tgt) !== Math.sign(cur) && cur !== 0 ? 6 : 2.2, dt);
  input.pitch = rate(input.pitch, tp); input.roll = rate(input.roll, tr); input.yaw = rate(input.yaw, ty);
  fm.ctl.pitch = input.pitch; fm.ctl.roll = input.roll; fm.ctl.yaw = input.yaw;
  if (fm.pushback) fm.pushSteer = approach(fm.pushSteer, ty, 0.6, dt);
  fm.ctl.brake = k('Space') ? 1 : touchStick === null && !pads[0] ? 0 : fm.ctl.brake;
  if (fm.pushback) {
    if (k('KeyR')) fm.pushSpeed = Math.min(3.5, (fm.pushSpeed || 1.6) + dt * 1.0);
    if (k('KeyF')) fm.pushSpeed = Math.max(0.6, (fm.pushSpeed || 1.6) - dt * 1.0);
  } else if (k('KeyR') || k('PageUp')) {
    if (fm.ap.athr && !fm.onGround) fm.ap.spd = Math.min(340, fm.ap.spd + dt * 15);
    else fm.ctl.throttle = Math.min(1, fm.ctl.throttle + dt * 0.45);
  }
  if (!fm.pushback && (k('KeyF') || k('PageDown'))) {
    if (fm.ap.athr && !fm.onGround) fm.ap.spd = Math.max(120, fm.ap.spd - dt * 15);
    else fm.ctl.throttle = Math.max(0, fm.ctl.throttle - dt * 0.45);
  }
}

// ---------------- الواجهة ----------------
const miniPfd = $('miniPfd').getContext('2d'), miniNd = $('miniNd').getContext('2d');
let hudAcc = 0, fpsAcc = 0, fpsN = 0;
let rwyLines = [], apLabels = [];
function collectMapData() {
  rwyLines = []; apLabels = [];
  for (const [id, A] of Object.entries(airports)) {
    for (const rw of A.runways) { const a = A.toWorld(rw.u0, rw.w), b = A.toWorld(rw.u1, rw.w); rwyLines.push([a.x, a.z, b.x, b.z]); }
    apLabels.push({ x: A.ap.x, z: A.ap.z, id });
  }
  for (const a of AIRPORTS) if (!airports[a.id]) apLabels.push({ x: a.x, z: a.z, id: a.id });
}
function instrumentState() {
  const f = fm, e = f.euler;
  const ias = f.ias * KT;
  const flapF = f.flapPos;
  const vstall = (lerp(128, 103, flapF)) * Math.sqrt(f.mass / 64000) * 1.0;
  return {
    pitch: e.pitch, roll: e.roll, hdg: e.hdg, track: f.groundSpeed > 2 ? f.track : e.hdg, ias, iasTrend: f.accelKt || 0,
    alt: f.altMSLft, vs: f.vsFpm, ra: f.radioAltFt, mach: f.mach, beta: f.beta || 0,
    onGround: f.onGround, vstall, vls: vstall * 1.23, vmax: f.flapIdx ? [350, 230, 215, 195, 177][f.flapIdx] : 350,
    apOn: f.ap.on, athr: f.ap.athr, apMode: f.ap.mode, apHdg: f.ap.hdg, apAlt: f.ap.alt, apSpd: f.ap.spd,
    thrMode: f.reverse ? 'REV' : f.ctl.throttle > 0.95 ? 'TOGA' : f.ctl.throttle > 0.82 ? 'FLX' : 'MAN THR', law: f.fbw.airT > 2.5 ? 'NORMAL' : 'GROUND',
    ils: f.ils && (f.ap.mode === 'APPR' || f.radioAltFt < 3000) ? (() => { const d = f.ilsDeviation(); return d.dist > 0 && d.dist < 30000 ? { ...d, name: f.ils.name } : null; })() : null,
    warn: [...f.warnings][0] || '',
    x: f.pos.x, z: f.pos.z, gs: f.groundSpeed * KT, tas: f.tas * KT,
    windDir: (Math.atan2(-f.wind.x, f.wind.z) * RAD + 360) % 360, windKt: f.wind.length() * KT,
    ilsThr: f.ils?.thr, ilsHdg: f.ils?.hdg,
    eng: f.engines, fuel: f.fuel, flapPos: f.flapPos, flapIdx: f.flapIdx, flapName: FLAP_NAMES[f.flapIdx],
    parkBrake: f.parkBrake, spoilerArmed: f.spoilerArmed, spoilerHandle: f.spoilerHandle, apu: f.apu.n > 95, lights: f.lights, pushback: f.pushback, warnings: f.warnings,
    gear: f.gear, gearHandle: f.gearHandle, comp: f.comp, brakeTemp: f.brakeTemp || [20, 20], mass: f.mass, spoiler: f.spoiler, reverser: f.reverser, steer: f.steerAngle * RAD,
    pitchIn: f.ctl.pitch, rollIn: f.ctl.roll, steerIn: clamp(f.steerAngle / 1.3, -1, 1), throttle: f.ctl.throttle, reverse: f.reverse, night,
    vnavPhase: f.vnavPhase, retard: f.ap.retard, autoland: f.ap.on && f.ap.autoland,
    rwyLines, apLabels, route: f.fms?.wps, activeWp: f.fms?.wp, destId: settings.arr, destNm: f.distToDest() / 1852, eta: '',
  };
}

function updateHUD(dt, s) {
  hudAcc += dt; fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) { $('fps').textContent = Math.round(fpsN / fpsAcc) + ' FPS'; fpsAcc = 0; fpsN = 0; }
  $('hud').classList.toggle('hidden', !hudOn);
  if (hudAcc < 0.08 || !hudOn) return;
  hudAcc = 0;
  const f = fm;
  $('hIas').textContent = Math.round(s.ias);
  $('hAlt').textContent = Math.round(s.alt).toLocaleString('en');
  $('hVs').textContent = (s.vs > 0 ? '+' : '') + Math.round(s.vs / 10) * 10;
  $('hHdg').textContent = String(Math.round(s.hdg) % 360).padStart(3, '0');
  $('hGs').textContent = Math.round(s.gs);
  const thr = f.reverse ? f.ctl.throttle : f.ap.athr && !f.onGround ? f.thrustDemand : f.ctl.throttle;
  $('hThr').style.width = Math.round(thr * 100) + '%';
  $('hThrTxt').textContent = (f.reverse ? 'REV ' : '') + Math.round(thr * 100) + '%';
  $('hN1').textContent = f.engines.map((e) => e.n1.toFixed(0)).join(' / ');
  $('hFlaps').textContent = FLAP_NAMES[f.flapIdx] + (Math.abs(f.flapPos - [0, 0.25, 0.45, 0.65, 1][f.flapIdx]) > 0.01 ? ' …' : '');
  const chip = (id, on, warn) => { const el = $(id); el.className = warn ? 'warn' : on ? 'on' : ''; };
  chip('cGear', f.gear > 0.98, f.gear > 0.02 && f.gear < 0.98);
  chip('cBrk', f.ctl.brake > 0 || f.parkBrake, f.parkBrake);
  chip('cSpl', f.spoiler > 0.1 || f.spoilerArmed, f.spoiler > 0.1);
  chip('cRev', f.reverser > 0.9); chip('cAp', f.ap.on); chip('cAthr', f.ap.athr); chip('cPush', f.pushback);
  $('cGear').textContent = f.gear > 0.98 ? 'GEAR ▼' : f.gear < 0.02 ? 'GEAR ▲' : 'GEAR …';
  $('cBrk').textContent = f.parkBrake ? 'PARK BRK' : f.autoBrake ? 'AUTOBRK' : 'BRK';
  $('cAp').textContent = f.ap.on ? `AP ${f.ap.mode === 'APPR' ? 'ILS' : f.ap.mode === 'NAV' ? 'NAV' : String(f.ap.hdg).padStart(3, '0') + '° ' + f.ap.alt}` : 'AP';
  $('cAthr').textContent = f.ap.athr ? `A/THR ${Math.round(f.ap.spd)}` : 'A/THR';
  // التحذيرات
  const w = [...f.warnings];
  $('warnbar').innerHTML = w.map((x) => `<span class="${['PARK BRK ON', 'FUEL LO', 'TAILSTRIKE'].includes(x) ? 'amber' : ''}">${x}</span>`).join('');
  // الشاشات المصغرة
  const showGlass = camState.mode !== 'cockpit' || IS_TOUCH;
  $('glass').style.display = showGlass ? 'flex' : 'none';
  if (showGlass) { drawPFD(miniPfd, s); drawND(miniNd, s, ndRange); }
  if (guideSteps) renderGuide();
  if (IS_TOUCH) updateTouchHUD(s);
  $('simRate').textContent = simRate > 1 ? `×${simRate}` : '';
  if (plan && depAp && arrAp) {
    const dRem = f.distToDest() / 1852;
    const gsKt = Math.max(f.groundSpeed * KT, 1);
    // before take-off: the flight plan time; airborne: the part still ahead at the planned cruise speed
    // (the slow climb/descent speeds are not used for the whole remaining distance), plus approach time
    const far = Math.max(dRem - 60, 0), nearNm = dRem - far;
    const etaMin = f.onGround && f.groundSpeed < 30 && dRem > 20 ? plan.minutes
      : far / Math.max(gsKt, plan.cruiseKt) * 60 + nearNm / Math.max(Math.min(gsKt, 260), 180) * 60 + (dRem > 30 ? 6 : 0);
    const eta = new Date(simNow().getTime() + etaMin * 60000);
    s.eta = localTimeString(arrAp.ap.tz, eta);
    lastEta = s.eta; lastRem = dRem;
    $('flightBar').innerHTML = `<b>${depAp.ap.iata} → ${arrAp.ap.iata}</b> · ${Math.round(dRem)} NM · ETA ${s.eta} ${arrAp.ap.city}<u class="mapLink"> · Map (K)</u><br>${depAp.ap.city} ${localTimeString(depAp.ap.tz, simNow())} · ${arrAp.ap.city} ${localTimeString(arrAp.ap.tz, simNow())} · <span class="ph">${f.ap.on ? (f.ap.mode === 'NAV' ? (f.vnavPhase || 'NAV') : f.ap.mode) : f.onGround ? 'GROUND' : 'MANUAL'}</span>`;
  }
}

const TOUCH_TXT = [
  ['Beacon & nav lights: Shift + L', 'Systems ▸ Beacon'], ['Release parking brake: P', 'Systems ▸ Park brake (release)'],
  ['Start pushback: B (steer Q / E)', 'Systems ▸ Pushback (steer with ◀ ▶)'], ['Start engines during pushback: I', 'Systems ▸ Engines during pushback'],
  ['Stop the tug: B, then set parking brake P', 'Stop the tug: Systems ▸ Pushback, then Park brake'], ['Flaps 2: press ] twice', 'Flaps 2: tap FLAP + twice'],
  ['Arm spoilers: /', 'Systems ▸ Spoilers (arm)'], ['L lights, F4 take-off thrust', 'Systems ▸ Landing lts, thrust lever to TOGA'],
  ['rotate gently: ↓', 'pull the stick down gently'], ['rotate gently with ↓', 'pull the stick down gently'], ['Use Y to speed up', 'Tap ⏩ to speed up'],
  ['F4 (or hold R)', 'thrust lever to TOGA'], ['cruise with Y', 'cruise with ⏩'], ['flaps FULL: ]', 'flaps FULL: FLAP +'], ['T + R for reverse', 'Systems ▸ Reverse + thrust lever'],
  ['Release brake P, ~25% thrust (R)', 'Release Park brake, thrust lever ~25%'], ['autopilot Z', 'AUTOPILOT'],
];
const touchTxt = (t) => { if (!IS_TOUCH) return t; for (const [a, b] of TOUCH_TXT) t = t.replace(a, b); return t; };
function renderGuide() {
  const g = $('guide');
  if (!guideSteps) { g.innerHTML = ''; return; }
  let cur = guideSteps.findIndex((s) => !s.done && !(s.done = s.ok()));
  if (cur === -1) { g.innerHTML = ''; guideSteps = null; showMsg('Checklist complete ✈', 4, '#5dff8a'); return; }
  const start = Math.max(0, cur - 1);
  g.innerHTML = '<h5>📋 Checklist</h5><ul>' + guideSteps.slice(start, start + 5).map((s, i) => `<li class="${s.done ? 'done' : i + start === cur ? 'cur' : ''}">${i + start === cur ? '▶ ' : ''}${touchTxt(s.t)}</li>`).join('') + '</ul>';
}

// ---------------- الأحداث الصوتية ----------------
let touchdownShown = 0, stallT = 0, warnT = 0;
function handleEvents() {
  const f = fm;
  while (f.events.length) {
    const ev = f.events.shift();
    if (ev === 'touchdown') {
      const fpm = Math.abs(f.lastTouchdown.fpm);
      spawnTyreSmoke(Math.min(1.5, 0.4 + f.groundSpeed / 70));
      camState.shake = Math.min(1.2, 0.15 + fpm / 500);
      sound.thump(Math.min(1, fpm / 600));
      if (f.t - touchdownShown > 5 && f.lastTouchdown.ias > 80) {
        touchdownShown = f.t;
        const rate = fpm < 120 ? ['Butter! 🧈', '#5dff8a'] : fpm < 300 ? ['Smooth landing 👏', '#5dff8a'] : fpm < 600 ? ['Firm landing', '#ffd34a'] : ['Hard landing!', '#ff6a5a'];
        showMsg(`${rate[0]}  —  ${Math.round(fpm)} fpm`, 5, rate[1]);
        if (f.distToDest() < 8000) setTimeout(() => showMsg(`Welcome to ${arrAp.ap.city} — local time ${localTimeString(arrAp.ap.tz, simNow())}`, 6, '#7cc4ff'), 5500);
      }
    } else if (ev === 'crash') {
      sound.thump(1); setTimeout(() => sound.thump(1), 150);
      const reasons = { hard: 'Touchdown far too hard — sink rate exceeded the gear limits', wing: 'A wingtip struck the ground', engine: 'An engine nacelle struck the ground', nose: 'The nose struck the ground', belly: 'Belly landing — the gear was not down!', tail: 'The tail struck the ground' };
      $('crashTxt').textContent = reasons[f.crashReason] || 'The aircraft impacted terrain';
      setTimeout(() => $('crash').classList.remove('hidden'), 900);
    } else if (ev === 'ap_off' || ev === 'ap_off_flare') { sound.chime(500, 3); showMsg(ev === 'ap_off_flare' ? 'AUTOPILOT OFF — FLARE!' : 'AUTOPILOT DISCONNECTED', 3, '#ffb000'); }
    else if (ev === 'appr_capture') { showMsg(`LOC / G/S ARMED — ${f.ils.name}`, 3, '#ff7cff'); sound.chime(900); simRate = Math.min(simRate, 2); }
    else if (ev === 'auto_gear_down') { showMsg('GEAR DOWN ▼', 2); sound.say('gear down'); }
    else if (ev === 'auto_gear_up') { showMsg('GEAR UP ▲', 2); sound.say('positive rate, gear up'); }
    else if (ev === 'auto_flaps') { showMsg('FLAPS ' + FLAP_NAMES[f.flapIdx], 2); sound.say('flaps ' + ({ 1: 'one', 2: 'two', 3: 'three', 4: 'full' })[f.flapIdx]); }
    else if (ev === 'auto_flaps_up') { showMsg('FLAPS UP', 2); }
    else if (ev === 'wp') { if (f.fms && f.fms.wps[f.fms.wp]) showMsg('NAV → ' + f.fms.wps[f.fms.wp].name, 2, '#5dff8a'); }
    else if (ev === 'autoland_td') { showMsg('AUTOLAND — AUTOBRAKE MED', 3, '#5dff8a'); }
    else if (ev.startsWith('eng_running')) { showMsg(`ENGINE ${ev.endsWith('1') ? 2 : 1} RUNNING ✓`, 2, '#5dff8a'); f.lights.beacon = true; }
    else if (ev === 'apu_start') showMsg('APU START...');
  }
  // تحذيرات صوتية
  f.updateWarnings();
  const now = performance.now() / 1000;
  if (f.warnings.has('STALL') && now - stallT > 1.2) { stallT = now; sound.cricket(); sound.say('stall', 1.2); }
  if (now - warnT > 2.2) {
    for (const w of ['PULL UP', 'SINK RATE', 'TOO LOW GEAR', 'BANK ANGLE', 'OVERSPEED']) if (f.warnings.has(w)) { warnT = now; sound.say(w.toLowerCase(), 1.15); break; }
  }
  sound.callouts(f);
  // V1 / Rotate
  if (f.onGround && f.ctl.throttle > 0.8 && !f.reverse) {
    const ias = f.ias * KT;
    if (ias > 135 && !f._v1) { f._v1 = true; sound.say('V one'); }
    if (ias > 145 && !f._vr) { f._vr = true; sound.say('rotate'); }
  }
  if (f.onGround && f.reverser > 0.9 && !f._rev) { f._rev = true; sound.say('reverse green'); }
  if (f.onGround && f.spoiler > 0.8 && !f._spl && f.groundSpeed > 30) { f._spl = true; sound.say('spoilers'); }
}

// ---------------- الحلقة ----------------
const clock = new THREE.Clock();
let accum = 0, simT = 0, simRate = 1, timeAcc = 0;
const STEP = 1 / 240;

// ---------------- auto-update: reload when a newer build is online ----------------
const BUILD = 11;
fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => r.json()).then((v) => {
  if (v.build > BUILD && !running) location.replace(location.pathname + '?v=' + v.build);
}).catch(() => {});

// ---------------- navigation map ----------------
const rmap = new RouteMap($('rmCanvas'));
$('rmClose').addEventListener('click', () => toggleRouteMap(false));
$('flightBar').addEventListener('click', (e) => { if (e.target.closest('.mapLink')) toggleRouteMap(); });
let mapOpen = false, rmAcc = 0, lastEta = '', lastRem = 0;
function toggleRouteMap(force) {
  mapOpen = force ?? !mapOpen;
  $('routeMap').classList.toggle('hidden', !mapOpen);
  document.querySelectorAll('[data-act="map"]').forEach((b) => b.classList.toggle('on', mapOpen));
  if (mapOpen) drawRouteMap();
}
function drawRouteMap(mini = false) {
  if (!plan || !depAp || !arrAp || !fm.fms) return;
  const f = fm, wps = f.fms.wps;
  const fl = Math.round(f.altMSLft);
  rmap.draw({
    dep: depAp.toWorld(depAp.runways[0].u1 + 300, depAp.runways[0].w), arr: f.ils.thr, wps, activeWp: f.fms.wp, pos: f.pos, hdg: f.euler.hdg,
    depAp: depAp.ap, arrAp: arrAp.ap, depId: settings.dep, arrId: settings.arr, airports: AIRPORTS,
  }, mini);
  if (mini) return;
  const flown = Math.max(plan.nm - lastRem, 0);
  $('rmTitle').innerHTML = `${depAp.ap.city} <span>(${depAp.ap.iata})</span> → ${arrAp.ap.city} <span>(${arrAp.ap.iata})</span>`;
  $('rmStats').innerHTML = [
    ['Flown', Math.round(flown) + ' NM'], ['Remaining', Math.round(lastRem) + ' NM'], ['ETA ' + arrAp.ap.city, lastEta || '—'],
    ['Altitude', fl > 18000 ? 'FL' + String(Math.round(fl / 100)).padStart(3, '0') : fl.toLocaleString('en') + ' ft'], ['Ground speed', Math.round(f.groundSpeed * KT) + ' kt'],
    ['Next waypoint', wps[f.fms.wp] ? wps[f.fms.wp].name.replace(/^[A-Z]{4} /, '') : arrAp.ap.iata],
  ].map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('');
}

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.1);
  if (!world || !running) { if (world) composer.render(); return; }
  if (!paused) {
    readInput(dt);
    accum += dt;
    let n = 0;
    accum += dt * (simRate - 1);
    while (accum >= STEP && n < 40 * simRate) { fm.step(STEP); accum -= STEP; n++; }
    if (accum > 0.5) accum = 0;
    simT += dt; simElapsed += dt * simRate;
    rmap.record(simElapsed, fm.pos);
    if (mapOpen && (rmAcc += dt) > 0.3) { rmAcc = 0; drawRouteMap(); }
    if (simRate > 1 && (fm.onGround || fm.radioAltFt < 1500 || fm.warnings.size)) simRate = 1;
    timeAcc += dt; if (timeAcc > 5) { timeAcc = 0; applyTime(); }
    // the air thins out with height: far less haze when looking down from cruise altitude
    if (scene.fog && scene.fog.base) scene.fog.density = scene.fog.base * (0.28 + 0.72 * Math.exp(-Math.max(camera.position.y, 0) / 3500));
    // حرارة الفرامل
    fm.brakeTemp = fm.brakeTemp || [20, 20];
    for (let i = 0; i < 2; i++) fm.brakeTemp[i] = lerp(fm.brakeTemp[i], 20 + (fm.ctl.brake > 0 && fm.onGround ? fm.groundSpeed * 8 : 0), dt * (fm.ctl.brake ? 0.2 : 0.01));
    handleEvents();
  }
  // نقل الحالة للرسم
  player.root.position.copy(fm.pos);
  player.root.quaternion.copy(fm.quat);
  player.update({
    flapPos: fm.flapPos, aileron: fm.surf.aileron, elevator: fm.surf.elevator, rudder: fm.surf.rudder, spoiler: fm.spoiler,
    n1: fm.engines.map((e) => e.n1), reverser: fm.reverser, gear: fm.gear, comp: fm.comp, steer: fm.steerAngle,
    groundSpeed: fm.onGround ? fm.groundSpeed : 0, lights: fm.lights, night,
  }, dt, simT);
  // السحّابة
  tug.visible = fm.pushback && camState.mode !== 'cockpit';
  if (tug.visible) { tug.position.set(Math.sin(fm.steerAngle) * -3.6, -3.65, -13.6 - Math.cos(fm.steerAngle) * 3.6 - 1); tug.rotation.y = -fm.steerAngle; }
  updateCamera(dt);
  updateSmoke(dt);
  // الظلال تتبع الطائرة
  const focus = camState.mode === 'tower' || camState.mode === 'flyby' ? player.root.position : camera.position.distanceTo(player.root.position) < 300 ? player.root.position : camera.position;
  sun.target.position.copy(focus);
  sun.position.copy(focus).addScaledVector(sunDir, 1500);
  sun.shadow.camera.updateProjectionMatrix();
  for (const A of Object.values(airports)) if (A.root.position.distanceTo(camera.position) < 60000) A.update(simT, dt, camera.position, fm.wind);
  nile.update(simT); waterMaterial().update(simT);
  const na = nearestAirportData();
  FAR.y = na.id === 'HECA' ? -30 : na.y - 3;
  if (na.id === 'HECA') TEXO.value.set(0, 0); else TEXO.value.set(Math.round(na.x / 4096) * 4096, Math.round(na.z / 4096) * 4096);
  farGround.update(camera.position);
  if (clouds.visible) clouds.position.set(fm.wind.x * simT * 0.2, 0, fm.wind.z * simT * 0.2);
  stars.position.copy(camera.position);
  const s = instrumentState();
  if (camState.mode === 'cockpit') cockpit.update(dt, s, ndRange);
  updateHUD(dt, s);
  sound.update(fm, camState.mode === 'cockpit' || camState.mode === 'cabin', dt);
  grade.uniforms.uTime.value = (simT * 60) % 100;
  composer.render();
}

function togglePause(force) {
  paused = force ?? !paused;
  $('menu').classList.toggle('hidden', !paused);
  $('btnResume').classList.toggle('hidden', !world);
  if (!paused) { clock.getDelta(); sound.resume(); }
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight); composer.setSize(window.innerWidth, window.innerHeight);
});

function nearestAirportData() {
  let best = null, bd = Infinity;
  for (const a of AIRPORTS) { const d = Math.hypot(a.x - fm.pos.x, a.z - fm.pos.z); if (d < bd) { bd = d; best = a; } }
  return best;
}
function nearestAirport() {
  let best = null, bd = Infinity;
  for (const A of Object.values(airports)) { const d = A.root.position.distanceTo(fm.pos); if (d < bd) { bd = d; best = A; } }
  return best;
}
function fmtDur(min) { const h = Math.floor(min / 60), m = Math.round(min % 60); return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`; }
function renderRoute() {
  const d = airportById(settings.dep), a = airportById(settings.arr);
  const card = $('routeCard');
  if (!d || !a || d.id === a.id) { card.innerHTML = '<div style="color:#ff8a7a">Choose two different airports.</div>'; return; }
  const pl = planFlight(d, a), now = new Date(), eta = new Date(now.getTime() + pl.minutes * 60000);
  card.innerHTML = `<div class="codes">${d.iata}<i>✈ ${Math.round(pl.dist / 1000).toLocaleString('en')} km · ${Math.round(pl.nm)} NM<br>${fmtDur(pl.minutes)}</i>${a.iata}</div>
    <div class="times"><div>Local time now in ${d.city}<b>${localTimeString(d.tz, now)}</b>${tzOffsetLabel(d.tz, now)}</div>
    <div>Arrival (local) in ${a.city}<b>${localTimeString(a.tz, eta)}</b>${localTimeString(a.tz, eta, true).split(',')[0]} · ${tzOffsetLabel(a.tz, eta)}</div></div>
    <div class="meta"><span>Cruise FL${Math.round(pl.cruiseFt / 100)}</span><span>Fuel ${pl.fuel.toLocaleString('en')} kg</span><span>Runway ${d.rwyName || (d.detailed ? '05C' : d.rwys[0][0][0])} → ${a.rwyName || (a.detailed ? '05C' : a.rwys[0][0][0])}</span></div>`;
}

// ---------------- القائمة ----------------
function initMenu() {
  for (const seg of document.querySelectorAll('.seg')) {
    const name = seg.dataset.name;
    for (const b of seg.querySelectorAll('button')) {
      b.classList.toggle('on', b.dataset.v === settings[name]);
      b.onclick = () => { seg.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); settings[name] = b.dataset.v; };
    }
  }
  // airport selectors
  for (const id of ['selDep', 'selArr']) {
    const sel = $(id);
    sel.innerHTML = AIRPORTS.map((a) => `<option value="${a.id}">${a.iata} · ${a.city} — ${a.name} (${a.id})</option>`).join('');
    sel.value = id === 'selDep' ? settings.dep : settings.arr;
    sel.onchange = () => { settings[id === 'selDep' ? 'dep' : 'arr'] = sel.value; renderRoute(); };
  }
  renderRoute(); setInterval(renderRoute, 15000);
  $('btnHelp').onclick = () => $('help').classList.remove('hidden');
  $('helpClose').onclick = () => $('help').classList.add('hidden');
  $('btnResume').onclick = () => togglePause(false);
  $('btnStart').onclick = () => start();
  $('btnRetry').onclick = () => { startScenario(settings.start); };
  $('btnMenu2').onclick = () => { $('crash').classList.add('hidden'); togglePause(true); };
}

let builtWith = null;
async function start() {
  goLandscape();
  try { localStorage.setItem('egair.settings', JSON.stringify(settings)); } catch {}
  if (settings.dep === settings.arr) { renderRoute(); return; }
  if (builtWith && ['quality', 'livery', 'weather', 'dep', 'arr'].some((k) => builtWith[k] !== settings[k])) {
    try { sessionStorage.setItem('egair.autostart', '1'); } catch {}
    location.reload(); return;
  }
  sound.init(); sound.resume();
  if (!world) {
    $('menu').classList.add('hidden'); $('loading').classList.remove('hidden');
    setLoad(1, `Building ${airportById(settings.dep).name} and ${airportById(settings.arr).name}...`);
    await new Promise((r) => setTimeout(r, 50));
    try { localStorage.setItem('egair.building', settings.quality); } catch {}
    buildWorld();
    collectMapData();
    builtWith = { ...settings };
    $('loading').classList.add('hidden');
  }
  startScenario(settings.start);
  running = true;
  togglePause(false);
  renderer.compile(scene, camera);
  // 6 s of stable rendering clears the crash guard
  setTimeout(() => { try { localStorage.removeItem('egair.building'); } catch {} }, 6000);
}

(async () => {
  initMenu();
  setupTouch();
  frame();
  await loadAll();
  $('loading').classList.add('hidden');
  $('menu').classList.remove('hidden');
  if (autoStart) start();
  if (crashedQ && +crashedQ > 1) showMenuNote('The last session at ' + ({ 2: 'High', 3: 'Ultra' }[+crashedQ]) + ' quality ran out of graphics memory on this device, so quality was set to Medium.');
})();
function showMenuNote(t) { const n = document.createElement('div'); n.className = 'menu-note'; n.textContent = t; document.querySelector('#menu .menu-card')?.prepend(n); }
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  try { localStorage.setItem('egair.settings', JSON.stringify({ ...settings, quality: '1' })); } catch {}
  alert('The graphics memory of this device ran out. Quality has been set to Medium — the game will reload.');
  location.reload();
});

// للاختبار والتطوير
window.EGAIR = { fm, settings, setCamera, startScenario, camState, keys, airports, setRate: (r) => (simRate = r), get player() { return player; }, scene, camera, renderer, start };
