export type FloorIndex = 0 | 1; // 0 = RDC, 1 = R+1

export type CeilingAccessType = 'none' | 'false_ceiling' | 'attic';

export type RoomUsageType =
  | 'living'
  | 'bedroom'
  | 'office'
  | 'kitchen'
  | 'bathroom'
  | 'hallway'
  | 'stairwell';

export type InteriorDoorKind = 'door' | 'open_arch';

export interface InteriorDoor {
  id: string;
  floorIndex: FloorIndex;
  /** Position centre porte sur le mur partagé (m) */
  x: number;
  z: number;
  /** Largeur de passage (m) — ex. 0.83 m porte standard, 1.8 m passage ouvert */
  widthM: number;
  /** Orientation du mur sur lequel la porte est posée */
  orientation: 'horizontal' | 'vertical';
  kind: InteriorDoorKind;
  /** Pièces reliées (optionnelles, déduites automatiquement si absentes) */
  roomAId?: string;
  roomBId?: string;
  label?: string;
  /** État individuel pour la simulation de flux : true = fermée, false = ouverte, null/undefined = suit le réglage global */
  isClosed?: boolean | null;
}

export interface SharedWallSegment {
  id: string;
  floorIndex: FloorIndex;
  roomAId: string;
  roomBId: string;
  orientation: 'horizontal' | 'vertical';
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  lengthM: number;
}

export type IndoorUnitType = 'wall_split' | 'console' | 'ducted';

export type OutdoorMountType = 'ground' | 'wall' | 'flat_roof_ext' | 'flat_roof_main';

export type PacArchitectureKind = 'per_floor' | 'mono_splits' | 'central_multi';

export interface FloorBlueprint {
  /** Image encodée en Data URL (JPEG/PNG redimensionnée pour rester légère en localStorage) */
  dataUrl: string;
  fileName: string;
  /** Largeur de l'image en mètres sur le plan (calage d'échelle) */
  widthM: number;
  /** Ratio hauteur / largeur de l'image */
  aspectRatio: number;
  /** Décalage du centre de l'image en mètres dans le repère de la maison */
  offsetX: number;
  offsetZ: number;
  /** Rotation supplémentaire du fond de plan par rapport au modèle 3D (degrés) */
  rotationDeg: number;
  /** Opacité du fond de plan (0.05 à 1) */
  opacity: number;
  /** Miroir horizontal éventuel */
  flipX?: boolean;
}

export interface FloorSettings {
  floorIndex: FloorIndex;
  ceilingAccess: CeilingAccessType;
  blueprint?: FloorBlueprint | null;
}

export interface RoomZone {
  id: string;
  name: string;
  floorIndex: FloorIndex;
  type: RoomUsageType;
  /** Centre X dans le repère maison (m) */
  x: number;
  /** Centre Z dans le repère maison (m) */
  z: number;
  /** Largeur Est-Ouest (m) */
  width: number;
  /** Profondeur Nord-Sud (m) */
  depth: number;
  /** Pièce à chauffer / climatiser par PAC Air-Air */
  heated: boolean;
  /** Optionnel : surcharger l'accès faux-plafond pour cette pièce */
  ceilingAccessOverride?: CeilingAccessType | null;
}

export interface OutdoorUnitZone {
  id: string;
  name: string;
  /** Étage de référence visuel (0 = RDC / sol / toit extension, 1 = toit plat R+1) */
  floorIndex: FloorIndex;
  mount: OutdoorMountType;
  x: number;
  z: number;
  /** Altitude de pose par rapport au sol RDC (m) */
  elevationM: number;
  /** Autorisée pour la génération automatique */
  enabled: boolean;
}

export interface DrainPoint {
  id: string;
  name: string;
  floorIndex: FloorIndex;
  x: number;
  z: number;
}

export interface VmcExtractPoint {
  id: string;
  name: string;
  floorIndex: FloorIndex;
  x: number;
  z: number;
}

export interface OutdoorUnit {
  id: string;
  name: string;
  zoneId?: string;
  floorIndex: FloorIndex;
  mount: OutdoorMountType;
  x: number;
  z: number;
  elevationM: number;
  /** Calibre nominal chauffage (kW) */
  ratedHeatKW: number;
  /** Calibre nominal froid (kW) */
  ratedCoolKW: number;
  /** Modulation / bridage de puissance maximale UE (Demand Control, 40–100 %, défaut 100 %) */
  powerLimitPct?: number;
  /** Puissance minimale de modulation de l'UE (W) */
  minPowerW: number;
  /** Nombre max de sorties (1 = monosplit, 2–5 = multisplit) */
  maxPorts: number;
}

export type CondensateDrainOverride =
  | 'auto'
  | 'gravity_garden'
  | 'gravity_drain'
  | 'condensate_pump';

export interface IndoorUnit {
  id: string;
  name: string;
  /** Pièce principale où l'unité intérieure est physiquement posée */
  roomId: string;
  /** Optionnel : liste des pièces desservies (incluant roomId) si l'unité couvre plusieurs pièces / tout un étage */
  servedRoomIds?: string[];
  outdoorUnitId: string;
  /** Mode d'évacuation des condensats choisi manuellement (défaut: 'auto') */
  drainModeOverride?: CondensateDrainOverride;
  /** ID d'un point d'évacuation condensats (DrainPoint) attribué spécifiquement à cette UI */
  drainPointId?: string | null;
  floorIndex: FloorIndex;
  type: IndoorUnitType;
  /** Calibre commercial nominal (kW : 1.5, 2.0, 2.5, 3.5, 4.2, 5.0, 6.0, 7.1) */
  ratedKW: number;
  /** Modulation / bridage de puissance maximale UI (40–100 %, défaut 100 %) */
  powerLimitPct?: number;
  /** Puissance minimale de modulation en W */
  minPowerW: number;
  x: number;
  z: number;
  /** Angle de soufflage en degrés dans le repère plan (0° = Est +X, 90° = Sud +Z, 180° = Ouest -X, 270° = Nord -Z) */
  blowAngleDeg: number;
  /** Portée indicative du flux d'air (m) */
  throwM: number;
}

export interface PacLayoutConfig {
  activeProposalKind: PacArchitectureKind | 'custom';
  floors: Record<FloorIndex, FloorSettings>;
  rooms: RoomZone[];
  /** Portes intérieures et passages ouverts liant les pièces entre elles */
  doors?: InteriorDoor[];
  outdoorZones: OutdoorUnitZone[];
  drains: DrainPoint[];
  vmcExtracts: VmcExtractPoint[];
  outdoorUnits: OutdoorUnit[];
  indoorUnits: IndoorUnit[];
}

/* ---------- Résultats calculés ---------- */

export interface ProjectedOpening2D {
  id: string;
  name: string;
  volumeId: string;
  floorIndex: FloorIndex;
  x: number;
  z: number;
  width: number;
  orientation: 'horizontal' | 'vertical';
  hasAirInlet: boolean;
  airInletMaxM3h: number;
  lossW: number;
  summerSolarW: number;
  /** Apport solaire de pointe orienté SANS occultation volets (W, utilisé par la simulation été volets ouverts/fermés) */
  summerSolarUnshadedW?: number;
}

export interface RoomThermalLoad {
  roomId: string;
  roomName: string;
  floorIndex: FloorIndex;
  type: RoomUsageType;
  areaM2: number;
  heated: boolean;
  /** Déperdition hiver à Tbase (W) */
  winterLossW: number;
  /** Puissance chauffage à installer (× sizingFactor, W) */
  winterRequiredW: number;
  /** Charge frigorifique pic été (W) */
  summerPeakW: number;
  /** Puissance froid à installer (× 1,10, W) */
  summerRequiredW: number;
  /** Puissance dimensionnante retenue max(Hiver, Été) en W */
  designRequiredW: number;
  designDriver: 'winter' | 'summer';
  /** Entrées d'air VMC présentes sur les murs de cette pièce */
  airInletTotalM3h: number;
  /** Faux-plafond ou combles accessibles dans cette pièce */
  effectiveCeilingAccess: CeilingAccessType;
  /** Calibre commercial recommandé si climatisée/chauffée */
  recommendedUnitKW: number;
  /** Type d'UI conseillé */
  recommendedUnitType: IndoorUnitType;
}

export interface PacAlert {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  targetId?: string;
  floorIndex?: FloorIndex;
  title: string;
  detail: string;
}

export interface IndoorUnitAudit {
  unitId: string;
  roomLoadW: number;
  /** Besoin estimé en mi-saison (~40 % des déperditions hiver de la zone desservie, W) */
  midSeasonLoadW: number;
  /** Puissance maximale utile après modulation / Demand Control (kW) */
  effectiveMaxKW: number;
  /** Puissance minimale effective de l'Inverter (tenant compte du groupe extérieur, W) */
  effectiveMinW: number;
  /** Nombre total de pièces desservies par cette UI */
  servedRoomCount: number;
  /** Surface totale (m²) des pièces desservies */
  servedAreaM2: number;
  coverageRatio: number; // effectiveMaxKW*1000 / designRequiredW
  oversizedRisk: boolean;
  pipeLengthM: number;
  elevationDiffM: number;
  drainDistanceM: number;
  drainMode: 'gravity_wall' | 'gravity_garden' | 'gravity_drain' | 'condensate_pump';
  /** Point d'évacuation utilisé (attribué manuellement ou détecté automatiquement) */
  linkedDrainId?: string | null;
  shortCycleRisk: boolean;
  vmcShortCircuitRisk: boolean;
  alerts: PacAlert[];
}

export interface OutdoorUnitAudit {
  unitId: string;
  connectedIndoorCount: number;
  sumIndoorRatedKW: number;
  /** Puissance chauffage utile après modulation UE (kW) */
  effectiveHeatKW: number;
  /** Puissance froid utile après modulation UE (kW) */
  effectiveCoolKW: number;
  /** Déperditions hiver cumulées des pièces desservies par cette UE (kW) */
  servedWinterLossKW: number;
  /** Besoin chauffage dimensionnant cumulé (avec facteur de sécurité, kW) */
  servedWinterRequiredKW: number;
  /** Ratio puissance utile UE / besoin chauffage des pièces desservies */
  oversizeRatio: number;
  oversizedRisk: boolean;
  /** Ratio de foisonnement (somme UI utiles / puissance utile UE) */
  diversityRatio: number;
  totalPipeLengthM: number;
  maxSinglePipeM: number;
  alerts: PacAlert[];
}

export interface PacInstallationAudit {
  rooms: RoomThermalLoad[];
  floorTotals: Record<
    FloorIndex,
    {
      areaM2: number;
      winterLossW: number;
      winterRequiredW: number;
      summerPeakW: number;
      summerRequiredW: number;
      installedIndoorKW: number;
    }
  >;
  indoorAudits: IndoorUnitAudit[];
  outdoorAudits: OutdoorUnitAudit[];
  allAlerts: PacAlert[];
  totalOutdoorUnits: number;
  totalIndoorUnits: number;
  totalOutdoorKW: number;
  totalIndoorKW: number;
  totalPipeLengthM: number;
  pumpsNeededCount: number;
  score100: number;
}

export interface PacProposalOption {
  kind: PacArchitectureKind;
  title: string;
  subtitle: string;
  pros: string[];
  cons: string[];
  outdoorUnits: OutdoorUnit[];
  indoorUnits: IndoorUnit[];
  audit: PacInstallationAudit;
}
