// التضاريس: صحراء القاهرة، وادي النيل، المقطم، المدينة، الأهرامات
import * as THREE from 'three';
import { fbm, clamp, lerp, rng, makeCanvas, DEG } from './util.js';

export const RWY_HDG = 48.97;              // true heading of Cairo runways 05L/C/R (from OpenStreetMap)
const RC = Math.cos(RWY_HDG * DEG), RS = Math.sin(RWY_HDG * DEG);
// The Cairo scenery (terrain, Nile, city, pyramids) is authored in an older frame whose origin lies
// 800 m west and 1157 m north of the current world origin (runway 05C midpoint).
export const OLD_DX = 800, OLD_DZ = 1157;
export const WATER_LEVEL = -97;            // النيل ≈ 19م فوق سطح البحر (المطار 116م)
export const AIRPORT_ELEV_FT = 382;

const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// تحويل من إحداثيات العالم لإحداثيات المطار (u على طول المدرج، w عرضياً)
export function toAirport(x, z) {
  // اتجاه المدرج d=(sin,-cos) واليمين n=(cos,sin)
  return { u: x * RS - z * RC, w: x * RC + z * RS };
}
export function fromAirport(u, w) {
  return { x: u * RS + w * RC, z: -u * RC + w * RS };
}

export function riverX(z) { return -17400 + 700 * Math.sin(z / 6000) + 300 * Math.sin(z / 2300 + 1); }

export function airportMask(xo, zo) { // old-frame coordinates
  const { u, w } = toAirport(xo - OLD_DX, zo - OLD_DZ);
  const e = Math.sqrt(((u + 1300) / 5500) ** 2 + ((w + 650) / 3300) ** 2);
  return ss(1.0, 1.55, e); // 0 داخل المطار
}

function cairoHeight(x, z) {
  const dunes = fbm(x / 4200, z / 4200, 4) * 38 + fbm(x / 900 + 5.3, z / 900 - 2.1, 3) * 7;
  const valley = ss(-6500, -12500, x);
  const plateau = ss(-21800, -25500, x);
  let h = dunes * (1 - valley * 0.9) + valley * -96;
  h += plateau * (62 + dunes * 0.4);
  // جبل المقطم
  const mx = x + 12500, mz = z - 11500;
  const mok = Math.exp(-(mx * mx) / (2 * 2300 * 2300) - (mz * mz) / (2 * 3400 * 3400));
  h += mok * (175 + fbm(x / 700, z / 700, 3) * 40);
  // مجرى النيل
  const d = Math.abs(x - riverX(z));
  const carve = (1 - ss(260, 650, d)) * valley;
  h = lerp(h, WATER_LEVEL - 5, carve);
  // تسطيح منطقة المطار
  const am = airportMask(x, z);
  h = lerp(0, h, am);
  // هضبة الأهرامات المستوية
  const px = x + 27000, pz = z - 15500;
  const pd = Math.sqrt(px * px + pz * pz);
  const flat = 1 - ss(900, 1600, pd);
  h = lerp(h, -40, flat);
  return h;
}

// ---------- multi-region ground ----------
export const FAR = { y: -30 };
// texture-space origin (keeps UVs small and precise far from Cairo)
export const TEXO = { value: new THREE.Vector2(0, 0) };
export const PATCHES = []; // { x, z, y, r, sea: { dx, dz, dist } }
const CX = -10000 - OLD_DX, CZ = 6000 - OLD_DZ, CH = 62000;
export function inCairo(x, z) { return Math.abs(x - CX) < CH && Math.abs(z - CZ) < CH; }
function patchHeight(p, dx, dz, d) {
  let h = p.y;
  if (d > 7500) h += fbm(dx / 3000 + 3, dz / 3000, 3) * 14 * Math.min(1, (d - 7500) / 5000);
  h = lerp(h, p.y - 3, ss(p.r - 3000, p.r, d));
  if (p.sea) {
    const sd = dx * p.sea.dx + dz * p.sea.dz - p.sea.dist;
    h = lerp(h, p.y - 9, ss(-350, 0, sd));
  }
  return h;
}
export function getHeight(x, z) {
  if (inCairo(x, z)) return cairoHeight(x + OLD_DX, z + OLD_DZ);
  for (const p of PATCHES) {
    const dx = x - p.x, dz = z - p.z, d2 = dx * dx + dz * dz;
    if (d2 < p.r * p.r) {
      const h = patchHeight(p, dx, dz, Math.sqrt(d2));
      return p.sea && h < p.y - 2.5 ? p.y - 2.5 : h;
    }
  }
  return FAR.y;
}

export function cityMask(x, z) {
  if (x > -5200 || x < -25000 || z < -14000 || z > 32000) return 0;
  const am = airportMask(x, z);
  if (am < 0.98) return 0;
  const d = Math.abs(x - riverX(z));
  if (d < 420) return 0;
  // تجمعات عمرانية: وسط البلد، مصر الجديدة، مدينة نصر، الجيزة
  const centers = [[-16800, 8300, 6500, 1], [-8700, 3300, 3800, 0.9], [-6700, 6600, 3200, 0.85], [-20500, 11000, 5000, 0.85],
    [-14500, -2000, 5000, 0.7], [-18000, 20000, 6000, 0.7], [-11000, 15500, 2600, 0.5]];
  let m = 0;
  for (const [cx, cz, r, k] of centers) {
    const dd = Math.hypot(x - cx, z - cz) / r;
    m = Math.max(m, k * Math.exp(-dd * dd * 1.2));
  }
  m *= 0.75 + 0.5 * fbm(x / 1500, z / 1500, 2);
  // ابعد عن الأهرامات والمقطم العالي
  if (Math.hypot(x + 27000, z - 15500) < 2200) m = 0;
  const h = cairoHeight(x, z);
  if (h > -40 && x < -9000) m *= 0.2;
  return clamp(m, 0, 1);
}

// ---------- التضاريس ----------
// satellite base map (NASA Blue Marble NG) + land/water mask, lon 20..60E, lat 16..44N
export const EARTH = { map: { value: null }, water: { value: null }, on: { value: 0 } };
const GEO_GLSL = `
uniform sampler2D uEarth; uniform sampler2D uWater; uniform float uEarthOn;
vec2 geoUV(vec2 w) {
  const float R = 6371000.0, P1 = ${(30.11149935 * Math.PI / 180).toFixed(9)}, L1 = ${(31.4139319 * Math.PI / 180).toFixed(9)};
  float d = length(w) / R; float brg = atan(w.x, -w.y);
  float sp = sin(P1) * cos(d) + cos(P1) * sin(d) * cos(brg);
  float lat = asin(clamp(sp, -1.0, 1.0));
  float lon = L1 + atan(sin(brg) * sin(d) * cos(P1), cos(d) - sin(P1) * sp);
  return vec2((degrees(lon) - 20.0) / 40.0, (degrees(lat) - 16.0) / 28.0);
}`;

export function terrainMaterial(tex, holes = null, detail = true) {
  const mat = new THREE.MeshStandardMaterial({
    map: tex.sand.map, normalMap: tex.sand.normal, roughnessMap: tex.sand.rough,
    normalScale: new THREE.Vector2(1.2, 1.2), roughness: 1, metalness: 0, vertexColors: true,
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.rockMap = { value: tex.rock.map };
    sh.uniforms.uTexO = TEXO;
    sh.uniforms.uEarth = EARTH.map; sh.uniforms.uWater = EARTH.water; sh.uniforms.uEarthOn = EARTH.on;
    if (holes) sh.uniforms.uHoles = { value: holes };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWP;\nvarying vec3 vMask;\nuniform vec2 uTexO;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (mat3(modelMatrix) * position).xz + (modelMatrix[3].xz - uTexO); vMask = color;');
    const nb = THREE.ShaderChunk.normal_fragment_begin.replaceAll('vNormalMapUv', 'tUV');
    const nm = THREE.ShaderChunk.normal_fragment_maps.replaceAll('vNormalMapUv', 'tUV');
    const rm = THREE.ShaderChunk.roughnessmap_fragment.replaceAll('vRoughnessMapUv', 'tUV');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWP;\nvarying vec3 vMask;\nuniform sampler2D rockMap;\nuniform vec2 uTexO;' + GEO_GLSL + (holes ? '\nuniform vec4 uHoles[6];' : ''))
      .replace('void main() {', 'void main() {\n vec2 tUV = vWP / 28.0;' + (holes ? `\n vec2 wpa = vWP + uTexO;\n if (abs(wpa.x - (${CX}.0)) < ${CH - 1500}.0 && abs(wpa.y - ${CZ}.0) < ${CH - 1500}.0) discard;\n for (int i = 0; i < 6; i++) { if (uHoles[i].z > 0.0 && distance(wpa, uHoles[i].xy) < uHoles[i].z - 50.0) discard; }` : ''))
      .replace('#include <color_fragment>', '')
      .replace('#include <map_fragment>', `
        vec4 sA = texture2D(map, tUV);
        vec4 sB = texture2D(map, vWP / 310.0 + 0.37);
        vec4 sC = texture2D(map, vWP / 2900.0);
        vec3 sand = sA.rgb * 0.55 + sB.rgb * 0.3 + sC.rgb * 0.15;
        vec3 rk = texture2D(rockMap, vWP / 75.0).rgb * 0.6 + texture2D(rockMap, vWP / 700.0).rgb * 0.4;
        vec3 c = mix(sand, rk * vec3(0.95,0.88,0.80), clamp(vMask.r,0.0,1.0));
        float agri = clamp(vMask.b - 1.2, 0.0, 1.0);
        float tint = min(vMask.b, 1.15);
        vec3 urban = vec3(0.36,0.33,0.30) * (0.75 + 0.5 * sB.r);
        c = mix(c, urban, vMask.g * 0.85);
        vec3 green = vec3(0.16,0.24,0.09) * (0.7 + 0.6 * sB.g);
        c = mix(c, green, agri * (1.0 - vMask.g));
        vec3 cProc = c * tint * 0.82;
        float wMask = 0.0, nearDetail = 1.0;
        if (uEarthOn > 0.5) {
          vec2 euv = geoUV(vWP + uTexO);
          if (euv.x > 0.0 && euv.x < 1.0 && euv.y > 0.0 && euv.y < 1.0) {
            vec3 sat = texture2D(uEarth, euv).rgb;
            // fine detail from the ground textures, normalised so the satellite colour stays the average
            // fine 28 m texture only close up (it tiles visibly from the air); larger scales further out
            float nearF = 1.0 - smoothstep(350.0, 2500.0, length(vViewPosition));
            vec3 dfar = texture2D(map, vWP / 1300.0 + 0.71).rgb * 0.5 + sB.rgb * 0.2 + sC.rgb * 0.3;
            vec3 dmix = mix(dfar, sA.rgb * 0.55 + sB.rgb * 0.3 + sC.rgb * 0.15, nearF);
            float dl = dot(dmix, vec3(0.333)) / 0.285;
            float rkL = dot(rk, vec3(0.333)) / 0.2;
            float det = mix(dl, rkL, clamp(vMask.r, 0.0, 1.0) * 0.5 * nearF);
            vec3 cs = sat * mix(1.0, det, mix(0.3, 0.6, nearF)) * 0.95;
            nearDetail = nearF;
            cs = mix(cs, urban, vMask.g * 0.35);
            wMask = smoothstep(0.35, 0.65, texture2D(uWater, euv).r);
            // shallow coastal water lighter and greener, open sea deep blue
            float shallow = 1.0 - smoothstep(0.65, 1.0, texture2D(uWater, euv).r);
            vec3 sea = mix(vec3(0.004, 0.022, 0.045), vec3(0.02, 0.09, 0.10), shallow * 0.7);
            cProc = mix(cs, sea, wMask);
          }
        }
        diffuseColor.rgb *= cProc;
      `)
      .replace('#include <normal_fragment_begin>', nb)
      .replace('#include <normal_fragment_maps>', nm + '\n normal = normalize(mix(normal, nonPerturbedNormal, max(wMask, 1.0 - nearDetail)));')
      .replace('#include <roughnessmap_fragment>', rm + '\n roughnessFactor = mix(roughnessFactor, 0.5, wMask);');
  };
  if (!detail) { mat.normalMap = null; mat.roughnessMap = null; }
  return mat;
}

export function buildTerrain(scene, tex, quality) {
  const SIZE = 130000, SEG = quality >= 3 ? 640 : quality === 2 ? 440 : 300;
  const cx = -10000, cz = 6000;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + cx, z = pos.getZ(i) + cz;
    const h = cairoHeight(x, z);
    pos.setXYZ(i, x, h, z);
  }
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const slope = 1 - nrm.getY(i);
    const mokD = Math.hypot(x + 12500, z - 11500);
    let rock = clamp(slope * 9, 0, 1) + (mokD < 6000 ? 0.45 : 0) + clamp(fbm(x / 2500 + 9, z / 2500, 3) * 1.4 - 0.2, 0, 0.6);
    const city = cityMask(x, z);
    const valley = ss(-6500, -12500, x);
    const river = 1 - ss(500, 1400, Math.abs(x - riverX(z)));
    // أراضي زراعية خضراء على ضفاف النيل
    const agri = valley * river * 0.9;
    const tint = 0.88 + 0.22 * fbm(x / 6000, z / 6000, 3);
    col[i * 3] = clamp(rock, 0, 1);
    col[i * 3 + 1] = clamp(city * 1.4, 0, 1);
    col[i * 3 + 2] = tint + agri * 10; // >1 تعني زراعة
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeBoundingSphere();

  const mat = terrainMaterial(tex);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(-OLD_DX, 0, -OLD_DZ);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  scene.add(mesh);

  return mesh;
}

// ---------- النيل ----------
export function buildNile(scene, envMap) {
  const pts = [], N = 400, z0 = -60000, z1 = 70000;
  const posArr = [], uv = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const z = lerp(z0, z1, i / N);
    const xc = riverX(z);
    const w = 330 + 60 * Math.sin(z / 3100);
    posArr.push(xc - w, WATER_LEVEL, z, xc + w, WATER_LEVEL, z);
    uv.push(0, z / 400, 1, z / 400);
    if (i < N) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  // خريطة موجات إجرائية
  const [c, ctx] = makeCanvas(512, 512);
  const img = ctx.createImageData(512, 512);
  const r = rng(77);
  const hgt = new Float32Array(512 * 512);
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    let v = 0;
    for (let k = 1; k <= 4; k++) {
      v += Math.sin((x / 512) * Math.PI * 2 * k * 3 + k * 1.7) * Math.cos((y / 512) * Math.PI * 2 * k * 4 + k) / k;
    }
    hgt[y * 512 + x] = v + r() * 0.15;
  }
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    const hx = hgt[y * 512 + ((x + 1) & 511)] - hgt[y * 512 + ((x + 511) & 511)];
    const hy = hgt[((y + 1) & 511) * 512 + x] - hgt[((y + 511) & 511) * 512 + x];
    const i = (y * 512 + x) * 4;
    img.data[i] = 128 + hx * 60; img.data[i + 1] = 128 + hy * 60; img.data[i + 2] = 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const nt = new THREE.CanvasTexture(c);
  nt.wrapS = nt.wrapT = THREE.RepeatWrapping; nt.repeat.set(6, 1);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x1a3c40, roughness: 0.06, metalness: 0.35, normalMap: nt,
    normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.3,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(-OLD_DX, 0, -OLD_DZ);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return { mesh, update: (t) => { nt.offset.set(t * 0.01, t * 0.03); } };
}

// ---------- المدينة: عمارات بنوافذ إجرائية تضيء ليلاً ----------
export function buildCity(scene, quality) {
  const COUNT = [4000, 9000, 16000, 24000][quality] || 16000;
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);
  const uni = { night: { value: 0 } };
  const mat = cityBuildingMaterial(uni);
  const inst = new THREE.InstancedMesh(geo, mat, COUNT);
  const r = rng(2024);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const colors = [0xb8a588, 0xa99577, 0xc2b296, 0x9c876a, 0xb3a189, 0x8f7c64, 0xc9bfac, 0xa68e73, 0x8a7d70, 0x7d6a58];
  const cobj = new THREE.Color();
  let n = 0, tries = 0;
  const yAxis = new THREE.Vector3(0, 1, 0);
  while (n < COUNT && tries < COUNT * 60) {
    tries++;
    const x = -25000 + r() * 20000, z = -14000 + r() * 46000;
    const mk = cityMask(x, z);
    if (mk < 0.3 || r() > mk) continue;
    const dCenter = Math.hypot(x + 16800, z - 8300);
    let hgt = 9 + r() * 28 * (0.4 + mk);
    if (dCenter < 3500 && r() < 0.25) hgt = 40 + r() * 110;
    if (r() < 0.02) hgt += 50;
    const w = 16 + r() * 34, d = 16 + r() * 40;
    const y = getHeight(x, z) - 1;
    // اتجاه الشوارع شبكي تقريباً
    q.setFromAxisAngle(yAxis, (Math.floor(r() * 2) * 90 + 8 + (r() - 0.5) * 10) * DEG);
    m.compose(p.set(x, y, z), q, s.set(w, hgt, d));
    inst.setMatrixAt(n, m);
    cobj.setHex(colors[Math.floor(r() * colors.length)]).multiplyScalar(0.85 + r() * 0.25);
    inst.setColorAt(n, cobj);
    n++;
  }
  inst.count = n;
  inst.instanceMatrix.needsUpdate = true;
  inst.frustumCulled = false;
  inst.position.set(-OLD_DX, 0, -OLD_DZ);
  scene.add(inst);

  // برج القاهرة (معلم مميز على جزيرة الزمالك)
  const towerX = riverX(7800) + 60, towerZ = 7800;
  const tw = new THREE.Group();
  const lattice = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 7.5, 150, 24, 8, true),
    new THREE.MeshStandardMaterial({ color: 0xb7aa92, roughness: 0.6, side: THREE.DoubleSide }));
  lattice.position.y = 75;
  const top = new THREE.Mesh(new THREE.CylinderGeometry(11, 7, 18, 24), new THREE.MeshStandardMaterial({ color: 0x9aa7b0, roughness: 0.2, metalness: 0.6 }));
  top.position.y = 155;
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 2, 25, 8), new THREE.MeshStandardMaterial({ color: 0xcccccc }));
  spire.position.y = 176;
  tw.add(lattice, top, spire);
  tw.position.set(towerX - OLD_DX, WATER_LEVEL + 1, towerZ - OLD_DZ);
  scene.add(tw);
  return { inst, uni };
}

// ---------- أهرامات الجيزة ----------
export function buildPyramids(scene, tex) {
  const [c, ctx] = makeCanvas(256, 1024);
  ctx.fillStyle = '#c9b089'; ctx.fillRect(0, 0, 256, 1024);
  const r = rng(5);
  for (let y = 0; y < 1024; y += 8) {
    ctx.fillStyle = `rgba(80,60,35,${0.35 + r() * 0.2})`; ctx.fillRect(0, y, 256, 2);
    for (let x = 0; x < 256; x += 10 + r() * 20) {
      ctx.fillStyle = `rgba(${150 + r() * 60},${125 + r() * 50},${90 + r() * 40},0.55)`;
      ctx.fillRect(x, y + 2, 9 + r() * 14, 6);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 6);
  t.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, bumpMap: t, bumpScale: 2, flatShading: true });
  const group = new THREE.Group();
  const defs = [[0, 0, 230, 139], [-330, 420, 215, 136], [-540, 880, 103, 65], [520, 120, 45, 30], [560, 200, 45, 30], [-700, 1020, 40, 26]];
  for (const [dx, dz, base, h] of defs) {
    const g = new THREE.ConeGeometry(base / Math.SQRT2, h, 4, 1);
    g.rotateY(Math.PI / 4);
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(dx, h / 2, dz);
    mesh.rotation.y = -3 * DEG;
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh);
  }
  // قمة خفرع المكسوة
  const cap = new THREE.Mesh(new THREE.ConeGeometry(30 / Math.SQRT2 * 1.0, 22, 4, 1).rotateY(Math.PI / 4),
    new THREE.MeshStandardMaterial({ color: 0xe6dcc6, roughness: 0.7, flatShading: true }));
  cap.position.set(-330, 136 - 11 + 0.3, 420); cap.rotation.y = -3 * DEG;
  group.add(cap);
  const x0 = -27000 - OLD_DX, z0 = 15500 - OLD_DZ;
  group.position.set(x0, getHeight(x0, z0) - 0.5, z0);
  scene.add(group);
  return group;
}

// ---------- سحب ----------
export function buildClouds(scene, amount) {
  const group = new THREE.Group();
  if (!amount) { scene.add(group); return group; }
  const [c, ctx] = makeCanvas(256, 256);
  const r = rng(99);
  for (let i = 0; i < 40; i++) {
    const x = 128 + (r() - 0.5) * 120, y = 140 + (r() - 0.5) * 60, rad = 30 + r() * 50;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: true, color: 0xffffff });
  const rr = rng(3);
  const N = amount === 2 ? 900 : 380;
  for (let i = 0; i < N; i++) {
    const cx = (rr() - 0.5) * 70000 - 8000, cz = (rr() - 0.5) * 70000 + 5000;
    const cy = 1400 + rr() * 900;
    const puffs = 4 + Math.floor(rr() * 6);
    for (let k = 0; k < puffs; k++) {
      const s = new THREE.Sprite(mat);
      const sz = 400 + rr() * 700;
      s.scale.set(sz, sz * 0.6, 1);
      s.position.set(cx + (rr() - 0.5) * 900, cy + (rr() - 0.5) * 150, cz + (rr() - 0.5) * 900);
      group.add(s);
    }
  }
  scene.add(group);
  return group;
}

// ---------- ground beyond the Cairo region ----------
export function buildFarGround(scene, tex) {
  const holes = Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, 0));
  const geo = new THREE.PlaneGeometry(900000, 900000, 1, 1); geo.rotateX(-Math.PI / 2);
  const col = new Float32Array(4 * 3); for (let i = 0; i < 4; i++) col.set([0.18, 0, 1.0], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(geo, terrainMaterial(tex, holes, false));
  mesh.receiveShadow = true; mesh.frustumCulled = false;
  scene.add(mesh);
  return {
    mesh, holes,
    update(camPos) {
      mesh.position.set(Math.round(camPos.x / 1000) * 1000, FAR.y, Math.round(camPos.z / 1000) * 1000);
      mesh.visible = !inCairo(camPos.x, camPos.z) || Math.abs(camPos.x - CX) > 30000 || Math.abs(camPos.z - CZ) > 30000;
    },
  };
}

// terrain disc around a non-Cairo airport
export function buildPatch(scene, ap, tex, quality) {
  const R = 30000, SEG = quality >= 3 ? 320 : 220;
  const p = { x: ap.x, z: ap.z, y: ap.y, r: R, id: ap.id };
  if (ap.sea) { const b = ap.sea.brg * DEG; p.sea = { dx: Math.sin(b), dz: -Math.cos(b), dist: ap.sea.dist }; }
  PATCHES.push(p);
  const geo = new THREE.PlaneGeometry(2 * R, 2 * R, SEG, SEG); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const dx = pos.getX(i), dz = pos.getZ(i), d = Math.hypot(dx, dz);
    const h = d < R ? patchHeight(p, dx, dz, d) : p.y - 3;
    pos.setY(i, h - p.y);
  }
  geo.computeVertexNormals();
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + ap.x, z = pos.getZ(i) + ap.z;
    const rock = clamp(fbm(x / 2500 + 9, z / 2500, 3) * 1.4 - 0.1, 0, 0.7) + (ap.elev > 1500 ? 0.35 : 0);
    col.set([clamp(rock, 0, 1), 0, 0.9 + 0.2 * fbm(x / 6000, z / 6000, 3)], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(geo, terrainMaterial(tex, null, false));
  mesh.position.set(Math.round(ap.x), ap.y, Math.round(ap.z)); mesh.receiveShadow = true;
  scene.add(mesh);
  return p;
}

// open sea beyond a straight coastline
let WATER = null;
export function waterMaterial() {
  if (WATER) return WATER;
  const [c, ctx] = makeCanvas(512, 512);
  const img = ctx.createImageData(512, 512), r = rng(78);
  const hgt = new Float32Array(512 * 512);
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    let v = 0;
    for (let k = 1; k <= 5; k++) v += Math.sin((x / 512) * Math.PI * 2 * k * 2 + k * 1.3 + y * 0.004 * k) * Math.cos((y / 512) * Math.PI * 2 * k * 3 + k) / k;
    hgt[y * 512 + x] = v + r() * 0.1;
  }
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    const hx = hgt[y * 512 + ((x + 1) & 511)] - hgt[y * 512 + ((x + 511) & 511)];
    const hy = hgt[((y + 1) & 511) * 512 + x] - hgt[((y + 511) & 511) * 512 + x];
    const i = (y * 512 + x) * 4; img.data[i] = 128 + hx * 50; img.data[i + 1] = 128 + hy * 50; img.data[i + 2] = 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const nt = new THREE.CanvasTexture(c); nt.wrapS = nt.wrapT = THREE.RepeatWrapping; nt.repeat.set(2500, 2500);
  const mat = new THREE.MeshStandardMaterial({ color: 0x0c3446, roughness: 0.16, metalness: 0.2, normalMap: nt, normalScale: new THREE.Vector2(0.8, 0.8), envMapIntensity: 0.9 });
  WATER = { mat, update: (t) => nt.offset.set(t * 0.002, t * 0.004) };
  return WATER;
}
export function buildSea(scene, ap) {
  if (!ap.sea) return null;
  const b = ap.sea.brg * DEG, dir = { x: Math.sin(b), z: -Math.cos(b) };
  const S = 500000;
  const geo = new THREE.PlaneGeometry(S, S, 1, 1); geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, waterMaterial().mat);
  mesh.position.set(ap.x + dir.x * (ap.sea.dist + S / 2), ap.y - 2.5, ap.z + dir.z * (ap.sea.dist + S / 2));
  mesh.rotation.y = -b;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

// a town / city near a destination airport
const TOWNS = {
  OMDB: { brg: 235, dist: 11000, r: 9000, tall: 0.35 }, OEJN: { brg: 185, dist: 14000, r: 9000, tall: 0.08 },
  OERK: { brg: 200, dist: 24000, r: 7000, tall: 0.08 }, LGAV: { brg: 260, dist: 20000, r: 9000, tall: 0.02 },
  LTFM: { brg: 140, dist: 24000, r: 7000, tall: 0.06 }, OJAI: { brg: 0, dist: 24000, r: 7000, tall: 0.03 },
  OLBA: { brg: 20, dist: 6000, r: 5000, tall: 0.05 }, HEBA: { brg: 40, dist: 18000, r: 6000, tall: 0.03 },
  HEGN: { brg: 340, dist: 8000, r: 4000, tall: 0.02 }, HESH: { brg: 210, dist: 9000, r: 3500, tall: 0.01 },
  HELX: { brg: 280, dist: 7000, r: 3500, tall: 0.0 }, HESN: { brg: 20, dist: 14000, r: 4000, tall: 0.01 },
};
export function buildTown(scene, ap, quality, nightUni) {
  const T = TOWNS[ap.id]; if (!T) return null;
  const N = [1200, 2500, 4500, 6500][quality] || 4500;
  const b = T.brg * DEG, cx = ap.x + Math.sin(b) * T.dist, cz = ap.z - Math.cos(b) * T.dist;
  const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
  const mat = cityBuildingMaterial(nightUni);
  const inst = new THREE.InstancedMesh(geo, mat, N);
  const r = rng(ap.x | 0), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), cc = new THREE.Color();
  const pal = ap.id === 'OMDB' ? [0xd8d2c4, 0xbfc6cc, 0x9fb0bd, 0xe6e1d6, 0x8d99a6] : [0xd8cdb8, 0xc9b99c, 0xe6dfd0, 0xb8a588, 0xa99577];
  let n = 0, tries = 0;
  while (n < N && tries < N * 20) {
    tries++;
    const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * T.r;
    const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
    const g = getHeight(x, z);
    if (g < ap.y - 2.4) continue; // in the sea
    if (Math.hypot(x - ap.x, z - ap.z) < 6500) continue; // keep the airport clear
    const core = 1 - rr / T.r;
    let h = 8 + r() * 22 * (0.5 + core);
    if (r() < T.tall * core * 2) h = 60 + r() * (ap.id === 'OMDB' ? 300 : 90);
    const w = 14 + r() * 30, d = 14 + r() * 30;
    q.setFromAxisAngle(up, (Math.floor(r() * 2) * 90 + 15) * DEG);
    m.compose(new THREE.Vector3(x, g - 1, z), q, new THREE.Vector3(w, h, d));
    inst.setMatrixAt(n, m); inst.setColorAt(n, cc.setHex(pal[Math.floor(r() * pal.length)])); n++;
  }
  inst.count = n; inst.frustumCulled = false;
  scene.add(inst);
  return inst;
}

export function cityBuildingMaterial(uni) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.night = uni.night;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vON; varying float vSeed;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wp4 = modelMatrix * instanceMatrix * vec4(transformed,1.0);
        vWP = wp4.xyz; vON = normal; vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898,78.233))) * 43758.5453);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vON; varying float vSeed; uniform float night;\nfloat h21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}')
      .replace('#include <map_fragment>', `
        float isWall = 1.0 - step(0.5, abs(vON.y));
        vec2 fc = abs(vON.x) > 0.5 ? vec2(vWP.z, vWP.y) : vec2(vWP.x, vWP.y);
        vec2 cell = fc / vec2(3.4, 3.3);
        vec2 f = fract(cell);
        float win = step(0.22, f.x) * step(f.x, 0.78) * step(0.3, f.y) * step(f.y, 0.8) * isWall;
        float groundFloor = step(vWP.y - (vWP.y - 0.0), 0.0);
        vec3 wall = diffuseColor.rgb;
        vec3 glass = vec3(0.10,0.12,0.14);
        diffuseColor.rgb = mix(wall, glass, win * 0.85);
        float rnd = h21(floor(cell) + vSeed * 31.0);
        float lit = step(0.55, rnd) * win * night;
        vec3 roof = wall * 0.75;
        diffuseColor.rgb = mix(diffuseColor.rgb, roof, 1.0 - isWall);
      `)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += lit * mix(vec3(1.0,0.72,0.38), vec3(0.85,0.9,1.0), step(0.85, rnd)) * 1.6;`);
  };
  return mat;
}
