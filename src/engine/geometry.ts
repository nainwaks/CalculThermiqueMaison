import { HouseVolume, SurfaceSlot, VolumeAnchor } from '../types/thermal';

/**
 * Calcule la position (x, z) d'un volume accolé à un volume cible
 * en garantissant un contact exact et la continuité du mur choisi.
 */
export function computeAnchoredPosition(
  childDims: { length: number; width: number },
  target: Pick<HouseVolume, 'position' | 'dimensions'>,
  anchor: VolumeAnchor
): { x: number; z: number } {
  const tx = target.position.x;
  const tz = target.position.z;
  const tL = target.dimensions.length;
  const tW = target.dimensions.width;
  const cL = childDims.length;
  const cW = childDims.width;

  const round2 = (v: number) => Math.round(v * 100) / 100;

  if (anchor.side === 'south' || anchor.side === 'north') {
    const z =
      anchor.side === 'south' ? tz + tW / 2 + cW / 2 : tz - tW / 2 - cW / 2;
    let x = tx;
    if (anchor.align === 'west') {
      x = tx - tL / 2 + cL / 2;
    } else if (anchor.align === 'east') {
      x = tx + tL / 2 - cL / 2;
    }
    return { x: round2(x), z: round2(z) };
  }

  // side === 'east' | 'west'
  const x =
    anchor.side === 'east' ? tx + tL / 2 + cL / 2 : tx - tL / 2 - cL / 2;
  let z = tz;
  if (anchor.align === 'north') {
    z = tz - tW / 2 + cW / 2;
  } else if (anchor.align === 'south') {
    z = tz + tW / 2 - cW / 2;
  }
  return { x: round2(x), z: round2(z) };
}

/**
 * Recalcule automatiquement la position de tous les volumes disposant d'un ancrage
 * (ex. après redimensionnement du bâtiment principal ou d'une extension).
 */
export function reconcileAnchoredVolumes(volumes: HouseVolume[]): HouseVolume[] {
  const result = volumes.map((v) => ({ ...v, position: { ...v.position } }));
  const byId = new Map(result.map((v) => [v.id, v]));

  // Deux passes suffisent pour gérer les chaînes simples (A -> B -> C)
  for (let pass = 0; pass < 2; pass++) {
    for (const vol of result) {
      if (!vol.anchor) continue;
      if (vol.anchor.targetVolumeId === vol.id) continue;
      const target = byId.get(vol.anchor.targetVolumeId);
      if (!target) continue;
      vol.position = computeAnchoredPosition(vol.dimensions, target, vol.anchor);
    }
  }
  return result;
}

/**
 * Calcule la surface de contact (m²) entre un mur d'un volume chauffé
 * et les autres volumes chauffés qui lui sont accolés.
 * Permet de déduire automatiquement la jonction du bilan thermique extérieur.
 */
export function computeAdjacentHeatedWallArea(
  volume: HouseVolume,
  slot: SurfaceSlot,
  allVolumes: HouseVolume[]
): number {
  if (!volume.heated || !slot.startsWith('wall_')) return 0;

  const ax0 = volume.position.x - volume.dimensions.length / 2;
  const ax1 = volume.position.x + volume.dimensions.length / 2;
  const az0 = volume.position.z - volume.dimensions.width / 2;
  const az1 = volume.position.z + volume.dimensions.width / 2;
  const aH = volume.dimensions.wallHeight;

  const EPS = 0.08; // tolérance de contact de 8 cm
  let contactArea = 0;

  for (const other of allVolumes) {
    if (other.id === volume.id || !other.heated) continue;
    const bx0 = other.position.x - other.dimensions.length / 2;
    const bx1 = other.position.x + other.dimensions.length / 2;
    const bz0 = other.position.z - other.dimensions.width / 2;
    const bz1 = other.position.z + other.dimensions.width / 2;
    const bH = other.dimensions.wallHeight;

    const ovY = Math.min(aH, bH);
    if (ovY <= 0) continue;

    if (slot === 'wall_south' && Math.abs(az1 - bz0) <= EPS) {
      const ovX = Math.max(0, Math.min(ax1, bx1) - Math.max(ax0, bx0));
      contactArea += ovX * ovY;
    } else if (slot === 'wall_north' && Math.abs(az0 - bz1) <= EPS) {
      const ovX = Math.max(0, Math.min(ax1, bx1) - Math.max(ax0, bx0));
      contactArea += ovX * ovY;
    } else if (slot === 'wall_east' && Math.abs(ax1 - bx0) <= EPS) {
      const ovZ = Math.max(0, Math.min(az1, bz1) - Math.max(az0, bz0));
      contactArea += ovZ * ovY;
    } else if (slot === 'wall_west' && Math.abs(ax0 - bx1) <= EPS) {
      const ovZ = Math.max(0, Math.min(az1, bz1) - Math.max(az0, bz0));
      contactArea += ovZ * ovY;
    }
  }

  return contactArea;
}

export interface WallCutoutRect {
  /** Début horizontal dans le repère local du mur (m) */
  u0: number;
  /** Fin horizontale dans le repère local du mur (m) */
  u1: number;
  /** Hauteur de découpe depuis le sol y = 0 (m) */
  h: number;
}

const OPPOSITE_WALL_SLOT: Partial<Record<SurfaceSlot, SurfaceSlot>> = {
  wall_south: 'wall_north',
  wall_north: 'wall_south',
  wall_east: 'wall_west',
  wall_west: 'wall_east',
};

/**
 * Calcule les découpes rectangulaires 3D (dans le repère local XY d'un mur)
 * correspondant aux volumes chauffés accolés dont la face en contact est en 'open_interior'.
 */
export function computeAdjacentOpenWallCutouts(
  volume: HouseVolume,
  slot: SurfaceSlot,
  allVolumes: HouseVolume[]
): WallCutoutRect[] {
  if (!volume.heated || !slot.startsWith('wall_')) return [];
  const oppSlot = OPPOSITE_WALL_SLOT[slot];
  if (!oppSlot) return [];

  const ax = volume.position.x;
  const az = volume.position.z;
  const ax0 = ax - volume.dimensions.length / 2;
  const ax1 = ax + volume.dimensions.length / 2;
  const az0 = az - volume.dimensions.width / 2;
  const az1 = az + volume.dimensions.width / 2;
  const aH = volume.dimensions.wallHeight;

  const EPS = 0.08;
  const cutouts: WallCutoutRect[] = [];

  for (const other of allVolumes) {
    if (other.id === volume.id || !other.heated) continue;
    if (other.surfaces[oppSlot]?.boundary !== 'open_interior') continue;

    const bx0 = other.position.x - other.dimensions.length / 2;
    const bx1 = other.position.x + other.dimensions.length / 2;
    const bz0 = other.position.z - other.dimensions.width / 2;
    const bz1 = other.position.z + other.dimensions.width / 2;
    const h = Math.min(aH, other.dimensions.wallHeight);
    if (h <= 0.01) continue;

    if (slot === 'wall_south' && Math.abs(az1 - bz0) <= EPS) {
      const x0 = Math.max(ax0, bx0);
      const x1 = Math.min(ax1, bx1);
      if (x1 - x0 > 0.02) cutouts.push({ u0: x0 - ax, u1: x1 - ax, h });
    } else if (slot === 'wall_north' && Math.abs(az0 - bz1) <= EPS) {
      const x0 = Math.max(ax0, bx0);
      const x1 = Math.min(ax1, bx1);
      if (x1 - x0 > 0.02) cutouts.push({ u0: ax - x1, u1: ax - x0, h });
    } else if (slot === 'wall_east' && Math.abs(ax1 - bx0) <= EPS) {
      const z0 = Math.max(az0, bz0);
      const z1 = Math.min(az1, bz1);
      if (z1 - z0 > 0.02) cutouts.push({ u0: az - z1, u1: az - z0, h });
    } else if (slot === 'wall_west' && Math.abs(ax0 - bx1) <= EPS) {
      const z0 = Math.max(az0, bz0);
      const z1 = Math.min(az1, bz1);
      if (z1 - z0 > 0.02) cutouts.push({ u0: z0 - az, u1: z1 - az, h });
    }
  }

  return cutouts;
}

/**
 * Calcule le périmètre exposé sur l'extérieur P (en m) du plancher bas d'un volume,
 * en déduisant les longueurs de murs mitoyens chauffés ou ouverts sur d'autres volumes chauffés.
 * Utilisé pour le calcul ISO 13370 (dimension caractéristique B' = A / (0.5 * P)).
 */
export function computeFloorExposedPerimeter(
  volume: HouseVolume,
  allVolumes: HouseVolume[]
): number {
  const { length: L, width: W } = volume.dimensions;
  const ax0 = volume.position.x - L / 2;
  const ax1 = volume.position.x + L / 2;
  const az0 = volume.position.z - W / 2;
  const az1 = volume.position.z + W / 2;
  const EPS = 0.08;

  const sideExposedLength = (slot: SurfaceSlot, fullLen: number): number => {
    const boundary = volume.surfaces[slot]?.boundary;
    if (boundary === 'open_interior' || boundary === 'party_wall_heated') return 0;

    let sharedLen = 0;
    for (const other of allVolumes) {
      if (other.id === volume.id || !other.heated) continue;
      const bx0 = other.position.x - other.dimensions.length / 2;
      const bx1 = other.position.x + other.dimensions.length / 2;
      const bz0 = other.position.z - other.dimensions.width / 2;
      const bz1 = other.position.z + other.dimensions.width / 2;

      if (slot === 'wall_south' && Math.abs(az1 - bz0) <= EPS) {
        sharedLen += Math.max(0, Math.min(ax1, bx1) - Math.max(ax0, bx0));
      } else if (slot === 'wall_north' && Math.abs(az0 - bz1) <= EPS) {
        sharedLen += Math.max(0, Math.min(ax1, bx1) - Math.max(ax0, bx0));
      } else if (slot === 'wall_east' && Math.abs(ax1 - bx0) <= EPS) {
        sharedLen += Math.max(0, Math.min(az1, bz1) - Math.max(az0, bz0));
      } else if (slot === 'wall_west' && Math.abs(ax0 - bx1) <= EPS) {
        sharedLen += Math.max(0, Math.min(az1, bz1) - Math.max(az0, bz0));
      }
    }
    return Math.max(0, fullLen - sharedLen);
  };

  const p =
    sideExposedLength('wall_north', L) +
    sideExposedLength('wall_south', L) +
    sideExposedLength('wall_east', W) +
    sideExposedLength('wall_west', W);

  return Math.max(2, p);
}

export interface OrientedDirectionInfo {
  azimuthDeg: number | null;
  cardinalShort: string;
  cardinalLong: string;
  summerSolarExposure: 'faible' | 'modérée' | 'forte';
}

const BASE_SLOT_AZIMUTH: Partial<Record<SurfaceSlot, number>> = {
  wall_north: 0,
  roof_north: 0,
  wall_east: 90,
  roof_east: 90,
  wall_south: 180,
  roof_south: 180,
  wall_west: 270,
  roof_west: 270,
};

const COMPASS_SECTORS: Array<{ short: string; long: string }> = [
  { short: 'N', long: 'Nord' },
  { short: 'NNE', long: 'Nord-Nord-Est' },
  { short: 'NE', long: 'Nord-Est' },
  { short: 'ENE', long: 'Est-Nord-Est' },
  { short: 'E', long: 'Est' },
  { short: 'ESE', long: 'Est-Sud-Est' },
  { short: 'SE', long: 'Sud-Est' },
  { short: 'SSE', long: 'Sud-Sud-Est' },
  { short: 'S', long: 'Sud' },
  { short: 'SSO', long: 'Sud-Sud-Ouest' },
  { short: 'SO', long: 'Sud-Ouest' },
  { short: 'OSO', long: 'Ouest-Sud-Ouest' },
  { short: 'O', long: 'Ouest' },
  { short: 'ONO', long: 'Ouest-Nord-Ouest' },
  { short: 'NO', long: 'Nord-Ouest' },
  { short: 'NNO', long: 'Nord-Nord-Ouest' },
];

export function normalizeAngleDeg(deg: number): number {
  const m = ((deg % 360) + 360) % 360;
  return Math.round(m * 10) / 10;
}

export function getCompassSector(azimuthDeg: number): { short: string; long: string } {
  const norm = ((azimuthDeg % 360) + 360) % 360;
  const idx = Math.round(norm / 22.5) % 16;
  return COMPASS_SECTORS[idx];
}

/**
 * Retourne l'orientation géographique réelle d'une paroi compte tenu
 * de la rotation globale de la maison (orientationDeg en sens horaire).
 */
export function computeOrientedDirection(
  slot: SurfaceSlot,
  orientationDeg = 0
): OrientedDirectionInfo {
  const base = BASE_SLOT_AZIMUTH[slot];
  if (base === undefined) {
    return {
      azimuthDeg: null,
      cardinalShort: 'Horiz.',
      cardinalLong: slot === 'floor_ground' ? 'Sol' : 'Horizontal',
      summerSolarExposure: slot === 'roof_flat' ? 'forte' : 'faible',
    };
  }

  const az = normalizeAngleDeg(base + orientationDeg);
  const sector = getCompassSector(az);

  // Exposition solaire estivale critique : Sud, Sud-Ouest, Ouest (et toitures inclinées Sud/Ouest)
  let summerSolarExposure: 'faible' | 'modérée' | 'forte' = 'faible';
  if (slot.startsWith('roof_')) {
    if (az >= 115 && az <= 285) summerSolarExposure = 'forte';
    else summerSolarExposure = 'modérée';
  } else {
    if (az >= 135 && az <= 285) summerSolarExposure = 'forte';
    else if ((az >= 70 && az < 135) || (az > 285 && az <= 315)) summerSolarExposure = 'modérée';
    else summerSolarExposure = 'faible';
  }

  return {
    azimuthDeg: az,
    cardinalShort: sector.short,
    cardinalLong: sector.long,
    summerSolarExposure,
  };
}

export interface VolumeGeometrySummary {
  ridgeHeight: number;
  footprintM2: number;
  /** Surface habitable calculée automatiquement à partir des cotes extérieures (m²) */
  autoHabitableAreaM2: number;
  habitableAreaM2: number;
  heatedVolumeM3: number;
  /** Hauteur moyenne sous plafond effective utilisée pour le calcul du volume d'air (m) */
  effectiveCeilingHeightM: number;
  /** Volume d'air spécifique de la cage d'escalier toute hauteur (m³) */
  stairwellVolumeM3: number;
  activeSlots: SurfaceSlot[];
  surfaceAreas: Partial<Record<SurfaceSlot, number>>;
  /** Dimensions de référence de chaque face pour positionner les fenêtres en 3D */
  surfaceSpan: Partial<Record<SurfaceSlot, { width: number; height: number }>>;
}

export function computeVolumeGeometry(volume: HouseVolume): VolumeGeometrySummary {
  const { length: L, width: W, wallHeight: H, floorsCount } = volume.dimensions;
  const { type, ridgeAxis, pitchDeg, atticType } = volume.roof;

  const clampedPitch = type === 'flat' ? 0 : Math.max(5, Math.min(60, pitchDeg));
  const pitchRad = (clampedPitch * Math.PI) / 180;
  const tanP = Math.tan(pitchRad);
  const cosP = Math.cos(pitchRad);

  const footprintM2 = L * W;
  const isHeatedAttic = atticType === 'heated' && type !== 'flat';

  let ridgeHeight = 0;
  let atticVolumeM3 = 0;
  let atticHabitableM2 = 0;

  const surfaceAreas: Partial<Record<SurfaceSlot, number>> = {
    wall_north: L * H,
    wall_south: L * H,
    wall_east: W * H,
    wall_west: W * H,
    floor_ground: footprintM2,
  };

  const surfaceSpan: Partial<Record<SurfaceSlot, { width: number; height: number }>> = {
    wall_north: { width: L, height: H },
    wall_south: { width: L, height: H },
    wall_east: { width: W, height: H },
    wall_west: { width: W, height: H },
    floor_ground: { width: L, height: W },
  };

  const activeRoofSlots: SurfaceSlot[] = [];

  if (type === 'flat') {
    ridgeHeight = 0;
    activeRoofSlots.push('roof_flat');
    surfaceAreas.roof_flat = footprintM2;
    surfaceSpan.roof_flat = { width: L, height: W };
  } else if (type === 'gable') {
    if (ridgeAxis === 'x') {
      ridgeHeight = (W / 2) * tanP;
      const rafterLen = W / 2 / cosP;
      if (isHeatedAttic) {
        surfaceAreas.wall_east = W * H + 0.5 * W * ridgeHeight;
        surfaceAreas.wall_west = W * H + 0.5 * W * ridgeHeight;
        surfaceSpan.wall_east = { width: W, height: H + ridgeHeight };
        surfaceSpan.wall_west = { width: W, height: H + ridgeHeight };

        activeRoofSlots.push('roof_north', 'roof_south');
        surfaceAreas.roof_north = L * rafterLen;
        surfaceAreas.roof_south = L * rafterLen;
        surfaceSpan.roof_north = { width: L, height: rafterLen };
        surfaceSpan.roof_south = { width: L, height: rafterLen };

        atticVolumeM3 = 0.5 * W * ridgeHeight * L;
        const habitableW = ridgeHeight > 1.8 && tanP > 0 ? Math.min(W, (2 * (ridgeHeight - 1.8)) / tanP) : 0;
        atticHabitableM2 = L * habitableW;
      } else {
        activeRoofSlots.push('roof_flat');
        surfaceAreas.roof_flat = footprintM2;
        surfaceSpan.roof_flat = { width: L, height: W };
      }
    } else {
      ridgeHeight = (L / 2) * tanP;
      const rafterLen = L / 2 / cosP;
      if (isHeatedAttic) {
        surfaceAreas.wall_north = L * H + 0.5 * L * ridgeHeight;
        surfaceAreas.wall_south = L * H + 0.5 * L * ridgeHeight;
        surfaceSpan.wall_north = { width: L, height: H + ridgeHeight };
        surfaceSpan.wall_south = { width: L, height: H + ridgeHeight };

        activeRoofSlots.push('roof_east', 'roof_west');
        surfaceAreas.roof_east = W * rafterLen;
        surfaceAreas.roof_west = W * rafterLen;
        surfaceSpan.roof_east = { width: W, height: rafterLen };
        surfaceSpan.roof_west = { width: W, height: rafterLen };

        atticVolumeM3 = 0.5 * L * ridgeHeight * W;
        const habitableL = ridgeHeight > 1.8 && tanP > 0 ? Math.min(L, (2 * (ridgeHeight - 1.8)) / tanP) : 0;
        atticHabitableM2 = W * habitableL;
      } else {
        activeRoofSlots.push('roof_flat');
        surfaceAreas.roof_flat = footprintM2;
        surfaceSpan.roof_flat = { width: L, height: W };
      }
    }
  } else if (type === 'hip') {
    const minSpan = Math.min(L, W);
    const maxSpan = Math.max(L, W);
    const ridgeLen = maxSpan - minSpan;
    ridgeHeight = (minSpan / 2) * tanP;
    const rafterLen = minSpan / 2 / cosP;

    if (isHeatedAttic) {
      activeRoofSlots.push('roof_north', 'roof_south', 'roof_east', 'roof_west');
      if (L >= W) {
        const trapProj = 0.5 * (L + ridgeLen) * (W / 2);
        const triProj = 0.5 * W * (W / 2);
        surfaceAreas.roof_north = trapProj / cosP;
        surfaceAreas.roof_south = trapProj / cosP;
        surfaceAreas.roof_east = triProj / cosP;
        surfaceAreas.roof_west = triProj / cosP;
        surfaceSpan.roof_north = { width: L, height: rafterLen };
        surfaceSpan.roof_south = { width: L, height: rafterLen };
        surfaceSpan.roof_east = { width: W, height: rafterLen };
        surfaceSpan.roof_west = { width: W, height: rafterLen };
        atticVolumeM3 = (ridgeHeight * W * (2 * L + ridgeLen)) / 6;
      } else {
        const trapProj = 0.5 * (W + ridgeLen) * (L / 2);
        const triProj = 0.5 * L * (L / 2);
        surfaceAreas.roof_east = trapProj / cosP;
        surfaceAreas.roof_west = trapProj / cosP;
        surfaceAreas.roof_north = triProj / cosP;
        surfaceAreas.roof_south = triProj / cosP;
        surfaceSpan.roof_east = { width: W, height: rafterLen };
        surfaceSpan.roof_west = { width: W, height: rafterLen };
        surfaceSpan.roof_north = { width: L, height: rafterLen };
        surfaceSpan.roof_south = { width: L, height: rafterLen };
        atticVolumeM3 = (ridgeHeight * L * (2 * W + ridgeLen)) / 6;
      }
      if (ridgeHeight > 1.8 && tanP > 0) {
        const ratio = (ridgeHeight - 1.8) / ridgeHeight;
        atticHabitableM2 = footprintM2 * ratio * ratio * 0.85;
      }
    } else {
      activeRoofSlots.push('roof_flat');
      surfaceAreas.roof_flat = footprintM2;
      surfaceSpan.roof_flat = { width: L, height: W };
    }
  } else if (type === 'shed') {
    if (ridgeAxis === 'x') {
      ridgeHeight = W * tanP;
      const rafterLen = W / cosP;
      if (isHeatedAttic) {
        surfaceAreas.wall_north = L * (H + ridgeHeight);
        surfaceAreas.wall_east = W * H + 0.5 * W * ridgeHeight;
        surfaceAreas.wall_west = W * H + 0.5 * W * ridgeHeight;
        surfaceSpan.wall_north = { width: L, height: H + ridgeHeight };
        surfaceSpan.wall_east = { width: W, height: H + ridgeHeight };
        surfaceSpan.wall_west = { width: W, height: H + ridgeHeight };

        activeRoofSlots.push('roof_south');
        surfaceAreas.roof_south = L * rafterLen;
        surfaceSpan.roof_south = { width: L, height: rafterLen };

        atticVolumeM3 = 0.5 * L * W * ridgeHeight;
        const habitableW = ridgeHeight > 1.8 && tanP > 0 ? Math.min(W, (ridgeHeight - 1.8) / tanP) : 0;
        atticHabitableM2 = L * habitableW;
      } else {
        activeRoofSlots.push('roof_flat');
        surfaceAreas.roof_flat = footprintM2;
        surfaceSpan.roof_flat = { width: L, height: W };
      }
    } else {
      ridgeHeight = L * tanP;
      const rafterLen = L / cosP;
      if (isHeatedAttic) {
        surfaceAreas.wall_west = W * (H + ridgeHeight);
        surfaceAreas.wall_north = L * H + 0.5 * L * ridgeHeight;
        surfaceAreas.wall_south = L * H + 0.5 * L * ridgeHeight;
        surfaceSpan.wall_west = { width: W, height: H + ridgeHeight };
        surfaceSpan.wall_north = { width: L, height: H + ridgeHeight };
        surfaceSpan.wall_south = { width: L, height: H + ridgeHeight };

        activeRoofSlots.push('roof_east');
        surfaceAreas.roof_east = W * rafterLen;
        surfaceSpan.roof_east = { width: W, height: rafterLen };

        atticVolumeM3 = 0.5 * L * W * ridgeHeight;
        const habitableL = ridgeHeight > 1.8 && tanP > 0 ? Math.min(L, (ridgeHeight - 1.8) / tanP) : 0;
        atticHabitableM2 = W * habitableL;
      } else {
        activeRoofSlots.push('roof_flat');
        surfaceAreas.roof_flat = footprintM2;
        surfaceSpan.roof_flat = { width: L, height: W };
      }
    }
  }

  const activeSlots: SurfaceSlot[] = [
    'wall_north',
    'wall_south',
    'wall_east',
    'wall_west',
    ...activeRoofSlots,
    'floor_ground',
  ];

  const levels = Math.max(1, floorsCount);
  const defaultCeilingH = Math.round((H / levels) * 100) / 100;
  const effectiveCeilingHeightM =
    volume.dimensions.ceilingHeight != null && volume.dimensions.ceilingHeight > 0
      ? volume.dimensions.ceilingHeight
      : defaultCeilingH;

  const hasStairwell = Boolean(volume.dimensions.hasFullHeightStairwell);
  const stairwellAreaM2 = hasStairwell
    ? Math.max(0, Math.min(footprintM2, volume.dimensions.stairwellAreaM2 ?? 0))
    : 0;

  // Hauteur libre par défaut de la cage toute hauteur : niveaux × HSP + épaisseur des planchers intermédiaires (~0,25 m)
  const defaultStairwellH =
    levels >= 2
      ? Math.min(H + ridgeHeight, levels * effectiveCeilingHeightM + (levels - 1) * 0.25)
      : Math.max(effectiveCeilingHeightM, H);
  const stairwellHeightM = hasStairwell
    ? Math.max(
        effectiveCeilingHeightM,
        volume.dimensions.stairwellHeightM != null && volume.dimensions.stairwellHeightM > 0
          ? volume.dimensions.stairwellHeightM
          : defaultStairwellH
      )
    : 0;

  // Surface habitable automatique (à partir des dimensions extérieures, moins la trémie aux étages)
  const autoFloorHabitableM2 = volume.heated
    ? Math.max(0, footprintM2 * levels - stairwellAreaM2 * (levels - 1))
    : 0;
  const autoHabitableAreaM2 = volume.heated ? autoFloorHabitableM2 + atticHabitableM2 : 0;

  // Recalage éventuel par la surface intérieure réelle saisie (hors épaisseur murs/cloisons)
  const hasOverride =
    volume.heated &&
    volume.dimensions.habitableAreaOverrideM2 != null &&
    volume.dimensions.habitableAreaOverrideM2 > 0;
  const habitableAreaM2 = hasOverride
    ? volume.dimensions.habitableAreaOverrideM2!
    : autoHabitableAreaM2;

  // Volume d'air chauffé cohérent avec la surface intérieure réelle :
  // - chaque m² intérieur hors cage d'escalier a une hauteur effectiveCeilingHeightM
  // - l'emprise de la cage d'escalier toute hauteur monte à stairwellHeightM
  let heatedVolumeM3 = 0;
  let stairwellVolumeM3 = 0;
  if (volume.heated) {
    const baseInteriorArea = hasOverride
      ? Math.max(0, habitableAreaM2 - atticHabitableM2)
      : autoFloorHabitableM2;
    const effectiveStairArea = Math.min(stairwellAreaM2, baseInteriorArea);
    stairwellVolumeM3 = effectiveStairArea * stairwellHeightM;
    const nonStairArea = Math.max(0, baseInteriorArea - effectiveStairArea);
    heatedVolumeM3 = nonStairArea * effectiveCeilingHeightM + stairwellVolumeM3 + atticVolumeM3;
  }

  return {
    ridgeHeight,
    footprintM2,
    autoHabitableAreaM2,
    habitableAreaM2,
    heatedVolumeM3,
    effectiveCeilingHeightM,
    stairwellVolumeM3,
    activeSlots,
    surfaceAreas,
    surfaceSpan,
  };
}
