import {
  IndoorUnit,
  IndoorUnitType,
  OutdoorUnit,
  PacInstallationAudit,
  PacLayoutConfig,
} from '../types/pacLayout';
import { HouseScenario } from '../types/thermal';
import {
  getIndoorEffectiveKW,
  getIndoorServedRoomIds,
  getOutdoorEffectiveHeatKW,
} from '../engine/pacLayoutEngine';

export type PacBrand = 'daikin' | 'hitachi';

export type HardwareTier = 'balanced' | 'premium_heating';

export type EnergyClass = 'A+++' | 'A++' | 'A+' | 'A';

export interface HardwareIndoorSpec {
  id: string;
  brand: PacBrand;
  series: string;
  tier: HardwareTier;
  model: string;
  type: IndoorUnitType;
  /** Classe nominale froid / commerciale (kW : 1.5, 2.0, 2.5, 3.5, 4.2, 5.0, 6.0, 7.1) */
  ratedCoolKW: number;
  /** Puissance nominale chauffage à +7°C (kW) */
  ratedHeatKW: number;
  /** Plage réelle de modulation chauffage constructeur [min, max] en kW */
  heatModRangeKW: [number, number];
  /** Plage réelle de modulation froid constructeur [min, max] en kW */
  coolModRangeKW: [number, number];
  /** Puissance minimale de modulation en chauffage (W) */
  minHeatW: number;
  /** Pression acoustique mini en mode silence (dB(A)) */
  soundDbMin: number;
  /** Portée indicative du flux d'air (m) */
  throwM: number;
  /** Réservé au multisplit uniquement (ex. Daikin CTXM15A) */
  multiOnly?: boolean;
  /** ID de l'UE mono associée par défaut (si monosplit disponible) */
  pairedMonoOutdoorId?: string;
  highlights: string[];
}

export interface HardwareOutdoorSpec {
  id: string;
  brand: PacBrand;
  series: string;
  tier: HardwareTier;
  model: string;
  /** 1 = monosplit, 2 à 5 = multisplit */
  maxPorts: number;
  /** Puissance nominale froid (kW) */
  ratedCoolKW: number;
  /** Puissance nominale chauffage à +7°C (kW) */
  ratedHeatKW: number;
  /** Plage réelle de modulation chauffage constructeur [min, max] en kW */
  heatModRangeKW: [number, number];
  /** Plage réelle de modulation froid constructeur [min, max] en kW */
  coolModRangeKW: [number, number];
  /** Puissance calorifique maintenue à -7°C extérieur (kW, donnée clé chauffage unique) */
  heatAtMinus7KW: number;
  /** Puissance minimale de modulation en chauffage (W) */
  minPowerW: number;
  /** Température extérieure minimale garantie en mode chauffage (°C) */
  minOperatingTempC: number;
  /** SCOP saisonnier chauffage (zone climatique moyenne) */
  scop: number;
  /** SEER saisonnier refroidissement */
  seer: number;
  energyClassHeat: EnergyClass;
  energyClassCool: EnergyClass;
  /** Longueur maxi d'une liaison frigo unitaire (m) */
  maxSinglePipeM: number;
  /** Longueur cumulée maxi de toutes les liaisons frigo (m) */
  maxTotalPipeM: number;
  /** Dénivelé maxi UE / UI (m) */
  maxElevDiffM: number;
  /** Ratio maxi somme calibres UI / calibre froid UE en multisplit */
  maxDiversityRatio: number;
  /** Niveau de pression sonore extérieur (dB(A)) */
  soundDbOut: number;
  highlights: string[];
}

export interface HardwareIssue {
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
}

export interface MatchedIndoorItem {
  indoorUnit: IndoorUnit;
  spec: HardwareIndoorSpec;
  servedRoomNames: string[];
  winterRequiredKW: number;
  summerRequiredKW: number;
  pipeLengthM: number;
  elevationDiffM: number;
  fitStatus: 'optimal' | 'attention';
  fitNote?: string;
}

export interface MatchedOutdoorGroup {
  outdoorUnit: OutdoorUnit;
  spec: HardwareOutdoorSpec;
  isMulti: boolean;
  connectedIndoors: MatchedIndoorItem[];
  sumIndoorCoolKW: number;
  sumIndoorHeatKW: number;
  sumWinterLossKW: number;
  sumWinterRequiredKW: number;
  estimatedHeatAtTBaseKW: number;
  diversityRatio: number;
  maxSinglePipeM: number;
  totalPipeLengthM: number;
  maxElevDiffM: number;
  status: 'optimal' | 'attention' | 'hors_limite';
  issues: HardwareIssue[];
}

export interface BrandHardwareRecommendation {
  brand: PacBrand;
  brandLabel: string;
  tier: HardwareTier;
  rangeTitle: string;
  rangeSubtitle: string;
  groups: MatchedOutdoorGroup[];
  unassignedIndoors: IndoorUnit[];
  totalOutdoorUnits: number;
  totalIndoorUnits: number;
  totalRatedHeatKW: number;
  totalRatedCoolKW: number;
  /** Plage cumulée de modulation chauffage des UE sélectionnées [minMin, sumMax] en kW */
  totalHeatModRangeKW: [number, number];
  /** Plage cumulée de modulation froid des UE sélectionnées [minMin, sumMax] en kW */
  totalCoolModRangeKW: [number, number];
  totalHeatAtTBaseKW: number;
  totalWinterLossKW: number;
  totalWinterRequiredKW: number;
  weightedScop: number;
  weightedSeer: number;
  heatEnergyClass: EnergyClass;
  coolEnergyClass: EnergyClass;
  minOperatingTempC: number;
  overallStatus: 'optimal' | 'attention' | 'hors_limite';
  issues: HardwareIssue[];
  brandHighlights: string[];
}

/* ============================================================================
 * CATALOGUE COMMERCIAL R-32 — CHAUFFAGE PRINCIPAL + CLIMATISATION
 * Références réelles Daikin (Perfera / Optimised Heating / MXM-A)
 * et Hitachi (airHome 600 / airHome 800 RHAE / Console Shirokuma / airHome Multi Pro RAM-G)
 * ========================================================================== */

type RawHardwareIndoorSpec = Omit<HardwareIndoorSpec, 'heatModRangeKW' | 'coolModRangeKW'>;
type RawHardwareOutdoorSpec = Omit<HardwareOutdoorSpec, 'heatModRangeKW' | 'coolModRangeKW'>;

/**
 * Plages réelles de modulation Inverter [min, max] (kW) issues des fiches techniques constructeur
 * Daikin (Perfera FTXM-A / RXM-A / Optimised Heating RXTM-R / Multisplit MXM-A)
 * et Hitachi (airHome 600–800 RHAE / Console RAF / Gainable RAD / airHome Multi Pro RAM-G).
 */
const MODULATION_RANGES_KW: Record<
  string,
  { heat: [number, number]; cool: [number, number] }
> = {
  // Daikin UI Muraux Perfera
  'daikin-ctxm15a': { heat: [0.7, 2.8], cool: [0.8, 2.1] },
  'daikin-ftxm20a': { heat: [0.8, 4.1], cool: [1.3, 2.6] },
  'daikin-ftxm25a': { heat: [0.8, 5.0], cool: [1.3, 3.2] },
  'daikin-ftxm35a': { heat: [0.8, 5.5], cool: [1.4, 4.0] },
  'daikin-ftxm42a': { heat: [1.3, 6.0], cool: [1.7, 5.0] },
  'daikin-ftxm50a': { heat: [1.7, 6.5], cool: [1.7, 6.0] },
  'daikin-ftxm60a': { heat: [1.7, 8.0], cool: [1.7, 7.0] },
  'daikin-ftxm71a': { heat: [2.3, 9.0], cool: [2.3, 8.5] },
  // Daikin UI Optimised Heating
  'daikin-ftxtm30r': { heat: [0.7, 6.7], cool: [0.8, 4.4] },
  'daikin-ftxtm40r': { heat: [0.8, 7.2], cool: [0.8, 4.7] },
  // Daikin UI Consoles Perfera
  'daikin-fvxm25a': { heat: [1.3, 4.7], cool: [1.3, 3.0] },
  'daikin-fvxm35a': { heat: [1.4, 5.8], cool: [1.4, 3.8] },
  'daikin-fvxm50a': { heat: [1.4, 8.1], cool: [1.4, 5.8] },
  // Daikin UI Gainables FDXM
  'daikin-fdxm25f9': { heat: [1.3, 4.5], cool: [1.3, 3.0] },
  'daikin-fdxm35f9': { heat: [1.4, 5.0], cool: [1.4, 3.8] },
  'daikin-fdxm50f9': { heat: [1.7, 7.0], cool: [1.7, 5.3] },
  'daikin-fdxm60f9': { heat: [1.7, 8.0], cool: [1.7, 6.5] },

  // Hitachi UI Muraux airHome 600 / 400 Large
  'hitachi-rak-vj18rhae': { heat: [0.9, 3.4], cool: [0.9, 2.5] },
  'hitachi-rak-vj25rhae': { heat: [0.9, 4.4], cool: [0.9, 3.1] },
  'hitachi-rak-vj35rhae': { heat: [0.9, 5.0], cool: [0.9, 4.0] },
  'hitachi-rak-vj42rhae': { heat: [0.9, 6.0], cool: [1.7, 5.0] },
  'hitachi-rak-vj50rhae': { heat: [1.9, 6.8], cool: [1.9, 5.4] },
  'hitachi-rak-dj60rhae': { heat: [1.9, 8.0], cool: [1.9, 6.6] },
  'hitachi-rak-dj70rhae': { heat: [2.2, 9.0], cool: [2.2, 7.8] },
  // Hitachi UI Muraux airHome 800
  'hitachi-rak-xj25rhae': { heat: [0.9, 4.4], cool: [0.9, 3.1] },
  'hitachi-rak-xj35rhae': { heat: [0.9, 5.0], cool: [0.9, 4.0] },
  'hitachi-rak-xj50rhae': { heat: [1.2, 7.0], cool: [1.2, 5.8] },
  // Hitachi UI Consoles Shirokuma
  'hitachi-raf-25rxe': { heat: [0.9, 4.4], cool: [0.9, 3.1] },
  'hitachi-raf-35rxe': { heat: [0.9, 5.2], cool: [0.9, 4.0] },
  'hitachi-raf-50rxe': { heat: [1.1, 7.0], cool: [1.1, 5.2] },
  // Hitachi UI Gainables RAD
  'hitachi-rad-25rpe': { heat: [0.9, 4.8], cool: [0.9, 3.1] },
  'hitachi-rad-35rpe': { heat: [0.9, 5.5], cool: [0.9, 4.0] },
  'hitachi-rad-50rpe': { heat: [1.2, 6.8], cool: [1.2, 5.8] },
  'hitachi-rad-60rpe': { heat: [1.5, 8.0], cool: [1.5, 6.5] },

  // Daikin UE Monosplits RXM-A & RXTM-R
  'daikin-rxm20a': { heat: [0.8, 4.1], cool: [1.3, 2.6] },
  'daikin-rxm25a': { heat: [0.8, 5.0], cool: [1.3, 3.2] },
  'daikin-rxm35a': { heat: [0.8, 5.5], cool: [1.4, 4.0] },
  'daikin-rxm42a': { heat: [1.3, 6.0], cool: [1.7, 5.0] },
  'daikin-rxm50a': { heat: [1.7, 6.5], cool: [1.7, 6.0] },
  'daikin-rxm60a': { heat: [1.7, 8.0], cool: [1.7, 7.0] },
  'daikin-rxm71a': { heat: [2.3, 9.0], cool: [2.3, 8.5] },
  'daikin-rxtm30r': { heat: [0.7, 6.7], cool: [0.8, 4.4] },
  'daikin-rxtm40r': { heat: [0.8, 7.2], cool: [0.8, 4.7] },

  // Daikin UE Multisplits MXM-A (planchers bas chauffage issus des Data Books Daikin)
  'daikin-2mxm40a': { heat: [1.2, 5.0], cool: [1.4, 4.6] },
  'daikin-2mxm50a': { heat: [1.2, 5.8], cool: [1.4, 5.6] },
  'daikin-3mxm52a': { heat: [1.4, 8.0], cool: [1.7, 6.8] },
  'daikin-3mxm68a': { heat: [1.7, 10.6], cool: [2.0, 8.3] },
  'daikin-4mxm68a': { heat: [1.7, 10.6], cool: [2.0, 8.3] },
  'daikin-4mxm80a': { heat: [2.0, 11.2], cool: [2.4, 9.6] },
  'daikin-5mxm90a': { heat: [2.3, 11.65], cool: [2.6, 10.4] },

  // Hitachi UE Monosplits airHome 600 / 800 / Console / Gainable
  'hitachi-rac-vj18whae': { heat: [0.9, 3.4], cool: [0.9, 2.5] },
  'hitachi-rac-vj25whae': { heat: [0.9, 4.4], cool: [0.9, 3.1] },
  'hitachi-rac-vj35whae': { heat: [0.9, 5.0], cool: [0.9, 4.0] },
  'hitachi-rac-vj42whae': { heat: [0.9, 6.0], cool: [1.7, 5.0] },
  'hitachi-rac-vj50whae': { heat: [1.9, 6.8], cool: [1.9, 5.4] },
  'hitachi-rac-vj60whae': { heat: [1.9, 8.0], cool: [1.9, 6.6] },
  'hitachi-rac-dj70whae': { heat: [2.2, 9.0], cool: [2.2, 7.8] },
  'hitachi-rac-xj25whae': { heat: [0.9, 4.4], cool: [0.9, 3.1] },
  'hitachi-rac-xj35whae': { heat: [0.9, 5.0], cool: [0.9, 4.0] },
  'hitachi-rac-xj50whae': { heat: [1.2, 7.0], cool: [1.2, 5.8] },
  'hitachi-rac-25fxe': { heat: [0.9, 4.4], cool: [0.9, 3.1] },
  'hitachi-rac-35fxe': { heat: [0.9, 5.2], cool: [0.9, 4.0] },
  'hitachi-rac-50fxe': { heat: [1.1, 7.0], cool: [1.1, 5.2] },
  'hitachi-rac-25npe': { heat: [0.9, 4.8], cool: [0.9, 3.1] },
  'hitachi-rac-35npe': { heat: [0.9, 5.5], cool: [0.9, 4.0] },
  'hitachi-rac-50npe': { heat: [1.2, 6.8], cool: [1.2, 5.8] },
  'hitachi-rac-60npe': { heat: [1.5, 8.0], cool: [1.5, 6.5] },

  // Hitachi UE Multisplits airHome Multi Pro (RAM-G)
  'hitachi-ram-g40n2hae': { heat: [1.5, 5.5], cool: [1.5, 4.5] },
  'hitachi-ram-g53n2hae': { heat: [1.5, 7.2], cool: [1.5, 6.4] },
  'hitachi-ram-g55n3hae': { heat: [1.5, 7.2], cool: [1.5, 6.6] },
  'hitachi-ram-g68n3hae': { heat: [2.4, 9.5], cool: [2.4, 8.0] },
  'hitachi-ram-g70n4hae': { heat: [2.6, 9.5], cool: [2.4, 8.8] },
  'hitachi-ram-g90n5hae': { heat: [1.5, 11.5], cool: [1.5, 9.5] },
  'hitachi-ram-g110n5hae': { heat: [1.5, 12.7], cool: [2.6, 11.2] },
};

const RAW_INDOOR_CATALOG: RawHardwareIndoorSpec[] = [
  /* -------------------- DAIKIN : PERFERA MURAUX (FTXM-A / CTXM-A) -------------------- */
  {
    id: 'daikin-ctxm15a',
    brand: 'daikin',
    series: 'Perfera (Multisplit)',
    tier: 'balanced',
    model: 'CTXM15A',
    type: 'wall_split',
    ratedCoolKW: 1.5,
    ratedHeatKW: 2.0,
    minHeatW: 700,
    soundDbMin: 19,
    throwM: 4.0,
    multiOnly: true,
    highlights: ['Calibre dédié petites chambres (<14 m²)', '19 dB(A)', 'Flash Streamer + Wi-Fi'],
  },
  {
    id: 'daikin-ftxm20a',
    brand: 'daikin',
    series: 'Perfera',
    tier: 'balanced',
    model: 'FTXM20A',
    type: 'wall_split',
    ratedCoolKW: 2.0,
    ratedHeatKW: 2.5,
    minHeatW: 800,
    soundDbMin: 19,
    throwM: 4.5,
    pairedMonoOutdoorId: 'daikin-rxm20a',
    highlights: ['Heat Boost', 'Double volet chauffage sol', '19 dB(A) · Wi-Fi intégré'],
  },
  {
    id: 'daikin-ftxm25a',
    brand: 'daikin',
    series: 'Perfera',
    tier: 'balanced',
    model: 'FTXM25A',
    type: 'wall_split',
    ratedCoolKW: 2.5,
    ratedHeatKW: 2.8,
    minHeatW: 800,
    soundDbMin: 19,
    throwM: 5.0,
    pairedMonoOutdoorId: 'daikin-rxm25a',
    highlights: ['Heat Boost', 'Capteur présence 2 zones', '19 dB(A) · A+++/A+++'],
  },
  {
    id: 'daikin-ftxm35a',
    brand: 'daikin',
    series: 'Perfera',
    tier: 'balanced',
    model: 'FTXM35A',
    type: 'wall_split',
    ratedCoolKW: 3.5,
    ratedHeatKW: 4.0,
    minHeatW: 900,
    soundDbMin: 19,
    throwM: 6.0,
    pairedMonoOutdoorId: 'daikin-rxm35a',
    highlights: ['Heat Boost', 'Flux 3D anti-courant d’air', '19 dB(A) · A+++/A+++'],
  },
  {
    id: 'daikin-ftxm42a',
    brand: 'daikin',
    series: 'Perfera',
    tier: 'balanced',
    model: 'FTXM42A',
    type: 'wall_split',
    ratedCoolKW: 4.2,
    ratedHeatKW: 5.4,
    minHeatW: 1100,
    soundDbMin: 21,
    throwM: 6.8,
    pairedMonoOutdoorId: 'daikin-rxm42a',
    highlights: ['Forte réserve chauffage (5,4 kW)', 'Capteur 2 zones', '21 dB(A)'],
  },
  {
    id: 'daikin-ftxm50a',
    brand: 'daikin',
    series: 'Perfera',
    tier: 'balanced',
    model: 'FTXM50A',
    type: 'wall_split',
    ratedCoolKW: 5.0,
    ratedHeatKW: 5.8,
    minHeatW: 1300,
    soundDbMin: 24,
    throwM: 7.5,
    pairedMonoOutdoorId: 'daikin-rxm50a',
    highlights: ['Grand volume séjour/cuisine', 'Flux d’air 3D longue portée', '24 dB(A)'],
  },
  {
    id: 'daikin-ftxm60a',
    brand: 'daikin',
    series: 'Perfera',
    tier: 'balanced',
    model: 'FTXM60A',
    type: 'wall_split',
    ratedCoolKW: 6.0,
    ratedHeatKW: 7.0,
    minHeatW: 1500,
    soundDbMin: 27,
    throwM: 8.5,
    pairedMonoOutdoorId: 'daikin-rxm60a',
    highlights: ['Grande pièce de vie', 'Double volet chauffant', '27 dB(A)'],
  },
  {
    id: 'daikin-ftxm71a',
    brand: 'daikin',
    series: 'Perfera',
    tier: 'balanced',
    model: 'FTXM71A',
    type: 'wall_split',
    ratedCoolKW: 7.1,
    ratedHeatKW: 8.2,
    minHeatW: 1700,
    soundDbMin: 30,
    throwM: 9.2,
    pairedMonoOutdoorId: 'daikin-rxm71a',
    highlights: ['Très grand séjour ouvert', '8,2 kW chauffage nominal', '30 dB(A)'],
  },

  /* -------------------- DAIKIN : PERFERA OPTIMISED HEATING (GRAND FROID -25°C) -------------------- */
  {
    id: 'daikin-ftxtm30r',
    brand: 'daikin',
    series: 'Perfera Optimised Heating',
    tier: 'premium_heating',
    model: 'FTXTM30R',
    type: 'wall_split',
    ratedCoolKW: 3.0,
    ratedHeatKW: 3.2,
    minHeatW: 700,
    soundDbMin: 19,
    throwM: 5.8,
    pairedMonoOutdoorId: 'daikin-rxtm30r',
    highlights: ['100% puissance maintenue à -15°C', 'Garanti -25°C', 'Logic Cheminée · 19 dB(A)'],
  },
  {
    id: 'daikin-ftxtm40r',
    brand: 'daikin',
    series: 'Perfera Optimised Heating',
    tier: 'premium_heating',
    model: 'FTXTM40R',
    type: 'wall_split',
    ratedCoolKW: 4.0,
    ratedHeatKW: 4.0,
    minHeatW: 800,
    soundDbMin: 20,
    throwM: 6.8,
    pairedMonoOutdoorId: 'daikin-rxtm40r',
    highlights: ['100% puissance maintenue à -15°C', 'Garanti -25°C', 'SCOP 5,12 A+++'],
  },

  /* -------------------- DAIKIN : CONSOLES PERFERA (FVXM-A) -------------------- */
  {
    id: 'daikin-fvxm25a',
    brand: 'daikin',
    series: 'Perfera Console',
    tier: 'balanced',
    model: 'FVXM25A',
    type: 'console',
    ratedCoolKW: 2.5,
    ratedHeatKW: 3.4,
    minHeatW: 1100,
    soundDbMin: 19,
    throwM: 4.8,
    pairedMonoOutdoorId: 'daikin-rxm25a',
    highlights: ['Double flux bas + haut (effet radiateur)', 'Heat Plus rayonnant', '19 dB(A)'],
  },
  {
    id: 'daikin-fvxm35a',
    brand: 'daikin',
    series: 'Perfera Console',
    tier: 'balanced',
    model: 'FVXM35A',
    type: 'console',
    ratedCoolKW: 3.5,
    ratedHeatKW: 4.5,
    minHeatW: 1200,
    soundDbMin: 20,
    throwM: 5.5,
    pairedMonoOutdoorId: 'daikin-rxm35a',
    highlights: ['Double flux sol + haut', 'Confort chauffage pied-sol optimal', '20 dB(A)'],
  },
  {
    id: 'daikin-fvxm50a',
    brand: 'daikin',
    series: 'Perfera Console',
    tier: 'balanced',
    model: 'FVXM50A',
    type: 'console',
    ratedCoolKW: 5.0,
    ratedHeatKW: 5.8,
    minHeatW: 1400,
    soundDbMin: 27,
    throwM: 6.5,
    pairedMonoOutdoorId: 'daikin-rxm50a',
    highlights: ['Double flux bas + haut', 'Idéal remplacement radiateur séjour', '27 dB(A)'],
  },

  /* -------------------- DAIKIN : GAINABLES EXTRA-PLATS (FDXM-F9) -------------------- */
  {
    id: 'daikin-fdxm25f9',
    brand: 'daikin',
    series: 'Gainable FDXM',
    tier: 'balanced',
    model: 'FDXM25F9',
    type: 'ducted',
    ratedCoolKW: 2.4,
    ratedHeatKW: 3.2,
    minHeatW: 1100,
    soundDbMin: 27,
    throwM: 5.5,
    pairedMonoOutdoorId: 'daikin-rxm25a',
    highlights: ['Extra-plat 200 mm (faux-plafond)', 'Invisible (grilles)', 'Pression statique 40 Pa'],
  },
  {
    id: 'daikin-fdxm35f9',
    brand: 'daikin',
    series: 'Gainable FDXM',
    tier: 'balanced',
    model: 'FDXM35F9',
    type: 'ducted',
    ratedCoolKW: 3.4,
    ratedHeatKW: 4.0,
    minHeatW: 1200,
    soundDbMin: 27,
    throwM: 6.2,
    pairedMonoOutdoorId: 'daikin-rxm35a',
    highlights: ['Extra-plat 200 mm', 'Diffusion multi-bouches possible', '27 dB(A)'],
  },
  {
    id: 'daikin-fdxm50f9',
    brand: 'daikin',
    series: 'Gainable FDXM',
    tier: 'balanced',
    model: 'FDXM50F9',
    type: 'ducted',
    ratedCoolKW: 5.0,
    ratedHeatKW: 5.8,
    minHeatW: 1500,
    soundDbMin: 30,
    throwM: 7.2,
    pairedMonoOutdoorId: 'daikin-rxm50a',
    highlights: ['Extra-plat 200 mm', 'Idéal zone nuit ou séjour entier', '30 dB(A)'],
  },
  {
    id: 'daikin-fdxm60f9',
    brand: 'daikin',
    series: 'Gainable FDXM',
    tier: 'balanced',
    model: 'FDXM60F9',
    type: 'ducted',
    ratedCoolKW: 6.0,
    ratedHeatKW: 7.0,
    minHeatW: 1700,
    soundDbMin: 30,
    throwM: 8.0,
    pairedMonoOutdoorId: 'daikin-rxm60a',
    highlights: ['Extra-plat 200 mm', 'Couverture grand étage en gainable', '30 dB(A)'],
  },

  /* -------------------- HITACHI : airHome 600 MURAUX (RAK-VJ..RHAE — COMPATIBLES RAM-G) -------------------- */
  {
    id: 'hitachi-rak-vj18rhae',
    brand: 'hitachi',
    series: 'airHome 600',
    tier: 'balanced',
    model: 'RAK-VJ18RHAE',
    type: 'wall_split',
    ratedCoolKW: 1.8,
    ratedHeatKW: 2.5,
    minHeatW: 850,
    soundDbMin: 19,
    throwM: 4.2,
    pairedMonoOutdoorId: 'hitachi-rac-vj18whae',
    highlights: ['Compatible RAM-G Multi Pro', 'FrostWash + Mold Guard', '19 dB(A) · Wi-Fi intégré'],
  },
  {
    id: 'hitachi-rak-vj25rhae',
    brand: 'hitachi',
    series: 'airHome 600',
    tier: 'balanced',
    model: 'RAK-VJ25RHAE',
    type: 'wall_split',
    ratedCoolKW: 2.5,
    ratedHeatKW: 3.4,
    minHeatW: 900,
    soundDbMin: 19,
    throwM: 5.0,
    pairedMonoOutdoorId: 'hitachi-rac-vj25whae',
    highlights: ['Forte puissance chaud (3,4 kW)', 'Compatible RAM-G Multi Pro', '19 dB(A) · FrostWash'],
  },
  {
    id: 'hitachi-rak-vj35rhae',
    brand: 'hitachi',
    series: 'airHome 600',
    tier: 'balanced',
    model: 'RAK-VJ35RHAE',
    type: 'wall_split',
    ratedCoolKW: 3.5,
    ratedHeatKW: 4.2,
    minHeatW: 950,
    soundDbMin: 20,
    throwM: 6.0,
    pairedMonoOutdoorId: 'hitachi-rac-vj35whae',
    highlights: ['Chauffage principal 4,2 kW', 'Compatible RAM-G Multi Pro', '20 dB(A) · A+++/A++'],
  },
  {
    id: 'hitachi-rak-vj42rhae',
    brand: 'hitachi',
    series: 'airHome 600',
    tier: 'balanced',
    model: 'RAK-VJ42RHAE',
    type: 'wall_split',
    ratedCoolKW: 4.2,
    ratedHeatKW: 5.4,
    minHeatW: 1100,
    soundDbMin: 22,
    throwM: 6.8,
    pairedMonoOutdoorId: 'hitachi-rac-vj42whae',
    highlights: ['5,4 kW chauffage nominal', 'Compatible RAM-G + Smart Eco', '22 dB(A)'],
  },
  {
    id: 'hitachi-rak-vj50rhae',
    brand: 'hitachi',
    series: 'airHome 600',
    tier: 'balanced',
    model: 'RAK-VJ50RHAE',
    type: 'wall_split',
    ratedCoolKW: 5.0,
    ratedHeatKW: 6.0,
    minHeatW: 1300,
    soundDbMin: 25,
    throwM: 7.5,
    pairedMonoOutdoorId: 'hitachi-rac-vj50whae',
    highlights: ['Grand séjour (6,0 kW chaud)', 'Compatible RAM-G Multi Pro', '25 dB(A) · FrostWash'],
  },
  {
    id: 'hitachi-rak-dj60rhae',
    brand: 'hitachi',
    series: 'airHome 400 / 600 Large',
    tier: 'balanced',
    model: 'RAK-VJ60RHAE',
    type: 'wall_split',
    ratedCoolKW: 6.0,
    ratedHeatKW: 7.0,
    minHeatW: 1600,
    soundDbMin: 28,
    throwM: 8.5,
    pairedMonoOutdoorId: 'hitachi-rac-vj60whae',
    highlights: ['Grande pièce ouverte 7,0 kW chaud', 'Compatible RAM-G Multi Pro', '28 dB(A)'],
  },
  {
    id: 'hitachi-rak-dj70rhae',
    brand: 'hitachi',
    series: 'airHome 400 Large',
    tier: 'balanced',
    model: 'RAK-DJ70RHAE',
    type: 'wall_split',
    ratedCoolKW: 7.0,
    ratedHeatKW: 8.0,
    minHeatW: 1800,
    soundDbMin: 30,
    throwM: 9.0,
    pairedMonoOutdoorId: 'hitachi-rac-dj70whae',
    highlights: ['Très grand séjour 8,0 kW chaud', 'Compatible RAM-G Multi Pro', '30 dB(A)'],
  },

  /* -------------------- HITACHI : airHome 800 MURAUX (RAK-XJ..RHAE — PREMIUM CHAUFFAGE) -------------------- */
  {
    id: 'hitachi-rak-xj25rhae',
    brand: 'hitachi',
    series: 'airHome 800',
    tier: 'premium_heating',
    model: 'RAK-XJ25RHAE',
    type: 'wall_split',
    ratedCoolKW: 2.5,
    ratedHeatKW: 3.2,
    minHeatW: 800,
    soundDbMin: 19,
    throwM: 5.2,
    pairedMonoOutdoorId: 'hitachi-rac-xj25whae',
    highlights: ['Gamme phare chauffage (-20°C)', 'Compatible RAM-G · SCOP 5,20 A+++', 'FrostWash 3.0 · 19 dB(A)'],
  },
  {
    id: 'hitachi-rak-xj35rhae',
    brand: 'hitachi',
    series: 'airHome 800',
    tier: 'premium_heating',
    model: 'RAK-XJ35RHAE',
    type: 'wall_split',
    ratedCoolKW: 3.5,
    ratedHeatKW: 4.0,
    minHeatW: 850,
    soundDbMin: 19,
    throwM: 6.2,
    pairedMonoOutdoorId: 'hitachi-rac-xj35whae',
    highlights: ['Chauffage garanti -20°C', 'Compatible RAM-G · SCOP 5,10 A+++', 'Capteur Smart Eco'],
  },
  {
    id: 'hitachi-rak-xj50rhae',
    brand: 'hitachi',
    series: 'airHome 800',
    tier: 'premium_heating',
    model: 'RAK-XJ50RHAE',
    type: 'wall_split',
    ratedCoolKW: 5.0,
    ratedHeatKW: 6.0,
    minHeatW: 1150,
    soundDbMin: 24,
    throwM: 7.8,
    pairedMonoOutdoorId: 'hitachi-rac-xj50whae',
    highlights: ['6,0 kW chaud garanti -20°C', 'Compatible RAM-G · SCOP 4,80 A++', 'FrostWash 3.0 · airCloud Go'],
  },

  /* -------------------- HITACHI : CONSOLES SHIROKUMA (RAF-RXE) -------------------- */
  {
    id: 'hitachi-raf-25rxe',
    brand: 'hitachi',
    series: 'Shirokuma Console',
    tier: 'balanced',
    model: 'RAF-25RXE',
    type: 'console',
    ratedCoolKW: 2.5,
    ratedHeatKW: 3.4,
    minHeatW: 1100,
    soundDbMin: 20,
    throwM: 4.8,
    pairedMonoOutdoorId: 'hitachi-rac-25fxe',
    highlights: ['Double soufflage bas + haut', 'Confort type radiateur au sol', '20 dB(A)'],
  },
  {
    id: 'hitachi-raf-35rxe',
    brand: 'hitachi',
    series: 'Shirokuma Console',
    tier: 'balanced',
    model: 'RAF-35RXE',
    type: 'console',
    ratedCoolKW: 3.5,
    ratedHeatKW: 4.2,
    minHeatW: 1200,
    soundDbMin: 20,
    throwM: 5.5,
    pairedMonoOutdoorId: 'hitachi-rac-35fxe',
    highlights: ['Double soufflage bas + haut', 'Idéal allège sous fenêtre', '20 dB(A)'],
  },
  {
    id: 'hitachi-raf-50rxe',
    brand: 'hitachi',
    series: 'Shirokuma Console',
    tier: 'balanced',
    model: 'RAF-50RXE',
    type: 'console',
    ratedCoolKW: 5.0,
    ratedHeatKW: 6.0,
    minHeatW: 1400,
    soundDbMin: 24,
    throwM: 6.5,
    pairedMonoOutdoorId: 'hitachi-rac-50fxe',
    highlights: ['6,0 kW chaud au ras du sol', 'Idéal grande pièce de vie', '24 dB(A)'],
  },

  /* -------------------- HITACHI : GAINABLES COMPACTS (RAD-RPE) -------------------- */
  {
    id: 'hitachi-rad-25rpe',
    brand: 'hitachi',
    series: 'Gainable RAD',
    tier: 'balanced',
    model: 'RAD-25RPE',
    type: 'ducted',
    ratedCoolKW: 2.5,
    ratedHeatKW: 3.5,
    minHeatW: 1100,
    soundDbMin: 28,
    throwM: 5.5,
    pairedMonoOutdoorId: 'hitachi-rac-25npe',
    highlights: ['Compact 235 mm', 'Pompe condensats intégrée', '28 dB(A)'],
  },
  {
    id: 'hitachi-rad-35rpe',
    brand: 'hitachi',
    series: 'Gainable RAD',
    tier: 'balanced',
    model: 'RAD-35RPE',
    type: 'ducted',
    ratedCoolKW: 3.5,
    ratedHeatKW: 4.8,
    minHeatW: 1200,
    soundDbMin: 29,
    throwM: 6.2,
    pairedMonoOutdoorId: 'hitachi-rac-35npe',
    highlights: ['Compact 235 mm', '4,8 kW chauffage', 'Pompe condensats intégrée'],
  },
  {
    id: 'hitachi-rad-50rpe',
    brand: 'hitachi',
    series: 'Gainable RAD',
    tier: 'balanced',
    model: 'RAD-50RPE',
    type: 'ducted',
    ratedCoolKW: 5.0,
    ratedHeatKW: 6.0,
    minHeatW: 1500,
    soundDbMin: 30,
    throwM: 7.2,
    pairedMonoOutdoorId: 'hitachi-rac-50npe',
    highlights: ['Compact 235 mm', 'Diffusion multi-pièces', 'Pompe condensats intégrée'],
  },
  {
    id: 'hitachi-rad-60rpe',
    brand: 'hitachi',
    series: 'Gainable RAD',
    tier: 'balanced',
    model: 'RAD-60RPE',
    type: 'ducted',
    ratedCoolKW: 6.0,
    ratedHeatKW: 7.0,
    minHeatW: 1700,
    soundDbMin: 31,
    throwM: 8.0,
    pairedMonoOutdoorId: 'hitachi-rac-60npe',
    highlights: ['Compact 235 mm', '7,0 kW chauffage pour grand volume', 'Pression statique 70 Pa'],
  },
];

const RAW_OUTDOOR_CATALOG: RawHardwareOutdoorSpec[] = [
  /* -------------------- DAIKIN : MONOSPLITS RXM-A (PERFERA) -------------------- */
  {
    id: 'daikin-rxm20a',
    brand: 'daikin',
    series: 'Perfera Mono',
    tier: 'balanced',
    model: 'RXM20A',
    maxPorts: 1,
    ratedCoolKW: 2.0,
    ratedHeatKW: 2.5,
    heatAtMinus7KW: 1.9,
    minPowerW: 800,
    minOperatingTempC: -20,
    scop: 5.2,
    seer: 9.47,
    energyClassHeat: 'A+++',
    energyClassCool: 'A+++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.0,
    soundDbOut: 46,
    highlights: ['Garanti -20°C en chauffage', 'SCOP 5,20 (A+++)', '1,9 kW réels à -7°C (Eurovent)'],
  },
  {
    id: 'daikin-rxm25a',
    brand: 'daikin',
    series: 'Perfera Mono',
    tier: 'balanced',
    model: 'RXM25A',
    maxPorts: 1,
    ratedCoolKW: 2.5,
    ratedHeatKW: 2.8,
    heatAtMinus7KW: 2.2,
    minPowerW: 800,
    minOperatingTempC: -20,
    scop: 5.2,
    seer: 9.47,
    energyClassHeat: 'A+++',
    energyClassCool: 'A+++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.0,
    soundDbOut: 46,
    highlights: ['Garanti -20°C en chauffage', 'SCOP 5,20 (A+++)', '2,2 kW à -7°C (Pdh Eurovent 2,13 kW)'],
  },
  {
    id: 'daikin-rxm35a',
    brand: 'daikin',
    series: 'Perfera Mono',
    tier: 'balanced',
    model: 'RXM35A',
    maxPorts: 1,
    ratedCoolKW: 3.5,
    ratedHeatKW: 4.0,
    heatAtMinus7KW: 2.6,
    minPowerW: 900,
    minOperatingTempC: -20,
    scop: 5.2,
    seer: 9.25,
    energyClassHeat: 'A+++',
    energyClassCool: 'A+++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.0,
    soundDbOut: 49,
    highlights: ['Garanti -20°C en chauffage', 'SCOP 5,20 (A+++)', '2,6 kW à -7°C (Pdesignh Eurovent 2,5 kW)'],
  },
  {
    id: 'daikin-rxm42a',
    brand: 'daikin',
    series: 'Perfera Mono',
    tier: 'balanced',
    model: 'RXM42A',
    maxPorts: 1,
    ratedCoolKW: 4.2,
    ratedHeatKW: 5.4,
    heatAtMinus7KW: 3.7,
    minPowerW: 1100,
    minOperatingTempC: -20,
    scop: 5.0,
    seer: 8.11,
    energyClassHeat: 'A++',
    energyClassCool: 'A++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.0,
    soundDbOut: 48,
    highlights: ['Garanti -20°C en chauffage', '3,7 kW réels à -7°C (dégivrage inclus)', 'SCOP 5,00'],
  },
  {
    id: 'daikin-rxm50a',
    brand: 'daikin',
    series: 'Perfera Mono',
    tier: 'balanced',
    model: 'RXM50A',
    maxPorts: 1,
    ratedCoolKW: 5.0,
    ratedHeatKW: 5.8,
    heatAtMinus7KW: 4.1,
    minPowerW: 1300,
    minOperatingTempC: -20,
    scop: 4.8,
    seer: 7.8,
    energyClassHeat: 'A++',
    energyClassCool: 'A++',
    maxSinglePipeM: 30,
    maxTotalPipeM: 30,
    maxElevDiffM: 20,
    maxDiversityRatio: 1.0,
    soundDbOut: 49,
    highlights: ['Garanti -20°C en chauffage', 'Liaisons jusqu’à 30 m', '4,1 kW à -7°C (Pdh Eurovent 4,09 kW)'],
  },
  {
    id: 'daikin-rxm60a',
    brand: 'daikin',
    series: 'Perfera Mono',
    tier: 'balanced',
    model: 'RXM60A',
    maxPorts: 1,
    ratedCoolKW: 6.0,
    ratedHeatKW: 7.0,
    heatAtMinus7KW: 4.9,
    minPowerW: 1500,
    minOperatingTempC: -20,
    scop: 4.3,
    seer: 6.9,
    energyClassHeat: 'A+',
    energyClassCool: 'A++',
    maxSinglePipeM: 30,
    maxTotalPipeM: 30,
    maxElevDiffM: 20,
    maxDiversityRatio: 1.0,
    soundDbOut: 49,
    highlights: ['Garanti -20°C en chauffage', 'Liaisons jusqu’à 30 m', '4,9 kW réels à -7°C'],
  },
  {
    id: 'daikin-rxm71a',
    brand: 'daikin',
    series: 'Perfera Mono',
    tier: 'balanced',
    model: 'RXM71A',
    maxPorts: 1,
    ratedCoolKW: 7.1,
    ratedHeatKW: 8.2,
    heatAtMinus7KW: 5.7,
    minPowerW: 1700,
    minOperatingTempC: -20,
    scop: 4.1,
    seer: 6.2,
    energyClassHeat: 'A+',
    energyClassCool: 'A++',
    maxSinglePipeM: 30,
    maxTotalPipeM: 30,
    maxElevDiffM: 20,
    maxDiversityRatio: 1.0,
    soundDbOut: 52,
    highlights: ['Garanti -20°C en chauffage', '5,7 kW réels à -7°C', 'Liaisons 30 m'],
  },

  /* -------------------- DAIKIN : OPTIMISED HEATING MONO (-25°C) -------------------- */
  {
    id: 'daikin-rxtm30r',
    brand: 'daikin',
    series: 'Perfera Optimised Heating',
    tier: 'premium_heating',
    model: 'RXTM30R',
    maxPorts: 1,
    ratedCoolKW: 3.0,
    ratedHeatKW: 3.2,
    heatAtMinus7KW: 3.2,
    minPowerW: 700,
    minOperatingTempC: -25,
    scop: 5.12,
    seer: 7.6,
    energyClassHeat: 'A+++',
    energyClassCool: 'A++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.0,
    soundDbOut: 47,
    highlights: ['Spécial Grand Froid (-25°C)', '100% puissance à -15°C', 'Échangeur suspendu sans givrage bac'],
  },
  {
    id: 'daikin-rxtm40r',
    brand: 'daikin',
    series: 'Perfera Optimised Heating',
    tier: 'premium_heating',
    model: 'RXTM40R',
    maxPorts: 1,
    ratedCoolKW: 4.0,
    ratedHeatKW: 4.0,
    heatAtMinus7KW: 4.0,
    minPowerW: 800,
    minOperatingTempC: -25,
    scop: 5.12,
    seer: 7.6,
    energyClassHeat: 'A+++',
    energyClassCool: 'A++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.0,
    soundDbOut: 49,
    highlights: ['Spécial Grand Froid (-25°C)', '4,0 kW maintenus jusqu’à -15°C', 'SCOP 5,12 A+++'],
  },

  /* -------------------- DAIKIN : MULTISPLITS MXM-A (R-32) -------------------- */
  {
    id: 'daikin-2mxm40a',
    brand: 'daikin',
    series: 'Multisplit MXM-A',
    tier: 'balanced',
    model: '2MXM40A',
    maxPorts: 2,
    ratedCoolKW: 4.0,
    ratedHeatKW: 4.6,
    heatAtMinus7KW: 3.2,
    minPowerW: 1100,
    minOperatingTempC: -15,
    scop: 4.64,
    seer: 8.53,
    energyClassHeat: 'A++',
    energyClassCool: 'A+++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 30,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.45,
    soundDbOut: 46,
    highlights: ['Bi-split A+++/A++', '3,2 kW à -7°C · SCOP 4,64', 'Garanti -15°C chauffage'],
  },
  {
    id: 'daikin-2mxm50a',
    brand: 'daikin',
    series: 'Multisplit MXM-A',
    tier: 'balanced',
    model: '2MXM50A',
    maxPorts: 2,
    ratedCoolKW: 5.0,
    ratedHeatKW: 5.6,
    heatAtMinus7KW: 3.9,
    minPowerW: 1200,
    minOperatingTempC: -15,
    scop: 4.61,
    seer: 8.53,
    energyClassHeat: 'A++',
    energyClassCool: 'A+++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 30,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.45,
    soundDbOut: 48,
    highlights: ['Bi-split (5,6 kW nom · 3,9 kW à -7°C)', 'SCOP 4,61 · SEER 8,53', 'Garanti -15°C'],
  },
  {
    id: 'daikin-3mxm52a',
    brand: 'daikin',
    series: 'Multisplit MXM-A',
    tier: 'balanced',
    model: '3MXM52A',
    maxPorts: 3,
    ratedCoolKW: 5.2,
    ratedHeatKW: 6.8,
    heatAtMinus7KW: 4.6,
    minPowerW: 1400,
    minOperatingTempC: -15,
    scop: 4.65,
    seer: 8.55,
    energyClassHeat: 'A++',
    energyClassCool: 'A+++',
    maxSinglePipeM: 25,
    maxTotalPipeM: 50,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.45,
    soundDbOut: 46,
    highlights: ['Tri-split (6,8 kW nom · 4,6 kW à -7°C Eurovent)', 'SCOP 4,65 A++', 'Liaisons jusqu’à 50 m cumulés'],
  },
  {
    id: 'daikin-3mxm68a',
    brand: 'daikin',
    series: 'Multisplit MXM-A',
    tier: 'balanced',
    model: '3MXM68A',
    maxPorts: 3,
    ratedCoolKW: 6.8,
    ratedHeatKW: 8.6,
    heatAtMinus7KW: 5.8,
    minPowerW: 1650,
    minOperatingTempC: -15,
    scop: 4.2,
    seer: 7.9,
    energyClassHeat: 'A+',
    energyClassCool: 'A++',
    maxSinglePipeM: 25,
    maxTotalPipeM: 50,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.45,
    soundDbOut: 48,
    highlights: ['Tri-split (8,6 kW nom · 5,8 kW à -7°C Eurovent)', 'Pdesignh ~5,6–6,0 kW', 'Idéal étage complet'],
  },
  {
    id: 'daikin-4mxm68a',
    brand: 'daikin',
    series: 'Multisplit MXM-A',
    tier: 'balanced',
    model: '4MXM68A',
    maxPorts: 4,
    ratedCoolKW: 6.8,
    ratedHeatKW: 8.6,
    heatAtMinus7KW: 5.8,
    minPowerW: 1700,
    minOperatingTempC: -15,
    scop: 4.24,
    seer: 8.03,
    energyClassHeat: 'A+',
    energyClassCool: 'A++',
    maxSinglePipeM: 25,
    maxTotalPipeM: 60,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.45,
    soundDbOut: 48,
    highlights: ['Quadri-split 8,6 kW nom · 5,8 kW à -7°C', 'Liaisons 60 m cumulés', 'Compatible Perfera + Console + Gainable'],
  },
  {
    id: 'daikin-4mxm80a',
    brand: 'daikin',
    series: 'Multisplit MXM-A',
    tier: 'balanced',
    model: '4MXM80A',
    maxPorts: 4,
    ratedCoolKW: 8.0,
    ratedHeatKW: 9.6,
    heatAtMinus7KW: 7.1,
    minPowerW: 1850,
    minOperatingTempC: -15,
    scop: 4.55,
    seer: 8.32,
    energyClassHeat: 'A+',
    energyClassCool: 'A++',
    maxSinglePipeM: 25,
    maxTotalPipeM: 70,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.45,
    soundDbOut: 49,
    highlights: ['Quadri-split haut rendement (SCOP 4,55)', '9,6 kW nom · 7,1 kW à -7°C Eurovent', 'Liaisons 70 m'],
  },
  {
    id: 'daikin-5mxm90a',
    brand: 'daikin',
    series: 'Multisplit MXM-A',
    tier: 'balanced',
    model: '5MXM90A',
    maxPorts: 5,
    ratedCoolKW: 9.0,
    ratedHeatKW: 10.4,
    heatAtMinus7KW: 7.6,
    minPowerW: 2100,
    minOperatingTempC: -15,
    scop: 4.47,
    seer: 7.83,
    energyClassHeat: 'A+',
    energyClassCool: 'A++',
    maxSinglePipeM: 25,
    maxTotalPipeM: 75,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.45,
    soundDbOut: 52,
    highlights: ['Penta-split 10,4 kW nom · 7,6 kW à -7°C', 'Jusqu’à 5 UI (75 m cumulés)', 'SCOP 4,47'],
  },

  /* -------------------- HITACHI : MONOSPLITS airHome 600 (RAC-VJ..WHAE) -------------------- */
  {
    id: 'hitachi-rac-vj18whae',
    brand: 'hitachi',
    series: 'airHome 600 Mono',
    tier: 'balanced',
    model: 'RAC-VJ18WHAE',
    maxPorts: 1,
    ratedCoolKW: 1.8,
    ratedHeatKW: 2.5,
    heatAtMinus7KW: 1.8,
    minPowerW: 850,
    minOperatingTempC: -15,
    scop: 4.9,
    seer: 8.5,
    energyClassHeat: 'A++',
    energyClassCool: 'A+++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 10,
    maxDiversityRatio: 1.0,
    soundDbOut: 46,
    highlights: ['Garanti -15°C chauffage', 'SCOP 4,90 A++ · 1,8 kW à -7°C', 'Très compact'],
  },
  {
    id: 'hitachi-rac-vj25whae',
    brand: 'hitachi',
    series: 'airHome 600 Mono',
    tier: 'balanced',
    model: 'RAC-VJ25WHAE',
    maxPorts: 1,
    ratedCoolKW: 2.5,
    ratedHeatKW: 3.4,
    heatAtMinus7KW: 2.4,
    minPowerW: 900,
    minOperatingTempC: -15,
    scop: 4.9,
    seer: 8.5,
    energyClassHeat: 'A++',
    energyClassCool: 'A+++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 10,
    maxDiversityRatio: 1.0,
    soundDbOut: 47,
    highlights: ['3,4 kW nom · 2,4 kW à -7°C', 'SCOP 4,90 A++ · SEER 8,50 A+++', 'Garanti -15°C'],
  },
  {
    id: 'hitachi-rac-vj35whae',
    brand: 'hitachi',
    series: 'airHome 600 Mono',
    tier: 'balanced',
    model: 'RAC-VJ35WHAE',
    maxPorts: 1,
    ratedCoolKW: 3.5,
    ratedHeatKW: 4.2,
    heatAtMinus7KW: 2.9,
    minPowerW: 950,
    minOperatingTempC: -15,
    scop: 4.9,
    seer: 8.5,
    energyClassHeat: 'A++',
    energyClassCool: 'A+++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 10,
    maxDiversityRatio: 1.0,
    soundDbOut: 48,
    highlights: ['4,2 kW nom · 2,9 kW à -7°C', 'SCOP 4,90 A++ · SEER 8,50 A+++', 'Garanti -15°C'],
  },
  {
    id: 'hitachi-rac-vj42whae',
    brand: 'hitachi',
    series: 'airHome 600 Mono',
    tier: 'balanced',
    model: 'RAC-VJ42WHAE',
    maxPorts: 1,
    ratedCoolKW: 4.2,
    ratedHeatKW: 5.4,
    heatAtMinus7KW: 3.7,
    minPowerW: 1100,
    minOperatingTempC: -15,
    scop: 4.6,
    seer: 7.8,
    energyClassHeat: 'A++',
    energyClassCool: 'A++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 10,
    maxDiversityRatio: 1.0,
    soundDbOut: 49,
    highlights: ['5,4 kW nom · 3,7 kW à -7°C', 'SCOP 4,60 A++', 'Garanti -15°C'],
  },
  {
    id: 'hitachi-rac-vj50whae',
    brand: 'hitachi',
    series: 'airHome 600 Mono',
    tier: 'balanced',
    model: 'RAC-VJ50WHAE',
    maxPorts: 1,
    ratedCoolKW: 5.0,
    ratedHeatKW: 6.0,
    heatAtMinus7KW: 4.2,
    minPowerW: 1300,
    minOperatingTempC: -15,
    scop: 4.6,
    seer: 7.5,
    energyClassHeat: 'A++',
    energyClassCool: 'A++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 10,
    maxDiversityRatio: 1.0,
    soundDbOut: 50,
    highlights: ['6,0 kW nom · 4,2 kW à -7°C', 'SCOP 4,60 A++', 'Garanti -15°C'],
  },
  {
    id: 'hitachi-rac-vj60whae',
    brand: 'hitachi',
    series: 'airHome 600 / Large Mono',
    tier: 'balanced',
    model: 'RAC-VJ60WHAE',
    maxPorts: 1,
    ratedCoolKW: 6.0,
    ratedHeatKW: 7.0,
    heatAtMinus7KW: 4.9,
    minPowerW: 1600,
    minOperatingTempC: -15,
    scop: 4.3,
    seer: 7.0,
    energyClassHeat: 'A+',
    energyClassCool: 'A++',
    maxSinglePipeM: 30,
    maxTotalPipeM: 30,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.0,
    soundDbOut: 51,
    highlights: ['7,0 kW nom · 4,9 kW à -7°C', 'Liaisons jusqu’à 30 m', 'Garanti -15°C'],
  },
  {
    id: 'hitachi-rac-dj70whae',
    brand: 'hitachi',
    series: 'airHome Large Mono',
    tier: 'balanced',
    model: 'RAC-DJ70WHAE',
    maxPorts: 1,
    ratedCoolKW: 7.0,
    ratedHeatKW: 8.0,
    heatAtMinus7KW: 5.5,
    minPowerW: 1800,
    minOperatingTempC: -15,
    scop: 4.2,
    seer: 6.8,
    energyClassHeat: 'A+',
    energyClassCool: 'A++',
    maxSinglePipeM: 30,
    maxTotalPipeM: 30,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.0,
    soundDbOut: 52,
    highlights: ['8,0 kW nom · 5,5 kW à -7°C', 'Liaisons 30 m', 'Garanti -15°C'],
  },

  /* -------------------- HITACHI : MONOSPLITS airHome 800 (RAC-XJ..WHAE — PREMIUM -20°C) -------------------- */
  {
    id: 'hitachi-rac-xj25whae',
    brand: 'hitachi',
    series: 'airHome 800 Mono',
    tier: 'premium_heating',
    model: 'RAC-XJ25WHAE',
    maxPorts: 1,
    ratedCoolKW: 2.5,
    ratedHeatKW: 3.2,
    heatAtMinus7KW: 2.7,
    minPowerW: 800,
    minOperatingTempC: -20,
    scop: 5.2,
    seer: 9.5,
    energyClassHeat: 'A+++',
    energyClassCool: 'A+++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 10,
    maxDiversityRatio: 1.0,
    soundDbOut: 46,
    highlights: ['Chauffage garanti -20°C', '2,7 kW maintenus à -7°C', 'SCOP 5,20 A+++ · SEER 9,50 A+++'],
  },
  {
    id: 'hitachi-rac-xj35whae',
    brand: 'hitachi',
    series: 'airHome 800 Mono',
    tier: 'premium_heating',
    model: 'RAC-XJ35WHAE',
    maxPorts: 1,
    ratedCoolKW: 3.5,
    ratedHeatKW: 4.0,
    heatAtMinus7KW: 3.3,
    minPowerW: 850,
    minOperatingTempC: -20,
    scop: 5.1,
    seer: 9.4,
    energyClassHeat: 'A+++',
    energyClassCool: 'A+++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 10,
    maxDiversityRatio: 1.0,
    soundDbOut: 47,
    highlights: ['Chauffage garanti -20°C', '3,3 kW maintenus à -7°C', 'SCOP 5,10 A+++ · SEER 9,40'],
  },
  {
    id: 'hitachi-rac-xj50whae',
    brand: 'hitachi',
    series: 'airHome 800 Mono',
    tier: 'premium_heating',
    model: 'RAC-XJ50WHAE',
    maxPorts: 1,
    ratedCoolKW: 5.0,
    ratedHeatKW: 6.0,
    heatAtMinus7KW: 4.9,
    minPowerW: 1150,
    minOperatingTempC: -20,
    scop: 4.8,
    seer: 8.2,
    energyClassHeat: 'A++',
    energyClassCool: 'A++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 10,
    maxDiversityRatio: 1.0,
    soundDbOut: 49,
    highlights: ['Chauffage garanti -20°C', '4,9 kW maintenus à -7°C', 'SCOP 4,80 A++'],
  },

  /* -------------------- HITACHI : MONOSPLITS CONSOLE & GAINABLE -------------------- */
  {
    id: 'hitachi-rac-25fxe',
    brand: 'hitachi',
    series: 'Shirokuma Console Mono',
    tier: 'balanced',
    model: 'RAC-25FXE',
    maxPorts: 1,
    ratedCoolKW: 2.5,
    ratedHeatKW: 3.4,
    heatAtMinus7KW: 2.4,
    minPowerW: 1100,
    minOperatingTempC: -15,
    scop: 4.6,
    seer: 7.4,
    energyClassHeat: 'A++',
    energyClassCool: 'A++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 10,
    maxDiversityRatio: 1.0,
    soundDbOut: 47,
    highlights: ['Groupe dédié Console Shirokuma', '2,4 kW à -7°C · SCOP 4,60 A++', 'Garanti -15°C'],
  },
  {
    id: 'hitachi-rac-35fxe',
    brand: 'hitachi',
    series: 'Shirokuma Console Mono',
    tier: 'balanced',
    model: 'RAC-35FXE',
    maxPorts: 1,
    ratedCoolKW: 3.5,
    ratedHeatKW: 4.2,
    heatAtMinus7KW: 3.0,
    minPowerW: 1200,
    minOperatingTempC: -15,
    scop: 4.6,
    seer: 7.3,
    energyClassHeat: 'A++',
    energyClassCool: 'A++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 10,
    maxDiversityRatio: 1.0,
    soundDbOut: 48,
    highlights: ['Groupe dédié Console Shirokuma', '3,0 kW à -7°C · SCOP 4,60 A++', 'Garanti -15°C'],
  },
  {
    id: 'hitachi-rac-50fxe',
    brand: 'hitachi',
    series: 'Shirokuma Console Mono',
    tier: 'balanced',
    model: 'RAC-50FXE',
    maxPorts: 1,
    ratedCoolKW: 5.0,
    ratedHeatKW: 6.0,
    heatAtMinus7KW: 4.3,
    minPowerW: 1400,
    minOperatingTempC: -15,
    scop: 4.3,
    seer: 6.8,
    energyClassHeat: 'A+',
    energyClassCool: 'A++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 10,
    maxDiversityRatio: 1.0,
    soundDbOut: 50,
    highlights: ['6,0 kW nom · 4,3 kW à -7°C', 'Garanti -15°C', 'Traitement anti-corrosion'],
  },
  {
    id: 'hitachi-rac-25npe',
    brand: 'hitachi',
    series: 'Gainable RAD Mono',
    tier: 'balanced',
    model: 'RAC-25NPE',
    maxPorts: 1,
    ratedCoolKW: 2.5,
    ratedHeatKW: 3.5,
    heatAtMinus7KW: 2.5,
    minPowerW: 1100,
    minOperatingTempC: -15,
    scop: 4.3,
    seer: 6.5,
    energyClassHeat: 'A+',
    energyClassCool: 'A++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 10,
    maxDiversityRatio: 1.0,
    soundDbOut: 47,
    highlights: ['Groupe mono pour gainable RAD', '2,5 kW à -7°C · SCOP 4,30 A+', 'Garanti -15°C'],
  },
  {
    id: 'hitachi-rac-35npe',
    brand: 'hitachi',
    series: 'Gainable RAD Mono',
    tier: 'balanced',
    model: 'RAC-35NPE',
    maxPorts: 1,
    ratedCoolKW: 3.5,
    ratedHeatKW: 4.8,
    heatAtMinus7KW: 3.3,
    minPowerW: 1200,
    minOperatingTempC: -15,
    scop: 4.3,
    seer: 6.4,
    energyClassHeat: 'A+',
    energyClassCool: 'A++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 10,
    maxDiversityRatio: 1.0,
    soundDbOut: 48,
    highlights: ['4,8 kW nom · 3,3 kW à -7°C', 'SCOP 4,30 A+', 'Garanti -15°C'],
  },
  {
    id: 'hitachi-rac-50npe',
    brand: 'hitachi',
    series: 'Gainable RAD Mono',
    tier: 'balanced',
    model: 'RAC-50NPE',
    maxPorts: 1,
    ratedCoolKW: 5.0,
    ratedHeatKW: 6.0,
    heatAtMinus7KW: 4.2,
    minPowerW: 1500,
    minOperatingTempC: -15,
    scop: 4.2,
    seer: 6.2,
    energyClassHeat: 'A+',
    energyClassCool: 'A++',
    maxSinglePipeM: 20,
    maxTotalPipeM: 20,
    maxElevDiffM: 10,
    maxDiversityRatio: 1.0,
    soundDbOut: 50,
    highlights: ['6,0 kW nom · 4,2 kW à -7°C', 'SCOP 4,20 A+', 'Garanti -15°C'],
  },
  {
    id: 'hitachi-rac-60npe',
    brand: 'hitachi',
    series: 'Gainable RAD Mono',
    tier: 'balanced',
    model: 'RAC-60NPE',
    maxPorts: 1,
    ratedCoolKW: 6.0,
    ratedHeatKW: 7.0,
    heatAtMinus7KW: 4.9,
    minPowerW: 1700,
    minOperatingTempC: -15,
    scop: 4.1,
    seer: 6.1,
    energyClassHeat: 'A+',
    energyClassCool: 'A++',
    maxSinglePipeM: 30,
    maxTotalPipeM: 30,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.0,
    soundDbOut: 51,
    highlights: ['7,0 kW nom · 4,9 kW à -7°C', 'Liaisons 30 m', 'Garanti -15°C'],
  },

  /* -------------------- HITACHI : MULTISPLITS airHome Multi Pro (RAM-G..N..HAE — NOUVELLE GÉNÉRATION) -------------------- */
  {
    id: 'hitachi-ram-g40n2hae',
    brand: 'hitachi',
    series: 'airHome Multi Pro (RAM-G)',
    tier: 'balanced',
    model: 'RAM-G40N2HAE',
    maxPorts: 2,
    ratedCoolKW: 4.0,
    ratedHeatKW: 5.0,
    heatAtMinus7KW: 3.4,
    minPowerW: 1150,
    minOperatingTempC: -15,
    scop: 4.6,
    seer: 8.5,
    energyClassHeat: 'A++',
    energyClassCool: 'A+++',
    maxSinglePipeM: 25,
    maxTotalPipeM: 35,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.45,
    soundDbOut: 48,
    highlights: ['Bi-split airHome Multi Pro (3,4 kW à -7°C)', '100 % compatible airHome 400 / 600 / 800 (RHAE)', 'SCOP 4,60 A++ · SEER 8,50 A+++'],
  },
  {
    id: 'hitachi-ram-g53n2hae',
    brand: 'hitachi',
    series: 'airHome Multi Pro (RAM-G)',
    tier: 'balanced',
    model: 'RAM-G53N2HAE',
    maxPorts: 2,
    ratedCoolKW: 5.3,
    ratedHeatKW: 6.8,
    heatAtMinus7KW: 4.5,
    minPowerW: 1300,
    minOperatingTempC: -15,
    scop: 4.6,
    seer: 8.5,
    energyClassHeat: 'A++',
    energyClassCool: 'A+++',
    maxSinglePipeM: 25,
    maxTotalPipeM: 35,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.45,
    soundDbOut: 49,
    highlights: ['Bi-split 6,8 kW nom · 4,5 kW à -7°C avec dégivrage', '100 % compatible airHome 400 / 600 / 800 (RHAE)', 'SCOP 4,60 A++ · Garanti -15°C'],
  },
  {
    id: 'hitachi-ram-g55n3hae',
    brand: 'hitachi',
    series: 'airHome Multi Pro (RAM-G)',
    tier: 'balanced',
    model: 'RAM-G55N3HAE',
    maxPorts: 3,
    ratedCoolKW: 5.5,
    ratedHeatKW: 6.8,
    heatAtMinus7KW: 4.5,
    minPowerW: 1350,
    minOperatingTempC: -15,
    scop: 4.6,
    seer: 8.5,
    energyClassHeat: 'A++',
    energyClassCool: 'A+++',
    maxSinglePipeM: 25,
    maxTotalPipeM: 50,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.45,
    soundDbOut: 49,
    highlights: ['Tri-split 6,8 kW nom · 4,5 kW max à -7°C (fiche Hitachi)', '100 % compatible airHome 400 / 600 / 800 (RHAE)', 'SCOP 4,60 A++ · SEER 8,50 A+++'],
  },
  {
    id: 'hitachi-ram-g68n3hae',
    brand: 'hitachi',
    series: 'airHome Multi Pro (RAM-G)',
    tier: 'balanced',
    model: 'RAM-G68N3HAE',
    maxPorts: 3,
    ratedCoolKW: 6.8,
    ratedHeatKW: 8.5,
    heatAtMinus7KW: 5.9,
    minPowerW: 1600,
    minOperatingTempC: -15,
    scop: 4.6,
    seer: 8.1,
    energyClassHeat: 'A++',
    energyClassCool: 'A++',
    maxSinglePipeM: 25,
    maxTotalPipeM: 60,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.45,
    soundDbOut: 50,
    highlights: ['Tri-split 8,5 kW nom · 5,9 kW à -7°C (Pdesignh Eurovent)', '100 % compatible airHome 400 / 600 / 800 (RHAE)', 'SCOP 4,60 A++ · Liaisons 60 m'],
  },
  {
    id: 'hitachi-ram-g70n4hae',
    brand: 'hitachi',
    series: 'airHome Multi Pro (RAM-G)',
    tier: 'balanced',
    model: 'RAM-G70N4HAE',
    maxPorts: 4,
    ratedCoolKW: 7.0,
    ratedHeatKW: 8.5,
    heatAtMinus7KW: 5.9,
    minPowerW: 1700,
    minOperatingTempC: -15,
    scop: 4.6,
    seer: 8.2,
    energyClassHeat: 'A++',
    energyClassCool: 'A++',
    maxSinglePipeM: 25,
    maxTotalPipeM: 60,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.45,
    soundDbOut: 50,
    highlights: ['Quadri-split 8,5 kW nom · 5,9 kW à -7°C (Pdesignh Eurovent)', 'Compatible airHome 400/600/800 + Console + Gainable', 'Liaisons 60 m'],
  },
  {
    id: 'hitachi-ram-g90n5hae',
    brand: 'hitachi',
    series: 'airHome Multi Pro (RAM-G)',
    tier: 'balanced',
    model: 'RAM-G90N5HAE',
    maxPorts: 5,
    ratedCoolKW: 8.5,
    ratedHeatKW: 10.0,
    heatAtMinus7KW: 7.0,
    minPowerW: 2000,
    minOperatingTempC: -15,
    scop: 4.3,
    seer: 7.9,
    energyClassHeat: 'A+',
    energyClassCool: 'A++',
    maxSinglePipeM: 25,
    maxTotalPipeM: 75,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.45,
    soundDbOut: 52,
    highlights: ['Penta-split 10,0 kW nom · 7,0 kW à -7°C', 'Compatible airHome 400 / 600 / 800 (RHAE)', 'Liaisons 75 m'],
  },
  {
    id: 'hitachi-ram-g110n5hae',
    brand: 'hitachi',
    series: 'airHome Multi Pro (RAM-G)',
    tier: 'balanced',
    model: 'RAM-G110N5HAE',
    maxPorts: 5,
    ratedCoolKW: 10.0,
    ratedHeatKW: 11.5,
    heatAtMinus7KW: 8.0,
    minPowerW: 2200,
    minOperatingTempC: -15,
    scop: 4.2,
    seer: 7.5,
    energyClassHeat: 'A+',
    energyClassCool: 'A++',
    maxSinglePipeM: 25,
    maxTotalPipeM: 75,
    maxElevDiffM: 15,
    maxDiversityRatio: 1.45,
    soundDbOut: 53,
    highlights: ['Penta-split 11,5 kW nom · 8,0 kW à -7°C', 'Compatible airHome RHAE', 'Liaisons 75 m'],
  },
];

export const HARDWARE_INDOOR_CATALOG: HardwareIndoorSpec[] = RAW_INDOOR_CATALOG.map((item) => {
  const mod = MODULATION_RANGES_KW[item.id] ?? {
    heat: [Number((item.minHeatW / 1000).toFixed(2)), Number((item.ratedHeatKW * 1.2).toFixed(2))],
    cool: [Number((item.minHeatW / 1000).toFixed(2)), Number((item.ratedCoolKW * 1.15).toFixed(2))],
  };
  return {
    ...item,
    heatModRangeKW: mod.heat,
    coolModRangeKW: mod.cool,
    minHeatW: Math.round(mod.heat[0] * 1000),
  };
});

export const HARDWARE_OUTDOOR_CATALOG: HardwareOutdoorSpec[] = RAW_OUTDOOR_CATALOG.map((item) => {
  const mod = MODULATION_RANGES_KW[item.id] ?? {
    heat: [Number((item.minPowerW / 1000).toFixed(2)), Number((item.ratedHeatKW * 1.15).toFixed(2))],
    cool: [Number((item.minPowerW / 1000).toFixed(2)), Number((item.ratedCoolKW * 1.15).toFixed(2))],
  };
  return {
    ...item,
    heatModRangeKW: mod.heat,
    coolModRangeKW: mod.cool,
    minPowerW: Math.round(mod.heat[0] * 1000),
  };
});

/* ============================================================================
 * FONCTIONS DE CALCUL ET DE CORRESPONDANCE MATÉRIEL
 * ========================================================================== */

function energyClassFromScop(scop: number): EnergyClass {
  if (scop >= 5.1) return 'A+++';
  if (scop >= 4.6) return 'A++';
  if (scop >= 4.0) return 'A+';
  return 'A';
}

function energyClassFromSeer(seer: number): EnergyClass {
  if (seer >= 8.5) return 'A+++';
  if (seer >= 6.1) return 'A++';
  if (seer >= 5.6) return 'A+';
  return 'A';
}

/**
 * Estime la puissance calorifique délivrée par l'UE à la température de base Tbase (°C)
 * en interpolant entre la puissance nominale (+7°C) et la puissance garantie à -7°C.
 */
export function estimateHeatAtTempKW(spec: HardwareOutdoorSpec, tExtC: number): number {
  if (tExtC >= 7) return spec.ratedHeatKW;
  if (tExtC >= -7) {
    // Interpolation linéaire entre +7°C et -7°C
    const ratio = (7 - tExtC) / 14;
    return Number((spec.ratedHeatKW - ratio * (spec.ratedHeatKW - spec.heatAtMinus7KW)).toFixed(2));
  }
  // En dessous de -7°C : décroissance plus faible sur les modèles Optimised Heating (-25°C)
  const dropPerDeg = spec.minOperatingTempC <= -25 ? 0.008 : 0.022;
  const below = Math.min(18, -7 - tExtC);
  const factor = Math.max(0.6, 1 - below * dropPerDeg);
  return Number((spec.heatAtMinus7KW * factor).toFixed(2));
}

/**
 * Sélectionne l'unité intérieure commerciale la plus proche pour une UI du configurateur.
 */
function pickBestIndoorSpec(
  brand: PacBrand,
  tier: HardwareTier,
  iu: IndoorUnit,
  isMulti: boolean,
  winterRequiredKW: number
): HardwareIndoorSpec {
  const candidates = HARDWARE_INDOOR_CATALOG.filter(
    (s) => s.brand === brand && s.type === iu.type && (isMulti || !s.multiOnly)
  );

  // En mode premium_heating sur muraux (en mono surtout, ou Hitachi airHome 800 qui fonctionne aussi en multi),
  // on privilégie les références premium si le calibre existe à +/- 0.6 kW.
  const preferredPool =
    tier === 'premium_heating' && iu.type === 'wall_split'
      ? candidates.filter((c) => {
          if (brand === 'daikin') {
            // FTXTM-R est monosplit dédié grand froid (3.0 & 4.0 kW)
            return !isMulti && c.tier === 'premium_heating';
          }
          return c.tier === 'premium_heating';
        })
      : [];

  const targetUiKW = getIndoorEffectiveKW(iu);

  const canUsePreferred =
    preferredPool.length > 0 &&
    preferredPool.some((c) => Math.abs(c.ratedCoolKW - targetUiKW) <= 0.65);

  const pool = canUsePreferred ? preferredPool : candidates.filter((c) => c.tier === 'balanced');
  const effectivePool = pool.length > 0 ? pool : candidates;

  let best = effectivePool[0];
  let bestScore = Infinity;

  for (const spec of effectivePool) {
    // Proximité sur la puissance utile choisie/modulée dans le configurateur (en privilégiant légèrement >= au besoin)
    const diffCool = spec.ratedCoolKW - targetUiKW;
    const coolPenalty = diffCool >= 0 ? diffCool * 1.0 : Math.abs(diffCool) * 1.45;
    // Vérification du besoin hiver
    const heatDeficit = Math.max(0, winterRequiredKW - spec.ratedHeatKW);
    const score = coolPenalty + heatDeficit * 1.2;
    if (score < bestScore) {
      bestScore = score;
      best = spec;
    }
  }

  return best;
}

/**
 * Sélectionne l'unité extérieure commerciale la plus proche pour un groupe UE + UI raccordées.
 */
function pickBestOutdoorSpec(
  brand: PacBrand,
  tier: HardwareTier,
  ou: OutdoorUnit,
  connectedIndoors: MatchedIndoorItem[],
  isMulti: boolean,
  sumWinterLossKW: number,
  sumWinterRequiredKW: number,
  tBaseC: number
): HardwareOutdoorSpec {
  // Cas MONOSPLIT (1 seule UI raccordée) : on choisit le groupe extérieur appairé officiel
  if (!isMulti && connectedIndoors.length === 1) {
    const pairedId = connectedIndoors[0].spec.pairedMonoOutdoorId;
    if (pairedId) {
      const exact = HARDWARE_OUTDOOR_CATALOG.find((o) => o.id === pairedId);
      if (exact) return exact;
    }
  }

  const requiredPorts = Math.max(1, connectedIndoors.length);
  const sumIndoorCoolKW = connectedIndoors.reduce((s, item) => s + item.spec.ratedCoolKW, 0);

  // Pool filtré (mono si 1 port, multi si >= 2 ports)
  const pool = HARDWARE_OUTDOOR_CATALOG.filter((o) => {
    if (o.brand !== brand) return false;
    if (isMulti) return o.maxPorts >= 2;
    return o.maxPorts === 1;
  });

  // 1) Filtrer les modèles qui ont assez de ports
  const portCompatible = pool.filter((o) => o.maxPorts >= requiredPorts);
  const searchPool = portCompatible.length > 0 ? portCompatible : pool;

  // Besoin chauffage cible pour choisir la bonne taille d'UE (respecte la modulation UE)
  const ouEffHeatKW = getOutdoorEffectiveHeatKW(ou);
  const minTargetHeatKW =
    tier === 'premium_heating'
      ? Math.max(ouEffHeatKW * 0.95, sumWinterRequiredKW * 1.05)
      : Math.max(ouEffHeatKW * 0.9, sumWinterRequiredKW * 0.95);

  // Trier par taille croissante (ports puis puissance chauffage)
  const sorted = [...searchPool].sort((a, b) => {
    if (a.ratedHeatKW !== b.ratedHeatKW) return a.ratedHeatKW - b.ratedHeatKW;
    return a.maxPorts - b.maxPorts;
  });

  // Chercher la plus petite UE qui valide : puissance nominale, foisonnement et puissance à Tbase
  const fullyCompliant = sorted.find((o) => {
    const diversityOk = !isMulti || sumIndoorCoolKW / Math.max(0.1, o.ratedCoolKW) <= o.maxDiversityRatio;
    const nominalHeatOk = o.ratedHeatKW >= minTargetHeatKW;
    const tBaseOk =
      tier === 'premium_heating'
        ? estimateHeatAtTempKW(o, tBaseC) >= sumWinterLossKW * 1.0
        : estimateHeatAtTempKW(o, tBaseC) >= sumWinterLossKW * 0.88;
    return diversityOk && nominalHeatOk && tBaseOk;
  });

  if (fullyCompliant) return fullyCompliant;

  // Sinon, plus petite UE qui valide au moins le foisonnement et la puissance nominale
  const nominalCompliant = sorted.find((o) => {
    const diversityOk = !isMulti || sumIndoorCoolKW / Math.max(0.1, o.ratedCoolKW) <= o.maxDiversityRatio;
    return diversityOk && o.ratedHeatKW >= minTargetHeatKW * 0.9;
  });

  if (nominalCompliant) return nominalCompliant;

  // Sinon, la plus puissante du catalogue (et des alertes expliqueront la limite)
  return sorted[sorted.length - 1];
}

/**
 * Calcule la recommandation commerciale complète pour une marque donnée (Daikin ou Hitachi)
 * à partir de la configuration actuelle du configurateur Implantation PAC.
 */
export function matchHardwareForBrand(
  brand: PacBrand,
  tier: HardwareTier,
  scenario: HouseScenario,
  layout: PacLayoutConfig,
  audit: PacInstallationAudit
): BrandHardwareRecommendation {
  const tBaseC = scenario.climate.tBase;
  const roomMap = new Map(layout.rooms.map((r) => [r.id, r]));
  const roomLoadMap = new Map(audit.rooms.map((r) => [r.roomId, r]));
  const iuAuditMap = new Map(audit.indoorAudits.map((a) => [a.unitId, a]));
  const ouAuditMap = new Map(audit.outdoorAudits.map((a) => [a.unitId, a]));

  const ouIds = new Set(layout.outdoorUnits.map((o) => o.id));
  const unassignedIndoors = layout.indoorUnits.filter((iu) => !ouIds.has(iu.outdoorUnitId));

  const groups: MatchedOutdoorGroup[] = [];
  const allIssues: HardwareIssue[] = [];

  if (unassignedIndoors.length > 0) {
    allIssues.push({
      severity: 'warning',
      title: `${unassignedIndoors.length} unité(s) intérieure(s) sans groupe extérieur`,
      detail: 'Raccordez chaque UI à une UE dans l’onglet Éléments pour obtenir la nomenclature complète.',
    });
  }

  for (const ou of layout.outdoorUnits) {
    const linkedIus = layout.indoorUnits.filter((iu) => iu.outdoorUnitId === ou.id);
    const isMulti = linkedIus.length >= 2 || (linkedIus.length === 0 && ou.maxPorts >= 2);
    const ouAudit = ouAuditMap.get(ou.id);

    const matchedIndoors: MatchedIndoorItem[] = linkedIus.map((iu) => {
      const servedIds = getIndoorServedRoomIds(iu);
      const servedRoomNames = servedIds
        .map((id) => roomMap.get(id)?.name)
        .filter((n): n is string => Boolean(n));

      // Part de charge thermique attribuée à cette UI (au prorata si plusieurs UI dans une même pièce)
      let winterRequiredW = 0;
      let summerRequiredW = 0;
      for (const rid of servedIds) {
        const load = roomLoadMap.get(rid);
        if (!load) continue;
        const sharers = layout.indoorUnits.filter((other) =>
          getIndoorServedRoomIds(other).includes(rid)
        );
        const totalShareKW = sharers.reduce((s, u) => s + Math.max(0.5, u.ratedKW), 0);
        const weight = Math.max(0.5, iu.ratedKW) / Math.max(0.5, totalShareKW);
        winterRequiredW += load.winterRequiredW * weight;
        summerRequiredW += load.summerRequiredW * weight;
      }

      const winterRequiredKW = Number((winterRequiredW / 1000).toFixed(2));
      const summerRequiredKW = Number((summerRequiredW / 1000).toFixed(2));

      const spec = pickBestIndoorSpec(brand, tier, iu, isMulti, winterRequiredKW);
      const iuAudit = iuAuditMap.get(iu.id);

      let fitStatus: 'optimal' | 'attention' = 'optimal';
      let fitNote: string | undefined;

      if (spec.ratedHeatKW < winterRequiredKW * 0.9) {
        fitStatus = 'attention';
        fitNote = `Puissance chaud nominale (${spec.ratedHeatKW.toFixed(1)} kW) inférieure au besoin hiver (${winterRequiredKW.toFixed(1)} kW).`;
      } else if (Math.abs(spec.ratedCoolKW - iu.ratedKW) >= 0.8) {
        fitStatus = 'attention';
        fitNote = `Calibre commercial le plus proche (${spec.ratedCoolKW.toFixed(1)} kW vs ${iu.ratedKW.toFixed(1)} kW configurés).`;
      }

      return {
        indoorUnit: iu,
        spec,
        servedRoomNames: servedRoomNames.length > 0 ? servedRoomNames : ['Pièce non attribuée'],
        winterRequiredKW,
        summerRequiredKW,
        pipeLengthM: iuAudit?.pipeLengthM ?? 0,
        elevationDiffM: iuAudit?.elevationDiffM ?? 0,
        fitStatus,
        fitNote,
      };
    });

    // Calcul des déperditions réelles & besoins chauffage de l'ensemble des pièces uniques desservies par cette UE
    const servedRoomIdsForOu = new Set<string>();
    for (const iu of linkedIus) {
      for (const rid of getIndoorServedRoomIds(iu)) {
        servedRoomIdsForOu.add(rid);
      }
    }
    let sumWinterLossW = 0;
    let sumWinterRequiredW = 0;
    for (const rid of servedRoomIdsForOu) {
      const load = roomLoadMap.get(rid);
      if (!load) continue;
      // Si une pièce est partagée entre plusieurs UE, pondérer
      const sharersAll = layout.indoorUnits.filter((u) => getIndoorServedRoomIds(u).includes(rid));
      const sharersThisOu = sharersAll.filter((u) => u.outdoorUnitId === ou.id);
      const totalKW = sharersAll.reduce((s, u) => s + Math.max(0.5, u.ratedKW), 0);
      const thisOuKW = sharersThisOu.reduce((s, u) => s + Math.max(0.5, u.ratedKW), 0);
      const w = totalKW > 0 ? thisOuKW / totalKW : 1;
      sumWinterLossW += load.winterLossW * w;
      sumWinterRequiredW += load.winterRequiredW * w;
    }

    const sumWinterLossKW = Number((sumWinterLossW / 1000).toFixed(2));
    const sumWinterRequiredKW = Number((sumWinterRequiredW / 1000).toFixed(2));
    const sumIndoorCoolKW = Number(
      matchedIndoors.reduce((s, item) => s + item.spec.ratedCoolKW, 0).toFixed(2)
    );
    const sumIndoorHeatKW = Number(
      matchedIndoors.reduce((s, item) => s + item.spec.ratedHeatKW, 0).toFixed(2)
    );

    const spec = pickBestOutdoorSpec(
      brand,
      tier,
      ou,
      matchedIndoors,
      isMulti,
      sumWinterLossKW,
      sumWinterRequiredKW,
      tBaseC
    );

    const estimatedHeatAtTBaseKW = estimateHeatAtTempKW(spec, tBaseC);
    const diversityRatio =
      spec.ratedCoolKW > 0 ? Number((sumIndoorCoolKW / spec.ratedCoolKW).toFixed(2)) : 0;
    const maxSinglePipeM = ouAudit?.maxSinglePipeM ?? 0;
    const totalPipeLengthM = ouAudit?.totalPipeLengthM ?? 0;
    const maxElevDiffM = matchedIndoors.reduce((m, i) => Math.max(m, i.elevationDiffM), 0);

    const issues: HardwareIssue[] = [];

    if (linkedIus.length === 0) {
      issues.push({
        severity: 'warning',
        title: `${ou.name} sans unité intérieure`,
        detail: 'Aucune UI n’est raccordée à ce groupe extérieur.',
      });
    }

    if (linkedIus.length > spec.maxPorts) {
      issues.push({
        severity: 'critical',
        title: `Limite de ${spec.maxPorts} sorties dépassée sur ${spec.model}`,
        detail: `${linkedIus.length} UI raccordées : divisez ce groupe en 2 unités extérieures (maximum ${spec.maxPorts} sorties en multisplit résidentiel ${brand === 'daikin' ? 'Daikin' : 'Hitachi'}).`,
      });
    }

    if (isMulti && diversityRatio > spec.maxDiversityRatio) {
      issues.push({
        severity: 'critical',
        title: `Foisonnement excessif sur ${spec.model} (${Math.round(diversityRatio * 100)} %)`,
        detail: `La somme des calibres UI (${sumIndoorCoolKW.toFixed(1)} kW) dépasse le maximum raccordable (${(spec.ratedCoolKW * spec.maxDiversityRatio).toFixed(1)} kW). Réduisez un calibre UI ou scindez sur 2 UE.`,
      });
    }

    if (tBaseC < spec.minOperatingTempC) {
      issues.push({
        severity: 'critical',
        title: `Température de base (${tBaseC} °C) sous la limite ${spec.model} (${spec.minOperatingTempC} °C)`,
        detail: 'Privilégiez la gamme Grand Froid (-20 °C / -25 °C) ou un appoint électrique de sécurité.',
      });
    } else if (sumWinterLossKW > 0 && estimatedHeatAtTBaseKW < sumWinterLossKW) {
      const coverPct = Math.round((estimatedHeatAtTBaseKW / sumWinterLossKW) * 100);
      const deficitKW = sumWinterLossKW - estimatedHeatAtTBaseKW;
      const isSevere = estimatedHeatAtTBaseKW < sumWinterLossKW * 0.9;
      issues.push({
        severity: isSevere ? 'critical' : 'warning',
        title: isSevere
          ? `Déficit de puissance à ${tBaseC} °C sur ${spec.model} (${coverPct} % du besoin)`
          : `Puissance juste à ${tBaseC} °C sur ${spec.model} (${coverPct} % du besoin)`,
        detail: `Puissance réelle Eurovent à ${tBaseC} °C : ${estimatedHeatAtTBaseKW.toFixed(1)} kW (nominal +7 °C : ${spec.ratedHeatKW.toFixed(1)} kW) pour ${sumWinterLossKW.toFixed(1)} kW de déperditions réelles (manque ${deficitKW.toFixed(1)} kW). Passez au calibre UE supérieur, au mode « Grand Froid » ou prévoyez un appoint ponctuel.`,
      });
    }

    if (maxSinglePipeM > spec.maxSinglePipeM) {
      issues.push({
        severity: 'critical',
        title: `Liaison unitaire trop longue (${maxSinglePipeM.toFixed(1)} m > ${spec.maxSinglePipeM} m)`,
        detail: `${spec.model} limite une liaison simple à ${spec.maxSinglePipeM} m. Rapprochez l’UE de l’UI la plus éloignée.`,
      });
    }

    if (totalPipeLengthM > spec.maxTotalPipeM) {
      issues.push({
        severity: 'critical',
        title: `Longueur cumulée dépassée (${totalPipeLengthM.toFixed(1)} m > ${spec.maxTotalPipeM} m)`,
        detail: `Les liaisons cumulées de ${ou.name} dépassent la capacité maximale de ${spec.model} (${spec.maxTotalPipeM} m).`,
      });
    }

    if (maxElevDiffM > spec.maxElevDiffM) {
      issues.push({
        severity: 'warning',
        title: `Dénivelé important (${maxElevDiffM.toFixed(1)} m > ${spec.maxElevDiffM} m)`,
        detail: `Le dénivelé max préconisé sur ${spec.model} est de ${spec.maxElevDiffM} m.`,
      });
    }

    const hasCritical = issues.some((i) => i.severity === 'critical');
    const hasWarning =
      issues.some((i) => i.severity === 'warning') ||
      matchedIndoors.some((i) => i.fitStatus === 'attention');

    const status: 'optimal' | 'attention' | 'hors_limite' = hasCritical
      ? 'hors_limite'
      : hasWarning
        ? 'attention'
        : 'optimal';

    groups.push({
      outdoorUnit: ou,
      spec,
      isMulti,
      connectedIndoors: matchedIndoors,
      sumIndoorCoolKW,
      sumIndoorHeatKW,
      sumWinterLossKW,
      sumWinterRequiredKW,
      estimatedHeatAtTBaseKW,
      diversityRatio,
      maxSinglePipeM,
      totalPipeLengthM,
      maxElevDiffM,
      status,
      issues,
    });

    allIssues.push(...issues);
  }

  const totalRatedHeatKW = Number(
    groups.reduce((s, g) => s + g.spec.ratedHeatKW, 0).toFixed(2)
  );
  const totalRatedCoolKW = Number(
    groups.reduce((s, g) => s + g.spec.ratedCoolKW, 0).toFixed(2)
  );
  // Plage globale : mini de la plus petite UE (1 seule UE active en mi-saison) → somme des max en pointe
  const totalHeatModRangeKW: [number, number] =
    groups.length > 0
      ? [
          Number(Math.min(...groups.map((g) => g.spec.heatModRangeKW[0])).toFixed(2)),
          Number(groups.reduce((s, g) => s + g.spec.heatModRangeKW[1], 0).toFixed(2)),
        ]
      : [0, 0];
  const totalCoolModRangeKW: [number, number] =
    groups.length > 0
      ? [
          Number(Math.min(...groups.map((g) => g.spec.coolModRangeKW[0])).toFixed(2)),
          Number(groups.reduce((s, g) => s + g.spec.coolModRangeKW[1], 0).toFixed(2)),
        ]
      : [0, 0];
  const totalHeatAtTBaseKW = Number(
    groups.reduce((s, g) => s + g.estimatedHeatAtTBaseKW, 0).toFixed(2)
  );
  const totalWinterLossKW = Number(
    groups.reduce((s, g) => s + g.sumWinterLossKW, 0).toFixed(2)
  );
  const totalWinterRequiredKW = Number(
    groups.reduce((s, g) => s + g.sumWinterRequiredKW, 0).toFixed(2)
  );

  // Alerte globale si la somme des puissances réelles disponibles à T_base ne couvre pas 100 % des déperditions
  const hasGroupColdAlert = allIssues.some(
    (i) => i.title.includes('Déficit de puissance à') || i.title.includes('Puissance juste à')
  );
  if (totalWinterLossKW > 0 && totalHeatAtTBaseKW < totalWinterLossKW && !hasGroupColdAlert) {
    const coverPct = Math.round((totalHeatAtTBaseKW / totalWinterLossKW) * 100);
    allIssues.push({
      severity: totalHeatAtTBaseKW < totalWinterLossKW * 0.9 ? 'critical' : 'warning',
      title: `Couverture globale insuffisante à ${tBaseC} °C (${coverPct} % des déperditions)`,
      detail: `Puissance cumulée disponible à ${tBaseC} °C : ${totalHeatAtTBaseKW.toFixed(
        1
      )} kW pour ${totalWinterLossKW.toFixed(
        1
      )} kW de déperditions réelles. Augmentez un calibre UE, passez en gamme Grand Froid ou prévoyez un appoint.`,
    });
  }

  // SCOP & SEER pondérés par la puissance nominale de chaque UE
  const weightedScop =
    totalRatedHeatKW > 0
      ? Number(
          (
            groups.reduce((s, g) => s + g.spec.scop * g.spec.ratedHeatKW, 0) / totalRatedHeatKW
          ).toFixed(2)
        )
      : 4.5;
  const weightedSeer =
    totalRatedCoolKW > 0
      ? Number(
          (
            groups.reduce((s, g) => s + g.spec.seer * g.spec.ratedCoolKW, 0) / totalRatedCoolKW
          ).toFixed(2)
        )
      : 7.8;

  const minOperatingTempC =
    groups.length > 0 ? Math.max(...groups.map((g) => g.spec.minOperatingTempC)) : -15;

  const overallStatus: 'optimal' | 'attention' | 'hors_limite' =
    groups.some((g) => g.status === 'hors_limite') ||
    allIssues.some((i) => i.severity === 'critical')
      ? 'hors_limite'
      : groups.some((g) => g.status === 'attention') ||
          allIssues.some((i) => i.severity === 'warning') ||
          unassignedIndoors.length > 0
        ? 'attention'
        : 'optimal';

  const brandLabel = brand === 'daikin' ? 'Daikin' : 'Hitachi';
  const rangeTitle =
    brand === 'daikin'
      ? tier === 'premium_heating'
        ? 'Daikin Perfera + Optimised Heating (Grand Froid)'
        : 'Daikin Perfera R-32 & Multisplit MXM-A'
      : tier === 'premium_heating'
        ? 'Hitachi airHome 800 & airHome Multi Pro (RAM-G)'
        : 'Hitachi airHome 600 & airHome Multi Pro (RAM-G)';

  const rangeSubtitle =
    brand === 'daikin'
      ? tier === 'premium_heating'
        ? 'Maintien 100 % de la puissance jusqu’à -15 °C en mono (RXTM) et marge grand froid en multisplit.'
        : 'Référence résidentielle chauffage principal : Heat Boost, double volet vers le sol et 19 dB(A).'
      : tier === 'premium_heating'
        ? 'Très haut rendement annuel (SCOP jusqu’à 5,20 A+++), chauffage garanti -20 °C en mono et groupes RAM-G compatibles RHAE.'
        : 'Plateforme actuelle R-32 (UI RHAE + groupes RAM-G airHome Multi Pro) : fortes puissances chaudes, FrostWash et Wi-Fi intégré.';

  const brandHighlights =
    brand === 'daikin'
      ? [
          'Double volet « Heat Boost » orientant l’air chaud vers le sol (+14 % montée en T°)',
          'Excellente tenue en chauffage seul (garanti -20 °C en mono / -15 °C en multi)',
          'Ultra-silencieux (19 dB(A) en chambre) + purification Flash Streamer & Wi-Fi Onecta',
        ]
      : [
          'Nouvelle génération airHome Multi Pro (RAM-G) : 100 % compatible avec les UI RHAE (airHome 400 / 600 / 800) — évite l’incompatibilité des anciens RAM-NP',
          'Puissances calorifiques élevées à calibre égal (3,4 kW chaud sur un 25, jusqu’à 11,5 kW sur RAM-G110N5HAE)',
          'Auto-nettoyage FrostWash + Mold Guard, Wi-Fi airCloud Go intégré et chauffage garanti -20 °C (airHome 800) / -15 °C (RAM-G)',
        ];

  return {
    brand,
    brandLabel,
    tier,
    rangeTitle,
    rangeSubtitle,
    groups,
    unassignedIndoors,
    totalOutdoorUnits: groups.length,
    totalIndoorUnits: groups.reduce((s, g) => s + g.connectedIndoors.length, 0),
    totalRatedHeatKW,
    totalRatedCoolKW,
    totalHeatModRangeKW,
    totalCoolModRangeKW,
    totalHeatAtTBaseKW,
    totalWinterLossKW,
    totalWinterRequiredKW,
    weightedScop,
    weightedSeer,
    heatEnergyClass: energyClassFromScop(weightedScop),
    coolEnergyClass: energyClassFromSeer(weightedSeer),
    minOperatingTempC,
    overallStatus,
    issues: allIssues,
    brandHighlights,
  };
}

/**
 * Applique les calibres commerciaux exacts (puissances UE/UI, modulation mini, portée de soufflage)
 * d'une recommandation Daikin ou Hitachi sur le PacLayoutConfig actuel afin que la simulation 2D
 * reflète fidèlement le matériel choisi.
 */
export function applyHardwareSpecsToLayout(
  layout: PacLayoutConfig,
  rec: BrandHardwareRecommendation
): PacLayoutConfig {
  const ouSpecById = new Map<string, HardwareOutdoorSpec>();
  const iuSpecById = new Map<string, HardwareIndoorSpec>();

  for (const g of rec.groups) {
    ouSpecById.set(g.outdoorUnit.id, g.spec);
    for (const item of g.connectedIndoors) {
      iuSpecById.set(item.indoorUnit.id, item.spec);
    }
  }

  return {
    ...layout,
    activeProposalKind: 'custom',
    outdoorUnits: layout.outdoorUnits.map((ou) => {
      const spec = ouSpecById.get(ou.id);
      if (!spec) return ou;
      return {
        ...ou,
        ratedHeatKW: spec.ratedHeatKW,
        ratedCoolKW: spec.ratedCoolKW,
        powerLimitPct: 100,
        minPowerW: spec.minPowerW,
        maxPorts: spec.maxPorts,
      };
    }),
    indoorUnits: layout.indoorUnits.map((iu) => {
      const spec = iuSpecById.get(iu.id);
      if (!spec) return iu;
      return {
        ...iu,
        ratedKW: spec.ratedCoolKW,
        powerLimitPct: 100,
        minPowerW: spec.minHeatW,
        throwM: spec.throwM,
      };
    }),
  };
}
