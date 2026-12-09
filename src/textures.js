// تحميل خامات PBR عالية الدقة (Poly Haven - CC0)
import * as THREE from 'three';

export async function loadTextures(renderer, onProgress) {
  const loader = new THREE.TextureLoader();
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const sets = {
    asphalt: 'asphalt_02', concrete: 'concrete_floor_02', sand: 'aerial_sand', rock: 'aerial_grass_rock',
  };
  const jobs = [];
  const out = {};
  let done = 0; const total = Object.keys(sets).length * 3;
  for (const [key, name] of Object.entries(sets)) {
    out[key] = {};
    for (const [slot, suf] of [['map', 'diff'], ['normal', 'nor_gl'], ['rough', 'rough']]) {
      jobs.push(new Promise((res) => {
        loader.load(`assets/tex/${name}_${suf}.jpg`, (t) => {
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.anisotropy = aniso;
          if (slot === 'map') t.colorSpace = THREE.SRGBColorSpace;
          out[key][slot] = t; done++; onProgress && onProgress(done / total);
          res();
        }, undefined, () => { done++; out[key][slot] = null; res(); });
      }));
    }
  }
  await Promise.all(jobs);
  return out;
}

// نسخة من خامة بتكرار مختلف
export function rep(t, x, y) {
  if (!t) return null;
  const c = t.clone();
  c.repeat.set(x, y);
  c.needsUpdate = true;
  return c;
}
