import { describe, expect, it } from 'vitest';
import { HOUSE_TEMPLATES } from '../../data/presets';
import { buildDefaultPacLayout } from '../../data/defaultPacLayout';
import { computeScenarioReport } from '../heatLoss';
import {
  autoModulateOversizedLayout,
  computeRoomThermalLoads,
  computeSharedWalls,
  evaluatePacInstallation,
  generatePacProposals,
  getMountPresetPosition,
  projectOpeningsTo2D,
  snapDoorToSharedWall,
} from '../pacLayoutEngine';
import {
  extractRoomsAndDoorsFromMask,
  floodFillRoomFromMask,
} from '../blueprintAnalyzer';

describe('Moteur Implantation PAC Air-Air', () => {
  const defaultScenario = HOUSE_TEMPLATES[0].scenarios[0];
  const report = computeScenarioReport(defaultScenario, []);

  it('réconcilie les charges pièces Hiver et Été avec le bilan global 3D', () => {
    const layout = buildDefaultPacLayout(defaultScenario, report);
    const loads = computeRoomThermalLoads(defaultScenario, report, layout);

    expect(loads.length).toBe(layout.rooms.length);

    const heatedLoads = loads.filter((l) => {
      const r = layout.rooms.find((room) => room.id === l.roomId);
      return r?.heated;
    });

    const sumWinterLossW = heatedLoads.reduce((acc, l) => acc + l.winterLossW, 0);
    const sumSummerPeakW = heatedLoads.reduce((acc, l) => acc + l.summerPeakW, 0);

    // Somme des déperditions pièces = bilan global à ±5 W près (arrondis)
    expect(Math.abs(sumWinterLossW - report.totalLossW)).toBeLessThanOrEqual(5);
    expect(Math.abs(sumSummerPeakW - report.cooling.peakCoolingLoadW)).toBeLessThanOrEqual(5);

    // Le facteur de sécurité PAC (1.20) est appliqué sur winterRequiredW
    const first = heatedLoads[0];
    expect(first.winterRequiredW).toBeCloseTo(
      first.winterLossW * defaultScenario.heatPump.sizingFactor,
      -1
    );
  });

  it('projette les ouvertures 3D et entrées d’air VMC sur les bons étages', () => {
    const allOpenings = projectOpeningsTo2D(defaultScenario, report);
    const rdcOpenings = allOpenings.filter((o) => o.floorIndex === 0);
    const r1Openings = allOpenings.filter((o) => o.floorIndex === 1);

    expect(rdcOpenings.length).toBeGreaterThan(0);
    expect(r1Openings.length).toBeGreaterThan(0);
    // Vérifie que les entrées d'air VMC déclarées sur les menuiseries 3D sont bien propagées
    expect(rdcOpenings.some((o) => o.hasAirInlet)).toBe(true);
    expect(r1Openings.some((o) => o.hasAirInlet)).toBe(true);
  });

  it('génère 3 propositions (par étage, mono-splits, centralisé) et propose du gainable si faux-plafond/combles accessibles', () => {
    const baseLayout = buildDefaultPacLayout(defaultScenario, report);

    // Sans faux-plafond ni combles
    const noCeilingLayout = {
      ...baseLayout,
      floors: {
        ...baseLayout.floors,
        0: { ...baseLayout.floors[0], ceilingAccess: 'none' as const },
        1: { ...baseLayout.floors[1], ceilingAccess: 'none' as const },
      },
      rooms: baseLayout.rooms.map((r) => ({ ...r, ceilingAccessOverride: undefined })),
    };

    const propsNone = generatePacProposals(defaultScenario, report, noCeilingLayout);
    expect(propsNone.map((p) => p.kind)).toEqual(['per_floor', 'mono_splits', 'central_multi']);
    expect(propsNone[0].indoorUnits.every((iu) => iu.type === 'wall_split')).toBe(true);
    expect(propsNone[1].outdoorUnits.length).toBe(propsNone[1].indoorUnits.length);
    expect(propsNone[2].outdoorUnits.length).toBe(1);

    // Avec combles accessibles au R+1 -> les UI du R+1 basculent automatiquement en gainable (ducted)
    const atticR1Layout = {
      ...noCeilingLayout,
      floors: {
        ...noCeilingLayout.floors,
        1: { ...noCeilingLayout.floors[1], ceilingAccess: 'attic' as const },
      },
    };
    const propsAttic = generatePacProposals(defaultScenario, report, atticR1Layout);
    const r1Units = propsAttic[0].indoorUnits.filter((iu) => iu.floorIndex === 1);
    const r0Units = propsAttic[0].indoorUnits.filter((iu) => iu.floorIndex === 0);

    expect(r1Units.length).toBeGreaterThan(0);
    expect(r1Units.every((iu) => iu.type === 'ducted')).toBe(true);
    expect(r0Units.every((iu) => iu.type === 'wall_split')).toBe(true);
  });

  it('évalue précisément la longueur frigo + dénivelé, les condensats, le court-circuit VMC et le risque de court-cycle', () => {
    const baseLayout = buildDefaultPacLayout(defaultScenario, report);
    const bedroom = baseLayout.rooms.find((r) => r.type === 'bedroom') ?? baseLayout.rooms[0];

    const customLayout = {
      ...baseLayout,
      drains: [], // Aucune évacuation intérieure proche
      vmcExtracts: [
        {
          id: 'ext_test',
          floorIndex: bedroom.floorIndex,
          name: 'Bouche SDB test',
          x: bedroom.x + 2.0,
          z: bedroom.z,
          flowM3h: 30,
        },
      ],
      outdoorUnits: [
        {
          id: 'ou_test',
          name: 'UE Toit Plat Test',
          floorIndex: bedroom.floorIndex,
          mount: 'flat_roof_main' as const,
          x: bedroom.x + 6.0,
          z: bedroom.z + 4.0,
          elevationM: 5.8,
          ratedHeatKW: 8.6,
          ratedCoolKW: 8.0,
          minPowerW: 1800,
          maxPorts: 4,
        },
      ],
      indoorUnits: [
        {
          id: 'iu_test',
          name: 'Split Chambre surdimensionné',
          floorIndex: bedroom.floorIndex,
          roomId: bedroom.id,
          outdoorUnitId: 'ou_test',
          type: 'wall_split' as const,
          x: bedroom.x, // Au centre de la pièce (x, z sont le centre) -> loin des murs extérieurs
          z: bedroom.z,
          blowAngleDeg: 0, // Souffle plein Est (+X) droit sur ext_test à 2 m
          throwM: 4.5,
          ratedKW: 5.0, // Volontairement très surdimensionné pour une chambre
          minPowerW: 1400,
        },
      ],
    };

    const audit = evaluatePacInstallation(defaultScenario, report, customLayout);
    expect(audit.indoorAudits.length).toBe(1);

    const iuAudit = audit.indoorAudits[0];
    // Distance horizontale orthogonale = |6| + |4| = 10 m + dénivelé + 1.5 m raccordement > 11.5 m
    expect(iuAudit.pipeLengthM).toBeGreaterThan(11.5);
    expect(iuAudit.elevationDiffM).toBeGreaterThan(0);

    // Pompe de relevage détectée (loin d'un mur extérieur et 0 drain)
    expect(iuAudit.drainMode).toBe('condensate_pump');
    expect(audit.pumpsNeededCount).toBe(1);

    // Court-circuit VMC détecté (soufflage à 0° droit sur la bouche à +2 m en X)
    expect(iuAudit.vmcShortCircuitRisk).toBe(true);
    expect(audit.allAlerts.some((a) => a.id.startsWith('vmc_'))).toBe(true);

    // Risque de court-cycle sur UI 5.0 kW dans une petite chambre
    expect(iuAudit.shortCycleRisk).toBe(true);
    expect(audit.allAlerts.some((a) => a.id.startsWith('shortcycle_'))).toBe(true);
  });

  it('détecte les murs partagés, les portes, la cage d’escalier et calcule les altitudes UE (sol / toit RDC / toit R+1)', () => {
    const layout = buildDefaultPacLayout(defaultScenario, report);

    // Cage d'escalier présente au RDC et au R+1, sans split obligatoire
    const stairwells = layout.rooms.filter((r) => r.type === 'stairwell');
    expect(stairwells.length).toBeGreaterThanOrEqual(2);
    const audit = evaluatePacInstallation(defaultScenario, report, layout);
    expect(audit.allAlerts.some((a) => a.id.startsWith('missing_room_rdc_escalier'))).toBe(false);

    // Murs partagés & portes par défaut
    const rdcWalls = computeSharedWalls(layout.rooms, 0);
    expect(rdcWalls.length).toBeGreaterThanOrEqual(3);
    expect((layout.doors ?? []).length).toBeGreaterThanOrEqual(3);

    // Aimantation d'une porte posée près d'un mur partagé
    const firstWall = rdcWalls[0];
    const snappedDoor = snapDoorToSharedWall(
      {
        id: 'door_snap_test',
        floorIndex: 0,
        x: (firstWall.x1 + firstWall.x2) / 2 + 0.15,
        z: (firstWall.z1 + firstWall.z2) / 2 - 0.1,
        widthM: 0.83,
        orientation: 'horizontal',
        kind: 'door',
      },
      layout.rooms
    );
    expect(snappedDoor.roomAId).toBe(firstWall.roomAId);
    expect(snappedDoor.roomBId).toBe(firstWall.roomBId);
    expect(snappedDoor.orientation).toBe(firstWall.orientation);

    // Altitudes cohérentes des supports UE selon la géométrie 3D
    const groundPreset = getMountPresetPosition(defaultScenario, 'ground');
    const extRoofPreset = getMountPresetPosition(defaultScenario, 'flat_roof_ext');
    const mainRoofPreset = getMountPresetPosition(defaultScenario, 'flat_roof_main');
    expect(groundPreset.elevationM).toBeLessThan(1);
    expect(extRoofPreset.elevationM).toBeGreaterThan(2.5);
    expect(mainRoofPreset.elevationM).toBeGreaterThan(extRoofPreset.elevationM);
    expect(mainRoofPreset.floorIndex).toBe(1);
  });

  it('interprète un plan image binaire (2 pièces séparées par une cloison avec porte) et supporte la baguette magique', () => {
    // Grille synthétique 200x100 représentant un plan 10m x 5m (20 px/m)
    const gridW = 200;
    const gridH = 100;
    const mask = new Uint8Array(gridW * gridH);

    // Dessiner les murs extérieurs (épaisseur 3 px) de x=20..180 (8m), y=10..90 (4m)
    const fillRect = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = y0; y <= y1; y += 1) {
        for (let x = x0; x <= x1; x += 1) {
          mask[y * gridW + x] = 1;
        }
      }
    };
    fillRect(20, 10, 180, 12); // Mur Nord
    fillRect(20, 88, 180, 90); // Mur Sud
    fillRect(20, 10, 22, 90); // Mur Ouest
    fillRect(178, 10, 180, 90); // Mur Est

    // Cloison centrale verticale à x=100, avec une ouverture de porte de 0.85 m (17 px) entre y=42..58
    fillRect(99, 10, 101, 41);
    fillRect(99, 59, 101, 90);

    const bp = {
      dataUrl: '',
      fileName: 'test.png',
      widthM: 10,
      aspectRatio: 0.5,
      offsetX: 0,
      offsetZ: 0,
      rotationDeg: 0,
      opacity: 0.5,
    };

    const res = extractRoomsAndDoorsFromMask(mask, gridW, gridH, bp, 0, null, {
      minAreaM2: 4,
      doorCloseRadiusM: 0.5,
    });

    // Doit détecter exactement les 2 pièces (~16 m² chacune) + la porte centrale
    expect(res.rooms.length).toBe(2);
    expect(res.doors.length).toBe(1);
    expect(res.doors[0].orientation).toBe('vertical');
    expect(res.doors[0].kind).toBe('door');

    // Baguette magique en cliquant dans la pièce de gauche (x=-2m, z=0m)
    const magicRoom = floodFillRoomFromMask(mask, gridW, gridH, bp, -2, 0, 0, {
      doorCloseRadiusM: 0.5,
    });
    expect(magicRoom).not.toBeNull();
    expect(magicRoom!.width).toBeGreaterThan(3.3);
    expect(magicRoom!.width).toBeLessThan(4.5);
  });

  it('permet d’attribuer une seule unité intérieure (ex. dans l’extension) à tout le RDC', () => {
    const baseLayout = buildDefaultPacLayout(defaultScenario, report);
    const rdcRooms = baseLayout.rooms.filter((r) => r.floorIndex === 0 && r.heated);
    const extRoom = rdcRooms.find((r) => r.id === 'room_rdc_ext') ?? rdcRooms[0];
    const rdcRoomIds = rdcRooms.map((r) => r.id);

    const singleRdcSplitLayout = {
      ...baseLayout,
      indoorUnits: [
        // Conserver les UI du R+1, mais remplacer tout le RDC par 1 seule UI 5,0 kW dans l'extension couvrant tout le RDC
        ...baseLayout.indoorUnits.filter((iu) => iu.floorIndex !== 0),
        {
          id: 'iu_rdc_unique',
          name: 'Split Extension (tout RDC)',
          floorIndex: 0 as const,
          roomId: extRoom.id,
          servedRoomIds: rdcRoomIds,
          outdoorUnitId: baseLayout.outdoorUnits[0].id,
          type: 'wall_split' as const,
          ratedKW: 5.0,
          minPowerW: 1050,
          x: extRoom.x,
          z: extRoom.z,
          blowAngleDeg: 270,
          throwM: 6.0,
        },
      ],
    };

    const audit = evaluatePacInstallation(defaultScenario, report, singleRdcSplitLayout);
    const iuAudit = audit.indoorAudits.find((a) => a.unitId === 'iu_rdc_unique')!;

    // Aucune alerte "Pièce non équipée" au RDC
    expect(
      audit.allAlerts.some((a) => a.id.startsWith('missing_') && a.floorIndex === 0)
    ).toBe(false);

    // Charge cumulée = besoin global du RDC (max Hiver, Été)
    const expectedRdcLoadW = Math.max(
      audit.floorTotals[0].winterRequiredW,
      audit.floorTotals[0].summerRequiredW
    );
    expect(iuAudit.servedRoomCount).toBe(rdcRoomIds.length);
    expect(iuAudit.roomLoadW).toBeCloseTo(expectedRdcLoadW, -1);
    expect(iuAudit.shortCycleRisk).toBe(false);
  });

  it('permet d’attribuer une évacuation condensats spécifique (ou gravitaire jardin) à un split', () => {
    const baseLayout = buildDefaultPacLayout(defaultScenario, report);
    const bedroom = baseLayout.rooms.find((r) => r.type === 'bedroom') ?? baseLayout.rooms[0];

    const layoutWithGardenDrain = {
      ...baseLayout,
      drains: [
        {
          id: 'drain_garden_1',
          name: 'Évacuation Jardin Nord',
          floorIndex: 0 as const,
          x: bedroom.x,
          z: bedroom.z - 4.0,
        },
      ],
      indoorUnits: [
        {
          id: 'iu_linked_drain',
          name: 'Split Chambre (jardin dédié)',
          floorIndex: bedroom.floorIndex,
          roomId: bedroom.id,
          outdoorUnitId: baseLayout.outdoorUnits[0].id,
          type: 'wall_split' as const,
          ratedKW: 2.0,
          minPowerW: 550,
          x: bedroom.x,
          z: bedroom.z,
          blowAngleDeg: 90,
          throwM: 4.0,
          drainModeOverride: 'gravity_garden' as const,
          drainPointId: 'drain_garden_1',
        },
      ],
    };

    const audit = evaluatePacInstallation(defaultScenario, report, layoutWithGardenDrain);
    const iuAudit = audit.indoorAudits[0];
    expect(iuAudit.drainMode).toBe('gravity_garden');
    expect(iuAudit.linkedDrainId).toBe('drain_garden_1');
    expect(iuAudit.drainDistanceM).toBeCloseTo(4.0, 1);
    expect(audit.pumpsNeededCount).toBe(0);
    expect(audit.allAlerts.some((a) => a.id.startsWith('pump_'))).toBe(false);
  });

  it('détecte la surpuissance UE/UI et la résout via modulation de puissance (Demand Control)', () => {
    const baseLayout = buildDefaultPacLayout(defaultScenario, report);
    const bedroom =
      baseLayout.rooms.find((r) => r.type === 'bedroom' && r.heated) ??
      baseLayout.rooms.find((r) => r.heated)!;

    // Cas volontairement très surdimensionné : UE 8.0 kW + UI 4.2 kW sur une seule petite chambre
    const oversizedLayout = {
      ...baseLayout,
      outdoorUnits: [
        {
          id: 'ou_over',
          name: 'UE Surpuissante',
          floorIndex: 0 as const,
          mount: 'ground' as const,
          x: -4,
          z: 0,
          elevationM: 0.3,
          ratedHeatKW: 8.0,
          ratedCoolKW: 7.0,
          minPowerW: 1600,
          maxPorts: 3,
          powerLimitPct: 100,
        },
      ],
      indoorUnits: [
        {
          id: 'iu_over',
          name: 'Split Chambre Surdim',
          floorIndex: bedroom.floorIndex,
          roomId: bedroom.id,
          outdoorUnitId: 'ou_over',
          type: 'wall_split' as const,
          ratedKW: 4.2,
          minPowerW: 1100,
          powerLimitPct: 100,
          x: bedroom.x,
          z: bedroom.z,
          blowAngleDeg: 90,
          throwM: 5.0,
        },
      ],
    };

    const auditBefore = evaluatePacInstallation(defaultScenario, report, oversizedLayout);
    expect(auditBefore.indoorAudits[0].oversizedRisk).toBe(true);
    expect(auditBefore.outdoorAudits[0].oversizedRisk).toBe(true);
    expect(auditBefore.allAlerts.some((a) => a.id === 'ou_over_ou_over')).toBe(true);

    // L'auto-modulation réduit powerLimitPct des UE et UI surdimensionnées
    const modulated = autoModulateOversizedLayout(oversizedLayout, auditBefore);
    expect(modulated.indoorUnits[0].powerLimitPct).toBeLessThan(100);
    expect(modulated.outdoorUnits[0].powerLimitPct).toBeLessThan(100);

    const auditAfter = evaluatePacInstallation(defaultScenario, report, modulated);
    expect(auditAfter.indoorAudits[0].effectiveMaxKW).toBeLessThan(
      auditBefore.indoorAudits[0].effectiveMaxKW
    );
    expect(auditAfter.outdoorAudits[0].effectiveHeatKW).toBeLessThan(
      auditBefore.outdoorAudits[0].effectiveHeatKW
    );
    // Jamais sous-dimensionné après auto-modulation
    expect(auditAfter.indoorAudits[0].coverageRatio).toBeGreaterThanOrEqual(1.0);
    expect(auditAfter.outdoorAudits[0].oversizeRatio).toBeGreaterThanOrEqual(1.0);
  });
});
