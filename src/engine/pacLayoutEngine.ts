import {
  CeilingAccessType,
  FloorIndex,
  IndoorUnit,
  IndoorUnitAudit,
  IndoorUnitType,
  InteriorDoor,
  OutdoorMountType,
  OutdoorUnit,
  OutdoorUnitAudit,
  OutdoorUnitZone,
  PacAlert,
  PacArchitectureKind,
  PacInstallationAudit,
  PacLayoutConfig,
  PacProposalOption,
  ProjectedOpening2D,
  RoomThermalLoad,
  RoomUsageType,
  RoomZone,
  SharedWallSegment,
} from '../types/pacLayout';
import { HouseScenario, HouseVolume, ScenarioThermalReport } from '../types/thermal';
import { getGlazingById } from './materials';
import { summerPeakIrradianceWM2 } from './heatLoss';

/** Calibres commerciaux standards d'unités intérieures PAC Air-Air (kW nominal) */
export const INDOOR_CALIBERS_KW = [1.5, 2.0, 2.5, 3.5, 4.2, 5.0, 6.0, 7.1] as const;

/** Catalogue indicatif d'unités extérieures (mono et multi-split) */
interface OutdoorCatalogEntry {
  ratedHeatKW: number;
  ratedCoolKW: number;
  maxPorts: number;
  minPowerW: number;
}

const OUTDOOR_CATALOG: OutdoorCatalogEntry[] = [
  { ratedHeatKW: 2.5, ratedCoolKW: 2.0, maxPorts: 1, minPowerW: 500 },
  { ratedHeatKW: 3.2, ratedCoolKW: 2.5, maxPorts: 1, minPowerW: 600 },
  { ratedHeatKW: 4.0, ratedCoolKW: 3.5, maxPorts: 1, minPowerW: 750 },
  { ratedHeatKW: 5.4, ratedCoolKW: 5.0, maxPorts: 1, minPowerW: 900 },
  { ratedHeatKW: 4.5, ratedCoolKW: 4.0, maxPorts: 2, minPowerW: 1100 },
  { ratedHeatKW: 5.8, ratedCoolKW: 5.2, maxPorts: 3, minPowerW: 1300 },
  { ratedHeatKW: 7.5, ratedCoolKW: 6.8, maxPorts: 3, minPowerW: 1500 },
  { ratedHeatKW: 8.6, ratedCoolKW: 8.0, maxPorts: 4, minPowerW: 1700 },
  { ratedHeatKW: 10.5, ratedCoolKW: 9.5, maxPorts: 5, minPowerW: 2000 },
  { ratedHeatKW: 12.5, ratedCoolKW: 11.2, maxPorts: 5, minPowerW: 2400 },
  { ratedHeatKW: 15.0, ratedCoolKW: 14.0, maxPorts: 6, minPowerW: 2800 },
];

export function pickCommercialIndoorKW(requiredW: number): number {
  const reqKW = Math.max(0.5, requiredW / 1000);
  // Tolérance 5% pour éviter de sauter inutilement au calibre supérieur pour 50 W
  for (const cal of INDOOR_CALIBERS_KW) {
    if (cal >= reqKW * 0.96) return cal;
  }
  return INDOOR_CALIBERS_KW[INDOOR_CALIBERS_KW.length - 1];
}

export function getIndoorMinPowerW(ratedKW: number, isMultiSplit: boolean): number {
  const baseMono =
    ratedKW <= 2.0 ? 550 : ratedKW <= 2.5 ? 650 : ratedKW <= 3.5 ? 800 : ratedKW <= 5.0 ? 1050 : 1350;
  return isMultiSplit ? Math.round(baseMono * 1.35) : baseMono;
}

export function clampPowerLimitPct(pct?: number): number {
  if (pct == null || Number.isNaN(pct)) return 100;
  return Math.max(40, Math.min(100, Math.round(pct)));
}

/** Puissance chauffage utile de l'UE après modulation (Demand Control 40–100 %) */
export function getOutdoorEffectiveHeatKW(ou: OutdoorUnit): number {
  const pct = clampPowerLimitPct(ou.powerLimitPct);
  return Math.round(ou.ratedHeatKW * (pct / 100) * 100) / 100;
}

/** Puissance froid utile de l'UE après modulation (Demand Control 40–100 %) */
export function getOutdoorEffectiveCoolKW(ou: OutdoorUnit): number {
  const pct = clampPowerLimitPct(ou.powerLimitPct);
  return Math.round(ou.ratedCoolKW * (pct / 100) * 100) / 100;
}

/** Puissance utile d'une UI après modulation (Demand Control UI + bridage mono UE éventuel) */
export function getIndoorEffectiveKW(iu: IndoorUnit, parentOu?: OutdoorUnit): number {
  const iuPct = clampPowerLimitPct(iu.powerLimitPct);
  let effKW = iu.ratedKW * (iuPct / 100);
  if (parentOu && parentOu.maxPorts === 1) {
    const ouEffHeat = getOutdoorEffectiveHeatKW(parentOu);
    if (ouEffHeat > 0) {
      effKW = Math.min(effKW, ouEffHeat);
    }
  }
  return Math.round(effKW * 100) / 100;
}

/**
 * Calcule le pourcentage de modulation (pas de 5 %, entre 40 % et 100 %)
 * permettant de couvrir confortablement le besoin cible (~115 %) sans surpuissance.
 */
export function computeOptimalPowerLimitPct(
  ratedKW: number,
  targetLoadW: number,
  targetMargin = 1.15
): number {
  if (ratedKW <= 0 || targetLoadW <= 0) return 100;
  const desiredKW = (targetLoadW / 1000) * targetMargin;
  const rawPct = (desiredKW / ratedKW) * 100;
  const stepped = Math.ceil(rawPct / 5) * 5;
  return Math.max(40, Math.min(100, stepped));
}

/**
 * Applique automatiquement une modulation de puissance (Demand Control 40–100 %)
 * sur les UE et UI surdimensionnées afin de respecter les critères de non-surpuissance
 * tout en conservant une marge de sécurité de +15 % sur les besoins thermiques.
 */
export function autoModulateOversizedLayout(
  layout: PacLayoutConfig,
  audit: PacInstallationAudit
): PacLayoutConfig {
  const iuAuditMap = new Map(audit.indoorAudits.map((a) => [a.unitId, a]));
  const ouAuditMap = new Map(audit.outdoorAudits.map((a) => [a.unitId, a]));

  const nextIndoorUnits = layout.indoorUnits.map((iu) => {
    const ia = iuAuditMap.get(iu.id);
    if (!ia || ia.roomLoadW <= 0) return iu;
    const rawCoverage = (iu.ratedKW * 1000) / ia.roomLoadW;
    if (rawCoverage <= 1.55) {
      return { ...iu, powerLimitPct: 100 };
    }
    const optPct = computeOptimalPowerLimitPct(iu.ratedKW, ia.roomLoadW, 1.15);
    return { ...iu, powerLimitPct: optPct };
  });

  const nextOutdoorUnits = layout.outdoorUnits.map((ou) => {
    const oa = ouAuditMap.get(ou.id);
    if (!oa || oa.connectedIndoorCount === 0 || oa.servedWinterRequiredKW <= 0) return ou;
    // Veiller aussi à ne pas brider l'UE sous le seuil de foisonnement des UI modulées
    const sumModulatedIuKW = nextIndoorUnits
      .filter((u) => u.outdoorUnitId === ou.id)
      .reduce((s, u) => s + u.ratedKW * (clampPowerLimitPct(u.powerLimitPct) / 100), 0);
    const minHeatForDiversityKW = sumModulatedIuKW / 1.3;
    const minTargetW = Math.max(oa.servedWinterRequiredKW * 1000 * 1.12, minHeatForDiversityKW * 1000);
    const rawOversize = ou.ratedHeatKW / Math.max(0.1, oa.servedWinterRequiredKW);
    if (rawOversize <= 1.5) {
      return { ...ou, powerLimitPct: 100 };
    }
    const optPct = computeOptimalPowerLimitPct(ou.ratedHeatKW, minTargetW, 1.0);
    return { ...ou, powerLimitPct: optPct };
  });

  return {
    ...layout,
    activeProposalKind: 'custom',
    outdoorUnits: nextOutdoorUnits,
    indoorUnits: nextIndoorUnits,
  };
}

function pickOutdoorUnitSpec(
  sumIndoorKW: number,
  requiredPeakHeatKW: number,
  requiredPeakCoolKW: number,
  portCount: number
): OutdoorCatalogEntry {
  const isMono = portCount === 1;
  // Foisonnement classique en multisplit : l'UE peut couvrir 75–85% de la somme des UI,
  // mais doit couvrir au minimum la charge simultanée max (hiver / été)
  const targetHeatKW = isMono
    ? Math.max(sumIndoorKW, requiredPeakHeatKW)
    : Math.max(requiredPeakHeatKW, sumIndoorKW * 0.78);
  const targetCoolKW = isMono
    ? Math.max(sumIndoorKW * 0.85, requiredPeakCoolKW)
    : Math.max(requiredPeakCoolKW, sumIndoorKW * 0.7);

  const match = OUTDOOR_CATALOG.find(
    (c) =>
      c.maxPorts >= portCount &&
      (isMono ? c.maxPorts === 1 : c.maxPorts >= 2) &&
      c.ratedHeatKW >= targetHeatKW * 0.95 &&
      c.ratedCoolKW >= targetCoolKW * 0.95
  );

  if (match) return match;

  // Fallback si grosse installation > 5 ports
  const largest = OUTDOOR_CATALOG[OUTDOOR_CATALOG.length - 1];
  return {
    ratedHeatKW: Math.max(largest.ratedHeatKW, Math.ceil(targetHeatKW)),
    ratedCoolKW: Math.max(largest.ratedCoolKW, Math.ceil(targetCoolKW)),
    maxPorts: Math.max(largest.maxPorts, portCount),
    minPowerW: Math.round(Math.max(largest.minPowerW, targetHeatKW * 190)),
  };
}

export function getVolumeFootprintRect(vol: HouseVolume) {
  return {
    x0: vol.position.x - vol.dimensions.length / 2,
    x1: vol.position.x + vol.dimensions.length / 2,
    z0: vol.position.z - vol.dimensions.width / 2,
    z1: vol.position.z + vol.dimensions.width / 2,
  };
}

/** Retourne la liste dédoublonnée des IDs de pièces desservies par une UI (incluant sa pièce de pose) */
export function getIndoorServedRoomIds(iu: IndoorUnit): string[] {
  const ids = new Set<string>();
  if (iu.roomId) ids.add(iu.roomId);
  for (const id of iu.servedRoomIds ?? []) {
    if (id) ids.add(id);
  }
  return Array.from(ids);
}

/** Retourne les volumes chauffés présents à un étage donné (0 = RDC, 1 = R+1) */
export function getVolumesForFloor(scenario: HouseScenario, floorIndex: FloorIndex): HouseVolume[] {
  return scenario.volumes.filter((v) => {
    if (!v.heated) return false;
    if (floorIndex === 0) return true;
    return v.dimensions.floorsCount >= 2 || v.roof.atticType === 'heated';
  });
}

/**
 * Calcule les segments de murs/cloisons partagés entre pièces adjacentes sur un étage.
 * Permet d'afficher la topologie réelle des pièces liées et d'y ancrer les portes intérieures.
 */
export function computeSharedWalls(
  rooms: RoomZone[],
  floorIndex: FloorIndex,
  toleranceM = 0.28
): SharedWallSegment[] {
  const floorRooms = rooms.filter((r) => r.floorIndex === floorIndex);
  const segments: SharedWallSegment[] = [];

  for (let i = 0; i < floorRooms.length; i += 1) {
    const a = floorRooms[i];
    const ax0 = a.x - a.width / 2;
    const ax1 = a.x + a.width / 2;
    const az0 = a.z - a.depth / 2;
    const az1 = a.z + a.depth / 2;

    for (let j = i + 1; j < floorRooms.length; j += 1) {
      const b = floorRooms[j];
      const bx0 = b.x - b.width / 2;
      const bx1 = b.x + b.width / 2;
      const bz0 = b.z - b.depth / 2;
      const bz1 = b.z + b.depth / 2;

      // Mur vertical partagé (A à gauche de B ou B à gauche de A)
      const zOverlapStart = Math.max(az0, bz0);
      const zOverlapEnd = Math.min(az1, bz1);
      if (zOverlapEnd - zOverlapStart >= 0.45) {
        if (Math.abs(ax1 - bx0) <= toleranceM) {
          const x = Math.round(((ax1 + bx0) / 2) * 100) / 100;
          segments.push({
            id: `sw_${a.id}_${b.id}_v1`,
            floorIndex,
            roomAId: a.id,
            roomBId: b.id,
            orientation: 'vertical',
            x1: x,
            z1: Math.round(zOverlapStart * 100) / 100,
            x2: x,
            z2: Math.round(zOverlapEnd * 100) / 100,
            lengthM: Math.round((zOverlapEnd - zOverlapStart) * 100) / 100,
          });
        } else if (Math.abs(bx1 - ax0) <= toleranceM) {
          const x = Math.round(((bx1 + ax0) / 2) * 100) / 100;
          segments.push({
            id: `sw_${a.id}_${b.id}_v2`,
            floorIndex,
            roomAId: a.id,
            roomBId: b.id,
            orientation: 'vertical',
            x1: x,
            z1: Math.round(zOverlapStart * 100) / 100,
            x2: x,
            z2: Math.round(zOverlapEnd * 100) / 100,
            lengthM: Math.round((zOverlapEnd - zOverlapStart) * 100) / 100,
          });
        }
      }

      // Mur horizontal partagé (A au Nord de B ou B au Nord de A)
      const xOverlapStart = Math.max(ax0, bx0);
      const xOverlapEnd = Math.min(ax1, bx1);
      if (xOverlapEnd - xOverlapStart >= 0.45) {
        if (Math.abs(az1 - bz0) <= toleranceM) {
          const z = Math.round(((az1 + bz0) / 2) * 100) / 100;
          segments.push({
            id: `sw_${a.id}_${b.id}_h1`,
            floorIndex,
            roomAId: a.id,
            roomBId: b.id,
            orientation: 'horizontal',
            x1: Math.round(xOverlapStart * 100) / 100,
            z1: z,
            x2: Math.round(xOverlapEnd * 100) / 100,
            z2: z,
            lengthM: Math.round((xOverlapEnd - xOverlapStart) * 100) / 100,
          });
        } else if (Math.abs(bz1 - az0) <= toleranceM) {
          const z = Math.round(((bz1 + az0) / 2) * 100) / 100;
          segments.push({
            id: `sw_${a.id}_${b.id}_h2`,
            floorIndex,
            roomAId: a.id,
            roomBId: b.id,
            orientation: 'horizontal',
            x1: Math.round(xOverlapStart * 100) / 100,
            z1: z,
            x2: Math.round(xOverlapEnd * 100) / 100,
            z2: z,
            lengthM: Math.round((xOverlapEnd - xOverlapStart) * 100) / 100,
          });
        }
      }
    }
  }

  return segments;
}

/**
 * Associe automatiquement une porte intérieure au mur partagé le plus proche
 * (met à jour orientation, roomAId, roomBId et plaque la position sur la cloison).
 */
export function snapDoorToSharedWall(
  door: InteriorDoor,
  rooms: RoomZone[],
  snapDistM = 0.55
): InteriorDoor {
  const walls = computeSharedWalls(rooms, door.floorIndex);
  let bestWall: SharedWallSegment | null = null;
  let bestDist = snapDistM;
  let snappedX = door.x;
  let snappedZ = door.z;

  for (const w of walls) {
    if (w.orientation === 'vertical') {
      const clampedZ = Math.max(w.z1 + 0.25, Math.min(w.z2 - 0.25, door.z));
      const d = Math.hypot(door.x - w.x1, door.z - clampedZ);
      if (d < bestDist) {
        bestDist = d;
        bestWall = w;
        snappedX = w.x1;
        snappedZ = Math.round(clampedZ * 100) / 100;
      }
    } else {
      const clampedX = Math.max(w.x1 + 0.25, Math.min(w.x2 - 0.25, door.x));
      const d = Math.hypot(door.x - clampedX, door.z - w.z1);
      if (d < bestDist) {
        bestDist = d;
        bestWall = w;
        snappedX = Math.round(clampedX * 100) / 100;
        snappedZ = w.z1;
      }
    }
  }

  if (!bestWall) return door;
  return {
    ...door,
    x: snappedX,
    z: snappedZ,
    orientation: bestWall.orientation,
    roomAId: bestWall.roomAId,
    roomBId: bestWall.roomBId,
  };
}

/**
 * Calcule l'altitude (m), l'étage de référence et une position par défaut sur le plan 3D
 * pour un support d'Unité Extérieure donné (sol RDC, façade, toit plat RDC/extension, toit plat R+1).
 */
export function getMountPresetPosition(
  scenario: HouseScenario,
  mount: OutdoorMountType
): { floorIndex: FloorIndex; elevationM: number; x: number; z: number } {
  const heatedVols = scenario.volumes.filter((v) => v.heated);
  const mainVol =
    heatedVols.find((v) => v.dimensions.floorsCount >= 2) ?? heatedVols[0] ?? scenario.volumes[0];
  const extVol =
    heatedVols.find((v) => v.id !== mainVol?.id && v.dimensions.floorsCount === 1) ??
    heatedVols.find((v) => v.dimensions.floorsCount === 1);

  if (mount === 'flat_roof_main' && mainVol) {
    return {
      floorIndex: mainVol.dimensions.floorsCount >= 2 ? 1 : 0,
      elevationM: Math.round((mainVol.dimensions.wallHeight + 0.35) * 10) / 10,
      x: Math.round((mainVol.position.x - mainVol.dimensions.length * 0.25) * 100) / 100,
      z: Math.round((mainVol.position.z - mainVol.dimensions.width * 0.2) * 100) / 100,
    };
  }
  if (mount === 'flat_roof_ext') {
    const target = extVol ?? mainVol;
    const h = target ? (target.dimensions.floorsCount >= 2 ? target.dimensions.wallHeight / 2 : target.dimensions.wallHeight) : 2.8;
    return {
      floorIndex: 0,
      elevationM: Math.round((h + 0.35) * 10) / 10,
      x: Math.round((target?.position.x ?? 0) * 100) / 100,
      z: Math.round((target?.position.z ?? 3.5) * 100) / 100,
    };
  }
  if (mount === 'wall' && mainVol) {
    return {
      floorIndex: 0,
      elevationM: 1.4,
      x: Math.round((mainVol.position.x + mainVol.dimensions.length / 2 + 0.55) * 100) / 100,
      z: Math.round(mainVol.position.z * 100) / 100,
    };
  }
  // Sol RDC / Jardin par défaut (façade Nord)
  const rect = mainVol ? getVolumeFootprintRect(mainVol) : { x0: -4, x1: 4, z0: -4, z1: 4 };
  return {
    floorIndex: 0,
    elevationM: 0.35,
    x: Math.round(((rect.x0 + rect.x1) / 2) * 100) / 100,
    z: Math.round((rect.z0 - 0.85) * 100) / 100,
  };
}

/**
 * Projette les ouvertures 3D (fenêtres, baies, portes) sur le plan 2D de l'étage correspondant,
 * avec leurs déperditions et leurs entrées d'air VMC déclarées.
 */
export function projectOpeningsTo2D(
  scenario: HouseScenario,
  report: ScenarioThermalReport
): ProjectedOpening2D[] {
  const result: ProjectedOpening2D[] = [];

  for (const vol of scenario.volumes) {
    if (!vol.heated) continue;
    const volRes = report.volumes.find((v) => v.volumeId === vol.id);
    const { length: L, width: W } = vol.dimensions;
    const vx = vol.position.x;
    const vz = vol.position.z;
    const floorSplitY =
      vol.dimensions.floorsCount >= 2 ? vol.dimensions.wallHeight / 2 : 99;

    const wallSlots = ['wall_south', 'wall_north', 'wall_east', 'wall_west'] as const;
    for (const slot of wallSlots) {
      const surf = vol.surfaces[slot];
      if (!surf || surf.boundary === 'open_interior') continue;
      const surfRes = volRes?.surfaces.find((s) => s.slot === slot);

      for (const op of surf.openings) {
        const opRes = surfRes?.openings.find((o) => o.opening.id === op.id);
        const floorIndex: FloorIndex =
          vol.dimensions.floorsCount >= 2 && op.sillHeight >= floorSplitY - 0.3 ? 1 : 0;

        let x = vx;
        let z = vz;
        let orientation: 'horizontal' | 'vertical' = 'horizontal';

        if (slot === 'wall_south') {
          x = vx + op.offsetX;
          z = vz + W / 2;
          orientation = 'horizontal';
        } else if (slot === 'wall_north') {
          x = vx - op.offsetX;
          z = vz - W / 2;
          orientation = 'horizontal';
        } else if (slot === 'wall_east') {
          x = vx + L / 2;
          z = vz - op.offsetX;
          orientation = 'vertical';
        } else {
          x = vx - L / 2;
          z = vz + op.offsetX;
          orientation = 'vertical';
        }

        const glazing = getGlazingById(op.glazingId);
        const area = op.width * op.height;
        const shading = op.hasShutters ? 0.35 : 0.9;
        const peakIrr = summerPeakIrradianceWM2(
          surfRes?.azimuthDeg ?? null,
          op.type === 'roof_window'
        );
        const summerSolarUnshadedW =
          op.type === 'door' ? 0 : area * 0.75 * glazing.solarFactor * peakIrr;
        const summerSolarW = summerSolarUnshadedW * shading;

        result.push({
          id: op.id,
          name: op.name,
          volumeId: vol.id,
          floorIndex,
          x,
          z,
          width: op.width,
          orientation,
          hasAirInlet: Boolean(op.type !== 'door' && op.hasAirInlet),
          airInletMaxM3h: op.hasAirInlet ? op.airInletMaxM3h ?? 30 : 0,
          lossW: opRes?.lossW ?? 0,
          summerSolarW,
          summerSolarUnshadedW,
        });
      }
    }
  }

  return result;
}

function overlap1D(a0: number, a1: number, b0: number, b1: number): number {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

function getFloorElevationM(scenario: HouseScenario, floorIndex: FloorIndex): number {
  if (floorIndex === 0) return 0;
  const main = scenario.volumes.find((v) => v.heated && v.dimensions.floorsCount >= 2);
  if (!main) return 2.8;
  return Math.round((main.dimensions.wallHeight / Math.max(2, main.dimensions.floorsCount)) * 10) / 10;
}

/**
 * Calcule les besoins thermiques pièce par pièce (Hiver et Été)
 * à partir des vraies façades, fenêtres, toits, planchers et entrées d'air du modèle 3D,
 * puis recale exactement la somme sur le bilan global du scénario.
 */
export function computeRoomThermalLoads(
  scenario: HouseScenario,
  report: ScenarioThermalReport,
  layout: PacLayoutConfig
): RoomThermalLoad[] {
  const openings2D = projectOpeningsTo2D(scenario, report);
  const sizingFactor = scenario.heatPump.sizingFactor;
  const EPS = 0.45; // tolérance d'accrochage d'une pièce contre un mur extérieur (45 cm)

  const rawItems = layout.rooms.map((room) => {
    const areaM2 = Math.max(0.5, room.width * room.depth);
    const rx0 = room.x - room.width / 2;
    const rx1 = room.x + room.width / 2;
    const rz0 = room.z - room.depth / 2;
    const rz1 = room.z + room.depth / 2;

    const floorCeilingAccess = layout.floors[room.floorIndex]?.ceilingAccess ?? 'none';
    const effectiveCeilingAccess: CeilingAccessType =
      room.ceilingAccessOverride ?? floorCeilingAccess;

    if (!room.heated) {
      return {
        room,
        areaM2,
        effectiveCeilingAccess,
        rawWinterW: 0,
        rawSummerW: 0,
        airInletTotalM3h: 0,
      };
    }

    let rawWinterW = 0;
    let rawSummerW = 0;
    let airInletTotalM3h = 0;

    // 1. Contribution des murs extérieurs, sols et toitures des volumes 3D chevauchés par la pièce
    for (const vol of scenario.volumes) {
      if (!vol.heated) continue;
      if (room.floorIndex === 1 && vol.dimensions.floorsCount < 2 && vol.roof.atticType !== 'heated') {
        continue;
      }
      const volRes = report.volumes.find((v) => v.volumeId === vol.id);
      if (!volRes) continue;
      const rect = getVolumeFootprintRect(vol);
      const ovX = overlap1D(rx0, rx1, rect.x0, rect.x1);
      const ovZ = overlap1D(rz0, rz1, rect.z0, rect.z1);
      const ovArea = ovX * ovZ;
      if (ovArea <= 0.1) continue;

      const areaShare = Math.min(1, ovArea / Math.max(1, volRes.footprintM2));
      const levels = Math.max(1, vol.dimensions.floorsCount);

      // Plancher bas (uniquement au RDC)
      if (room.floorIndex === 0) {
        const floorSurf = volRes.surfaces.find((s) => s.slot === 'floor_ground');
        if (floorSurf) {
          rawWinterW += floorSurf.totalLossW * areaShare;
        }
      }

      // Toiture (au R+1 sur volume R+1, ou au RDC sur volume plain-pied type extension !)
      const isTopFloorOfVol =
        (levels === 1 && room.floorIndex === 0) || (levels >= 2 && room.floorIndex === 1);
      if (isTopFloorOfVol) {
        const roofSurfs = volRes.surfaces.filter((s) => s.category === 'roof');
        for (const rs of roofSurfs) {
          rawWinterW += rs.opaqueLossW * areaShare;
          rawSummerW += rs.summerSurface.peakHeatGainW * areaShare;
        }
      }

      // Façades extérieures touchées par cette pièce
      const wallContacts: Array<{
        slot: 'wall_south' | 'wall_north' | 'wall_east' | 'wall_west';
        touch: boolean;
        contactLen: number;
        totalLen: number;
      }> = [
        {
          slot: 'wall_south',
          touch: Math.abs(rz1 - rect.z1) <= EPS,
          contactLen: ovX,
          totalLen: vol.dimensions.length,
        },
        {
          slot: 'wall_north',
          touch: Math.abs(rz0 - rect.z0) <= EPS,
          contactLen: ovX,
          totalLen: vol.dimensions.length,
        },
        {
          slot: 'wall_east',
          touch: Math.abs(rx1 - rect.x1) <= EPS,
          contactLen: ovZ,
          totalLen: vol.dimensions.width,
        },
        {
          slot: 'wall_west',
          touch: Math.abs(rx0 - rect.x0) <= EPS,
          contactLen: ovZ,
          totalLen: vol.dimensions.width,
        },
      ];

      for (const wc of wallContacts) {
        if (!wc.touch || wc.contactLen <= 0.1) continue;
        const ws = volRes.surfaces.find((s) => s.slot === wc.slot);
        if (!ws || ws.boundary === 'open_interior') continue;
        const wallShare = (wc.contactLen / Math.max(0.5, wc.totalLen)) / levels;
        rawWinterW += ws.opaqueLossW * wallShare;
        rawSummerW += ws.summerSurface.peakHeatGainW * wallShare;
      }
    }

    // 2. Fenêtres & entrées d'air VMC bordant cette pièce au même étage
    for (const op of openings2D) {
      if (op.floorIndex !== room.floorIndex) continue;
      const inX = op.x >= rx0 - EPS && op.x <= rx1 + EPS;
      const inZ = op.z >= rz0 - EPS && op.z <= rz1 + EPS;
      if (inX && inZ) {
        rawWinterW += op.lossW;
        rawSummerW += op.summerSolarW;
        if (op.hasAirInlet) {
          airInletTotalM3h += op.airInletMaxM3h;
        }
      }
    }

    // 3. Part ventilation / infiltrations + apports internes été (proportionnelle à la surface & entrées d'air)
    const totalHeatedRoomArea = Math.max(
      1,
      layout.rooms.filter((r) => r.heated).reduce((a, r) => a + r.width * r.depth, 0)
    );
    const roomAreaRatio = areaM2 / totalHeatedRoomArea;
    rawWinterW += report.breakdown.ventilation.lossW * roomAreaRatio;
    rawWinterW += report.breakdown.thermalBridges.lossW * roomAreaRatio;
    rawSummerW += areaM2 * 4.5 + report.breakdown.ventilation.hvWK * Math.max(0, report.cooling.tSummerDesignExt - report.cooling.tSummerIndoor) * roomAreaRatio;

    // Bonus léger sur les salles de bain (consigne confort 22 °C)
    if (room.type === 'bathroom') {
      rawWinterW *= 1.15;
    }

    return {
      room,
      areaM2,
      effectiveCeilingAccess,
      rawWinterW: Math.max(80, rawWinterW),
      rawSummerW: Math.max(60, rawSummerW),
      airInletTotalM3h,
    };
  });

  // Recalage exact sur les totaux du scénario 3D (Hiver & Été)
  const sumRawWinter = rawItems.reduce((a, i) => a + i.rawWinterW, 0);
  const sumRawSummer = rawItems.reduce((a, i) => a + i.rawSummerW, 0);
  const winterScale = sumRawWinter > 0 ? report.totalLossW / sumRawWinter : 1;
  const summerScale = sumRawSummer > 0 ? report.cooling.peakCoolingLoadW / sumRawSummer : 1;

  return rawItems.map((item) => {
    const winterLossW = item.rawWinterW * winterScale;
    const winterRequiredW = winterLossW * sizingFactor;
    const summerPeakW = item.rawSummerW * summerScale;
    const summerRequiredW = summerPeakW * 1.1;
    const designRequiredW = Math.max(winterRequiredW, summerRequiredW);
    const designDriver: 'winter' | 'summer' =
      summerRequiredW > winterRequiredW ? 'summer' : 'winter';

    const recommendedUnitKW = item.room.heated ? pickCommercialIndoorKW(designRequiredW) : 0;
    const recommendedUnitType: IndoorUnitType =
      item.effectiveCeilingAccess !== 'none'
        ? 'ducted'
        : item.room.type === 'living' && item.areaM2 >= 26
        ? 'wall_split'
        : 'wall_split';

    return {
      roomId: item.room.id,
      roomName: item.room.name,
      floorIndex: item.room.floorIndex,
      type: item.room.type,
      areaM2: item.areaM2,
      heated: item.room.heated,
      winterLossW,
      winterRequiredW,
      summerPeakW,
      summerRequiredW,
      designRequiredW,
      designDriver,
      airInletTotalM3h: item.airInletTotalM3h,
      effectiveCeilingAccess: item.effectiveCeilingAccess,
      recommendedUnitKW,
      recommendedUnitType,
    };
  });
}

function isNearExteriorWall(
  x: number,
  z: number,
  floorIndex: FloorIndex,
  scenario: HouseScenario
): boolean {
  const vols = getVolumesForFloor(scenario, floorIndex);
  for (const v of vols) {
    const r = getVolumeFootprintRect(v);
    const inZ = z >= r.z0 - 0.5 && z <= r.z1 + 0.5;
    const inX = x >= r.x0 - 0.5 && x <= r.x1 + 0.5;
    if (inZ && Math.abs(x - r.x0) <= 0.6 && v.surfaces.wall_west?.boundary === 'exterior') return true;
    if (inZ && Math.abs(x - r.x1) <= 0.6 && v.surfaces.wall_east?.boundary === 'exterior') return true;
    if (inX && Math.abs(z - r.z0) <= 0.6 && v.surfaces.wall_north?.boundary === 'exterior') return true;
    if (inX && Math.abs(z - r.z1) <= 0.6 && v.surfaces.wall_south?.boundary === 'exterior') return true;
  }
  return false;
}

/**
 * Audite en temps réel l'installation PAC Air-Air placée sur les plans :
 * couverture puissance Hiver/Été, longueurs frigo + dénivelés, condensats, court-cycles et flux VMC.
 */
export function evaluatePacInstallation(
  scenario: HouseScenario,
  report: ScenarioThermalReport,
  layout: PacLayoutConfig,
  overrideOutdoorUnits?: OutdoorUnit[],
  overrideIndoorUnits?: IndoorUnit[]
): PacInstallationAudit {
  const outdoorUnits = overrideOutdoorUnits ?? layout.outdoorUnits;
  const indoorUnits = overrideIndoorUnits ?? layout.indoorUnits;
  const roomLoads = computeRoomThermalLoads(scenario, report, layout);
  const roomLoadById = new Map(roomLoads.map((r) => [r.roomId, r]));
  const roomById = new Map(layout.rooms.map((r) => [r.id, r]));
  const ouById = new Map(outdoorUnits.map((ou) => [ou.id, ou]));

  const allAlerts: PacAlert[] = [];
  const indoorAudits: IndoorUnitAudit[] = [];
  let pumpsNeededCount = 0;

  // Vérifier les pièces chauffées non équipées (hors SDB/couloir/cage d'escalier/cuisine)
  const doors = layout.doors ?? [];
  const isRoomCovered = (roomId: string) =>
    indoorUnits.some((iu) => getIndoorServedRoomIds(iu).includes(roomId));

  for (const rl of roomLoads) {
    if (!rl.heated) continue;
    if (
      rl.type === 'bathroom' ||
      rl.type === 'hallway' ||
      rl.type === 'kitchen' ||
      rl.type === 'stairwell'
    ) {
      continue;
    }
    const hasUnit = isRoomCovered(rl.roomId);
    // Une pièce reliée par un grand passage ouvert (open_arch) à une pièce équipée peut être couverte par diffusion
    const linkedByOpenArchToEquipped = doors.some(
      (d) =>
        d.floorIndex === rl.floorIndex &&
        d.kind === 'open_arch' &&
        ((d.roomAId === rl.roomId && d.roomBId !== undefined && isRoomCovered(d.roomBId)) ||
          (d.roomBId === rl.roomId && d.roomAId !== undefined && isRoomCovered(d.roomAId)))
    );
    if (!hasUnit && !linkedByOpenArchToEquipped) {
      allAlerts.push({
        id: `missing_${rl.roomId}`,
        severity: 'warning',
        targetId: rl.roomId,
        floorIndex: rl.floorIndex,
        title: `Pièce non équipée : ${rl.roomName}`,
        detail: `Besoin estimé ${(rl.designRequiredW / 1000).toFixed(1)} kW (${
          rl.designDriver === 'winter' ? 'hiver' : 'été'
        }) sans unité intérieure attribuée.`,
      });
    }
  }

  // Vérifier la connectivité par portes / passages (si des portes ont été définies sur l'étage)
  for (const fIdx of [0, 1] as FloorIndex[]) {
    const floorDoors = doors.filter((d) => d.floorIndex === fIdx);
    const floorRooms = layout.rooms.filter((r) => r.floorIndex === fIdx && r.heated);
    if (floorDoors.length > 0 && floorRooms.length >= 2) {
      for (const r of floorRooms) {
        const hasDoor = floorDoors.some((d) => d.roomAId === r.id || d.roomBId === r.id);
        if (!hasDoor) {
          allAlerts.push({
            id: `isolated_room_${r.id}`,
            severity: 'info',
            targetId: r.id,
            floorIndex: fIdx,
            title: `Aucune porte reliée à « ${r.name} »`,
            detail:
              'Ajoutez une porte ou un passage ouvert sur une cloison partagée pour matérialiser la circulation d’air (VMC & diffusion thermique).',
          });
        }
      }
    }
  }

  for (const iu of indoorUnits) {
    const alerts: PacAlert[] = [];
    const rl = roomLoadById.get(iu.roomId);
    const room = roomById.get(iu.roomId);
    const ou = ouById.get(iu.outdoorUnitId);

    // Calcul de la charge cumulée de toutes les pièces desservies par cette UI
    // (si plusieurs UI couvrent la même pièce, la charge est répartie au prorata de leurs calibres)
    const servedIds = getIndoorServedRoomIds(iu).filter((id) => roomLoadById.has(id));
    const effectiveServedIds = servedIds.length > 0 ? servedIds : iu.roomId ? [iu.roomId] : [];
    let servedWinterReqW = 0;
    let servedSummerReqW = 0;
    let servedWinterLossW = 0;
    let servedAreaM2 = 0;

    for (const rId of effectiveServedIds) {
      const rLoad = roomLoadById.get(rId);
      if (!rLoad || !rLoad.heated) continue;
      const unitsCovering = indoorUnits.filter((u) => getIndoorServedRoomIds(u).includes(rId));
      const sumKW = Math.max(
        0.1,
        unitsCovering.reduce((acc, u) => acc + u.ratedKW, 0)
      );
      const share = iu.ratedKW / sumKW;
      servedWinterReqW += rLoad.winterRequiredW * share;
      servedSummerReqW += rLoad.summerRequiredW * share;
      servedWinterLossW += rLoad.winterLossW * share;
      servedAreaM2 += rLoad.areaM2 * share;
    }

    const roomLoadW =
      effectiveServedIds.length > 0
        ? Math.max(servedWinterReqW, servedSummerReqW)
        : rl?.designRequiredW ?? 1500;
    const effectiveMaxKW = getIndoorEffectiveKW(iu, ou);
    const iuInstalledW = effectiveMaxKW * 1000;
    const coverageRatio = roomLoadW > 0 ? iuInstalledW / roomLoadW : 1;
    const iuLimitPct = clampPowerLimitPct(iu.powerLimitPct);

    if (coverageRatio < 0.88) {
      alerts.push({
        id: `under_${iu.id}`,
        severity: 'critical',
        targetId: iu.id,
        floorIndex: iu.floorIndex,
        title: `Sous-dimensionnement : ${iu.name}`,
        detail: `Puissance utile ${effectiveMaxKW.toFixed(1)} kW${
          iuLimitPct < 100 ? ` (bridé à ${iuLimitPct} %)` : ''
        } pour ${(roomLoadW / 1000).toFixed(1)} kW requis sur ${
          effectiveServedIds.length > 1
            ? `${effectiveServedIds.length} pièces (${servedAreaM2.toFixed(0)} m²)`
            : rl?.roomName ?? 'la zone'
        } (${Math.round(coverageRatio * 100)} %).`,
      });
    }

    // Note pédagogique si 1 split mural/console couvre plusieurs pièces
    if (effectiveServedIds.length > 1 && iu.type !== 'ducted') {
      const secondaryIds = effectiveServedIds.filter((id) => id !== iu.roomId);
      const hasClosedSecondary = secondaryIds.some((secId) => {
        const directOpen = doors.some(
          (d) =>
            d.floorIndex === iu.floorIndex &&
            d.kind === 'open_arch' &&
            ((d.roomAId === iu.roomId && d.roomBId === secId) ||
              (d.roomBId === iu.roomId && d.roomAId === secId))
        );
        return !directOpen;
      });
      if (hasClosedSecondary) {
        alerts.push({
          id: `multiroom_diff_${iu.id}`,
          severity: 'info',
          targetId: iu.id,
          floorIndex: iu.floorIndex,
          title: `Diffusion multi-pièces (${effectiveServedIds.length} zones) : ${iu.name}`,
          detail:
            'Un split unique couvre plusieurs pièces : laissez les portes intérieures ouvertes (ou privilégiez des passages ouverts / un gainable) pour limiter l’écart de température dans les pièces éloignées.',
        });
      }
    }

    // Risque de surpuissance / court-cycle en petite pièce (mi-saison ~40% du besoin hiver de la zone desservie)
    const connectedOnSameOu = outdoorUnits.find((o) => o.id === iu.outdoorUnitId);
    const isMulti = (connectedOnSameOu?.maxPorts ?? 1) > 1;
    const ouLimitPct = clampPowerLimitPct(connectedOnSameOu?.powerLimitPct);
    const combinedLimitFactor = Math.min(iuLimitPct, isMulti ? 100 : ouLimitPct) / 100;
    const baseEffectiveMinW = isMulti
      ? Math.max(iu.minPowerW, (connectedOnSameOu?.minPowerW ?? 1200) * 0.65)
      : iu.minPowerW;
    // La modulation Demand Control adoucit la rampe compresseur et borne la puissance mini sous 50 % du max bridé
    const effectiveMinW = Math.round(
      Math.min(
        iuInstalledW * 0.5,
        baseEffectiveMinW * (0.65 + 0.35 * combinedLimitFactor)
      )
    );
    const midSeasonLoadW = (servedWinterLossW > 0 ? servedWinterLossW : rl?.winterLossW ?? 1000) * 0.4;
    const effectiveAreaM2 = servedAreaM2 > 0 ? servedAreaM2 : rl?.areaM2 ?? 15;
    const oversizedRisk = coverageRatio > 2.2;
    const lowModulationRisk = Boolean(
      effectiveAreaM2 <= 14 && effectiveMinW > midSeasonLoadW * 1.65
    );
    const shortCycleRisk = lowModulationRisk || oversizedRisk;

    if (shortCycleRisk) {
      alerts.push({
        id: `shortcycle_${iu.id}`,
        severity: 'warning',
        targetId: iu.id,
        floorIndex: iu.floorIndex,
        title: oversizedRisk
          ? `Surpuissance / court-cycle : ${iu.name} (${Math.round(coverageRatio * 100)} %)`
          : `Risque de court-cycle : ${iu.name}`,
        detail: oversizedRisk
          ? `Puissance utile ${effectiveMaxKW.toFixed(1)} kW trop élevée pour ${(
              roomLoadW / 1000
            ).toFixed(1)} kW requis. Modulez la puissance max (Demand Control) ou réduisez le calibre.`
          : `Puissance mini ~${Math.round(effectiveMinW)} W élevée pour ${
              effectiveServedIds.length > 1
                ? `la zone desservie`
                : rl?.roomName ?? 'cette pièce'
            } (${effectiveAreaM2.toFixed(0)} m², ~${Math.round(
              midSeasonLoadW
            )} W en mi-saison). Réduisez le calibre, modulez la puissance ou passez en mono-split.`,
      });
    }

    // Liaison frigorifique (trajet réaliste en L horizontal + dénivelé + 1,5 m de raccordement)
    const iuElev = getFloorElevationM(scenario, iu.floorIndex) + (iu.type === 'console' ? 0.5 : 2.1);
    const ouElev = ou ? ou.elevationM : 0.4;
    const elevationDiffM = Math.abs(iuElev - ouElev);
    const horizDist = ou ? Math.abs(iu.x - ou.x) + Math.abs(iu.z - ou.z) : 0;
    const pipeLengthM = ou ? Math.round((horizDist + elevationDiffM + 1.5) * 10) / 10 : 0;

    if (!ou) {
      alerts.push({
        id: `no_ou_${iu.id}`,
        severity: 'critical',
        targetId: iu.id,
        floorIndex: iu.floorIndex,
        title: `Aucune UE rattachée à ${iu.name}`,
        detail: 'Associez cette unité intérieure à une unité extérieure.',
      });
    } else {
      if (pipeLengthM > 25) {
        alerts.push({
          id: `pipe_crit_${iu.id}`,
          severity: 'critical',
          targetId: iu.id,
          floorIndex: iu.floorIndex,
          title: `Liaison frigo très longue : ${iu.name} (${pipeLengthM.toFixed(1)} m)`,
          detail: 'Au-delà de 25 m, pertes de charge importantes et complément de fluide requis.',
        });
      } else if (pipeLengthM > 15) {
        alerts.push({
          id: `pipe_warn_${iu.id}`,
          severity: 'warning',
          targetId: iu.id,
          floorIndex: iu.floorIndex,
          title: `Liaison frigo longue : ${iu.name} (${pipeLengthM.toFixed(1)} m)`,
          detail: 'Envisager de rapprocher une UE (ou passer sur toit plat / 2e UE).',
        });
      }
      if (elevationDiffM > 10) {
        alerts.push({
          id: `elev_${iu.id}`,
          severity: 'warning',
          targetId: iu.id,
          floorIndex: iu.floorIndex,
          title: `Dénivelé important (${elevationDiffM.toFixed(1)} m) sur ${iu.name}`,
          detail: 'Vérifier le dénivelé maximal constructeur (souvent 10–15 m).',
        });
      }
    }

    // Évacuation des condensats (attribuée manuellement ou auto : jardin / point dédié / mur ext. vs pompe)
    const assignedDrain = iu.drainPointId
      ? layout.drains.find((d) => d.id === iu.drainPointId)
      : undefined;
    const floorDrains = layout.drains.filter((d) => d.floorIndex === iu.floorIndex);
    let nearestDrain: (typeof floorDrains)[number] | undefined;
    let drainDistanceM = 99;
    for (const d of floorDrains) {
      const dist = Math.hypot(iu.x - d.x, iu.z - d.z);
      if (dist < drainDistanceM) {
        drainDistanceM = dist;
        nearestDrain = d;
      }
    }

    const onExtWall = isNearExteriorWall(iu.x, iu.z, iu.floorIndex, scenario);
    let drainMode: IndoorUnitAudit['drainMode'] = 'condensate_pump';
    let linkedDrainId: string | null = null;
    const modePref = iu.drainModeOverride ?? 'auto';

    if (modePref === 'condensate_pump') {
      drainMode = 'condensate_pump';
      if (assignedDrain) {
        linkedDrainId = assignedDrain.id;
        drainDistanceM = Math.hypot(iu.x - assignedDrain.x, iu.z - assignedDrain.z);
      }
    } else if (modePref === 'gravity_garden') {
      drainMode = 'gravity_garden';
      if (assignedDrain) {
        linkedDrainId = assignedDrain.id;
        drainDistanceM = Math.hypot(iu.x - assignedDrain.x, iu.z - assignedDrain.z);
      } else {
        drainDistanceM = 0.8;
      }
    } else if (assignedDrain) {
      drainMode = 'gravity_drain';
      linkedDrainId = assignedDrain.id;
      drainDistanceM = Math.hypot(iu.x - assignedDrain.x, iu.z - assignedDrain.z);
      if (drainDistanceM > 6.5) {
        alerts.push({
          id: `drain_slope_${iu.id}`,
          severity: 'info',
          targetId: iu.id,
          floorIndex: iu.floorIndex,
          title: `Pente condensats à vérifier : ${iu.name} (${drainDistanceM.toFixed(1)} m)`,
          detail: `L’évacuation « ${assignedDrain.name} » est à ${drainDistanceM.toFixed(
            1
          )} m : prévoir ~${Math.round(drainDistanceM * 1.5)} cm de pente gravitaire (1,5 cm/m).`,
        });
      }
    } else if (drainDistanceM <= 3.2 && nearestDrain) {
      drainMode = 'gravity_drain';
      linkedDrainId = nearestDrain.id;
    } else if (onExtWall && iu.type !== 'ducted') {
      drainMode = 'gravity_wall';
      drainDistanceM = Math.min(drainDistanceM, 0.5);
    }

    if (drainMode === 'condensate_pump') {
      pumpsNeededCount += 1;
      alerts.push({
        id: `pump_${iu.id}`,
        severity: room?.type === 'bedroom' ? 'warning' : 'info',
        targetId: iu.id,
        floorIndex: iu.floorIndex,
        title: `Pompe de relevage condensats : ${iu.name}`,
        detail:
          room?.type === 'bedroom'
            ? `Évacuation la plus proche à ${drainDistanceM.toFixed(
                1
              )} m : une pompe de relevage peut générer un bruit en chambre. Reliez ce split à une évacuation jardin/chute ou placez-le sur mur extérieur.`
            : `Évacuation gravitaire éloignée (${drainDistanceM.toFixed(
                1
              )} m) : prévoir une pompe de relevage ou attribuer une évacuation jardin.`,
      });
    }

    // Cohérence soufflage vs bouches d'extraction VMC
    const floorExtracts = layout.vmcExtracts.filter((e) => e.floorIndex === iu.floorIndex);
    const blowRad = (iu.blowAngleDeg * Math.PI) / 180;
    const bx = Math.cos(blowRad);
    const bz = Math.sin(blowRad);
    let vmcShortCircuitRisk = false;

    for (const ext of floorExtracts) {
      const dx = ext.x - iu.x;
      const dz = ext.z - iu.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.2 && dist <= Math.min(4.0, iu.throwM)) {
        const dot = (dx * bx + dz * bz) / dist;
        if (dot >= 0.85) {
          vmcShortCircuitRisk = true;
          alerts.push({
            id: `vmc_${iu.id}_${ext.id}`,
            severity: 'warning',
            targetId: iu.id,
            floorIndex: iu.floorIndex,
            title: `Court-circuit flux VMC : ${iu.name}`,
            detail: `Le soufflage pointe directement vers la bouche d'extraction « ${ext.name} » (${dist.toFixed(
              1
            )} m). Orientez le split vers le cœur de pièce.`,
          });
          break;
        }
      }
    }

    // Gainable sans faux-plafond accessible ?
    if (iu.type === 'ducted' && rl?.effectiveCeilingAccess === 'none') {
      alerts.push({
        id: `duct_no_access_${iu.id}`,
        severity: 'critical',
        targetId: iu.id,
        floorIndex: iu.floorIndex,
        title: `Gainable sans faux-plafond : ${iu.name}`,
        detail:
          "Activez l'accès faux-plafond/combles sur cet étage ou remplacez par un mural/console.",
      });
    }

    allAlerts.push(...alerts);
    indoorAudits.push({
      unitId: iu.id,
      roomLoadW,
      midSeasonLoadW: Math.round(midSeasonLoadW),
      effectiveMaxKW,
      effectiveMinW,
      servedRoomCount: Math.max(1, effectiveServedIds.length),
      servedAreaM2: Math.round(effectiveAreaM2 * 10) / 10,
      coverageRatio,
      oversizedRisk,
      pipeLengthM,
      elevationDiffM,
      drainDistanceM: drainDistanceM > 50 ? 0 : Math.round(drainDistanceM * 10) / 10,
      drainMode,
      linkedDrainId,
      shortCycleRisk,
      vmcShortCircuitRisk,
      alerts,
    });
  }

  // Audit de chaque unité extérieure (UE)
  const outdoorAudits: OutdoorUnitAudit[] = [];
  for (const ou of outdoorUnits) {
    const alerts: PacAlert[] = [];
    const connected = indoorUnits.filter((iu) => iu.outdoorUnitId === ou.id);
    const effectiveHeatKW = getOutdoorEffectiveHeatKW(ou);
    const effectiveCoolKW = getOutdoorEffectiveCoolKW(ou);
    const sumIndoorRatedKW =
      Math.round(connected.reduce((a, u) => a + getIndoorEffectiveKW(u, ou), 0) * 100) / 100;
    const diversityRatio = effectiveHeatKW > 0 ? sumIndoorRatedKW / effectiveHeatKW : 0;

    // Calcul des besoins hiver cumulés des pièces desservies par cette UE
    const servedRoomIds = new Set<string>();
    for (const iu of connected) {
      for (const rid of getIndoorServedRoomIds(iu)) {
        servedRoomIds.add(rid);
      }
    }
    let servedWinterLossW = 0;
    let servedWinterReqW = 0;
    for (const rid of servedRoomIds) {
      const rl = roomLoads.find((r) => r.roomId === rid);
      if (!rl) continue;
      const sharersAll = indoorUnits.filter((u) => getIndoorServedRoomIds(u).includes(rid));
      const sharersThisOu = sharersAll.filter((u) => u.outdoorUnitId === ou.id);
      const totKW = sharersAll.reduce((s, u) => s + Math.max(0.5, u.ratedKW), 0);
      const thisKW = sharersThisOu.reduce((s, u) => s + Math.max(0.5, u.ratedKW), 0);
      const weight = totKW > 0 ? thisKW / totKW : 1;
      servedWinterLossW += rl.winterLossW * weight;
      servedWinterReqW += rl.winterRequiredW * weight;
    }
    const servedWinterLossKW = Math.round((servedWinterLossW / 1000) * 100) / 100;
    const servedWinterRequiredKW = Math.round((servedWinterReqW / 1000) * 100) / 100;
    const oversizeRatio =
      servedWinterRequiredKW > 0 ? effectiveHeatKW / servedWinterRequiredKW : 1;
    const ouMidSeasonW = servedWinterLossW * 0.4;
    const oversizedRisk =
      connected.length > 0 &&
      servedWinterRequiredKW > 0 &&
      (oversizeRatio > 1.75 ||
        (oversizeRatio > 1.45 && ou.minPowerW > ouMidSeasonW * 1.65));

    const auditsForOu = connected
      .map((u) => indoorAudits.find((a) => a.unitId === u.id))
      .filter((a): a is IndoorUnitAudit => Boolean(a));
    const totalPipeLengthM =
      Math.round(auditsForOu.reduce((a, x) => a + x.pipeLengthM, 0) * 10) / 10;
    const maxSinglePipeM = auditsForOu.reduce((m, x) => Math.max(m, x.pipeLengthM), 0);

    if (connected.length > ou.maxPorts) {
      alerts.push({
        id: `ports_${ou.id}`,
        severity: 'critical',
        targetId: ou.id,
        floorIndex: ou.floorIndex,
        title: `Trop d'UI sur ${ou.name} (${connected.length}/${ou.maxPorts})`,
        detail: "Ajoutez une seconde UE ou augmentez la capacité de l'UE.",
      });
    }
    if (connected.length > 0 && servedWinterRequiredKW > 0 && oversizeRatio < 0.85) {
      alerts.push({
        id: `ou_under_${ou.id}`,
        severity: 'critical',
        targetId: ou.id,
        floorIndex: ou.floorIndex,
        title: `Sous-dimensionnement UE : ${ou.name} (${Math.round(oversizeRatio * 100)} %)`,
        detail: `Puissance utile ${effectiveHeatKW.toFixed(1)} kW inférieure au besoin hiver (${servedWinterRequiredKW.toFixed(
          1
        )} kW). Relevez la modulation UE ou le calibre.`,
      });
    }
    if (oversizedRisk) {
      alerts.push({
        id: `ou_over_${ou.id}`,
        severity: 'warning',
        targetId: ou.id,
        floorIndex: ou.floorIndex,
        title: `Surpuissance UE : ${ou.name} (${Math.round(oversizeRatio * 100)} % du besoin)`,
        detail: `Puissance utile ${effectiveHeatKW.toFixed(1)} kW pour ${servedWinterRequiredKW.toFixed(
          1
        )} kW requis (mini Inverter ${ou.minPowerW} W). Réduisez le calibre ou modulez la puissance UE (Demand Control) pour éviter les courts-cycles.`,
      });
    }
    if (diversityRatio > 1.35) {
      alerts.push({
        id: `div_${ou.id}`,
        severity: 'warning',
        targetId: ou.id,
        floorIndex: ou.floorIndex,
        title: `Foisonnement élevé sur ${ou.name} (${Math.round(diversityRatio * 100)} %)`,
        detail:
          'La somme des UI dépasse 135 % de la puissance utile UE : risque de bridage si toutes les pièces chauffent ensemble par grand froid.',
      });
    }
    if (totalPipeLengthM > 60) {
      alerts.push({
        id: `totpipe_${ou.id}`,
        severity: 'warning',
        targetId: ou.id,
        floorIndex: ou.floorIndex,
        title: `Longueur totale frigo élevée sur ${ou.name} (${totalPipeLengthM.toFixed(0)} m)`,
        detail: 'Séparer en 2 UE (par étage) réduit fortement les longueurs et la charge fluide.',
      });
    }

    allAlerts.push(...alerts);
    outdoorAudits.push({
      unitId: ou.id,
      connectedIndoorCount: connected.length,
      sumIndoorRatedKW,
      effectiveHeatKW,
      effectiveCoolKW,
      servedWinterLossKW,
      servedWinterRequiredKW,
      oversizeRatio,
      oversizedRisk,
      diversityRatio,
      totalPipeLengthM,
      maxSinglePipeM,
      alerts,
    });
  }

  // Totaux par étage
  const floorTotals: PacInstallationAudit['floorTotals'] = {
    0: {
      areaM2: 0,
      winterLossW: 0,
      winterRequiredW: 0,
      summerPeakW: 0,
      summerRequiredW: 0,
      installedIndoorKW: 0,
    },
    1: {
      areaM2: 0,
      winterLossW: 0,
      winterRequiredW: 0,
      summerPeakW: 0,
      summerRequiredW: 0,
      installedIndoorKW: 0,
    },
  };

  for (const rl of roomLoads) {
    if (!rl.heated) continue;
    const ft = floorTotals[rl.floorIndex];
    ft.areaM2 += rl.areaM2;
    ft.winterLossW += rl.winterLossW;
    ft.winterRequiredW += rl.winterRequiredW;
    ft.summerPeakW += rl.summerPeakW;
    ft.summerRequiredW += rl.summerRequiredW;
  }
  for (const iu of indoorUnits) {
    const parentOu = outdoorUnits.find((o) => o.id === iu.outdoorUnitId);
    floorTotals[iu.floorIndex].installedIndoorKW += getIndoorEffectiveKW(iu, parentOu);
  }

  const totalPipeLengthM =
    Math.round(indoorAudits.reduce((a, x) => a + x.pipeLengthM, 0) * 10) / 10;
  const totalOutdoorKW =
    Math.round(outdoorUnits.reduce((a, u) => a + getOutdoorEffectiveHeatKW(u), 0) * 10) / 10;
  const totalIndoorKW =
    Math.round(
      indoorUnits.reduce((a, u) => {
        const parentOu = outdoorUnits.find((o) => o.id === u.outdoorUnitId);
        return a + getIndoorEffectiveKW(u, parentOu);
      }, 0) * 10
    ) / 10;

  // Score qualité /100
  const criticalCount = allAlerts.filter((a) => a.severity === 'critical').length;
  const warnCount = allAlerts.filter((a) => a.severity === 'warning').length;
  const score100 = Math.max(
    15,
    Math.min(100, Math.round(100 - criticalCount * 18 - warnCount * 6 - Math.max(0, totalPipeLengthM - 35) * 0.35))
  );

  return {
    rooms: roomLoads,
    floorTotals,
    indoorAudits,
    outdoorAudits,
    allAlerts,
    totalOutdoorUnits: outdoorUnits.length,
    totalIndoorUnits: indoorUnits.length,
    totalOutdoorKW,
    totalIndoorKW,
    totalPipeLengthM,
    pumpsNeededCount,
    score100,
  };
}

/** Place intelligemment une unité intérieure sur le meilleur mur de la pièce (face au centre, loin des extractions) */
function placeIndoorUnitInRoom(
  room: RoomZone,
  load: RoomThermalLoad,
  outdoorUnitId: string,
  isMultiSplit: boolean,
  scenario: HouseScenario,
  unitType: IndoorUnitType
): IndoorUnit {
  const rx0 = room.x - room.width / 2;
  const rx1 = room.x + room.width / 2;
  const rz0 = room.z - room.depth / 2;
  const rz1 = room.z + room.depth / 2;

  // Gainable : centré dans le plénum/plafond
  if (unitType === 'ducted') {
    const ratedKW = pickCommercialIndoorKW(load.designRequiredW);
    return {
      id: `iu_${room.id}`,
      name: `Gainable ${room.name}`,
      roomId: room.id,
      outdoorUnitId,
      floorIndex: room.floorIndex,
      type: 'ducted',
      ratedKW,
      minPowerW: getIndoorMinPowerW(ratedKW, isMultiSplit),
      x: Math.round(room.x * 100) / 100,
      z: Math.round(room.z * 100) / 100,
      blowAngleDeg: 90,
      throwM: Math.min(6, Math.max(3, Math.max(room.width, room.depth) * 0.75)),
    };
  }

  // Mural / Console : privilégier un mur extérieur de la pièce pour faciliter les condensats gravitaires
  const candidates: Array<{ x: number; z: number; angle: number; score: number }> = [
    { x: room.x, z: rz0 + 0.18, angle: 90, score: 0 }, // Mur Nord -> souffle Sud
    { x: room.x, z: rz1 - 0.18, angle: 270, score: 0 }, // Mur Sud -> souffle Nord
    { x: rx0 + 0.18, z: room.z, angle: 0, score: 0 }, // Mur Ouest -> souffle Est
    { x: rx1 - 0.18, z: room.z, angle: 180, score: 0 }, // Mur Est -> souffle Ouest
  ];

  for (const c of candidates) {
    if (isNearExteriorWall(c.x, c.z, room.floorIndex, scenario)) {
      c.score += 10;
    }
    // Préférer souffler dans le sens de la plus grande dimension de la pièce
    const blowsAlongX = c.angle === 0 || c.angle === 180;
    if (blowsAlongX && room.width >= room.depth) c.score += 3;
    if (!blowsAlongX && room.depth >= room.width) c.score += 3;
  }
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  const ratedKW = pickCommercialIndoorKW(load.designRequiredW);

  return {
    id: `iu_${room.id}`,
    name: `${unitType === 'console' ? 'Console' : 'Split'} ${room.name}`,
    roomId: room.id,
    outdoorUnitId,
    floorIndex: room.floorIndex,
    type: unitType,
    ratedKW,
    minPowerW: getIndoorMinPowerW(ratedKW, isMultiSplit),
    x: Math.round(best.x * 100) / 100,
    z: Math.round(best.z * 100) / 100,
    blowAngleDeg: best.angle,
    throwM: Math.min(7.5, Math.max(3.2, Math.max(room.width, room.depth) * 0.85)),
  };
}

function pickBestZoneForRooms(
  zones: OutdoorUnitZone[],
  targetRooms: RoomZone[],
  preferredFloor?: FloorIndex
): OutdoorUnitZone {
  const enabled = zones.filter((z) => z.enabled);
  const pool = enabled.length > 0 ? enabled : zones;
  if (pool.length === 0) {
    return {
      id: 'ou_zone_fallback',
      name: 'Façade Nord (sol)',
      floorIndex: 0,
      mount: 'ground',
      x: 0,
      z: -4.5,
      elevationM: 0.3,
      enabled: true,
    };
  }

  const cx =
    targetRooms.length > 0
      ? targetRooms.reduce((a, r) => a + r.x, 0) / targetRooms.length
      : 0;
  const cz =
    targetRooms.length > 0
      ? targetRooms.reduce((a, r) => a + r.z, 0) / targetRooms.length
      : 0;

  let best = pool[0];
  let bestScore = Infinity;
  for (const z of pool) {
    const dist = Math.abs(z.x - cx) + Math.abs(z.z - cz);
    const floorBonus = preferredFloor !== undefined && z.floorIndex === preferredFloor ? -2.5 : 0;
    const score = dist + floorBonus;
    if (score < bestScore) {
      bestScore = score;
      best = z;
    }
  }
  return best;
}

/**
 * Génère automatiquement 3 architectures PAC Air-Air comparables :
 * 1) Indépendante par étage (RDC + R+1 séparés, gainable si faux-plafond/combles accessibles)
 * 2) Mono-splits dédiés (rendement max, zéro court-cycle)
 * 3) Multi-split global centralisé (1 seule UE, ex. sur toit plat)
 */
export function generatePacProposals(
  scenario: HouseScenario,
  report: ScenarioThermalReport,
  layout: PacLayoutConfig
): PacProposalOption[] {
  const roomLoads = computeRoomThermalLoads(scenario, report, layout);
  const loadById = new Map(roomLoads.map((r) => [r.roomId, r]));

  // Pièces éligibles à une UI PAC Air-Air (pièces de vie, chambres, bureau — hors SDB/couloir/escalier)
  const targetRooms = layout.rooms.filter(
    (r) =>
      r.heated &&
      r.type !== 'bathroom' &&
      r.type !== 'hallway' &&
      r.type !== 'kitchen' &&
      r.type !== 'stairwell'
  );
  const rdcRooms = targetRooms.filter((r) => r.floorIndex === 0);
  const r1Rooms = targetRooms.filter((r) => r.floorIndex === 1);

  const buildProposal = (
    kind: PacArchitectureKind,
    title: string,
    subtitle: string,
    pros: string[],
    cons: string[],
    outdoorUnits: OutdoorUnit[],
    indoorUnits: IndoorUnit[]
  ): PacProposalOption => ({
    kind,
    title,
    subtitle,
    pros,
    cons,
    outdoorUnits,
    indoorUnits,
    audit: evaluatePacInstallation(scenario, report, layout, outdoorUnits, indoorUnits),
  });

  // --- PROPOSITION 1 : Indépendante par étage (1 UE RDC + 1 UE R+1, gainable si faux-plafond accessible) ---
  const p1Ou: OutdoorUnit[] = [];
  const p1Iu: IndoorUnit[] = [];

  for (const floorIdx of [0, 1] as FloorIndex[]) {
    const roomsOnFloor = floorIdx === 0 ? rdcRooms : r1Rooms;
    if (roomsOnFloor.length === 0) continue;

    const floorAccess = layout.floors[floorIdx]?.ceilingAccess ?? 'none';
    const zone = pickBestZoneForRooms(layout.outdoorZones, roomsOnFloor, floorIdx);
    const ouId = `ou_floor_${floorIdx}`;

    // Si faux-plafond/combles accessibles au R+1 (ou RDC) avec >= 2 pièces, proposer 1 gainable centralisé par étage !
    const useFloorDucted = floorAccess !== 'none' && roomsOnFloor.length >= 2;

    if (useFloorDucted) {
      const sumHeatW = roomsOnFloor.reduce(
        (a, r) => a + (loadById.get(r.id)?.winterRequiredW ?? 0),
        0
      );
      const sumCoolW = roomsOnFloor.reduce(
        (a, r) => a + (loadById.get(r.id)?.summerRequiredW ?? 0),
        0
      );
      const spec = pickOutdoorUnitSpec(
        pickCommercialIndoorKW(Math.max(sumHeatW, sumCoolW)),
        sumHeatW / 1000,
        sumCoolW / 1000,
        1
      );
      p1Ou.push({
        id: ouId,
        name: `UE ${floorIdx === 0 ? 'RDC' : 'R+1'} Gainable (${zone.name})`,
        zoneId: zone.id,
        floorIndex: zone.floorIndex,
        mount: zone.mount,
        x: zone.x,
        z: zone.z,
        elevationM: zone.elevationM,
        ratedHeatKW: spec.ratedHeatKW,
        ratedCoolKW: spec.ratedCoolKW,
        minPowerW: spec.minPowerW,
        maxPorts: Math.max(1, roomsOnFloor.length),
      });
      for (const r of roomsOnFloor) {
        const load = loadById.get(r.id)!;
        p1Iu.push(placeIndoorUnitInRoom(r, load, ouId, true, scenario, 'ducted'));
      }
    } else {
      const isMulti = roomsOnFloor.length > 1;
      const tempUnits = roomsOnFloor.map((r) => {
        const load = loadById.get(r.id)!;
        const uiType: IndoorUnitType =
          load.effectiveCeilingAccess !== 'none' ? 'ducted' : 'wall_split';
        return placeIndoorUnitInRoom(r, load, ouId, isMulti, scenario, uiType);
      });
      const sumKW = tempUnits.reduce((a, u) => a + u.ratedKW, 0);
      const sumHeatKW =
        roomsOnFloor.reduce((a, r) => a + (loadById.get(r.id)?.winterRequiredW ?? 0), 0) / 1000;
      const sumCoolKW =
        roomsOnFloor.reduce((a, r) => a + (loadById.get(r.id)?.summerRequiredW ?? 0), 0) / 1000;
      const spec = pickOutdoorUnitSpec(sumKW, sumHeatKW, sumCoolKW, tempUnits.length);

      p1Ou.push({
        id: ouId,
        name: `UE ${floorIdx === 0 ? 'RDC' : 'R+1'} (${zone.name})`,
        zoneId: zone.id,
        floorIndex: zone.floorIndex,
        mount: zone.mount,
        x: zone.x,
        z: zone.z,
        elevationM: zone.elevationM,
        ratedHeatKW: spec.ratedHeatKW,
        ratedCoolKW: spec.ratedCoolKW,
        minPowerW: spec.minPowerW,
        maxPorts: spec.maxPorts,
      });
      p1Iu.push(...tempUnits);
    }
  }

  const propPerFloor = buildProposal(
    'per_floor',
    '1 UE par étage (RDC + R+1)',
    'Séparation RDC / R+1 (multisplit ou gainable si faux-plafond accessible)',
    [
      'Redondance en cas de panne (1 étage reste chauffé)',
      'Liaisons frigorifiques courtes et rendements optimisés',
      'Gère les régimes jour (RDC) / nuit (R+1) séparément',
    ],
    ['2 unités extérieures à implanter (ex. sol RDC + toit plat)'],
    p1Ou,
    p1Iu
  );

  // --- PROPOSITION 2 : Mono-splits dédiés ---
  const p2Ou: OutdoorUnit[] = [];
  const p2Iu: IndoorUnit[] = [];
  const enabledZones = layout.outdoorZones.filter((z) => z.enabled);
  const zonePool = enabledZones.length > 0 ? enabledZones : layout.outdoorZones;

  targetRooms.forEach((r, idx) => {
    const load = loadById.get(r.id)!;
    const zone = pickBestZoneForRooms(zonePool, [r], r.floorIndex);
    const ouId = `ou_mono_${r.id}`;
    // Léger décalage visuel si plusieurs mono-splits partagent la même zone UE
    const spreadOffset = (idx % 3 - 1) * 0.65;
    const iuType: IndoorUnitType =
      load.effectiveCeilingAccess !== 'none' ? 'ducted' : 'wall_split';
    const iu = placeIndoorUnitInRoom(r, load, ouId, false, scenario, iuType);
    const spec = pickOutdoorUnitSpec(
      iu.ratedKW,
      load.winterRequiredW / 1000,
      load.summerRequiredW / 1000,
      1
    );

    p2Ou.push({
      id: ouId,
      name: `UE Mono ${r.name}`,
      zoneId: zone.id,
      floorIndex: zone.floorIndex,
      mount: zone.mount,
      x: Math.round((zone.x + spreadOffset) * 100) / 100,
      z: zone.z,
      elevationM: zone.elevationM,
      ratedHeatKW: spec.ratedHeatKW,
      ratedCoolKW: spec.ratedCoolKW,
      minPowerW: spec.minPowerW,
      maxPorts: 1,
    });
    p2Iu.push(iu);
  });

  const propMono = buildProposal(
    'mono_splits',
    'Mono-splits dédiés',
    '1 unité extérieure indépendante par pièce climatisée',
    [
      'SCOP / SEER réels maximaux et modulation très basse (zéro court-cycle)',
      'Indépendance totale pièce par pièce et fiabilité maximale',
    ],
    [`${p2Ou.length} unités extérieures à intégrer (façades / toits plats)`],
    p2Ou,
    p2Iu
  );

  // --- PROPOSITION 3 : Multi-split centralisé (1 seule UE globale) ---
  const p3Ou: OutdoorUnit[] = [];
  const p3Iu: IndoorUnit[] = [];
  if (targetRooms.length > 0) {
    const bestZone = pickBestZoneForRooms(layout.outdoorZones, targetRooms);
    const ouId = 'ou_central_1';
    const tempUnits = targetRooms.map((r) => {
      const load = loadById.get(r.id)!;
      const iuType: IndoorUnitType =
        load.effectiveCeilingAccess !== 'none' ? 'ducted' : 'wall_split';
      return placeIndoorUnitInRoom(r, load, ouId, true, scenario, iuType);
    });
    const sumKW = tempUnits.reduce((a, u) => a + u.ratedKW, 0);
    const sumHeatKW =
      targetRooms.reduce((a, r) => a + (loadById.get(r.id)?.winterRequiredW ?? 0), 0) / 1000;
    const sumCoolKW =
      targetRooms.reduce((a, r) => a + (loadById.get(r.id)?.summerRequiredW ?? 0), 0) / 1000;
    const spec = pickOutdoorUnitSpec(sumKW, sumHeatKW, sumCoolKW, tempUnits.length);

    p3Ou.push({
      id: ouId,
      name: `UE Centrale Multi (${bestZone.name})`,
      zoneId: bestZone.id,
      floorIndex: bestZone.floorIndex,
      mount: bestZone.mount,
      x: bestZone.x,
      z: bestZone.z,
      elevationM: bestZone.elevationM,
      ratedHeatKW: spec.ratedHeatKW,
      ratedCoolKW: spec.ratedCoolKW,
      minPowerW: spec.minPowerW,
      maxPorts: spec.maxPorts,
    });
    p3Iu.push(...tempUnits);
  }

  const propCentral = buildProposal(
    'central_multi',
    'Multi-split centralisé (1 UE)',
    'Une seule unité extérieure regroupant RDC et R+1',
    ['Impact esthétique minimal (1 seule UE, idéal sur toit plat)'],
    [
      'Liaisons frigorifiques plus longues entre étages',
      'Puissance mini élevée en nuit sur 1 seule petite chambre (court-cycles)',
    ],
    p3Ou,
    p3Iu
  );

  return [propPerFloor, propMono, propCentral];
}
