import {
  BoundaryType,
  FrameDef,
  GlazingDef,
  MaterialCategory,
  MaterialDef,
  MaterialLayer,
  SurfaceCategory,
} from '../types/thermal';

export const MATERIAL_CATEGORY_LABELS: Record<MaterialCategory, string> = {
  structure: 'Structure & Maçonnerie',
  insulation_bio: 'Isolants biosourcés',
  insulation_mineral: 'Isolants minéraux',
  insulation_synthetic: 'Isolants synthétiques',
  lining: 'Plaques, Enduits & Parements',
  air: "Lames d'air",
  roofing: 'Couverture & Étanchéité',
};

export const MATERIALS_DB: MaterialDef[] = [
  // Structure & Maçonnerie
  {
    id: 'parpaing_creux',
    name: 'Parpaing creux (bloc béton)',
    category: 'structure',
    lambda: 0.95,
    density: 1300,
    specificHeat: 1000,
    color: '#94a3b8',
    defaultThicknessMm: 200,
  },
  {
    id: 'beton_arme',
    name: 'Béton armé / Dalle béton',
    category: 'structure',
    lambda: 2.3,
    density: 2400,
    specificHeat: 1000,
    color: '#64748b',
    defaultThicknessMm: 200,
  },
  {
    id: 'brique_creuse',
    name: 'Brique creuse traditionnelle',
    category: 'structure',
    lambda: 0.45,
    density: 900,
    specificHeat: 920,
    color: '#c2410c',
    defaultThicknessMm: 200,
  },
  {
    id: 'brique_monomur',
    name: 'Brique alvéolaire isolante (type BGV / Monomur)',
    category: 'structure',
    lambda: 0.13,
    density: 720,
    specificHeat: 920,
    color: '#ea580c',
    defaultThicknessMm: 200,
  },
  {
    id: 'brique_pleine',
    name: 'Brique pleine ancienne',
    category: 'structure',
    lambda: 0.85,
    density: 1800,
    specificHeat: 920,
    color: '#9a3412',
    defaultThicknessMm: 220,
  },
  {
    id: 'pierre_calcaire_tendre',
    name: 'Pierre calcaire tendre / Tuffeau',
    category: 'structure',
    lambda: 1.1,
    density: 1800,
    specificHeat: 1000,
    color: '#d6d3d1',
    defaultThicknessMm: 450,
  },
  {
    id: 'pierre_dure_granit',
    name: 'Pierre dure (granit / basalte)',
    category: 'structure',
    lambda: 2.8,
    density: 2600,
    specificHeat: 1000,
    color: '#78716c',
    defaultThicknessMm: 500,
  },
  {
    id: 'beton_cellulaire',
    name: 'Béton cellulaire (Siporex)',
    category: 'structure',
    lambda: 0.11,
    density: 450,
    specificHeat: 1000,
    color: '#e2e8f0',
    defaultThicknessMm: 250,
  },
  {
    id: 'pise_terre_crue',
    name: 'Pisé / Terre crue',
    category: 'structure',
    lambda: 1.1,
    density: 1900,
    specificHeat: 1000,
    color: '#a16207',
    defaultThicknessMm: 500,
  },
  {
    id: 'bois_resineux',
    name: 'Bois massif résineux (sapin / épicéa / douglas)',
    category: 'structure',
    lambda: 0.13,
    density: 500,
    specificHeat: 1600,
    color: '#b45309',
    defaultThicknessMm: 140,
  },
  {
    id: 'bois_feuillu',
    name: 'Bois massif feuillu (chêne / châtaignier)',
    category: 'structure',
    lambda: 0.18,
    density: 700,
    specificHeat: 1600,
    color: '#78350f',
    defaultThicknessMm: 140,
  },
  {
    id: 'osb',
    name: 'Panneau OSB 3',
    category: 'structure',
    lambda: 0.13,
    density: 650,
    specificHeat: 1700,
    color: '#d97706',
    defaultThicknessMm: 18,
  },
  {
    id: 'hourdis_beton',
    name: 'Plancher poutrelles + hourdis béton',
    category: 'structure',
    lambda: 1.2,
    density: 1600,
    specificHeat: 1000,
    color: '#71717a',
    defaultThicknessMm: 200,
  },

  // Isolants biosourcés (fort déphasage)
  {
    id: 'laine_bois_semi_rigide',
    name: 'Laine de bois semi-rigide (55 kg/m³)',
    category: 'insulation_bio',
    lambda: 0.038,
    density: 55,
    specificHeat: 2100,
    color: '#ca8a04',
    defaultThicknessMm: 140,
  },
  {
    id: 'fibre_bois_haute_densite',
    name: 'Fibre de bois haute densité / ITE (140 kg/m³)',
    category: 'insulation_bio',
    lambda: 0.042,
    density: 140,
    specificHeat: 2100,
    color: '#a16207',
    defaultThicknessMm: 160,
  },
  {
    id: 'fibre_bois_sarking',
    name: 'Panneau fibre de bois rigide / Sarking (180 kg/m³)',
    category: 'insulation_bio',
    lambda: 0.045,
    density: 180,
    specificHeat: 2100,
    color: '#854d0e',
    defaultThicknessMm: 100,
  },
  {
    id: 'ouate_cellulose_insufflee',
    name: 'Ouate de cellulose insufflée (55 kg/m³)',
    category: 'insulation_bio',
    lambda: 0.039,
    density: 55,
    specificHeat: 2000,
    color: '#a8a29e',
    defaultThicknessMm: 240,
  },
  {
    id: 'ouate_cellulose_soufflee',
    name: 'Ouate de cellulose soufflée combles (32 kg/m³)',
    category: 'insulation_bio',
    lambda: 0.041,
    density: 32,
    specificHeat: 2000,
    color: '#d6d3d1',
    defaultThicknessMm: 300,
  },
  {
    id: 'liege_expanse',
    name: 'Liège expansé (115 kg/m³)',
    category: 'insulation_bio',
    lambda: 0.04,
    density: 115,
    specificHeat: 1700,
    color: '#7c2d12',
    defaultThicknessMm: 120,
  },
  {
    id: 'laine_chanvre',
    name: 'Laine de chanvre / coton (40 kg/m³)',
    category: 'insulation_bio',
    lambda: 0.04,
    density: 40,
    specificHeat: 1800,
    color: '#84cc16',
    defaultThicknessMm: 140,
  },
  {
    id: 'beton_chanvre',
    name: 'Béton de chanvre (330 kg/m³)',
    category: 'insulation_bio',
    lambda: 0.08,
    density: 330,
    specificHeat: 1500,
    color: '#bef264',
    defaultThicknessMm: 150,
  },

  // Isolants minéraux
  {
    id: 'laine_verre_gr32',
    name: 'Laine de verre performante GR32 (24 kg/m³)',
    category: 'insulation_mineral',
    lambda: 0.032,
    density: 24,
    specificHeat: 1030,
    color: '#facc15',
    defaultThicknessMm: 120,
  },
  {
    id: 'laine_verre_std',
    name: 'Laine de verre standard λ35 (18 kg/m³)',
    category: 'insulation_mineral',
    lambda: 0.035,
    density: 18,
    specificHeat: 1030,
    color: '#fde047',
    defaultThicknessMm: 120,
  },
  {
    id: 'laine_verre_soufflee',
    name: 'Laine de verre soufflée combles λ45 (12 kg/m³)',
    category: 'insulation_mineral',
    lambda: 0.045,
    density: 12,
    specificHeat: 1030,
    color: '#fef08a',
    defaultThicknessMm: 260,
  },
  {
    id: 'laine_roche_semi',
    name: 'Laine de roche semi-rigide (45 kg/m³)',
    category: 'insulation_mineral',
    lambda: 0.035,
    density: 45,
    specificHeat: 1030,
    color: '#eab308',
    defaultThicknessMm: 140,
  },
  {
    id: 'laine_roche_ite',
    name: 'Laine de roche haute densité ITE (120 kg/m³)',
    category: 'insulation_mineral',
    lambda: 0.036,
    density: 120,
    specificHeat: 1030,
    color: '#ca8a04',
    defaultThicknessMm: 160,
  },

  // Isolants synthétiques
  {
    id: 'pse_blanc',
    name: 'Polystyrène expansé PSE blanc λ38',
    category: 'insulation_synthetic',
    lambda: 0.038,
    density: 16,
    specificHeat: 1450,
    color: '#f8fafc',
    defaultThicknessMm: 100,
  },
  {
    id: 'pse_graphite',
    name: 'Polystyrène expansé graphité ITE λ31',
    category: 'insulation_synthetic',
    lambda: 0.031,
    density: 18,
    specificHeat: 1450,
    color: '#cbd5e1',
    defaultThicknessMm: 140,
  },
  {
    id: 'xps_extrude',
    name: 'Polystyrène extrudé XPS (sol / sous-dalle)',
    category: 'insulation_synthetic',
    lambda: 0.034,
    density: 32,
    specificHeat: 1450,
    color: '#38bdf8',
    defaultThicknessMm: 100,
  },
  {
    id: 'polyurethane_pir',
    name: 'Polyuréthane PIR / PUR λ22',
    category: 'insulation_synthetic',
    lambda: 0.022,
    density: 32,
    specificHeat: 1400,
    color: '#fbbf24',
    defaultThicknessMm: 100,
  },

  // Plaques, Enduits & Parements
  {
    id: 'placo_ba13',
    name: 'Plaque de plâtre BA13',
    category: 'lining',
    lambda: 0.25,
    density: 900,
    specificHeat: 1000,
    color: '#f1f5f9',
    defaultThicknessMm: 13,
  },
  {
    id: 'fermacell',
    name: 'Plaque gypse-cellulose (Fermacell)',
    category: 'lining',
    lambda: 0.32,
    density: 1150,
    specificHeat: 1100,
    color: '#e2e8f0',
    defaultThicknessMm: 12.5,
  },
  {
    id: 'enduit_platre',
    name: 'Enduit plâtre intérieur',
    category: 'lining',
    lambda: 0.57,
    density: 1100,
    specificHeat: 1000,
    color: '#f8fafc',
    defaultThicknessMm: 15,
  },
  {
    id: 'enduit_ciment',
    name: 'Enduit mortier ciment / crépi extérieur',
    category: 'lining',
    lambda: 1.15,
    density: 1900,
    specificHeat: 1000,
    color: '#cbd5e1',
    defaultThicknessMm: 20,
    sri: 52,
    solarAbsorptance: 0.55,
  },
  {
    id: 'enduit_chaux',
    name: 'Enduit chaux-sable',
    category: 'lining',
    lambda: 0.87,
    density: 1600,
    specificHeat: 1000,
    color: '#fef3c7',
    defaultThicknessMm: 20,
    sri: 78,
    solarAbsorptance: 0.35,
  },
  {
    id: 'chape_ciment',
    name: 'Chape ciment + carrelage',
    category: 'lining',
    lambda: 1.4,
    density: 2000,
    specificHeat: 1000,
    color: '#94a3b8',
    defaultThicknessMm: 60,
  },
  {
    id: 'parquet_bois',
    name: 'Parquet bois massif',
    category: 'lining',
    lambda: 0.15,
    density: 650,
    specificHeat: 1600,
    color: '#d97706',
    defaultThicknessMm: 18,
  },
  {
    id: 'bardage_bois',
    name: 'Bardage bois extérieur',
    category: 'lining',
    lambda: 0.13,
    density: 500,
    specificHeat: 1600,
    color: '#92400e',
    defaultThicknessMm: 22,
  },

  // Lames d'air
  {
    id: 'lame_air_non_ventilee',
    name: "Lame d'air immobile non ventilée",
    category: 'air',
    lambda: 0.14,
    density: 1.2,
    specificHeat: 1005,
    color: '#e0f2fe',
    defaultThicknessMm: 25,
  },

  // Couverture
  {
    id: 'tuile_terre_cuite',
    name: 'Tuiles terre cuite / Ardoise (couverture)',
    category: 'roofing',
    lambda: 1.0,
    density: 2000,
    specificHeat: 900,
    color: '#b91c1c',
    defaultThicknessMm: 20,
    sri: 35,
    solarAbsorptance: 0.7,
  },
  {
    id: 'etancheite_epdm',
    name: 'Membrane étanchéité EPDM noir (1.5 mm)',
    category: 'roofing',
    lambda: 0.25,
    density: 1150,
    specificHeat: 1400,
    color: '#334155',
    defaultThicknessMm: 1.5,
    sri: 5,
    solarAbsorptance: 0.94,
  },
  {
    id: 'epdm_blanc',
    name: 'Membrane étanchéité EPDM blanc (1.5 mm)',
    category: 'roofing',
    lambda: 0.25,
    density: 1150,
    specificHeat: 1400,
    color: '#f1f5f9',
    defaultThicknessMm: 1.5,
    sri: 95,
    solarAbsorptance: 0.24,
  },
  {
    id: 'pvc_blanc',
    name: 'Membrane étanchéité PVC blanc (1.5 mm)',
    category: 'roofing',
    lambda: 0.17,
    density: 1350,
    specificHeat: 1000,
    color: '#f8fafc',
    defaultThicknessMm: 1.5,
    sri: 102,
    solarAbsorptance: 0.2,
  },
  {
    id: 'pvc_gris',
    name: 'Membrane étanchéité PVC gris (1.5 mm)',
    category: 'roofing',
    lambda: 0.17,
    density: 1350,
    specificHeat: 1000,
    color: '#94a3b8',
    defaultThicknessMm: 1.5,
    sri: 55,
    solarAbsorptance: 0.55,
  },
  {
    id: 'tpo_ultraply_1_2',
    name: 'TPO Membrane UltraPly™ TPO 1.2 mm',
    category: 'roofing',
    lambda: 0.19,
    density: 985,
    specificHeat: 1800,
    color: '#e2e8f0',
    defaultThicknessMm: 1.2,
    sri: 104,
    solarAbsorptance: 0.19,
  },
  {
    id: 'bitume_bicouche_rouge',
    name: 'Étanchéité bitume bi-couche rouge (autoprotégée)',
    category: 'roofing',
    lambda: 0.23,
    density: 1150,
    specificHeat: 1000,
    color: '#991b1b',
    defaultThicknessMm: 7,
    sri: 26,
    solarAbsorptance: 0.76,
  },
];

export const GLAZINGS_DB: GlazingDef[] = [
  { id: 'sv_4', name: 'Simple vitrage 4 mm', ug: 5.8, solarFactor: 0.85 },
  { id: 'dv_ancien', name: 'Double vitrage ancien (4/12/4 air)', ug: 2.9, solarFactor: 0.75 },
  {
    id: 'dv_10_16_4_air',
    name: 'Double vitrage acoustique 10/16/4 (air, sans FE)',
    ug: 2.7,
    solarFactor: 0.68,
  },
  { id: 'dv_fe_air', name: 'Double vitrage FE air (4/16/4)', ug: 1.5, solarFactor: 0.63 },
  { id: 'dv_fe_argon', name: 'Double vitrage VIR Argon (4/16/4)', ug: 1.1, solarFactor: 0.6 },
  {
    id: 'dv_10_16_4_argon',
    name: 'Double vitrage acoustique 10/16/4 (Argon FE)',
    ug: 1.1,
    solarFactor: 0.56,
  },
  {
    id: 'dv_acoustique_442s_16_8',
    name: 'Vitrage acoustique 44.2S / 16 argon / TBE 8',
    ug: 1.1,
    solarFactor: 0.54,
  },
  {
    id: 'dv_sp510_446_14_4_argon',
    name: 'Double vitrage sécurité 44.6 (SP510) / 14 Argon / 4 FE',
    ug: 1.15,
    solarFactor: 0.55,
  },
  { id: 'tv_argon', name: 'Triple vitrage VIR Argon (4/16/4/16/4)', ug: 0.6, solarFactor: 0.5 },
  { id: 'porte_pleine_ancienne', name: 'Porte pleine bois ancienne (non isolée)', ug: 3.5, solarFactor: 0 },
  { id: 'porte_isolee', name: 'Porte pleine isolée moderne', ug: 1.3, solarFactor: 0 },
];

export const FRAMES_DB: FrameDef[] = [
  { id: 'bois_ancien', name: 'Bois ancien', uf: 2.2, frameFraction: 0.28, psiG: 0.08 },
  { id: 'bois_recent', name: 'Bois performant', uf: 1.5, frameFraction: 0.25, psiG: 0.05 },
  { id: 'pvc_ancien', name: 'PVC ancien', uf: 2.0, frameFraction: 0.28, psiG: 0.07 },
  { id: 'pvc_recent', name: 'PVC récent multichambres', uf: 1.3, frameFraction: 0.25, psiG: 0.04 },
  { id: 'alu_sans_rpt', name: 'Aluminium sans rupture pont thermique', uf: 5.5, frameFraction: 0.22, psiG: 0.11 },
  { id: 'alu_rpt', name: 'Aluminium à rupture de pont thermique', uf: 1.8, frameFraction: 0.22, psiG: 0.05 },
  { id: 'alu_bois_perf', name: 'Mixte Bois-Alu haute performance', uf: 1.2, frameFraction: 0.24, psiG: 0.04 },
];

export interface BoundaryPreset {
  id: BoundaryType;
  label: string;
  shortLabel: string;
  b: number;
  description: string;
}

export const BOUNDARY_PRESETS: Record<BoundaryType, BoundaryPreset> = {
  exterior: {
    id: 'exterior',
    label: 'Donnant sur extérieur',
    shortLabel: 'Extérieur',
    b: 1.0,
    description: 'Paroi directement exposée à l’air extérieur (b = 1,00)',
  },
  open_interior: {
    id: 'open_interior',
    label: 'Aucun mur (ouvert sur volume chauffé)',
    shortLabel: 'Sans mur (ouvert)',
    b: 0.0,
    description:
      'Ouverture intérieure vers un autre volume chauffé : mur masqué en 3D et exclu du bilan (0 W)',
  },
  party_wall_heated: {
    id: 'party_wall_heated',
    label: 'Mur mitoyen chauffé',
    shortLabel: 'Mitoyen chauffé',
    b: 0.0,
    description: 'Adossé à un logement voisin chauffé (déperditions nulles, b = 0,00)',
  },
  garage: {
    id: 'garage',
    label: 'Local non chauffé (garage / cellier)',
    shortLabel: 'Garage / LNC',
    b: 0.65,
    description: 'Adjacent à un garage ou local non chauffé faiblement isolé (b = 0,65)',
  },
  unheated_attic: {
    id: 'unheated_attic',
    label: 'Combles perdus ventilés',
    shortLabel: 'Combles perdus',
    b: 0.95,
    description: 'Plafond sous combles perdus ventilés (b = 0,95)',
  },
  basement: {
    id: 'basement',
    label: 'Sous-sol non chauffé / Cave',
    shortLabel: 'Sous-sol',
    b: 0.45,
    description:
      'Plancher sur sous-sol enterré non chauffé (calcul ISO 13370 tenant compte de la T° du sol)',
  },
  crawlspace: {
    id: 'crawlspace',
    label: 'Vide sanitaire',
    shortLabel: 'Vide sanitaire',
    b: 0.65,
    description:
      'Plancher bas sur vide sanitaire (calcul ISO 13370 : résistance tampon + T° moyenne du sol)',
  },
  ground_slab: {
    id: 'ground_slab',
    label: 'Terre-plein (dalle sur sol)',
    shortLabel: 'Terre-plein',
    b: 0.44,
    description:
      'Dalle sur terre-plein (calcul ISO 13370 : inertie/résistance du sol + T° moyenne du sol)',
  },
  veranda: {
    id: 'veranda',
    label: 'Véranda non chauffée',
    shortLabel: 'Véranda',
    b: 0.8,
    description: 'Paroi donnant sur une véranda non chauffée (b = 0,80)',
  },
  custom: {
    id: 'custom',
    label: 'Coefficient b personnalisé',
    shortLabel: 'Personnalisé',
    b: 0.5,
    description: 'Saisie libre du coefficient de réduction de température b (0 à 1)',
  },
};

export interface DepartmentClimate {
  code: string;
  name: string;
  zone: string;
  tBaseRef: number; // à altitude <= 200 m
  djuRef: number;
}

export const FRANCE_DEPARTMENTS: DepartmentClimate[] = [
  { code: '75', name: 'Paris / Île-de-France', zone: 'H1a', tBaseRef: -7, djuRef: 2350 },
  { code: '59', name: 'Nord (Lille)', zone: 'H1a', tBaseRef: -9, djuRef: 2650 },
  { code: '67', name: 'Bas-Rhin (Strasbourg)', zone: 'H1b', tBaseRef: -15, djuRef: 2800 },
  { code: '54', name: 'Meurthe-et-Moselle (Nancy)', zone: 'H1b', tBaseRef: -15, djuRef: 2850 },
  { code: '21', name: "Côte-d'Or (Dijon)", zone: 'H1b', tBaseRef: -12, djuRef: 2700 },
  { code: '69', name: 'Rhône (Lyon)', zone: 'H1c', tBaseRef: -10, djuRef: 2450 },
  { code: '38', name: 'Isère (Grenoble)', zone: 'H1c', tBaseRef: -11, djuRef: 2600 },
  { code: '74', name: 'Haute-Savoie (Annecy)', zone: 'H1c', tBaseRef: -12, djuRef: 2950 },
  { code: '63', name: 'Puy-de-Dôme (Clermont-Ferrand)', zone: 'H1c', tBaseRef: -8, djuRef: 2600 },
  { code: '35', name: 'Ille-et-Vilaine (Rennes)', zone: 'H2a', tBaseRef: -4, djuRef: 2250 },
  { code: '29', name: 'Finistère (Brest)', zone: 'H2a', tBaseRef: -4, djuRef: 2150 },
  { code: '44', name: 'Loire-Atlantique (Nantes)', zone: 'H2b', tBaseRef: -5, djuRef: 2150 },
  { code: '37', name: 'Indre-et-Loire (Tours)', zone: 'H2b', tBaseRef: -7, djuRef: 2350 },
  { code: '33', name: 'Gironde (Bordeaux)', zone: 'H2c', tBaseRef: -5, djuRef: 1950 },
  { code: '31', name: 'Haute-Garonne (Toulouse)', zone: 'H2c', tBaseRef: -5, djuRef: 2000 },
  { code: '26', name: 'Drôme (Valence)', zone: 'H2d', tBaseRef: -7, djuRef: 2150 },
  { code: '13', name: 'Bouches-du-Rhône (Marseille)', zone: 'H3', tBaseRef: -5, djuRef: 1650 },
  { code: '34', name: 'Hérault (Montpellier)', zone: 'H3', tBaseRef: -5, djuRef: 1600 },
  { code: '06', name: 'Alpes-Maritimes (Nice)', zone: 'H3', tBaseRef: -2, djuRef: 1450 },
];

export interface AssemblyPreset {
  id: string;
  name: string;
  category: SurfaceCategory;
  description: string;
  layers: Omit<MaterialLayer, 'id'>[];
}

export const ASSEMBLY_PRESETS: AssemblyPreset[] = [
  // Murs
  {
    id: 'wall_parpaing_non_isole',
    name: 'Parpaing 20 cm non isolé (années 60-70)',
    category: 'wall',
    description: 'Enduit plâtre + Parpaing 20 cm + Crépi ciment',
    layers: [
      { materialId: 'enduit_platre', thicknessMm: 15 },
      { materialId: 'parpaing_creux', thicknessMm: 200 },
      { materialId: 'enduit_ciment', thicknessMm: 20 },
    ],
  },
  {
    id: 'wall_parpaing_iti_ldv120',
    name: 'Parpaing + ITI Laine de verre 120 mm',
    category: 'wall',
    description: 'BA13 + LDV GR32 120 mm + Parpaing 200 mm + Crépi',
    layers: [
      { materialId: 'placo_ba13', thicknessMm: 13 },
      { materialId: 'laine_verre_gr32', thicknessMm: 120 },
      { materialId: 'parpaing_creux', thicknessMm: 200 },
      { materialId: 'enduit_ciment', thicknessMm: 20 },
    ],
  },
  {
    id: 'wall_brique_ite_fdb160',
    name: 'Brique + ITE Fibre de bois 160 mm (confort été)',
    category: 'wall',
    description: 'Plâtre + Brique 200 mm + Fibre de bois HD 160 mm + Enduit chaux',
    layers: [
      { materialId: 'enduit_platre', thicknessMm: 15 },
      { materialId: 'brique_creuse', thicknessMm: 200 },
      { materialId: 'fibre_bois_haute_densite', thicknessMm: 160 },
      { materialId: 'enduit_chaux', thicknessMm: 15 },
    ],
  },
  {
    id: 'wall_parpaing_ite_pse160',
    name: 'Parpaing + ITE PSE graphité 160 mm',
    category: 'wall',
    description: 'Plâtre + Parpaing 200 mm + PSE graphité 160 mm + Enduit',
    layers: [
      { materialId: 'enduit_platre', thicknessMm: 15 },
      { materialId: 'parpaing_creux', thicknessMm: 200 },
      { materialId: 'pse_graphite', thicknessMm: 160 },
      { materialId: 'enduit_ciment', thicknessMm: 10 },
    ],
  },
  {
    id: 'wall_pierre_ancien',
    name: 'Mur pierre calcaire 50 cm non isolé',
    category: 'wall',
    description: 'Enduit chaux + Pierre calcaire 500 mm + Enduit chaux',
    layers: [
      { materialId: 'enduit_chaux', thicknessMm: 20 },
      { materialId: 'pierre_calcaire_tendre', thicknessMm: 500 },
      { materialId: 'enduit_chaux', thicknessMm: 20 },
    ],
  },
  {
    id: 'wall_mob_laine_bois',
    name: 'Ossature bois + Laine de bois 200 mm',
    category: 'wall',
    description: 'Fermacell + OSB + Laine bois 140 (ossature 12%) + Fibre bois 60 + Bardage',
    layers: [
      { materialId: 'fermacell', thicknessMm: 12.5 },
      { materialId: 'osb', thicknessMm: 15 },
      {
        materialId: 'laine_bois_semi_rigide',
        thicknessMm: 140,
        framingMaterialId: 'bois_resineux',
        framingFraction: 0.12,
      },
      { materialId: 'fibre_bois_haute_densite', thicknessMm: 60 },
      { materialId: 'bardage_bois', thicknessMm: 22 },
    ],
  },

  // Toitures
  {
    id: 'roof_ancien_ldv100',
    name: 'Rampant ancien — LDV 100 mm',
    category: 'roof',
    description: 'BA13 + LDV 100 mm (entre chevrons 10%) + Tuiles',
    layers: [
      { materialId: 'placo_ba13', thicknessMm: 13 },
      {
        materialId: 'laine_verre_std',
        thicknessMm: 100,
        framingMaterialId: 'bois_resineux',
        framingFraction: 0.1,
      },
      { materialId: 'tuile_terre_cuite', thicknessMm: 20 },
    ],
  },
  {
    id: 'roof_rampant_ldv240',
    name: 'Rampant standard — Laine de verre 240 mm',
    category: 'roof',
    description: 'BA13 + LDV GR32 240 mm (chevrons 8%) + Tuiles',
    layers: [
      { materialId: 'placo_ba13', thicknessMm: 13 },
      {
        materialId: 'laine_verre_gr32',
        thicknessMm: 240,
        framingMaterialId: 'bois_resineux',
        framingFraction: 0.08,
      },
      { materialId: 'tuile_terre_cuite', thicknessMm: 20 },
    ],
  },
  {
    id: 'roof_rampant_laine_bois260',
    name: 'Rampant confort été — Laine de bois 260 mm + Sarking 60 mm',
    category: 'roof',
    description: 'BA13 + Laine bois 200 mm + Fibre bois rigide 60 mm + Tuiles',
    layers: [
      { materialId: 'placo_ba13', thicknessMm: 13 },
      {
        materialId: 'laine_bois_semi_rigide',
        thicknessMm: 200,
        framingMaterialId: 'bois_resineux',
        framingFraction: 0.08,
      },
      { materialId: 'fibre_bois_sarking', thicknessMm: 60 },
      { materialId: 'tuile_terre_cuite', thicknessMm: 20 },
    ],
  },
  {
    id: 'roof_combles_ouate350',
    name: 'Combles perdus — Ouate de cellulose 350 mm',
    category: 'roof',
    description: 'BA13 + Ouate de cellulose soufflée 350 mm',
    layers: [
      { materialId: 'placo_ba13', thicknessMm: 13 },
      { materialId: 'ouate_cellulose_soufflee', thicknessMm: 350 },
    ],
  },
  {
    id: 'roof_plat_pir160',
    name: 'Toit plat — Béton + PIR 160 mm + EPDM',
    category: 'roof',
    description: 'Dalle béton 200 mm + Polyuréthane PIR 160 mm + EPDM',
    layers: [
      { materialId: 'beton_arme', thicknessMm: 200 },
      { materialId: 'polyurethane_pir', thicknessMm: 160 },
      { materialId: 'etancheite_epdm', thicknessMm: 5 },
    ],
  },

  // Planchers bas
  {
    id: 'floor_dalle_non_isolee',
    name: 'Dalle béton non isolée (ancien)',
    category: 'floor',
    description: 'Chape/Carrelage 60 mm + Dalle béton 180 mm',
    layers: [
      { materialId: 'chape_ciment', thicknessMm: 60 },
      { materialId: 'beton_arme', thicknessMm: 180 },
    ],
  },
  {
    id: 'floor_dalle_pir100',
    name: 'Plancher béton + Isolant PIR 100 mm',
    category: 'floor',
    description: 'Chape 60 mm + Polyuréthane PIR 100 mm + Hourdis béton 200 mm',
    layers: [
      { materialId: 'chape_ciment', thicknessMm: 60 },
      { materialId: 'polyurethane_pir', thicknessMm: 100 },
      { materialId: 'hourdis_beton', thicknessMm: 200 },
    ],
  },
  {
    id: 'floor_dalle_xps120',
    name: 'Dalle béton + XPS 120 mm sous dalle',
    category: 'floor',
    description: 'Chape 60 mm + Béton 180 mm + XPS 120 mm',
    layers: [
      { materialId: 'chape_ciment', thicknessMm: 60 },
      { materialId: 'beton_arme', thicknessMm: 180 },
      { materialId: 'xps_extrude', thicknessMm: 120 },
    ],
  },
];

export function getMaterialById(id: string, customMaterials: MaterialDef[] = []): MaterialDef {
  return (
    customMaterials.find((m) => m.id === id) ||
    MATERIALS_DB.find((m) => m.id === id) ||
    MATERIALS_DB[0]
  );
}

export function getGlazingById(id: string): GlazingDef {
  return GLAZINGS_DB.find((g) => g.id === id) || GLAZINGS_DB[3];
}

export function getFrameById(id: string): FrameDef {
  return FRAMES_DB.find((f) => f.id === id) || FRAMES_DB[3];
}

/**
 * Ajuste Tbase selon l'altitude (approximation réglementaire EN 12831 France :
 * environ -1°C par tranche de 200 m au-dessus de 200 m)
 */
export function adjustTBaseForAltitude(tBaseRef: number, altitudeM: number): number {
  if (altitudeM <= 200) return tBaseRef;
  const drop = Math.floor((altitudeM - 200) / 200);
  return tBaseRef - drop;
}

export function adjustDjuForAltitude(djuRef: number, altitudeM: number): number {
  if (altitudeM <= 200) return djuRef;
  return Math.round(djuRef + (altitudeM - 200) * 1.1);
}

/**
 * Température moyenne annuelle du sol en profondeur (°C) selon zone climatique et altitude
 * (utilisée par ISO 13370 / EN 12831 pour les déperditions par le sol)
 */
export function getDefaultGroundTemp(zone: string, altitudeM: number): number {
  const base = zone.startsWith('H3') ? 14 : zone.startsWith('H2') ? 12 : 10.5;
  const altDrop = altitudeM > 200 ? ((altitudeM - 200) / 200) * 1.0 : 0;
  return Math.round(Math.max(4, base - altDrop) * 10) / 10;
}

/**
 * Température effective du sol sous dalle en période de grand froid (à Tbase, °C) :
 * tient compte de l'onde thermique annuelle hivernale (~ -4,5 °C par rapport à la moyenne annuelle)
 * et de la sévérité de Tbase en périphérie.
 */
export function getDefaultWinterGroundTemp(
  zone: string,
  altitudeM: number,
  tBase: number
): number {
  const mean = getDefaultGroundTemp(zone, altitudeM);
  const tWinter = mean - 4.5 + 0.15 * (tBase + 7);
  return Math.round(Math.max(1.5, Math.min(mean - 1, tWinter)) * 10) / 10;
}

export interface SummerClimateData {
  /** Température extérieure maximale de calcul été (°C) */
  tSummerDesignExt: number;
  /** Nombre moyen de jours chauds nécessitant climatisation à 25 °C */
  coolingDays: number;
  /** Degrés-jours de refroidissement base 25 °C (K·j) */
  djc25: number;
}

/**
 * Données climatiques estivales indicatives par zone climatique France (RT2012/RE2020)
 */
export function getSummerClimateData(zone: string, altitudeM: number): SummerClimateData {
  let tExt = 33;
  let days = 30;
  let djc25 = 75;

  if (zone.startsWith('H3')) {
    tExt = 37;
    days = 75;
    djc25 = 240;
  } else if (zone === 'H2c' || zone === 'H2d') {
    tExt = 36;
    days = 50;
    djc25 = 155;
  } else if (zone === 'H1c' || zone === 'H1b' || zone === 'H2b') {
    tExt = 34;
    days = 35;
    djc25 = 100;
  } else {
    // H1a, H2a
    tExt = 32;
    days = 24;
    djc25 = 55;
  }

  const altDrop = altitudeM > 200 ? ((altitudeM - 200) / 100) * 0.6 : 0;
  const tSummerDesignExt = Math.round(Math.max(25, tExt - altDrop) * 10) / 10;
  const factor = Math.max(0.25, 1 - altDrop / 10);
  return {
    tSummerDesignExt,
    coolingDays: Math.round(days * factor),
    djc25: Math.round(djc25 * factor),
  };
}
