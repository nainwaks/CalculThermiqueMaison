import {
  DrainPoint,
  FloorIndex,
  InteriorDoor,
  OutdoorUnitZone,
  PacLayoutConfig,
  RoomZone,
  VmcExtractPoint,
} from '../types/pacLayout';
import { HouseScenario, ScenarioThermalReport } from '../types/thermal';
import {
  computeSharedWalls,
  generatePacProposals,
  getVolumeFootprintRect,
} from '../engine/pacLayoutEngine';

/**
 * Génère un plan d'implantation PAC initial réaliste, calibré automatiquement
 * sur les dimensions 3D actuelles du scénario (bâtiment principal + extension éventuelle).
 */
export function buildDefaultPacLayout(
  scenario: HouseScenario,
  report: ScenarioThermalReport
): PacLayoutConfig {
  const heatedVols = scenario.volumes.filter((v) => v.heated);
  const mainVol = heatedVols[0] ?? scenario.volumes[0];
  const extVol = heatedVols[1];

  const mainRect = getVolumeFootprintRect(mainVol);
  const L = mainVol.dimensions.length;
  const W = mainVol.dimensions.width;
  const H = mainVol.dimensions.wallHeight;
  const hasR1 = mainVol.dimensions.floorsCount >= 2 || mainVol.roof.atticType === 'heated';

  const r = (v: number) => Math.round(v * 100) / 100;

  const rooms: RoomZone[] = [];

  // --- PIÈCES RDC (floorIndex = 0) ---
  // Zone Séjour / Salon (Sud-Est du bâtiment principal)
  rooms.push({
    id: 'room_rdc_sejour',
    name: 'Séjour / Salon',
    floorIndex: 0,
    type: 'living',
    x: r(mainRect.x0 + L * 0.72),
    z: r(mainRect.z0 + W * 0.65),
    width: r(L * 0.56),
    depth: r(W * 0.7),
    heated: true,
  });

  // Cuisine (Nord-Ouest du bâtiment principal)
  rooms.push({
    id: 'room_rdc_cuisine',
    name: 'Cuisine',
    floorIndex: 0,
    type: 'kitchen',
    x: r(mainRect.x0 + L * 0.22),
    z: r(mainRect.z0 + W * 0.28),
    width: r(L * 0.44),
    depth: r(W * 0.56),
    heated: true,
  });

  // Bureau / Entrée (Nord-Est)
  rooms.push({
    id: 'room_rdc_bureau',
    name: 'Bureau / Entrée',
    floorIndex: 0,
    type: 'office',
    x: r(mainRect.x0 + L * 0.72),
    z: r(mainRect.z0 + W * 0.15),
    width: r(L * 0.56),
    depth: r(W * 0.3),
    heated: true,
  });

  // Si extension Sud présente, créer sa pièce dédiée au RDC
  if (extVol) {
    const extRect = getVolumeFootprintRect(extVol);
    rooms.push({
      id: 'room_rdc_ext',
      name: 'Extension Salon',
      floorIndex: 0,
      type: 'living',
      x: r(extVol.position.x),
      z: r(extVol.position.z),
      width: r(extVol.dimensions.length),
      depth: r(extVol.dimensions.width),
      heated: true,
    });

    // Cage d'escalier entre cuisine, séjour et extension
    rooms.push({
      id: 'room_rdc_escalier',
      name: 'Cage d’escalier',
      floorIndex: 0,
      type: 'stairwell',
      x: r(mainRect.x0 + L * 0.22),
      z: r(mainRect.z0 + W * 0.78),
      width: r(L * 0.44),
      depth: r(W * 0.44),
      heated: true,
    });
    void extRect;
  } else {
    rooms.push({
      id: 'room_rdc_ch1',
      name: 'Chambre RDC',
      floorIndex: 0,
      type: 'bedroom',
      x: r(mainRect.x0 + L * 0.22),
      z: r(mainRect.z0 + W * 0.78),
      width: r(L * 0.44),
      depth: r(W * 0.44),
      heated: true,
    });
  }

  // --- PIÈCES R+1 (floorIndex = 1) ---
  if (hasR1) {
    rooms.push(
      {
        id: 'room_r1_escalier',
        name: 'Cage d’escalier / Palier',
        floorIndex: 1,
        type: 'stairwell',
        x: r(mainRect.x0 + L * 0.22),
        z: r(mainRect.z0 + W * 0.54),
        width: r(L * 0.44),
        depth: r(W * 0.28),
        heated: true,
      },
      {
        id: 'room_r1_ch1',
        name: 'Chambre Parentale (SO)',
        floorIndex: 1,
        type: 'bedroom',
        x: r(mainRect.x0 + L * 0.22),
        z: r(mainRect.z0 + W * 0.84),
        width: r(L * 0.44),
        depth: r(W * 0.32),
        heated: true,
      },
      {
        id: 'room_r1_ch2',
        name: 'Chambre 2 (SE)',
        floorIndex: 1,
        type: 'bedroom',
        x: r(mainRect.x0 + L * 0.72),
        z: r(mainRect.z0 + W * 0.68),
        width: r(L * 0.56),
        depth: r(W * 0.64),
        heated: true,
      },
      {
        id: 'room_r1_ch3',
        name: 'Chambre 3 / Bureau (NE)',
        floorIndex: 1,
        type: 'bedroom',
        x: r(mainRect.x0 + L * 0.72),
        z: r(mainRect.z0 + W * 0.18),
        width: r(L * 0.56),
        depth: r(W * 0.36),
        heated: true,
      },
      {
        id: 'room_r1_sdb',
        name: 'Salle de bain (NO)',
        floorIndex: 1,
        type: 'bathroom',
        x: r(mainRect.x0 + L * 0.22),
        z: r(mainRect.z0 + W * 0.2),
        width: r(L * 0.44),
        depth: r(W * 0.4),
        heated: true,
      }
    );
  }

  // --- ZONES AUTORISÉES POUR LES UNITÉS EXTÉRIEURES (dont toits plats !) ---
  const outdoorZones: OutdoorUnitZone[] = [
    {
      id: 'zone_ue_nord_sol',
      name: 'Façade Nord (sol RDC)',
      floorIndex: 0,
      mount: 'ground',
      x: r(mainVol.position.x - L * 0.15),
      z: r(mainRect.z0 - 0.7),
      elevationM: 0.3,
      enabled: true,
    },
    {
      id: 'zone_ue_est_sol',
      name: 'Façade Est (sol RDC)',
      floorIndex: 0,
      mount: 'ground',
      x: r(mainRect.x1 + 0.7),
      z: r(mainVol.position.z),
      elevationM: 0.3,
      enabled: true,
    },
  ];

  // Zone UE sur toit plat de l'extension Sud (si extension toit plat)
  if (extVol && extVol.roof.type === 'flat') {
    outdoorZones.push({
      id: 'zone_ue_toit_ext',
      name: 'Toit plat Extension',
      floorIndex: 0,
      mount: 'flat_roof_ext',
      x: r(extVol.position.x),
      z: r(extVol.position.z - extVol.dimensions.width * 0.22),
      elevationM: r(extVol.dimensions.wallHeight + 0.2),
      enabled: true,
    });
  }

  // Zone UE sur toit plat du bâtiment principal R+1 (si toit plat)
  if (mainVol.roof.type === 'flat') {
    outdoorZones.push({
      id: 'zone_ue_toit_main',
      name: `Toit plat ${mainVol.name}`,
      floorIndex: hasR1 ? 1 : 0,
      mount: 'flat_roof_main',
      x: r(mainVol.position.x),
      z: r(mainRect.z0 + W * 0.25),
      elevationM: r(H + 0.2),
      enabled: true,
    });
  }

  // --- ÉVACUATIONS CONDENSATS ---
  const drains: DrainPoint[] = [
    {
      id: 'drain_rdc_cuisine',
      name: 'Évacuation Cuisine / EP',
      floorIndex: 0,
      x: r(mainRect.x0 + L * 0.15),
      z: r(mainRect.z0 + 0.4),
    },
    {
      id: 'drain_rdc_ep_est',
      name: 'Chute EP Est',
      floorIndex: 0,
      x: r(mainRect.x1 - 0.25),
      z: r(mainRect.z1 - 0.25),
    },
  ];
  if (hasR1) {
    drains.push({
      id: 'drain_r1_sdb',
      name: 'Évacuation SDB R+1',
      floorIndex: 1,
      x: r(mainRect.x0 + L * 0.2),
      z: r(mainRect.z0 + 0.5),
    });
  }

  // --- BOUCHES D'EXTRACTION VMC (pièces humides) ---
  const vmcExtracts: VmcExtractPoint[] = [
    {
      id: 'vmc_rdc_cuisine',
      name: 'Extraction Cuisine',
      floorIndex: 0,
      x: r(mainRect.x0 + L * 0.2),
      z: r(mainRect.z0 + W * 0.22),
    },
  ];
  if (hasR1) {
    vmcExtracts.push({
      id: 'vmc_r1_sdb',
      name: 'Extraction SDB R+1',
      floorIndex: 1,
      x: r(mainRect.x0 + L * 0.22),
      z: r(mainRect.z0 + W * 0.2),
    });
  }

  // --- PORTES & PASSAGES OUVERTS SUR LES MURS PARTAGÉS ---
  const doors: InteriorDoor[] = [];
  const roomById = new Map(rooms.map((rm) => [rm.id, rm]));
  for (const fIdx of [0, 1] as FloorIndex[]) {
    const shared = computeSharedWalls(rooms, fIdx);
    for (const sw of shared) {
      const a = roomById.get(sw.roomAId);
      const b = roomById.get(sw.roomBId);
      if (!a || !b) continue;
      // Ne pas mettre de porte entre 2 chambres adjacentes ou entre cuisine et bureau directement si superflue
      if (a.type === 'bedroom' && b.type === 'bedroom') continue;
      if (a.type === 'bathroom' && b.type === 'bedroom') continue;
      const isOpenArch =
        (a.type === 'living' && (b.type === 'kitchen' || b.type === 'living')) ||
        (b.type === 'living' && (a.type === 'kitchen' || a.type === 'living')) ||
        (fIdx === 0 && (a.type === 'stairwell' || b.type === 'stairwell') && (a.type === 'living' || b.type === 'living'));
      doors.push({
        id: `door_init_${fIdx}_${doors.length + 1}`,
        floorIndex: fIdx,
        x: r((sw.x1 + sw.x2) / 2),
        z: r((sw.z1 + sw.z2) / 2),
        widthM: isOpenArch ? Math.min(2.2, Math.max(1.2, r(sw.lengthM * 0.6))) : 0.83,
        orientation: sw.orientation,
        kind: isOpenArch ? 'open_arch' : 'door',
        roomAId: sw.roomAId,
        roomBId: sw.roomBId,
      });
    }
  }

  const baseConfig: PacLayoutConfig = {
    activeProposalKind: 'per_floor',
    floors: {
      0: { floorIndex: 0, ceilingAccess: 'none', blueprint: null },
      1: { floorIndex: 1, ceilingAccess: 'none', blueprint: null },
    },
    rooms,
    doors,
    outdoorZones,
    drains,
    vmcExtracts,
    outdoorUnits: [],
    indoorUnits: [],
  };

  // Appliquer immédiatement la proposition 1 (1 UE par étage) comme point de départ prêt à explorer
  const proposals = generatePacProposals(scenario, report, baseConfig);
  const initialProp = proposals[0];
  if (initialProp) {
    baseConfig.outdoorUnits = initialProp.outdoorUnits;
    baseConfig.indoorUnits = initialProp.indoorUnits;
  }

  return baseConfig;
}
