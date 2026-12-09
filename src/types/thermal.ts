import type { PacLayoutConfig } from './pacLayout';
import type { MonthlyPvOptions } from '../engine/monthlyEnergyPv';

export type MaterialCategory =
  | 'structure'
  | 'insulation_mineral'
  | 'insulation_synthetic'
  | 'insulation_bio'
  | 'lining'
  | 'air'
  | 'roofing';

export interface MaterialDef {
  id: string;
  name: string;
  category: MaterialCategory;
  /** Conductivité thermique λ en W/(m·K) */
  lambda: number;
  /** Masse volumique ρ en kg/m³ */
  density: number;
  /** Chaleur spécifique cp en J/(kg·K) */
  specificHeat: number;
  /** Couleur hex pour le schéma de coupe de paroi */
  color: string;
  /** Épaisseur par défaut en mm lors de l'ajout */
  defaultThicknessMm: number;
  /** Indice de réflectance solaire SRI (0 = noir absorbant, ~100 = membrane blanche "cool roof") */
  sri?: number;
  /** Facteur d'absorption solaire α (0 = réfléchissant, 1 = absorbant) */
  solarAbsorptance?: number;
  /** Si true, résistance fixe (ex. lame d'air) ou comportement standard */
  isCustom?: boolean;
}

export interface GlazingDef {
  id: string;
  name: string;
  /** Coefficient Ug en W/(m²·K) */
  ug: number;
  /** Facteur solaire Sw / g */
  solarFactor: number;
}

export interface FrameDef {
  id: string;
  name: string;
  /** Coefficient Uf en W/(m²·K) */
  uf: number;
  /** Fraction de surface châssis (typiquement 0.22 - 0.30) */
  frameFraction: number;
  /** Pont thermique intercalaire ψg en W/(m·K) */
  psiG: number;
}

export interface MaterialLayer {
  id: string;
  materialId: string;
  /** Épaisseur en millimètres */
  thicknessMm: number;
  /** Optionnel : matériau d'ossature (ex. chevrons / montants bois) dans cette couche */
  framingMaterialId?: string;
  /** Fraction surfacique de l'ossature (0 à 0.35, ex. 0.12 = 12%) */
  framingFraction?: number;
}

export type BoundaryType =
  | 'exterior'
  | 'open_interior'
  | 'party_wall_heated'
  | 'garage'
  | 'unheated_attic'
  | 'basement'
  | 'crawlspace'
  | 'ground_slab'
  | 'veranda'
  | 'custom';

export type SurfaceCategory = 'wall' | 'roof' | 'floor';

export type SurfaceSlot =
  | 'wall_north'
  | 'wall_south'
  | 'wall_east'
  | 'wall_west'
  | 'roof_north'
  | 'roof_south'
  | 'roof_east'
  | 'roof_west'
  | 'roof_flat'
  | 'floor_ground';

export type OpeningType =
  | 'window'
  | 'french_door'
  | 'sliding_door'
  | 'fixed_bay'
  | 'door'
  | 'roof_window';

export interface Opening {
  id: string;
  name: string;
  type: OpeningType;
  /** Largeur en mètres */
  width: number;
  /** Hauteur en mètres */
  height: number;
  /** Décalage horizontal depuis le centre de la façade (m) */
  offsetX: number;
  /** Hauteur d'allège depuis le bas de la façade / rampant (m) */
  sillHeight: number;
  glazingId: string;
  frameId: string;
  hasShutters: boolean;
  /** Présence d'une entrée d'air VMC (pièce sèche : séjour, chambre, bureau) */
  hasAirInlet?: boolean;
  /** Débit nominal / max de l'entrée d'air en m³/h (modules standards : 15, 22, 30, 45 m³/h) */
  airInletMaxM3h?: number;
  /** Saisie manuelle optionnelle du Uw en W/(m²·K) */
  uwOverride?: number | null;
}

export interface ThermalSurface {
  slot: SurfaceSlot;
  label: string;
  category: SurfaceCategory;
  boundary: BoundaryType;
  customB: number;
  layers: MaterialLayer[];
  openings: Opening[];
}

export type RoofType = 'gable' | 'hip' | 'shed' | 'flat';
export type RidgeAxis = 'x' | 'z';
export type AtticType = 'heated' | 'unheated';

export interface RoofConfig {
  type: RoofType;
  /** 'x' = faîtage Est-Ouest (pans Nord/Sud), 'z' = faîtage Nord-Sud (pans Est/Ouest) */
  ridgeAxis: RidgeAxis;
  /** Pente en degrés (0 pour toit plat) */
  pitchDeg: number;
  /** Combles aménagés (chauffés) ou combles perdus (plafond horizontal isolé) */
  atticType: AtticType;
}

export type AnchorSide = 'south' | 'north' | 'east' | 'west';
export type AnchorAlign = 'west' | 'east' | 'north' | 'south' | 'center';

export interface VolumeAnchor {
  targetVolumeId: string;
  /** Côté du volume cible contre lequel ce volume est accolé */
  side: AnchorSide;
  /** Mur aligné en continuité (ex. 'west' pour garder un mur Ouest continu) */
  align: AnchorAlign;
}

export interface HouseVolume {
  id: string;
  name: string;
  /** false = volume non chauffé (ex. garage accolé), affiché en 3D mais exclu du bilan chauffé */
  heated: boolean;
  position: {
    x: number;
    z: number;
  };
  /** Ancrage automatique sur un autre volume pour maintenir la continuité lors des redimensionnements */
  anchor?: VolumeAnchor | null;
  dimensions: {
    /** Longueur selon l'axe Est-Ouest (X) en m */
    length: number;
    /** Largeur selon l'axe Nord-Sud (Z) en m */
    width: number;
    /** Hauteur des murs extérieurs jusqu'à la sablière (m) */
    wallHeight: number;
    /** Nombre de niveaux habitables sous sablière (1 = RDC, 2 = R+1) */
    floorsCount: number;
    /** Hauteur moyenne sous plafond par niveau (m) — utilisée pour le volume d'air chauffé */
    ceilingHeight?: number;
    /** Surface intérieure chauffée réelle recalée (m², hors épaisseur murs/cloisons) ; null/undefined = calcul auto */
    habitableAreaOverrideM2?: number | null;
    /** Présence d'une cage d'escalier (ou vide) toute hauteur */
    hasFullHeightStairwell?: boolean;
    /** Emprise au sol de la cage d'escalier toute hauteur (m²) */
    stairwellAreaM2?: number;
    /** Hauteur libre totale de la cage d'escalier toute hauteur (m) */
    stairwellHeightM?: number;
  };
  roof: RoofConfig;
  surfaces: Record<SurfaceSlot, ThermalSurface>;
}

export type VentilationType =
  | 'natural'
  | 'vmc_sf_auto'
  | 'vmc_sf_hygro_a'
  | 'vmc_sf_hygro_b'
  | 'vmc_df';

export type AirtightnessClass = 'poor' | 'average' | 'good' | 'rt2012' | 'passive';

export interface ClimateConfig {
  departmentCode: string;
  cityLabel: string;
  zone: string;
  altitudeM: number;
  /** Température extérieure de base (°C) */
  tBase: number;
  /** Température intérieure de consigne (°C) */
  tIndoor: number;
  /** Température moyenne annuelle du sol en profondeur (°C, ex. 10–14 °C) */
  tGroundMean?: number;
  /** Température effective du sol par grand froid (à Tbase, °C, ex. 5–8 °C) pour le dimensionnement PAC */
  tGroundWinter?: number;
  /** Degrés-Jours Unifiés (base 18 °C) */
  dju: number;
}

export type VentilationFlowMode = 'auto_volume' | 'from_inlets';

export interface VentilationConfig {
  type: VentilationType;
  /** Mode de calcul du débit VMC : forfaitaire au volume ou basé sur les entrées d'air des menuiseries */
  flowMode?: VentilationFlowMode;
  /** Facteur d'utilisation / ouverture moyen des entrées d'air (0.25 à 1.0 ; ex. 0.55 en Hygro B, 1.0 en Auto) */
  inletUsageFactor?: number;
  /** Rendement échangeur VMC double flux (0 à 0.95) */
  heatRecoveryEfficiency: number;
  /** Classe d'étanchéité à l'air (infiltrations) */
  airtightness: AirtightnessClass;
  /** Taux de renouvellement forcé optionnel (vol/h), null = calcul auto */
  achOverride: number | null;
}

export interface ThermalBridgeConfig {
  /** Mode forfaitaire (% des déperditions par transmission de l'enveloppe) */
  mode: 'percent' | 'fixed_wk';
  /** Pourcentage forfaitaire (ex. 5 = ITE soignée, 12 = ITI standard, 18 = ancien) */
  percentOfTransmission: number;
  /** Valeur fixe en W/K si mode === 'fixed_wk' */
  fixedWK: number;
}

export type HeatingSystemType = 'pac_air_air' | 'boiler_condensing';

export type SummerWeatherProfile = 'normal_zone' | 'bordeaux_2026' | 'custom_csv';

export interface DailyTempPoint {
  month: number;
  day: number;
  tMin: number;
  tMax: number;
}

export interface HeatPumpConfig {
  /** Système de chauffage sélectionné : PAC Air-Air ou Chaudière gaz à condensation */
  systemType?: HeatingSystemType;
  /** Coefficient de surpuissance / sécurité (ex. 1.15 = +15%) */
  sizingFactor: number;
  /** Inclure une puissance additionnelle pour l'ECS (W) */
  includeDhw: boolean;
  dhwPowerW: number;
  /** SCOP moyen annuel estimé pour la PAC Air-Air (chauffage hiver) */
  scop: number;
  /** Activer le rafraîchissement / climatisation en été par PAC Air-Air réversible */
  coolingEnabled?: boolean;
  /** Température de consigne en été (°C, défaut 25 °C) */
  tSummerIndoor?: number;
  /** SEER moyen saisonnier en mode climatisation (PAC Air-Air réversible, ex. 6.5) */
  seer?: number;
  /** Base météo utilisée pour le calcul de climatisation été */
  summerProfile?: SummerWeatherProfile;
  /** Nom du fichier CSV importé si summerProfile === 'custom_csv' */
  customSummerLabel?: string;
  /** Relevés journaliers Tmin/Tmax importés depuis un CSV Infoclimat / Météo-France */
  customSummerDays?: DailyTempPoint[];
  /** Prix du kWh électrique (€/kWh) */
  electricityPriceEur: number;
  /** Rendement saisonnier sur PCS de la chaudière à condensation (ex. 0.93 = 93% PCS ≈ 103% PCI) */
  boilerEfficiency?: number;
  /** Prix du kWh gaz naturel PCS (€/kWh) */
  gasPriceEur?: number;
}

export interface HouseScenario {
  id: string;
  name: string;
  description: string;
  /** Orientation globale de la maison autour de son axe vertical en degrés (0° = façade Nord au Nord, sens horaire 0–359°) */
  orientationDeg?: number;
  volumes: HouseVolume[];
  climate: ClimateConfig;
  ventilation: VentilationConfig;
  thermalBridges: ThermalBridgeConfig;
  heatPump: HeatPumpConfig;
  /** Configuration optionnelle de l'onglet Implantation PAC Air-Air (RDC / R+1) */
  pacLayout?: PacLayoutConfig;
  /** Configuration optionnelle de l'onglet Conso & PV (kWc, batterie, abonnements, tarifs…) */
  monthlyPvOptions?: Partial<MonthlyPvOptions>;
}

export type ViewColorMode = 'architectural' | 'heat_loss' | 'phase_shift';

export type SelectionTarget =
  | { kind: 'global' }
  | { kind: 'volume'; volumeId: string }
  | { kind: 'surface'; volumeId: string; slot: SurfaceSlot }
  | { kind: 'opening'; volumeId: string; slot: SurfaceSlot; openingId: string };

/* ---------- Résultats de calcul ---------- */

export interface LayerThermalResult {
  layerId: string;
  materialName: string;
  thicknessMm: number;
  rValue: number;
  lambdaEffective: number;
  color: string;
}

export interface PhaseShiftResult {
  /** Déphasage en heures (ISO 13786, période 24 h) */
  phaseShiftHours: number;
  /** Facteur d'amortissement (amplitude ext / amplitude int, >= 1) */
  dampingFactor: number;
  /** Atténuation en % (0 à 100%) */
  attenuationPercent: number;
  /** Transmittance périodique Y12 en W/(m²·K) */
  periodicTransmittance: number;
  /** Qualité confort d'été */
  rating: 'faible' | 'moyen' | 'bon' | 'excellent';
}

export interface OpeningResult {
  opening: Opening;
  areaM2: number;
  uw: number;
  htWK: number;
  lossW: number;
}

export interface SurfaceResult {
  volumeId: string;
  volumeName: string;
  slot: SurfaceSlot;
  label: string;
  /** Azimut géographique réel après rotation de la maison (0° = Nord, 90° = Est, 180° = Sud, 270° = Ouest, null si horizontal) */
  azimuthDeg: number | null;
  /** Orientation cardinale réelle (ex. "Sud-Ouest", "Est", "Horizontal") */
  cardinalLabel: string;
  /** Exposition solaire estivale estimée selon orientation */
  summerSolarExposure: 'faible' | 'modérée' | 'forte';
  category: SurfaceCategory;
  boundary: BoundaryType;
  bFactor: number;
  grossAreaM2: number;
  /** Surface accolée à un autre volume chauffé (automatiquement déduite des déperditions) */
  adjacentHeatedAreaM2: number;
  openingsAreaM2: number;
  netOpaqueAreaM2: number;
  totalThicknessMm: number;
  rsi: number;
  rse: number;
  rTotal: number;
  uValue: number;
  /** Note explicative si calcul sol ISO 13370 actif (terre-plein / vide sanitaire / sous-sol) */
  groundNote?: string;
  /** Déperdition de la partie opaque seule */
  opaqueHtWK: number;
  opaqueLossW: number;
  /** Déperdition des ouvertures de cette surface */
  openingsHtWK: number;
  openingsLossW: number;
  /** Déperdition totale de cette façade / ce pan de toit */
  totalHtWK: number;
  totalLossW: number;
  /** Densité de déperdition globale de la surface (W/m² brut) pour la heatmap */
  lossPerM2: number;
  layers: LayerThermalResult[];
  openings: OpeningResult[];
  phaseShift: PhaseShiftResult;
  /** Indicateurs estivaux incluant SRI / albédo, température de surface au soleil et flux entrant */
  summerSurface: {
    sri: number | null;
    solarAbsorptance: number;
    peakSurfaceTempC: number;
    peakHeatFluxWM2: number;
    peakHeatGainW: number;
    comfortRating: 'faible' | 'moyen' | 'bon' | 'excellent';
  };
}

export interface VolumeResult {
  volumeId: string;
  volumeName: string;
  heated: boolean;
  footprintM2: number;
  habitableAreaM2: number;
  heatedVolumeM3: number;
  surfaces: SurfaceResult[];
  totalHtWK: number;
  totalLossW: number;
}

export interface ScenarioThermalReport {
  scenarioId: string;
  scenarioName: string;
  deltaT: number;
  heatedFloorAreaM2: number;
  heatedVolumeM3: number;
  /** Totaux par poste (W et W/K) */
  breakdown: {
    walls: { htWK: number; lossW: number; areaM2: number };
    roofs: { htWK: number; lossW: number; areaM2: number };
    floors: { htWK: number; lossW: number; areaM2: number };
    openings: { htWK: number; lossW: number; areaM2: number };
    thermalBridges: { htWK: number; lossW: number };
    ventilation: {
      hvWK: number;
      lossW: number;
      vmcLossW: number;
      infiltrationLossW: number;
      airflowM3h: number;
      infiltrationM3h: number;
      inletCount: number;
      inletMaxTotalM3h: number;
      effectiveFlowMode: VentilationFlowMode;
    };
  };
  /** Déperdition totale par transmission (enveloppe + ponts thermiques) */
  totalTransmissionWK: number;
  totalTransmissionW: number;
  /** Déperdition totale (transmission + ventilation) */
  totalH_WK: number;
  totalLossW: number;
  /** Ratios normalisés */
  lossPerM2W: number;
  coeffG: number;
  uBat: number;
  /** Dimensionnement générateur de chauffage (PAC Air-Air ou Chaudière condensation) */
  heatingSystemType: HeatingSystemType;
  heatingSystemLabel: string;
  recommendedPacPowerW: number;
  recommendedPacPowerKW: number;
  /** Estimation annuelle Hiver (chauffage) */
  annualSolarGainsKWh: number;
  annualHeatingNeedKWh: number;
  annualFinalEnergyKWh: number;
  annualPacElecKWh: number;
  energyUnitLabel: string;
  annualHeatingCostEur: number;
  annualHeatingCo2Kg: number;
  /** Estimation Été (climatisation PAC Air-Air réversible) */
  cooling: {
    enabled: boolean;
    summerProfile: SummerWeatherProfile;
    summerProfileLabel: string;
    tSummerIndoor: number;
    tSummerDesignExt: number;
    recordMaxC: number;
    effectiveCoolingDays: number;
    effectiveDjc: number;
    seer: number;
    peakCoolingLoadW: number;
    recommendedCoolingPowerKW: number;
    annualCoolingNeedKWh: number;
    annualCoolingElecKWh: number;
    annualCoolingCostEur: number;
    annualCoolingCo2Kg: number;
    monthlyBreakdown: Array<{
      month: number;
      label: string;
      avgTempC: number;
      maxTempC: number;
      coolingDays: number;
      coolingElecKWh: number;
      coolingCostEur: number;
    }>;
  };
  /** Total annuel cumulé (Hiver + Été si climatisation activée) */
  annualCostEur: number;
  annualCo2Kg: number;
  /** Comparaison des pics extrêmes : Grand Froid (hiver à Tbase) vs Grand Chaud (canicule été) */
  peaks: {
    winterThermalKW: number;
    winterRecommendedKW: number;
    winterCopAtTBase: number;
    /** Puissance appelée au compteur en pic de grand froid (kW élec pour PAC, kW gaz pour chaudière) */
    winterPeakInputKW: number;
    winterPeakInputUnit: string;
    /** Consommation estimée sur une journée entière de grand froid (kWh/j) */
    winterExtremeDayKWh: number;
    summerThermalKW: number;
    summerRecommendedKW: number;
    summerEerAtPeak: number;
    /** Puissance électrique appelée en pic de canicule (kW élec PAC Air-Air) */
    summerPeakElecKW: number;
    /** Consommation électrique estimée sur une journée caniculaire extrême (kWh/j) */
    summerExtremeDayKWh: number;
    /** Saison la plus dimensionnante en puissance PAC */
    sizingDriver: 'winter' | 'summer';
    /** Saison la plus pénalisante en appel de puissance instantané */
    peakPowerDriver: 'winter' | 'summer';
  };
  /** Résumé confort d'été */
  minRoofPhaseShiftH: number | null;
  minWallPhaseShiftH: number | null;
  avgRoofPhaseShiftH: number | null;
  /** Détail hiérarchique */
  volumes: VolumeResult[];
  allSurfaces: SurfaceResult[];
}
