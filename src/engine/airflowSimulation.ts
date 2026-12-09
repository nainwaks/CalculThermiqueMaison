import {
  FloorIndex,
  PacLayoutConfig,
  ProjectedOpening2D,
  RoomThermalLoad,
} from '../types/pacLayout';
import { HouseScenario, ScenarioThermalReport } from '../types/thermal';
import {
  computeRoomThermalLoads,
  computeSharedWalls,
  getIndoorEffectiveKW,
  getIndoorServedRoomIds,
  getOutdoorEffectiveCoolKW,
  getOutdoorEffectiveHeatKW,
  getVolumeFootprintRect,
  getVolumesForFloor,
} from './pacLayoutEngine';

export type AirflowSeasonMode = 'winter' | 'summer';

/**
 * Facteur de maintien de puissance calorifique d'une PAC Air-Air R-32 standard (Daikin Perfera/MXM,
 * Hitachi airHome/RAM-G) par temps froid, dégivrages inclus (moyenne Eurovent EN 14825) :
 * - +7 °C (nominal) : 100 %
 * -  0 °C           :  85,5 %
 * - -5 °C (Bordeaux):  75 % (−25 %)
 * - -7 °C           :  71 % (−29 %)
 */
export function getWinterColdDeratingFactor(tExtC: number): number {
  if (tExtC >= 7) return 1.0;
  if (tExtC >= -7) {
    const ratio = (7 - tExtC) / 14;
    return Number((1.0 - ratio * 0.29).toFixed(3));
  }
  return Number(Math.max(0.55, 0.71 - (-7 - tExtC) * 0.016).toFixed(3));
}

export interface AirflowStreamline {
  id: string;
  kind: 'pac' | 'vmc';
  /** Points en coordonnées monde (m) */
  points: Array<{ x: number; z: number }>;
  /** Vitesse moyenne le long de la ligne (m/s) */
  avgSpeedMs: number;
}

export interface RoomAirflowStats {
  roomId: string;
  roomName: string;
  /** Température moyenne dans la pièce (°C) */
  avgTempC: number;
  /** Température au point le plus défavorable (le plus froid en hiver, le plus chaud en été) */
  worstTempC: number;
  /** Position monde (m) du point le plus défavorable */
  worstX: number;
  worstZ: number;
  /** Écart absolu au point le plus défavorable par rapport à la consigne (°C) */
  maxDeltaFromSetpointC: number;
  /** Vitesse d'air moyenne dans la pièce (m/s) */
  avgAirSpeedMs: number;
  /** Statut de confort jusqu'au bout de la pièce */
  status: 'good' | 'marginal' | 'insufficient';
}

export interface StackEffectCouplingResult {
  enabled: boolean;
  /** Surface libre de trémie utilisée pour l'échange vertical (m²) */
  openingAreaM2: number;
  /** Hauteur inter-étages Δz utilisée pour le tirage thermique (m) */
  deltaZM: number;
  /** Température moyenne en cage d'escalier RDC (°C) */
  rdcStairTempC: number;
  /** Température moyenne en cage d'escalier R+1 (°C) */
  r1StairTempC: number;
  /** Régime d'écoulement vertical par flottabilité */
  regime: 'buoyancy_up' | 'stratified' | 'neutral';
  /** Débit convectif bidirectionnel de flottabilité (m³/h) */
  buoyancyFlowM3h: number;
  /** Débit net VMC transitant par l'escalier (+ = RDC → R+1, - = R+1 → RDC, m³/h) */
  vmcTransferM3h: number;
  /** Flux thermique net transféré du RDC vers le R+1 (+ = monte au R+1, - = descend au RDC, W) */
  heatTransferRdcToR1W: number;
  /** Position (x, z) de la trémie sur l'étage courant pour le badge 2D */
  stairwellX: number;
  stairwellZ: number;
  /** Nom de la pièce escalier sur l'étage courant */
  stairwellName: string;
}

export type SummerHeatwaveDuration = 'short_peak' | 'prolonged';

export interface AirflowSimulationOptions {
  /** Active le couplage 2,5D RDC ↔ R+1 par effet cheminée dans la cage d'escalier */
  enableStackEffect?: boolean;
  /** Désactive les unités intérieures PAC (ex. étude surchauffe d'été au plus chaud sans climatisation) */
  disablePac?: boolean;
  /** Volets roulants extérieurs fermés en été (coupe ~88 % des apports solaires directs vitrages, NF EN ISO 52022-1) */
  shuttersClosed?: boolean;
  /** Régime de canicule en été sans clim : pic transitoire quelques heures ('short_peak') vs canicule prolongée 4–5 j ('prolonged') */
  heatwaveDuration?: SummerHeatwaveDuration;
  /** Température minimale extérieure la nuit en période de canicule (°C, défaut 22 °C — seuil canicule Gironde/Bordeaux 22–24 °C) */
  summerNightMinC?: number;
}

export interface FloorAirflowSimulation {
  floorIndex: FloorIndex;
  season: AirflowSeasonMode;
  /** true si les unités intérieures PAC sont actives, false en évolution libre sans clim/chauffage */
  pacActive: boolean;
  /** true si les volets roulants extérieurs sont baissés (été) */
  shuttersClosed: boolean;
  /** Régime de canicule retenu en été sans clim */
  heatwaveDuration: SummerHeatwaveDuration;
  /** Température extérieure de référence utilisée pour la simulation (°C) */
  exteriorTempC: number;
  /** Facteur de déclassement grand froid appliqué à la puissance PAC en hiver (1.0 à +7°C, ~0.75 à -5°C, ~0.71 à -7°C) */
  winterColdDeratingFactor: number;
  /** Température minimale extérieure nocturne retenue en été sans clim (°C) */
  summerNightMinC: number;
  doorsOpen: boolean;
  setpointC: number;
  cellSizeM: number;
  originX: number;
  originZ: number;
  cols: number;
  rows: number;
  /** 1 si cellule intérieure à l'étage, 0 sinon */
  insideMask: Uint8Array;
  /** Température (°C) par cellule (NaN hors maison) */
  tempGrid: Float32Array;
  /** Composantes vitesse combinée (PAC + VMC) en m/s */
  vxGrid: Float32Array;
  vzGrid: Float32Array;
  /** Lignes de courant PAC (respectant murs et portes) */
  pacStreamlines: AirflowStreamline[];
  /** Lignes de courant VMC (entrées d'air -> portes -> bouches extraction) */
  vmcStreamlines: AirflowStreamline[];
  /** Diagnostic par pièce */
  roomStats: RoomAirflowStats[];
  /** Point le plus critique de tout l'étage */
  worstFloorPoint: { x: number; z: number; tempC: number; roomName: string } | null;
  /** Températures min / max sur l'étage */
  minTempC: number;
  maxTempC: number;
  /** Écart maximal (consigne vs recoin le plus défavorisé) */
  maxDeltaC: number;
  /** Couplage vertical 2,5D RDC ↔ R+1 par effet cheminée (si actif et maison R+1 avec trémie) */
  stackEffect?: StackEffectCouplingResult | null;
}

interface InternalStackInjection {
  roomId: string;
  heatW: number;
}

/**
 * Calcule une simulation aéraulique & thermique 2D (ou 2,5D couplée RDC ↔ R+1 par effet cheminée)
 * respectant la géométrie réelle des pièces, cloisons partagées, portes et passages ouverts.
 */
export function runFloorAirflowSimulation(
  scenario: HouseScenario,
  report: ScenarioThermalReport,
  layout: PacLayoutConfig,
  openings2D: ProjectedOpening2D[],
  floorIndex: FloorIndex,
  season: AirflowSeasonMode,
  doorsOpen = true,
  precomputedLoads?: RoomThermalLoad[],
  options?: AirflowSimulationOptions
): FloorAirflowSimulation {
  if (options?.enableStackEffect) {
    const coupled = runCoupledHouseAirflowSimulation(
      scenario,
      report,
      layout,
      openings2D,
      season,
      doorsOpen,
      precomputedLoads,
      options
    );
    if (coupled) {
      return floorIndex === 0 ? coupled.rdc : coupled.r1;
    }
  }

  return runSingleFloorAirflowSimulation(
    scenario,
    report,
    layout,
    openings2D,
    floorIndex,
    season,
    doorsOpen,
    precomputedLoads,
    null,
    options
  );
}

function runSingleFloorAirflowSimulation(
  scenario: HouseScenario,
  report: ScenarioThermalReport,
  layout: PacLayoutConfig,
  openings2D: ProjectedOpening2D[],
  floorIndex: FloorIndex,
  season: AirflowSeasonMode,
  doorsOpen = true,
  precomputedLoads?: RoomThermalLoad[],
  stackInjection?: InternalStackInjection | null,
  options?: AirflowSimulationOptions
): FloorAirflowSimulation {
  const pacActive = !options?.disablePac;
  const shuttersClosed = season === 'summer' && Boolean(options?.shuttersClosed);
  const heatwaveDuration: SummerHeatwaveDuration = options?.heatwaveDuration ?? 'short_peak';
  const summerNightMinC = Math.max(14, Math.min(28, options?.summerNightMinC ?? 22));
  const setpointC =
    season === 'winter' ? scenario.climate.tIndoor : report.cooling.tSummerIndoor;
  const exteriorC =
    season === 'winter' ? scenario.climate.tBase : report.cooling.tSummerDesignExt;

  const roomsOnFloor = layout.rooms.filter((r) => r.floorIndex === floorIndex && r.heated);
  const volsOnFloor = getVolumesForFloor(scenario, floorIndex);
  const sharedWalls = computeSharedWalls(layout.rooms, floorIndex);
  const doorsOnFloor = (layout.doors ?? []).filter((d) => d.floorIndex === floorIndex);
  const indoorOnFloor = pacActive
    ? layout.indoorUnits.filter((u) => u.floorIndex === floorIndex)
    : [];
  const openingsOnFloor = openings2D.filter((o) => o.floorIndex === floorIndex);
  const vmcOnFloor = layout.vmcExtracts.filter((v) => v.floorIndex === floorIndex);
  const roomLoads = precomputedLoads ?? computeRoomThermalLoads(scenario, report, layout);
  const loadById = new Map(roomLoads.map((l) => [l.roomId, l]));

  // 1. Déterminer la boîte englobante de l'étage
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const r of roomsOnFloor) {
    minX = Math.min(minX, r.x - r.width / 2);
    maxX = Math.max(maxX, r.x + r.width / 2);
    minZ = Math.min(minZ, r.z - r.depth / 2);
    maxZ = Math.max(maxZ, r.z + r.depth / 2);
  }
  for (const v of volsOnFloor) {
    const rect = getVolumeFootprintRect(v);
    minX = Math.min(minX, rect.x0);
    maxX = Math.max(maxX, rect.x1);
    minZ = Math.min(minZ, rect.z0);
    maxZ = Math.max(maxZ, rect.z1);
  }
  if (!Number.isFinite(minX)) {
    minX = -4;
    maxX = 4;
    minZ = -4;
    maxZ = 4;
  }

  const pad = 0.4;
  const originX = minX - pad;
  const originZ = minZ - pad;
  const spanX = maxX - minX + 2 * pad;
  const spanZ = maxZ - minZ + 2 * pad;
  // Pas de grille ~0.28 m (borné entre 0.22 et 0.40 m pour rester < 4 ms même sur de très grandes maisons)
  const cellSizeM = Math.max(0.24, Math.min(0.4, Math.max(spanX, spanZ) / 44));
  const cols = Math.max(12, Math.min(56, Math.ceil(spanX / cellSizeM)));
  const rows = Math.max(12, Math.min(56, Math.ceil(spanZ / cellSizeM)));
  const N = cols * rows;

  const cellCenterX = (c: number) => originX + (c + 0.5) * cellSizeM;
  const cellCenterZ = (r: number) => originZ + (r + 0.5) * cellSizeM;
  const worldToCol = (x: number) =>
    Math.max(0, Math.min(cols - 1, Math.floor((x - originX) / cellSizeM)));
  const worldToRow = (z: number) =>
    Math.max(0, Math.min(rows - 1, Math.floor((z - originZ) / cellSizeM)));

  // 2. Masque d'appartenance aux pièces & volumes chauffés
  const insideMask = new Uint8Array(N);
  const cellRoomIdx = new Int16Array(N).fill(-1);

  for (let r = 0; r < rows; r += 1) {
    const cz = cellCenterZ(r);
    for (let c = 0; c < cols; c += 1) {
      const cx = cellCenterX(c);
      const idx = r * cols + c;

      // Priorité aux pièces explicitement définies
      for (let ri = 0; ri < roomsOnFloor.length; ri += 1) {
        const rm = roomsOnFloor[ri];
        if (
          cx >= rm.x - rm.width / 2 - 0.02 &&
          cx <= rm.x + rm.width / 2 + 0.02 &&
          cz >= rm.z - rm.depth / 2 - 0.02 &&
          cz <= rm.z + rm.depth / 2 + 0.02
        ) {
          insideMask[idx] = 1;
          cellRoomIdx[idx] = ri;
          break;
        }
      }

      // Si aucune pièce définie n'existe, fallback sur l'enveloppe 3D
      if (!insideMask[idx] && roomsOnFloor.length === 0) {
        for (const v of volsOnFloor) {
          const rect = getVolumeFootprintRect(v);
          if (cx >= rect.x0 && cx <= rect.x1 && cz >= rect.z0 && cz <= rect.z1) {
            insideMask[idx] = 1;
            break;
          }
        }
      }
    }
  }

  // 3. Perméabilité des arêtes entre cellules adjacentes (cloisons bloquantes sauf portes / passages ouverts)
  // permRightVmc / permRightTh : entre (c, r) et (c+1, r)
  // permDownVmc  / permDownTh  : entre (c, r) et (c, r+1)
  const permRightVmc = new Float32Array(N);
  const permDownVmc = new Float32Array(N);
  const permRightTh = new Float32Array(N);
  const permDownTh = new Float32Array(N);

  const checkEdgeCrossing = (
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    roomIdxA: number,
    roomIdxB: number
  ): { vmc: number; thermal: number } => {
    // Si même pièce -> passage 100 % libre
    if (roomIdxA === roomIdxB) return { vmc: 1.0, thermal: 1.0 };

    const mx = (x1 + x2) / 2;
    const mz = (z1 + z2) / 2;
    const isHorizontalMove = Math.abs(x2 - x1) > Math.abs(z2 - z1);
    const neededDoorOrientation = isHorizontalMove ? 'vertical' : 'horizontal';

    // Vérifier si une porte ou un passage ouvert autorise le passage sur cette arête
    for (const d of doorsOnFloor) {
      if (d.orientation !== neededDoorOrientation) continue;
      const halfW = Math.max(0.4, d.widthM / 2 + cellSizeM * 0.35);
      const alongDist = isHorizontalMove ? Math.abs(mz - d.z) : Math.abs(mx - d.x);
      const perpDist = isHorizontalMove ? Math.abs(mx - d.x) : Math.abs(mz - d.z);
      if (alongDist <= halfW && perpDist <= cellSizeM * 0.85) {
        if (d.kind === 'open_arch') {
          return { vmc: 1.0, thermal: 1.0 };
        }
        // Porte battante (calibrée en conductance réelle W/K sur baseDiffWK = 850 W/K) :
        // Respecte l'état individuel (d.isClosed) s'il est défini, sinon suit le réglage global doorsOpen
        const isDoorOpen = d.isClosed != null ? !d.isClosed : doorsOpen;
        // - ouverte : ~230 W/K total sur 0,83 m (~76 W/K par cellule -> perm 0.09)
        // - fermée : ~15 W/K total (feuille bois + détalonnage -> perm 0.006)
        return isDoorOpen ? { vmc: 0.95, thermal: 0.09 } : { vmc: 0.55, thermal: 0.006 };
      }
    }

    // Si aucune porte ici, vérifier si une cloison partagée sépare ces deux pièces
    const hasWall =
      (roomIdxA >= 0 && roomIdxB >= 0 && roomIdxA !== roomIdxB) ||
      sharedWalls.some((sw) => {
        if (sw.orientation !== neededDoorOrientation) return false;
        const perp = isHorizontalMove ? Math.abs(mx - sw.x1) : Math.abs(mz - sw.z1);
        const alongOk = isHorizontalMove
          ? mz >= sw.z1 - 0.15 && mz <= sw.z2 + 0.15
          : mx >= sw.x1 - 0.15 && mx <= sw.x2 + 0.15;
        return perp <= cellSizeM * 0.7 && alongOk;
      });

    if (hasWall) {
      // Cloison pleine Placo 72 mm : imperméable à l'air (0), conduction réelle U·h·Δx ≈ 1,35 W/K (perm 0.0016)
      return { vmc: 0.0, thermal: 0.0016 };
    }
    return { vmc: 1.0, thermal: 1.0 };
  };

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const idx = r * cols + c;
      if (!insideMask[idx]) continue;
      const x1 = cellCenterX(c);
      const z1 = cellCenterZ(r);

      if (c + 1 < cols && insideMask[idx + 1]) {
        const res = checkEdgeCrossing(
          x1,
          z1,
          cellCenterX(c + 1),
          z1,
          cellRoomIdx[idx],
          cellRoomIdx[idx + 1]
        );
        permRightVmc[idx] = res.vmc;
        permRightTh[idx] = res.thermal;
      }
      if (r + 1 < rows && insideMask[idx + cols]) {
        const res = checkEdgeCrossing(
          x1,
          z1,
          x1,
          cellCenterZ(r + 1),
          cellRoomIdx[idx],
          cellRoomIdx[idx + cols]
        );
        permDownVmc[idx] = res.vmc;
        permDownTh[idx] = res.thermal;
      }
    }
  }

  // Helpers d'accès à la perméabilité d'une cellule vers ses 4 voisins
  const getPermVmc = (c: number, r: number, dir: 'L' | 'R' | 'U' | 'D'): number => {
    if (dir === 'R') return c + 1 < cols ? permRightVmc[r * cols + c] : 0;
    if (dir === 'L') return c > 0 ? permRightVmc[r * cols + (c - 1)] : 0;
    if (dir === 'D') return r + 1 < rows ? permDownVmc[r * cols + c] : 0;
    return r > 0 ? permDownVmc[(r - 1) * cols + c] : 0;
  };
  const getPermTh = (c: number, r: number, dir: 'L' | 'R' | 'U' | 'D'): number => {
    if (dir === 'R') return c + 1 < cols ? permRightTh[r * cols + c] : 0;
    if (dir === 'L') return c > 0 ? permRightTh[r * cols + (c - 1)] : 0;
    if (dir === 'D') return r + 1 < rows ? permDownTh[r * cols + c] : 0;
    return r > 0 ? permDownTh[(r - 1) * cols + c] : 0;
  };

  // Trouver la cellule intérieure la plus proche d'un point monde (x, z)
  const findNearestInsideCell = (wx: number, wz: number): number => {
    const c0 = worldToCol(wx);
    const r0 = worldToRow(wz);
    if (insideMask[r0 * cols + c0]) return r0 * cols + c0;
    let bestIdx = -1;
    let bestD = Infinity;
    for (let rad = 1; rad <= 6; rad += 1) {
      for (let dr = -rad; dr <= rad; dr += 1) {
        for (let dc = -rad; dc <= rad; dc += 1) {
          const nc = c0 + dc;
          const nr = r0 + dr;
          if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
          const idx = nr * cols + nc;
          if (!insideMask[idx]) continue;
          const d = Math.hypot(cellCenterX(nc) - wx, cellCenterZ(nr) - wz);
          if (d < bestD) {
            bestD = d;
            bestIdx = idx;
          }
        }
      }
      if (bestIdx >= 0) return bestIdx;
    }
    return -1;
  };

  // 4. Résolution du champ de flux VMC (Potentiel de Darcy 2D respectant les cloisons et portes)
  const vmcSource = new Float32Array(N);
  const vmcInletSeeds: Array<{ x: number; z: number; flow: number }> = [];
  let totalInletFlow = 0;

  for (const op of openingsOnFloor) {
    if (!op.hasAirInlet || op.airInletMaxM3h <= 0) continue;
    const idx = findNearestInsideCell(op.x, op.z);
    if (idx < 0) continue;
    vmcSource[idx] += op.airInletMaxM3h;
    totalInletFlow += op.airInletMaxM3h;
    const cc = idx % cols;
    const cr = (idx - cc) / cols;
    vmcInletSeeds.push({ x: cellCenterX(cc), z: cellCenterZ(cr), flow: op.airInletMaxM3h });
  }

  const extractCells: number[] = [];
  const extractTargets: Array<{ idx: number; x: number; z: number }> = [];
  for (const ex of vmcOnFloor) {
    const idx = findNearestInsideCell(ex.x, ex.z);
    if (idx >= 0) {
      extractCells.push(idx);
      extractTargets.push({ idx, x: ex.x, z: ex.z });
    }
  }
  // Si pas de bouche d'extraction sur cet étage mais une cage d'escalier existe, elle joue le rôle de transfert
  if (extractCells.length === 0) {
    const stair = roomsOnFloor.find((rm) => rm.type === 'stairwell');
    if (stair) {
      const idx = findNearestInsideCell(stair.x, stair.z);
      if (idx >= 0) {
        extractCells.push(idx);
        extractTargets.push({ idx, x: stair.x, z: stair.z });
      }
    }
  }

  // Résolution itérative du potentiel VMC phi (Gauss-Seidel + SOR en Float64 avec initialisation BFS)
  const phiVmc = new Float64Array(N);
  const vmcReachable = new Uint8Array(N);
  const vmcVx = new Float32Array(N);
  const vmcVz = new Float32Array(N);
  const vmcScale = 0.018 / cellSizeM;

  if (totalInletFlow > 0 && extractCells.length > 0) {
    // 1. BFS depuis les bouches d'extraction pour identifier les cellules accessibles
    //    et initialiser un potentiel strictement croissant loin des bouches (évite tout faux puits dans les angles)
    const bfsDist = new Float64Array(N);
    bfsDist.fill(Infinity);
    const queue: number[] = [];
    for (const exIdx of extractCells) {
      if (insideMask[exIdx] && bfsDist[exIdx] === Infinity) {
        bfsDist[exIdx] = 0;
        vmcReachable[exIdx] = 1;
        queue.push(exIdx);
      }
    }
    let qHead = 0;
    while (qHead < queue.length) {
      const cur = queue[qHead];
      qHead += 1;
      const cc = cur % cols;
      const cr = (cur - cc) / cols;
      const dNext = bfsDist[cur] + 1;
      const neighbors: Array<{ nIdx: number; perm: number }> = [
        { nIdx: cur - 1, perm: getPermVmc(cc, cr, 'L') },
        { nIdx: cur + 1, perm: getPermVmc(cc, cr, 'R') },
        { nIdx: cur - cols, perm: getPermVmc(cc, cr, 'U') },
        { nIdx: cur + cols, perm: getPermVmc(cc, cr, 'D') },
      ];
      for (const nb of neighbors) {
        if (nb.perm <= 0 || nb.nIdx < 0 || nb.nIdx >= N || !insideMask[nb.nIdx]) continue;
        if (bfsDist[nb.nIdx] === Infinity) {
          bfsDist[nb.nIdx] = dNext;
          vmcReachable[nb.nIdx] = 1;
          queue.push(nb.nIdx);
        }
      }
    }

    // 2. Équilibrer strictement le bilan entrées / extractions sur les cellules accessibles
    let reachableInletFlow = 0;
    for (let i = 0; i < N; i += 1) {
      if (vmcReachable[i]) {
        reachableInletFlow += vmcSource[i];
        phiVmc[i] = bfsDist[i] * 0.5;
      } else {
        vmcSource[i] = 0;
      }
    }

    if (reachableInletFlow > 0) {
      const perExtract = reachableInletFlow / extractCells.length;
      for (const exIdx of extractCells) {
        vmcSource[exIdx] -= perExtract;
      }

      // 3. Convergence poussée (SOR Float64) afin de franchir proprement plusieurs portes en série
      const anchorIdx = extractCells[0];
      const omega = 1.72;
      for (let iter = 0; iter < 850; iter += 1) {
        let maxDelta = 0;
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            const idx = r * cols + c;
            if (!vmcReachable[idx] || idx === anchorIdx) continue;
            const pL = getPermVmc(c, r, 'L');
            const pR = getPermVmc(c, r, 'R');
            const pU = getPermVmc(c, r, 'U');
            const pD = getPermVmc(c, r, 'D');
            const sumP = pL + pR + pU + pD;
            if (sumP < 1e-6) continue;

            let acc = vmcSource[idx] * 0.25;
            if (pL > 0) acc += pL * phiVmc[idx - 1];
            if (pR > 0) acc += pR * phiVmc[idx + 1];
            if (pU > 0) acc += pU * phiVmc[idx - cols];
            if (pD > 0) acc += pD * phiVmc[idx + cols];
            const next = acc / sumP;
            const delta = omega * (next - phiVmc[idx]);
            phiVmc[idx] += delta;
            const absD = Math.abs(delta);
            if (absD > maxDelta) maxDelta = absD;
          }
        }
        phiVmc[anchorIdx] = 0;
        if (iter >= 40 && maxDelta < 1e-4) break;
      }

      // 4. Dériver la vitesse VMC moyenne par cellule (flux conservatifs sur les 4 faces, flux nul contre les cloisons)
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const idx = r * cols + c;
          if (!vmcReachable[idx]) continue;
          const pL = getPermVmc(c, r, 'L');
          const pR = getPermVmc(c, r, 'R');
          const pU = getPermVmc(c, r, 'U');
          const pD = getPermVmc(c, r, 'D');

          const qL = pL > 0 ? pL * (phiVmc[idx - 1] - phiVmc[idx]) : 0;
          const qR = pR > 0 ? pR * (phiVmc[idx] - phiVmc[idx + 1]) : 0;
          const qU = pU > 0 ? pU * (phiVmc[idx - cols] - phiVmc[idx]) : 0;
          const qD = pD > 0 ? pD * (phiVmc[idx] - phiVmc[idx + cols]) : 0;

          vmcVx[idx] = 0.5 * (qL + qR) * vmcScale;
          vmcVz[idx] = 0.5 * (qU + qD) * vmcScale;
        }
      }
    }
  }

  // 5. Champ de flux PAC (jets des unités intérieures respectant murs & passages + diffusion de retour)
  const pacVx = new Float32Array(N);
  const pacVz = new Float32Array(N);
  const pacJetWeight = new Float32Array(N); // intensité locale du jet PAC (0..1+)

  interface UnitThermalProfile {
    maxPowerW: number;
    depositCells: Array<{ idx: number; frac: number }>;
    installRoomCells: number[];
    servedCells: number[];
    isMultiRoom: boolean;
    modulation: number;
  }
  const unitProfiles: UnitThermalProfile[] = [];
  const roomIndexById = new Map(roomsOnFloor.map((rm, idx) => [rm.id, idx]));

  // Fonction utilitaire : trace un rayon de jet depuis un split et vérifie le franchissement murs/portes
  const traceRayAttenuation = (
    x0: number,
    z0: number,
    x1: number,
    z1: number
  ): number => {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(2, Math.ceil(dist / (cellSizeM * 0.55)));
    let atten = 1.0;
    let prevC = worldToCol(x0);
    let prevR = worldToRow(z0);

    for (let s = 1; s <= steps; s += 1) {
      const t = s / steps;
      const px = x0 + (x1 - x0) * t;
      const pz = z0 + (z1 - z0) * t;
      const c = worldToCol(px);
      const r = worldToRow(pz);
      if (c === prevC && r === prevR) continue;
      if (!insideMask[r * cols + c]) return 0;

      // Vérifier la perméabilité thermique de chaque pas horizontal / vertical franchi
      if (c !== prevC) {
        const stepDir = c > prevC ? 'R' : 'L';
        const p = getPermTh(prevC, prevR, stepDir);
        if (p < 0.05) return 0; // bloqué par une cloison pleine ou porte fermée
        atten *= p;
        prevC = c;
      }
      if (r !== prevR) {
        const stepDir = r > prevR ? 'D' : 'U';
        const p = getPermTh(prevC, prevR, stepDir);
        if (p < 0.05) return 0;
        atten *= p;
        prevR = r;
      }
      if (atten < 0.05) return 0;
    }
    return atten;
  };

  for (const iu of indoorOnFloor) {
    const iuIdx = findNearestInsideCell(iu.x, iu.z);
    if (iuIdx < 0) continue;

    const angleRad = (iu.blowAngleDeg * Math.PI) / 180;
    const bx = Math.cos(angleRad);
    const bz = Math.sin(angleRad);
    // Portée effective légèrement modulée par le calibre
    const maxThrow = Math.max(2.5, iu.throwM * (0.9 + Math.min(0.35, iu.ratedKW * 0.05)));
    const exitSpeed = iu.type === 'ducted' ? 1.4 : 2.2 + Math.min(2.0, iu.ratedKW * 0.35);

    // 5a. Jet direct bloqué par les cloisons (et traversant les passages/portes ouvertes)
    const unitDepositWeights = new Float32Array(N);
    let sumDepositW = 0;

    for (let r = 0; r < rows; r += 1) {
      const cz = cellCenterZ(r);
      for (let c = 0; c < cols; c += 1) {
        const idx = r * cols + c;
        if (!insideMask[idx]) continue;
        const cx = cellCenterX(c);
        const dx = cx - iu.x;
        const dz = cz - iu.z;
        const dist = Math.hypot(dx, dz);
        if (dist > maxThrow * 1.15) continue;

        let angularFactor = 1.0;
        let dirX = bx;
        let dirZ = bz;
        if (iu.type === 'ducted') {
          angularFactor = 1.0;
          if (dist > 0.05) {
            dirX = dx / dist;
            dirZ = dz / dist;
          }
        } else if (dist > 0.15) {
          const ux = dx / dist;
          const uz = dz / dist;
          const dot = ux * bx + uz * bz;
          if (dot < 0.35) continue; // cône élargi (~±68° avec entraînement latéral)
          angularFactor = Math.pow((dot - 0.35) / 0.65, 1.3);
          dirX = bx * 0.65 + ux * 0.35;
          dirZ = bz * 0.65 + uz * 0.35;
          const dLen = Math.hypot(dirX, dirZ) || 1;
          dirX /= dLen;
          dirZ /= dLen;
        }

        const rayAtten = traceRayAttenuation(iu.x, iu.z, cx, cz);
        if (rayAtten <= 0.04) continue;

        const decay = Math.exp(-dist / Math.max(1.8, maxThrow * 0.55));
        const speed = exitSpeed * angularFactor * decay * rayAtten;
        pacVx[idx] += dirX * speed;
        pacVz[idx] += dirZ * speed;
        pacJetWeight[idx] += angularFactor * decay * rayAtten;

        // Dépôt thermique dans le panache du jet (plus proche du split)
        const depW = (0.35 + angularFactor) * Math.exp(-dist / Math.max(1.5, maxThrow * 0.48)) * rayAtten;
        unitDepositWeights[idx] = depW;
        sumDepositW += depW;
      }
    }

    // 5b. Propagation de surpression / entraînement par les portes ouvertes (recirculation contournant les murs)
    // On calcule un petit potentiel depuis le cœur du jet vers le reste des pièces accessibles pour créer
    // un léger flux convectif qui franchit les portes même hors axe direct du split !
    const phiJet = new Float32Array(N);
    const jetCenterX = iu.x + bx * Math.min(1.6, maxThrow * 0.35);
    const jetCenterZ = iu.z + bz * Math.min(1.6, maxThrow * 0.35);
    const jetCoreIdx = findNearestInsideCell(jetCenterX, jetCenterZ);
    if (jetCoreIdx >= 0) {
      phiJet[jetCoreIdx] = 1.0;
      for (let it = 0; it < 45; it += 1) {
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            const idx = r * cols + c;
            if (!insideMask[idx] || idx === jetCoreIdx) continue;
            const pL = getPermTh(c, r, 'L');
            const pR = getPermTh(c, r, 'R');
            const pU = getPermTh(c, r, 'U');
            const pD = getPermTh(c, r, 'D');
            const sumP = pL + pR + pU + pD;
            if (sumP < 1e-4) continue;
            let acc = 0;
            if (pL > 0) acc += pL * phiJet[idx - 1];
            if (pR > 0) acc += pR * phiJet[idx + 1];
            if (pU > 0) acc += pU * phiJet[idx - cols];
            if (pD > 0) acc += pD * phiJet[idx + cols];
            // Légère dissipation vers l'air ambiant (0.96) pour décroître avec la distance
            phiJet[idx] = (acc / sumP) * 0.96;
          }
        }
      }

      // Ajouter ce léger courant convectif secondaire (contournement des cloisons via portes)
      const convScale = (0.35 + iu.ratedKW * 0.08) / cellSizeM;
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const idx = r * cols + c;
          if (!insideMask[idx]) continue;
          const pL = getPermTh(c, r, 'L');
          const pR = getPermTh(c, r, 'R');
          const pU = getPermTh(c, r, 'U');
          const pD = getPermTh(c, r, 'D');
          if (pL > 0.05 && pR > 0.05) {
            pacVx[idx] += -((phiJet[idx + 1] - phiJet[idx - 1]) * 0.5) * convScale;
          }
          if (pU > 0.05 && pD > 0.05) {
            pacVz[idx] += -((phiJet[idx + cols] - phiJet[idx - cols]) * 0.5) * convScale;
          }
        }
      }
    }

    // Normaliser le dépôt de puissance nominale de cette UI sur ses cellules de jet
    if (sumDepositW <= 1e-5) {
      unitDepositWeights[iuIdx] = 1;
      sumDepositW = 1;
    }
    const depositCells: Array<{ idx: number; frac: number }> = [];
    for (let i = 0; i < N; i += 1) {
      if (unitDepositWeights[i] > 0) {
        depositCells.push({ idx: i, frac: unitDepositWeights[i] / sumDepositW });
      }
    }

    // Cellules de mesure thermostatique : pièce de pose + pièces desservies par cette UI
    const installRoomIdx = roomIndexById.get(iu.roomId) ?? -1;
    const servedRoomIdxSet = new Set<number>();
    for (const sid of getIndoorServedRoomIds(iu)) {
      const rIdx = roomIndexById.get(sid);
      if (rIdx !== undefined) servedRoomIdxSet.add(rIdx);
    }
    if (servedRoomIdxSet.size === 0 && installRoomIdx >= 0) {
      servedRoomIdxSet.add(installRoomIdx);
    }

    const installRoomCells: number[] = [];
    const servedCells: number[] = [];
    for (let i = 0; i < N; i += 1) {
      if (!insideMask[i]) continue;
      const ri = cellRoomIdx[i];
      if (ri === installRoomIdx) installRoomCells.push(i);
      if (servedRoomIdxSet.has(ri)) servedCells.push(i);
    }
    if (installRoomCells.length === 0) installRoomCells.push(iuIdx);
    if (servedCells.length === 0) servedCells.push(iuIdx);

    const winterColdFactor = season === 'winter' ? getWinterColdDeratingFactor(exteriorC) : 1.0;
    const parentOu = layout.outdoorUnits.find((o) => o.id === iu.outdoorUnitId);
    let effMaxKW = getIndoorEffectiveKW(iu, parentOu) * winterColdFactor;
    if (parentOu) {
      const siblings = layout.indoorUnits.filter((u) => u.outdoorUnitId === parentOu.id);
      const sumSibKW =
        siblings.reduce((s, u) => s + getIndoorEffectiveKW(u, parentOu), 0) * winterColdFactor;
      const ouCapKW =
        season === 'winter'
          ? getOutdoorEffectiveHeatKW(parentOu) * winterColdFactor
          : getOutdoorEffectiveCoolKW(parentOu);
      if (sumSibKW > ouCapKW && ouCapKW > 0) {
        effMaxKW *= ouCapKW / sumSibKW;
      }
    }

    unitProfiles.push({
      maxPowerW: Math.max(200, effMaxKW * 1000),
      depositCells,
      installRoomCells,
      servedCells,
      isMultiRoom: servedRoomIdxSet.size > 1,
      modulation: 0.35,
    });
  }

  // Champ de vitesse combiné (PAC + VMC)
  const vxGrid = new Float32Array(N);
  const vzGrid = new Float32Array(N);
  for (let i = 0; i < N; i += 1) {
    vxGrid[i] = pacVx[i] + vmcVx[i];
    vzGrid[i] = pacVz[i] + vmcVz[i];
  }

  // 6. Résolution du champ de température stationnaire 2D (Advection upwind + Diffusion + Pertes/Gains + PAC régulée)
  // Conservation exacte des déperditions/apports de chaque pièce (zéro double comptage) :
  // les cellules contre murs extérieurs & entrées d'air VMC portent une part plus forte à somme constante.
  const envLoadW = new Float32Array(N);
  const roomCellCounts = new Int32Array(roomsOnFloor.length);
  const roomCellWeights = new Float32Array(roomsOnFloor.length);
  const cellPerimWeight = new Float32Array(N);

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const idx = r * cols + c;
      if (!insideMask[idx]) continue;
      const ri = cellRoomIdx[idx];
      if (ri < 0) continue;

      const touchesOutside =
        c === 0 ||
        c === cols - 1 ||
        r === 0 ||
        r === rows - 1 ||
        !insideMask[idx - 1] ||
        !insideMask[idx + 1] ||
        !insideMask[idx - cols] ||
        !insideMask[idx + cols];
      cellPerimWeight[idx] = touchesOutside ? 1.75 : 0.85;
      roomCellCounts[ri] += 1;
    }
  }

  // Renforcer le poids local au droit des fenêtres avec entrées d'air VMC (avant normalisation par pièce !)
  for (const op of openingsOnFloor) {
    if (!op.hasAirInlet || op.airInletMaxM3h <= 0) continue;
    const idx = findNearestInsideCell(op.x, op.z);
    if (idx >= 0 && cellRoomIdx[idx] >= 0) {
      cellPerimWeight[idx] += 1.2 * (op.airInletMaxM3h / 30);
    }
  }

  for (let i = 0; i < N; i += 1) {
    const ri = cellRoomIdx[i];
    if (insideMask[i] && ri >= 0) {
      roomCellWeights[ri] += cellPerimWeight[i];
    }
  }

  // Charge exacte de chaque pièce issue du bilan thermique 3D (somme exacte = rl.winterLossW ou rl.summerPeakW)
  // En mode Été avec clim + volets baissés, retranche 88 % des apports solaires vitrages de la pièce
  const EPS_WIN_LOAD = 0.45;
  const roomWindowSolarW = new Float32Array(roomsOnFloor.length);
  if (season === 'summer') {
    for (let ri = 0; ri < roomsOnFloor.length; ri += 1) {
      const rm = roomsOnFloor[ri];
      const rx0 = rm.x - rm.width / 2;
      const rx1 = rm.x + rm.width / 2;
      const rz0 = rm.z - rm.depth / 2;
      const rz1 = rm.z + rm.depth / 2;
      for (const op of openingsOnFloor) {
        if (
          op.x >= rx0 - EPS_WIN_LOAD &&
          op.x <= rx1 + EPS_WIN_LOAD &&
          op.z >= rz0 - EPS_WIN_LOAD &&
          op.z <= rz1 + EPS_WIN_LOAD
        ) {
          roomWindowSolarW[ri] += Math.max(0, op.summerSolarW);
        }
      }
    }
  }

  for (let i = 0; i < N; i += 1) {
    if (!insideMask[i]) continue;
    const ri = cellRoomIdx[i];
    if (ri < 0) continue;
    const rm = roomsOnFloor[ri];
    const rl = loadById.get(rm.id);
    if (!rl || roomCellWeights[ri] <= 0) continue;
    const summerEffectiveW = shuttersClosed
      ? Math.max(rl.summerPeakW * 0.22, rl.summerPeakW - roomWindowSolarW[ri] * 0.88)
      : rl.summerPeakW;
    const roomQ = season === 'winter' ? -rl.winterLossW : summerEffectiveW;
    envLoadW[i] = roomQ * (cellPerimWeight[i] / roomCellWeights[ri]);
  }

  const isSummerFreeRunning = season === 'summer' && !pacActive;
  const tempGrid = new Float32Array(N);
  tempGrid.fill(NaN);
  const initialTempC = isSummerFreeRunning
    ? Math.min(exteriorC, Math.max(22, exteriorC - (heatwaveDuration === 'prolonged' ? 7.5 : 10.5)))
    : setpointC;
  for (let i = 0; i < N; i += 1) {
    if (insideMask[i]) tempGrid[i] = initialTempC;
  }

  // Conductance thermique équivalente entre deux cellules voisines (W/K) :
  // Brassage turbulent en volume ouvert (~850 W/K par face de cellule -> ΔT ~1,5–2,5°C d'un bout à l'autre
  // d'une grande pièce ouverte), ~230 W/K à travers une porte ouverte, ~15 W/K porte fermée, ~1,35 W/K par cloison pleine.
  const rhoCpH = 1.2 * 1005 * 2.5;
  const baseDiffWK = 850.0;
  const deltaTDesign = Math.max(5, Math.abs(setpointC - exteriorC));

  // Couplage thermique avec l'environnement : flux net(idx) = fSinkGrid[idx] - gExtGrid[idx] * T(idx)
  const gExtGrid = new Float32Array(N);
  const fSinkGrid = new Float32Array(N);

  if (isSummerFreeRunning) {
    // Étude thermique d'été en évolution libre (sans clim) au pic de canicule (EN ISO 52016 / ISO 13786 / ISO 13790) :
    // Modèle transitoire du pic diurne (quelques heures chaudes l'après-midi, pas un régime permanent infini à 36–40°C) :
    // - 'short_peak' : pic de quelques heures (4–5 h) après nuit rafraîchie (admittance inertielle C_m/Δt_5h élevée)
    // - 'prolonged'  : canicule persistante 4–5 j (nuits tropicales chaudes, masse inertielle chargée)
    // - volets fermés : facteur solaire Fc = 0,12 (-88 % sur apports directs vitrages, NF EN ISO 52022-1)
    const isProlonged = heatwaveDuration === 'prolonged';
    const solarShutterFactor = shuttersClosed ? 0.12 : 1.0;
    const envShutterFactor = shuttersClosed ? 0.88 : 1.0;
    const transientPulseFactor = isProlonged ? 0.92 : 0.76;

    const tGroundC = 18.5;
    // Température moyenne extérieure sur la journée/après-midi, cohérente avec T_jour (exteriorC) et T_nuit (summerNightMinC)
    const tDailyMeanC = 0.5 * (exteriorC + summerNightMinC);
    const tExtEnvC = isProlonged
      ? Math.max(tDailyMeanC + 2.0, exteriorC - 4.0)
      : Math.max(tDailyMeanC + 1.0, exteriorC - 5.5);
    const tExtVentC = exteriorC - (isProlonged ? 0.0 : 1.5); // air VMC moyen durant la pointe de 4–5 h
    // Température de masse thermique (EN ISO 13790) explicitement ancrée sur T_nuit :
    // - Pic 4–5 h (surventilation nocturne) : masse redescendue à T_nuit + 2,0 °C (RDC) / +3,0 °C (R+1)
    // - Canicule 5 j (inertie chargée après plusieurs nuits chaudes) : T_nuit + 4,5 °C (RDC) / +5,5 °C (R+1)
    const tMassC = isProlonged
      ? summerNightMinC + (floorIndex === 0 ? 4.5 : 5.5)
      : summerNightMinC + (floorIndex === 0 ? 2.0 : 3.0);
    const winterDeltaT = Math.max(8, scenario.climate.tIndoor - scenario.climate.tBase);
    const totalHeatedRoomArea = Math.max(
      1,
      layout.rooms.filter((r) => r.heated).reduce((acc, r) => acc + Math.max(0.5, r.width * r.depth), 0)
    );
    // Modulation de l'admittance inertielle par le déphasage réel de l'enveloppe (ISO 13786)
    const avgRoofPhaseH = report.avgRoofPhaseShiftH ?? 8;
    const phaseDampingFactor = Math.max(0.85, Math.min(1.22, 0.85 + (avgRoofPhaseH / 12) * 0.32));
    // Admittance série air ↔ masse (EN ISO 13790 : couplage convectif de surface + capacité thermique sur 4–5 h)
    const baseAdmittancePerM2 = isProlonged
      ? floorIndex === 0
        ? 3.8
        : 2.4
      : floorIndex === 0
      ? 5.8
      : 3.8;
    const EPS_WALL = 0.45;
    const overlap1D = (a0: number, a1: number, b0: number, b1: number) =>
      Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

    // Regrouper les cellules par pièce et détecter les cellules au droit des fenêtres ensoleillées
    const freeRoomCells: number[][] = roomsOnFloor.map(() => []);
    for (let i = 0; i < N; i += 1) {
      const ri = cellRoomIdx[i];
      if (insideMask[i] && ri >= 0) freeRoomCells[ri].push(i);
    }

    for (let ri = 0; ri < roomsOnFloor.length; ri += 1) {
      const cells = freeRoomCells[ri];
      if (cells.length === 0) continue;
      const rm = roomsOnFloor[ri];
      const rl = loadById.get(rm.id);
      const areaM2 = Math.max(0.5, rm.width * rm.depth);
      const roomAreaRatio = areaM2 / totalHeatedRoomArea;

      const rx0 = rm.x - rm.width / 2;
      const rx1 = rm.x + rm.width / 2;
      const rz0 = rm.z - rm.depth / 2;
      const rz1 = rm.z + rm.depth / 2;

      let hFloorWK = 0;
      let qRoofW = 0;
      let qWallsW = 0;

      for (const vol of scenario.volumes) {
        if (!vol.heated) continue;
        if (floorIndex === 1 && vol.dimensions.floorsCount < 2 && vol.roof.atticType !== 'heated') {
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

        // Puits frais dalle sur terre-plein (uniquement au RDC)
        if (floorIndex === 0) {
          const floorSurf = volRes.surfaces.find((s) => s.slot === 'floor_ground');
          if (floorSurf) {
            hFloorWK += floorSurf.totalHtWK * areaShare;
          }
        }

        // Apports sol-air toiture (R+1 sur volume R+1, ou RDC sur volume plain-pied type extension !)
        const isTopFloorOfVol =
          (levels === 1 && floorIndex === 0) || (levels >= 2 && floorIndex === 1);
        if (isTopFloorOfVol) {
          for (const rs of volRes.surfaces.filter((s) => s.category === 'roof')) {
            qRoofW += rs.summerSurface.peakHeatGainW * areaShare * transientPulseFactor;
          }
        }

        // Apports sol-air façades extérieures touchées
        const wallContacts: Array<{
          slot: 'wall_south' | 'wall_north' | 'wall_east' | 'wall_west';
          touch: boolean;
          contactLen: number;
          totalLen: number;
        }> = [
          { slot: 'wall_south', touch: Math.abs(rz1 - rect.z1) <= EPS_WALL, contactLen: ovX, totalLen: vol.dimensions.length },
          { slot: 'wall_north', touch: Math.abs(rz0 - rect.z0) <= EPS_WALL, contactLen: ovX, totalLen: vol.dimensions.length },
          { slot: 'wall_east', touch: Math.abs(rx1 - rect.x1) <= EPS_WALL, contactLen: ovZ, totalLen: vol.dimensions.width },
          { slot: 'wall_west', touch: Math.abs(rx0 - rect.x0) <= EPS_WALL, contactLen: ovZ, totalLen: vol.dimensions.width },
        ];
        for (const wc of wallContacts) {
          if (!wc.touch || wc.contactLen <= 0.1) continue;
          const ws = volRes.surfaces.find((s) => s.slot === wc.slot);
          if (!ws || ws.boundary === 'open_interior') continue;
          const wallShare = wc.contactLen / Math.max(0.5, wc.totalLen) / levels;
          qWallsW += ws.summerSurface.peakHeatGainW * wallShare * transientPulseFactor;
        }
      }

      // Apports solaires orientés par vitrages bordant la pièce (sans double comptage des volets :
      // summerSolarUnshadedW reflète le vrai azimut Nord vs Sud/Ouest ; volets fermés => ×0,12 NF EN ISO 52022-1)
      let qWinDiffuseW = 0;
      const localWinGainW = new Map<number, number>();
      for (const op of openingsOnFloor) {
        if (op.x < rx0 - EPS_WALL || op.x > rx1 + EPS_WALL || op.z < rz0 - EPS_WALL || op.z > rz1 + EPS_WALL) {
          continue;
        }
        const rawUnshadedW = Math.max(0, op.summerSolarUnshadedW ?? op.summerSolarW);
        const winW = rawUnshadedW * solarShutterFactor;
        if (winW <= 0) continue;
        const wIdx = findNearestInsideCell(op.x, op.z);
        if (wIdx >= 0 && cellRoomIdx[wIdx] === ri) {
          localWinGainW.set(wIdx, (localWinGainW.get(wIdx) ?? 0) + winW * 0.45);
          qWinDiffuseW += winW * 0.55;
        } else {
          qWinDiffuseW += winW;
        }
      }

      const hVentWK = report.breakdown.ventilation.hvWK * roomAreaRatio;
      const hTotalWinterWK = rl ? rl.winterLossW / winterDeltaT : areaM2 * 1.2;
      const hEnvWK = Math.max(2.5, (hTotalWinterWK - hFloorWK - hVentWK) * envShutterFactor);
      // Admittance inertielle transitoire EN ISO 13790 (résistance de la masse thermique pendant la pointe de 4–5 h)
      const hInertiaWK = areaM2 * baseAdmittancePerM2 * phaseDampingFactor;
      const qInternalW = areaM2 * 4.0;
      const qUniformW = qRoofW + qWinDiffuseW + qInternalW;

      const sumPerimW = Math.max(1e-5, roomCellWeights[ri]);
      const cellCount = cells.length;

      for (const idx of cells) {
        const perimShare = cellPerimWeight[idx] / sumPerimW;
        const unifShare = 1 / cellCount;
        const gEnv = hEnvWK * perimShare;
        const gVent = hVentWK * perimShare;
        const gFloor = hFloorWK * unifShare;
        const gInertia = hInertiaWK * unifShare;
        const qGain = qUniformW * unifShare + qWallsW * perimShare + (localWinGainW.get(idx) ?? 0);

        gExtGrid[idx] = gEnv + gVent + gFloor + gInertia;
        fSinkGrid[idx] =
          gEnv * tExtEnvC +
          gVent * tExtVentC +
          gFloor * tGroundC +
          gInertia * tMassC +
          qGain;
      }
    }
  } else {
    for (let i = 0; i < N; i += 1) {
      if (!insideMask[i]) continue;
      gExtGrid[i] = Math.abs(envLoadW[i]) / deltaTDesign;
      fSinkGrid[i] = gExtGrid[i] * exteriorC;
    }
  }

  // Initialiser la modulation de chaque UI à son équilibre statique estimé (zéro choc initial)
  for (const up of unitProfiles) {
    let servedGExt = 0;
    for (const idx of up.servedCells) servedGExt += gExtGrid[idx];
    const estNeedW = servedGExt * deltaTDesign;
    up.modulation = Math.max(0.02, Math.min(1, estNeedW / Math.max(200, up.maxPowerW)));
  }

  // Puissance instantanée déposée par cellule, régulée sans oscillation (gain normé sur la conductance de la zone)
  const qPacGrid = new Float32Array(N);
  const updateUnitThermostats = () => {
    qPacGrid.fill(0);
    for (const up of unitProfiles) {
      let sumServedT = 0;
      let sumServedGExt = 0;
      for (const idx of up.servedCells) {
        sumServedT += tempGrid[idx];
        sumServedGExt += gExtGrid[idx];
      }
      const avgServedT = sumServedT / Math.max(1, up.servedCells.length);

      let sumInstT = 0;
      for (const idx of up.installRoomCells) sumInstT += tempGrid[idx];
      const avgInstT = sumInstT / Math.max(1, up.installRoomCells.length);

      // Gain normalisé par (conductance de la zone / puissance max UI) -> amortissement critique sans oscillation,
      // même pour un split 2–3,5 kW dans une petite chambre qui ne perd que 400 W !
      const normGain = Math.min(0.12, Math.max(0.008, (sumServedGExt * 1.4) / Math.max(200, up.maxPowerW)));

      const errZone =
        season === 'winter' ? setpointC - avgServedT : avgServedT - setpointC;

      // Limite stricte de confort de la pièce de pose :
      // - mono-pièce : le split coupe dès +0,6 °C au-dessus de la consigne (impossible de monter à 25°C)
      // - multi-pièces : tolère jusqu'à +3,0 °C dans la pièce de pose pour diffuser vers les pièces ouvertes
      const maxOver = up.isMultiRoom ? 3.0 : 0.6;
      const roomOverLimit =
        season === 'winter'
          ? Math.max(0, avgInstT - (setpointC + maxOver))
          : Math.max(0, setpointC - maxOver - avgInstT);

      const deltaMod = errZone * normGain - roomOverLimit * normGain * 3.0;
      up.modulation = Math.max(0, Math.min(1, up.modulation + deltaMod));

      // Sécurité thermostatique dure : si la pièce de pose dépasse nettement la consigne (mono-pièce), coupe le soufflage
      if (!up.isMultiRoom) {
        if (season === 'winter' && avgInstT > setpointC + 1.2) up.modulation *= 0.25;
        if (season === 'summer' && avgInstT < setpointC - 1.2) up.modulation *= 0.25;
      }

      const deliveredW = (season === 'winter' ? 1 : -1) * up.maxPowerW * up.modulation;
      for (const dc of up.depositCells) {
        qPacGrid[dc.idx] += deliveredW * dc.frac;
      }
    }
  };

  const omegaTh = 1.42;
  const minPhys = season === 'winter' ? Math.min(exteriorC, 4) : 13;
  const maxPhys =
    season === 'winter'
      ? 35
      : isSummerFreeRunning
      ? Math.max(exteriorC + 6, 46)
      : Math.max(exteriorC, 40);

  // Flux vertical issu du couplage 2,5D effet cheminée (trémie d'escalier RDC ↔ R+1)
  const qStackGrid = new Float32Array(N);
  if (stackInjection && Math.abs(stackInjection.heatW) > 0.5) {
    const stairRoomIdx = roomsOnFloor.findIndex((r) => r.id === stackInjection.roomId);
    if (stairRoomIdx >= 0) {
      const stairCells: number[] = [];
      for (let i = 0; i < N; i += 1) {
        if (insideMask[i] && cellRoomIdx[i] === stairRoomIdx) {
          stairCells.push(i);
        }
      }
      if (stairCells.length > 0) {
        const perCellW = stackInjection.heatW / stairCells.length;
        const plumeBoost = stackInjection.heatW > 60 ? Math.min(0.45, stackInjection.heatW / 1800) : 0;
        for (const idx of stairCells) {
          qStackGrid[idx] = perCellW;
          if (plumeBoost > 0) {
            pacJetWeight[idx] += plumeBoost;
          }
        }
      }
    }
  }

  // Pré-calculer les cellules de chaque pièce pour la correction grossière (multigrille 2 niveaux)
  // qui assure la convergence exacte du bilan énergétique de chaque pièce (même porte fermée !) en < 2 ms.
  const cellsByRoom: number[][] = roomsOnFloor.map(() => []);
  for (let i = 0; i < N; i += 1) {
    const ri = cellRoomIdx[i];
    if (insideMask[i] && ri >= 0) cellsByRoom[ri].push(i);
  }

  const applyCoarseRoomBalance = () => {
    for (let ri = 0; ri < roomsOnFloor.length; ri += 1) {
      const cells = cellsByRoom[ri];
      if (cells.length === 0) continue;
      let netFluxW = 0;
      let sumOutG = 0;

      for (const idx of cells) {
        const c = idx % cols;
        const r = (idx - c) / cols;
        const tC = tempGrid[idx];
        const gExt = gExtGrid[idx];
        netFluxW += fSinkGrid[idx] - gExt * tC + qPacGrid[idx] + qStackGrid[idx];
        sumOutG += gExt;

        const jetBoost = 1.0 + Math.min(3.5, pacJetWeight[idx] * 2.5);
        const checkCrossRoom = (nIdx: number, perm: number, vTowardNeighbor: number) => {
          if (perm <= 0 || cellRoomIdx[nIdx] === ri) return;
          const gDiff = baseDiffWK * perm * (perm > 0.05 ? jetBoost : 1.0);
          const vIn = Math.max(0, -vTowardNeighbor);
          const gAdv =
            perm > 0.05
              ? Math.min(480, rhoCpH * vIn * cellSizeM * 0.25 * Math.min(1, perm * 6))
              : 0;
          const gTot = gDiff + gAdv;
          netFluxW += gTot * (tempGrid[nIdx] - tC);
          sumOutG += gTot;
        };

        if (c > 0 && insideMask[idx - 1]) {
          checkCrossRoom(idx - 1, getPermTh(c, r, 'L'), -(vxGrid[idx] + vxGrid[idx - 1]) * 0.5);
        }
        if (c + 1 < cols && insideMask[idx + 1]) {
          checkCrossRoom(idx + 1, getPermTh(c, r, 'R'), (vxGrid[idx] + vxGrid[idx + 1]) * 0.5);
        }
        if (r > 0 && insideMask[idx - cols]) {
          checkCrossRoom(idx - cols, getPermTh(c, r, 'U'), -(vzGrid[idx] + vzGrid[idx - cols]) * 0.5);
        }
        if (r + 1 < rows && insideMask[idx + cols]) {
          checkCrossRoom(idx + cols, getPermTh(c, r, 'D'), (vzGrid[idx] + vzGrid[idx + cols]) * 0.5);
        }
      }

      if (sumOutG > 1e-4) {
        const dT = Math.max(-1.8, Math.min(1.8, (netFluxW / sumOutG) * 0.48));
        for (const idx of cells) {
          tempGrid[idx] = Math.max(minPhys, Math.min(maxPhys, tempGrid[idx] + dT));
        }
      }
    }
  };

  updateUnitThermostats();
  for (let iter = 0; iter < 180; iter += 1) {
    if (iter % 3 === 0) {
      updateUnitThermostats();
    }
    if (iter < 155 && iter % 5 === 2) {
      applyCoarseRoomBalance();
    }
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const idx = r * cols + c;
        if (!insideMask[idx]) continue;

        const tC = tempGrid[idx];
        const jetBoost = 1.0 + Math.min(3.5, pacJetWeight[idx] * 2.5);

        let sumFlux = 0;
        let sumG = 0;

        const addNeighbor = (nIdx: number, perm: number, vTowardNeighbor: number) => {
          if (perm <= 0) return;
          const tN = tempGrid[nIdx];
          const gDiff = baseDiffWK * perm * (perm > 0.05 ? jetBoost : 1.0);
          const vIn = Math.max(0, -vTowardNeighbor);
          const gAdv = perm > 0.05 ? Math.min(480, rhoCpH * vIn * cellSizeM * 0.25 * Math.min(1, perm * 6)) : 0;
          const gTot = gDiff + gAdv;
          sumFlux += gTot * tN;
          sumG += gTot;
        };

        if (c > 0 && insideMask[idx - 1]) {
          addNeighbor(idx - 1, getPermTh(c, r, 'L'), -(vxGrid[idx] + vxGrid[idx - 1]) * 0.5);
        }
        if (c + 1 < cols && insideMask[idx + 1]) {
          addNeighbor(idx + 1, getPermTh(c, r, 'R'), (vxGrid[idx] + vxGrid[idx + 1]) * 0.5);
        }
        if (r > 0 && insideMask[idx - cols]) {
          addNeighbor(idx - cols, getPermTh(c, r, 'U'), -(vzGrid[idx] + vzGrid[idx - cols]) * 0.5);
        }
        if (r + 1 < rows && insideMask[idx + cols]) {
          addNeighbor(idx + cols, getPermTh(c, r, 'D'), (vzGrid[idx] + vzGrid[idx + cols]) * 0.5);
        }

        const gExt = gExtGrid[idx];
        const denom = Math.max(1e-4, sumG + gExt);
        const tGS = (sumFlux + fSinkGrid[idx] + qPacGrid[idx] + qStackGrid[idx]) / denom;
        const tNext = tC + omegaTh * (tGS - tC);
        tempGrid[idx] = Math.max(minPhys, Math.min(maxPhys, tNext));
      }
    }
  }

  // 7. Tracer des lignes de courant propres (streamlines) respectant les murs et portes
  const sampleVector = (
    wx: number,
    wz: number,
    vxArr: Float32Array,
    vzArr: Float32Array
  ): { vx: number; vz: number; inside: boolean } => {
    const c = Math.floor((wx - originX) / cellSizeM);
    const r = Math.floor((wz - originZ) / cellSizeM);
    if (c < 0 || c >= cols || r < 0 || r >= rows) return { vx: 0, vz: 0, inside: false };
    const idx = r * cols + c;
    if (!insideMask[idx]) return { vx: 0, vz: 0, inside: false };
    return { vx: vxArr[idx], vz: vzArr[idx], inside: true };
  };

  const integrateStreamline = (
    startX: number,
    startZ: number,
    vxArr: Float32Array,
    vzArr: Float32Array,
    permMode: 'vmc' | 'thermal',
    maxSteps: number,
    stepM: number,
    minSpeed: number
  ): { points: Array<{ x: number; z: number }>; avgSpeedMs: number } | null => {
    const pts: Array<{ x: number; z: number }> = [{ x: startX, z: startZ }];
    let x = startX;
    let z = startZ;
    let sumSpeed = 0;
    let speedCount = 0;

    for (let s = 0; s < maxSteps; s += 1) {
      const sample = sampleVector(x, z, vxArr, vzArr);
      if (!sample.inside) break;
      const spd = Math.hypot(sample.vx, sample.vz);
      if (spd < minSpeed) break;

      const nx = x + (sample.vx / spd) * stepM;
      const nz = z + (sample.vz / spd) * stepM;

      // Vérifier qu'on ne traverse pas une cloison bloquée
      const c0 = worldToCol(x);
      const r0 = worldToRow(z);
      const c1 = worldToCol(nx);
      const r1 = worldToRow(nz);
      if (!insideMask[r1 * cols + c1]) break;

      if (c1 !== c0 || r1 !== r0) {
        let blocked = false;
        if (c1 !== c0) {
          const p =
            permMode === 'vmc'
              ? getPermVmc(c0, r0, c1 > c0 ? 'R' : 'L')
              : getPermTh(c0, r0, c1 > c0 ? 'R' : 'L');
          if (p < (permMode === 'vmc' ? 0.15 : 0.05)) blocked = true;
        }
        if (r1 !== r0) {
          const p =
            permMode === 'vmc'
              ? getPermVmc(c0, r0, r1 > r0 ? 'D' : 'U')
              : getPermTh(c0, r0, r1 > r0 ? 'D' : 'U');
          if (p < (permMode === 'vmc' ? 0.15 : 0.05)) blocked = true;
        }
        if (blocked) break;
      }

      // Éviter les boucles sur place
      if (pts.length >= 3) {
        const prev2 = pts[pts.length - 2];
        if (Math.hypot(nx - prev2.x, nz - prev2.z) < stepM * 0.4) break;
      }

      pts.push({ x: Math.round(nx * 100) / 100, z: Math.round(nz * 100) / 100 });
      sumSpeed += spd;
      speedCount += 1;
      x = nx;
      z = nz;
    }

    if (pts.length < 3) return null;
    return {
      points: pts,
      avgSpeedMs: speedCount > 0 ? sumSpeed / speedCount : 0,
    };
  };

  // Échantillonnage de vitesse VMC par interpolation des flux de face (méthode de Pollock 2D) :
  // garantit div(v)=0 dans chaque cellule et annule la composante normale contre toute cloison (p=0),
  // permettant aux lignes de courant de glisser le long des murs et franchir proprement chaque porte.
  const sampleVmcPollock = (
    wx: number,
    wz: number
  ): { vx: number; vz: number; inside: boolean; idx: number } => {
    const fc = (wx - originX) / cellSizeM;
    const fr = (wz - originZ) / cellSizeM;
    const c = Math.floor(fc);
    const r = Math.floor(fr);
    if (c < 0 || c >= cols || r < 0 || r >= rows) return { vx: 0, vz: 0, inside: false, idx: -1 };
    const idx = r * cols + c;
    if (!insideMask[idx] || !vmcReachable[idx]) return { vx: 0, vz: 0, inside: false, idx: -1 };

    const u = Math.max(0, Math.min(1, fc - c));
    const v = Math.max(0, Math.min(1, fr - r));
    const pL = getPermVmc(c, r, 'L');
    const pR = getPermVmc(c, r, 'R');
    const pU = getPermVmc(c, r, 'U');
    const pD = getPermVmc(c, r, 'D');

    const qL = pL > 0 ? pL * (phiVmc[idx - 1] - phiVmc[idx]) : 0;
    const qR = pR > 0 ? pR * (phiVmc[idx] - phiVmc[idx + 1]) : 0;
    const qU = pU > 0 ? pU * (phiVmc[idx - cols] - phiVmc[idx]) : 0;
    const qD = pD > 0 ? pD * (phiVmc[idx] - phiVmc[idx + cols]) : 0;

    let vx = ((1 - u) * qL + u * qR) * vmcScale;
    let vz = ((1 - v) * qU + v * qD) * vmcScale;

    // Si on est exactement au centre d'une cellule source symétrique, choisir la face sortante dominante
    if (Math.hypot(vx, vz) < 1e-6 && vmcSource[idx] > 0) {
      const candidates = [
        { flux: -qL, dx: -1, dz: 0 },
        { flux: qR, dx: 1, dz: 0 },
        { flux: -qU, dx: 0, dz: -1 },
        { flux: qD, dx: 0, dz: 1 },
      ];
      let best = candidates[0];
      for (const cand of candidates) {
        if (cand.flux > best.flux) best = cand;
      }
      if (best.flux > 0) {
        vx = best.dx * best.flux * vmcScale;
        vz = best.dz * best.flux * vmcScale;
      }
    }

    return { vx, vz, inside: true, idx };
  };

  const canStepVmc = (x0: number, z0: number, x1: number, z1: number): boolean => {
    const c0 = worldToCol(x0);
    const r0 = worldToRow(z0);
    const c1 = worldToCol(x1);
    const r1 = worldToRow(z1);
    if (c1 < 0 || c1 >= cols || r1 < 0 || r1 >= rows) return false;
    const idx1 = r1 * cols + c1;
    if (!insideMask[idx1] || !vmcReachable[idx1]) return false;
    if (c1 === c0 && r1 === r0) return true;
    if (Math.abs(c1 - c0) > 1 || Math.abs(r1 - r0) > 1) return false;

    const minP = 0.15;
    if (c1 !== c0 && r1 === r0) {
      return getPermVmc(c0, r0, c1 > c0 ? 'R' : 'L') >= minP;
    }
    if (r1 !== r0 && c1 === c0) {
      return getPermVmc(c0, r0, r1 > r0 ? 'D' : 'U') >= minP;
    }
    // Traversée diagonale : exiger au moins un passage en L ouvert pour ne jamais couper un angle de cloison
    const dirX: 'R' | 'L' = c1 > c0 ? 'R' : 'L';
    const dirZ: 'D' | 'U' = r1 > r0 ? 'D' : 'U';
    const pathXZ =
      insideMask[r0 * cols + c1] !== 0 &&
      getPermVmc(c0, r0, dirX) >= minP &&
      getPermVmc(c1, r0, dirZ) >= minP;
    const pathZX =
      insideMask[r1 * cols + c0] !== 0 &&
      getPermVmc(c0, r0, dirZ) >= minP &&
      getPermVmc(c0, r1, dirX) >= minP;
    return pathXZ || pathZX;
  };

  const integrateVmcStreamline = (
    startX: number,
    startZ: number
  ): { points: Array<{ x: number; z: number }>; avgSpeedMs: number } | null => {
    const stepM = Math.min(0.18, cellSizeM * 0.48);
    const maxSteps = 220;
    const minSpeed = 1e-5;

    const pts: Array<{ x: number; z: number }> = [
      { x: Math.round(startX * 100) / 100, z: Math.round(startZ * 100) / 100 },
    ];
    let x = startX;
    let z = startZ;
    let sumSpeed = 0;
    let speedCount = 0;
    let lastSavedX = startX;
    let lastSavedZ = startZ;

    for (let s = 0; s < maxSteps; s += 1) {
      const s1 = sampleVmcPollock(x, z);
      if (!s1.inside) break;

      // Arrêt propre dès l'arrivée dans une bouche d'extraction VMC
      let reachedExtract: { idx: number; x: number; z: number } | null = null;
      for (const ex of extractTargets) {
        if (
          s1.idx === ex.idx ||
          (Math.hypot(x - ex.x, z - ex.z) <= cellSizeM * 0.72 && canStepVmc(x, z, ex.x, ex.z))
        ) {
          reachedExtract = ex;
          break;
        }
      }
      if (reachedExtract) {
        if (Math.hypot(reachedExtract.x - lastSavedX, reachedExtract.z - lastSavedZ) > 0.08) {
          pts.push({
            x: Math.round(reachedExtract.x * 100) / 100,
            z: Math.round(reachedExtract.z * 100) / 100,
          });
        }
        break;
      }

      const spd1 = Math.hypot(s1.vx, s1.vz);
      if (spd1 < minSpeed) break;

      // Intégration RK2 (point milieu) pour courber proprement autour des cloisons et cadres de portes
      let vx = s1.vx;
      let vz = s1.vz;
      let spd = spd1;
      const mx = x + (s1.vx / spd1) * (stepM * 0.5);
      const mz = z + (s1.vz / spd1) * (stepM * 0.5);
      if (canStepVmc(x, z, mx, mz)) {
        const s2 = sampleVmcPollock(mx, mz);
        const spd2 = Math.hypot(s2.vx, s2.vz);
        if (s2.inside && spd2 >= minSpeed) {
          vx = s2.vx;
          vz = s2.vz;
          spd = spd2;
        }
      }

      const ux = vx / spd;
      const uz = vz / spd;
      let nx = x + ux * stepM;
      let nz = z + uz * stepM;

      if (!canStepVmc(x, z, nx, nz)) {
        // Glissement tangentiel le long de la cloison ou du montant de porte plutôt que de couper net
        const tryX = Math.abs(ux) > 0.03 ? x + Math.sign(ux) * stepM * 0.75 : x;
        const tryZ = Math.abs(uz) > 0.03 ? z + Math.sign(uz) * stepM * 0.75 : z;
        const okX = tryX !== x && canStepVmc(x, z, tryX, z);
        const okZ = tryZ !== z && canStepVmc(x, z, x, tryZ);
        if (okX && (!okZ || Math.abs(ux) >= Math.abs(uz))) {
          nx = tryX;
          nz = z;
        } else if (okZ) {
          nx = x;
          nz = tryZ;
        } else {
          break;
        }
      }

      // Éviter les micro-oscillations
      if (pts.length >= 3) {
        const prev2 = pts[pts.length - 2];
        if (Math.hypot(nx - prev2.x, nz - prev2.z) < stepM * 0.35) break;
      }

      sumSpeed += spd;
      speedCount += 1;
      x = nx;
      z = nz;

      if (Math.hypot(x - lastSavedX, z - lastSavedZ) >= 0.2) {
        pts.push({ x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 });
        lastSavedX = x;
        lastSavedZ = z;
      }
    }

    if (pts.length < 3) return null;
    return {
      points: pts,
      avgSpeedMs: speedCount > 0 ? sumSpeed / speedCount : 0,
    };
  };

  // Lignes de courant VMC depuis chaque entrée d'air
  const vmcStreamlines: AirflowStreamline[] = [];
  vmcInletSeeds.forEach((seed, idx) => {
    const res = integrateVmcStreamline(seed.x, seed.z);
    if (res) {
      vmcStreamlines.push({
        id: `vmc_sl_${idx}`,
        kind: 'vmc',
        points: res.points,
        avgSpeedMs: res.avgSpeedMs,
      });
    }
  });

  // Lignes de courant PAC : 3 à 5 filets d'air par unité intérieure
  const pacStreamlines: AirflowStreamline[] = [];
  indoorOnFloor.forEach((iu) => {
    const baseAngle = (iu.blowAngleDeg * Math.PI) / 180;
    const offsetsDeg =
      iu.type === 'ducted' ? [0, 60, 120, 180, 240, 300] : [-22, -10, 0, 10, 22];

    offsetsDeg.forEach((dDeg, k) => {
      const a = baseAngle + (dDeg * Math.PI) / 180;
      const sx = iu.x + Math.cos(a) * 0.28;
      const sz = iu.z + Math.sin(a) * 0.28;
      const res = integrateStreamline(sx, sz, pacVx, pacVz, 'thermal', 42, 0.22, 0.04);
      if (res) {
        pacStreamlines.push({
          id: `pac_sl_${iu.id}_${k}`,
          kind: 'pac',
          points: [{ x: iu.x, z: iu.z }, ...res.points],
          avgSpeedMs: res.avgSpeedMs,
        });
      }
    });
  });

  // 8. Statistiques pièce par pièce & repérage du point le plus défavorisé
  const roomStats: RoomAirflowStats[] = [];
  let minTempC = Infinity;
  let maxTempC = -Infinity;
  let worstFloorPoint: FloorAirflowSimulation['worstFloorPoint'] = null;
  let maxDeltaC = 0;

  for (let ri = 0; ri < roomsOnFloor.length; ri += 1) {
    const rm = roomsOnFloor[ri];
    let sumT = 0;
    let sumSpd = 0;
    let count = 0;
    let worstT = season === 'winter' ? Infinity : -Infinity;
    let worstX = rm.x;
    let worstZ = rm.z;

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const idx = r * cols + c;
        if (cellRoomIdx[idx] !== ri || !insideMask[idx]) continue;
        const t = tempGrid[idx];
        if (!Number.isFinite(t)) continue;
        sumT += t;
        sumSpd += Math.hypot(vxGrid[idx], vzGrid[idx]);
        count += 1;
        if (t < minTempC) minTempC = t;
        if (t > maxTempC) maxTempC = t;

        const isWorse = season === 'winter' ? t < worstT : t > worstT;
        if (isWorse) {
          worstT = t;
          worstX = cellCenterX(c);
          worstZ = cellCenterZ(r);
        }
      }
    }

    if (count === 0) continue;
    const avgTempC = sumT / count;
    const avgAirSpeedMs = sumSpd / count;
    const deficitC =
      season === 'winter' ? Math.max(0, setpointC - worstT) : Math.max(0, worstT - setpointC);

    const status: RoomAirflowStats['status'] = isSummerFreeRunning
      ? avgTempC <= 28.0 && worstT <= 29.0
        ? 'good'
        : worstT <= 31.0
        ? 'marginal'
        : 'insufficient'
      : deficitC <= 1.6
      ? 'good'
      : deficitC <= 3.2
      ? 'marginal'
      : 'insufficient';

    roomStats.push({
      roomId: rm.id,
      roomName: rm.name,
      avgTempC: Math.round(avgTempC * 10) / 10,
      worstTempC: Math.round(worstT * 10) / 10,
      worstX: Math.round(worstX * 100) / 100,
      worstZ: Math.round(worstZ * 100) / 100,
      maxDeltaFromSetpointC: Math.round(deficitC * 10) / 10,
      avgAirSpeedMs: Math.round(avgAirSpeedMs * 100) / 100,
      status,
    });

    if (deficitC > maxDeltaC || !worstFloorPoint) {
      maxDeltaC = deficitC;
      worstFloorPoint = {
        x: Math.round(worstX * 100) / 100,
        z: Math.round(worstZ * 100) / 100,
        tempC: Math.round(worstT * 10) / 10,
        roomName: rm.name,
      };
    }
  }

  if (!Number.isFinite(minTempC)) {
    minTempC = setpointC;
    maxTempC = setpointC;
  }

  return {
    floorIndex,
    season,
    pacActive,
    shuttersClosed,
    heatwaveDuration,
    exteriorTempC: Math.round(exteriorC * 10) / 10,
    winterColdDeratingFactor: season === 'winter' ? getWinterColdDeratingFactor(exteriorC) : 1.0,
    summerNightMinC: Math.round(summerNightMinC * 10) / 10,
    doorsOpen,
    setpointC,
    cellSizeM,
    originX,
    originZ,
    cols,
    rows,
    insideMask,
    tempGrid,
    vxGrid,
    vzGrid,
    pacStreamlines,
    vmcStreamlines,
    roomStats,
    worstFloorPoint,
    minTempC: Math.round(minTempC * 10) / 10,
    maxTempC: Math.round(maxTempC * 10) / 10,
    maxDeltaC: Math.round(maxDeltaC * 10) / 10,
    stackEffect: null,
  };
}

/**
 * Résout simultanément le RDC et le R+1 avec couplage vertical 2,5D par effet cheminée
 * dans la cage d'escalier (flottabilité d'Archimède asymétrique + transfert net VMC).
 * Retourne null si la maison n'a pas de R+1 ou aucune cage d'escalier.
 */
export function runCoupledHouseAirflowSimulation(
  scenario: HouseScenario,
  report: ScenarioThermalReport,
  layout: PacLayoutConfig,
  openings2D: ProjectedOpening2D[],
  season: AirflowSeasonMode,
  doorsOpen = true,
  precomputedLoads?: RoomThermalLoad[],
  options?: AirflowSimulationOptions
): { rdc: FloorAirflowSimulation; r1: FloorAirflowSimulation } | null {
  const r1Vols = getVolumesForFloor(scenario, 1);
  if (r1Vols.length === 0) return null;

  const rdcRooms = layout.rooms.filter((r) => r.floorIndex === 0 && r.heated);
  const r1Rooms = layout.rooms.filter((r) => r.floorIndex === 1 && r.heated);
  if (rdcRooms.length === 0 || r1Rooms.length === 0) return null;

  let stairRdc = rdcRooms.find((r) => r.type === 'stairwell');
  let stairR1 = r1Rooms.find((r) => r.type === 'stairwell');

  // Si un seul étage a une pièce typée 'stairwell', apparier la pièce chauffée la plus proche à l'autre étage
  if (stairRdc && !stairR1) {
    stairR1 = [...r1Rooms].sort(
      (a, b) =>
        Math.hypot(a.x - stairRdc!.x, a.z - stairRdc!.z) -
        Math.hypot(b.x - stairRdc!.x, b.z - stairRdc!.z)
    )[0];
  } else if (stairR1 && !stairRdc) {
    stairRdc = [...rdcRooms].sort(
      (a, b) =>
        Math.hypot(a.x - stairR1!.x, a.z - stairR1!.z) -
        Math.hypot(b.x - stairR1!.x, b.z - stairR1!.z)
    )[0];
  }

  if (!stairRdc || !stairR1) return null;

  // Surface libre de trémie A_trémie (m²) et hauteur inter-étages Δz (m)
  const volWithStair = scenario.volumes.find(
    (v) => v.heated && v.dimensions.hasFullHeightStairwell && (v.dimensions.stairwellAreaM2 ?? 0) > 0
  );
  const minRoomArea = Math.min(stairRdc.width * stairRdc.depth, stairR1.width * stairR1.depth);
  const openingAreaM2 = volWithStair?.dimensions.stairwellAreaM2
    ? Math.max(1.5, Math.min(14, volWithStair.dimensions.stairwellAreaM2))
    : Math.max(2.2, Math.min(6.5, minRoomArea * 0.55));

  const main2FloorVol = r1Vols[0];
  const deltaZM = Math.max(
    2.4,
    Math.min(3.6, (main2FloorVol?.dimensions.ceilingHeight ?? 2.5) + 0.25)
  );

  // Débit net VMC transitant entre RDC et R+1 par l'escalier (+ = monte au R+1, - = descend au RDC)
  const vmcTotM3h = report.breakdown.ventilation.airflowM3h;
  const inletsRdc = openings2D
    .filter((o) => o.floorIndex === 0 && o.hasAirInlet)
    .reduce((s, o) => s + o.airInletMaxM3h, 0);
  const inletsR1 = openings2D
    .filter((o) => o.floorIndex === 1 && o.hasAirInlet)
    .reduce((s, o) => s + o.airInletMaxM3h, 0);
  const extRdc = layout.vmcExtracts.filter((e) => e.floorIndex === 0).length;
  const extR1 = layout.vmcExtracts.filter((e) => e.floorIndex === 1).length;

  let vmcTransferM3h = 0;
  if (vmcTotM3h > 0 && extRdc + extR1 > 0) {
    const rdcArea = rdcRooms.reduce((s, r) => s + r.width * r.depth, 0);
    const r1Area = r1Rooms.reduce((s, r) => s + r.width * r.depth, 0);
    const inShareRdc =
      inletsRdc + inletsR1 > 0
        ? inletsRdc / (inletsRdc + inletsR1)
        : rdcArea / Math.max(1, rdcArea + r1Area);
    const outShareRdc = extRdc / (extRdc + extR1);
    vmcTransferM3h = vmcTotM3h * (inShareRdc - outShareRdc);
  }

  const hasRdcUnits = !options?.disablePac && layout.indoorUnits.some((u) => u.floorIndex === 0);
  // Stratification naturelle en plafond du RDC (l'air au plafond du RDC qui entre dans la trémie est
  // +1,0 °C plus chaud que la moyenne de pièce en chauffage, -0,4 °C en climatisation, +0,3 °C en été libre)
  const rdcCeilingBiasC = options?.disablePac
    ? season === 'summer'
      ? 0.3
      : 0
    : hasRdcUnits
    ? season === 'winter'
      ? 1.0
      : -0.4
    : 0;

  const roomLoads = precomputedLoads ?? computeRoomThermalLoads(scenario, report, layout);

  // Constantes physiques (Brown & Solvason / Riffat pour cage d'escalier ouverte)
  const rhoCp = 1.2 * 1005; // 1206 J/(m³·K)
  const gAcc = 9.81;
  const cdStair = 0.22;

  let fluxRdcToR1W = 0;
  let rdcSim!: FloorAirflowSimulation;
  let r1Sim!: FloorAirflowSimulation;
  let lastRdcStairT = season === 'winter' ? scenario.climate.tIndoor : report.cooling.tSummerIndoor;
  let lastR1StairT = lastRdcStairT;
  let lastRegime: StackEffectCouplingResult['regime'] = 'neutral';
  let lastBuoyFlowM3h = 0;

  for (let pass = 0; pass < 6; pass += 1) {
    rdcSim = runSingleFloorAirflowSimulation(
      scenario,
      report,
      layout,
      openings2D,
      0,
      season,
      doorsOpen,
      roomLoads,
      { roomId: stairRdc.id, heatW: -fluxRdcToR1W },
      options
    );
    r1Sim = runSingleFloorAirflowSimulation(
      scenario,
      report,
      layout,
      openings2D,
      1,
      season,
      doorsOpen,
      roomLoads,
      { roomId: stairR1.id, heatW: fluxRdcToR1W },
      options
    );

    const st0 = rdcSim.roomStats.find((s) => s.roomId === stairRdc!.id);
    const st1 = r1Sim.roomStats.find((s) => s.roomId === stairR1!.id);
    lastRdcStairT = st0?.avgTempC ?? rdcSim.setpointC;
    lastR1StairT = st1?.avgTempC ?? r1Sim.setpointC;

    const deltaTEff = lastRdcStairT + rdcCeilingBiasC - lastR1StairT;
    const tMeanK = 273.15 + 0.5 * (lastRdcStairT + lastR1StairT);

    let buoyancyHeatW = 0;
    if (deltaTEff > 0.05) {
      // Régime instable (air plus chaud en bas) : tirage thermique par flottabilité (∝ ΔT^(3/2))
      lastRegime = 'buoyancy_up';
      const qBuoyM3s = cdStair * openingAreaM2 * Math.sqrt((gAcc * deltaZM * deltaTEff) / tMeanK);
      lastBuoyFlowM3h = qBuoyM3s * 3600;
      buoyancyHeatW = rhoCp * qBuoyM3s * deltaTEff;
    } else if (deltaTEff < -0.05) {
      // Régime stable (air plus chaud en haut) : stratification bloquant la convection (~15 % résiduel)
      lastRegime = 'stratified';
      const qStabM3s =
        0.15 * cdStair * openingAreaM2 * Math.sqrt((gAcc * deltaZM * 0.3) / tMeanK);
      lastBuoyFlowM3h = qStabM3s * 3600;
      buoyancyHeatW = rhoCp * qStabM3s * deltaTEff;
    } else {
      lastRegime = 'neutral';
      lastBuoyFlowM3h = 0;
      buoyancyHeatW = 0;
    }

    // Chaleur sensible transportée par le transfert net VMC entre les deux niveaux
    const vmcHeatW = 0.34 * Math.abs(vmcTransferM3h) * (lastRdcStairT - lastR1StairT);
    const rawFluxW = Math.max(-3500, Math.min(3500, buoyancyHeatW + vmcHeatW));

    const nextFluxW = pass === 0 ? rawFluxW * 0.65 : fluxRdcToR1W * 0.45 + rawFluxW * 0.55;
    const converged = Math.abs(rawFluxW - fluxRdcToR1W) < 8;
    fluxRdcToR1W = nextFluxW;
    if (converged && pass >= 2) break;
  }

  const baseCoupling = {
    enabled: true,
    openingAreaM2: Math.round(openingAreaM2 * 10) / 10,
    deltaZM: Math.round(deltaZM * 100) / 100,
    rdcStairTempC: Math.round(lastRdcStairT * 10) / 10,
    r1StairTempC: Math.round(lastR1StairT * 10) / 10,
    regime: lastRegime,
    buoyancyFlowM3h: Math.round(lastBuoyFlowM3h),
    vmcTransferM3h: Math.round(vmcTransferM3h),
    heatTransferRdcToR1W: Math.round(fluxRdcToR1W),
  };

  rdcSim.stackEffect = {
    ...baseCoupling,
    stairwellX: stairRdc.x,
    stairwellZ: stairRdc.z,
    stairwellName: stairRdc.name,
  };
  r1Sim.stackEffect = {
    ...baseCoupling,
    stairwellX: stairR1.x,
    stairwellZ: stairR1.z,
    stairwellName: stairR1.name,
  };

  return { rdc: rdcSim, r1: r1Sim };
}
