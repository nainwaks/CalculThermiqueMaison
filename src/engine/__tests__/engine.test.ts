import { describe, expect, it } from 'vitest';
import { computeAssemblyThermal, computeOpeningUw } from '../thermal';
import { computePhaseShiftISO13786 } from '../phaseShift';
import { computeScenarioReport } from '../heatLoss';
import {
  computeAdjacentOpenWallCutouts,
  computeOrientedDirection,
  computeVolumeGeometry,
  reconcileAnchoredVolumes,
} from '../geometry';
import { computeSolarArcPoints, computeSolarPosition3D } from '../solarPath';
import {
  BORDEAUX_MERIGNAC_2026_DAYS,
  integrateDailySeriesForCooling,
  parseWeatherCsv,
} from '../../data/summer2026Bordeaux';
import { HOUSE_TEMPLATES } from '../../data/presets';
import { MaterialLayer, Opening } from '../../types/thermal';

describe('Moteur thermique ISO 6946', () => {
  it('calcule correctement R et U pour un mur parpaing + 120 mm laine de verre GR32', () => {
    const layers: MaterialLayer[] = [
      { id: '1', materialId: 'placo_ba13', thicknessMm: 13 }, // 0.013 / 0.25 = 0.052
      { id: '2', materialId: 'laine_verre_gr32', thicknessMm: 120 }, // 0.12 / 0.032 = 3.75
      { id: '3', materialId: 'parpaing_creux', thicknessMm: 200 }, // 0.20 / 0.95 = 0.2105
      { id: '4', materialId: 'enduit_ciment', thicknessMm: 20 }, // 0.02 / 1.15 = 0.0174
    ];

    const res = computeAssemblyThermal(layers, 'wall', 'exterior');
    // R = 0.13 + 0.052 + 3.75 + 0.2105 + 0.0174 + 0.04 ≈ 4.20 m²·K/W
    expect(res.rTotal).toBeCloseTo(4.2, 2);
    expect(res.uValue).toBeCloseTo(1 / 4.2, 2);
  });

  it('pénalise correctement une couche isolante avec ossature bois', () => {
    const pureIns: MaterialLayer[] = [
      { id: '1', materialId: 'laine_bois_semi_rigide', thicknessMm: 200 },
    ];
    const withStuds: MaterialLayer[] = [
      {
        id: '1',
        materialId: 'laine_bois_semi_rigide',
        thicknessMm: 200,
        framingMaterialId: 'bois_resineux',
        framingFraction: 0.12,
      },
    ];

    const rPure = computeAssemblyThermal(pureIns, 'roof', 'exterior').rTotal;
    const rStuds = computeAssemblyThermal(withStuds, 'roof', 'exterior').rTotal;
    expect(rStuds).toBeLessThan(rPure);
    expect(rStuds).toBeGreaterThan(rPure * 0.75);
  });

  it('calcule un Uw cohérent pour un double vitrage VIR Argon PVC', () => {
    const win: Opening = {
      id: 'w1',
      name: 'Fenêtre',
      type: 'window',
      width: 1.2,
      height: 1.35,
      offsetX: 0,
      sillHeight: 0.9,
      glazingId: 'dv_fe_argon',
      frameId: 'pvc_recent',
      hasShutters: false,
    };
    const uw = computeOpeningUw(win);
    expect(uw).toBeGreaterThan(1.1);
    expect(uw).toBeLessThan(1.55);

    const uwWithShutters = computeOpeningUw({ ...win, hasShutters: true });
    expect(uwWithShutters).toBeLessThan(uw);
  });
});

describe('Déphasage thermique ISO 13786', () => {
  it('donne un déphasage nettement supérieur pour la fibre de bois dense vs laine de verre légère', () => {
    const ldvLayers: MaterialLayer[] = [
      { id: '1', materialId: 'placo_ba13', thicknessMm: 13 },
      { id: '2', materialId: 'laine_verre_std', thicknessMm: 200 },
      { id: '3', materialId: 'tuile_terre_cuite', thicknessMm: 20 },
    ];
    const fdbLayers: MaterialLayer[] = [
      { id: '1', materialId: 'placo_ba13', thicknessMm: 13 },
      { id: '2', materialId: 'fibre_bois_haute_densite', thicknessMm: 200 },
      { id: '3', materialId: 'tuile_terre_cuite', thicknessMm: 20 },
    ];

    const uLdv = computeAssemblyThermal(ldvLayers, 'roof', 'exterior').uValue;
    const uFdb = computeAssemblyThermal(fdbLayers, 'roof', 'exterior').uValue;

    const psLdv = computePhaseShiftISO13786(ldvLayers, 'roof', 'exterior', uLdv);
    const psFdb = computePhaseShiftISO13786(fdbLayers, 'roof', 'exterior', uFdb);

    // ISO 13786 exact : 200 mm de laine de verre légère (18 kg/m³) offre ~2 h de déphasage réel
    expect(psLdv.phaseShiftHours).toBeGreaterThan(1.5);
    expect(psLdv.phaseShiftHours).toBeLessThan(3.5);

    // 200 mm de fibre de bois dense (140 kg/m³) offre > 10 h de déphasage réel
    expect(psFdb.phaseShiftHours).toBeGreaterThan(10.5);
    expect(psFdb.phaseShiftHours).toBeLessThan(15);
    expect(psFdb.dampingFactor).toBeGreaterThan(psLdv.dampingFactor * 2.5);
    expect(psFdb.attenuationPercent).toBeGreaterThan(60);
    expect(psLdv.attenuationPercent).toBeLessThan(10);
  });

  it('gère sans repliement modulo 12h un mur pierre épais + ITE bois (> 14h)', () => {
    const heavyWall: MaterialLayer[] = [
      { id: '1', materialId: 'enduit_chaux', thicknessMm: 20 },
      { id: '2', materialId: 'pierre_calcaire_tendre', thicknessMm: 500 },
      { id: '3', materialId: 'fibre_bois_haute_densite', thicknessMm: 140 },
    ];
    const u = computeAssemblyThermal(heavyWall, 'wall', 'exterior').uValue;
    const ps = computePhaseShiftISO13786(heavyWall, 'wall', 'exterior', u);
    expect(ps.phaseShiftHours).toBeGreaterThan(15);
    expect(ps.rating).toBe('excellent');
  });
});

describe('Géométrie & Bilan EN 12831', () => {
  it('annule les déperditions sur les murs mitoyens chauffés (b = 0)', () => {
    const mitoyenne = HOUSE_TEMPLATES.find((t) => t.id === 'maison_mitoyenne')!.scenarios[0];
    const report = computeScenarioReport(mitoyenne);

    const eastWall = report.allSurfaces.find((s) => s.slot === 'wall_east')!;
    const westWall = report.allSurfaces.find((s) => s.slot === 'wall_west')!;
    const southWall = report.allSurfaces.find((s) => s.slot === 'wall_south')!;

    expect(eastWall.bFactor).toBe(0);
    expect(eastWall.totalLossW).toBe(0);
    expect(westWall.totalLossW).toBe(0);
    expect(southWall.totalLossW).toBeGreaterThan(0);
  });

  it('réduit fortement la puissance PAC après rénovation du pavillon 1975', () => {
    const pavillon = HOUSE_TEMPLATES.find((t) => t.id === 'pavillon_1975')!;
    const reportBefore = computeScenarioReport(pavillon.scenarios[0]);
    const reportAfter = computeScenarioReport(pavillon.scenarios[1]);

    expect(reportBefore.totalLossW).toBeGreaterThan(10000);
    expect(reportAfter.totalLossW).toBeLessThan(reportBefore.totalLossW * 0.45);
    expect(reportAfter.recommendedPacPowerKW).toBeLessThan(reportBefore.recommendedPacPowerKW * 0.5);
    expect(reportAfter.minRoofPhaseShiftH!).toBeGreaterThan(10);
    expect(reportBefore.minRoofPhaseShiftH!).toBeLessThan(5);
  });

  it('calcule exactement les surfaces rampantes d un toit 4 pans', () => {
    const maisonL = HOUSE_TEMPLATES.find((t) => t.id === 'maison_en_l')!.scenarios[0];
    const mainVol = {
      ...maisonL.volumes[0],
      roof: { ...maisonL.volumes[0].roof, atticType: 'heated' as const },
    };
    const geom = computeVolumeGeometry(mainVol);
    const cos30 = Math.cos((30 * Math.PI) / 180);
    const sumRoof =
      (geom.surfaceAreas.roof_north ?? 0) +
      (geom.surfaceAreas.roof_south ?? 0) +
      (geom.surfaceAreas.roof_east ?? 0) +
      (geom.surfaceAreas.roof_west ?? 0);
    expect(sumRoof).toBeCloseTo((10 * 7.5) / cos30, 3);
  });

  it('met à jour les azimuts et les apports solaires quand la maison tourne sur son axe', () => {
    // Rotation horaire de +45° : la façade Sud (180°) passe à 225° (Sud-Ouest)
    const dir = computeOrientedDirection('wall_south', 45);
    expect(dir.azimuthDeg).toBe(225);
    expect(dir.cardinalShort).toBe('SO');
    expect(dir.summerSolarExposure).toBe('forte');

    // Rotation de 180° : les grandes baies vitrées Sud du pavillon passent au Nord
    const pavillon = HOUSE_TEMPLATES.find((t) => t.id === 'pavillon_1975')!.scenarios[1];
    const repSouth = computeScenarioReport({ ...pavillon, orientationDeg: 0 });
    const repNorth = computeScenarioReport({ ...pavillon, orientationDeg: 180 });

    // La déperdition de pointe PAC (nuit à Tbase) reste identique, mais les apports solaires annuels baissent
    expect(repNorth.totalLossW).toBeCloseTo(repSouth.totalLossW, 5);
    expect(repNorth.annualSolarGainsKWh).toBeLessThan(repSouth.annualSolarGainsKWh);
    expect(repNorth.annualHeatingNeedKWh).toBeGreaterThan(repSouth.annualHeatingNeedKWh);
  });

  it('bascule correctement le calcul annuel entre PAC Air-Air et chaudière gaz à condensation', () => {
    const base = HOUSE_TEMPLATES[0].scenarios[0];
    const repPac = computeScenarioReport({
      ...base,
      heatPump: { ...base.heatPump, systemType: 'pac_air_air', scop: 3.7, electricityPriceEur: 0.25 },
    });
    const repBoiler = computeScenarioReport({
      ...base,
      heatPump: {
        ...base.heatPump,
        systemType: 'boiler_condensing',
        boilerEfficiency: 0.93,
        gasPriceEur: 0.12,
      },
    });

    // Même enveloppe => mêmes déperditions W et même besoin thermique kWh/an
    expect(repBoiler.totalLossW).toBeCloseTo(repPac.totalLossW, 5);
    expect(repBoiler.annualHeatingNeedKWh).toBeCloseTo(repPac.annualHeatingNeedKWh, 5);
    // La chaudière consomme ~4x plus de kWh d'énergie finale (gaz) et émet beaucoup plus de CO2
    expect(repBoiler.annualFinalEnergyKWh).toBeGreaterThan(repPac.annualFinalEnergyKWh * 3.5);
    expect(repBoiler.energyUnitLabel).toBe('kWh gaz');
    expect(repPac.energyUnitLabel).toBe('kWh élec');
    expect(repBoiler.annualCo2Kg).toBeGreaterThan(repPac.annualCo2Kg * 10);
  });

  it('maintient la continuité exacte du mur Ouest et le contact Sud lors du redimensionnement', () => {
    const scen = HOUSE_TEMPLATES[0].scenarios[0];
    // On redimensionne le bâtiment principal (12.4 × 8.6 m) et l'extension (4.3 × 6.2 m)
    const resized = scen.volumes.map((v) =>
      v.id === 'vol_ltp_main'
        ? { ...v, dimensions: { ...v.dimensions, length: 12.4, width: 8.6 } }
        : { ...v, dimensions: { ...v.dimensions, length: 4.3, width: 6.2 } }
    );
    const reconciled = reconcileAnchoredVolumes(resized);
    const main = reconciled.find((v) => v.id === 'vol_ltp_main')!;
    const ext = reconciled.find((v) => v.id === 'vol_ltp_ext')!;

    // Continuité mur Ouest : x - L/2 identique au centimètre près
    expect(ext.position.x - ext.dimensions.length / 2).toBeCloseTo(
      main.position.x - main.dimensions.length / 2,
      2
    );
    // Contact exact face Nord extension = face Sud bâtiment principal
    expect(ext.position.z - ext.dimensions.width / 2).toBeCloseTo(
      main.position.z + main.dimensions.width / 2,
      2
    );
  });

  it('déduit la jonction entre volumes chauffés et annule une face sans mur (open_interior)', () => {
    const scen = HOUSE_TEMPLATES[0].scenarios[0];
    const report = computeScenarioReport(scen);

    const extNorth = report.allSurfaces.find(
      (s) => s.volumeId === 'vol_ltp_ext' && s.slot === 'wall_north'
    )!;
    const mainSouth = report.allSurfaces.find(
      (s) => s.volumeId === 'vol_ltp_main' && s.slot === 'wall_south'
    )!;

    // L'extension n'a pas de mur Nord (open_interior) => 0 W, 0 m² net
    expect(extNorth.boundary).toBe('open_interior');
    expect(extNorth.totalLossW).toBe(0);
    expect(extNorth.netOpaqueAreaM2).toBe(0);

    // Le bâtiment principal (10 × 5.4 = 54 m²) voit les 5 × 3 = 15 m² de l'extension déduits automatiquement
    expect(mainSouth.adjacentHeatedAreaM2).toBeCloseTo(15, 2);
    expect(mainSouth.netOpaqueAreaM2 + mainSouth.openingsAreaM2).toBeCloseTo(54 - 15, 2);

    // La découpe 3D correspondante sur le mur Sud du bâtiment principal couvre u ∈ [-5, 0] et h = 3.0 m
    const mainVol = scen.volumes.find((v) => v.id === 'vol_ltp_main')!;
    const cutouts = computeAdjacentOpenWallCutouts(mainVol, 'wall_south', scen.volumes);
    expect(cutouts).toHaveLength(1);
    expect(cutouts[0].u0).toBeCloseTo(-5, 2);
    expect(cutouts[0].u1).toBeCloseTo(0, 2);
    expect(cutouts[0].h).toBeCloseTo(3.0, 2);
  });

  it('recalcule exactement le volume d air chauffé avec hauteur sous plafond et cage d escalier toute hauteur', () => {
    const main = HOUSE_TEMPLATES[0].scenarios[0].volumes[0]; // 10 × 7.5 = 75 m², R+1, HSP = 2.5 m
    const geomNoStair = computeVolumeGeometry({
      ...main,
      dimensions: { ...main.dimensions, ceilingHeight: 2.5, hasFullHeightStairwell: false },
    });
    // 75 m² × 2 niveaux × 2.5 m = 375 m³ ; surf hab = 150 m²
    expect(geomNoStair.heatedVolumeM3).toBeCloseTo(375, 2);
    expect(geomNoStair.habitableAreaM2).toBeCloseTo(150, 2);

    const geomWithStair = computeVolumeGeometry({
      ...main,
      dimensions: {
        ...main.dimensions,
        ceilingHeight: 2.5,
        hasFullHeightStairwell: true,
        stairwellAreaM2: 6,
        stairwellHeightM: 5.3,
      },
    });
    // Hors trémie : (75 - 6) × 2 × 2.5 = 345 m³ + cage : 6 × 5.3 = 31.8 m³ => 376.8 m³
    expect(geomWithStair.stairwellVolumeM3).toBeCloseTo(31.8, 2);
    expect(geomWithStair.heatedVolumeM3).toBeCloseTo(376.8, 2);
    // Surface habitable : 150 - 6 = 144 m² (trémie déduite à l'étage)
    expect(geomWithStair.habitableAreaM2).toBeCloseTo(144, 2);
  });

  it('applique NF EN ISO 13370 sur terre-plein (résistance du sol + température moyenne du sol)', () => {
    const base = HOUSE_TEMPLATES[0].scenarios[0];
    // Dalle non isolée sur terre-plein (60 mm chape + 180 mm béton)
    const uninsulatedGround = {
      ...base,
      climate: { ...base.climate, tBase: -10, tIndoor: 20, tGroundMean: 11 },
      volumes: base.volumes.map((v, i) =>
        i === 0
          ? {
              ...v,
              surfaces: {
                ...v.surfaces,
                floor_ground: {
                  ...v.surfaces.floor_ground,
                  boundary: 'ground_slab' as const,
                  layers: [
                    { id: 'c1', materialId: 'chape_ciment', thicknessMm: 60 },
                    { id: 'c2', materialId: 'beton_arme', thicknessMm: 180 },
                  ],
                },
              },
            }
          : v
      ),
    };

    const rep = computeScenarioReport(uninsulatedGround);
    const floorRes = rep.allSurfaces.find(
      (s) => s.volumeId === base.volumes[0].id && s.slot === 'floor_ground'
    )!;

    // Avec la résistance du sol ISO 13370, U_eq d'une dalle non isolée de 75 m² est ~0.70 W/(m²·K) (et non 3.4)
    expect(floorRes.uValue).toBeGreaterThan(0.5);
    expect(floorRes.uValue).toBeLessThan(0.95);
    // Et la perte totale sur 75 m² reste réaliste (~600–900 W, soit ~9-12 W/m², et non 3 500 W)
    expect(floorRes.totalLossW).toBeGreaterThan(450);
    expect(floorRes.totalLossW).toBeLessThan(1000);
    expect(floorRes.groundNote).toContain('ISO 13370');

    // Si la température du sol par grand froid est plus basse (5°C vs 8°C à -5°C ext), b = (20-5)/25 = 0.60
    const repColdSoil = computeScenarioReport({
      ...uninsulatedGround,
      climate: { ...uninsulatedGround.climate, tBase: -5, tIndoor: 20, tGroundWinter: 5 },
    });
    const floorCold = repColdSoil.allSurfaces.find(
      (s) => s.volumeId === base.volumes[0].id && s.slot === 'floor_ground'
    )!;
    expect(floorCold.bFactor).toBeCloseTo((20 - 5) / (20 - -5), 4);

    const repMilderSoil = computeScenarioReport({
      ...uninsulatedGround,
      climate: { ...uninsulatedGround.climate, tBase: -5, tIndoor: 20, tGroundWinter: 8 },
    });
    const floorMilder = repMilderSoil.allSurfaces.find(
      (s) => s.volumeId === base.volumes[0].id && s.slot === 'floor_ground'
    )!;
    expect(floorMilder.bFactor).toBeCloseTo((20 - 8) / (20 - -5), 4);
    expect(floorCold.totalLossW).toBeGreaterThan(floorMilder.totalLossW);
  });

  it('déduit exactement la surface des menuiseries sans aucun double comptage', () => {
    const scen = HOUSE_TEMPLATES[0].scenarios[0];
    const report = computeScenarioReport(scen);

    const south = report.allSurfaces.find(
      (s) => s.volumeId === 'vol_ltp_main' && s.slot === 'wall_south'
    )!;
    const exposedGross = south.grossAreaM2 - south.adjacentHeatedAreaM2;

    // Conservation exacte des surfaces : opaque nette + ouvertures = surface brute exposée
    expect(south.openingsAreaM2).toBeGreaterThan(0);
    expect(south.netOpaqueAreaM2 + south.openingsAreaM2).toBeCloseTo(exposedGross, 5);

    // Total façade = opaque nette + ouvertures (aucun double comptage)
    expect(south.opaqueLossW + south.openingsLossW).toBeCloseTo(south.totalLossW, 5);

    // Somme des postes enveloppe = somme des totalLossW de toutes les parois
    const sumSurfaces = report.allSurfaces.reduce((acc, s) => acc + s.totalLossW, 0);
    const sumPostes =
      report.breakdown.walls.lossW +
      report.breakdown.roofs.lossW +
      report.breakdown.floors.lossW +
      report.breakdown.openings.lossW;
    expect(sumPostes).toBeCloseTo(sumSurfaces, 5);
  });

  it('calcule exactement la perte VMC à partir des entrées d air déclarées par menuiserie', () => {
    const scen = HOUSE_TEMPLATES[0].scenarios[0];
    // Entrées d'air pré-remplies sur le modèle par défaut : 45 + 30 + 30 + 22 + 30 = 157 m³/h max
    const repMax = computeScenarioReport({
      ...scen,
      ventilation: {
        ...scen.ventilation,
        type: 'vmc_sf_hygro_b',
        flowMode: 'from_inlets',
        inletUsageFactor: 1.0,
      },
    });
    expect(repMax.breakdown.ventilation.inletCount).toBe(5);
    expect(repMax.breakdown.ventilation.inletMaxTotalM3h).toBe(157);
    expect(repMax.breakdown.ventilation.airflowM3h).toBeCloseTo(157, 2);
    // Vérification formule exacte : Φ_VMC = 0.34 × Q × ΔT
    expect(repMax.breakdown.ventilation.vmcLossW).toBeCloseTo(
      0.34 * 157 * repMax.deltaT,
      2
    );

    // En modulation Hygro B hivernale (55%), le débit et la perte VMC sont réduits d'autant
    const repHygro = computeScenarioReport({
      ...scen,
      ventilation: {
        ...scen.ventilation,
        type: 'vmc_sf_hygro_b',
        flowMode: 'from_inlets',
        inletUsageFactor: 0.55,
      },
    });
    expect(repHygro.breakdown.ventilation.airflowM3h).toBeCloseTo(157 * 0.55, 2);
    expect(repHygro.breakdown.ventilation.vmcLossW).toBeCloseTo(
      repMax.breakdown.ventilation.vmcLossW * 0.55,
      2
    );
  });

  it('sépare la consommation été (climatisation PAC Air-Air via SEER & consigne été) de la consommation hiver', () => {
    const scen = HOUSE_TEMPLATES[0].scenarios[0];

    const repOff = computeScenarioReport({
      ...scen,
      heatPump: { ...scen.heatPump, coolingEnabled: false },
    });
    expect(repOff.cooling.enabled).toBe(false);
    expect(repOff.cooling.annualCoolingElecKWh).toBe(0);
    expect(repOff.annualCostEur).toBeCloseTo(repOff.annualHeatingCostEur, 5);

    const rep25 = computeScenarioReport({
      ...scen,
      heatPump: { ...scen.heatPump, coolingEnabled: true, tSummerIndoor: 25, seer: 6.5 },
    });
    expect(rep25.cooling.enabled).toBe(true);
    expect(rep25.cooling.annualCoolingNeedKWh).toBeGreaterThan(200);
    expect(rep25.cooling.annualCoolingElecKWh).toBeCloseTo(
      rep25.cooling.annualCoolingNeedKWh / 6.5,
      3
    );
    expect(rep25.annualHeatingCostEur).toBeCloseTo(repOff.annualHeatingCostEur, 5);
    expect(rep25.annualCostEur).toBeCloseTo(
      rep25.annualHeatingCostEur + rep25.cooling.annualCoolingCostEur,
      5
    );

    // Consigne été plus fraîche (22 °C vs 25 °C) => consommation clim nettement plus élevée
    const rep22 = computeScenarioReport({
      ...scen,
      heatPump: { ...scen.heatPump, coolingEnabled: true, tSummerIndoor: 22, seer: 6.5 },
    });
    expect(rep22.cooling.annualCoolingElecKWh).toBeGreaterThan(
      rep25.cooling.annualCoolingElecKWh * 1.3
    );

    // Meilleur SEER (8.0 vs 6.5) => consommation électrique été réduite proportionnellement
    const repSeer8 = computeScenarioReport({
      ...scen,
      heatPump: { ...scen.heatPump, coolingEnabled: true, tSummerIndoor: 25, seer: 8.0 },
    });
    expect(repSeer8.cooling.annualCoolingElecKWh).toBeCloseTo(
      (rep25.cooling.annualCoolingElecKWh * 6.5) / 8.0,
      3
    );
  });

  it('reflète le SRI de la membrane de toiture sur la T° de surface, le flux été et la conso clim PAC', () => {
    const base = HOUSE_TEMPLATES[0].scenarios[0];
    const withRoofMembrane = (membraneId: string) => ({
      ...base,
      heatPump: { ...base.heatPump, coolingEnabled: true, tSummerIndoor: 25, seer: 6.5 },
      volumes: base.volumes.map((v) => ({
        ...v,
        surfaces: {
          ...v.surfaces,
          roof_flat: {
            ...v.surfaces.roof_flat,
            layers: v.surfaces.roof_flat.layers.map((l, idx, arr) =>
              idx === arr.length - 1 ? { ...l, materialId: membraneId } : l
            ),
          },
        },
      })),
    });

    const repBlack = computeScenarioReport(withRoofMembrane('etancheite_epdm'));
    const repRed = computeScenarioReport(withRoofMembrane('bitume_bicouche_rouge'));
    const repWhiteTpo = computeScenarioReport(withRoofMembrane('tpo_ultraply_1_2'));

    const roofBlack = repBlack.allSurfaces.find(
      (s) => s.volumeId === 'vol_ltp_main' && s.slot === 'roof_flat'
    )!;
    const roofWhite = repWhiteTpo.allSurfaces.find(
      (s) => s.volumeId === 'vol_ltp_main' && s.slot === 'roof_flat'
    )!;

    // Température de surface au soleil : EPDM noir (~75°C) >> TPO blanc (~40°C)
    expect(roofBlack.summerSurface.peakSurfaceTempC).toBeGreaterThan(68);
    expect(roofWhite.summerSurface.peakSurfaceTempC).toBeLessThan(44);
    expect(roofWhite.summerSurface.peakHeatFluxWM2).toBeLessThan(
      roofBlack.summerSurface.peakHeatFluxWM2 * 0.55
    );

    // Impact direct sur le pic de froid et la consommation électrique été de la PAC
    expect(repWhiteTpo.cooling.peakCoolingLoadW).toBeLessThan(repRed.cooling.peakCoolingLoadW);
    expect(repRed.cooling.peakCoolingLoadW).toBeLessThan(repBlack.cooling.peakCoolingLoadW);
    expect(repWhiteTpo.cooling.annualCoolingElecKWh).toBeLessThan(
      repBlack.cooling.annualCoolingElecKWh
    );
  });

  it('calcule exactement le coefficient de déperdition volumique G en W/(m³·K)', () => {
    const scen = HOUSE_TEMPLATES[0].scenarios[0];
    const report = computeScenarioReport(scen);

    const expectedG = report.totalLossW / (report.heatedVolumeM3 * report.deltaT);
    expect(report.coeffG).toBeCloseTo(expectedG, 6);
    expect(report.coeffG).toBeCloseTo(report.totalH_WK / report.heatedVolumeM3, 6);
    expect(report.coeffG).toBeGreaterThan(0.2);
    expect(report.coeffG).toBeLessThan(2.0);
  });

  it('recale la surface intérieure chauffée et ajuste le volume d air, le ratio W/m² et G', () => {
    const base = HOUSE_TEMPLATES[0].scenarios[0];
    const repAuto = computeScenarioReport(base);

    // On recale la surface intérieure du bâtiment principal de 150 m² (cotes ext.) à 125 m² réels
    // et celle de l'extension de 25 m² à 20 m² réels => total = 145 m²
    const recalibrated = {
      ...base,
      volumes: base.volumes.map((v) =>
        v.id === 'vol_ltp_main'
          ? { ...v, dimensions: { ...v.dimensions, habitableAreaOverrideM2: 125 } }
          : { ...v, dimensions: { ...v.dimensions, habitableAreaOverrideM2: 20 } }
      ),
    };
    const repRecal = computeScenarioReport(recalibrated);

    expect(repRecal.heatedFloorAreaM2).toBeCloseTo(145, 2);
    // Volume d'air chauffé = 125 × 2.5 + 20 × 2.6 = 312.5 + 52 = 364.5 m³ (inférieur au volume auto)
    expect(repRecal.heatedVolumeM3).toBeCloseTo(364.5, 2);
    expect(repRecal.heatedVolumeM3).toBeLessThan(repAuto.heatedVolumeM3);
    // Déperditions enveloppe identiques (cotes extérieures), mais VMC/infiltrations réduites
    expect(repRecal.totalTransmissionW).toBeCloseTo(repAuto.totalTransmissionW, 2);
    expect(repRecal.breakdown.ventilation.lossW).toBeLessThan(
      repAuto.breakdown.ventilation.lossW
    );

    // Vérifie qu'avec une surface recalée incluant 1× l'emprise au sol de la cage d'escalier (120 m² dont 6 m² de cage),
    // la cage n'est pas comptée deux fois dans le volume : (120 - 6) × 2.5 + 6 × 5.3 = 316.8 m³
    const mainWithRecalStair = {
      ...base.volumes[0],
      dimensions: {
        ...base.volumes[0].dimensions,
        ceilingHeight: 2.5,
        habitableAreaOverrideM2: 120,
        hasFullHeightStairwell: true,
        stairwellAreaM2: 6,
        stairwellHeightM: 5.3,
      },
    };
    const geomRecalStair = computeVolumeGeometry(mainWithRecalStair);
    expect(geomRecalStair.habitableAreaM2).toBe(120);
    expect(geomRecalStair.heatedVolumeM3).toBeCloseTo(114 * 2.5 + 6 * 5.3, 2);
  });

  it('intègre le profil caniculaire Été 2026 Bordeaux-Mérignac (07510) et l import CSV Infoclimat', () => {
    const integrated = integrateDailySeriesForCooling(BORDEAUX_MERIGNAC_2026_DAYS, 25);
    // Vérification des ancres climatologiques Bordeaux-Mérignac 2026
    expect(integrated.recordMaxC).toBeCloseTo(42.5, 1);
    expect(integrated.daysOver40).toBe(7);
    expect(integrated.monthly).toHaveLength(4); // Juin, Juillet, Août, Septembre
    expect(integrated.effectiveDjc).toBeGreaterThan(250);

    const scen = HOUSE_TEMPLATES[0].scenarios[0];
    const repNormal = computeScenarioReport({
      ...scen,
      climate: { ...scen.climate, departmentCode: '33', zone: 'H2c', altitudeM: 50 },
      heatPump: {
        ...scen.heatPump,
        coolingEnabled: true,
        tSummerIndoor: 25,
        seer: 6.5,
        summerProfile: 'normal_zone',
      },
    });
    const rep2026 = computeScenarioReport({
      ...scen,
      climate: { ...scen.climate, departmentCode: '33', zone: 'H2c', altitudeM: 50 },
      heatPump: {
        ...scen.heatPump,
        coolingEnabled: true,
        tSummerIndoor: 25,
        seer: 6.5,
        summerProfile: 'bordeaux_2026',
      },
    });

    // Été 2026 caniculaire => pic froid et conso été nettement supérieurs à la normale H2c
    expect(rep2026.cooling.tSummerDesignExt).toBeGreaterThan(39);
    expect(rep2026.cooling.peakCoolingLoadW).toBeGreaterThan(repNormal.cooling.peakCoolingLoadW);
    expect(rep2026.cooling.annualCoolingElecKWh).toBeGreaterThan(
      repNormal.cooling.annualCoolingElecKWh * 1.4
    );
    expect(rep2026.cooling.monthlyBreakdown).toHaveLength(4);

    // Vérification du parser CSV Infoclimat
    const sampleCsv = [
      'date;tmin;tmax',
      '2026-06-22;23.6;40.9',
      '2026-06-23;24.4;42.5',
      '2026-07-07;23.1;40.8',
    ].join('\n');
    const parsed = parseWeatherCsv(sampleCsv);
    expect(parsed.ok).toBe(true);
    expect(parsed.days).toHaveLength(3);
    expect(parsed.days[1].tMax).toBeCloseTo(42.5, 1);
  });

  it('applique le facteur de sécurité 1.2 PAC Air-Air et compare les pics Grand Froid vs Canicule', () => {
    const scen = HOUSE_TEMPLATES[0].scenarios[0];
    const report = computeScenarioReport({
      ...scen,
      heatPump: {
        ...scen.heatPump,
        systemType: 'pac_air_air',
        sizingFactor: 1.2,
        coolingEnabled: true,
        summerProfile: 'bordeaux_2026',
        tSummerIndoor: 25,
        scop: 3.7,
        seer: 6.5,
      },
    });

    // Facteur 1.20 appliqué exactement sur les déperditions de pointe en PAC Air-Air
    expect(report.recommendedPacPowerW).toBeCloseTo(report.totalLossW * 1.2, 2);
    // COP grand froid et EER canicule inférieurs respectivement au SCOP et au SEER
    expect(report.peaks.winterCopAtTBase).toBeLessThan(3.7);
    expect(report.peaks.summerEerAtPeak).toBeLessThan(6.5);
    expect(report.peaks.winterPeakInputKW).toBeCloseTo(
      report.peaks.winterThermalKW / report.peaks.winterCopAtTBase,
      4
    );
    expect(report.peaks.summerPeakElecKW).toBeCloseTo(
      report.peaks.summerThermalKW / report.peaks.summerEerAtPeak,
      4
    );
    expect(report.peaks.winterExtremeDayKWh).toBeGreaterThan(0);
    expect(report.peaks.summerExtremeDayKWh).toBeGreaterThan(0);
  });

  it('calcule un meilleur Uw pour une baie vitrée fixe avec vitrage 44.6 (SP510)/14 Argon/4 FE qu’une baie coulissante', () => {
    const baseOpening: Omit<Opening, 'type'> = {
      id: 'op_sp510',
      name: 'Baie Sud SP510',
      width: 2.4,
      height: 2.15,
      offsetX: 0,
      sillHeight: 0,
      glazingId: 'dv_sp510_446_14_4_argon',
      frameId: 'alu_rpt',
      hasShutters: false,
    };

    const uwSliding = computeOpeningUw({ ...baseOpening, type: 'sliding_door' });
    const uwFixed = computeOpeningUw({ ...baseOpening, type: 'fixed_bay' });

    expect(uwFixed).toBeLessThan(uwSliding);
    expect(uwSliding - uwFixed).toBeGreaterThan(0.08);
    expect(uwFixed).toBeGreaterThan(1.15);
    expect(uwFixed).toBeLessThan(1.35);
  });

  it('calcule la course astronomique du soleil (hauteur été > équinoxe > hiver, Sud à midi, Est le matin, Ouest l’après-midi)', () => {
    const latBordeaux = 44.84;
    const noonSummer = computeSolarPosition3D(latBordeaux, 'summer', 12, 15);
    const noonEq = computeSolarPosition3D(latBordeaux, 'equinox', 12, 15);
    const noonWinter = computeSolarPosition3D(latBordeaux, 'winter', 12, 15);

    // À 44.84° N : 21 juin ≈ 68.6°, équinoxe ≈ 45.2°, 21 déc ≈ 21.7°
    expect(noonSummer.altitudeDeg).toBeCloseTo(68.6, 0);
    expect(noonEq.altitudeDeg).toBeCloseTo(45.2, 0);
    expect(noonWinter.altitudeDeg).toBeCloseTo(21.7, 0);
    expect(noonSummer.azimuthDeg).toBeCloseTo(180, 0);
    expect(noonSummer.z).toBeGreaterThan(0); // +Z = Sud

    const morning = computeSolarPosition3D(latBordeaux, 'equinox', 9, 15);
    const afternoon = computeSolarPosition3D(latBordeaux, 'equinox', 15, 15);
    expect(morning.x).toBeGreaterThan(0); // +X = Est
    expect(afternoon.x).toBeLessThan(0); // -X = Ouest

    const arcSummer = computeSolarArcPoints(latBordeaux, 'summer', 15);
    const arcWinter = computeSolarArcPoints(latBordeaux, 'winter', 15);
    expect(arcSummer.length).toBeGreaterThan(arcWinter.length);
  });
});
