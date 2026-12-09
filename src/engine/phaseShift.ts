import {
  BoundaryType,
  MaterialDef,
  MaterialLayer,
  PhaseShiftResult,
  SurfaceCategory,
} from '../types/thermal';
import { getMaterialById } from './materials';
import { getSurfaceResistances } from './thermal';

interface Complex {
  re: number;
  im: number;
}

type Matrix2x2 = [
  [Complex, Complex],
  [Complex, Complex]
];

const cAdd = (a: Complex, b: Complex): Complex => ({ re: a.re + b.re, im: a.im + b.im });
const cMul = (a: Complex, b: Complex): Complex => ({
  re: a.re * b.re - a.im * b.im,
  im: a.re * b.im + a.im * b.re,
});
const cAbs = (a: Complex): number => Math.hypot(a.re, a.im);

function matMul(A: Matrix2x2, B: Matrix2x2): Matrix2x2 {
  return [
    [
      cAdd(cMul(A[0][0], B[0][0]), cMul(A[0][1], B[1][0])),
      cAdd(cMul(A[0][0], B[0][1]), cMul(A[0][1], B[1][1])),
    ],
    [
      cAdd(cMul(A[1][0], B[0][0]), cMul(A[1][1], B[1][0])),
      cAdd(cMul(A[1][0], B[0][1]), cMul(A[1][1], B[1][1])),
    ],
  ];
}

function resistanceMatrix(r: number): Matrix2x2 {
  return [
    [
      { re: 1, im: 0 },
      { re: -r, im: 0 },
    ],
    [
      { re: 0, im: 0 },
      { re: 1, im: 0 },
    ],
  ];
}

function layerTransferMatrix(
  thicknessM: number,
  lambda: number,
  density: number,
  specificHeat: number,
  omega: number
): Matrix2x2 {
  if (omega <= 0 || density <= 2 || specificHeat <= 0) {
    return resistanceMatrix(thicknessM / Math.max(0.001, lambda));
  }

  // Profondeur de pénétration périodique δ = sqrt(2*λ / (ω*ρ*cp))
  const delta = Math.sqrt((2 * lambda) / (omega * density * specificHeat));
  const xi = thicknessM / delta;

  // Éviter dépassement numérique si xi très grand (> 25)
  const safeXi = Math.min(xi, 25);
  const ch = Math.cosh(safeXi);
  const sh = Math.sinh(safeXi);
  const cs = Math.cos(safeXi);
  const sn = Math.sin(safeXi);

  const A = sh * cs;
  const B = ch * sn;

  const z11: Complex = { re: ch * cs, im: sh * sn };
  const z12: Complex = {
    re: -(delta / (2 * lambda)) * (A + B),
    im: -(delta / (2 * lambda)) * (B - A),
  };
  const z21: Complex = {
    re: -(lambda / delta) * (A - B),
    im: -(lambda / delta) * (A + B),
  };

  return [
    [z11, z12],
    [z21, z11],
  ];
}

function computeTotalZ12AtOmega(
  layers: MaterialLayer[],
  rsi: number,
  rse: number,
  omega: number,
  customMaterials: MaterialDef[]
): Complex {
  let Z = resistanceMatrix(rse);

  // De l'extérieur vers l'intérieur (les couches sont stockées Intérieur -> Extérieur)
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    const mat = getMaterialById(layer.materialId, customMaterials);
    const thicknessM = Math.max(0.001, layer.thicknessMm / 1000);

    let lambda = mat.lambda;
    let density = mat.density;
    let cp = mat.specificHeat;

    // Si couche hétérogène avec ossature bois, on utilise les propriétés pondérées
    if (layer.framingMaterialId && layer.framingFraction && layer.framingFraction > 0) {
      const f = Math.min(0.4, Math.max(0, layer.framingFraction));
      const frame = getMaterialById(layer.framingMaterialId, customMaterials);
      lambda = (1 - f) * mat.lambda + f * frame.lambda;
      density = (1 - f) * mat.density + f * frame.density;
      cp = ((1 - f) * mat.density * mat.specificHeat + f * frame.density * frame.specificHeat) / Math.max(1, density);
    }

    const Zlayer = layerTransferMatrix(thicknessM, lambda, density, cp, omega);
    Z = matMul(Z, Zlayer);
  }

  Z = matMul(Z, resistanceMatrix(rsi));
  return Z[0][1];
}

/**
 * Calcule le déphasage thermique (en heures) et le facteur d'amortissement
 * d'une paroi multicouche selon la norme ISO 13786 (cycle sinusoïdal de 24 h).
 */
export function computePhaseShiftISO13786(
  layers: MaterialLayer[],
  category: SurfaceCategory,
  boundary: BoundaryType,
  uValue: number,
  customMaterials: MaterialDef[] = []
): PhaseShiftResult {
  if (layers.length === 0) {
    return {
      phaseShiftHours: 0,
      dampingFactor: 1,
      attenuationPercent: 0,
      periodicTransmittance: uValue,
      rating: 'faible',
    };
  }

  const { rsi, rse } = getSurfaceResistances(category, boundary);
  const periodSec = 86400; // 24 heures
  const omegaTarget = (2 * Math.PI) / periodSec;

  // Dépliage continu (phase unwrapping) en faisant varier ω de 0 à ω_24h
  // afin de gérer avec précision les déphasages > 12 h (voire > 24 h sur murs très épais)
  const steps = 24;
  let prevAngle = 0;
  let unwrappedAngle = 0;
  let finalZ12: Complex = { re: -1 / Math.max(0.01, uValue), im: 0 };

  for (let s = 1; s <= steps; s++) {
    const omega = (omegaTarget * s) / steps;
    const z12 = computeTotalZ12AtOmega(layers, rsi, rse, omega, customMaterials);
    // -Z12 a pour argument l'avance de phase de Z12, donc le retard de phase de Y12 = -1/Z12
    const negZ12: Complex = { re: -z12.re, im: -z12.im };
    const angle = Math.atan2(negZ12.im, negZ12.re);

    let deltaAngle = angle - prevAngle;
    while (deltaAngle > Math.PI) deltaAngle -= 2 * Math.PI;
    while (deltaAngle < -Math.PI) deltaAngle += 2 * Math.PI;

    unwrappedAngle += deltaAngle;
    prevAngle = angle;
    finalZ12 = z12;
  }

  const phaseShiftHours = Math.max(0, (unwrappedAngle / (2 * Math.PI)) * 24);
  const absZ12 = cAbs(finalZ12);
  const periodicTransmittance = absZ12 > 1e-12 ? 1 / absZ12 : uValue;
  const decrementFactor = uValue > 0 ? Math.min(1, periodicTransmittance / uValue) : 1;
  const dampingFactor = decrementFactor > 1e-6 ? 1 / decrementFactor : 999;
  const attenuationPercent = Math.max(0, Math.min(100, (1 - decrementFactor) * 100));

  let rating: PhaseShiftResult['rating'] = 'faible';
  if (phaseShiftHours >= 12) {
    rating = 'excellent';
  } else if (phaseShiftHours >= 9) {
    rating = 'bon';
  } else if (phaseShiftHours >= 6) {
    rating = 'moyen';
  }

  return {
    phaseShiftHours,
    dampingFactor,
    attenuationPercent,
    periodicTransmittance,
    rating,
  };
}
