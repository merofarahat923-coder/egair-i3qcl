// مطار القاهرة الدولي (HECA) — ثلاثة مدارج متوازية 05/23، صالات 1 و2 و3، برج مراقبة، حظائر، إضاءة كاملة
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { apToWorld } from './airports.js';
import { DEG, rng, makeCanvas, roundRect } from './util.js';
import { addAirportDetails } from './airportDetails.js';
import { buildOsmScenery } from './osmAirport.js';

// Cairo International detailed layout (local frame: u along runway 05, w to the right)
const CAIRO_STANDS = [];
for (let u = -1080; u <= -300; u += 72) CAIRO_STANDS.push({ u, term: 'T3' });
for (let u = 180; u <= 900; u += 72) CAIRO_STANDS.push({ u, term: 'T2' });
export const CAIRO_LAYOUT = {
  detailed: true,
  runways: [
    { id: 'A', name: ['05L', '23R'], w: -1400, u0: -1500, u1: 1800, width: 60 },
    { id: 'B', name: ['05C', '23C'], w: 0, u0: -2000, u1: 2000, width: 60 },
    { id: 'C', name: ['05R', '23L'], w: 1500, u0: -2100, u1: 1900, width: 60 },
  ],
  stands: CAIRO_STANDS, standW: -633,
  taxi: [
    [[-2060, -190], [2060, -190]], [[-2060, 200], [2060, 200]], [[-2160, 1300], [1960, 1300]], [[-1560, -1250], [1860, -1250]],
    ...[-1990, -1300, -450, 500, 1300, 1990].map((u) => [[u, -190], [u, 200]]),
    ...[-2100, -800, 600, 1900].map((u) => [[u, 200], [u, 1300]]),
    [[-1400, -1250], [-1400, -190]], [[1680, -1250], [1680, -190]], [[-1500, -1250], [-1500, -1400]], [[1800, -1250], [1800, -1400]], [[200, -1250], [200, -1400]],
    [[-1300, -560], [1300, -560]],
  ],
  holdPts: [-1990, -1300, -450, 500, 1300, 1990].flatMap((u) => [[u, -92], [u, 92]]),
  aprons: [[0, -432, 2700, 435], [-1100, 500, 1100, 320], [1250, 520, 700, 260]],
  terminals: [{ type: 'glass', u0: -1140, u1: -240, w: -665, h: 22, sign: 'CAIRO INTERNATIONAL AIRPORT  T3' }, { type: 'saw', u0: 130, u1: 960, w: -665, h: 18 }, { type: 'arch', u0: 1160, u1: 1540, w: -705 }],
  garage: [-700, -930, 500, 60, 16],
  tower: [-60, -905],
  hangars: [[-1500, 740], [-1200, 740], [-900, 740]],
  cargo: [1250, 760, 600, 120, 20], fire: [-1650, -820, 120, 60, 12], tanks: [1700, 900], radar: [1000, 1050],
  roads: [[0, -985, 3000, 22], [0, -1040, 3000, 22], [-1700, -1010, 600, 22, true]],
  parks: [[-700, -900, 700, 90], [550, -900, 600, 90], [1350, -900, 300, 90]],
  dashes: [-1480, 1480, -1012],
  palms: { u0: -1500, u1: 1500, ws: [-972, -1053], extra: true },
  service: [-1150, -470], masts: { u0: -1250, u1: 1250, w: -560, extra: [[-1550, 380], [-650, 380]] },
  fence: [[-2900, -1700], [2700, -1700], [2700, 2100], [-2900, 2100]],
  signs: [
    [-1990, -115, '05C-23C|A', 'rwy'], [-1300, -115, '05C-23C|B', 'rwy'], [-450, -115, '05C-23C|C', 'rwy'], [500, -115, '05C-23C|D', 'rwy'], [1300, -115, '05C-23C|E', 'rwy'], [1990, -115, '05C-23C|F', 'rwy'],
    [-1990, 125, '23C-05C|A', 'rwy'], [-450, 125, '23C-05C|C', 'rwy'], [500, 125, '23C-05C|D', 'rwy'],
    [-1700, -205, '←A|K', 'dir'], [-1100, -205, 'K|←B', 'loc'], [-200, -205, '←C|K|D→', 'dir'], [900, -205, 'K|E→', 'loc'],
    [-1400, -1235, '05L-23R|G', 'rwy'], [200, -1235, '05L-23R|H', 'rwy'], [-2100, 1285, '05R-23L|M', 'rwy'], [600, 1285, '05R-23L|N', 'rwy'],
    [-1250, -585, 'APRON T3', 'loc'], [600, -585, 'APRON T2', 'loc'],
  ],
};

function L(u, w) { return [w, -u]; } // محلي: x = w, z = -u

// مادة أرضية بإحداثيات العالم مع تنويع كبير لكسر التكرار
function groundMat(set, scale, tint, extra = {}, slabs = 0, hdg = 0) {
  const RWY_HDG = hdg;
  const m = new THREE.MeshStandardMaterial({
    map: set.map, normalMap: set.normal, roughnessMap: set.rough, color: tint,
    roughness: 1, metalness: 0, normalScale: new THREE.Vector2(0.9, 0.9), ...extra,
  });
  m.userData.night = { value: 0 };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = m.userData.night;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (mat3(modelMatrix) * transformed).xz + mod(modelMatrix[3].xz, 4096.0);');
    const rep = (s) => s.replaceAll('vMapUv', 'tUV').replaceAll('vNormalMapUv', 'tUV').replaceAll('vRoughnessMapUv', 'tUV');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vWP;\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n totalEmissiveRadiance += texelColor.rgb * vec3(1.0, 0.8, 0.55) * uNight * ${slabs ? '0.22' : '0.05'};`)
      .replace('void main() {', `void main() {\n vec2 tUV = vWP / ${scale.toFixed(2)};`)
      .replace('#include <map_fragment>', `
        vec4 texelColor = texture2D(map, tUV);
        vec4 macro = texture2D(map, vWP / ${(scale * 23).toFixed(2)} + 0.31);
        texelColor.rgb *= 0.75 + 0.5 * macro.r;
        ${slabs ? `
        vec2 lp = mat2(${Math.cos(RWY_HDG * DEG).toFixed(5)}, ${(-Math.sin(RWY_HDG * DEG)).toFixed(5)}, ${Math.sin(RWY_HDG * DEG).toFixed(5)}, ${Math.cos(RWY_HDG * DEG).toFixed(5)}) * vWP / ${slabs.toFixed(1)};
        vec2 fp = abs(fract(lp) - 0.5);
        float joint = smoothstep(0.492, 0.498, max(fp.x, fp.y));
        float slab = fract(sin(dot(floor(lp), vec2(12.9898, 78.233))) * 43758.5453);
        texelColor.rgb *= (0.9 + 0.18 * slab) * (1.0 - 0.55 * joint);` : ''}
        diffuseColor *= texelColor;`)
      .replace('#include <normal_fragment_begin>', rep(THREE.ShaderChunk.normal_fragment_begin))
      .replace('#include <normal_fragment_maps>', rep(THREE.ShaderChunk.normal_fragment_maps))
      .replace('#include <roughnessmap_fragment>', rep(THREE.ShaderChunk.roughnessmap_fragment));
  };
  return m;
}

function canvasTex(w, h, draw, srgb = true) {
  const [c, ctx] = makeCanvas(w, h);
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// شادر نقاط الإضاءة (أضواء المدرج والممرات) مع دعم العمق اللوغاريتمي
function lightPointsMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uIntensity: { value: 1 }, uScale: { value: 900 }, uTime: { value: 0 } },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec3 color; attribute float size; attribute float flash;
      uniform float uIntensity; uniform float uScale; uniform float uTime;
      varying vec3 vColor; varying float vA;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position,1.0);
        float d = -mv.z;
        float on = 1.0;
        if (flash > 0.0) { float ph = fract(uTime * 2.0 - flash); on = smoothstep(0.0,0.02,ph) * (1.0 - smoothstep(0.04,0.10,ph)); }
        gl_PointSize = clamp(size * uScale / d, 1.8, 26.0) * (0.6 + 0.4*uIntensity);
        vA = uIntensity * on * clamp(size * uScale / d / 2.0, 0.35, 1.0);
        vColor = color;
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec3 vColor; varying float vA;
      void main(){
        #include <logdepthbuf_fragment>
        vec2 p = gl_PointCoord - 0.5; float r = length(p) * 2.0;
        float core = smoothstep(0.35, 0.0, r);
        float halo = smoothstep(1.0, 0.0, r) * 0.45;
        float a = (core + halo) * vA;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vColor * (core * 3.0 + halo), a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

export function buildAirport(scene, tex, quality, ap, LY, opts = {}) {
  const RUNWAYS = LY.runways.map((r) => ({ ...r })), STANDS = LY.stands, STAND_W = LY.standW, TAXI = LY.taxi;
  const root = new THREE.Group();
  root.rotation.y = -ap.hdg * DEG;
  root.position.set(Math.round(ap.x), ap.y, Math.round(ap.z));
  scene.add(root);
  const R = rng(42);

  const mats = {
    asphalt: groundMat(tex.asphalt, 3.2, 0x8a8a8a),
    asphaltTaxi: groundMat(tex.asphalt, 3.2, 0x9a9a98),
    concrete: groundMat(tex.concrete, 4.5, 0xd8d6d0, {}, 6.0, ap.hdg),
    road: groundMat(tex.asphalt, 3.0, 0x6e6e6e),
    white: new THREE.MeshStandardMaterial({ color: 0xf2f2f0, roughness: 0.55 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xf0c020, roughness: 0.6 }),
    red: new THREE.MeshStandardMaterial({ color: 0xc01010, roughness: 0.6 }),
  };

  // ---------- المدارج ----------
  const markings = { white: [], yellow: [], red: [], black: [] };
  const plane = (u, w, len, wid, y = 0.07) => {
    const g = new THREE.PlaneGeometry(wid, len);
    g.rotateX(-Math.PI / 2);
    const [x, z] = L(u, w);
    g.translate(x, y, z);
    return g;
  };
  const surfaces = { asphalt: [], asphaltTaxi: [], concrete: [], road: [] };
  const lights = { pos: [], col: [], size: [], flash: [] };
  const addLight = (u, w, y, c, s = 1, flash = 0) => {
    const [x, z] = L(u, w);
    lights.pos.push(x, y, z); lights.col.push(c.r, c.g, c.b); lights.size.push(s); lights.flash.push(flash);
  };
  const C = (hex) => new THREE.Color(hex);
  const cWhite = C(0xfff3dd), cRed = C(0xff2a10), cGreen = C(0x30ff60), cBlue = C(0x3060ff), cYellow = C(0xffc840), cAmber = C(0xffb040);

  const numberTex = {};
  const designatorTex = (txt) => {
    if (numberTex[txt]) return numberTex[txt];
    const t = canvasTex(512, 1024, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'bold 380px "Arial Narrow", Arial, sans-serif';
      const num = txt.slice(0, 2), let_ = txt.slice(2);
      ctx.save(); ctx.scale(1, 1.55);
      ctx.fillText(num, w / 2, 210 / 1.55 * 1.0 + 40);
      ctx.restore();
      if (let_) { ctx.save(); ctx.scale(1, 1.55); ctx.fillText(let_, w / 2, (h - 270) / 1.55 + 20); ctx.restore(); }
    });
    numberTex[txt] = t;
    return t;
  };
  const decalMat = (t) => new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.4, roughness: 0.6, color: 0xf4f4f2 });

  // آثار الإطارات (مطاط) عند منطقة الهبوط
  const tireTex = canvasTex(256, 1024, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const r = rng(8);
    for (let i = 0; i < 260; i++) {
      const x = w / 2 + (r() - 0.5) * w * 0.55 * (r() < 0.5 ? 0.5 : 1);
      const y0 = r() * h, len = 40 + r() * 400;
      const g = ctx.createLinearGradient(0, y0, 0, y0 + len);
      g.addColorStop(0, 'rgba(10,10,10,0)'); g.addColorStop(0.2, `rgba(10,10,10,${0.12 + r() * 0.25})`); g.addColorStop(1, 'rgba(10,10,10,0)');
      ctx.fillStyle = g; ctx.fillRect(x, y0, 2 + r() * 5, len);
    }
  }, true);
  const tireMat = new THREE.MeshStandardMaterial({ map: tireTex, transparent: true, depthWrite: false, roughness: 0.9, color: 0xffffff });

  const rwyGroup = new THREE.Group();
  root.add(rwyGroup);
  for (const rw of RUNWAYS) {
    const len = rw.u1 - rw.u0, uc = (rw.u0 + rw.u1) / 2;
    surfaces.asphalt.push(plane(uc, rw.w, len + 60, rw.width + 14, 0.03));
    // أكتاف المدرج (أفتح)
    surfaces.asphaltTaxi.push(plane(uc, rw.w - rw.width / 2 - 12, len, 10, 0.025));
    surfaces.asphaltTaxi.push(plane(uc, rw.w + rw.width / 2 + 12, len, 10, 0.025));
    // خطوط الحواف
    markings.white.push(plane(uc, rw.w - rw.width / 2 + 0.9, len, 0.9));
    markings.white.push(plane(uc, rw.w + rw.width / 2 - 0.9, len, 0.9));
    // خط المنتصف المتقطع
    for (let u = rw.u0 + 140; u < rw.u1 - 140; u += 50) markings.white.push(plane(u + 15, rw.w, 30, 0.9));
    for (const end of [0, 1]) {
      const thr = end === 0 ? rw.u0 : rw.u1, dir = end === 0 ? 1 : -1;
      // علامات البيانو
      for (let i = 0; i < 16; i++) {
        const off = -rw.width / 2 + 3 + i * 3.6 + (i >= 8 ? 1.5 : -1.5) * 0 + (i >= 8 ? 2.6 : 0) - 1.3;
        markings.white.push(plane(thr + dir * 21, rw.w + off, 30, 1.8));
      }
      markings.white.push(plane(thr + dir * 1, rw.w, 1.6, rw.width - 2));
      // رقم المدرج
      const t = designatorTex(rw.name[end]);
      const g = new THREE.PlaneGeometry(18, 36); g.rotateX(-Math.PI / 2);
      if (end === 1) g.rotateY(Math.PI);
      const [x, z] = L(thr + dir * 66, rw.w); g.translate(x, 0.075, z);
      const nm = new THREE.Mesh(g, decalMat(t)); nm.receiveShadow = true; rwyGroup.add(nm);
      // منطقة الهبوط ونقطة التصويب
      for (const [d, pairs] of [[150, 3], [300, 0], [450, 2], [600, 2], [750, 1], [900, 1]]) {
        if (d === 300) {
          markings.white.push(plane(thr + dir * (d + 40), rw.w - 13, 50, 9));
          markings.white.push(plane(thr + dir * (d + 40), rw.w + 13, 50, 9));
          continue;
        }
        for (let k = 0; k < pairs; k++) {
          markings.white.push(plane(thr + dir * (d + 11), rw.w - 10 - k * 3.5, 22, 1.8));
          markings.white.push(plane(thr + dir * (d + 11), rw.w + 10 + k * 3.5, 22, 1.8));
        }
      }
      // آثار إطارات
      const tg = new THREE.PlaneGeometry(rw.width * 0.7, 700); tg.rotateX(-Math.PI / 2);
      const [tx, tz] = L(thr + dir * 650, rw.w); tg.translate(tx, 0.065, tz);
      rwyGroup.add(new THREE.Mesh(tg, tireMat));
      // أضواء العتبة ونهاية المدرج
      for (let k = -rw.width / 2; k <= rw.width / 2; k += 3) {
        addLight(thr - dir * 0.5, rw.w + k, 0.35, cGreen, 1.1);
        addLight(thr + dir * 0.5, rw.w + k, 0.35, cRed, 0.8);
      }
      // نظام إضاءة الاقتراب ALS بطول 900م مع الومضات المتتابعة
      for (let d = 30; d <= 900; d += 30) {
        const u = thr - dir * d;
        const bars = d === 300 ? 15 : 3;
        for (let k = -(bars - 1) / 2; k <= (bars - 1) / 2; k++) addLight(u, rw.w + k * 1.5, 1.0 + d * 0.004, cWhite, 1.3);
        if (d >= 330) addLight(u, rw.w, 1.6 + d * 0.004, cWhite, 1.6, 1 - d / 900);
      }
      // PAPI (يسار المدرج)
      rw['papi' + end] = [];
      for (let k = 0; k < 4; k++) {
        const u = thr + dir * 320, w = rw.w - dir * (rw.width / 2 + 15 + k * 9);
        rw['papi' + end].push({ u, w });
        const box = new THREE.BoxGeometry(1.2, 0.9, 1.5);
        const [x, z] = L(u, w); box.translate(x, 0.5, z);
        surfaces.box = surfaces.box || []; surfaces.box.push(box);
      }
    }
    // أضواء الحواف والمنتصف
    for (let u = rw.u0; u <= rw.u1; u += 60) {
      const nearEnd0 = u - rw.u0 < 600, nearEnd1 = rw.u1 - u < 600;
      addLight(u, rw.w - rw.width / 2 - 1.5, 0.4, nearEnd1 ? cAmber : cWhite, 1);
      addLight(u, rw.w + rw.width / 2 + 1.5, 0.4, nearEnd0 ? cAmber : cWhite, 1);
    }
    for (let u = rw.u0 + 15; u < rw.u1; u += 15) {
      const fromEnd = Math.min(u - rw.u0, rw.u1 - u);
      const c = fromEnd < 300 ? cRed : fromEnd < 900 && Math.floor(u / 15) % 2 ? cRed : cWhite;
      addLight(u, rw.w + 0.6, 0.12, c, 0.55);
    }
  }

  // ---------- الممرات ----------
  const taxiNodes = new Map();
  for (const [[ua, wa], [ub, wb]] of TAXI) {
    const du = ub - ua, dw = wb - wa, len = Math.hypot(du, dw);
    const g = new THREE.PlaneGeometry(23, len); g.rotateX(-Math.PI / 2);
    const ang = Math.atan2(dw, -du);
    g.rotateY(ang);
    const [x, z] = L((ua + ub) / 2, (wa + wb) / 2); g.translate(x, 0.02, z);
    surfaces.asphaltTaxi.push(g);
    for (const p of [[ua, wa], [ub, wb]]) taxiNodes.set(p.join(','), p);
    // الخط الأصفر وأضواء الحواف
    const lg = new THREE.PlaneGeometry(0.3, len); lg.rotateX(-Math.PI / 2); lg.rotateY(ang); lg.translate(x, 0.06, z);
    markings.yellow.push(lg);
    const n = Math.floor(len / 45);
    for (let i = 0; i <= n; i++) {
      const t = i / Math.max(n, 1), u = ua + du * t, w = wa + dw * t;
      const nu = -dw / len, nw = du / len;
      addLight(u + nu * 13, w + nw * 13, 0.35, cBlue, 0.7);
      addLight(u - nu * 13, w - nw * 13, 0.35, cBlue, 0.7);
      if (i % 1 === 0) addLight(u, w, 0.1, cGreen, 0.45);
    }
  }
  for (const [u, w] of taxiNodes.values()) {
    const g = new THREE.CircleGeometry(LY.nodeR || 24, LY.nodeR ? 12 : 24); g.rotateX(-Math.PI / 2);
    const [x, z] = L(u, w); g.translate(x, 0.019, z);
    surfaces.asphaltTaxi.push(g);
  }
  // خطوط الانتظار قبل المدرج B
  for (const [u, w] of (LY.holdPts || LY.holds.map((u) => [u, LY.holdW]))) {
    for (let k = 0; k < 4; k++) markings.yellow.push(plane(u, w + (k - 1.5) * 0.9 * Math.sign(w), 23, 0.3));
    for (let k = -5; k <= 5; k++) addLight(u + k * 2, w, 0.3, cAmber, 0.6, k % 2 ? 0.5 : 0.0001);
  }

  // ---------- الساحات ----------
  for (const [u, w, l, wd] of LY.aprons) surfaces.concrete.push(plane(u, w, l, wd, 0.025));
  if (LY.hangarApron) { const [u, w, l, wd] = LY.hangarApron; surfaces.concrete.push(plane(u, w, l, wd, 0.025)); }
  // ممرات الوقوف (خطوط صفراء للمواقف)
  if (LY.apronPolys) for (const [i, pg] of LY.apronPolys.entries()) {
    const shape = new THREE.Shape(pg.map(([u, w]) => new THREE.Vector2(w, u)));
    const g = new THREE.ShapeGeometry(shape); g.rotateX(-Math.PI / 2); g.translate(0, 0.024 + (i % 5) * 0.003, 0);
    const p = g.attributes.position, uv = new Float32Array(p.count * 2);
    for (let k = 0; k < p.count; k++) { uv[k * 2] = p.getX(k); uv[k * 2 + 1] = p.getZ(k); }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    surfaces.concrete.push(g);
  }
  if (!LY.osm) for (const s of STANDS) {
    const g = new THREE.PlaneGeometry(95, 0.35); g.rotateX(-Math.PI / 2);
    const [x, z] = L(s.u, STAND_W + 33); g.translate(x, 0.065, z); markings.yellow.push(g);
    const stop = new THREE.PlaneGeometry(0.4, 6); stop.rotateX(-Math.PI / 2);
    const [x2, z2] = L(s.u, STAND_W - 17); stop.translate(x2, 0.065, z2); markings.yellow.push(stop);
    // منطقة الأمان الحمراء
    for (const side of [-1, 1]) {
      const rb = new THREE.PlaneGeometry(40, 0.3); rb.rotateX(-Math.PI / 2);
      const [x3, z3] = L(s.u + side * 34, STAND_W + 23); rb.translate(x3, 0.064, z3); markings.red.push(rb);
    }
  }

  // ---------- طرق ومواقف سيارات ----------
  for (const [u, w, l, wd, cross] of LY.roads) surfaces.road.push(cross ? plane(u, w, wd, l, 0.02) : plane(u, w, l, wd, 0.02));
  for (const [u, w, l, wd] of LY.parks) surfaces.road.push(plane(u, w, l, wd, 0.022));
  if (LY.dashes) for (let u = LY.dashes[0]; u < LY.dashes[1]; u += 6) markings.white.push(plane(u, LY.dashes[2], 3, 0.25, 0.05));

  // دمج الأسطح
  for (const [k, arr] of Object.entries(surfaces)) {
    if (!arr.length) continue;
    const mat = k === 'box' ? new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.5 }) : mats[k];
    const m = new THREE.Mesh(mergeGeometries(arr), mat);
    m.receiveShadow = true; m.castShadow = k === 'box';
    root.add(m);
  }
  const markMat = {
    white: new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.65 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xe0ac10, roughness: 0.65 }),
    red: new THREE.MeshStandardMaterial({ color: 0xb01010, roughness: 0.65 }),
  };
  for (const [k, arr] of Object.entries(markings)) {
    if (!arr.length) continue;
    const m = new THREE.Mesh(mergeGeometries(arr), markMat[k]);
    m.receiveShadow = true; root.add(m);
  }

  // ---------- المباني ----------
  const env = { envMapIntensity: 1.0 };
  const glassTex = canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#28394a'; ctx.fillRect(0, 0, w, h);
    const r = rng(2);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const v = 30 + r() * 25;
      ctx.fillStyle = `rgb(${v},${v + 15},${v + 30})`; ctx.fillRect(x * 64 + 3, y * 64 + 3, 58, 58);
    }
    ctx.fillStyle = '#c8cdd2';
    for (let i = 0; i <= 8; i++) { ctx.fillRect(i * 64 - 2, 0, 4, h); ctx.fillRect(0, i * 64 - 2, w, 4); }
    ctx.fillStyle = '#9aa3ab'; for (let i = 0; i <= 2; i++) ctx.fillRect(0, i * 256 - 6, w, 12);
  });
  glassTex.wrapS = glassTex.wrapT = THREE.RepeatWrapping;
  const glassEmis = canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    const r = rng(3);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      if (r() < 0.75) { ctx.fillStyle = `rgba(255,${200 + r() * 40},${140 + r() * 60},${0.5 + r() * 0.5})`; ctx.fillRect(x * 64 + 3, y * 64 + 3, 58, 58); }
    }
  });
  glassEmis.wrapS = glassEmis.wrapT = THREE.RepeatWrapping;
  const glassMat = (rx, ry) => {
    const m = new THREE.MeshStandardMaterial({ map: glassTex.clone(), emissiveMap: glassEmis.clone(), emissive: 0x000000, metalness: 0.35, roughness: 0.12, ...env });
    m.map.repeat.set(rx, ry); m.emissiveMap.repeat.set(rx, ry); m.map.needsUpdate = m.emissiveMap.needsUpdate = true;
    return m;
  };
  const nightMats = [];
  if (LY.osm) { const o = buildOsmScenery(root, LY, mats, { playerStand: opts.playerStand ?? -1, nightMats, quality }); LY.tower = o.towerPos; }
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xc9ccd0, metalness: 0.7, roughness: 0.32 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xe4dccb, roughness: 0.8 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x3b3f45, roughness: 0.7 });

  const placeBox = (u, w, lu, lw, h, mat, y = 0, cast = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(lw, h, lu), mat);
    const [x, z] = L(u, w); m.position.set(x, y + h / 2, z);
    m.castShadow = cast; m.receiveShadow = true; root.add(m); return m;
  };

  for (const T of LY.terminals) {
    if (T.type === 'glass')  {
    const u0 = T.u0, u1 = T.u1, uc = (u0 + u1) / 2, lu = u1 - u0, F = T.w, B = T.w - 70;
    const gm = glassMat(lu / 12, 3); nightMats.push(gm);
    placeBox(uc, B, lu, 140, 22, wallMat);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(lu, 22), gm);
    const [fx, fz] = L(uc, F + 0.1); front.position.set(fx, 11, fz); front.rotation.y = Math.PI / 2; root.add(front);
    // السقف المنحني
    const shape = new THREE.Shape();
    shape.moveTo(-82, 0); shape.quadraticCurveTo(0, 26, 82, 0); shape.lineTo(82, -2); shape.quadraticCurveTo(0, 23, -82, -2); shape.closePath();
    const rg = new THREE.ExtrudeGeometry(shape, { depth: lu + 20, bevelEnabled: false, curveSegments: 24 });
    rg.translate(0, 0, -(lu + 20) / 2);
    const roof = new THREE.Mesh(rg, roofMat);
    const [rx, rz] = L(uc, B); roof.position.set(rx, 22, rz);
    roof.castShadow = true; roof.receiveShadow = true; root.add(roof);
    // أعمدة تحمل بروز السقف + قوائم زجاج رأسية
    const colMat = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, metalness: 0.5, roughness: 0.3 });
    const nCol = Math.floor(lu / 24);
    const cols = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.6, 0.6, 24, 12).translate(0, 12, 0), colMat, nCol + 1);
    for (let i = 0; i <= nCol; i++) { const [x, z] = L(u0 + i * 24, F + 8); cols.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, z)); }
    cols.castShadow = true; root.add(cols);
    const nM = Math.floor(lu / 4);
    const mull = new THREE.InstancedMesh(new THREE.BoxGeometry(0.35, 22, 0.5).translate(0, 11, 0), colMat, nM + 1);
    for (let i = 0; i <= nM; i++) { const [x, z] = L(u0 + i * 4, F + 0.3); mull.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, z)); }
    root.add(mull);
    for (const hy of [7.5, 15]) { const fl = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.5, lu), colMat); const [x, z] = L(uc, F + 0.5); fl.position.set(x, hy, z); root.add(fl); }
    // لافتة
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(160, lu * 0.6), 12), new THREE.MeshStandardMaterial({
      map: canvasTex(1024, 102, (ctx, w, h) => {
        ctx.fillStyle = '#0d2238'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 62px Tahoma, Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(T.sign || 'TERMINAL', w / 2, h / 2 + 4);
      }), emissive: 0xffffff, emissiveIntensity: 0.25,
    }));
    const [sx, sz] = L(uc, F + 0.6); sign.position.set(sx, 27, sz); sign.rotation.y = Math.PI / 2; root.add(sign);
    nightMats.push(sign.material);
  }
    else if (T.type === 'saw')   {
    const u0 = T.u0, u1 = T.u1, uc = (u0 + u1) / 2, lu = u1 - u0, F = T.w;
    const gm = glassMat(lu / 12, 2); nightMats.push(gm);
    placeBox(uc, F - 70, lu, 140, 18, wallMat);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(lu, 18), gm);
    const [fx, fz] = L(uc, F + 0.1); front.position.set(fx, 9, fz); front.rotation.y = Math.PI / 2; root.add(front);
    for (let u = u0; u < u1; u += 40) {
      const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(40, 0); sh.lineTo(40, 9); sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: 140, bevelEnabled: false });
      const m = new THREE.Mesh(g, roofMat);
      m.rotation.y = Math.PI / 2;
      const [x, z] = L(u + 40, F);
      m.position.set(x, 18, z); m.castShadow = true; root.add(m);
    }
  }
    else   {
    placeBox((T.u0 + T.u1) / 2, T.w - 55, T.u1 - T.u0, 110, 14, new THREE.MeshStandardMaterial({ color: 0xd9c9a6, roughness: 0.85 }));
    for (let u = T.u0 + 10; u <= T.u1 - 10; u += 20) {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(6, 1.2, 8, 16, Math.PI), wallMat);
      const [x, z] = L(u, T.w + 1); arch.position.set(x, 8, z); arch.rotation.y = -Math.PI / 2 + Math.PI / 2; root.add(arch);
    }
  }
  }
  // مبنى انتظار السيارات متعدد الطوابق
  if (LY.garage) { const [u, w, lu, lw, h] = LY.garage; placeBox(u, w, lu, lw, h, new THREE.MeshStandardMaterial({ color: 0xbdb6a8, roughness: 0.9 })); }

  // برج المراقبة
  const tower = new THREE.Group();
  {
    const shaftMat = new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.55 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(16, 18, 12, 32), wallMat);
    base.position.y = 6;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 6.2, 82, 32), shaftMat); shaft.position.y = 53;
    const fins = [];
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(1.2, 78, 6), shaftMat);
      f.position.set(Math.cos(i * Math.PI / 2) * 5, 51, Math.sin(i * Math.PI / 2) * 5); f.rotation.y = -i * Math.PI / 2;
      fins.push(f);
    }
    const under = new THREE.Mesh(new THREE.CylinderGeometry(10.5, 5, 7, 16), shaftMat); under.position.y = 97.5;
    const cabGlass = new THREE.MeshStandardMaterial({ color: 0x0e2a30, metalness: 0.9, roughness: 0.05, emissive: 0x000000, ...env });
    nightMats.push(cabGlass);
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(12, 10.5, 6.5, 8, 1, true), cabGlass); cab.position.y = 104.2;
    const roofT = new THREE.Mesh(new THREE.CylinderGeometry(9, 13.5, 2.5, 8), roofMat); roofT.position.y = 108.7;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 14, 6), darkMat); mast.position.y = 117;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(2.6, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 })); dome.position.set(4, 111.5, 0);
    tower.add(base, shaft, ...fins, under, cab, roofT, mast, dome);
    tower.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const [x, z] = L(LY.tower[0], LY.tower[1]); tower.position.set(x, 0, z);
    root.add(tower);
    addLightLocalTower: {
      const [x2, z2] = L(LY.tower[0], LY.tower[1]);
      lights.pos.push(x2, 124.2, z2); lights.col.push(1, 0.1, 0.05); lights.size.push(3); lights.flash.push(0.25);
    }
  }

  // الحظائر بأسقف مقوسة
  const hangarMat = new THREE.MeshStandardMaterial({ color: 0xdfe3e6, metalness: 0.5, roughness: 0.4 });
  const doorTex = canvasTex(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#9aa3ab'; ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) { ctx.fillStyle = x % 64 ? '#8a939b' : '#6b737a'; ctx.fillRect(x, 0, 3, h); }
    ctx.fillStyle = '#1d3b6e'; ctx.fillRect(0, 0, w, 26);
  });
  for (const [u, w0] of LY.hangars) {
    const w = w0 < 0 ? w0 : w0; const flip = w0 < 0;
    const g = new THREE.CylinderGeometry(60, 60, 110, 32, 1, false, 0, Math.PI);
    const m = new THREE.Mesh(g, hangarMat);
    m.rotation.z = Math.PI / 2; m.rotation.x = 0;
    const wrap = new THREE.Group(); wrap.add(m);
    m.scale.set(0.45, 1, 1);
    const [x, z] = L(u, w); wrap.position.set(x, 0, z);
    m.castShadow = true; m.receiveShadow = true;
    root.add(wrap);
    const dg = new THREE.CircleGeometry(60, 32, 0, Math.PI);
    const door = new THREE.Mesh(dg, new THREE.MeshStandardMaterial({ map: doorTex, metalness: 0.5, roughness: 0.45 }));
    door.scale.y = 0.45;
    const [dx, dz] = L(u, flip ? w + 55.1 : w - 55.1); door.position.set(dx, 0, dz); door.rotation.y = flip ? Math.PI / 2 : -Math.PI / 2; root.add(door);
    const back = new THREE.Mesh(dg, hangarMat); back.scale.y = 0.45; const [bx, bz] = L(u, flip ? w - 55.1 : w + 55.1); back.position.set(bx, 0, bz); back.rotation.y = flip ? -Math.PI / 2 : Math.PI / 2; root.add(back);
  }
  // مباني الشحن والخدمات
  if (LY.cargo) placeBox(...LY.cargo, new THREE.MeshStandardMaterial({ color: 0xc8c2b4, roughness: 0.7 }));
  if (LY.fire) placeBox(...LY.fire, new THREE.MeshStandardMaterial({ color: 0xb84030, roughness: 0.7 }));
  // خزانات الوقود
  const tankMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f2, metalness: 0.3, roughness: 0.35 });
  if (LY.tanks) for (let i = 0; i < 6; i++) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 16, 32), tankMat);
    const [x, z] = L(LY.tanks[0] + (i % 3) * 40, LY.tanks[1] + Math.floor(i / 3) * 40); t.position.set(x, 8, z); t.castShadow = true; root.add(t);
  }
  // رادار دوار
  const radar = new THREE.Group();
  {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 3, 24, 6), new THREE.MeshStandardMaterial({ color: 0xa83020, roughness: 0.6 }));
    leg.position.y = 12; radar.add(leg);
    const ant = new THREE.Mesh(new THREE.BoxGeometry(14, 4, 1.2), new THREE.MeshStandardMaterial({ color: 0xeeeeee, metalness: 0.4, roughness: 0.4 }));
    ant.position.y = 27; ant.rotation.x = 0.25;
    const spin = new THREE.Group(); spin.add(ant); radar.add(spin); radar.userData.spin = spin;
    const [x, z] = L(...(LY.radar || [LY.tower[0] + 400, LY.tower[1] - 150])); radar.position.set(x, 0, z); root.add(radar);
    radar.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  }
  // أكياس الرياح
  const sockTex = canvasTex(256, 64, (ctx) => { for (let i = 0; i < 5; i++) { ctx.fillStyle = i % 2 ? '#fff' : '#ff4010'; ctx.fillRect(i * 51.2, 0, 51.2, 64); } });
  const socks = [];
  for (const rw of RUNWAYS) for (const u of [rw.u0 + 300, rw.u1 - 300]) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 6, 6), darkMat); pole.position.y = 3; g.add(pole);
    const sg = new THREE.CylinderGeometry(0.45, 0.2, 3.6, 12, 1, true); sg.rotateZ(Math.PI / 2); sg.translate(1.8, 0, 0);
    const sock = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ map: sockTex, side: THREE.DoubleSide, roughness: 0.9 }));
    sock.position.y = 6; g.add(sock); g.userData.sock = sock;
    const [x, z] = L(u, rw.w - 90); g.position.set(x, 0, z); root.add(g); socks.push(g);
  }
  // هوائيات ILS
  for (const rw of RUNWAYS) for (const end of [0, 1]) {
    const u = end === 0 ? rw.u1 + 300 : rw.u0 - 300;
    for (let k = -10; k <= 10; k++) {
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.5, 0.3), new THREE.MeshStandardMaterial({ color: 0xd04020 }));
      const [x, z] = L(u, rw.w + k * 2.5); a.position.set(x, 1.25, z); root.add(a);
    }
  }

  // ---------- نخيل وسيارات ----------
  if (LY.palms) root.add(buildPalms(quality, LY.palms));
  const cars = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 1.4, 4.4).translate(0, 0.7, 0), new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.6 }), 1400);
  {
    const m = new THREE.Matrix4(); const cc = new THREE.Color(); let n = 0;
    const pal = [0xffffff, 0x101010, 0x8a8f96, 0xb02020, 0x1a3060, 0xc8c8c8, 0xe8d040];
    for (const [uc, wc, lu0, lw0] of LY.parks) { const lu = lu0 - 20, lw = lw0 - 10;
      for (let u = uc - lu / 2 + 4; u < uc + lu / 2 - 4; u += 2.8) for (let w = wc - lw / 2 + 5; w < wc + lw / 2 - 5; w += 6.5) {
        if (R() < 0.3 || n >= 1400) continue;
        const [x, z] = L(u, w);
        m.makeRotationY(-Math.PI / 2 + (R() - 0.5) * 0.1); m.setPosition(x, 0.02, z);
        cars.setMatrixAt(n, m); cars.setColorAt(n, cc.setHex(pal[Math.floor(R() * pal.length)])); n++;
      }
    }
    cars.count = n; cars.castShadow = true; root.add(cars);
  }

  const details = addAirportDetails(root, { STANDS, STAND_W, RUNWAYS, LY, addLight, playerStand: opts.playerStand ?? -1, parkedSet: opts.parkedSet || new Set(), quality });

  // ---------- الإضاءة ----------
  const lgeo = new THREE.BufferGeometry();
  lgeo.setAttribute('position', new THREE.Float32BufferAttribute(lights.pos, 3));
  lgeo.setAttribute('color', new THREE.Float32BufferAttribute(lights.col, 3));
  lgeo.setAttribute('size', new THREE.Float32BufferAttribute(lights.size, 1));
  lgeo.setAttribute('flash', new THREE.Float32BufferAttribute(lights.flash, 1));
  const lmat = lightPointsMaterial();
  const pts = new THREE.Points(lgeo, lmat); pts.frustumCulled = false; root.add(pts);

  // PAPI ديناميكي
  const papiList = [];
  for (const rw of RUNWAYS) for (const end of [0, 1]) for (const p of rw['papi' + end]) papiList.push({ ...p, rw, end });
  const pgeo = new THREE.BufferGeometry();
  const ppos = [];
  for (const p of papiList) { const [x, z] = L(p.u, p.w); ppos.push(x, 1.1, z); }
  pgeo.setAttribute('position', new THREE.Float32BufferAttribute(ppos, 3));
  pgeo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(papiList.length * 3), 3));
  pgeo.setAttribute('size', new THREE.Float32BufferAttribute(new Float32Array(papiList.length).fill(2.2), 1));
  pgeo.setAttribute('flash', new THREE.Float32BufferAttribute(new Float32Array(papiList.length), 1));
  const papiMat = lightPointsMaterial();
  const papi = new THREE.Points(pgeo, papiMat); papi.frustumCulled = false; root.add(papi);

  // ضوء دوار (beacon) للمطار
  const tmpV = new THREE.Vector3();
  return {
    root, tower, lightsMat: lmat, papiMat, ap, LY, runways: RUNWAYS,
    toWorld: (u, w) => apToWorld(ap, u, w),
    towerTop: () => tower.localToWorld(tmpV.set(0, 106, 0)).clone(),
    setNight(n) {
      lmat.uniforms.uIntensity.value = 0.25 + n * 0.85;
      papiMat.uniforms.uIntensity.value = 0.7 + n * 0.4;
      for (const m of nightMats) { m.emissive.setHex(n > 0.3 ? 0xffffff : 0x000000); m.emissiveIntensity = n * 0.5; }
      for (const k of ['concrete', 'asphalt', 'asphaltTaxi']) mats[k].userData.night.value = n;
      details.setNight(n);
    },
    update(t, dt, camPos, wind) {
      lmat.uniforms.uTime.value = t; papiMat.uniforms.uTime.value = t;
      radar.userData.spin.rotation.y += dt * 2.5;
      // PAPI: لون كل لمبة حسب زاوية الرؤية
      const col = pgeo.attributes.color;
      papiList.forEach((p, i) => {
        const wp = apToWorld(ap, p.u, p.w);
        const dx = camPos.x - wp.x, dz = camPos.z - wp.z;
        const ang = Math.atan2(camPos.y - ap.y - 1, Math.hypot(dx, dz)) / DEG;
        const k = i % 4; // 0 = الأقرب للمدرج
        const thr = [3.5, 3.17, 2.83, 2.5][k];
        const white = ang > thr;
        col.setXYZ(i, white ? 1 : 1, white ? 1 : 0.08, white ? 0.95 : 0.05);
      });
      col.needsUpdate = true;
      for (const s of socks) {
        s.rotation.y = Math.atan2(-wind.z, wind.x) + ap.hdg * DEG;
        const sp = Math.min(1, wind.length() / 8);
        s.userData.sock.rotation.z = -(1 - sp) * 1.1 + Math.sin(t * 3 + s.id) * 0.05;
      }
    },
  };
}

function buildPalms(quality, P) {
  const g = new THREE.Group();
  const N = [150, 300, 500, 700][quality] || 500;
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 9, 7, 4); trunkGeo.translate(0, 4.5, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6d5236, roughness: 1 });
  // سعفة بخامة شفافة
  const leafTex = canvasTex(256, 64, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#3d5a1e'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
    for (let x = 6; x < w; x += 5) {
      const l = (1 - x / w) * 26 + 6;
      ctx.strokeStyle = `rgb(${50 + (x % 20)},${95 + (x % 30)},${30})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, h / 2); ctx.lineTo(x + 8, h / 2 - l); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, h / 2); ctx.lineTo(x + 8, h / 2 + l); ctx.stroke();
    }
  });
  const leafMat = new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.8 });
  const leafGeos = [];
  for (let i = 0; i < 9; i++) {
    const lg = new THREE.PlaneGeometry(4.2, 1.1, 6, 1);
    const p = lg.attributes.position;
    for (let k = 0; k < p.count; k++) { const x = p.getX(k) + 2.1; p.setX(k, x); p.setY(k, p.getY(k) - x * x * 0.07); }
    lg.rotateX(-Math.PI / 2 + 0.3);
    lg.rotateY((i / 9) * Math.PI * 2);
    lg.translate(0, 9, 0);
    leafGeos.push(lg);
  }
  const crown = mergeGeometries(leafGeos);
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, N);
  const leaves = new THREE.InstancedMesh(crown, leafMat, N);
  const r = rng(11); const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const s = new THREE.Vector3(); const p = new THREE.Vector3();
  let n = 0;
  const spots = [];
  for (let u = P.u0; u <= P.u1; u += 22) for (const w of P.ws) spots.push([u, w]);
  if (P.extra) for (let w = -1300; w < -700; w += 25) spots.push([-1720, w]);
  while (spots.length > N) spots.splice(Math.floor(r() * spots.length), 1);
  for (const [u, w] of spots) {
    const sc = 0.8 + r() * 0.5;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.28);
    m.compose(p.set(w, 0, -u), q, s.set(sc, sc, sc));
    trunks.setMatrixAt(n, m); leaves.setMatrixAt(n, m); n++;
  }
  trunks.count = leaves.count = n;
  trunks.castShadow = leaves.castShadow = true;
  g.add(trunks, leaves);
  return g;
}


