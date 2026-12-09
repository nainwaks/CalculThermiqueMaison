import { HouseScenario, MaterialDef, ScenarioThermalReport } from '../types/thermal';
import { computeScenarioReport } from './heatLoss';
import { getOutdoorEffectiveHeatKW } from './pacLayoutEngine';
import { getWinterColdDeratingFactor } from './airflowSimulation';

export type PvOrientationPreset = 'south_30' | 'se_sw_30' | 'flat_15' | 'east_west_30';

export type PvInstallMode = 'diy' | 'pro_rge';

export type DhwSolarControlMode = 'night_hc' | 'timer_midday' | 'solar_router';

export type IlekElecPowerKva = 3 | 6 | 9 | 12;

export interface IlekSubscriptionPreset {
  kva: IlekElecPowerKva;
  monthlyEur: number;
  annualEur: number;
  label: string;
}

/** Grille abonnement Électricité TTC Ilek (offre ÉnRFixe+ Elec, option Base, TVA 20 % 2025–2026) */
export const ILEK_ELEC_SUBSCRIPTION_PRESETS: Record<IlekElecPowerKva, IlekSubscriptionPreset> = {
  3: { kva: 3, monthlyEur: 18.24, annualEur: 218.88, label: '3 kVA · 219 €/an' },
  6: { kva: 6, monthlyEur: 25.1, annualEur: 301.2, label: '6 kVA · 301 €/an' },
  9: { kva: 9, monthlyEur: 34.1, annualEur: 409.2, label: '9 kVA · 409 €/an' },
  12: { kva: 12, monthlyEur: 43.36, annualEur: 520.32, label: '12 kVA · 520 €/an' },
};

/** Abonnement annuel TTC Gaz de Bordeaux — profil Chauffage B1 (Prix repère CRE / ex-TRV 2025–2026) */
export const GAZ_DE_BORDEAUX_SUBSCRIPTION_ANNUAL_EUR = 360.79;

export interface DhwSolarControlInfo {
  id: DhwSolarControlMode;
  label: string;
  shortLabel: string;
  detail: string;
}

export const DHW_SOLAR_CONTROL_PRESETS: Record<DhwSolarControlMode, DhwSolarControlInfo> = {
  night_hc: {
    id: 'night_hc',
    label: 'Heures Creuses nuit (sans pilotage solaire)',
    shortLabel: 'HC Nuit',
    detail: 'Chauffe la nuit (~8 % solaire, quasi aucune autoconsommation)',
  },
  timer_midday: {
    id: 'timer_midday',
    label: 'Horloge / Domotique (pics solaires 11h–16h)',
    shortLabel: 'Horloge 11h–16h',
    detail: 'Déclenchement en milieu de journée (~72 % synchro PV, idéal CET ou contact sec)',
  },
  solar_router: {
    id: 'solar_router',
    label: 'Routeur solaire sur surplus (batterie thermique)',
    shortLabel: 'Routeur solaire',
    detail: 'Module en continu le surplus PV vers la résistance du cumulus (jusqu’à ~95 % été/mi-saison)',
  },
};

export interface MonthlyPvOptions {
  /** Puissance crête photovoltaïque simulée (kWc, 0 à 15) */
  pvPowerKWp: number;
  /** Orientation / inclinaison de la toiture PV */
  pvOrientation: PvOrientationPreset;
  /** Surcharge optionnelle du productible spécifique annuel (kWh/kWc/an) */
  pvSpecificYieldOverride?: number | null;
  /** Inclure le talon électrique domestique hors CVC (électroménager, éclairage, VMC, cuisson…) */
  includeBaseLoad: boolean;
  /** Consommation annuelle domestique hors CVC (kWh/an, défaut 3200 kWh/an) */
  annualBaseLoadKWh: number;
  /** En mode PAC seule (sans gaz), inclure la conso électrique ECS (ballon thermodynamique ou cumulus) */
  includePacElectricDhw: boolean;
  /** Consommation électrique annuelle ECS en mode Tout-PAC (kWh/an, ex. 900 ballon thermo ou 2200 cumulus) */
  annualPacDhwElecKWh: number;
  /** Mode de pilotage solaire du cumulus / CET (heures creuses, horloge 11h-16h ou routeur solaire) */
  dhwSolarControl: DhwSolarControlMode;
  /** En mode Chaudière gaz, inclure la conso gaz ECS (kWh PCS/an, ex. 2400) */
  includeGasDhw: boolean;
  /** Consommation gaz annuelle ECS en mode Chaudière gaz (kWh PCS/an) */
  annualGasDhwKWh: number;
  /** Mode de pose pour le chiffrage : Auto-installation DIY (Solar Choc / Avel Heol / Wattuneed) ou Pro RGE */
  installMode: PvInstallMode;
  /** Souhaiter un backup total de la maison en cas de coupure réseau (dimensionne l'onduleur sur la pointe max PAC + talon + électroménager) */
  fullHouseBackup: boolean;
  /** Appel de puissance max de l'électroménager simultané en soirée (four, plaques induction, lave-vaisselle…) en kW */
  appliancesPeakKW: number;
  /** Activer la revente rémunérée du surplus PV injecté (false = zéro rémunération / autoconsommation pure) */
  sellSurplusEnabled: boolean;
  /** Tarif de revente du surplus PV injecté (€/kWh, EDF OA ~0.04 €/kWh) */
  surplusFeedInPriceEur: number;
  /** Capacité utile d'une batterie physique optionnelle (kWh : 0, 10, 16, 32) */
  batteryCapacityKWh: number;
  /** Inclure les abonnements fixes (Gaz de Bordeaux + Ilek) et les entretiens réglementaires dans le coût annuel */
  includeFixedCosts: boolean;
  /** Puissance souscrite électricité Ilek (3, 6, 9 ou 12 kVA) en Mode 1 (Chaudière Gaz + Clim) */
  elecPowerKvaGasMode: IlekElecPowerKva;
  /** Puissance souscrite électricité Ilek (3, 6, 9 ou 12 kVA) en Mode 2 (PAC Air-Air + Clim) */
  elecPowerKvaPacMode: IlekElecPowerKva;
  /** Abonnement annuel TTC Gaz de Bordeaux (profil Chauffage B1, Prix repère CRE / ex-TRV) */
  gasSubscriptionAnnualEur: number;
  /** Coût annuel TTC de l'entretien obligatoire de la chaudière gaz (€/an) */
  gasBoilerMaintenanceAnnualEur: number;
  /** Coût TTC d'une visite d'entretien obligatoire PAC Air-Air tous les 2 ans par artisan RGE (€ / 2 ans) */
  pacMaintenanceBiennialEur: number;
  /** Inclure aussi l'entretien PAC/clim RGE (tous les 2 ans) en Mode 1 Gaz+Clim (si clim multi-split ≥ 4 kW) */
  includePacMaintenanceInGasMode: boolean;
}

export const DEFAULT_MONTHLY_PV_OPTIONS: MonthlyPvOptions = {
  pvPowerKWp: 4.5,
  pvOrientation: 'south_30',
  pvSpecificYieldOverride: null,
  includeBaseLoad: true,
  annualBaseLoadKWh: 3200,
  includePacElectricDhw: false,
  annualPacDhwElecKWh: 2200,
  dhwSolarControl: 'solar_router',
  includeGasDhw: false,
  annualGasDhwKWh: 2400,
  installMode: 'diy',
  fullHouseBackup: false,
  appliancesPeakKW: 4.5,
  sellSurplusEnabled: true,
  surplusFeedInPriceEur: 0.04,
  batteryCapacityKWh: 0,
  includeFixedCosts: true,
  elecPowerKvaGasMode: 6,
  elecPowerKvaPacMode: 9,
  gasSubscriptionAnnualEur: GAZ_DE_BORDEAUX_SUBSCRIPTION_ANNUAL_EUR,
  gasBoilerMaintenanceAnnualEur: 160,
  pacMaintenanceBiennialEur: 220,
  includePacMaintenanceInGasMode: false,
};

export interface PvOrientationInfo {
  id: PvOrientationPreset;
  label: string;
  factor: number;
  detail: string;
}

export const PV_ORIENTATION_PRESETS: Record<PvOrientationPreset, PvOrientationInfo> = {
  south_30: {
    id: 'south_30',
    label: 'Plein Sud · 30°',
    factor: 1.0,
    detail: 'Rendement optimal (100 %)',
  },
  se_sw_30: {
    id: 'se_sw_30',
    label: 'Sud-Est / Sud-Ouest · 30°',
    factor: 0.94,
    detail: 'Très bon compromis (94 %)',
  },
  flat_15: {
    id: 'flat_15',
    label: 'Toit plat · 10–15° Sud',
    factor: 0.9,
    detail: 'Légèrement moins productif en hiver (90 %)',
  },
  east_west_30: {
    id: 'east_west_30',
    label: 'Bi-pan Est / Ouest · 30°',
    factor: 0.84,
    detail: 'Courbe étalée matin/soir (84 %)',
  },
};

export interface ModeMonthEnergy {
  /** Consommation gaz chauffage (+ ECS gaz si activé) en kWh PCS */
  gasKWh: number;
  /** Part chauffage seul du gaz (kWh PCS) */
  gasHeatingKWh: number;
  /** Part ECS seul du gaz (kWh PCS) */
  gasDhwKWh: number;
  /** Consommation électrique chauffage (PAC ou auxiliaires chaudière) en kWh */
  heatingElecKWh: number;
  /** Consommation électrique climatisation été 2026 en kWh */
  coolingElecKWh: number;
  /** Consommation électrique talon domestique hors CVC (kWh) */
  baseElecKWh: number;
  /** Consommation électrique ECS ballon (cumulus / CET) en kWh */
  dhwElecKWh: number;
  /** Consommation électrique talon domestique (+ ECS élec en mode PAC si activé) en kWh */
  baseAndDhwElecKWh: number;
  /** Consommation électrique totale du mois (kWh) */
  totalElecKWh: number;
  /** Énergie PV autoconsommée totale (PV direct + routeur ECS + batterie restituée) (kWh) */
  pvSelfConsumedKWh: number;
  /** Part autoconsommée directement en temps réel / routeur ECS, hors batterie (kWh) */
  pvDirectSelfConsumedKWh: number;
  /** Énergie restituée par la batterie domestique (kWh utiles) */
  batteryDischargedKWh: number;
  /** Part de l'ECS électrique couverte gratuitement par le PV (kWh) */
  dhwPvSelfConsumedKWh: number;
  /** Taux d'autonomie électrique totale du mois = (PV direct + Batterie) / Conso élec (%) */
  autonomyPct: number;
  /** Part d'autonomie issue du PV direct seul (%) */
  autonomyDirectPct: number;
  /** Gain d'autonomie apporté par la batterie (%) */
  autonomyBatteryPct: number;
  /** Surplus PV injecté sur le réseau (kWh) */
  pvSurplusKWh: number;
  /** Électricité soutirée (achetée) au réseau (kWh) */
  gridImportKWh: number;
  /** Facture énergie totale du mois SANS PV (élec + gaz) (€) */
  costWithoutPvEur: number;
  /** Facture énergie nette du mois AVEC PV (soutirage + gaz - revente surplus) (€) */
  costWithPvEur: number;
}

export interface ModeMonthPeakPower {
  /** Appel électrique maxi chauffage PAC (pleine charge / relance dégivrage) ou auxiliaires chaudière gaz (kW) */
  heatingOrAuxKW: number;
  /** Appel électrique maxi climatisation lors du pic chaud du mois (kW) */
  coolingKW: number;
  /** Appel électrique ECS ballon (cumulus / CET) en pointe (0 kW si routeur solaire / délesté) (kW) */
  dhwKW: number;
  /** Talon permanent domestique (frigo, congélateur, box, VMC, éclairage) (kW) */
  basePeakKW: number;
  /** Appel max électroménager / cuisson simultanée (four, plaques induction, lave-vaisselle…) (kW) */
  appliancesPeakKW: number;
  /** Appel de puissance électrique total maxi possible du mois (kW) */
  totalKW: number;
  /** Intensité correspondante en 230 V monophasé (A) */
  totalAmps230V: number;
}

export interface MonthlyEnergyRow {
  month: number; // 1..12
  shortLabel: string;
  label: string;
  days: number;
  seasonKind: 'cold_normal' | 'summer_2026';
  /** Température moyenne mensuelle extérieure estimée (°C) */
  avgTempC: number;
  /** Température max mensuelle (renseignée sur l'été 2026) */
  maxTempC: number | null;
  /** DJU chauffage du mois (base 18 corrigée consigne) */
  djuHeating: number;
  /** Besoin thermique net de chauffage du mois (kWh th) */
  heatingNeedKWh: number;
  /** Besoin frigorifique net du mois (kWh froid) */
  coolingNeedKWh: number;
  /** COP effectif PAC chauffage ce mois-ci */
  monthlyCop: number;
  /** EER effectif climatisation ce mois-ci */
  monthlyEer: number;
  /** Production PV du mois pour la puissance configurée (kWh) */
  pvProductionKWh: number;
  /** Mode 1 : Chaudière gaz condensation + Climatisation été 2026 */
  gasPlusClim: ModeMonthEnergy;
  /** Mode 2 : Chauffage PAC Air-Air + Climatisation été 2026 */
  pacPlusClim: ModeMonthEnergy;
  /** Appels de puissance instantanés maxi possibles sur ce mois (kW & A) selon les sources */
  peakPower: {
    /** Température extrême dimensionnante du mois (T_min froid en hiver, T_max canicule en été 2026) */
    extremeTempC: number;
    /** COP instantané à pleine charge Inverter (avec pénalité givrage/dégivrage) */
    pacFullLoadCop: number | null;
    /** EER instantané au pic chaud du mois */
    climPeakEer: number | null;
    gasPlusClim: ModeMonthPeakPower;
    pacPlusClim: ModeMonthPeakPower;
  };
}

export interface ModeAnnualSummary {
  totalGasKWh: number;
  gasHeatingKWh: number;
  gasDhwKWh: number;
  heatingElecKWh: number;
  coolingElecKWh: number;
  baseElecKWh: number;
  dhwElecKWh: number;
  baseAndDhwElecKWh: number;
  totalElecKWh: number;
  pvSelfConsumedKWh: number;
  /** Part annuelle autoconsommée directement hors batterie (kWh) */
  pvDirectSelfConsumedKWh: number;
  /** Énergie annuelle restituée par la batterie (kWh) */
  batteryDischargedKWh: number;
  /** Part annuelle de l'ECS électrique couverte par le PV (kWh) */
  dhwPvSelfConsumedKWh: number;
  /** Taux de couverture solaire de l'ECS électrique (%) */
  dhwSolarCoveragePct: number;
  pvSurplusKWh: number;
  gridImportKWh: number;
  /** Taux d'autoconsommation = autoconso / prod PV (%) */
  selfConsumptionRatePct: number;
  /** Taux d'autoproduction / autonomie totale = autoconso / conso élec (%) */
  selfProductionRatePct: number;
  /** Part d'autonomie annuelle issue du PV direct seul (%) */
  directAutonomyPct: number;
  /** Gain d'autonomie annuel apporté par la batterie (%) */
  batteryAutonomyPct: number;
  /** Taux de couverture de la clim d'été par le PV (%) */
  summerClimCoveragePct: number;
  /** Facture annuelle globale SANS PV (énergie + abonnements & entretiens si activés) (€) */
  costWithoutPvEur: number;
  /** Facture annuelle globale AVEC PV (énergie nette + abonnements & entretiens si activés) (€) */
  costWithPvEur: number;
  /** Part énergie seule SANS PV (hors abonnements et entretiens) (€) */
  energyCostWithoutPvEur: number;
  /** Part énergie seule AVEC PV (hors abonnements et entretiens) (€) */
  energyCostWithPvEur: number;
  annualPvSavingsEur: number;
  /** Facture gaz annuelle totale (€) = gasHeatingCostEur + gasDhwCostEur */
  gasCostEur: number;
  /** Facture gaz chauffage seul (€) */
  gasHeatingCostEur: number;
  /** Facture gaz ECS seul (€) */
  gasDhwCostEur: number;
  /** Facture électricité brute avant PV (€) = totalElecKWh * elecPrice */
  elecGrossCostWithoutPvEur: number;
  /** Facture électricité soutirée réseau après PV (€) = gridImportKWh * elecPrice */
  elecGridImportCostEur: number;
  /** Économie générée par l'autoconsommation PV totale (€) */
  pvSelfConsumptionSavingsEur: number;
  /** Économie générée par le PV direct seul (€) */
  pvDirectSavingsEur: number;
  /** Économie générée par la batterie (€) */
  batterySavingsEur: number;
  /** Recette de revente du surplus PV injecté (€) */
  surplusRevenueEur: number;
  /** Abonnement annuel TTC électricité Ilek (€/an) */
  elecSubscriptionAnnualEur: number;
  /** Puissance souscrite retenue pour ce mode (kVA) */
  elecPowerKva: IlekElecPowerKva;
  /** Abonnement annuel TTC gaz (Gaz de Bordeaux B1 Chauffage, 0 en mode PAC) (€/an) */
  gasSubscriptionAnnualEur: number;
  /** Entretien annuel obligatoire chaudière gaz (0 en mode PAC) (€/an) */
  boilerMaintenanceAnnualEur: number;
  /** Entretien obligatoire PAC Air-Air RGE lissé par an (coût visite / 2 ans) (€/an) */
  pacMaintenanceAnnualEur: number;
  /** Total annuel des abonnements fixes + entretiens réglementaires (€/an) */
  totalFixedAndMaintenanceAnnualEur: number;
  /** CO2 annuel sans PV (kgCO2e) */
  co2WithoutPvKg: number;
  /** CO2 annuel avec PV (kgCO2e) */
  co2WithPvKg: number;
}

export interface DeyeInverterSpec {
  model: string;
  acPowerKW: number;
  maxPvKWp: number;
  phase: 'Monophasé' | 'Triphasé';
  mpptCount: number;
  maxBatteryAmp: number;
  /** Prix public constaté TTC sur distributeurs DIY FR (Solar Choc / Wattuneed / Avel Heol) */
  priceEur: number;
  enedisNote: string;
}

export interface PvCostBreakdown {
  pvPowerKWp: number;
  batteryKWh: number;
  installMode: PvInstallMode;
  fullHouseBackup: boolean;
  panelCount: number;
  panelUnitW: number;
  panelsEur: number;
  mountingEur: number;
  inverter: DeyeInverterSpec;
  inverterEur: number;
  dcAcRatio: number;
  batteryLabel: string;
  batteryEur: number;
  electricalProtectionsEur: number;
  backupSwitchEur: number;
  solarRouterEur: number;
  consuelAndShippingEur: number;
  proLaborMarginEur: number;
  totalEur: number;
  eurPerWp: number;
}

export interface ScenarioInverterAdvice {
  scenarioLabel: string;
  estimatedPeakLoadKW: number;
  /** Puissance requise sur sortie LOAD en mode backup total (pointe PAC/Clim + talon/électroménager + 15 % marge) */
  backupRequiredKW: number;
  /** Détail lisible des postes composant la pointe */
  peakBreakdownLabel: string;
  /** Avertissement éventuel lié au mode backup (ex. absence de batterie ou courant de décharge) */
  backupWarning: string | null;
  forSelectedPv: {
    inverter: DeyeInverterSpec;
    dcAcRatio: number;
    reason: string;
  };
  forOptimalPv: {
    pvKWp: number;
    inverter: DeyeInverterSpec;
    dcAcRatio: number;
  };
}

export interface PvSizingPoint {
  pvPowerKWp: number;
  annualPvProductionKWh: number;
  costBreakdown: PvCostBreakdown;
  gasPlusClim: {
    selfConsumedKWh: number;
    directSelfConsumedKWh: number;
    batteryDischargedKWh: number;
    surplusKWh: number;
    selfConsumptionPct: number;
    selfProductionPct: number;
    annualSavingsEur: number;
    estimatedCostEur: number;
    paybackYears: number;
  };
  pacPlusClim: {
    selfConsumedKWh: number;
    directSelfConsumedKWh: number;
    batteryDischargedKWh: number;
    surplusKWh: number;
    selfConsumptionPct: number;
    selfProductionPct: number;
    annualSavingsEur: number;
    estimatedCostEur: number;
    paybackYears: number;
  };
}

export interface MonthlyPvAnalysis {
  /** Rapport thermique forcé avec climatisation active + été 2026 */
  summer2026Report: ScenarioThermalReport;
  summerSourceLabel: string;
  options: MonthlyPvOptions;
  /** Tarifs unitaires et rendements effectivement appliqués pour calculer les factures (€/kWh) */
  tariffs: {
    elecPriceEurPerKWh: number;
    gasPriceEurPerKWh: number;
    feedInPriceEurPerKWh: number;
    sellSurplusEnabled: boolean;
    boilerEfficiency: number;
    scop: number;
    seer: number;
  };
  /** Productible PV spécifique retenu (kWh/kWc/an, orientation incluse) */
  effectivePvYieldKWhPerKWp: number;
  /** Productible plein Sud de référence pour la zone (kWh/kWc/an) */
  referenceSouthYieldKWhPerKWp: number;
  annualPvProductionKWh: number;
  /** 12 mois de Janvier à Décembre */
  months: MonthlyEnergyRow[];
  gasPlusClimAnnual: ModeAnnualSummary;
  pacPlusClimAnnual: ModeAnnualSummary;
  /** Chiffrage détaillé par poste pour la puissance PV & batterie courantes */
  selectedCostBreakdown: PvCostBreakdown | null;
  /** Courbe de sensibilité pour dimensionner la puissance PV (1.5 à 9 kWc) */
  sizingSweep: PvSizingPoint[];
  /** Préconisation détaillée d'onduleur hybride Deye pour chaque scénario */
  inverterAdvice: {
    gasPlusClim: ScenarioInverterAdvice;
    pacPlusClim: ScenarioInverterAdvice;
  };
  /** Puissance crête conseillée (kWc) pour chaque mode */
  recommendedPvKWp: {
    gasPlusClim: { optimalKWp: number; comfortKWp: number; rationale: string };
    pacPlusClim: { optimalKWp: number; comfortKWp: number; rationale: string };
  };
}

const MONTH_META = [
  { month: 1, short: 'Jan', label: 'Janvier', days: 31 },
  { month: 2, short: 'Fév', label: 'Février', days: 28 },
  { month: 3, short: 'Mar', label: 'Mars', days: 31 },
  { month: 4, short: 'Avr', label: 'Avril', days: 30 },
  { month: 5, short: 'Mai', label: 'Mai', days: 31 },
  { month: 6, short: 'Juin', label: 'Juin', days: 30 },
  { month: 7, short: 'Juil', label: 'Juillet', days: 31 },
  { month: 8, short: 'Août', label: 'Août', days: 31 },
  { month: 9, short: 'Sep', label: 'Septembre', days: 30 },
  { month: 10, short: 'Oct', label: 'Octobre', days: 31 },
  { month: 11, short: 'Nov', label: 'Novembre', days: 30 },
  { month: 12, short: 'Déc', label: 'Décembre', days: 31 },
] as const;

/**
 * Répartition mensuelle des DJU de chauffage sur la période froide (Oct–Mai)
 * (normales Météo-France 1991–2020 ; Juin–Septembre à 0 car pilotés par l'été 2026).
 * Somme exacte = 1.000 sur chaque profil.
 */
const COLD_DJU_SHARES: Record<'H1' | 'H2' | 'H3', number[]> = {
  // Continental / Est / Nord-Est (H1a, H1b, H1c)
  H1: [0.193, 0.161, 0.128, 0.085, 0.036, 0, 0, 0, 0, 0.075, 0.139, 0.183],
  // Océanique / Sud-Ouest / Centre-Ouest (H2a, H2b, H2c, H2d)
  H2: [0.193, 0.165, 0.127, 0.08, 0.028, 0, 0, 0, 0, 0.065, 0.146, 0.196],
  // Méditerranéen (H3)
  H3: [0.22, 0.175, 0.125, 0.065, 0.01, 0, 0, 0, 0, 0.045, 0.145, 0.215],
};

/**
 * Poids mensuels d'irradiation solaire en période de chauffe (Oct–Mai)
 * pour répartir les apports solaires gratuits hivernaux (plus forts au printemps/automne).
 */
const WINTER_SOLAR_WEIGHTS = [
  0.075, 0.105, 0.165, 0.195, 0.19, 0, 0, 0, 0, 0.125, 0.08, 0.065,
];

/**
 * Répartition mensuelle standard PVGIS France (toiture inclinée ~30° Sud).
 * Somme exacte = 1.000.
 */
const PV_MONTHLY_SHARES_SOUTH = [
  0.038, 0.054, 0.087, 0.104, 0.118, 0.125, 0.132, 0.119, 0.092, 0.062, 0.038, 0.031,
];

/**
 * Légère saisonnalité du talon domestique (éclairage, appareils, cuisson légèrement plus hauts en hiver).
 * Somme exacte = 1.000.
 */
const BASELOAD_MONTHLY_SHARES = [
  0.096, 0.086, 0.086, 0.079, 0.077, 0.073, 0.074, 0.074, 0.077, 0.086, 0.093, 0.099,
];

/**
 * Saisonnalité réelle de l'ECS (eau froide réseau ~9–10 °C en hiver vs ~17–19 °C en été).
 * Somme exacte = 1.000.
 */
const DHW_MONTHLY_SHARES = [
  0.098, 0.088, 0.091, 0.083, 0.079, 0.071, 0.07, 0.07, 0.074, 0.085, 0.092, 0.099,
];

/**
 * Productible PVGIS indicatif plein Sud 30° (kWh/kWc/an) selon la zone climatique et le département.
 */
export function getReferencePvSouthYield(zone: string, departmentCode?: string): number {
  const dept = (departmentCode ?? '').trim();
  if (dept === '33' || dept === '40' || dept === '64' || dept === '47') return 1280; // Aquitaine / Bordeaux
  if (dept === '31' || dept === '32' || dept === '82' || dept === '81') return 1320; // Occitanie Ouest
  if (dept === '13' || dept === '83' || dept === '06' || dept === '34' || dept === '66') return 1480;
  if (dept === '69' || dept === '38' || dept === '26' || dept === '07') return 1230;
  if (dept === '44' || dept === '35' || dept === '29' || dept === '56') return 1140;
  if (dept === '75' || dept === '92' || dept === '78' || dept === '59' || dept === '62') return 1050;

  if (zone.startsWith('H3')) return 1450;
  if (zone === 'H2d') return 1350;
  if (zone === 'H2c') return 1280;
  if (zone === 'H1c') return 1210;
  if (zone === 'H2b') return 1180;
  if (zone === 'H2a') return 1130;
  return 1070; // H1a / H1b
}

/**
 * Catalogue de référence d'onduleurs hybrides 48V Deye (prix publics TTC constatés en France
 * sur distributeurs DIY : Solar Choc, Avel Heol, Wattuneed).
 */
export const DEYE_HYBRID_INVERTERS: DeyeInverterSpec[] = [
  {
    model: 'Deye SUN-3.6K-SG04LP1-EU',
    acPowerKW: 3.6,
    maxPvKWp: 4.68,
    phase: 'Monophasé',
    mpptCount: 2,
    maxBatteryAmp: 90,
    priceEur: 820,
    enedisNote: 'Monophasé standard (< 6 kVA Enedis).',
  },
  {
    model: 'Deye SUN-5K-SG04LP1-EU',
    acPowerKW: 5.0,
    maxPvKWp: 6.5,
    phase: 'Monophasé',
    mpptCount: 2,
    maxBatteryAmp: 120,
    priceEur: 920,
    enedisNote: 'Monophasé standard (< 6 kVA Enedis), 2 MPPT.',
  },
  {
    model: 'Deye SUN-6K-SG06LP1-EU',
    acPowerKW: 6.0,
    maxPvKWp: 7.8,
    phase: 'Monophasé',
    mpptCount: 2,
    maxBatteryAmp: 135,
    priceEur: 990,
    enedisNote: 'Plafond injection monophasé 6 kVA Enedis — meilleur rapport prix/puissance.',
  },
  {
    model: 'Deye SUN-8K-SG06LP1-EU-BM3',
    acPowerKW: 8.0,
    maxPvKWp: 10.4,
    phase: 'Monophasé',
    mpptCount: 3,
    maxBatteryAmp: 190,
    priceEur: 1399,
    enedisNote:
      'Monophasé 8 kW (3 MPPT) : injection Enedis bridée à 6 kVA (ou 0 W), pleine puissance 8 kW en backup LOAD & charge batterie.',
  },
  {
    model: 'Deye SUN-10K-SG02LP1-EU-AM3',
    acPowerKW: 10.0,
    maxPvKWp: 15.0,
    phase: 'Monophasé',
    mpptCount: 3,
    maxBatteryAmp: 220,
    priceEur: 1590,
    enedisNote:
      'Monophasé 10 kW (3 MPPT) : injection Enedis bridée à 6 kVA (ou 0 W), 10 kW dispo sur sortie LOAD / backup total maison.',
  },
  {
    model: 'Deye SUN-12K-SG02LP1-EU-AM3-P',
    acPowerKW: 12.0,
    maxPvKWp: 18.0,
    phase: 'Monophasé',
    mpptCount: 3,
    maxBatteryAmp: 250,
    priceEur: 1689,
    enedisNote:
      'Monophasé 12 kW (3 MPPT, 250 A bat.) : injection Enedis bridée à 6 kVA (ou 0 W), encaisse PAC + cuisson en backup total maison.',
  },
];

/**
 * Préconise l'onduleur hybride Deye adapté à la puissance PV (ratio DC/AC optimal ~1,0–1,25),
 * à la puissance de pointe maison / décharge batterie et, en option, au backup total en cas de coupure réseau.
 */
export function selectRecommendedDeyeInverter(
  pvPowerKWp: number,
  peakHouseLoadKW = 0,
  batteryKWh = 0,
  fullHouseBackup = false
): { inverter: DeyeInverterSpec; dcAcRatio: number; reason: string } {
  const effectivePv = Math.max(1.5, pvPowerKWp);
  // 1) Dimensionnement champ PV : respecter maxPvKWp et garder DC/AC <= 1.25
  const minAcForPv = effectivePv / 1.25;
  // 2) Dimensionnement pointe/backup :
  //    - En backup total coupure réseau : l'onduleur doit encaisser 100 % des appels max (PAC + talon + cuisson/électroménager) × 1,10 de marge
  //    - Sans backup total mais avec batterie : éviter le bridage en décharge courante (~65 % pointe max, plafonné à 6 kW en mono)
  const minAcForBackup = fullHouseBackup ? peakHouseLoadKW * 1.1 : 0;
  const minAcForBat = !fullHouseBackup && batteryKWh > 0 ? Math.min(6.0, peakHouseLoadKW * 0.65) : 0;
  const requiredAc = Math.max(minAcForPv, minAcForBackup, minAcForBat);

  const chosen =
    DEYE_HYBRID_INVERTERS.find((inv) => {
      const batContKW = (inv.maxBatteryAmp * 51.2 * 0.95) / 1000;
      const meetsAc = inv.acPowerKW >= requiredAc - 0.05;
      const meetsPv = effectivePv <= inv.maxPvKWp + 0.05;
      const meetsBackupBat = !fullHouseBackup || batContKW >= peakHouseLoadKW - 0.1;
      return meetsAc && meetsPv && meetsBackupBat;
    }) ?? DEYE_HYBRID_INVERTERS[DEYE_HYBRID_INVERTERS.length - 1];

  const dcAcRatio = Math.round((effectivePv / chosen.acPowerKW) * 100) / 100;
  const batContKW = Math.round(((chosen.maxBatteryAmp * 51.2 * 0.95) / 1000) * 10) / 10;

  let reason: string;
  if (fullHouseBackup && minAcForBackup > minAcForPv + 0.15) {
    reason = `Backup total maison : dimensionné pour encaisser le pire cas (${peakHouseLoadKW.toFixed(
      1
    )} kW + 10 % marge = ${(peakHouseLoadKW * 1.1).toFixed(
      1
    )} kW) sur sortie LOAD et jusqu’à ${batContKW.toFixed(1)} kW sur batterie (${
      chosen.maxBatteryAmp
    } A) ; ratio DC/AC ${dcAcRatio.toFixed(2)}.`;
  } else if (fullHouseBackup) {
    reason = `Compatible Backup total (pointe ${peakHouseLoadKW.toFixed(
      1
    )} kW couverte par sortie LOAD ${chosen.acPowerKW} kW et ${batContKW.toFixed(
      1
    )} kW batterie) · ratio DC/AC ${dcAcRatio.toFixed(2)}.`;
  } else if (minAcForBat > minAcForPv + 0.3 && batteryKWh > 0) {
    reason = `Calibré sur la pointe maison/batterie (~${peakHouseLoadKW.toFixed(
      1
    )} kW) afin d’éviter tout bridage en décharge (${chosen.maxBatteryAmp} A) ; ratio DC/AC ${dcAcRatio.toFixed(
      2
    )}.`;
  } else {
    reason = `Ratio DC/AC optimal (${dcAcRatio.toFixed(2)}, max PV ${chosen.maxPvKWp} kWc) · ${
      chosen.enedisNote
    }`;
  }

  return { inverter: chosen, dcAcRatio, reason };
}

/**
 * Chiffrage détaillé par poste TTC basé sur les tarifs réels des distributeurs français
 * en auto-installation DIY (Solar Choc, Avel Heol, Wattuneed) avec matériel qualité + Deye,
 * ou majoration main-d'œuvre/garanties si mode Clé en main Pro RGE.
 */
export function computePvCostBreakdown(params: {
  pvPowerKWp: number;
  batteryKWh: number;
  installMode: PvInstallMode;
  includeSolarRouter: boolean;
  peakHouseLoadKW?: number;
  fullHouseBackup?: boolean;
}): PvCostBreakdown {
  const {
    pvPowerKWp,
    batteryKWh,
    installMode,
    includeSolarRouter,
    peakHouseLoadKW = 0,
    fullHouseBackup = false,
  } = params;
  const panelUnitW = 500; // Panneau 500 Wc bifacial TOPCon (DMEGC / DualSun / Longi)
  const panelCount = pvPowerKWp > 0 ? Math.max(1, Math.round((pvPowerKWp * 1000) / panelUnitW)) : 0;
  // Prix constaté France DIY : ~105 € TTC / panneau 500 Wc bifacial qualité (89–129 € sur Solar Choc)
  const panelsEur = panelCount * 105;
  // Fixation toiture qualité (K2 Systems / ESDEC : rails alu + crochets inox + brides ≈ 52 € / panneau)
  const mountingEur = panelCount * 52;

  const { inverter, dcAcRatio } = selectRecommendedDeyeInverter(
    pvPowerKWp,
    peakHouseLoadKW,
    batteryKWh,
    fullHouseBackup
  );
  const inverterEur = pvPowerKWp > 0 ? inverter.priceEur : 0;

  // Batteries LFP 48V (51,2V) tarifs DIY France (Deye SE-G5.1 / SE-F16-C, Felicity, Pylontech, EVE)
  let batteryLabel = 'Aucune';
  let batteryEur = 0;
  if (batteryKWh > 0) {
    if (batteryKWh <= 10) {
      batteryLabel = 'LFP 48V 10 kWh (2×Deye SE-G5.1 / Felicity)';
      batteryEur = 1750;
    } else if (batteryKWh <= 16) {
      batteryLabel = 'LFP 48V 16 kWh (Deye SE-F16-C / Felicity / EVE)';
      batteryEur = 2250;
    } else {
      batteryLabel = 'LFP 48V 32 kWh (2×16 kWh Deye / EVE en //)';
      batteryEur = 4450;
    }
  }

  // Coffrets AC/DC précâblés + parafoudres + câbles 6 mm² + MC4 + terre + sectionneur/câbles 50 mm² batterie
  const baseElecProt =
    pvPowerKWp <= 0 ? 0 : pvPowerKWp <= 4.5 ? 320 : pvPowerKWp <= 6.5 ? 380 : 460;
  const batProt = batteryKWh > 0 ? (batteryKWh >= 32 ? 240 : 180) : 0;
  const electricalProtectionsEur = baseElecProt + batProt;

  // Inverseur de source manuel 63 A + câblage sortie LOAD secourue si backup total maison
  const backupSwitchEur = pvPowerKWp > 0 && fullHouseBackup ? 150 : 0;

  // Routeur solaire ECS optionnel (F1ATB / MSunPV / Arsun)
  const solarRouterEur = pvPowerKWp > 0 && includeSolarRouter ? 220 : 0;

  // Consuel bleu (~230 €) + frais de port transporteur palette (130 à 190 €)
  const shippingEur = pvPowerKWp <= 0 ? 0 : batteryKWh >= 16 ? 180 : pvPowerKWp >= 6 ? 150 : 130;
  const consuelEur = pvPowerKWp <= 0 ? 0 : 230;
  const consuelAndShippingEur = consuelEur + shippingEur;

  // Pose Pro RGE optionnelle (main-d'œuvre couvreur/électricien + décennale + démarches)
  const proLaborMarginEur =
    installMode === 'pro_rge' && pvPowerKWp > 0
      ? Math.round(1800 + pvPowerKWp * 520 + (batteryKWh > 0 ? 750 : 0))
      : 0;

  const totalEur =
    panelsEur +
    mountingEur +
    inverterEur +
    batteryEur +
    electricalProtectionsEur +
    backupSwitchEur +
    solarRouterEur +
    consuelAndShippingEur +
    proLaborMarginEur;

  const eurPerWp = pvPowerKWp > 0 ? totalEur / (pvPowerKWp * 1000) : 0;

  return {
    pvPowerKWp,
    batteryKWh,
    installMode,
    fullHouseBackup,
    panelCount,
    panelUnitW,
    panelsEur,
    mountingEur,
    inverter,
    inverterEur,
    dcAcRatio,
    batteryLabel,
    batteryEur,
    electricalProtectionsEur,
    backupSwitchEur,
    solarRouterEur,
    consuelAndShippingEur,
    proLaborMarginEur,
    totalEur,
    eurPerWp,
  };
}

/**
 * Autoconsommation mensuelle réaliste combinant :
 * - une fraction diurne synchronisable par usage (clim 78 %, talon 38 %, chauffage PAC 34 %),
 * - le mode de pilotage solaire de l'ECS (HC Nuit ~8 %, Horloge 11h–16h ~72 %, Routeur solaire sur surplus),
 * - une loi smooth-min traduisant la variabilité météo jour/jour,
 * - une batterie physique optionnelle (rendement AR 90 %, profondeur utile 85 %).
 */
function computeMonthlySelfConsumption(params: {
  pvKWh: number;
  heatingElecKWh: number;
  coolingElecKWh: number;
  baseElecKWh: number;
  dhwElecKWh: number;
  dhwSolarControl: DhwSolarControlMode;
  days: number;
  batteryKWh: number;
  orientation: PvOrientationPreset;
}): {
  selfConsumedKWh: number;
  directSelfConsumedKWh: number;
  batteryDischargedKWh: number;
  dhwSelfConsumedKWh: number;
  surplusKWh: number;
  gridImportKWh: number;
} {
  const {
    pvKWh,
    heatingElecKWh,
    coolingElecKWh,
    baseElecKWh,
    dhwElecKWh,
    dhwSolarControl,
    days,
    batteryKWh,
    orientation,
  } = params;
  const totalElecKWh = heatingElecKWh + coolingElecKWh + baseElecKWh + dhwElecKWh;
  if (pvKWh <= 0 || totalElecKWh <= 0) {
    return {
      selfConsumedKWh: 0,
      directSelfConsumedKWh: 0,
      batteryDischargedKWh: 0,
      dhwSelfConsumedKWh: 0,
      surplusKWh: Math.max(0, pvKWh),
      gridImportKWh: Math.max(0, totalElecKWh),
    };
  }

  // En bi-pan Est/Ouest, la courbe solaire est plus large matin & soir → +4 pts de coïncidence domestique/PAC
  const ewBonus = orientation === 'east_west_30' ? 0.04 : 0;

  const nonDhwDaytimeDemandKWh =
    coolingElecKWh * 0.78 +
    heatingElecKWh * (0.34 + ewBonus) +
    baseElecKWh * (0.38 + ewBonus);

  const smoothMin = (a: number, b: number, k: number) =>
    a > 0 && b > 0 ? (a * b) / Math.pow(Math.pow(a, k) + Math.pow(b, k), 1 / k) : 0;

  let directAutoKWh = 0;
  let dhwSelfConsumedKWh = 0;

  if (dhwElecKWh > 0 && dhwSolarControl === 'solar_router') {
    // 1) Autoconsommation directe des usages hors ECS (clim, PAC, talon)
    const nonDhwTotal = heatingElecKWh + coolingElecKWh + baseElecKWh;
    const nonDhwAuto = Math.min(
      smoothMin(pvKWh, nonDhwDaytimeDemandKWh, 2.2),
      pvKWh,
      nonDhwTotal
    );
    // 2) Le routeur solaire dérive le surplus PV vers la résistance du ballon (batterie thermique)
    // Loi smooth-min haute (k = 4.5) : ~86 % si surplus = besoin, jusqu'à ~95 % au printemps/été
    const surplusForRouter = Math.max(0, pvKWh - nonDhwAuto);
    dhwSelfConsumedKWh = Math.min(
      smoothMin(surplusForRouter, dhwElecKWh, 4.5),
      surplusForRouter,
      dhwElecKWh
    );
    directAutoKWh = Math.min(nonDhwAuto + dhwSelfConsumedKWh, pvKWh, totalElecKWh);
  } else {
    // Mode Horloge 11h–16h (0.72) ou Heures Creuses Nuit (0.08)
    const dhwCoincidence = dhwSolarControl === 'timer_midday' ? 0.72 : 0.08;
    const dhwDaytime = dhwElecKWh * dhwCoincidence;
    const totalDaytime = nonDhwDaytimeDemandKWh + dhwDaytime;
    directAutoKWh = Math.min(smoothMin(pvKWh, totalDaytime, 2.2), pvKWh, totalElecKWh);
    dhwSelfConsumedKWh =
      totalDaytime > 0 && dhwDaytime > 0
        ? Math.min(dhwElecKWh, directAutoKWh * (dhwDaytime / totalDaytime))
        : 0;
  }

  let selfConsumedKWh = directAutoKWh;
  let batteryDischargedKWh = 0;

  if (batteryKWh > 0) {
    const dailySurplus = Math.max(0, (pvKWh - selfConsumedKWh) / days);
    const dailyUncoveredDemand = Math.max(0, (totalElecKWh - selfConsumedKWh) / days);
    const dailyUsableBat = batteryKWh * 0.85;
    // Rendement aller-retour batterie 90 % + lissage smooth-min réaliste :
    // reflète la variabilité jour ensoleillé / jour couvert et le report inter-jours sur 16–32 kWh
    const dailyBatChargeable = smoothMin(dailyUsableBat, dailySurplus * 0.9, 2.5);
    const dailyBatDeliver = Math.min(
      dailySurplus * 0.9,
      dailyUncoveredDemand,
      smoothMin(dailyBatChargeable, dailyUncoveredDemand, 3.2)
    );
    const monthlyBatDeliver = dailyBatDeliver * days;
    const nextSelf = Math.min(totalElecKWh, selfConsumedKWh + monthlyBatDeliver);
    batteryDischargedKWh = Math.max(0, nextSelf - selfConsumedKWh);
    selfConsumedKWh = nextSelf;
  }

  // L'énergie soutirée pour charger la batterie (pertes 10 %) vient du surplus PV
  const pvConsumedTotal = Math.min(pvKWh, directAutoKWh + batteryDischargedKWh / 0.9);
  const surplusKWh = Math.max(0, pvKWh - pvConsumedTotal);
  const gridImportKWh = Math.max(0, totalElecKWh - selfConsumedKWh);

  return {
    selfConsumedKWh,
    directSelfConsumedKWh: directAutoKWh,
    batteryDischargedKWh,
    dhwSelfConsumedKWh,
    surplusKWh,
    gridImportKWh,
  };
}

/**
 * Calcule le bilan mensuel complet (Janvier → Décembre) comparant :
 * - Mode 1 : Chaudière gaz condensation + Climatisation (Été 2026)
 * - Mode 2 : Chauffage PAC Air-Air + Climatisation (Été 2026)
 * ainsi que la production photovoltaïque, l'autoconsommation et le dimensionnement PV optimal.
 */
export function computeMonthlyEnergyPvAnalysis(
  scenario: HouseScenario,
  customMaterials: MaterialDef[] = [],
  partialOptions: Partial<MonthlyPvOptions> = {}
): MonthlyPvAnalysis {
  const options: MonthlyPvOptions = {
    ...DEFAULT_MONTHLY_PV_OPTIONS,
    ...partialOptions,
    pvPowerKWp: Math.max(0, Math.min(20, partialOptions.pvPowerKWp ?? DEFAULT_MONTHLY_PV_OPTIONS.pvPowerKWp)),
    annualBaseLoadKWh: Math.max(
      0,
      partialOptions.annualBaseLoadKWh ?? DEFAULT_MONTHLY_PV_OPTIONS.annualBaseLoadKWh
    ),
    annualPacDhwElecKWh: Math.max(
      0,
      partialOptions.annualPacDhwElecKWh ?? DEFAULT_MONTHLY_PV_OPTIONS.annualPacDhwElecKWh
    ),
    annualGasDhwKWh: Math.max(
      0,
      partialOptions.annualGasDhwKWh ?? DEFAULT_MONTHLY_PV_OPTIONS.annualGasDhwKWh
    ),
    batteryCapacityKWh: Math.max(
      0,
      partialOptions.batteryCapacityKWh ?? DEFAULT_MONTHLY_PV_OPTIONS.batteryCapacityKWh
    ),
    appliancesPeakKW: Math.max(
      0,
      Math.min(12, partialOptions.appliancesPeakKW ?? DEFAULT_MONTHLY_PV_OPTIONS.appliancesPeakKW)
    ),
    gasSubscriptionAnnualEur: Math.max(
      0,
      partialOptions.gasSubscriptionAnnualEur ?? DEFAULT_MONTHLY_PV_OPTIONS.gasSubscriptionAnnualEur
    ),
    gasBoilerMaintenanceAnnualEur: Math.max(
      0,
      partialOptions.gasBoilerMaintenanceAnnualEur ??
        DEFAULT_MONTHLY_PV_OPTIONS.gasBoilerMaintenanceAnnualEur
    ),
    pacMaintenanceBiennialEur: Math.max(
      0,
      partialOptions.pacMaintenanceBiennialEur ??
        DEFAULT_MONTHLY_PV_OPTIONS.pacMaintenanceBiennialEur
    ),
  };

  // Frais fixes annuels (abonnements Ilek + Gaz de Bordeaux et entretiens réglementaires)
  const gasElecSubAnnual = options.includeFixedCosts
    ? ILEK_ELEC_SUBSCRIPTION_PRESETS[options.elecPowerKvaGasMode].annualEur
    : 0;
  const pacElecSubAnnual = options.includeFixedCosts
    ? ILEK_ELEC_SUBSCRIPTION_PRESETS[options.elecPowerKvaPacMode].annualEur
    : 0;
  const gasSubAnnual = options.includeFixedCosts ? options.gasSubscriptionAnnualEur : 0;
  const boilerMaintAnnual = options.includeFixedCosts ? options.gasBoilerMaintenanceAnnualEur : 0;
  const pacMaintAnnual = options.includeFixedCosts ? options.pacMaintenanceBiennialEur / 2 : 0;
  const gasModePacMaintAnnual =
    options.includeFixedCosts && options.includePacMaintenanceInGasMode ? pacMaintAnnual : 0;

  const gasFixedTotalAnnual =
    gasElecSubAnnual + gasSubAnnual + boilerMaintAnnual + gasModePacMaintAnnual;
  const pacFixedTotalAnnual = pacElecSubAnnual + pacMaintAnnual;

  // 1. Force un calcul cohérent avec climatisation active et météo Été 2026 (ou CSV personnalisé s'il existe)
  const useCustomCsv =
    scenario.heatPump.summerProfile === 'custom_csv' &&
    Array.isArray(scenario.heatPump.customSummerDays) &&
    scenario.heatPump.customSummerDays.length > 0;

  const evalScenario: HouseScenario = {
    ...scenario,
    heatPump: {
      ...scenario.heatPump,
      coolingEnabled: true,
      summerProfile: useCustomCsv ? 'custom_csv' : 'bordeaux_2026',
    },
  };
  const summer2026Report = computeScenarioReport(evalScenario, customMaterials);

  // Paramètres énergétiques du scénario
  const scop = Math.max(1.5, scenario.heatPump.scop || 4.0);
  const seer = Math.max(2.0, scenario.heatPump.seer ?? 6.5);
  const etaBoiler = Math.max(0.6, Math.min(1.05, scenario.heatPump.boilerEfficiency ?? 0.93));
  const elecPrice = Math.max(0, scenario.heatPump.electricityPriceEur ?? 0.25);
  const gasPrice = Math.max(0, scenario.heatPump.gasPriceEur ?? 0.12);
  const feedInPrice = options.sellSurplusEnabled ? Math.max(0, options.surplusFeedInPriceEur) : 0;

  // 2. Répartition de la période froide (normales mensuelles DJU de la zone)
  const macroZone: 'H1' | 'H2' | 'H3' = scenario.climate.zone.startsWith('H3')
    ? 'H3'
    : scenario.climate.zone.startsWith('H1')
      ? 'H1'
      : 'H2';
  const djuShares = COLD_DJU_SHARES[macroZone];

  const effectiveDju = Math.max(
    100,
    scenario.climate.dju + (scenario.climate.tIndoor - 19) * 210
  );
  const grossAnnualLossKWh = (summer2026Report.totalH_WK * effectiveDju * 24) / 1000;
  const targetAnnualHeatingNeedKWh = summer2026Report.annualHeatingNeedKWh;
  const annualSolarGainsKWh = summer2026Report.annualSolarGainsKWh;

  // Besoins bruts par mois (Oct-Mai) diminués des apports internes (10 %) et solaires mensuels
  const rawMonthlyHeatNeeds = MONTH_META.map((_, idx) => {
    const share = djuShares[idx];
    if (share <= 0) return 0;
    const grossM = grossAnnualLossKWh * share;
    const netAfterInternal = grossM * 0.9;
    const solarM = annualSolarGainsKWh * WINTER_SOLAR_WEIGHTS[idx];
    // Plafonne les apports solaires utiles à 85 % des pertes du mois (évite les besoins négatifs en mai)
    return Math.max(0, netAfterInternal - Math.min(netAfterInternal * 0.85, solarM));
  });

  const rawHeatSum = rawMonthlyHeatNeeds.reduce((a, b) => a + b, 0);
  const heatNorm = rawHeatSum > 0 ? targetAnnualHeatingNeedKWh / rawHeatSum : 0;
  const monthlyHeatNeeds = rawMonthlyHeatNeeds.map((v) => v * heatNorm);

  // Températures moyennes mensuelles extérieures :
  // - Été (Juin–Sep) : directement issues de la série Été 2026
  // - Période froide (Oct–Mai) : reconstruites depuis les DJU base 18 °C mensuels
  const summerByMonth = new Map(
    summer2026Report.cooling.monthlyBreakdown.map((m) => [m.month, m])
  );

  const avgTempsC = MONTH_META.map((meta, idx) => {
    const s = summerByMonth.get(meta.month);
    if (s) return s.avgTempC;
    const djuBase18M = scenario.climate.dju * djuShares[idx];
    const tEst = 18 - djuBase18M / meta.days;
    return Math.round(Math.max(-3, Math.min(20, tEst)) * 10) / 10;
  });

  // 3. Calibration du COP mensuel PAC Air-Air (variable avec T_ext, moyenne pondérée == SCOP exact)
  const rawCops = avgTempsC.map((tExt) => {
    const mult = Math.max(0.72, Math.min(1.28, 1 + 0.032 * (tExt - 7)));
    return Math.max(1.8, scop * mult);
  });
  const rawPacHeatElecSum = monthlyHeatNeeds.reduce(
    (acc, need, idx) => acc + (need > 0 ? need / rawCops[idx] : 0),
    0
  );
  const targetPacHeatElec = targetAnnualHeatingNeedKWh / scop;
  const copScale =
    rawPacHeatElecSum > 0 && targetPacHeatElec > 0 ? rawPacHeatElecSum / targetPacHeatElec : 1;
  const monthlyCops = rawCops.map((c) => Math.round(c * copScale * 100) / 100);

  // 4. Calibration de l'EER mensuel clim (variable avec T_ext été 2026, moyenne pondérée == SEER exact)
  const monthlyCoolingNeeds = MONTH_META.map((meta) => {
    const s = summerByMonth.get(meta.month);
    return s ? s.coolingElecKWh * seer : 0;
  });
  const rawEers = avgTempsC.map((tExt) => {
    const mult = Math.max(0.75, Math.min(1.22, 1 - 0.025 * (tExt - 24)));
    return Math.max(2.2, seer * mult);
  });
  const rawCoolElecSum = monthlyCoolingNeeds.reduce(
    (acc, need, idx) => acc + (need > 0 ? need / rawEers[idx] : 0),
    0
  );
  const targetCoolElec = summer2026Report.cooling.annualCoolingElecKWh;
  const eerScale =
    rawCoolElecSum > 0 && targetCoolElec > 0 ? rawCoolElecSum / targetCoolElec : 1;
  const monthlyEers = rawEers.map((e) => Math.round(e * eerScale * 100) / 100);

  // 5. Production PV mensuelle (PVGIS zone + orientation)
  const referenceSouthYieldKWhPerKWp = getReferencePvSouthYield(
    scenario.climate.zone,
    scenario.climate.departmentCode
  );
  const orientFactor = PV_ORIENTATION_PRESETS[options.pvOrientation].factor;
  const effectivePvYieldKWhPerKWp =
    options.pvSpecificYieldOverride != null && options.pvSpecificYieldOverride > 0
      ? options.pvSpecificYieldOverride
      : Math.round(referenceSouthYieldKWhPerKWp * orientFactor);

  // En bi-pan Est/Ouest, le profil mensuel est légèrement plus fort en été et un peu plus faible en hiver
  const pvShares = PV_MONTHLY_SHARES_SOUTH.map((w, idx) => {
    if (options.pvOrientation === 'east_west_30' || options.pvOrientation === 'flat_15') {
      const isSummer = idx >= 4 && idx <= 8;
      return w * (isSummer ? 1.04 : 0.94);
    }
    return w;
  });
  const pvShareSum = pvShares.reduce((a, b) => a + b, 0);
  const normPvShares = pvShares.map((w) => w / pvShareSum);

  // 5b. Calcul mois par mois des appels de puissance électriques maxi possibles (kW & A à 230V)
  // Sépare le talon permanent (frigo, VMC, box, éclairage) de l'appel max électroménager/cuisson (four, induction…)
  // afin de simuler le pire cas réaliste (ex. dîner sur plaques induction + four alors que la PAC tourne par -5 °C).
  const activeBasePeakKW = options.includeBaseLoad
    ? Math.round(Math.max(0.45, Math.min(1.4, (options.annualBaseLoadKWh / 8760) * 2.0)) * 100) / 100
    : 0.25;
  const activeAppliancesPeakKW = Math.round(options.appliancesPeakKW * 100) / 100;

  const pacDhwPeakKW =
    options.includePacElectricDhw && options.dhwSolarControl !== 'solar_router'
      ? options.annualPacDhwElecKWh <= 1100
        ? 0.65
        : 2.2
      : 0;

  const installedUeHeatKW =
    scenario.pacLayout?.outdoorUnits?.reduce((s, u) => s + getOutdoorEffectiveHeatKW(u), 0) ?? 0;
  const maxDjuShare = Math.max(0.01, ...djuShares);
  const janGapK = Math.max(4, avgTempsC[0] - scenario.climate.tBase);
  const tSummerIndoor = summer2026Report.cooling.tSummerIndoor;
  const designSummerDelta = Math.max(4, summer2026Report.cooling.tSummerDesignExt - tSummerIndoor + 4);

  const monthlyPeakPowers: MonthlyEnergyRow['peakPower'][] = MONTH_META.map((meta, idx) => {
    const s = summerByMonth.get(meta.month);
    if (s) {
      // Mois chaud (Été 2026) : pic canicule réel du mois
      const tMax = s.maxTempC;
      const climPeakEer = Math.max(
        1.75,
        Math.min(seer * 0.78, seer * (0.56 - 0.018 * (tMax - 35)))
      );
      const heatwaveRatio = Math.max(
        0.45,
        Math.min(1.18, (tMax - tSummerIndoor + 4) / designSummerDelta)
      );
      const climThermalPeakKW = summer2026Report.peaks.summerThermalKW * heatwaveRatio * 1.1;
      const climElecPeakKW = Math.round((climThermalPeakKW / climPeakEer) * 100) / 100;
      const boilerStandbyKW = 0.05;

      const gasTot =
        Math.round((boilerStandbyKW + climElecPeakKW + activeBasePeakKW + activeAppliancesPeakKW) * 100) /
        100;
      const pacTot =
        Math.round((climElecPeakKW + pacDhwPeakKW + activeBasePeakKW + activeAppliancesPeakKW) * 100) /
        100;

      return {
        extremeTempC: Math.round(tMax * 10) / 10,
        pacFullLoadCop: null,
        climPeakEer: Math.round(climPeakEer * 100) / 100,
        gasPlusClim: {
          heatingOrAuxKW: boilerStandbyKW,
          coolingKW: climElecPeakKW,
          dhwKW: 0,
          basePeakKW: activeBasePeakKW,
          appliancesPeakKW: activeAppliancesPeakKW,
          totalKW: gasTot,
          totalAmps230V: Math.round((gasTot * 1000) / 230),
        },
        pacPlusClim: {
          heatingOrAuxKW: 0,
          coolingKW: climElecPeakKW,
          dhwKW: pacDhwPeakKW,
          basePeakKW: activeBasePeakKW,
          appliancesPeakKW: activeAppliancesPeakKW,
          totalKW: pacTot,
          totalAmps230V: Math.round((pacTot * 1000) / 230),
        },
      };
    }

    // Mois froid (normales climatiques) : vague de froid réaliste du mois (T_base en janvier)
    const coldSeverity = djuShares[idx] / maxDjuShare;
    const rawColdSnap =
      idx === 0
        ? scenario.climate.tBase
        : avgTempsC[idx] - janGapK * (0.45 + 0.55 * coldSeverity);
    const tColdSnap = Math.max(
      scenario.climate.tBase,
      Math.min(avgTempsC[idx] - 3, rawColdSnap)
    );

    // COP instantané à pleine puissance compresseur Inverter + pénalité zone de givrage (-6 à +3,5 °C)
    const frostPenalty = tColdSnap >= -6 && tColdSnap <= 3.5 ? 0.25 : 0.08;
    const pacFullLoadCop = Math.max(
      1.55,
      Math.min(scop * 0.85, scop * (0.56 + 0.02 * (tColdSnap + 5)) - frostPenalty)
    );

    // Charge thermique instantanée en relance / sortie dégivrage (+25 % vs régime stationnaire)
    const qStaticKW =
      (summer2026Report.totalH_WK * Math.max(0, scenario.climate.tIndoor - tColdSnap)) / 1000;
    const qRelanceKW = qStaticKW * 1.25;
    let qInstantKW = qRelanceKW;
    if (installedUeHeatKW > 0) {
      const deratedUeKW = installedUeHeatKW * getWinterColdDeratingFactor(tColdSnap);
      // Prise en compte de la puissance réelle installée en boost/relance simultanée (plafonnée au max UE déclassé Eurovent)
      qInstantKW = Math.min(deratedUeKW, Math.max(qRelanceKW, deratedUeKW * 0.65 * coldSeverity));
    }
    const pacElecPeakKW =
      monthlyHeatNeeds[idx] > 0 ? Math.round((qInstantKW / pacFullLoadCop) * 100) / 100 : 0;
    const boilerAuxPeakKW = monthlyHeatNeeds[idx] > 0 ? 0.2 : 0.05;

    const gasTot =
      Math.round((boilerAuxPeakKW + activeBasePeakKW + activeAppliancesPeakKW) * 100) / 100;
    const pacTot =
      Math.round((pacElecPeakKW + pacDhwPeakKW + activeBasePeakKW + activeAppliancesPeakKW) * 100) /
      100;

    return {
      extremeTempC: Math.round(tColdSnap * 10) / 10,
      pacFullLoadCop: Math.round(pacFullLoadCop * 100) / 100,
      climPeakEer: null,
      gasPlusClim: {
        heatingOrAuxKW: boilerAuxPeakKW,
        coolingKW: 0,
        dhwKW: 0,
        basePeakKW: activeBasePeakKW,
        appliancesPeakKW: activeAppliancesPeakKW,
        totalKW: gasTot,
        totalAmps230V: Math.round((gasTot * 1000) / 230),
      },
      pacPlusClim: {
        heatingOrAuxKW: pacElecPeakKW,
        coolingKW: 0,
        dhwKW: pacDhwPeakKW,
        basePeakKW: activeBasePeakKW,
        appliancesPeakKW: activeAppliancesPeakKW,
        totalKW: pacTot,
        totalAmps230V: Math.round((pacTot * 1000) / 230),
      },
    };
  });

  // Helper pour évaluer les 12 mois à une puissance PV donnée (sert au résultat principal ET au sweep 1.5–9 kWc)
  const evaluateForPvPower = (pvKWp: number) => {
    const annualPvProd = pvKWp * effectivePvYieldKWhPerKWp;
    const rows: MonthlyEnergyRow[] = MONTH_META.map((meta, idx) => {
      const s = summerByMonth.get(meta.month);
      const seasonKind: 'cold_normal' | 'summer_2026' = s ? 'summer_2026' : 'cold_normal';
      const heatNeed = monthlyHeatNeeds[idx];
      const coolNeed = monthlyCoolingNeeds[idx];
      const cop = monthlyCops[idx];
      const eer = monthlyEers[idx];
      const pvProd = annualPvProd * normPvShares[idx];

      const coolElec = coolNeed > 0 ? coolNeed / eer : 0;
      const pacHeatElec = heatNeed > 0 ? heatNeed / cop : 0;
      const gasHeatKWh = heatNeed > 0 ? heatNeed / etaBoiler : 0;

      // Auxiliaires électriques chaudière gaz : ~5 kWh/mois veille + ~2.2 % du besoin de chauffe (circulateur + extracteur)
      const boilerAuxElec = 5 + heatNeed * 0.022;

      const baseElec = options.includeBaseLoad
        ? options.annualBaseLoadKWh * BASELOAD_MONTHLY_SHARES[idx]
        : 0;
      const pacDhwElec = options.includePacElectricDhw
        ? options.annualPacDhwElecKWh * DHW_MONTHLY_SHARES[idx]
        : 0;
      const gasDhwKWh = options.includeGasDhw
        ? options.annualGasDhwKWh * DHW_MONTHLY_SHARES[idx]
        : 0;

      // Mode 1 : Chaudière gaz + Clim
      const gasTotalGas = gasHeatKWh + gasDhwKWh;
      const gasTotalElec = boilerAuxElec + coolElec + baseElec;
      const gasPv = computeMonthlySelfConsumption({
        pvKWh: pvProd,
        heatingElecKWh: boilerAuxElec,
        coolingElecKWh: coolElec,
        baseElecKWh: baseElec,
        dhwElecKWh: 0,
        dhwSolarControl: options.dhwSolarControl,
        days: meta.days,
        batteryKWh: options.batteryCapacityKWh,
        orientation: options.pvOrientation,
      });
      const gasCostWithoutPv =
        gasTotalGas * gasPrice + gasTotalElec * elecPrice + gasFixedTotalAnnual / 12;
      const gasCostWithPv =
        gasTotalGas * gasPrice +
        gasPv.gridImportKWh * elecPrice -
        gasPv.surplusKWh * feedInPrice +
        gasFixedTotalAnnual / 12;

      // Mode 2 : PAC Air-Air + Clim
      const pacTotalElec = pacHeatElec + coolElec + baseElec + pacDhwElec;
      const pacPv = computeMonthlySelfConsumption({
        pvKWh: pvProd,
        heatingElecKWh: pacHeatElec,
        coolingElecKWh: coolElec,
        baseElecKWh: baseElec,
        dhwElecKWh: pacDhwElec,
        dhwSolarControl: options.dhwSolarControl,
        days: meta.days,
        batteryKWh: options.batteryCapacityKWh,
        orientation: options.pvOrientation,
      });
      const pacCostWithoutPv = pacTotalElec * elecPrice + pacFixedTotalAnnual / 12;
      const pacCostWithPv =
        pacPv.gridImportKWh * elecPrice -
        pacPv.surplusKWh * feedInPrice +
        pacFixedTotalAnnual / 12;

      return {
        month: meta.month,
        shortLabel: meta.short,
        label: meta.label,
        days: meta.days,
        seasonKind,
        avgTempC: avgTempsC[idx],
        maxTempC: s ? s.maxTempC : null,
        djuHeating: Math.round(effectiveDju * djuShares[idx]),
        heatingNeedKWh: heatNeed,
        coolingNeedKWh: coolNeed,
        monthlyCop: cop,
        monthlyEer: eer,
        pvProductionKWh: pvProd,
        gasPlusClim: {
          gasKWh: gasTotalGas,
          gasHeatingKWh: gasHeatKWh,
          gasDhwKWh,
          heatingElecKWh: boilerAuxElec,
          coolingElecKWh: coolElec,
          baseElecKWh: baseElec,
          dhwElecKWh: 0,
          baseAndDhwElecKWh: baseElec,
          totalElecKWh: gasTotalElec,
          pvSelfConsumedKWh: gasPv.selfConsumedKWh,
          pvDirectSelfConsumedKWh: gasPv.directSelfConsumedKWh,
          batteryDischargedKWh: gasPv.batteryDischargedKWh,
          dhwPvSelfConsumedKWh: 0,
          autonomyPct:
            gasTotalElec > 0 ? (gasPv.selfConsumedKWh / gasTotalElec) * 100 : 0,
          autonomyDirectPct:
            gasTotalElec > 0 ? (gasPv.directSelfConsumedKWh / gasTotalElec) * 100 : 0,
          autonomyBatteryPct:
            gasTotalElec > 0 ? (gasPv.batteryDischargedKWh / gasTotalElec) * 100 : 0,
          pvSurplusKWh: gasPv.surplusKWh,
          gridImportKWh: gasPv.gridImportKWh,
          costWithoutPvEur: gasCostWithoutPv,
          costWithPvEur: gasCostWithPv,
        },
        pacPlusClim: {
          gasKWh: 0,
          gasHeatingKWh: 0,
          gasDhwKWh: 0,
          heatingElecKWh: pacHeatElec,
          coolingElecKWh: coolElec,
          baseElecKWh: baseElec,
          dhwElecKWh: pacDhwElec,
          baseAndDhwElecKWh: baseElec + pacDhwElec,
          totalElecKWh: pacTotalElec,
          pvSelfConsumedKWh: pacPv.selfConsumedKWh,
          pvDirectSelfConsumedKWh: pacPv.directSelfConsumedKWh,
          batteryDischargedKWh: pacPv.batteryDischargedKWh,
          dhwPvSelfConsumedKWh: pacPv.dhwSelfConsumedKWh,
          autonomyPct:
            pacTotalElec > 0 ? (pacPv.selfConsumedKWh / pacTotalElec) * 100 : 0,
          autonomyDirectPct:
            pacTotalElec > 0 ? (pacPv.directSelfConsumedKWh / pacTotalElec) * 100 : 0,
          autonomyBatteryPct:
            pacTotalElec > 0 ? (pacPv.batteryDischargedKWh / pacTotalElec) * 100 : 0,
          pvSurplusKWh: pacPv.surplusKWh,
          gridImportKWh: pacPv.gridImportKWh,
          costWithoutPvEur: pacCostWithoutPv,
          costWithPvEur: pacCostWithPv,
        },
        peakPower: monthlyPeakPowers[idx],
      };
    });

    const summarize = (key: 'gasPlusClim' | 'pacPlusClim'): ModeAnnualSummary => {
      let totalGasKWh = 0;
      let gasHeatingKWh = 0;
      let gasDhwKWh = 0;
      let heatingElecKWh = 0;
      let coolingElecKWh = 0;
      let baseElecKWh = 0;
      let dhwElecKWh = 0;
      let baseAndDhwElecKWh = 0;
      let totalElecKWh = 0;
      let pvSelfConsumedKWh = 0;
      let pvDirectSelfConsumedKWh = 0;
      let batteryDischargedKWh = 0;
      let dhwPvSelfConsumedKWh = 0;
      let pvSurplusKWh = 0;
      let gridImportKWh = 0;
      let costWithoutPvEur = 0;
      let costWithPvEur = 0;
      let summerElecTot = 0;
      let summerAutoTot = 0;

      for (const r of rows) {
        const m = r[key];
        totalGasKWh += m.gasKWh;
        gasHeatingKWh += m.gasHeatingKWh;
        gasDhwKWh += m.gasDhwKWh;
        heatingElecKWh += m.heatingElecKWh;
        coolingElecKWh += m.coolingElecKWh;
        baseElecKWh += m.baseElecKWh;
        dhwElecKWh += m.dhwElecKWh;
        baseAndDhwElecKWh += m.baseAndDhwElecKWh;
        totalElecKWh += m.totalElecKWh;
        pvSelfConsumedKWh += m.pvSelfConsumedKWh;
        pvDirectSelfConsumedKWh += m.pvDirectSelfConsumedKWh;
        batteryDischargedKWh += m.batteryDischargedKWh;
        dhwPvSelfConsumedKWh += m.dhwPvSelfConsumedKWh;
        pvSurplusKWh += m.pvSurplusKWh;
        gridImportKWh += m.gridImportKWh;
        costWithoutPvEur += m.costWithoutPvEur;
        costWithPvEur += m.costWithPvEur;
        if (r.seasonKind === 'summer_2026') {
          summerElecTot += m.totalElecKWh;
          summerAutoTot += m.pvSelfConsumedKWh;
        }
      }

      const selfConsumptionRatePct =
        annualPvProd > 0 ? (pvSelfConsumedKWh / annualPvProd) * 100 : 0;
      const selfProductionRatePct =
        totalElecKWh > 0 ? (pvSelfConsumedKWh / totalElecKWh) * 100 : 0;
      const directAutonomyPct =
        totalElecKWh > 0 ? (pvDirectSelfConsumedKWh / totalElecKWh) * 100 : 0;
      const batteryAutonomyPct =
        totalElecKWh > 0 ? (batteryDischargedKWh / totalElecKWh) * 100 : 0;
      const dhwSolarCoveragePct =
        dhwElecKWh > 0 ? (dhwPvSelfConsumedKWh / dhwElecKWh) * 100 : 0;
      const summerClimCoveragePct =
        summerElecTot > 0 ? (summerAutoTot / summerElecTot) * 100 : 0;

      // CO2 : gaz 0.227 kg/kWh, élec chauffage 0.064, élec été/talon ~0.045
      const co2WithoutPvKg =
        totalGasKWh * 0.227 +
        heatingElecKWh * 0.064 +
        (coolingElecKWh + baseAndDhwElecKWh) * 0.045;
      const gridRatio = totalElecKWh > 0 ? gridImportKWh / totalElecKWh : 0;
      const co2WithPvKg =
        totalGasKWh * 0.227 +
        (heatingElecKWh * 0.064 + (coolingElecKWh + baseAndDhwElecKWh) * 0.045) * gridRatio;

      const gasHeatingCostEur = gasHeatingKWh * gasPrice;
      const gasDhwCostEur = gasDhwKWh * gasPrice;
      const gasCostEur = totalGasKWh * gasPrice;
      const elecGrossCostWithoutPvEur = totalElecKWh * elecPrice;
      const elecGridImportCostEur = gridImportKWh * elecPrice;
      const pvSelfConsumptionSavingsEur = pvSelfConsumedKWh * elecPrice;
      const pvDirectSavingsEur = pvDirectSelfConsumedKWh * elecPrice;
      const batterySavingsEur = batteryDischargedKWh * elecPrice;
      const surplusRevenueEur = pvSurplusKWh * feedInPrice;

      const isGasMode = key === 'gasPlusClim';
      const elecSubscriptionAnnualEur = isGasMode ? gasElecSubAnnual : pacElecSubAnnual;
      const elecPowerKva = isGasMode ? options.elecPowerKvaGasMode : options.elecPowerKvaPacMode;
      const gasSubscriptionAnnualEur = isGasMode ? gasSubAnnual : 0;
      const boilerMaintenanceAnnualEur = isGasMode ? boilerMaintAnnual : 0;
      const pacMaintenanceAnnualEur = isGasMode ? gasModePacMaintAnnual : pacMaintAnnual;
      const totalFixedAndMaintenanceAnnualEur =
        elecSubscriptionAnnualEur +
        gasSubscriptionAnnualEur +
        boilerMaintenanceAnnualEur +
        pacMaintenanceAnnualEur;

      const energyCostWithoutPvEur = gasCostEur + elecGrossCostWithoutPvEur;
      const energyCostWithPvEur = gasCostEur + elecGridImportCostEur - surplusRevenueEur;

      return {
        totalGasKWh,
        gasHeatingKWh,
        gasDhwKWh,
        heatingElecKWh,
        coolingElecKWh,
        baseElecKWh,
        dhwElecKWh,
        baseAndDhwElecKWh,
        totalElecKWh,
        pvSelfConsumedKWh,
        pvDirectSelfConsumedKWh,
        batteryDischargedKWh,
        dhwPvSelfConsumedKWh,
        dhwSolarCoveragePct,
        pvSurplusKWh,
        gridImportKWh,
        selfConsumptionRatePct,
        selfProductionRatePct,
        directAutonomyPct,
        batteryAutonomyPct,
        summerClimCoveragePct,
        costWithoutPvEur,
        costWithPvEur,
        energyCostWithoutPvEur,
        energyCostWithPvEur,
        annualPvSavingsEur: costWithoutPvEur - costWithPvEur,
        gasCostEur,
        gasHeatingCostEur,
        gasDhwCostEur,
        elecGrossCostWithoutPvEur,
        elecGridImportCostEur,
        pvSelfConsumptionSavingsEur,
        pvDirectSavingsEur,
        batterySavingsEur,
        surplusRevenueEur,
        elecSubscriptionAnnualEur,
        elecPowerKva,
        gasSubscriptionAnnualEur,
        boilerMaintenanceAnnualEur,
        pacMaintenanceAnnualEur,
        totalFixedAndMaintenanceAnnualEur,
        co2WithoutPvKg,
        co2WithPvKg,
      };
    };

    return {
      annualPvProd,
      rows,
      gasPlusClimAnnual: summarize('gasPlusClim'),
      pacPlusClimAnnual: summarize('pacPlusClim'),
    };
  };

  const mainEval = evaluateForPvPower(options.pvPowerKWp);

  // Pointe électrique annuelle directement issue du maximum des 12 mois (cohérence exacte graphique ↔ onduleur)
  const worstGasMonth = monthlyPeakPowers.reduce((best, cur) =>
    cur.gasPlusClim.totalKW > best.gasPlusClim.totalKW ? cur : best
  );
  const worstPacMonth = monthlyPeakPowers.reduce((best, cur) =>
    cur.pacPlusClim.totalKW > best.pacPlusClim.totalKW ? cur : best
  );
  const gasScenarioPeakLoadKW = Math.round(worstGasMonth.gasPlusClim.totalKW * 10) / 10;
  const pacScenarioPeakLoadKW = Math.round(worstPacMonth.pacPlusClim.totalKW * 10) / 10;

  const gasPeakBreakdownLabel =
    worstGasMonth.gasPlusClim.coolingKW > 0
      ? `Clim pic ${worstGasMonth.gasPlusClim.coolingKW.toFixed(1)} kW (${worstGasMonth.extremeTempC.toFixed(
          1
        )}°C, EER ${worstGasMonth.climPeakEer?.toFixed(1)}) + talon ${activeBasePeakKW.toFixed(1)} kW${
          activeAppliancesPeakKW > 0 ? ` + cuisson/électromén. ${activeAppliancesPeakKW.toFixed(1)} kW` : ''
        }`
      : `Aux. gaz ${worstGasMonth.gasPlusClim.heatingOrAuxKW.toFixed(2)} kW + talon ${activeBasePeakKW.toFixed(
          1
        )} kW${activeAppliancesPeakKW > 0 ? ` + cuisson/électromén. ${activeAppliancesPeakKW.toFixed(1)} kW` : ''}`;

  const pacPeakBreakdownLabel =
    worstPacMonth.pacPlusClim.heatingOrAuxKW >= worstPacMonth.pacPlusClim.coolingKW
      ? `PAC relance ${worstPacMonth.pacPlusClim.heatingOrAuxKW.toFixed(1)} kW (${worstPacMonth.extremeTempC.toFixed(
          0
        )}°C, COP pic ${worstPacMonth.pacFullLoadCop?.toFixed(2)}) + talon ${activeBasePeakKW.toFixed(1)} kW${
          activeAppliancesPeakKW > 0 ? ` + cuisson/électromén. ${activeAppliancesPeakKW.toFixed(1)} kW` : ''
        }${pacDhwPeakKW > 0 ? ` + ECS ${pacDhwPeakKW.toFixed(1)} kW` : ''}`
      : `Clim pic ${worstPacMonth.pacPlusClim.coolingKW.toFixed(1)} kW (${worstPacMonth.extremeTempC.toFixed(
          1
        )}°C, EER ${worstPacMonth.climPeakEer?.toFixed(1)}) + talon ${activeBasePeakKW.toFixed(1)} kW${
          activeAppliancesPeakKW > 0 ? ` + cuisson/électromén. ${activeAppliancesPeakKW.toFixed(1)} kW` : ''
        }${pacDhwPeakKW > 0 ? ` + ECS ${pacDhwPeakKW.toFixed(1)} kW` : ''}`;

  const includeSolarRouterCost =
    options.includePacElectricDhw && options.dhwSolarControl === 'solar_router';

  // 6. Balayage de dimensionnement PV (1.5 à 9.0 kWc) avec chiffrage réel par poste
  const sweepPowers = [1.5, 3, 4.5, 6, 7.5, 9];
  const sizingSweep: PvSizingPoint[] = sweepPowers.map((kwp) => {
    const ev = evaluateForPvPower(kwp);
    const costBreakdown = computePvCostBreakdown({
      pvPowerKWp: kwp,
      batteryKWh: options.batteryCapacityKWh,
      installMode: options.installMode,
      includeSolarRouter: includeSolarRouterCost,
      peakHouseLoadKW: pacScenarioPeakLoadKW,
      fullHouseBackup: options.fullHouseBackup,
    });
    const gasCostBreakdown = computePvCostBreakdown({
      pvPowerKWp: kwp,
      batteryKWh: options.batteryCapacityKWh,
      installMode: options.installMode,
      includeSolarRouter: false,
      peakHouseLoadKW: gasScenarioPeakLoadKW,
      fullHouseBackup: options.fullHouseBackup,
    });
    return {
      pvPowerKWp: kwp,
      annualPvProductionKWh: ev.annualPvProd,
      costBreakdown,
      gasPlusClim: {
        selfConsumedKWh: ev.gasPlusClimAnnual.pvSelfConsumedKWh,
        directSelfConsumedKWh: ev.gasPlusClimAnnual.pvDirectSelfConsumedKWh,
        batteryDischargedKWh: ev.gasPlusClimAnnual.batteryDischargedKWh,
        surplusKWh: ev.gasPlusClimAnnual.pvSurplusKWh,
        selfConsumptionPct: ev.gasPlusClimAnnual.selfConsumptionRatePct,
        selfProductionPct: ev.gasPlusClimAnnual.selfProductionRatePct,
        annualSavingsEur: ev.gasPlusClimAnnual.annualPvSavingsEur,
        estimatedCostEur: gasCostBreakdown.totalEur,
        paybackYears:
          ev.gasPlusClimAnnual.annualPvSavingsEur > 20
            ? gasCostBreakdown.totalEur / ev.gasPlusClimAnnual.annualPvSavingsEur
            : 99,
      },
      pacPlusClim: {
        selfConsumedKWh: ev.pacPlusClimAnnual.pvSelfConsumedKWh,
        directSelfConsumedKWh: ev.pacPlusClimAnnual.pvDirectSelfConsumedKWh,
        batteryDischargedKWh: ev.pacPlusClimAnnual.batteryDischargedKWh,
        surplusKWh: ev.pacPlusClimAnnual.pvSurplusKWh,
        selfConsumptionPct: ev.pacPlusClimAnnual.selfConsumptionRatePct,
        selfProductionPct: ev.pacPlusClimAnnual.selfProductionRatePct,
        annualSavingsEur: ev.pacPlusClimAnnual.annualPvSavingsEur,
        estimatedCostEur: costBreakdown.totalEur,
        paybackYears:
          ev.pacPlusClimAnnual.annualPvSavingsEur > 20
            ? costBreakdown.totalEur / ev.pacPlusClimAnnual.annualPvSavingsEur
            : 99,
      },
    };
  });

  const selectedCostBreakdown =
    options.pvPowerKWp > 0
      ? computePvCostBreakdown({
          pvPowerKWp: options.pvPowerKWp,
          batteryKWh: options.batteryCapacityKWh,
          installMode: options.installMode,
          includeSolarRouter: includeSolarRouterCost,
          peakHouseLoadKW: pacScenarioPeakLoadKW,
          fullHouseBackup: options.fullHouseBackup,
        })
      : null;

  const pickRecommended = (mode: 'gasPlusClim' | 'pacPlusClim') => {
    // Optimum économique : meilleur temps de retour parmi les puissances offrant >= 35 % de couverture (ou meilleur TRI global)
    const sortedByPayback = [...sizingSweep].sort(
      (a, b) => a[mode].paybackYears - b[mode].paybackYears
    );
    const balanced =
      sizingSweep.find(
        (p) => p[mode].selfConsumptionPct >= 45 && p[mode].selfProductionPct >= 30
      ) ?? sortedByPayback[0];

    // Calibre confort : plus petite puissance atteignant >= 42 % d'autoproduction (ou 6 kWc par défaut)
    const comfort =
      sizingSweep.find((p) => p[mode].selfProductionPct >= 42 && p.pvPowerKWp >= balanced.pvPowerKWp) ??
      sizingSweep.find((p) => p.pvPowerKWp >= Math.min(9, balanced.pvPowerKWp + 1.5)) ??
      sizingSweep[sizingSweep.length - 1];

    const rationale =
      mode === 'gasPlusClim'
        ? `Conso électrique concentrée l'été (clim 2026) + talon : ${balanced.pvPowerKWp} kWc maximise l'autoconsommation (${Math.round(
            balanced.gasPlusClim.selfConsumptionPct
          )} %), ${comfort.pvPowerKWp} kWc couvre ${Math.round(
            comfort.gasPlusClim.selfProductionPct
          )} % du besoin.`
        : `Forte conso hivernale PAC (faible soleil) + pic clim été 2026 : ${balanced.pvPowerKWp} kWc offre le meilleur TRI (~${balanced.pacPlusClim.paybackYears.toFixed(
            1
          )} ans), ${comfort.pvPowerKWp} kWc augmente la couverture mi-saison & été (${Math.round(
            comfort.pacPlusClim.selfProductionPct
          )} %).`;

    return {
      optimalKWp: balanced.pvPowerKWp,
      comfortKWp: comfort.pvPowerKWp,
      rationale,
    };
  };

  const recGas = pickRecommended('gasPlusClim');
  const recPac = pickRecommended('pacPlusClim');

  const gasInvSelected = selectRecommendedDeyeInverter(
    options.pvPowerKWp > 0 ? options.pvPowerKWp : recGas.optimalKWp,
    gasScenarioPeakLoadKW,
    options.batteryCapacityKWh,
    options.fullHouseBackup
  );
  const gasInvOptimal = selectRecommendedDeyeInverter(
    recGas.optimalKWp,
    gasScenarioPeakLoadKW,
    options.batteryCapacityKWh,
    options.fullHouseBackup
  );

  const pacInvSelected = selectRecommendedDeyeInverter(
    options.pvPowerKWp > 0 ? options.pvPowerKWp : recPac.optimalKWp,
    pacScenarioPeakLoadKW,
    options.batteryCapacityKWh,
    options.fullHouseBackup
  );
  const pacInvOptimal = selectRecommendedDeyeInverter(
    recPac.optimalKWp,
    pacScenarioPeakLoadKW,
    options.batteryCapacityKWh,
    options.fullHouseBackup
  );

  const buildBackupWarning = (peakKW: number, chosenInv: DeyeInverterSpec): string | null => {
    if (!options.fullHouseBackup) return null;
    if (options.batteryCapacityKWh <= 0) {
      return 'Batterie requise : un backup en coupure réseau impose une batterie LFP 48V (≥ 10 kWh, idéalement 16 kWh pour encaisser la pointe).';
    }
    const reqBackup = peakKW * 1.1;
    if (reqBackup > chosenInv.acPowerKW + 0.1) {
      return `Pire cas (${reqBackup.toFixed(
        1
      )} kW requis) > ${chosenInv.acPowerKW} kW max onduleur : prévoir un délestage automatique (sortie Smart Load Deye pour couper plaques/four ou ECS en coupure) ou 2 onduleurs en parallèle.`;
    }
    if (options.batteryCapacityKWh <= 10 && peakKW > 5.0) {
      return `Pointe ${peakKW.toFixed(1)} kW : avec un pack 10 kWh (décharge continue ~0,5C–0,8C ≈ 5–8 kW), vérifier le courant max BMS ou préférer 16 kWh (ou délester la cuisson en coupure).`;
    }
    return null;
  };

  return {
    summer2026Report,
    summerSourceLabel: useCustomCsv
      ? scenario.heatPump.customSummerLabel || 'Série CSV personnalisée'
      : 'Été 2026 caniculaire · Bordeaux-Mérignac (07510)',
    options,
    tariffs: {
      elecPriceEurPerKWh: elecPrice,
      gasPriceEurPerKWh: gasPrice,
      feedInPriceEurPerKWh: feedInPrice,
      sellSurplusEnabled: options.sellSurplusEnabled,
      boilerEfficiency: etaBoiler,
      scop,
      seer,
    },
    effectivePvYieldKWhPerKWp,
    referenceSouthYieldKWhPerKWp,
    annualPvProductionKWh: mainEval.annualPvProd,
    months: mainEval.rows,
    gasPlusClimAnnual: mainEval.gasPlusClimAnnual,
    pacPlusClimAnnual: mainEval.pacPlusClimAnnual,
    selectedCostBreakdown,
    sizingSweep,
    inverterAdvice: {
      gasPlusClim: {
        scenarioLabel: 'Chaudière Gaz + Climatisation',
        estimatedPeakLoadKW: gasScenarioPeakLoadKW,
        backupRequiredKW: Math.round(gasScenarioPeakLoadKW * 1.1 * 10) / 10,
        peakBreakdownLabel: gasPeakBreakdownLabel,
        backupWarning: buildBackupWarning(gasScenarioPeakLoadKW, gasInvSelected.inverter),
        forSelectedPv: gasInvSelected,
        forOptimalPv: {
          pvKWp: recGas.optimalKWp,
          inverter: gasInvOptimal.inverter,
          dcAcRatio: gasInvOptimal.dcAcRatio,
        },
      },
      pacPlusClim: {
        scenarioLabel: 'Chauffage PAC + Climatisation',
        estimatedPeakLoadKW: pacScenarioPeakLoadKW,
        backupRequiredKW: Math.round(pacScenarioPeakLoadKW * 1.1 * 10) / 10,
        peakBreakdownLabel: pacPeakBreakdownLabel,
        backupWarning: buildBackupWarning(pacScenarioPeakLoadKW, pacInvSelected.inverter),
        forSelectedPv: pacInvSelected,
        forOptimalPv: {
          pvKWp: recPac.optimalKWp,
          inverter: pacInvOptimal.inverter,
          dcAcRatio: pacInvOptimal.dcAcRatio,
        },
      },
    },
    recommendedPvKWp: {
      gasPlusClim: recGas,
      pacPlusClim: recPac,
    },
  };
}

/**
 * Exporte le tableau mensuel complet en CSV (séparateur point-virgule compatible Excel FR).
 */
export function buildMonthlyPvCsv(scenarioName: string, analysis: MonthlyPvAnalysis): string {
  const header = [
    'Mois',
    'Source météo',
    'T_moy_ext (°C)',
    'Besoin_Chaud (kWh)',
    'Besoin_Froid (kWh)',
    'COP_mois',
    'EER_mois',
    'Prod_PV (kWh)',
    'Gaz+Clim: Gaz (kWh)',
    'Gaz+Clim: Elec_Total (kWh)',
    'Gaz+Clim: PV_Direct (kWh)',
    'Gaz+Clim: Batterie (kWh)',
    'Gaz+Clim: Surplus_PV (kWh)',
    'Gaz+Clim: Autonomie_Elec (%)',
    'Gaz+Clim: Reseau (kWh)',
    'PAC+Clim: Elec_Chauf (kWh)',
    'PAC+Clim: Elec_Clim (kWh)',
    'PAC+Clim: Elec_ECS (kWh)',
    'PAC+Clim: Elec_Talon (kWh)',
    'PAC+Clim: Elec_Total (kWh)',
    'PAC+Clim: PV_Direct (kWh)',
    'PAC+Clim: Batterie (kWh)',
    'PAC+Clim: Surplus_PV (kWh)',
    'PAC+Clim: PV_Autoconso_ECS (kWh)',
    'PAC+Clim: Autonomie_Elec (%)',
    'PAC+Clim: Reseau (kWh)',
  ];
  const r = (n: number) => Math.round(n).toString();
  const f1 = (n: number) => n.toFixed(1).replace('.', ',');
  const f2 = (n: number) => n.toFixed(2).replace('.', ',');

  const lines: string[] = [
    `# ThermoMaison 3D - Bilan mensuel & Dimensionnement PV (${scenarioName})`,
    `# PV = ${analysis.options.pvPowerKWp} kWc (${analysis.effectivePvYieldKWhPerKWp} kWh/kWc/an) ; Batterie = ${analysis.options.batteryCapacityKWh} kWh ; Backup total = ${analysis.options.fullHouseBackup ? 'Oui' : 'Non'} ; Eté = ${analysis.summerSourceLabel} ; Pilotage ECS = ${DHW_SOLAR_CONTROL_PRESETS[analysis.options.dhwSolarControl].shortLabel}`,
    header.join(';'),
  ];

  for (const m of analysis.months) {
    const pacBaseOnly = Math.max(0, m.pacPlusClim.baseAndDhwElecKWh - m.pacPlusClim.dhwElecKWh);
    lines.push(
      [
        m.label,
        m.seasonKind === 'summer_2026' ? 'Été 2026' : 'Normales froides',
        f1(m.avgTempC),
        r(m.heatingNeedKWh),
        r(m.coolingNeedKWh),
        m.heatingNeedKWh > 0 ? f2(m.monthlyCop) : '',
        m.coolingNeedKWh > 0 ? f2(m.monthlyEer) : '',
        r(m.pvProductionKWh),
        r(m.gasPlusClim.gasKWh),
        r(m.gasPlusClim.totalElecKWh),
        r(m.gasPlusClim.pvDirectSelfConsumedKWh),
        r(m.gasPlusClim.batteryDischargedKWh),
        r(m.gasPlusClim.pvSurplusKWh),
        f1(m.gasPlusClim.autonomyPct),
        r(m.gasPlusClim.gridImportKWh),
        r(m.pacPlusClim.heatingElecKWh),
        r(m.pacPlusClim.coolingElecKWh),
        r(m.pacPlusClim.dhwElecKWh),
        r(pacBaseOnly),
        r(m.pacPlusClim.totalElecKWh),
        r(m.pacPlusClim.pvDirectSelfConsumedKWh),
        r(m.pacPlusClim.batteryDischargedKWh),
        r(m.pacPlusClim.pvSurplusKWh),
        r(m.pacPlusClim.dhwPvSelfConsumedKWh),
        f1(m.pacPlusClim.autonomyPct),
        r(m.pacPlusClim.gridImportKWh),
      ].join(';')
    );
  }

  return lines.join('\n');
}
