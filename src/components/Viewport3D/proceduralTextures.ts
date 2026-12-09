import * as THREE from 'three';

export interface ProceduralPbrSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export type ProceduralMaterialKind =
  | 'stucco'
  | 'wood_cladding'
  | 'membrane_roof'
  | 'gravel_roof'
  | 'roof_tiles'
  | 'concrete_ground';

const cache = new Map<ProceduralMaterialKind, ProceduralPbrSet>();

/** Générateur pseudo-aléatoire déterministe (rendu stable entre rechargements) */
function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function createCanvas(size: number) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return c;
}

/** 1. Enduit fin taloché / gratté minéral (grain fin réaliste, neutre pour teinte libre) */
function buildStuccoSet(): ProceduralPbrSet {
  const size = 512;
  const rng = makeRng(104729);
  const cMap = createCanvas(size);
  const cBump = createCanvas(size);
  const cRough = createCanvas(size);

  const ctxM = cMap.getContext('2d')!;
  const ctxB = cBump.getContext('2d')!;
  const ctxR = cRough.getContext('2d')!;

  const imgM = ctxM.createImageData(size, size);
  const imgB = ctxB.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);

  // Bruit basse fréquence (légers nuages de talochage) sur grille 32x32 interpolée bilinéairement
  const coarseN = 32;
  const coarse = new Float32Array(coarseN * coarseN);
  for (let i = 0; i < coarse.length; i += 1) coarse[i] = rng();

  const sampleCoarse = (u: number, v: number) => {
    const x = u * coarseN;
    const y = v * coarseN;
    const x0 = Math.floor(x) % coarseN;
    const y0 = Math.floor(y) % coarseN;
    const x1 = (x0 + 1) % coarseN;
    const y1 = (y0 + 1) % coarseN;
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const a = coarse[y0 * coarseN + x0];
    const b = coarse[y0 * coarseN + x1];
    const c = coarse[y1 * coarseN + x0];
    const d = coarse[y1 * coarseN + x1];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  };

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const cloud = sampleCoarse(u, v); // 0..1
      const fineGrain = rng(); // grain minéral fin 1–2 mm
      const microPit = rng() > 0.94 ? -18 : 0; // micro-aspérités enduit gratté fin

      // Albedo quasi-blanc (232..255) pour garder exactement la teinte architecturale du mur
      const mVal = Math.max(
        210,
        Math.min(255, Math.round(240 + (cloud - 0.5) * 14 + (fineGrain - 0.5) * 12 + microPit * 0.4))
      );
      imgM.data[idx] = mVal;
      imgM.data[idx + 1] = mVal - 1;
      imgM.data[idx + 2] = mVal - 3;
      imgM.data[idx + 3] = 255;

      // Bump map : relief fin de l'enduit minéral
      const bVal = Math.max(
        0,
        Math.min(255, Math.round(128 + (cloud - 0.5) * 34 + (fineGrain - 0.5) * 75 + microPit * 2.2))
      );
      imgB.data[idx] = bVal;
      imgB.data[idx + 1] = bVal;
      imgB.data[idx + 2] = bVal;
      imgB.data[idx + 3] = 255;

      // Rugosité mate minérale (0.82..0.95 -> 210..242)
      const rVal = Math.max(205, Math.min(248, Math.round(226 + (fineGrain - 0.5) * 20)));
      imgR.data[idx] = rVal;
      imgR.data[idx + 1] = rVal;
      imgR.data[idx + 2] = rVal;
      imgR.data[idx + 3] = 255;
    }
  }

  ctxM.putImageData(imgM, 0, 0);
  ctxB.putImageData(imgB, 0, 0);
  ctxR.putImageData(imgR, 0, 0);

  // Répétition calibrée en mètres (UV en mètres -> 1 tuile = 1.6 m × 1.6 m)
  return {
    map: finalizeTexture(cMap, 1 / 1.6, 1 / 1.6, true),
    bumpMap: finalizeTexture(cBump, 1 / 1.6, 1 / 1.6, false),
    roughnessMap: finalizeTexture(cRough, 1 / 1.6, 1 / 1.6, false),
  };
}

/** 2. Étanchéité toiture plate (membrane EPDM / PVC / Bitume avec lés soudés et grain fin) */
function buildMembraneRoofSet(): ProceduralPbrSet {
  const size = 512;
  const rng = makeRng(224737);
  const cMap = createCanvas(size);
  const cBump = createCanvas(size);
  const cRough = createCanvas(size);

  const ctxM = cMap.getContext('2d')!;
  const ctxB = cBump.getContext('2d')!;
  const ctxR = cRough.getContext('2d')!;

  const imgM = ctxM.createImageData(size, size);
  const imgB = ctxB.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);

  // 2 lés soudés par tuile (ex. tuile de 2 m => 1 lé par mètre)
  const strips = 2;
  const stripW = size / strips;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const inStrip = x % stripW;
      const stripIdx = Math.floor(x / stripW);

      // Joint de soudure / recouvrement de membrane (bande 6 px avec léger relief)
      const isSeam = inStrip < 5;
      const isSeamEdge = inStrip === 5 || inStrip === 6;
      const grain = rng();
      const subtleRollWave = Math.sin((y / size) * Math.PI * 6 + stripIdx) * 3;
      const stripShade = stripIdx % 2 === 0 ? 3 : -3;

      let mVal = 236 + stripShade + subtleRollWave + (grain - 0.5) * 14;
      if (isSeam) mVal -= 18;
      if (isSeamEdge) mVal += 10;
      mVal = Math.max(175, Math.min(255, Math.round(mVal)));

      imgM.data[idx] = mVal;
      imgM.data[idx + 1] = mVal;
      imgM.data[idx + 2] = mVal;
      imgM.data[idx + 3] = 255;

      let bVal = 126 + (grain - 0.5) * 38;
      if (isSeam) bVal = 185;
      else if (isSeamEdge) bVal = 82;
      bVal = Math.max(0, Math.min(255, Math.round(bVal)));

      imgB.data[idx] = bVal;
      imgB.data[idx + 1] = bVal;
      imgB.data[idx + 2] = bVal;
      imgB.data[idx + 3] = 255;

      // Soudures légèrement plus brillantes que la membrane granulée
      const rVal = isSeam ? 145 : Math.round(212 + (grain - 0.5) * 24);
      imgR.data[idx] = rVal;
      imgR.data[idx + 1] = rVal;
      imgR.data[idx + 2] = rVal;
      imgR.data[idx + 3] = 255;
    }
  }

  ctxM.putImageData(imgM, 0, 0);
  ctxB.putImageData(imgB, 0, 0);
  ctxR.putImageData(imgR, 0, 0);

  // 1 tuile = 2.0 m × 2.0 m (donc 1 lé soudé tous les 1.0 m)
  return {
    map: finalizeTexture(cMap, 0.5, 0.5, true),
    bumpMap: finalizeTexture(cBump, 0.5, 0.5, false),
    roughnessMap: finalizeTexture(cRough, 0.5, 0.5, false),
  };
}

/** 3. Toiture lestée graviers / végétalisée (fort micro-relief minéral) */
function buildGravelRoofSet(): ProceduralPbrSet {
  const size = 256;
  const rng = makeRng(350377);
  const cMap = createCanvas(size);
  const cBump = createCanvas(size);
  const cRough = createCanvas(size);

  const ctxM = cMap.getContext('2d')!;
  const ctxB = cBump.getContext('2d')!;
  const ctxR = cRough.getContext('2d')!;

  ctxM.fillStyle = '#dcdcdc';
  ctxM.fillRect(0, 0, size, size);
  ctxB.fillStyle = '#606060';
  ctxB.fillRect(0, 0, size, size);
  ctxR.fillStyle = '#ebebeb';
  ctxR.fillRect(0, 0, size, size);

  for (let i = 0; i < 2400; i += 1) {
    const px = rng() * size;
    const py = rng() * size;
    const rad = 1.6 + rng() * 3.4;
    const shade = Math.round(185 + rng() * 68);
    ctxM.fillStyle = `rgb(${shade},${shade},${shade - 3})`;
    ctxM.beginPath();
    ctxM.arc(px, py, rad, 0, Math.PI * 2);
    ctxM.fill();

    const bump = Math.round(120 + rng() * 130);
    ctxB.fillStyle = `rgb(${bump},${bump},${bump})`;
    ctxB.beginPath();
    ctxB.arc(px, py, rad, 0, Math.PI * 2);
    ctxB.fill();
  }

  return {
    map: finalizeTexture(cMap, 1.0, 1.0, true),
    bumpMap: finalizeTexture(cBump, 1.0, 1.0, false),
    roughnessMap: finalizeTexture(cRough, 1.0, 1.0, false),
  };
}

/** 4. Couverture tuiles / ardoises en pente */
function buildRoofTilesSet(): ProceduralPbrSet {
  const size = 512;
  const rng = makeRng(479909);
  const cMap = createCanvas(size);
  const cBump = createCanvas(size);
  const cRough = createCanvas(size);

  const ctxM = cMap.getContext('2d')!;
  const ctxB = cBump.getContext('2d')!;
  const ctxR = cRough.getContext('2d')!;

  const rows = 8;
  const cols = 10;
  const rh = size / rows;
  const cw = size / cols;

  ctxR.fillStyle = '#d4d4d4';
  ctxR.fillRect(0, 0, size, size);

  for (let r = 0; r < rows; r += 1) {
    const y0 = r * rh;
    const offset = (r % 2) * (cw * 0.5);
    for (let c = -1; c <= cols; c += 1) {
      const x0 = c * cw + offset;
      const vary = Math.round((rng() - 0.5) * 26);
      const base = Math.max(190, Math.min(252, 232 + vary));

      // Dégradé vertical de recouvrement de tuile
      const gradM = ctxM.createLinearGradient(0, y0, 0, y0 + rh);
      gradM.addColorStop(0, `rgb(${base - 24},${base - 24},${base - 24})`);
      gradM.addColorStop(0.15, `rgb(${base},${base},${base})`);
      gradM.addColorStop(0.92, `rgb(${base - 8},${base - 8},${base - 8})`);
      gradM.addColorStop(1, `rgb(${base - 48},${base - 48},${base - 48})`);
      ctxM.fillStyle = gradM;
      ctxM.fillRect(x0 + 1, y0, cw - 2, rh);

      const gradB = ctxB.createLinearGradient(0, y0, 0, y0 + rh);
      gradB.addColorStop(0, '#444444');
      gradB.addColorStop(0.18, '#a0a0a0');
      gradB.addColorStop(0.92, '#ebebeb');
      gradB.addColorStop(1, '#202020');
      ctxB.fillStyle = gradB;
      ctxB.fillRect(x0 + 1, y0, cw - 2, rh);
    }
  }

  return {
    map: finalizeTexture(cMap, 0.45, 0.45, true),
    bumpMap: finalizeTexture(cBump, 0.45, 0.45, false),
    roughnessMap: finalizeTexture(cRough, 0.45, 0.45, false),
  };
}

/** 5. Bardage bois horizontal */
function buildWoodCladdingSet(): ProceduralPbrSet {
  const size = 512;
  const rng = makeRng(611953);
  const cMap = createCanvas(size);
  const cBump = createCanvas(size);
  const cRough = createCanvas(size);

  const ctxM = cMap.getContext('2d')!;
  const ctxB = cBump.getContext('2d')!;
  const ctxR = cRough.getContext('2d')!;

  const planks = 10;
  const ph = size / planks;
  ctxR.fillStyle = '#cfcfcf';
  ctxR.fillRect(0, 0, size, size);

  for (let p = 0; p < planks; p += 1) {
    const y0 = p * ph;
    const base = Math.round(220 + (rng() - 0.5) * 28);
    ctxM.fillStyle = `rgb(${base},${base - 6},${base - 14})`;
    ctxM.fillRect(0, y0, size, ph);

    // Rainure d'emboîtement sombre
    ctxM.fillStyle = '#8a8076';
    ctxM.fillRect(0, y0, size, 3);

    ctxB.fillStyle = '#c8c8c8';
    ctxB.fillRect(0, y0 + 3, size, ph - 3);
    ctxB.fillStyle = '#252525';
    ctxB.fillRect(0, y0, size, 3);

    // Veines bois fines
    for (let s = 0; s < 18; s += 1) {
      const sy = y0 + 4 + rng() * (ph - 6);
      ctxM.fillStyle = rng() > 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)';
      ctxM.fillRect(0, sy, size, 1.2);
    }
  }

  return {
    map: finalizeTexture(cMap, 0.5, 0.5, true),
    bumpMap: finalizeTexture(cBump, 0.5, 0.5, false),
    roughnessMap: finalizeTexture(cRough, 0.5, 0.5, false),
  };
}

/** 6. Sol architectural mat recevant les ombres portées */
function buildConcreteGroundSet(): ProceduralPbrSet {
  const size = 256;
  const rng = makeRng(746773);
  const cMap = createCanvas(size);
  const cBump = createCanvas(size);
  const cRough = createCanvas(size);

  const ctxM = cMap.getContext('2d')!;
  const ctxB = cBump.getContext('2d')!;
  const ctxR = cRough.getContext('2d')!;

  const imgM = ctxM.createImageData(size, size);
  const imgB = ctxB.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);

  for (let i = 0; i < size * size; i += 1) {
    const g = rng();
    const v = Math.round(225 + (g - 0.5) * 24);
    const idx = i * 4;
    imgM.data[idx] = v;
    imgM.data[idx + 1] = v;
    imgM.data[idx + 2] = v;
    imgM.data[idx + 3] = 255;

    const b = Math.round(128 + (g - 0.5) * 55);
    imgB.data[idx] = b;
    imgB.data[idx + 1] = b;
    imgB.data[idx + 2] = b;
    imgB.data[idx + 3] = 255;

    const r = Math.round(230 + (g - 0.5) * 20);
    imgR.data[idx] = r;
    imgR.data[idx + 1] = r;
    imgR.data[idx + 2] = r;
    imgR.data[idx + 3] = 255;
  }

  ctxM.putImageData(imgM, 0, 0);
  ctxB.putImageData(imgB, 0, 0);
  ctxR.putImageData(imgR, 0, 0);

  return {
    map: finalizeTexture(cMap, 14, 14, true),
    bumpMap: finalizeTexture(cBump, 14, 14, false),
    roughnessMap: finalizeTexture(cRough, 14, 14, false),
  };
}

export function getProceduralPbrSet(kind: ProceduralMaterialKind): ProceduralPbrSet {
  const existing = cache.get(kind);
  if (existing) return existing;

  let created: ProceduralPbrSet;
  switch (kind) {
    case 'stucco':
      created = buildStuccoSet();
      break;
    case 'wood_cladding':
      created = buildWoodCladdingSet();
      break;
    case 'membrane_roof':
      created = buildMembraneRoofSet();
      break;
    case 'gravel_roof':
      created = buildGravelRoofSet();
      break;
    case 'roof_tiles':
      created = buildRoofTilesSet();
      break;
    case 'concrete_ground':
    default:
      created = buildConcreteGroundSet();
      break;
  }
  cache.set(kind, created);
  return created;
}
