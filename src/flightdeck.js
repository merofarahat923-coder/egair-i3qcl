// Detailed A320 flight deck (model from the FlightGear A320-family project, GPL-2.0 —
// see assets/cockpit/LICENSE.txt). Loaded asynchronously and swapped in for the procedural cockpit.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// deck-model origin inside our aircraft frame; captain eye in deck frame is (-0.45, 0.62, 0.28)
export const FD_OFFSET = new THREE.Vector3(0, 0.58, -16.13);
export const FD_EYE = new THREE.Vector3(-0.45, 1.20, -15.85);
const san = (n) => THREE.PropertyBinding.sanitizeNodeName(n);
const D = Math.PI / 180;

export async function loadFlightdeck(base, { castShadow = true, anisotropy = 4, lowTex = false } = {}) {
  const mgr = new THREE.LoadingManager();
  // phones: 1024 px textures from the m/ folder (a quarter of the graphics memory)
  if (lowTex) mgr.setURLModifier((u) => (u.endsWith('.webp') && !u.includes('/m/') ? u.replace(/([^/]+\.webp)$/, 'm/$1') : u));
  const [gltf, axes] = await Promise.all([
    new GLTFLoader(mgr).loadAsync(base + 'flightdeck.glb'),
    fetch(base + 'axes.json').then((r) => r.json()),
  ]);
  const root = gltf.scene;
  root.position.copy(FD_OFFSET);
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (m.map) { m.map.anisotropy = anisotropy; }
      m.envMapIntensity = 0.55;
      if (m.transparent) m.depthWrite = false;
    }
    o.receiveShadow = true;
    o.castShadow = castShadow && !mats.some((m) => m.transparent);
  });
  // pivots for moving parts
  const pivot = (names, axisName) => {
    const a = axes[axisName]; if (!a) return null;
    const p1 = new THREE.Vector3(...a[0]), dir = new THREE.Vector3(...a[1]).sub(p1).normalize();
    const g = new THREE.Group(); g.position.copy(p1); root.add(g);
    for (const n of names) { const o = root.getObjectByName(san(n)); if (o) { o.position.sub(p1); g.add(o); } }
    return { g, dir };
  };
  const parts = {
    stick1: pivot(['sidestick_1'], 'sidestick_1.y.axis'), stick1x: axes['sidestick_1.x.axis'],
    stick2: pivot(['sidestick_2'], 'sidestick_2.y.axis'), stick2x: axes['sidestick_2.x.axis'],
    thrL: pivot(['thr_l_body', 'thr_l_button'], 'trim.axis'),
    thrR: pivot(['thr_r_body', 'thr_r_button'], 'trim.axis'),
    flaps: pivot(['FlapsLever', 'FlapsLever_low'], 'FlapsLever.axis'),
    gear: pivot(['gear_lever', 'gear_lever_down_arrow'], 'gear_lever.axis'),
    tiller: pivot(['tiller'], 'tiller.axis'),
    tillerFo: pivot(['tillerFo'], 'tillerFo.axis'),
  };
  for (const k of ['stick1x', 'stick2x']) { const a = parts[k]; parts[k] = a ? new THREE.Vector3(...a[1]).sub(new THREE.Vector3(...a[0])).normalize() : new THREE.Vector3(0, 0, 1); }
  const screenNodes = {};
  for (const [key, n] of [['pfd', 'pfd1.screen'], ['pfd2', 'pfd2.screen'], ['nd', 'ND.screen'], ['nd2', 'ND_R.screen'], ['ewd', 'uecam.screen'], ['sd', 'lecam.screen'], ['iesi', 'iesi.screen'], ['ewd2', 'uecam.screen2']]) {
    screenNodes[key] = root.getObjectByName(san(n));
  }
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  return {
    root, screenNodes,
    pose(s) {
      const sp = THREE.MathUtils.clamp(s.pitchIn || 0, -1, 1), sr = THREE.MathUtils.clamp(s.rollIn || 0, -1, 1);
      for (const [p, ax] of [[parts.stick1, parts.stick1x], [parts.stick2, parts.stick2x]]) {
        if (!p) continue;
        qa.setFromAxisAngle(p.dir, sp * 16 * D); qb.setFromAxisAngle(ax, sr * 16 * D);
        p.g.quaternion.copy(qa).multiply(qb);
      }
      const thr = s.reverse ? -0.45 - (s.throttle || 0) * 0.35 : (s.throttle || 0);
      for (const p of [parts.thrL, parts.thrR]) if (p) p.g.quaternion.setFromAxisAngle(p.dir, thr * 45 * D);
      if (parts.flaps) parts.flaps.g.quaternion.setFromAxisAngle(parts.flaps.dir, (s.flapIdx || 0) * 14 * D);
      if (parts.gear) parts.gear.g.quaternion.setFromAxisAngle(parts.gear.dir, (s.gearHandle ? -50 : 0) * D);
      for (const p of [parts.tiller, parts.tillerFo]) if (p) p.g.quaternion.setFromAxisAngle(p.dir, -(s.steerIn || 0) * 75 * D);
    },
  };
}
