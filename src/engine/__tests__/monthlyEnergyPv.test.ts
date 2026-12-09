import { describe, expect, it } from 'vitest';
import { HOUSE_TEMPLATES } from '../../data/presets';
import {
  buildMonthlyPvCsv,
  computeMonthlyEnergyPvAnalysis,
  computePvCostBreakdown,
  selectRecommendedDeyeInverter,
} from '../monthlyEnergyPv';

describe('Moteur Consommation Mensuelle & Dimensionnement PV (Gaz+Clim vs PAC+Clim)', () => {
  it('conserve exactement les besoins annuels chauffage (SCOP) et climatisation Été 2026 (SEER)', () => {
    const scenario = HOUSE_TEMPLATES[0].scenarios[0];
    const res = computeMonthlyEnergyPvAnalysis(scenario, [], {
      pvPowerKWp: 4.5,
      includeBaseLoad: false,
      includePacElectricDhw: false,
      includeGasDhw: false,
    });

    expect(res.months).toHaveLength(12);

    // Période froide (Oct-Mai) vs période chaude (Juin-Sep = Été 2026)
    const summerMonths = res.months.filter((m) => m.seasonKind === 'summer_2026');
    const coldMonths = res.months.filter((m) => m.seasonKind === 'cold_normal');
    expect(summerMonths.map((m) => m.month)).toEqual([6, 7, 8, 9]);
    expect(coldMonths).toHaveLength(8);

    // Somme des besoins chauffage = bilan annuel exact
    const sumHeatNeed = res.months.reduce((s, m) => s + m.heatingNeedKWh, 0);
    expect(sumHeatNeed).toBeCloseTo(res.summer2026Report.annualHeatingNeedKWh, 1);

    // Somme conso élec PAC chauffage recalibrée exactement sur SCOP
    const expectedPacHeatElec =
      res.summer2026Report.annualHeatingNeedKWh / scenario.heatPump.scop;
    expect(res.pacPlusClimAnnual.heatingElecKWh).toBeCloseTo(expectedPacHeatElec, 0);

    // Somme conso élec climatisation Été 2026 recalibrée exactement sur SEER
    expect(res.pacPlusClimAnnual.coolingElecKWh).toBeCloseTo(
      res.summer2026Report.cooling.annualCoolingElecKWh,
      0
    );
    expect(res.gasPlusClimAnnual.coolingElecKWh).toBeCloseTo(
      res.pacPlusClimAnnual.coolingElecKWh,
      1
    );

    // COP mensuel plus bas en janvier froid qu'en avril doux
    const jan = res.months[0];
    const apr = res.months[3];
    expect(jan.monthlyCop).toBeLessThan(apr.monthlyCop);
  });

  it('respecte la conservation énergétique PV et montre la meilleure synchronisation PV ↔ Clim en été', () => {
    const scenario = HOUSE_TEMPLATES[0].scenarios[0];
    const res = computeMonthlyEnergyPvAnalysis(scenario, [], {
      pvPowerKWp: 6,
      includeBaseLoad: true,
      annualBaseLoadKWh: 3200,
      batteryCapacityKWh: 0,
    });

    for (const m of res.months) {
      for (const mode of [m.gasPlusClim, m.pacPlusClim]) {
        expect(mode.pvSelfConsumedKWh).toBeGreaterThanOrEqual(0);
        expect(mode.pvSelfConsumedKWh).toBeLessThanOrEqual(m.pvProductionKWh + 1e-6);
        expect(mode.pvSelfConsumedKWh).toBeLessThanOrEqual(mode.totalElecKWh + 1e-6);
        expect(mode.pvSelfConsumedKWh + mode.gridImportKWh).toBeCloseTo(mode.totalElecKWh, 4);
        expect(mode.pvSelfConsumedKWh + mode.pvSurplusKWh).toBeCloseTo(m.pvProductionKWh, 4);
        expect(mode.autonomyPct).toBeGreaterThanOrEqual(0);
        expect(mode.autonomyPct).toBeLessThanOrEqual(100);
        if (mode.totalElecKWh > 0) {
          expect(mode.autonomyPct).toBeCloseTo(
            (mode.pvSelfConsumedKWh / mode.totalElecKWh) * 100,
            4
          );
        }
      }
    }
    // L'autonomie mensuelle en juillet est nettement supérieure à celle de décembre
    expect(res.months[6].pacPlusClim.autonomyPct).toBeGreaterThan(
      res.months[11].pacPlusClim.autonomyPct
    );

    // Mode PAC consomme 0 gaz et plus d'électricité que Gaz+Clim en hiver
    expect(res.pacPlusClimAnnual.totalGasKWh).toBe(0);
    expect(res.gasPlusClimAnnual.totalGasKWh).toBeGreaterThan(1000);
    expect(res.pacPlusClimAnnual.totalElecKWh).toBeGreaterThan(
      res.gasPlusClimAnnual.totalElecKWh
    );

    // Couverture PV estivale nettement supérieure à la couverture annuelle en mode PAC
    expect(res.pacPlusClimAnnual.summerClimCoveragePct).toBeGreaterThan(
      res.pacPlusClimAnnual.selfProductionRatePct
    );
  });

  it('augmente l’autoconsommation avec une batterie physique et génère un CSV valide', () => {
    const scenario = HOUSE_TEMPLATES[0].scenarios[0];
    const noBat = computeMonthlyEnergyPvAnalysis(scenario, [], {
      pvPowerKWp: 6,
      batteryCapacityKWh: 0,
    });
    const withBat = computeMonthlyEnergyPvAnalysis(scenario, [], {
      pvPowerKWp: 6,
      batteryCapacityKWh: 5,
    });

    expect(withBat.pacPlusClimAnnual.pvSelfConsumedKWh).toBeGreaterThan(
      noBat.pacPlusClimAnnual.pvSelfConsumedKWh
    );
    expect(noBat.pacPlusClimAnnual.batteryDischargedKWh).toBe(0);
    expect(withBat.pacPlusClimAnnual.batteryDischargedKWh).toBeGreaterThan(0);
    expect(
      withBat.pacPlusClimAnnual.pvDirectSelfConsumedKWh +
        withBat.pacPlusClimAnnual.batteryDischargedKWh
    ).toBeCloseTo(withBat.pacPlusClimAnnual.pvSelfConsumedKWh, 3);
    expect(
      withBat.pacPlusClimAnnual.directAutonomyPct +
        withBat.pacPlusClimAnnual.batteryAutonomyPct
    ).toBeCloseTo(withBat.pacPlusClimAnnual.selfProductionRatePct, 3);
    expect(withBat.pacPlusClimAnnual.gridImportKWh).toBeLessThan(
      noBat.pacPlusClimAnnual.gridImportKWh
    );

    expect(noBat.sizingSweep.length).toBeGreaterThanOrEqual(5);
    expect(noBat.recommendedPvKWp.gasPlusClim.optimalKWp).toBeGreaterThan(0);
    expect(noBat.recommendedPvKWp.pacPlusClim.optimalKWp).toBeGreaterThan(0);

    const csv = buildMonthlyPvCsv(scenario.name, noBat);
    const dataRows = csv.split('\n').filter((l) => l && !l.startsWith('#'));
    expect(dataRows).toHaveLength(13); // 1 en-tête + 12 mois
  });

  it('distingue correctement HC Nuit, Horloge 11h–16h et Routeur solaire sur l’ECS personnalisée', () => {
    const scenario = HOUSE_TEMPLATES[0].scenarios[0];
    const common = {
      pvPowerKWp: 4.5,
      includeBaseLoad: true,
      annualBaseLoadKWh: 3200,
      includeGasDhw: true,
      annualGasDhwKWh: 2650,
      includePacElectricDhw: true,
      annualPacDhwElecKWh: 2350,
    };

    const night = computeMonthlyEnergyPvAnalysis(scenario, [], {
      ...common,
      dhwSolarControl: 'night_hc',
    });
    const timer = computeMonthlyEnergyPvAnalysis(scenario, [], {
      ...common,
      dhwSolarControl: 'timer_midday',
    });
    const router = computeMonthlyEnergyPvAnalysis(scenario, [], {
      ...common,
      dhwSolarControl: 'solar_router',
    });

    // Conservation exacte des saisies ECS annuelles (gaz & cumulus)
    expect(router.pacPlusClimAnnual.dhwElecKWh).toBeCloseTo(2350, 1);
    const noDhw = computeMonthlyEnergyPvAnalysis(scenario, [], {
      ...common,
      includeGasDhw: false,
      includePacElectricDhw: false,
    });
    expect(router.gasPlusClimAnnual.totalGasKWh - noDhw.gasPlusClimAnnual.totalGasKWh).toBeCloseTo(
      2650,
      1
    );

    // Hiérarchie stricte de l'autoconsommation ECS : Routeur solaire > Horloge 11h–16h > HC Nuit
    expect(router.pacPlusClimAnnual.dhwPvSelfConsumedKWh).toBeGreaterThan(
      timer.pacPlusClimAnnual.dhwPvSelfConsumedKWh
    );
    expect(timer.pacPlusClimAnnual.dhwPvSelfConsumedKWh).toBeGreaterThan(
      night.pacPlusClimAnnual.dhwPvSelfConsumedKWh
    );
    expect(router.pacPlusClimAnnual.pvSelfConsumedKWh).toBeGreaterThan(
      timer.pacPlusClimAnnual.pvSelfConsumedKWh
    );
    expect(timer.pacPlusClimAnnual.pvSelfConsumedKWh).toBeGreaterThan(
      night.pacPlusClimAnnual.pvSelfConsumedKWh
    );

    // En juillet avec 4,5 kWc + routeur solaire, la quasi-totalité de l'ECS est couverte par le surplus PV
    const july = router.months.find((m) => m.month === 7)!;
    expect(july.pacPlusClim.dhwPvSelfConsumedKWh / july.pacPlusClim.dhwElecKWh).toBeGreaterThan(
      0.85
    );
  });

  it('gère les paliers de batterie 0 / 10 / 16 / 32 kWh et la désactivation de la revente de surplus', () => {
    const scenario = HOUSE_TEMPLATES[0].scenarios[0];
    const b0 = computeMonthlyEnergyPvAnalysis(scenario, [], {
      pvPowerKWp: 6,
      batteryCapacityKWh: 0,
      sellSurplusEnabled: true,
      surplusFeedInPriceEur: 0.04,
    });
    const b10 = computeMonthlyEnergyPvAnalysis(scenario, [], {
      pvPowerKWp: 6,
      batteryCapacityKWh: 10,
      sellSurplusEnabled: true,
      surplusFeedInPriceEur: 0.04,
    });
    const b16 = computeMonthlyEnergyPvAnalysis(scenario, [], {
      pvPowerKWp: 6,
      batteryCapacityKWh: 16,
      sellSurplusEnabled: true,
      surplusFeedInPriceEur: 0.04,
    });
    const b32 = computeMonthlyEnergyPvAnalysis(scenario, [], {
      pvPowerKWp: 6,
      batteryCapacityKWh: 32,
      sellSurplusEnabled: true,
      surplusFeedInPriceEur: 0.04,
    });

    // Progression strictement croissante de l'énergie restituée par la batterie : 0 < 10 < 16 < 32
    expect(b0.pacPlusClimAnnual.batteryDischargedKWh).toBe(0);
    expect(b10.pacPlusClimAnnual.batteryDischargedKWh).toBeGreaterThan(0);
    expect(b16.pacPlusClimAnnual.batteryDischargedKWh).toBeGreaterThan(
      b10.pacPlusClimAnnual.batteryDischargedKWh
    );
    expect(b32.pacPlusClimAnnual.batteryDischargedKWh).toBeGreaterThan(
      b16.pacPlusClimAnnual.batteryDischargedKWh
    );

    // Désactivation de la revente de surplus : supprime exactement le revenu surplus * tarif
    const noSell = computeMonthlyEnergyPvAnalysis(scenario, [], {
      pvPowerKWp: 6,
      batteryCapacityKWh: 10,
      sellSurplusEnabled: false,
      surplusFeedInPriceEur: 0.04,
    });
    const expectedSurplusRevenue = b10.pacPlusClimAnnual.pvSurplusKWh * 0.04;
    expect(expectedSurplusRevenue).toBeGreaterThan(0);
    expect(b10.pacPlusClimAnnual.annualPvSavingsEur - noSell.pacPlusClimAnnual.annualPvSavingsEur).toBeCloseTo(
      expectedSurplusRevenue,
      2
    );
  });

  it('calibre les coûts DIY France (Solar Choc / Deye) par poste et préconise l’onduleur adapté', () => {
    const c6NoBat = computePvCostBreakdown({
      pvPowerKWp: 6,
      batteryKWh: 0,
      installMode: 'diy',
      includeSolarRouter: false,
    });
    expect(c6NoBat.panelCount).toBe(12);
    expect(c6NoBat.inverter.model).toContain('Deye');
    expect(c6NoBat.inverter.acPowerKW).toBeGreaterThanOrEqual(5);
    expect(c6NoBat.totalEur).toBe(
      c6NoBat.panelsEur +
        c6NoBat.mountingEur +
        c6NoBat.inverterEur +
        c6NoBat.batteryEur +
        c6NoBat.electricalProtectionsEur +
        c6NoBat.solarRouterEur +
        c6NoBat.consuelAndShippingEur +
        c6NoBat.proLaborMarginEur
    );
    // 6 kWc DIY sans batterie : ordre de grandeur ~3 200 – 4 200 € TTC
    expect(c6NoBat.totalEur).toBeGreaterThan(3000);
    expect(c6NoBat.totalEur).toBeLessThan(4300);

    // 6 kWc DIY + 16 kWh LFP 48V : ordre de grandeur ~5 500 – 6 800 € TTC
    const c6Bat16 = computePvCostBreakdown({
      pvPowerKWp: 6,
      batteryKWh: 16,
      installMode: 'diy',
      includeSolarRouter: true,
    });
    expect(c6Bat16.batteryEur).toBe(2250);
    expect(c6Bat16.solarRouterEur).toBe(220);
    expect(c6Bat16.totalEur).toBeGreaterThan(5500);
    expect(c6Bat16.totalEur).toBeLessThan(6800);

    // Mode Pro RGE > DIY
    const c6Pro = computePvCostBreakdown({
      pvPowerKWp: 6,
      batteryKWh: 16,
      installMode: 'pro_rge',
      includeSolarRouter: true,
    });
    expect(c6Pro.totalEur).toBeGreaterThan(c6Bat16.totalEur);

    // Préconisation onduleur Deye 100 % monophasé (3,6 à 12 kW LP1) selon puissance PV
    expect(selectRecommendedDeyeInverter(3, 2, 0).inverter.acPowerKW).toBe(3.6);
    expect(selectRecommendedDeyeInverter(6, 3, 0).inverter.acPowerKW).toBe(5);
    expect(selectRecommendedDeyeInverter(9, 4, 0).inverter.acPowerKW).toBe(8);
    const inv12kPv = selectRecommendedDeyeInverter(12, 5, 16).inverter;
    expect(inv12kPv.acPowerKW).toBe(10);
    expect(inv12kPv.phase).toBe('Monophasé');
    expect(inv12kPv.model).toContain('LP1');
    const invMaxBackup = selectRecommendedDeyeInverter(6, 10.5, 16, true).inverter;
    expect(invMaxBackup.acPowerKW).toBe(12);
    expect(invMaxBackup.phase).toBe('Monophasé');
    expect(invMaxBackup.model).toContain('LP1');

    // Mode Backup total maison : dimensionne l'onduleur sur la pointe max PAC + talon (+15 % marge)
    const noBackup = computeMonthlyEnergyPvAnalysis(HOUSE_TEMPLATES[0].scenarios[0], [], {
      pvPowerKWp: 4.5,
      batteryCapacityKWh: 16,
      fullHouseBackup: false,
    });
    const withBackup = computeMonthlyEnergyPvAnalysis(HOUSE_TEMPLATES[0].scenarios[0], [], {
      pvPowerKWp: 4.5,
      batteryCapacityKWh: 16,
      fullHouseBackup: true,
    });
    expect(withBackup.inverterAdvice.pacPlusClim.forSelectedPv.inverter.acPowerKW).toBeGreaterThanOrEqual(
      withBackup.inverterAdvice.pacPlusClim.backupRequiredKW - 0.05
    );
    expect(withBackup.inverterAdvice.pacPlusClim.forSelectedPv.inverter.acPowerKW).toBeGreaterThan(
      noBackup.inverterAdvice.pacPlusClim.forSelectedPv.inverter.acPowerKW
    );
    expect(withBackup.selectedCostBreakdown?.backupSwitchEur).toBe(150);
    expect(withBackup.inverterAdvice.pacPlusClim.backupWarning).toBeNull();

    // Alerte explicite si Backup total coché sans batterie
    const backupNoBat = computeMonthlyEnergyPvAnalysis(HOUSE_TEMPLATES[0].scenarios[0], [], {
      pvPowerKWp: 4.5,
      batteryCapacityKWh: 0,
      fullHouseBackup: true,
    });
    expect(backupNoBat.inverterAdvice.pacPlusClim.backupWarning).toContain('Batterie requise');

    // CSV inclut les colonnes Surplus_PV
    const csv = buildMonthlyPvCsv('Test', withBackup);
    expect(csv).toContain('Gaz+Clim: Surplus_PV (kWh)');
    expect(csv).toContain('PAC+Clim: Surplus_PV (kWh)');
  });

  it('calcule des appels de puissance max mensuels réalistes (COP pleine charge + givrage + relance)', () => {
    const scenario = HOUSE_TEMPLATES[0].scenarios[0];
    const res = computeMonthlyEnergyPvAnalysis(scenario, [], {
      pvPowerKWp: 6,
      batteryCapacityKWh: 16,
      fullHouseBackup: true,
    });

    const jan = res.months[0];
    const june = res.months[5];

    // En janvier grand froid, l'appel maxi instantané PAC (relance + COP pleine charge) dépasse l'appel stationnaire moyen
    const steadyAvgWinterPacKW =
      res.summer2026Report.peaks.winterThermalKW / res.summer2026Report.peaks.winterCopAtTBase;
    expect(jan.peakPower.pacPlusClim.heatingOrAuxKW).toBeGreaterThan(steadyAvgWinterPacKW);
    expect(jan.peakPower.pacFullLoadCop).not.toBeNull();
    expect(jan.peakPower.pacFullLoadCop!).toBeLessThan(scenario.heatPump.scop * 0.65);

    // En juin 2026 (record 42,5 °C), pic clim > 0 et chauffage = 0
    expect(june.peakPower.extremeTempC).toBeCloseTo(42.5, 1);
    expect(june.peakPower.pacPlusClim.coolingKW).toBeGreaterThan(0.5);
    expect(june.peakPower.pacPlusClim.heatingOrAuxKW).toBe(0);

    // Somme exacte des sources (incluant électroménager/cuisson) et cohérence Ampères 230V sur les 12 mois
    for (const m of res.months) {
      for (const pk of [m.peakPower.gasPlusClim, m.peakPower.pacPlusClim]) {
        expect(pk.totalKW).toBeCloseTo(
          pk.heatingOrAuxKW + pk.coolingKW + pk.dhwKW + pk.basePeakKW + pk.appliancesPeakKW,
          2
        );
        expect(pk.totalAmps230V).toBe(Math.round((pk.totalKW * 1000) / 230));
      }
    }

    // Impact de l'appel max électroménager/cuisson (0 kW vs 6,5 kW pire cas) sur le pic et l'onduleur backup
    const resNoCook = computeMonthlyEnergyPvAnalysis(scenario, [], {
      pvPowerKWp: 6,
      batteryCapacityKWh: 16,
      fullHouseBackup: true,
      appliancesPeakKW: 0,
    });
    const resWorstCook = computeMonthlyEnergyPvAnalysis(scenario, [], {
      pvPowerKWp: 6,
      batteryCapacityKWh: 16,
      fullHouseBackup: true,
      appliancesPeakKW: 6.5,
    });
    expect(
      resWorstCook.months[0].peakPower.pacPlusClim.totalKW -
        resNoCook.months[0].peakPower.pacPlusClim.totalKW
    ).toBeCloseTo(6.5, 2);
    expect(
      resWorstCook.inverterAdvice.pacPlusClim.forSelectedPv.inverter.acPowerKW
    ).toBeGreaterThan(resNoCook.inverterAdvice.pacPlusClim.forSelectedPv.inverter.acPowerKW);

    // Cohérence entre max des 12 mois et pointe affichée dans la préconisation onduleur
    const maxPacKW = Math.max(...res.months.map((m) => m.peakPower.pacPlusClim.totalKW));
    expect(res.inverterAdvice.pacPlusClim.estimatedPeakLoadKW).toBeCloseTo(maxPacKW, 1);
  });

  it('réconcilie exactement chaque poste de la facture annuelle (énergie, abonnements Ilek/Gaz de Bordeaux et entretiens)', () => {
    const scenario = HOUSE_TEMPLATES[0].scenarios[0];
    const res = computeMonthlyEnergyPvAnalysis(scenario, [], {
      pvPowerKWp: 6,
      batteryCapacityKWh: 16,
      includeBaseLoad: true,
      annualBaseLoadKWh: 3200,
      includeGasDhw: true,
      annualGasDhwKWh: 2400,
      includePacElectricDhw: true,
      annualPacDhwElecKWh: 2200,
      sellSurplusEnabled: true,
      surplusFeedInPriceEur: 0.04,
      includeFixedCosts: true,
      elecPowerKvaGasMode: 6,
      elecPowerKvaPacMode: 9,
      gasSubscriptionAnnualEur: 360.79,
      gasBoilerMaintenanceAnnualEur: 160,
      pacMaintenanceBiennialEur: 220,
      includePacMaintenanceInGasMode: false,
    });

    // Vérification des montants fixes & entretiens exacts
    expect(res.gasPlusClimAnnual.gasSubscriptionAnnualEur).toBeCloseTo(360.79, 2);
    expect(res.gasPlusClimAnnual.elecSubscriptionAnnualEur).toBeCloseTo(301.2, 2); // Ilek 6 kVA
    expect(res.gasPlusClimAnnual.boilerMaintenanceAnnualEur).toBe(160);
    expect(res.gasPlusClimAnnual.pacMaintenanceAnnualEur).toBe(0);

    expect(res.pacPlusClimAnnual.gasSubscriptionAnnualEur).toBe(0);
    expect(res.pacPlusClimAnnual.elecSubscriptionAnnualEur).toBeCloseTo(409.2, 2); // Ilek 9 kVA
    expect(res.pacPlusClimAnnual.boilerMaintenanceAnnualEur).toBe(0);
    expect(res.pacPlusClimAnnual.pacMaintenanceAnnualEur).toBe(110); // 220 € / 2 ans

    for (const ann of [res.gasPlusClimAnnual, res.pacPlusClimAnnual]) {
      expect(ann.gasCostEur).toBeCloseTo(ann.gasHeatingCostEur + ann.gasDhwCostEur, 4);
      expect(ann.energyCostWithoutPvEur).toBeCloseTo(
        ann.gasCostEur + ann.elecGrossCostWithoutPvEur,
        4
      );
      expect(ann.pvSelfConsumptionSavingsEur).toBeCloseTo(
        ann.pvDirectSavingsEur + ann.batterySavingsEur,
        4
      );
      expect(ann.elecGridImportCostEur).toBeCloseTo(
        ann.elecGrossCostWithoutPvEur - ann.pvSelfConsumptionSavingsEur,
        4
      );
      expect(ann.energyCostWithPvEur).toBeCloseTo(
        ann.gasCostEur + ann.elecGridImportCostEur - ann.surplusRevenueEur,
        4
      );
      expect(ann.costWithoutPvEur).toBeCloseTo(
        ann.energyCostWithoutPvEur + ann.totalFixedAndMaintenanceAnnualEur,
        4
      );
      expect(ann.costWithPvEur).toBeCloseTo(
        ann.energyCostWithPvEur + ann.totalFixedAndMaintenanceAnnualEur,
        4
      );
      expect(ann.annualPvSavingsEur).toBeCloseTo(
        ann.pvSelfConsumptionSavingsEur + ann.surplusRevenueEur,
        4
      );
    }

    // Variation de la puissance Ilek 3 → 12 kVA
    const res3kva = computeMonthlyEnergyPvAnalysis(scenario, [], {
      includeFixedCosts: true,
      elecPowerKvaPacMode: 3,
    });
    const res12kva = computeMonthlyEnergyPvAnalysis(scenario, [], {
      includeFixedCosts: true,
      elecPowerKvaPacMode: 12,
    });
    expect(res12kva.pacPlusClimAnnual.costWithPvEur - res3kva.pacPlusClimAnnual.costWithPvEur).toBeCloseTo(
      520.32 - 218.88,
      2
    );
  });
});
