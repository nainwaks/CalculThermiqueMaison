import {
  LayerThermalResult,
  MaterialDef,
  MaterialLayer,
  Opening,
  SurfaceCategory,
} from '../types/thermal';
import { BOUNDARY_PRESETS, getFrameById, getGlazingById, getMaterialById } from './materials';
import { BoundaryType } from '../types/thermal';

/**
 * Résistances thermiques superficielles ISO 6946 (m²·K/W)
 */
export function getSurfaceResistances(
  category: SurfaceCategory,
  boundary: BoundaryType
): { rsi: number; rse: number } {
  // Flux horizontal (murs)
  if (category === 'wall') {
    const rsi = 0.13;
    // Sur local non chauffé ou mitoyen, Rse = Rsi (0.13) selon ISO 6946
    const rse = boundary === 'exterior' ? 0.04 : 0.13;
    return { rsi, rse };
  }
  // Flux ascendant (toitures / plafonds)
  if (category === 'roof') {
    const rsi = 0.1;
    const rse = boundary === 'exterior' ? 0.04 : 0.1;
    return { rsi, rse };
  }
  // Flux descendant (planchers bas)
  const rsi = 0.17;
  if (boundary === 'ground_slab') {
    return { rsi, rse: 0.0 };
  }
  const rse = boundary === 'exterior' ? 0.04 : 0.17;
  return { rsi, rse };
}

export function getBoundaryFactor(boundary: BoundaryType, customB: number): number {
  if (boundary === 'custom') {
    return Math.max(0, Math.min(1, customB));
  }
  return BOUNDARY_PRESETS[boundary]?.b ?? 1.0;
}

/**
 * Calcule la conductivité effective et la résistance thermique d'une couche,
 * incluant une éventuelle ossature bois (méthode ISO 6946 simplifiée pondérée).
 */
export function computeLayerThermal(
  layer: MaterialLayer,
  customMaterials: MaterialDef[] = []
): LayerThermalResult {
  const mat = getMaterialById(layer.materialId, customMaterials);
  const thicknessM = Math.max(0.001, layer.thicknessMm / 1000);

  let lambdaEff = mat.lambda;
  let rValue = thicknessM / mat.lambda;

  if (layer.framingMaterialId && layer.framingFraction && layer.framingFraction > 0) {
    const f = Math.min(0.4, Math.max(0, layer.framingFraction));
    const frameMat = getMaterialById(layer.framingMaterialId, customMaterials);
    // Limite supérieure (flux parallèles) : lambda_par = (1-f)*lambda_ins + f*lambda_frame
    const lambdaParallel = (1 - f) * mat.lambda + f * frameMat.lambda;
    // Limite inférieure (isothermes parallèles) : R_low = d / lambdaParallel
    const rUpper = 1 / ((1 - f) / (thicknessM / mat.lambda) + f / (thicknessM / frameMat.lambda));
    // ISO 6946 : moyenne entre borne supérieure et borne inférieure sur la couche
    const rIso = thicknessM / lambdaParallel;
    rValue = (rUpper + rIso) / 2;
    lambdaEff = thicknessM / rValue;
  }

  return {
    layerId: layer.id,
    materialName:
      layer.framingMaterialId && layer.framingFraction && layer.framingFraction > 0
        ? `${mat.name} (+ ${Math.round(layer.framingFraction * 100)}% ossature)`
        : mat.name,
    thicknessMm: layer.thicknessMm,
    rValue,
    lambdaEffective: lambdaEff,
    color: mat.color,
  };
}

/**
 * Calcule R et U total d'une paroi multicouche (ISO 6946)
 */
export function computeAssemblyThermal(
  layers: MaterialLayer[],
  category: SurfaceCategory,
  boundary: BoundaryType,
  customMaterials: MaterialDef[] = []
): {
  rsi: number;
  rse: number;
  rLayers: number;
  rTotal: number;
  uValue: number;
  totalThicknessMm: number;
  layerResults: LayerThermalResult[];
} {
  const { rsi, rse } = getSurfaceResistances(category, boundary);
  const layerResults = layers.map((l) => computeLayerThermal(l, customMaterials));
  const rLayers = layerResults.reduce((acc, l) => acc + l.rValue, 0);
  const totalThicknessMm = layers.reduce((acc, l) => acc + l.thicknessMm, 0);
  const rTotal = rsi + rLayers + rse;
  const uValue = rTotal > 0 ? 1 / rTotal : 5.0;

  return {
    rsi,
    rse,
    rLayers,
    rTotal,
    uValue,
    totalThicknessMm,
    layerResults,
  };
}

export interface GroundFloorISO13370Result {
  rEquivalent: number;
  uEquivalent: number;
  bEffective: number;
  groundResistanceAdded: number;
  bPrime: number;
  underFloorTempC: number;
  note: string;
}

/**
 * Calcule le transfert thermique par le sol selon NF EN ISO 13370 + NF EN 12831 :
 * prend en compte à la fois :
 * 1) la résistance thermique apportée par la masse de terre sous la maison (via B' = A / (0,5·P)),
 * 2) la température effective du sol en période de grand froid (T_sol_hiver, ex. 5 à 8 °C à Tbase).
 */
export function computeGroundFloorISO13370(params: {
  boundary: BoundaryType;
  rSlabTotal: number; // Rsi + R_layers + Rse de la dalle seule
  rLayers: number;
  areaM2: number;
  exposedPerimeterM: number;
  tIndoor: number;
  tBase: number;
  tGroundWinter: number;
}): GroundFloorISO13370Result | null {
  const {
    boundary,
    rLayers,
    areaM2,
    exposedPerimeterM,
    tIndoor,
    tBase,
    tGroundWinter,
  } = params;

  if (boundary !== 'ground_slab' && boundary !== 'crawlspace' && boundary !== 'basement') {
    return null;
  }

  const deltaT = Math.max(1, tIndoor - tBase);
  const deltaTGroundWinter = Math.max(0.5, tIndoor - tGroundWinter);
  // Facteur de réduction de température transparent : b_sol = (T_int - T_sol_grand_froid) / (T_int - T_base)
  const bGround = Math.max(0.1, Math.min(1.0, deltaTGroundWinter / deltaT));

  const bPrime = Math.max(1.5, areaM2 / (0.5 * Math.max(2, exposedPerimeterM)));
  const lambdaGround = 2.0; // sol argilo-sableux standard ISO 13370 (W/(m·K))
  const wallThick = 0.3; // épaisseur mur périphérique (m)
  const rsiFloor = 0.17;

  if (boundary === 'ground_slab') {
    // ISO 13370 : dalle sur terre-plein
    const dt = wallThick + lambdaGround * (rsiFloor + rLayers + 0.04);
    const uEq =
      dt < bPrime
        ? ((2 * lambdaGround) / (Math.PI * bPrime + dt)) *
          Math.log((Math.PI * bPrime) / dt + 1)
        : lambdaGround / (0.457 * bPrime + dt);
    const rEq = 1 / Math.max(0.05, uEq);
    const rGroundAdded = Math.max(0, rEq - (rsiFloor + rLayers));
    return {
      rEquivalent: rEq,
      uEquivalent: uEq,
      bEffective: bGround,
      groundResistanceAdded: rGroundAdded,
      bPrime,
      underFloorTempC: tGroundWinter,
      note: `ISO 13370 terre-plein (B'=${bPrime.toFixed(1)} m) : sol +${rGroundAdded.toFixed(
        2
      )} m²·K/W · T° sol grand froid ${tGroundWinter.toFixed(1)}°C (ΔT=${deltaTGroundWinter.toFixed(
        1
      )} K, b=${bGround.toFixed(2)})`,
    };
  }

  if (boundary === 'crawlspace') {
    // ISO 13370 : vide sanitaire ventilé (sol en parallèle avec ventilation extérieure du VS)
    const dg = wallThick + lambdaGround * 0.21;
    const ug =
      dg < bPrime
        ? ((2 * lambdaGround) / (Math.PI * bPrime + dg)) *
          Math.log((Math.PI * bPrime) / dg + 1)
        : lambdaGround / (0.457 * bPrime + dg);
    // Déperdition périphérique + ventilation modérée du vide sanitaire (h=0.6 m, ε=0.0015 m²/m)
    const ux = (2 * 0.6 * 1.5) / bPrime + 0.35;
    const rBuffer = 1 / (ug + ux);
    const rEq = rsiFloor + rLayers + 0.17 + rBuffer;
    const uEq = 1 / rEq;
    // Coefficient b effectif pondéré entre T° sol grand froid (via ug) et T° ext (via ux)
    const bEff = (ug * bGround + ux * 0.85) / (ug + ux);
    const underTemp = tIndoor - bEff * deltaT;
    return {
      rEquivalent: rEq,
      uEquivalent: uEq,
      bEffective: bEff,
      groundResistanceAdded: rBuffer + 0.17,
      bPrime,
      underFloorTempC: underTemp,
      note: `ISO 13370 vide sanitaire (B'=${bPrime.toFixed(1)} m) : tampon +${(
        rBuffer + 0.17
      ).toFixed(2)} m²·K/W · T° VS grand froid ≈ ${underTemp.toFixed(1)}°C (b=${bEff.toFixed(2)})`,
    };
  }

  // boundary === 'basement' : sous-sol enterré non chauffé (tamponné par la terre)
  const rBuffer = 0.55;
  const rEq = rsiFloor + rLayers + 0.17 + rBuffer;
  const uEq = 1 / rEq;
  // Température hivernale par grand froid d'un sous-sol enterré : ~75% T° sol grand froid + 25% T° ext
  const tBasement = 0.75 * tGroundWinter + 0.25 * tBase;
  const bEff = Math.max(0.15, Math.min(0.85, (tIndoor - tBasement) / deltaT));
  return {
    rEquivalent: rEq,
    uEquivalent: uEq,
    bEffective: bEff,
    groundResistanceAdded: rBuffer + 0.17,
    bPrime,
    underFloorTempC: tBasement,
    note: `ISO 13370 sous-sol enterré : tampon +${(rBuffer + 0.17).toFixed(
      2
    )} m²·K/W · T° sous-sol grand froid ≈ ${tBasement.toFixed(1)}°C (b=${bEff.toFixed(2)})`,
  };
}

/**
 * Calcule le coefficient Uw d'une ouverture selon EN ISO 10077-1 simplifiée
 */
export function computeOpeningUw(opening: Opening): number {
  if (opening.uwOverride != null && opening.uwOverride > 0) {
    return opening.uwOverride;
  }

  const glazing = getGlazingById(opening.glazingId);
  const frame = getFrameById(opening.frameId);
  const area = Math.max(0.1, opening.width * opening.height);

  // Cas porte pleine
  if (opening.type === 'door') {
    const baseU = glazing.ug;
    return opening.hasShutters ? 1 / (1 / baseU + 0.12) : baseU;
  }

  // Baie vitrée fixe : pas d'ouvrant mobile ni chicane centrale -> dormant fin (-45% de part de cadre),
  // meilleur Uf effectif (-12%) et intercalaire continu sans montant intermédiaire (ISO 10077-1)
  const isFixedBay = opening.type === 'fixed_bay';
  const effFrameFraction = isFixedBay ? frame.frameFraction * 0.55 : frame.frameFraction;
  const effUf = isFixedBay ? frame.uf * 0.88 : frame.uf;
  const effPsiG = isFixedBay ? frame.psiG * 0.9 : frame.psiG;

  const af = area * effFrameFraction;
  const ag = area * (1 - effFrameFraction);
  // Périmètre vitrage estimé
  const lg = 2 * (opening.width + opening.height) * Math.sqrt(1 - effFrameFraction);

  let uw = (ag * glazing.ug + af * effUf + lg * effPsiG) / area;

  // Fenêtre de toit (inclinaison augmente légèrement la convection interne)
  if (opening.type === 'roof_window') {
    uw += 0.15;
  }

  // Présence de volets (résistance additionnelle moyenne pondérée nuit/jour ΔR ≈ 0.15 m²·K/W → effet moyen)
  if (opening.hasShutters) {
    uw = 1 / (1 / uw + 0.12);
  }

  return Math.max(0.4, Math.min(6.5, uw));
}
