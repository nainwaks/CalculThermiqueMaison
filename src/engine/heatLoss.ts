import {
  AirtightnessClass,
  HouseScenario,
  MaterialDef,
  OpeningResult,
  ScenarioThermalReport,
  SurfaceResult,
  VentilationType,
  VolumeResult,
} from '../types/thermal';
import {
  computeAdjacentHeatedWallArea,
  computeFloorExposedPerimeter,
  computeOrientedDirection,
  computeVolumeGeometry,
} from './geometry';
import {
  BORDEAUX_MERIGNAC_2026_DAYS,
  integrateDailySeriesForCooling,
  MonthlyCoolingStats,
} from '../data/summer2026Bordeaux';
import {
  getDefaultGroundTemp,
  getDefaultWinterGroundTemp,
  getGlazingById,
  getMaterialById,
  getSummerClimateData,
} from './materials';
import { computePhaseShiftISO13786 } from './phaseShift';
import {
  computeAssemblyThermal,
  computeGroundFloorISO13370,
  computeOpeningUw,
  getBoundaryFactor,
} from './thermal';

/**
 * Irradiation solaire hivernale indicative sur paroi verticale en France (kWh/(m²·saison))
 * selon l'azimut géographique (0°=Nord, 90°=Est, 180°=Sud, 270°=Ouest) et la zone climatique.
 */
function winterSolarIrradiationKWhM2(
  azimuthDeg: number | null,
  zone: string,
  isRoofWindow: boolean
): number {
  const zoneMult = zone.startsWith('H3') ? 1.3 : zone.startsWith('H2') ? 1.05 : 0.9;
  if (azimuthDeg == null) {
    return 240 * zoneMult;
  }
  // Distance angulaire par rapport au Sud (180°) : 0 rad au Sud, π rad au Nord
  const radFromSouth = ((azimuthDeg - 180) * Math.PI) / 180;
  // Interpolation douce : ~430 kWh/m² au Sud, ~230 Est/Ouest, ~110 Nord
  const cosS = Math.cos(radFromSouth);
  const verticalBase = 250 + 165 * cosS + 25 * cosS * cosS;
  const roofFactor = isRoofWindow ? 1.15 : 1.0;
  return verticalBase * roofFactor * zoneMult;
}

/**
 * Irradiation solaire estivale de pointe (W/m²) sur une ouverture selon son azimut
 * (pic après-midi d'été : maximum sur Ouest / Sud-Ouest et fenêtres de toit)
 */
export function summerPeakIrradianceWM2(azimuthDeg: number | null, isRoofWindow: boolean): number {
  if (isRoofWindow || azimuthDeg == null) return 580;
  // Pic maximal vers Sud-Ouest / Ouest (235°), modéré Sud (180°), faible Nord (0°)
  const radFromPeak = ((azimuthDeg - 235) * Math.PI) / 180;
  return 240 + 190 * Math.cos(radFromPeak);
}

/**
 * Énergie solaire estivale moyenne par jour chaud (kWh/(m²·jour)) selon l'azimut
 */
function summerDailyIrradiationKWhM2(azimuthDeg: number | null, isRoofWindow: boolean): number {
  if (isRoofWindow || azimuthDeg == null) return 5.4;
  const radFromSouth = ((azimuthDeg - 180) * Math.PI) / 180;
  // ~3.2 kWh/m²/j Sud/Est/Ouest, ~1.2 Nord
  return 2.35 + 0.95 * Math.cos(radFromSouth);
}

/**
 * Calcule la température de surface en plein soleil (T_sol-air) et le flux solaire
 * absorbé sur une paroi opaque à partir de l'absorptance solaire α / SRI du revêtement extérieur.
 */
function getOuterSolarProperties(
  outerMaterialId: string | undefined,
  category: 'wall' | 'roof' | 'floor',
  customMaterials: MaterialDef[]
): { sri: number | null; absorptance: number } {
  if (!outerMaterialId) {
    return { sri: null, absorptance: category === 'roof' ? 0.75 : 0.55 };
  }
  const mat = getMaterialById(outerMaterialId, customMaterials);
  if (mat.solarAbsorptance != null) {
    return { sri: mat.sri ?? null, absorptance: mat.solarAbsorptance };
  }
  return {
    sri: mat.sri ?? null,
    absorptance: category === 'roof' ? 0.75 : 0.55,
  };
}

/**
 * Taux de renouvellement d'air hygiénique moyen (vol/h) selon le type de VMC
 * (ordres de grandeur réglementaires France 3CL / EN 12831 en mode forfaitaire au volume)
 */
const VENTILATION_ACH: Record<VentilationType, number> = {
  natural: 0.55,
  vmc_sf_auto: 0.45,
  vmc_sf_hygro_a: 0.35,
  vmc_sf_hygro_b: 0.28,
  vmc_df: 0.4,
};

/**
 * Facteur de modulation hivernal par défaut appliqué au débit max cumulé des entrées d'air
 */
export function getDefaultInletUsageFactor(type: VentilationType): number {
  switch (type) {
    case 'vmc_sf_hygro_b':
      return 0.55; // entrées hygroréglables partiellement refermées en hiver sec
    case 'vmc_sf_hygro_a':
      return 0.75; // bouches d'extraction hygro réduisent la dépression globale
    case 'vmc_sf_auto':
      return 0.9; // modules autoréglables quasi constants
    case 'natural':
      return 0.7;
    case 'vmc_df':
      return 1.0;
  }
}

/**
 * Taux d'infiltrations parasites (vol/h) selon la classe d'étanchéité à l'air
 */
const INFILTRATION_ACH: Record<AirtightnessClass, number> = {
  poor: 0.35, // Maison ancienne non étanchéifiée (Q4 ≈ 2.0)
  average: 0.2, // Rénovation partielle (Q4 ≈ 1.2)
  good: 0.12, // Bonne rénovation (Q4 ≈ 0.8)
  rt2012: 0.08, // Standard RT2012 / RE2020 (Q4 <= 0.6)
  passive: 0.03, // Maison passive (n50 <= 0.6)
};

/**
 * Calcule le bilan thermique complet d'un scénario (NF EN 12831 + ISO 6946 + ISO 13786)
 */
export function computeScenarioReport(
  scenario: HouseScenario,
  customMaterials: MaterialDef[] = []
): ScenarioThermalReport {
  const deltaT = Math.max(1, scenario.climate.tIndoor - scenario.climate.tBase);
  const tGroundMean =
    scenario.climate.tGroundMean ??
    getDefaultGroundTemp(scenario.climate.zone, scenario.climate.altitudeM);
  const tGroundWinter =
    scenario.climate.tGroundWinter ??
    (scenario.climate.tGroundMean != null
      ? Math.max(1.5, Math.round((scenario.climate.tGroundMean - 4.5) * 10) / 10)
      : getDefaultWinterGroundTemp(
          scenario.climate.zone,
          scenario.climate.altitudeM,
          scenario.climate.tBase
        ));
  const tSummerIndoor = Math.max(18, Math.min(30, scenario.heatPump.tSummerIndoor ?? 25));
  const coolingEnabled = Boolean(scenario.heatPump.coolingEnabled);
  const seer = Math.max(2.0, Math.min(12.0, scenario.heatPump.seer ?? 6.5));

  // Sélection de la base météo d'été : normale climatique de la zone, Été 2026 Bordeaux-Mérignac (07510), ou CSV importé
  const requestedSummerProfile = scenario.heatPump.summerProfile ?? 'normal_zone';
  const hasCustomCsv =
    requestedSummerProfile === 'custom_csv' &&
    Array.isArray(scenario.heatPump.customSummerDays) &&
    scenario.heatPump.customSummerDays.length > 0;
  const summerProfile = hasCustomCsv
    ? 'custom_csv'
    : requestedSummerProfile === 'bordeaux_2026'
    ? 'bordeaux_2026'
    : 'normal_zone';

  const zoneSummerClimate = getSummerClimateData(
    scenario.climate.zone,
    scenario.climate.altitudeM
  );

  let summerProfileLabel = `Normale 1991–2020 (Zone ${scenario.climate.zone})`;
  let tSummerDesignExt = zoneSummerClimate.tSummerDesignExt;
  let recordMaxC = zoneSummerClimate.tSummerDesignExt + 2;
  let effectiveCoolingDays: number;
  let effectiveDjc: number;
  let monthlyStats: MonthlyCoolingStats[] = [];

  if (summerProfile === 'bordeaux_2026' || summerProfile === 'custom_csv') {
    const seriesDays =
      summerProfile === 'custom_csv'
        ? scenario.heatPump.customSummerDays!
        : BORDEAUX_MERIGNAC_2026_DAYS;
    const integrated = integrateDailySeriesForCooling(seriesDays, tSummerIndoor);
    tSummerDesignExt = integrated.tSummerDesignExt;
    recordMaxC = integrated.recordMaxC;
    effectiveCoolingDays = integrated.effectiveCoolingDays;
    effectiveDjc = integrated.effectiveDjc;
    monthlyStats = integrated.monthly;
    summerProfileLabel =
      summerProfile === 'custom_csv'
        ? scenario.heatPump.customSummerLabel || `CSV importé (${seriesDays.length} j)`
        : 'Été 2026 caniculaire · Bordeaux-Mérignac (07510)';
  } else {
    const setpointShift = 25 - tSummerIndoor;
    effectiveCoolingDays = Math.max(
      0,
      Math.round(zoneSummerClimate.coolingDays * Math.pow(1.12, setpointShift))
    );
    effectiveDjc = Math.max(
      0,
      zoneSummerClimate.djc25 * Math.pow(1.2, setpointShift) +
        Math.max(0, setpointShift) * zoneSummerClimate.coolingDays * 0.45
    );
  }
  const summerClimate = {
    tSummerDesignExt,
    coolingDays: effectiveCoolingDays,
    djc25: effectiveDjc,
  };
  const orientationDeg = scenario.orientationDeg ?? 0;

  let heatedFloorAreaM2 = 0;
  let heatedVolumeM3 = 0;
  let annualSolarGainsKWh = 0;
  let inletCount = 0;
  let inletMaxTotalM3h = 0;
  // Accumulateurs apports de chaleur été (puissance de pointe W + saisonnier kWh/jour chaud)
  let summerPeakSolarW = 0;
  let summerDailySolarKWh = 0;
  let summerDailyOpaqueSolAirKWh = 0;
  let summerPeakEnvelopeW = 0;
  let summerFloorCoolingCreditW = 0;

  const wallsTot = { htWK: 0, lossW: 0, areaM2: 0 };
  const roofsTot = { htWK: 0, lossW: 0, areaM2: 0 };
  const floorsTot = { htWK: 0, lossW: 0, areaM2: 0 };
  const openingsTot = { htWK: 0, lossW: 0, areaM2: 0 };

  const volumeResults: VolumeResult[] = [];
  const allSurfaces: SurfaceResult[] = [];

  for (const volume of scenario.volumes) {
    const geom = computeVolumeGeometry(volume);
    const volSurfaces: SurfaceResult[] = [];
    let volHtWK = 0;
    let volLossW = 0;

    if (volume.heated) {
      heatedFloorAreaM2 += geom.habitableAreaM2;
      heatedVolumeM3 += geom.heatedVolumeM3;

      for (const slot of geom.activeSlots) {
        const surf = volume.surfaces[slot];
        if (!surf) continue;

        const grossAreaM2 = geom.surfaceAreas[slot] ?? 0;
        const isOpenInterior = surf.boundary === 'open_interior';
        const adjacentHeatedAreaM2 = isOpenInterior
          ? grossAreaM2
          : Math.min(
              grossAreaM2,
              computeAdjacentHeatedWallArea(volume, slot, scenario.volumes)
            );
        const exposedGrossAreaM2 = Math.max(0, grossAreaM2 - adjacentHeatedAreaM2);
        const bFactor = isOpenInterior ? 0 : getBoundaryFactor(surf.boundary, surf.customB);

        const assembly = computeAssemblyThermal(
          surf.layers,
          surf.category,
          surf.boundary,
          customMaterials
        );

        // Pour les planchers bas sur terre-plein / vide sanitaire / sous-sol :
        // calcul NF EN ISO 13370 (résistance du sol + température moyenne annuelle du sol)
        const groundModel =
          surf.category === 'floor' && !isOpenInterior
            ? computeGroundFloorISO13370({
                boundary: surf.boundary,
                rSlabTotal: assembly.rTotal,
                rLayers: assembly.rLayers,
                areaM2: exposedGrossAreaM2,
                exposedPerimeterM: computeFloorExposedPerimeter(volume, scenario.volumes),
                tIndoor: scenario.climate.tIndoor,
                tBase: scenario.climate.tBase,
                tGroundWinter,
              })
            : null;

        const effectiveRTotal = groundModel ? groundModel.rEquivalent : assembly.rTotal;
        const effectiveUValue = groundModel ? groundModel.uEquivalent : assembly.uValue;
        const effectiveBFactor = groundModel ? groundModel.bEffective : bFactor;

        const phaseShift = computePhaseShiftISO13786(
          surf.layers,
          surf.category,
          surf.boundary,
          effectiveUValue,
          customMaterials
        );

        const oriented = computeOrientedDirection(slot, orientationDeg);

        // Ouvertures rattachées à cette façade / ce pan de toit
        const openingResults: OpeningResult[] = isOpenInterior
          ? []
          : surf.openings.map((op) => {
              const areaM2 = Math.max(0, op.width * op.height);
              const uw = computeOpeningUw(op);
              const htWK = uw * areaM2 * effectiveBFactor;
              const lossW = htWK * deltaT;

              // Apports solaires gratuits d'hiver + apports solaires estivaux sur fenêtres extérieures
              if (effectiveBFactor >= 0.8 && op.type !== 'door') {
                const glazing = getGlazingById(op.glazingId);
                const irr = winterSolarIrradiationKWhM2(
                  oriented.azimuthDeg,
                  scenario.climate.zone,
                  op.type === 'roof_window'
                );
                // Part vitrée (~0.75) × facteur solaire g × facteur d'utilisation (0.72)
                annualSolarGainsKWh += areaM2 * 0.75 * glazing.solarFactor * irr * 0.72;

                // Apports solaires d'été (les volets réduisent fortement le flux entrant en été)
                const shadingPeak = op.hasShutters ? 0.35 : 0.9;
                const shadingSeasonal = op.hasShutters ? 0.45 : 0.88;
                const glassArea = areaM2 * 0.75;
                summerPeakSolarW +=
                  glassArea *
                  glazing.solarFactor *
                  shadingPeak *
                  summerPeakIrradianceWM2(oriented.azimuthDeg, op.type === 'roof_window');
                summerDailySolarKWh +=
                  glassArea *
                  glazing.solarFactor *
                  shadingSeasonal *
                  summerDailyIrradiationKWhM2(oriented.azimuthDeg, op.type === 'roof_window');
              }

              // Comptage des entrées d'air VMC déclarées sur les menuiseries des pièces sèches
              if (op.type !== 'door' && op.hasAirInlet && (op.airInletMaxM3h ?? 0) > 0) {
                inletCount += 1;
                inletMaxTotalM3h += op.airInletMaxM3h ?? 0;
              }

              return { opening: op, areaM2, uw, htWK, lossW };
            });

        const rawOpeningsArea = openingResults.reduce((acc, o) => acc + o.areaM2, 0);
        const openingsAreaM2 = Math.min(exposedGrossAreaM2, rawOpeningsArea);
        const netOpaqueAreaM2 = Math.max(0, exposedGrossAreaM2 - openingsAreaM2);

        const opaqueHtWK = effectiveUValue * netOpaqueAreaM2 * effectiveBFactor;
        const opaqueLossW = opaqueHtWK * deltaT;

        // --- Calcul estival détaillé de la paroi (SRI / albédo + température de surface + ISO 13786) ---
        const outerLayer = surf.layers[surf.layers.length - 1];
        const { sri: outerSri, absorptance: outerAlpha } = getOuterSolarProperties(
          outerLayer?.materialId,
          surf.category,
          customMaterials
        );
        // Résistance superficielle extérieure en été par vent faible (EN ISO 52016 : ~0.055 m²·K/W)
        const rseSummer = 0.055;
        let peakSurfaceTempC = summerClimate.tSummerDesignExt;
        let peakHeatFluxWM2 = 0;
        let peakHeatGainW = 0;
        let summerComfortRating: 'faible' | 'moyen' | 'bon' | 'excellent' = phaseShift.rating;

        if (!isOpenInterior && effectiveBFactor > 0) {
          if (surf.category === 'floor') {
            peakSurfaceTempC = tGroundMean + 3;
            const coolDelta = Math.max(0, tSummerIndoor - peakSurfaceTempC);
            summerFloorCoolingCreditW +=
              effectiveUValue * netOpaqueAreaM2 * effectiveBFactor * coolDelta * 0.5;
            summerComfortRating = 'excellent';
          } else {
            // Irradiation solaire de pointe (W/m²) et journalière (kWh/m²/j) selon toiture ou façade
            const peakIrrWM2 =
              surf.category === 'roof'
                ? 850
                : summerPeakIrradianceWM2(oriented.azimuthDeg, false);
            const dailyIrrKWhM2 =
              surf.category === 'roof'
                ? 6.4
                : summerDailyIrradiationKWhM2(oriented.azimuthDeg, false);

            // Pertes radiatives vers la voûte céleste (~3 K en toiture, ~1 K en façade)
            const skyCoolingK = surf.category === 'roof' ? 3.0 : 1.0;
            // Température de surface en plein soleil : T_ext + α * I * Rse_été - ΔT_ciel
            const solAirPeakExcessK = Math.max(0, outerAlpha * peakIrrWM2 * rseSummer - skyCoolingK);
            peakSurfaceTempC = summerClimate.tSummerDesignExt + solAirPeakExcessK;

            // Excès sol-air moyen sur 24h (proportionnel à l'énergie solaire journalière absorbée)
            const solAirDailyMeanExcessK = Math.max(
              0,
              (outerAlpha * dailyIrrKWhM2 * 1000 * rseSummer) / 24 - skyCoolingK * 0.6
            );
            const tAirDailyMean = summerClimate.tSummerDesignExt - 5.0;
            const deltaTMeanSteady = Math.max(
              0,
              tAirDailyMean + solAirDailyMeanExcessK - tSummerIndoor
            );
            const solAirWaveAmpK = Math.max(
              0,
              peakSurfaceTempC - (tAirDailyMean + solAirDailyMeanExcessK)
            );

            // Flux de pointe entrant (W/m²) : composante moyenne (U) + composante oscillante amortie (Y12 ISO 13786)
            const y12 = phaseShift.periodicTransmittance;
            peakHeatFluxWM2 =
              effectiveBFactor * (effectiveUValue * deltaTMeanSteady + y12 * solAirWaveAmpK);
            peakHeatGainW = peakHeatFluxWM2 * netOpaqueAreaM2;
            summerPeakEnvelopeW += peakHeatGainW;

            // Apport solaire journalier saisonnier à travers la paroi opaque (EN ISO 52016)
            // Dépend directement de α (1 - réflectance / SRI) !
            summerDailyOpaqueSolAirKWh +=
              netOpaqueAreaM2 *
              effectiveBFactor *
              effectiveUValue *
              rseSummer *
              outerAlpha *
              dailyIrrKWhM2;

            // Évaluation globale du confort d'été de la paroi (combine flux entrant réel W/m² et déphasage)
            // Une membrane cool-roof (flux très bas) ou un très fort déphasage améliore nettement le confort !
            const fluxScore =
              peakHeatFluxWM2 <= 2.5
                ? 3
                : peakHeatFluxWM2 <= 5.0
                ? 2
                : peakHeatFluxWM2 <= 8.5
                ? 1
                : 0;
            const phaseScore =
              phaseShift.phaseShiftHours >= 12
                ? 3
                : phaseShift.phaseShiftHours >= 9
                ? 2
                : phaseShift.phaseShiftHours >= 6
                ? 1
                : 0;
            // Si le flux entrant est très faible grâce à SRI + isolation, le confort est bon/excellent même si déphasage moyen
            const combined = Math.max(
              fluxScore,
              Math.round((fluxScore * 0.6 + phaseScore * 0.4))
            );
            summerComfortRating =
              combined >= 3
                ? 'excellent'
                : combined === 2
                ? 'bon'
                : combined === 1
                ? 'moyen'
                : 'faible';
          }
          // Conduction par les fenêtres en pic d'été
          summerPeakEnvelopeW +=
            openingResults.reduce((acc, o) => acc + o.htWK, 0) *
            Math.max(0, summerClimate.tSummerDesignExt - tSummerIndoor);
        }

        const openingsHtWK = openingResults.reduce((acc, o) => acc + o.htWK, 0);
        const openingsLossW = openingsHtWK * deltaT;

        const totalHtWK = opaqueHtWK + openingsHtWK;
        const totalLossW = opaqueLossW + openingsLossW;
        const lossPerM2 = exposedGrossAreaM2 > 0 ? totalLossW / exposedGrossAreaM2 : 0;

        // Label contextuel adapté à l'orientation réelle si la maison est tournée
        let displayLabel = surf.label;
        if (slot === 'roof_flat' && volume.roof.type !== 'flat') {
          displayLabel = 'Plafond combles perdus';
        } else if (orientationDeg !== 0 && oriented.azimuthDeg !== null) {
          if (slot.startsWith('wall_')) {
            displayLabel = `Façade ${oriented.cardinalLong}`;
          } else if (slot.startsWith('roof_')) {
            displayLabel = `Pan de toit ${oriented.cardinalLong}`;
          }
        }

        const surfaceRes: SurfaceResult = {
          volumeId: volume.id,
          volumeName: volume.name,
          slot,
          label: displayLabel,
          azimuthDeg: oriented.azimuthDeg,
          cardinalLabel: oriented.cardinalLong,
          summerSolarExposure: oriented.summerSolarExposure,
          category: surf.category,
          boundary: surf.boundary,
          bFactor: effectiveBFactor,
          grossAreaM2,
          adjacentHeatedAreaM2,
          openingsAreaM2,
          netOpaqueAreaM2,
          totalThicknessMm: assembly.totalThicknessMm,
          rsi: assembly.rsi,
          rse: assembly.rse,
          rTotal: effectiveRTotal,
          uValue: effectiveUValue,
          groundNote: groundModel?.note,
          opaqueHtWK,
          opaqueLossW,
          openingsHtWK,
          openingsLossW,
          totalHtWK,
          totalLossW,
          lossPerM2,
          layers: assembly.layerResults,
          openings: openingResults,
          phaseShift,
          summerSurface: {
            sri: outerSri,
            solarAbsorptance: outerAlpha,
            peakSurfaceTempC,
            peakHeatFluxWM2,
            peakHeatGainW,
            comfortRating: summerComfortRating,
          },
        };

        volSurfaces.push(surfaceRes);
        allSurfaces.push(surfaceRes);
        volHtWK += totalHtWK;
        volLossW += totalLossW;

        // Cumuls par poste
        if (surf.category === 'wall') {
          wallsTot.htWK += opaqueHtWK;
          wallsTot.lossW += opaqueLossW;
          wallsTot.areaM2 += netOpaqueAreaM2;
        } else if (surf.category === 'roof') {
          roofsTot.htWK += opaqueHtWK;
          roofsTot.lossW += opaqueLossW;
          roofsTot.areaM2 += netOpaqueAreaM2;
        } else if (surf.category === 'floor') {
          floorsTot.htWK += opaqueHtWK;
          floorsTot.lossW += opaqueLossW;
          floorsTot.areaM2 += netOpaqueAreaM2;
        }

        openingsTot.htWK += openingsHtWK;
        openingsTot.lossW += openingsLossW;
        openingsTot.areaM2 += openingsAreaM2;
      }
    }

    volumeResults.push({
      volumeId: volume.id,
      volumeName: volume.name,
      heated: volume.heated,
      footprintM2: geom.footprintM2,
      habitableAreaM2: geom.habitableAreaM2,
      heatedVolumeM3: geom.heatedVolumeM3,
      surfaces: volSurfaces,
      totalHtWK: volHtWK,
      totalLossW: volLossW,
    });
  }

  const envelopeHtWK = wallsTot.htWK + roofsTot.htWK + floorsTot.htWK + openingsTot.htWK;
  const totalEnvelopeAreaM2 =
    wallsTot.areaM2 + roofsTot.areaM2 + floorsTot.areaM2 + openingsTot.areaM2;

  // Ponts thermiques
  const thermalBridgesHtWK =
    scenario.thermalBridges.mode === 'percent'
      ? envelopeHtWK * (Math.max(0, scenario.thermalBridges.percentOfTransmission) / 100)
      : Math.max(0, scenario.thermalBridges.fixedWK);
  const thermalBridgesLossW = thermalBridgesHtWK * deltaT;

  const totalTransmissionWK = envelopeHtWK + thermalBridgesHtWK;
  const totalTransmissionW = totalTransmissionWK * deltaT;

  // Ventilation & infiltrations (0.34 Wh/(m³·K) = ρ_air * cp_air)
  const requestedMode = scenario.ventilation.flowMode ?? 'auto_volume';
  const effectiveFlowMode =
    requestedMode === 'from_inlets' && scenario.ventilation.type !== 'vmc_df'
      ? 'from_inlets'
      : 'auto_volume';

  let airflowM3h: number;
  if (effectiveFlowMode === 'from_inlets') {
    const usageFactor = Math.max(
      0.15,
      Math.min(
        1.0,
        scenario.ventilation.inletUsageFactor ??
          getDefaultInletUsageFactor(scenario.ventilation.type)
      )
    );
    airflowM3h = inletMaxTotalM3h * usageFactor;
  } else {
    const achVent =
      scenario.ventilation.achOverride != null && scenario.ventilation.achOverride >= 0
        ? scenario.ventilation.achOverride
        : VENTILATION_ACH[scenario.ventilation.type];
    airflowM3h = heatedVolumeM3 * achVent;
  }

  const achInf = INFILTRATION_ACH[scenario.ventilation.airtightness];
  const infiltrationM3h = heatedVolumeM3 * achInf;

  const heatRecEff =
    scenario.ventilation.type === 'vmc_df'
      ? Math.max(0, Math.min(0.95, scenario.ventilation.heatRecoveryEfficiency))
      : 0;

  const vmcHvWK = 0.34 * airflowM3h * (1 - heatRecEff);
  const infHvWK = 0.34 * infiltrationM3h;
  const hvWK = vmcHvWK + infHvWK;
  const vmcLossW = vmcHvWK * deltaT;
  const infiltrationLossW = infHvWK * deltaT;
  const hvLossW = hvWK * deltaT;

  const totalH_WK = totalTransmissionWK + hvWK;
  const totalLossW = totalH_WK * deltaT;

  const lossPerM2W = heatedFloorAreaM2 > 0 ? totalLossW / heatedFloorAreaM2 : 0;
  const coeffG = heatedVolumeM3 > 0 ? totalH_WK / heatedVolumeM3 : 0;
  const uBat = totalEnvelopeAreaM2 > 0 ? totalTransmissionWK / totalEnvelopeAreaM2 : 0;

  // Dimensionnement générateur (PAC Air-Air ou Chaudière gaz à condensation type ThemaPlus Condens)
  const heatingSystemType = scenario.heatPump.systemType ?? 'pac_air_air';
  const heatingSystemLabel =
    heatingSystemType === 'boiler_condensing'
      ? 'Chaudière gaz condensation'
      : 'PAC Air-Air';

  const pacFactor = Math.max(0.8, Math.min(1.5, scenario.heatPump.sizingFactor));
  // Une PAC Air-Air ne produit pas l'ECS hydraulique ; la chaudière ou PAC hybride peut inclure un complément ECS
  const dhwAddW =
    heatingSystemType === 'boiler_condensing' && scenario.heatPump.includeDhw
      ? Math.max(0, scenario.heatPump.dhwPowerW)
      : 0;
  const recommendedPacPowerW = totalLossW * pacFactor + dhwAddW;
  const recommendedPacPowerKW = recommendedPacPowerW / 1000;

  // Estimation annuelle via DJU (apports internes ~10% + apports solaires réels selon orientation)
  const effectiveDju = Math.max(
    100,
    scenario.climate.dju + (scenario.climate.tIndoor - 19) * 210
  );
  const grossAnnualLossKWh = (totalH_WK * effectiveDju * 24) / 1000;
  const internalGainsKWh = grossAnnualLossKWh * 0.1;
  const annualHeatingNeedKWh = Math.max(
    0,
    grossAnnualLossKWh - internalGainsKWh - annualSolarGainsKWh
  );

  let annualFinalEnergyKWh: number;
  let annualHeatingCostEur: number;
  let energyUnitLabel: string;
  let annualHeatingCo2Kg: number;

  if (heatingSystemType === 'boiler_condensing') {
    // Rendement saisonnier sur PCS (ex. Saunier Duval ThemaPlus Condens : ~93% PCS ≈ 103% PCI)
    const etaBoiler = Math.max(0.6, Math.min(1.05, scenario.heatPump.boilerEfficiency ?? 0.93));
    const gasPrice = Math.max(0, scenario.heatPump.gasPriceEur ?? 0.12);
    annualFinalEnergyKWh = annualHeatingNeedKWh / etaBoiler;
    annualHeatingCostEur = annualFinalEnergyKWh * gasPrice;
    energyUnitLabel = 'kWh gaz';
    // Facteur d'émission gaz naturel France (ADEME) : ~0,227 kgCO₂e/kWh PCS
    annualHeatingCo2Kg = annualFinalEnergyKWh * 0.227;
  } else {
    const scop = Math.max(1, scenario.heatPump.scop);
    annualFinalEnergyKWh = annualHeatingNeedKWh / scop;
    annualHeatingCostEur =
      annualFinalEnergyKWh * Math.max(0, scenario.heatPump.electricityPriceEur);
    energyUnitLabel = 'kWh élec';
    // Facteur d'émission électricité chauffage France (ADEME/RE2020) : ~0,064 kgCO₂e/kWh
    annualHeatingCo2Kg = annualFinalEnergyKWh * 0.064;
  }
  const annualPacElecKWh = annualFinalEnergyKWh;

  // --- Calcul Climatisation Été (PAC Air-Air réversible via SEER) ---
  const deltaTSummerPeak = Math.max(0, tSummerDesignExt - tSummerIndoor);
  const summerPeakVentW = hvWK * deltaTSummerPeak;
  const summerPeakInternalW = heatedFloorAreaM2 * 4.0;
  const grossPeakCoolingW =
    summerPeakSolarW + summerPeakEnvelopeW + summerPeakVentW + summerPeakInternalW;
  const floorCreditCappedW = Math.min(grossPeakCoolingW * 0.3, summerFloorCoolingCreditW);
  const peakCoolingLoadW = Math.max(0, grossPeakCoolingW - floorCreditCappedW);
  const recommendedCoolingPowerKW = (peakCoolingLoadW * 1.1) / 1000;

  // Conduction + ventilation sur DJC + apports solaires vitrages + apports sol-air parois (SRI toiture/murs) + internes
  const seasonalEnvelopeVentCoolKWh = ((totalH_WK - floorsTot.htWK) * effectiveDjc * 24) / 1000;
  const seasonalSolarCoolKWh = summerDailySolarKWh * effectiveCoolingDays * 0.55;
  const seasonalOpaqueSolAirCoolKWh = summerDailyOpaqueSolAirKWh * effectiveCoolingDays;
  const seasonalInternalCoolKWh = heatedFloorAreaM2 * 0.045 * effectiveCoolingDays;
  const seasonalFloorCoolCreditKWh = (floorCreditCappedW * effectiveCoolingDays * 10) / 1000;

  const rawCoolingNeedKWh = Math.max(
    0,
    seasonalEnvelopeVentCoolKWh +
      seasonalSolarCoolKWh +
      seasonalOpaqueSolAirCoolKWh +
      seasonalInternalCoolKWh -
      seasonalFloorCoolCreditKWh
  );
  const annualCoolingNeedKWh = coolingEnabled ? rawCoolingNeedKWh : 0;
  const annualCoolingElecKWh = coolingEnabled ? annualCoolingNeedKWh / seer : 0;
  const elecPrice = Math.max(0, scenario.heatPump.electricityPriceEur);
  const annualCoolingCostEur = annualCoolingElecKWh * elecPrice;
  // Mix électrique estival français très décarboné (~0,035 kgCO₂e/kWh)
  const annualCoolingCo2Kg = annualCoolingElecKWh * 0.035;

  // Ventilation mensuelle de la consommation été (pour les séries journalières Bordeaux 2026 / CSV)
  const monthlyBreakdown = monthlyStats.map((m) => {
    const weightDjc = effectiveDjc > 0 ? m.djc / effectiveDjc : 0;
    const weightDays = effectiveCoolingDays > 0 ? m.coolingDays / effectiveCoolingDays : 0;
    const monthNeedKWh = Math.max(
      0,
      seasonalEnvelopeVentCoolKWh * weightDjc +
        (seasonalSolarCoolKWh +
          seasonalOpaqueSolAirCoolKWh +
          seasonalInternalCoolKWh -
          seasonalFloorCoolCreditKWh) *
          weightDays
    );
    const monthElecKWh = coolingEnabled ? monthNeedKWh / seer : 0;
    return {
      month: m.month,
      label: m.label,
      avgTempC: m.avgTempC,
      maxTempC: m.maxTempC,
      coolingDays: m.coolingDays,
      coolingElecKWh: monthElecKWh,
      coolingCostEur: monthElecKWh * elecPrice,
    };
  });

  const annualCostEur = annualHeatingCostEur + annualCoolingCostEur;
  const annualCo2Kg = annualHeatingCo2Kg + annualCoolingCo2Kg;

  // --- Comparaison des pics extrêmes : Grand Froid (Tbase) vs Grand Chaud (Canicule) ---
  const scopVal = Math.max(1.5, scenario.heatPump.scop);
  // COP dégradé par grand froid (dégivrage + température extérieure basse)
  const winterCopAtTBase = Math.max(
    1.7,
    Math.min(scopVal, scopVal * (0.72 + 0.018 * (scenario.climate.tBase + 5)))
  );
  const winterThermalKW = totalLossW / 1000;
  const winterRecommendedKW = recommendedPacPowerKW;
  const etaBoilerPeak = Math.max(0.6, Math.min(1.05, scenario.heatPump.boilerEfficiency ?? 0.93));
  const winterPeakInputKW =
    heatingSystemType === 'boiler_condensing'
      ? winterThermalKW / etaBoilerPeak
      : winterThermalKW / winterCopAtTBase;
  const winterPeakInputUnit = heatingSystemType === 'boiler_condensing' ? 'kW gaz' : 'kW élec';
  // Journée entière de grand froid (~20 h équivalent pleine charge)
  const winterExtremeDayKWh = winterPeakInputKW * 20;

  // EER dégradé par forte canicule (ex. 36–42 °C dehors)
  const summerEerAtPeak = Math.max(
    1.9,
    Math.min(seer, seer * (0.58 - 0.015 * (tSummerDesignExt - 35)))
  );
  const summerThermalKW = peakCoolingLoadW / 1000;
  const summerRecommendedKW = recommendedCoolingPowerKW;
  const summerPeakElecKW = summerThermalKW / summerEerAtPeak;
  // Journée caniculaire extrême (~10 h équivalent pic diurne)
  const summerExtremeDayKWh = summerPeakElecKW * 10;

  const sizingDriver: 'winter' | 'summer' =
    summerRecommendedKW > winterRecommendedKW ? 'summer' : 'winter';
  const peakPowerDriver: 'winter' | 'summer' =
    summerPeakElecKW > winterPeakInputKW ? 'summer' : 'winter';

  // Synthèse déphasage été (sur parois donnant sur extérieur ou combles perdus)
  const exposedRoofs = allSurfaces.filter((s) => s.category === 'roof' && s.bFactor > 0);
  const exposedWalls = allSurfaces.filter((s) => s.category === 'wall' && s.bFactor > 0);

  const minRoofPhaseShiftH =
    exposedRoofs.length > 0
      ? Math.min(...exposedRoofs.map((s) => s.phaseShift.phaseShiftHours))
      : null;
  const avgRoofPhaseShiftH =
    exposedRoofs.length > 0
      ? exposedRoofs.reduce((acc, s) => acc + s.phaseShift.phaseShiftHours, 0) /
        exposedRoofs.length
      : null;
  const minWallPhaseShiftH =
    exposedWalls.length > 0
      ? Math.min(...exposedWalls.map((s) => s.phaseShift.phaseShiftHours))
      : null;

  return {
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    deltaT,
    heatedFloorAreaM2,
    heatedVolumeM3,
    breakdown: {
      walls: wallsTot,
      roofs: roofsTot,
      floors: floorsTot,
      openings: openingsTot,
      thermalBridges: { htWK: thermalBridgesHtWK, lossW: thermalBridgesLossW },
      ventilation: {
        hvWK,
        lossW: hvLossW,
        vmcLossW,
        infiltrationLossW,
        airflowM3h,
        infiltrationM3h,
        inletCount,
        inletMaxTotalM3h,
        effectiveFlowMode,
      },
    },
    totalTransmissionWK,
    totalTransmissionW,
    totalH_WK,
    totalLossW,
    lossPerM2W,
    coeffG,
    uBat,
    heatingSystemType,
    heatingSystemLabel,
    recommendedPacPowerW,
    recommendedPacPowerKW,
    annualSolarGainsKWh,
    annualHeatingNeedKWh,
    annualFinalEnergyKWh,
    annualPacElecKWh,
    energyUnitLabel,
    annualHeatingCostEur,
    annualHeatingCo2Kg,
    cooling: {
      enabled: coolingEnabled,
      summerProfile,
      summerProfileLabel,
      tSummerIndoor,
      tSummerDesignExt,
      recordMaxC,
      effectiveCoolingDays,
      effectiveDjc,
      seer,
      peakCoolingLoadW,
      recommendedCoolingPowerKW,
      annualCoolingNeedKWh,
      annualCoolingElecKWh,
      annualCoolingCostEur,
      annualCoolingCo2Kg,
      monthlyBreakdown,
    },
    annualCostEur,
    annualCo2Kg,
    peaks: {
      winterThermalKW,
      winterRecommendedKW,
      winterCopAtTBase,
      winterPeakInputKW,
      winterPeakInputUnit,
      winterExtremeDayKWh,
      summerThermalKW,
      summerRecommendedKW,
      summerEerAtPeak,
      summerPeakElecKW,
      summerExtremeDayKWh,
      sizingDriver,
      peakPowerDriver,
    },
    minRoofPhaseShiftH,
    minWallPhaseShiftH,
    avgRoofPhaseShiftH,
    volumes: volumeResults,
    allSurfaces,
  };
}
