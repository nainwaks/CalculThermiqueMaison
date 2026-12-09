import { describe, expect, it } from 'vitest';
import { HOUSE_TEMPLATES } from '../../data/presets';
import { buildDefaultPacLayout } from '../../data/defaultPacLayout';
import { computeScenarioReport } from '../heatLoss';
import { evaluatePacInstallation } from '../pacLayoutEngine';
import {
  applyHardwareSpecsToLayout,
  estimateHeatAtTempKW,
  HARDWARE_INDOOR_CATALOG,
  HARDWARE_OUTDOOR_CATALOG,
  matchHardwareForBrand,
} from '../../data/pacHardwareCatalog';
import { PacLayoutConfig } from '../../types/pacLayout';

describe('Choix Matériel PAC (Daikin & Hitachi)', () => {
  const defaultScenario = HOUSE_TEMPLATES[0].scenarios[0];
  const report = computeScenarioReport(defaultScenario, []);
  const defaultLayout = buildDefaultPacLayout(defaultScenario, report);
  const defaultAudit = evaluatePacInstallation(defaultScenario, report, defaultLayout);

  it('propose une nomenclature Daikin et Hitachi complète et cohérente pour la maison par défaut', () => {
    const daikin = matchHardwareForBrand(
      'daikin',
      'balanced',
      defaultScenario,
      defaultLayout,
      defaultAudit
    );
    const hitachi = matchHardwareForBrand(
      'hitachi',
      'balanced',
      defaultScenario,
      defaultLayout,
      defaultAudit
    );

    expect(daikin.totalOutdoorUnits).toBe(defaultLayout.outdoorUnits.length);
    expect(daikin.totalIndoorUnits).toBe(defaultLayout.indoorUnits.length);
    expect(hitachi.totalOutdoorUnits).toBe(defaultLayout.outdoorUnits.length);
    expect(hitachi.totalIndoorUnits).toBe(defaultLayout.indoorUnits.length);

    expect(daikin.weightedScop).toBeGreaterThanOrEqual(4.1);
    expect(daikin.weightedSeer).toBeGreaterThanOrEqual(6.5);
    expect(hitachi.weightedScop).toBeGreaterThanOrEqual(4.1);
    expect(hitachi.weightedSeer).toBeGreaterThanOrEqual(6.5);

    for (const g of daikin.groups) {
      expect(g.spec.brand).toBe('daikin');
      expect(g.spec.maxPorts).toBeGreaterThanOrEqual(g.connectedIndoors.length);
      for (const item of g.connectedIndoors) {
        expect(item.spec.brand).toBe('daikin');
        expect(item.spec.type).toBe(item.indoorUnit.type);
      }
    }

    for (const g of hitachi.groups) {
      expect(g.spec.brand).toBe('hitachi');
      expect(g.spec.maxPorts).toBeGreaterThanOrEqual(g.connectedIndoors.length);
      for (const item of g.connectedIndoors) {
        expect(item.spec.brand).toBe('hitachi');
        expect(item.spec.type).toBe(item.indoorUnit.type);
      }
    }
  });

  it('associe les bons types UI (mural, console, gainable) et réserve CTXM15A au multisplit', () => {
    const rdcRoom = defaultLayout.rooms.find((r) => r.floorIndex === 0 && r.heated)!;

    // 1) Monosplit 1.5 kW mural -> Daikin ne doit PAS prendre CTXM15A (multiOnly) mais FTXM20A + RXM20A
    const monoSmallLayout: PacLayoutConfig = {
      ...defaultLayout,
      outdoorUnits: [
        {
          id: 'ou-mono',
          name: 'UE Mono',
          floorIndex: 0,
          mount: 'ground',
          x: -5,
          z: 0,
          elevationM: 0.3,
          ratedHeatKW: 2.5,
          ratedCoolKW: 2.0,
          minPowerW: 800,
          maxPorts: 1,
        },
      ],
      indoorUnits: [
        {
          id: 'iu-small',
          name: 'Chambre petite',
          roomId: rdcRoom.id,
          outdoorUnitId: 'ou-mono',
          floorIndex: 0,
          type: 'wall_split',
          ratedKW: 1.5,
          minPowerW: 700,
          x: rdcRoom.x,
          z: rdcRoom.z,
          blowAngleDeg: 90,
          throwM: 4,
        },
      ],
    };
    const monoAudit = evaluatePacInstallation(defaultScenario, report, monoSmallLayout);
    const daikinMono = matchHardwareForBrand(
      'daikin',
      'balanced',
      defaultScenario,
      monoSmallLayout,
      monoAudit
    );
    expect(daikinMono.groups[0].connectedIndoors[0].spec.model).toBe('FTXM20A');
    expect(daikinMono.groups[0].spec.model).toBe('RXM20A');

    // 2) Multisplit mixte (1.5 kW mural + 3.5 kW console + 5.0 kW gainable)
    const mixedMultiLayout: PacLayoutConfig = {
      ...defaultLayout,
      outdoorUnits: [
        {
          id: 'ou-multi',
          name: 'UE Multi',
          floorIndex: 0,
          mount: 'ground',
          x: -5,
          z: 0,
          elevationM: 0.3,
          ratedHeatKW: 8.5,
          ratedCoolKW: 6.8,
          minPowerW: 1600,
          maxPorts: 3,
        },
      ],
      indoorUnits: [
        {
          id: 'iu-1',
          name: 'Petite chambre',
          roomId: rdcRoom.id,
          outdoorUnitId: 'ou-multi',
          floorIndex: 0,
          type: 'wall_split',
          ratedKW: 1.5,
          minPowerW: 700,
          x: rdcRoom.x,
          z: rdcRoom.z,
          blowAngleDeg: 90,
          throwM: 4,
        },
        {
          id: 'iu-2',
          name: 'Séjour Console',
          roomId: rdcRoom.id,
          outdoorUnitId: 'ou-multi',
          floorIndex: 0,
          type: 'console',
          ratedKW: 3.5,
          minPowerW: 1200,
          x: rdcRoom.x + 1,
          z: rdcRoom.z,
          blowAngleDeg: 90,
          throwM: 5,
        },
        {
          id: 'iu-3',
          name: 'Gainable étage',
          roomId: rdcRoom.id,
          outdoorUnitId: 'ou-multi',
          floorIndex: 0,
          type: 'ducted',
          ratedKW: 5.0,
          minPowerW: 1500,
          x: rdcRoom.x - 1,
          z: rdcRoom.z,
          blowAngleDeg: 90,
          throwM: 6,
        },
      ],
    };
    const multiAudit = evaluatePacInstallation(defaultScenario, report, mixedMultiLayout);
    const daikinMulti = matchHardwareForBrand(
      'daikin',
      'balanced',
      defaultScenario,
      mixedMultiLayout,
      multiAudit
    );
    const hitachiMulti = matchHardwareForBrand(
      'hitachi',
      'balanced',
      defaultScenario,
      mixedMultiLayout,
      multiAudit
    );

    expect(daikinMulti.groups[0].connectedIndoors.map((i) => i.spec.model)).toEqual([
      'CTXM15A',
      'FVXM35A',
      'FDXM50F9',
    ]);
    expect(hitachiMulti.groups[0].spec.model).toMatch(/^RAM-G\d+N\dHAE$/);
    expect(hitachiMulti.groups[0].connectedIndoors.map((i) => i.spec.model)).toEqual([
      'RAK-VJ18RHAE',
      'RAF-35RXE',
      'RAD-50RPE',
    ]);
  });

  it('privilégie les gammes Grand Froid (airHome 800 / Optimised Heating) en mode premium_heating', () => {
    const rdcRoom = defaultLayout.rooms.find((r) => r.floorIndex === 0 && r.heated)!;
    const mono35: PacLayoutConfig = {
      ...defaultLayout,
      outdoorUnits: [
        {
          id: 'ou-1',
          name: 'UE Séjour',
          floorIndex: 0,
          mount: 'ground',
          x: -4,
          z: 0,
          elevationM: 0.3,
          ratedHeatKW: 4.0,
          ratedCoolKW: 3.5,
          minPowerW: 900,
          maxPorts: 1,
        },
      ],
      indoorUnits: [
        {
          id: 'iu-1',
          name: 'Séjour',
          roomId: rdcRoom.id,
          outdoorUnitId: 'ou-1',
          floorIndex: 0,
          type: 'wall_split',
          ratedKW: 3.5,
          minPowerW: 900,
          x: rdcRoom.x,
          z: rdcRoom.z,
          blowAngleDeg: 90,
          throwM: 6,
        },
      ],
    };
    const monoAudit = evaluatePacInstallation(defaultScenario, report, mono35);

    const hitachiPremium = matchHardwareForBrand(
      'hitachi',
      'premium_heating',
      defaultScenario,
      mono35,
      monoAudit
    );
    expect(hitachiPremium.groups[0].connectedIndoors[0].spec.model).toBe('RAK-XJ35RHAE');
    expect(hitachiPremium.groups[0].spec.model).toBe('RAC-XJ35WHAE');
    expect(hitachiPremium.minOperatingTempC).toBe(-20);

    const daikinPremium = matchHardwareForBrand(
      'daikin',
      'premium_heating',
      defaultScenario,
      mono35,
      monoAudit
    );
    expect(daikinPremium.groups[0].connectedIndoors[0].spec.model).toBe('FTXTM40R');
    expect(daikinPremium.groups[0].spec.model).toBe('RXTM40R');
    expect(daikinPremium.minOperatingTempC).toBe(-25);
  });

  it('signale un statut hors_limite si plus de 5 UI sont raccordées sur une seule UE', () => {
    const rdcRoom = defaultLayout.rooms.find((r) => r.floorIndex === 0 && r.heated)!;
    const sixUiLayout: PacLayoutConfig = {
      ...defaultLayout,
      outdoorUnits: [
        {
          id: 'ou-big',
          name: 'UE Unique',
          floorIndex: 0,
          mount: 'ground',
          x: -5,
          z: 0,
          elevationM: 0.3,
          ratedHeatKW: 10.0,
          ratedCoolKW: 9.0,
          minPowerW: 2000,
          maxPorts: 6,
        },
      ],
      indoorUnits: Array.from({ length: 6 }, (_, i) => ({
        id: `iu-${i}`,
        name: `UI ${i + 1}`,
        roomId: rdcRoom.id,
        outdoorUnitId: 'ou-big',
        floorIndex: 0 as const,
        type: 'wall_split' as const,
        ratedKW: 2.0,
        minPowerW: 800,
        x: rdcRoom.x,
        z: rdcRoom.z,
        blowAngleDeg: 90,
        throwM: 4.5,
      })),
    };
    const audit6 = evaluatePacInstallation(defaultScenario, report, sixUiLayout);
    const daikin6 = matchHardwareForBrand('daikin', 'balanced', defaultScenario, sixUiLayout, audit6);

    expect(daikin6.overallStatus).toBe('hors_limite');
    expect(daikin6.issues.some((i) => i.severity === 'critical' && i.title.includes('5 sorties'))).toBe(
      true
    );
  });

  it('estime une puissance décroissante à basse température et applique les calibres sur le plan sans muter', () => {
    const rxm35 = HARDWARE_OUTDOOR_CATALOG.find((o) => o.id === 'daikin-rxm35a')!;
    expect(estimateHeatAtTempKW(rxm35, 7)).toBe(rxm35.ratedHeatKW);
    expect(estimateHeatAtTempKW(rxm35, -7)).toBe(rxm35.heatAtMinus7KW);
    expect(estimateHeatAtTempKW(rxm35, 0)).toBeGreaterThan(rxm35.heatAtMinus7KW);
    expect(estimateHeatAtTempKW(rxm35, 0)).toBeLessThan(rxm35.ratedHeatKW);

    const hitachiRec = matchHardwareForBrand(
      'hitachi',
      'balanced',
      defaultScenario,
      defaultLayout,
      defaultAudit
    );
    const updated = applyHardwareSpecsToLayout(defaultLayout, hitachiRec);
    expect(updated).not.toBe(defaultLayout);
    expect(updated.outdoorUnits[0].ratedHeatKW).toBe(hitachiRec.groups[0].spec.ratedHeatKW);
    expect(updated.indoorUnits[0].throwM).toBe(
      hitachiRec.groups
        .flatMap((g) => g.connectedIndoors)
        .find((i) => i.indoorUnit.id === updated.indoorUnits[0].id)!.spec.throwM
    );
  });

  it('renseigne une plage de modulation Inverter cohérente (min <= nominal <= max) pour chaque UE et UI du catalogue', () => {
    for (const iu of HARDWARE_INDOOR_CATALOG) {
      expect(iu.heatModRangeKW[0]).toBeGreaterThan(0);
      expect(iu.heatModRangeKW[0]).toBeLessThanOrEqual(iu.ratedHeatKW);
      expect(iu.heatModRangeKW[1]).toBeGreaterThanOrEqual(iu.ratedHeatKW);
      expect(iu.coolModRangeKW[0]).toBeGreaterThan(0);
      expect(iu.coolModRangeKW[0]).toBeLessThanOrEqual(iu.ratedCoolKW);
      expect(iu.coolModRangeKW[1]).toBeGreaterThanOrEqual(iu.ratedCoolKW);
    }
    for (const ou of HARDWARE_OUTDOOR_CATALOG) {
      expect(ou.heatModRangeKW[0]).toBeGreaterThan(0);
      expect(ou.heatModRangeKW[0]).toBeLessThanOrEqual(ou.ratedHeatKW);
      expect(ou.heatModRangeKW[1]).toBeGreaterThanOrEqual(ou.ratedHeatKW);
      expect(ou.coolModRangeKW[0]).toBeGreaterThan(0);
      expect(ou.coolModRangeKW[0]).toBeLessThanOrEqual(ou.ratedCoolKW);
      expect(ou.coolModRangeKW[1]).toBeGreaterThanOrEqual(ou.ratedCoolKW);
    }

    const daikin = matchHardwareForBrand(
      'daikin',
      'balanced',
      defaultScenario,
      defaultLayout,
      defaultAudit
    );
    expect(daikin.totalHeatModRangeKW[0]).toBeGreaterThan(0);
    expect(daikin.totalHeatModRangeKW[1]).toBeGreaterThanOrEqual(daikin.totalRatedHeatKW);
  });

  it('applique les puissances Eurovent réelles à -7°C et alerte dès que la puissance à Tbase est sous 100 % des déperditions', () => {
    const rxm35 = HARDWARE_OUTDOOR_CATALOG.find((o) => o.id === 'daikin-rxm35a')!;
    const ramG55 = HARDWARE_OUTDOOR_CATALOG.find((o) => o.id === 'hitachi-ram-g55n3hae')!;
    const ramG70 = HARDWARE_OUTDOOR_CATALOG.find((o) => o.id === 'hitachi-ram-g70n4hae')!;
    expect(rxm35.heatAtMinus7KW).toBe(2.6);
    expect(ramG55.heatAtMinus7KW).toBe(4.5);
    expect(ramG70.heatAtMinus7KW).toBe(5.9);

    // Cas volontairement limite par grand froid (-7°C) : 1 seule UE mono RXM35A (2,6 kW à -7°C) pour tout le RDC (> 3,5 kW)
    const coldScenario = {
      ...defaultScenario,
      climate: { ...defaultScenario.climate, tBase: -7 },
    };
    const coldReport = computeScenarioReport(coldScenario, []);
    const rdcRooms = defaultLayout.rooms.filter((r) => r.floorIndex === 0 && r.heated);
    const undersizedLayout: PacLayoutConfig = {
      ...defaultLayout,
      outdoorUnits: [
        {
          ...defaultLayout.outdoorUnits[0],
          id: 'ou-small-mono',
          name: 'UE Mono 3.5',
          ratedHeatKW: 4.0,
          ratedCoolKW: 3.5,
          maxPorts: 1,
        },
      ],
      indoorUnits: [
        {
          ...defaultLayout.indoorUnits[0],
          id: 'iu-small-mono',
          outdoorUnitId: 'ou-small-mono',
          floorIndex: 0,
          roomId: rdcRooms[0].id,
          servedRoomIds: rdcRooms.map((r) => r.id),
          type: 'wall_split',
          ratedKW: 3.5,
        },
      ],
    };
    const coldAudit = evaluatePacInstallation(coldScenario, coldReport, undersizedLayout);
    const rec = matchHardwareForBrand('daikin', 'balanced', coldScenario, undersizedLayout, coldAudit);

    expect(rec.groups[0].spec.model).toBe('RXM35A');
    expect(rec.groups[0].estimatedHeatAtTBaseKW).toBe(2.6);
    expect(rec.groups[0].estimatedHeatAtTBaseKW).toBeLessThan(rec.groups[0].sumWinterLossKW);
    expect(
      rec.issues.some(
        (i) =>
          (i.severity === 'critical' || i.severity === 'warning') &&
          i.title.includes('-7 °C')
      )
    ).toBe(true);
  });
});
