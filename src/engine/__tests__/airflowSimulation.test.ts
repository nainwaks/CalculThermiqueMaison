import { describe, expect, it } from 'vitest';
import { HOUSE_TEMPLATES } from '../../data/presets';
import { buildDefaultPacLayout } from '../../data/defaultPacLayout';
import { computeScenarioReport } from '../heatLoss';
import { projectOpeningsTo2D } from '../pacLayoutEngine';
import {
  getWinterColdDeratingFactor,
  runFloorAirflowSimulation,
} from '../airflowSimulation';

describe('Simulation aéraulique & thermique 2D (flux PAC + VMC)', () => {
  const defaultScenario = HOUSE_TEMPLATES[0].scenarios[0];
  const report = computeScenarioReport(defaultScenario, []);
  const openings2D = projectOpeningsTo2D(defaultScenario, report);

  it('calcule un champ de température fini et des lignes de courant PAC + VMC respectant la géométrie', () => {
    const layout = buildDefaultPacLayout(defaultScenario, report);
    const sim = runFloorAirflowSimulation(
      defaultScenario,
      report,
      layout,
      openings2D,
      0,
      'winter',
      true
    );

    expect(sim.roomStats.length).toBeGreaterThanOrEqual(4);
    expect(sim.pacStreamlines.length).toBeGreaterThan(0);
    expect(sim.vmcStreamlines.length).toBeGreaterThan(0);
    expect(sim.worstFloorPoint).not.toBeNull();

    // Vérifier qu'aucune cellule intérieure n'a NaN
    let insideCount = 0;
    for (let i = 0; i < sim.insideMask.length; i += 1) {
      if (sim.insideMask[i]) {
        insideCount += 1;
        expect(Number.isFinite(sim.tempGrid[i])).toBe(true);
      }
    }
    expect(insideCount).toBeGreaterThan(50);
  });

  it('montre qu’une pièce éloignée sans split chauffe nettement moins porte fermée que porte ouverte (Hiver)', () => {
    const base = buildDefaultPacLayout(defaultScenario, report);
    const extRoom = base.rooms.find((r) => r.id === 'room_rdc_ext')!;
    const farRoom = base.rooms.find((r) => r.id === 'room_rdc_bureau')!;

    // 1 seule grosse UI dans l'extension Sud, dimensionnée à la puissance conseillée du RDC
    const rdcRequiredKW = Math.max(5.0, Math.ceil((report.totalLossW * 0.72) / 500) * 0.5);
    const singleSplitLayout = {
      ...base,
      indoorUnits: [
        {
          id: 'iu_ext_only',
          name: `Split Extension ${rdcRequiredKW}kW`,
          floorIndex: 0 as const,
          roomId: extRoom.id,
          servedRoomIds: base.rooms.filter((r) => r.floorIndex === 0).map((r) => r.id),
          outdoorUnitId: base.outdoorUnits[0].id,
          type: 'wall_split' as const,
          ratedKW: rdcRequiredKW,
          minPowerW: 1050,
          x: extRoom.x,
          z: extRoom.z,
          blowAngleDeg: 270, // Souffle vers le Nord (vers le séjour et le bureau)
          throwM: 6.5,
        },
      ],
    };

    const simDoorsOpen = runFloorAirflowSimulation(
      defaultScenario,
      report,
      singleSplitLayout,
      openings2D,
      0,
      'winter',
      true
    );
    const simDoorsClosed = runFloorAirflowSimulation(
      defaultScenario,
      report,
      singleSplitLayout,
      openings2D,
      0,
      'winter',
      false
    );

    const farOpen = simDoorsOpen.roomStats.find((s) => s.roomId === farRoom.id)!;
    const farClosed = simDoorsClosed.roomStats.find((s) => s.roomId === farRoom.id)!;
    const avgFloorOpen =
      simDoorsOpen.roomStats.reduce((a, s) => a + s.avgTempC, 0) /
      simDoorsOpen.roomStats.length;

    // Avec un split dimensionné à la puissance conseillée du RDC et portes ouvertes, la moyenne atteint la consigne (~20°C)
    expect(avgFloorOpen).toBeGreaterThanOrEqual(19.0);
    expect(avgFloorOpen).toBeLessThanOrEqual(21.5);

    // Porte fermée, la pièce éloignée (bureau Nord-Est) est nettement plus froide que porte ouverte
    expect(farOpen.avgTempC).toBeGreaterThan(farClosed.avgTempC + 1.0);
    expect(farOpen.worstTempC).toBeGreaterThan(farClosed.worstTempC);
  });

  it('simule aussi le refroidissement en pic de canicule Été (recouvrement froid vs recoin le plus chaud)', () => {
    const base = buildDefaultPacLayout(defaultScenario, report);
    const extRoom = base.rooms.find((r) => r.id === 'room_rdc_ext')!;
    const farRoom = base.rooms.find((r) => r.id === 'room_rdc_bureau')!;

    const singleSplitLayout = {
      ...base,
      indoorUnits: [
        {
          id: 'iu_ext_cool',
          name: 'Split Extension 5kW',
          floorIndex: 0 as const,
          roomId: extRoom.id,
          outdoorUnitId: base.outdoorUnits[0].id,
          type: 'wall_split' as const,
          ratedKW: 5.0,
          minPowerW: 1050,
          x: extRoom.x,
          z: extRoom.z,
          blowAngleDeg: 270,
          throwM: 6.5,
        },
      ],
    };

    const simOpen = runFloorAirflowSimulation(
      defaultScenario,
      report,
      singleSplitLayout,
      openings2D,
      0,
      'summer',
      true
    );
    const simClosed = runFloorAirflowSimulation(
      defaultScenario,
      report,
      singleSplitLayout,
      openings2D,
      0,
      'summer',
      false
    );

    const farOpen = simOpen.roomStats.find((s) => s.roomId === farRoom.id)!;
    const farClosed = simClosed.roomStats.find((s) => s.roomId === farRoom.id)!;

    // En été, porte fermée la pièce éloignée reste plus chaude que porte ouverte
    expect(farClosed.avgTempC).toBeGreaterThan(farOpen.avgTempC + 0.3);
    expect(simOpen.worstFloorPoint!.tempC).toBeGreaterThanOrEqual(simOpen.minTempC);
  });

  it('stabilise chaque chambre équipée du R+1 autour de la consigne (20°C) portes fermées sans surchauffe ni oscillation', () => {
    const layout = buildDefaultPacLayout(defaultScenario, report);
    const simR1Closed = runFloorAirflowSimulation(
      defaultScenario,
      report,
      layout,
      openings2D,
      1,
      'winter',
      false
    );

    const equippedR1RoomIds = new Set(
      layout.indoorUnits.filter((u) => u.floorIndex === 1).map((u) => u.roomId)
    );
    expect(equippedR1RoomIds.size).toBeGreaterThanOrEqual(2);

    for (const rId of equippedR1RoomIds) {
      const st = simR1Closed.roomStats.find((s) => s.roomId === rId)!;
      // Chaque chambre équipée de son propre split doit se stabiliser proprement autour de 20°C
      expect(st.avgTempC).toBeGreaterThanOrEqual(19.2);
      expect(st.avgTempC).toBeLessThanOrEqual(20.8);
    }
  });

  it('permet de fermer individuellement une porte spécifique (isClosed: true) même en mode global Portes ouvertes', () => {
    const base = buildDefaultPacLayout(defaultScenario, report);
    const extRoom = base.rooms.find((r) => r.id === 'room_rdc_ext')!;
    const farRoom = base.rooms.find((r) => r.id === 'room_rdc_bureau')!;

    const baseSingle = {
      ...base,
      indoorUnits: [
        {
          id: 'iu_single_rdc',
          name: 'Split Extension',
          floorIndex: 0 as const,
          roomId: extRoom.id,
          servedRoomIds: base.rooms.filter((r) => r.floorIndex === 0).map((r) => r.id),
          outdoorUnitId: base.outdoorUnits[0].id,
          type: 'wall_split' as const,
          ratedKW: 6.0,
          minPowerW: 1050,
          x: extRoom.x,
          z: extRoom.z,
          blowAngleDeg: 270,
          throwM: 6.5,
        },
      ],
    };

    // Fermer uniquement les portes donnant sur le Bureau, en gardant doorsOpen = true globalement
    const onlyBureauClosed = {
      ...baseSingle,
      doors: (baseSingle.doors ?? []).map((d) =>
        d.roomAId === farRoom.id || d.roomBId === farRoom.id
          ? { ...d, isClosed: true }
          : { ...d, isClosed: null }
      ),
    };

    const simAllOpen = runFloorAirflowSimulation(
      defaultScenario,
      report,
      baseSingle,
      openings2D,
      0,
      'winter',
      true
    );
    const simBureauClosed = runFloorAirflowSimulation(
      defaultScenario,
      report,
      onlyBureauClosed,
      openings2D,
      0,
      'winter',
      true
    );

    const bureauOpen = simAllOpen.roomStats.find((s) => s.roomId === farRoom.id)!;
    const bureauClosed = simBureauClosed.roomStats.find((s) => s.roomId === farRoom.id)!;
    expect(bureauOpen.avgTempC).toBeGreaterThan(bureauClosed.avgTempC + 0.8);
  });

  it('modélise l’effet cheminée 2,5D RDC → R+1 en hiver (chauffe le R+1 non équipé par la trémie et conserve l’énergie)', () => {
    const base = buildDefaultPacLayout(defaultScenario, report);
    // Retirer tous les splits du R+1 : seul le RDC chauffe !
    const rdcOnlyLayout = {
      ...base,
      indoorUnits: base.indoorUnits.filter((u) => u.floorIndex === 0),
    };

    const r1NoStack = runFloorAirflowSimulation(
      defaultScenario,
      report,
      rdcOnlyLayout,
      openings2D,
      1,
      'winter',
      true,
      undefined,
      { enableStackEffect: false }
    );
    const r1WithStack = runFloorAirflowSimulation(
      defaultScenario,
      report,
      rdcOnlyLayout,
      openings2D,
      1,
      'winter',
      true,
      undefined,
      { enableStackEffect: true }
    );
    const rdcWithStack = runFloorAirflowSimulation(
      defaultScenario,
      report,
      rdcOnlyLayout,
      openings2D,
      0,
      'winter',
      true,
      undefined,
      { enableStackEffect: true }
    );

    expect(r1WithStack.stackEffect?.enabled).toBe(true);
    expect(r1WithStack.stackEffect?.regime).toBe('buoyancy_up');
    expect(r1WithStack.stackEffect!.heatTransferRdcToR1W).toBeGreaterThan(200);
    // Symétrie exacte RDC ↔ R+1
    expect(rdcWithStack.stackEffect!.heatTransferRdcToR1W).toBe(
      r1WithStack.stackEffect!.heatTransferRdcToR1W
    );

    // Le palier / escalier du R+1 est nettement plus chaud avec l'effet cheminée que sans !
    const r1StairRoom = rdcOnlyLayout.rooms.find(
      (r) => r.floorIndex === 1 && r.type === 'stairwell'
    )!;
    const stairNoStack = r1NoStack.roomStats.find((s) => s.roomId === r1StairRoom.id)!;
    const stairWithStack = r1WithStack.roomStats.find((s) => s.roomId === r1StairRoom.id)!;
    expect(stairWithStack.avgTempC).toBeGreaterThan(stairNoStack.avgTempC + 2.0);
  });

  it('respecte l’asymétrie de stratification en été (air frais au RDC reste bloqué en bas, faible mélange)', () => {
    const base = buildDefaultPacLayout(defaultScenario, report);
    // Seul le RDC est climatisé en été -> RDC frais, R+1 chaud => stratification stable
    const rdcOnlyLayout = {
      ...base,
      indoorUnits: base.indoorUnits.filter((u) => u.floorIndex === 0),
    };

    const r1SummerStack = runFloorAirflowSimulation(
      defaultScenario,
      report,
      rdcOnlyLayout,
      openings2D,
      1,
      'summer',
      true,
      undefined,
      { enableStackEffect: true }
    );
    const r1WinterStack = runFloorAirflowSimulation(
      defaultScenario,
      report,
      rdcOnlyLayout,
      openings2D,
      1,
      'winter',
      true,
      undefined,
      { enableStackEffect: true }
    );

    expect(r1SummerStack.stackEffect?.enabled).toBe(true);
    expect(r1SummerStack.stackEffect?.regime).toBe('stratified');
    // En régime stratifié stable, le flux vertical reste nettement plus faible qu'en tirage instable hiver
    expect(Math.abs(r1SummerStack.stackEffect!.heatTransferRdcToR1W)).toBeLessThan(
      Math.abs(r1WinterStack.stackEffect!.heatTransferRdcToR1W) * 0.5
    );
  });

  it('achemine chaque flux VMC (dont Chambre 2) jusqu’à une bouche d’extraction (SDB au R+1, Cuisine/WC au RDC), portes ouvertes ou fermées', () => {
    const layout = buildDefaultPacLayout(defaultScenario, report);

    for (const floorIndex of [0, 1] as const) {
      const extractsOnFloor = layout.vmcExtracts.filter((v) => v.floorIndex === floorIndex);
      expect(extractsOnFloor.length).toBeGreaterThan(0);

      for (const doorsOpen of [true, false]) {
        const sim = runFloorAirflowSimulation(
          defaultScenario,
          report,
          layout,
          openings2D,
          floorIndex,
          'winter',
          doorsOpen
        );

        expect(sim.vmcStreamlines.length).toBeGreaterThanOrEqual(2);
        for (const sl of sim.vmcStreamlines) {
          const endPt = sl.points[sl.points.length - 1];
          const minDistToExtract = Math.min(
            ...extractsOnFloor.map((ex) => Math.hypot(endPt.x - ex.x, endPt.z - ex.z))
          );
          expect(minDistToExtract).toBeLessThan(0.5);
        }
      }
    }
  });

  it('simule la surchauffe d’été au plus chaud SANS climatisation (volets ouverts/fermés + pic 4–5 h vs canicule 5 j)', () => {
    const layout = buildDefaultPacLayout(defaultScenario, report);

    const rdcWithAc = runFloorAirflowSimulation(
      defaultScenario,
      report,
      layout,
      openings2D,
      0,
      'summer',
      true,
      undefined,
      { enableStackEffect: true, disablePac: false }
    );
    const rdcFreeOpenShort = runFloorAirflowSimulation(
      defaultScenario,
      report,
      layout,
      openings2D,
      0,
      'summer',
      true,
      undefined,
      { enableStackEffect: true, disablePac: true, shuttersClosed: false, heatwaveDuration: 'short_peak' }
    );
    const rdcFreeClosedShort = runFloorAirflowSimulation(
      defaultScenario,
      report,
      layout,
      openings2D,
      0,
      'summer',
      true,
      undefined,
      { enableStackEffect: true, disablePac: true, shuttersClosed: true, heatwaveDuration: 'short_peak' }
    );
    const rdcFreeClosedProlonged = runFloorAirflowSimulation(
      defaultScenario,
      report,
      layout,
      openings2D,
      0,
      'summer',
      true,
      undefined,
      { enableStackEffect: true, disablePac: true, shuttersClosed: true, heatwaveDuration: 'prolonged' }
    );
    const r1FreeClosedShort = runFloorAirflowSimulation(
      defaultScenario,
      report,
      layout,
      openings2D,
      1,
      'summer',
      true,
      undefined,
      { enableStackEffect: true, disablePac: true, shuttersClosed: true, heatwaveDuration: 'short_peak' }
    );

    expect(rdcFreeClosedShort.pacActive).toBe(false);
    expect(rdcFreeClosedShort.shuttersClosed).toBe(true);
    expect(rdcFreeClosedShort.heatwaveDuration).toBe('short_peak');
    expect(rdcFreeClosedShort.pacStreamlines.length).toBe(0);
    expect(rdcFreeClosedShort.vmcStreamlines.length).toBeGreaterThan(0);

    const avg = (sim: typeof rdcWithAc) =>
      sim.roomStats.reduce((a, s) => a + s.avgTempC, 0) / sim.roomStats.length;

    const avgRdcAc = avg(rdcWithAc);
    const avgRdcOpenShort = avg(rdcFreeOpenShort);
    const avgRdcClosedShort = avg(rdcFreeClosedShort);
    const avgRdcClosedProlonged = avg(rdcFreeClosedProlonged);
    const avgR1ClosedShort = avg(r1FreeClosedShort);

    // 1. Volets fermés refroidissent nettement le RDC (et particulièrement l'extension Sud vitrée)
    expect(avgRdcOpenShort).toBeGreaterThan(avgRdcClosedShort + 0.35);
    const extOpen = rdcFreeOpenShort.roomStats.find((s) => s.roomId === 'room_rdc_ext')!;
    const extClosed = rdcFreeClosedShort.roomStats.find((s) => s.roomId === 'room_rdc_ext')!;
    expect(extOpen.worstTempC).toBeGreaterThan(extClosed.worstTempC + 0.9);

    // 2. Pic transitoire 4–5 h (nuit fraîche) nettement plus tempéré que canicule prolongée 5 j
    expect(avgRdcClosedProlonged).toBeGreaterThan(avgRdcClosedShort + 2.0);
    expect(avgRdcClosedProlonged).toBeGreaterThan(avgRdcAc + 1.5);

    // 3. Plages physiques réalistes en pic 4–5 h volets fermés à Nuit 22°C (RDC ~23–28°C, R+1 ~26–33°C)
    expect(avgRdcClosedShort).toBeGreaterThan(23.0);
    expect(avgRdcClosedShort).toBeLessThan(28.5);
    expect(avgR1ClosedShort).toBeGreaterThan(avgRdcClosedShort + 0.5);
    expect(avgR1ClosedShort).toBeLessThan(33.0);

    // 4. Influence directe de la température nocturne (Nuit 24°C > Nuit 22°C > Nuit 18°C)
    const rdcNight24 = runFloorAirflowSimulation(
      defaultScenario,
      report,
      layout,
      openings2D,
      0,
      'summer',
      true,
      undefined,
      { enableStackEffect: true, disablePac: true, shuttersClosed: true, heatwaveDuration: 'short_peak', summerNightMinC: 24 }
    );
    const rdcNight18 = runFloorAirflowSimulation(
      defaultScenario,
      report,
      layout,
      openings2D,
      0,
      'summer',
      true,
      undefined,
      { enableStackEffect: true, disablePac: true, shuttersClosed: true, heatwaveDuration: 'short_peak', summerNightMinC: 18 }
    );
    expect(avg(rdcNight24)).toBeGreaterThan(avgRdcClosedShort + 0.7);
    expect(avgRdcClosedShort).toBeGreaterThan(avg(rdcNight18) + 1.4);
  });

  it('applique la perte de puissance grand froid (Eurovent) des PAC en simulation Flux Hiver à Tbase (-5°C / -7°C)', () => {
    expect(getWinterColdDeratingFactor(7)).toBe(1.0);
    expect(getWinterColdDeratingFactor(-5)).toBeCloseTo(0.751, 2);
    expect(getWinterColdDeratingFactor(-7)).toBeCloseTo(0.71, 2);

    const layout = buildDefaultPacLayout(defaultScenario, report);
    const simAtTBase = runFloorAirflowSimulation(
      defaultScenario,
      report,
      layout,
      openings2D,
      0,
      'winter',
      true
    );
    expect(simAtTBase.winterColdDeratingFactor).toBeCloseTo(
      getWinterColdDeratingFactor(defaultScenario.climate.tBase),
      3
    );
    expect(simAtTBase.winterColdDeratingFactor).toBeLessThan(0.8);
  });
});
