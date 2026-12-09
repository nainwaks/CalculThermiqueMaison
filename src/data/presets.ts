import {
  BoundaryType,
  HouseScenario,
  HouseVolume,
  MaterialLayer,
  Opening,
  SurfaceCategory,
  SurfaceSlot,
  ThermalSurface,
} from '../types/thermal';

let idCounter = 1;
export function uid(prefix = 'id'): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter}`;
}

export function makeLayers(
  items: Array<Omit<MaterialLayer, 'id'>>
): MaterialLayer[] {
  return items.map((item, idx) => ({
    ...item,
    id: `lay_${idx}_${Math.random().toString(36).slice(2, 7)}`,
  }));
}

export function createSurface(
  slot: SurfaceSlot,
  label: string,
  category: SurfaceCategory,
  boundary: BoundaryType,
  layers: Array<Omit<MaterialLayer, 'id'>>,
  openings: Opening[] = []
): ThermalSurface {
  return {
    slot,
    label,
    category,
    boundary,
    customB: 0.5,
    layers: makeLayers(layers),
    openings,
  };
}

export function createDefaultSurfaces(opts?: {
  wallLayers?: Array<Omit<MaterialLayer, 'id'>>;
  roofLayers?: Array<Omit<MaterialLayer, 'id'>>;
  floorLayers?: Array<Omit<MaterialLayer, 'id'>>;
  floorBoundary?: BoundaryType;
}): Record<SurfaceSlot, ThermalSurface> {
  const wallLayers = opts?.wallLayers ?? [
    { materialId: 'placo_ba13', thicknessMm: 13 },
    { materialId: 'laine_verre_gr32', thicknessMm: 120 },
    { materialId: 'parpaing_creux', thicknessMm: 200 },
    { materialId: 'enduit_ciment', thicknessMm: 20 },
  ];
  const roofLayers = opts?.roofLayers ?? [
    { materialId: 'placo_ba13', thicknessMm: 13 },
    {
      materialId: 'laine_bois_semi_rigide',
      thicknessMm: 220,
      framingMaterialId: 'bois_resineux',
      framingFraction: 0.08,
    },
    { materialId: 'tuile_terre_cuite', thicknessMm: 20 },
  ];
  const floorLayers = opts?.floorLayers ?? [
    { materialId: 'chape_ciment', thicknessMm: 60 },
    { materialId: 'polyurethane_pir', thicknessMm: 80 },
    { materialId: 'beton_arme', thicknessMm: 180 },
  ];
  const floorBoundary = opts?.floorBoundary ?? 'crawlspace';

  return {
    wall_north: createSurface('wall_north', 'Façade Nord', 'wall', 'exterior', wallLayers),
    wall_south: createSurface('wall_south', 'Façade Sud', 'wall', 'exterior', wallLayers),
    wall_east: createSurface('wall_east', 'Façade Est', 'wall', 'exterior', wallLayers),
    wall_west: createSurface('wall_west', 'Façade Ouest', 'wall', 'exterior', wallLayers),
    roof_north: createSurface('roof_north', 'Pan de toit Nord', 'roof', 'exterior', roofLayers),
    roof_south: createSurface('roof_south', 'Pan de toit Sud', 'roof', 'exterior', roofLayers),
    roof_east: createSurface('roof_east', 'Pan de toit Est', 'roof', 'exterior', roofLayers),
    roof_west: createSurface('roof_west', 'Pan de toit Ouest', 'roof', 'exterior', roofLayers),
    roof_flat: createSurface('roof_flat', 'Toiture / Plafond', 'roof', 'exterior', roofLayers),
    floor_ground: createSurface('floor_ground', 'Plancher bas', 'floor', floorBoundary, floorLayers),
  };
}

export function createNewVolume(name: string, x = 0, z = 0, heated = true): HouseVolume {
  return {
    id: uid('vol'),
    name,
    heated,
    position: { x, z },
    dimensions: {
      length: heated ? 6 : 5,
      width: heated ? 5 : 4,
      wallHeight: 2.7,
      floorsCount: 1,
    },
    roof: {
      type: heated ? 'flat' : 'gable',
      ridgeAxis: 'x',
      pitchDeg: heated ? 0 : 25,
      atticType: heated ? 'heated' : 'unheated',
    },
    surfaces: createDefaultSurfaces(),
  };
}

/* ---------------- Préréglages de maisons complètes ---------------- */

export interface HouseTemplate {
  id: string;
  name: string;
  subtitle: string;
  scenarios: HouseScenario[];
}

function buildPavillon1975Scenario(renovated: boolean): HouseScenario {
  const wallLayers: Array<Omit<MaterialLayer, 'id'>> = renovated
    ? [
        { materialId: 'enduit_platre', thicknessMm: 15 },
        { materialId: 'parpaing_creux', thicknessMm: 200 },
        { materialId: 'fibre_bois_haute_densite', thicknessMm: 160 },
        { materialId: 'enduit_chaux', thicknessMm: 15 },
      ]
    : [
        { materialId: 'enduit_platre', thicknessMm: 15 },
        { materialId: 'parpaing_creux', thicknessMm: 200 },
        { materialId: 'enduit_ciment', thicknessMm: 20 },
      ];

  const roofLayers: Array<Omit<MaterialLayer, 'id'>> = renovated
    ? [
        { materialId: 'placo_ba13', thicknessMm: 13 },
        {
          materialId: 'laine_bois_semi_rigide',
          thicknessMm: 220,
          framingMaterialId: 'bois_resineux',
          framingFraction: 0.08,
        },
        { materialId: 'fibre_bois_sarking', thicknessMm: 60 },
        { materialId: 'tuile_terre_cuite', thicknessMm: 20 },
      ]
    : [
        { materialId: 'placo_ba13', thicknessMm: 13 },
        {
          materialId: 'laine_verre_std',
          thicknessMm: 100,
          framingMaterialId: 'bois_resineux',
          framingFraction: 0.1,
        },
        { materialId: 'tuile_terre_cuite', thicknessMm: 20 },
      ];

  const floorLayers: Array<Omit<MaterialLayer, 'id'>> = renovated
    ? [
        { materialId: 'chape_ciment', thicknessMm: 60 },
        { materialId: 'beton_arme', thicknessMm: 180 },
        { materialId: 'polyurethane_pir', thicknessMm: 100 },
      ]
    : [
        { materialId: 'chape_ciment', thicknessMm: 60 },
        { materialId: 'beton_arme', thicknessMm: 180 },
      ];

  const glazing = renovated ? 'dv_fe_argon' : 'dv_ancien';
  const frame = renovated ? 'pvc_recent' : 'bois_ancien';
  const doorGlazing = renovated ? 'porte_isolee' : 'porte_pleine_ancienne';

  const surfaces = createDefaultSurfaces({
    wallLayers,
    roofLayers,
    floorLayers,
    floorBoundary: 'basement',
  });

  surfaces.wall_south.openings = [
    {
      id: 'op_s_1',
      name: 'Baie vitrée salon',
      type: 'sliding_door',
      width: 2.4,
      height: 2.15,
      offsetX: -2.0,
      sillHeight: 0.05,
      glazingId: glazing,
      frameId: renovated ? 'alu_rpt' : 'alu_sans_rpt',
      hasShutters: true,
    },
    {
      id: 'op_s_2',
      name: 'Porte-fenêtre séjour',
      type: 'french_door',
      width: 1.4,
      height: 2.15,
      offsetX: 1.8,
      sillHeight: 0.05,
      glazingId: glazing,
      frameId: frame,
      hasShutters: true,
    },
  ];

  surfaces.wall_north.openings = [
    {
      id: 'op_n_1',
      name: "Porte d'entrée",
      type: 'door',
      width: 0.95,
      height: 2.15,
      offsetX: 0,
      sillHeight: 0,
      glazingId: doorGlazing,
      frameId: frame,
      hasShutters: false,
    },
    {
      id: 'op_n_2',
      name: 'Fenêtre cuisine',
      type: 'window',
      width: 1.2,
      height: 1.15,
      offsetX: -2.8,
      sillHeight: 1.0,
      glazingId: glazing,
      frameId: frame,
      hasShutters: true,
    },
    {
      id: 'op_n_3',
      name: 'Fenêtre salle de bain',
      type: 'window',
      width: 0.8,
      height: 0.95,
      offsetX: 2.8,
      sillHeight: 1.2,
      glazingId: glazing,
      frameId: frame,
      hasShutters: false,
    },
  ];

  surfaces.wall_east.openings = [
    {
      id: 'op_e_1',
      name: 'Fenêtre chambre RDC',
      type: 'window',
      width: 1.2,
      height: 1.35,
      offsetX: 0,
      sillHeight: 0.9,
      glazingId: glazing,
      frameId: frame,
      hasShutters: true,
    },
    {
      id: 'op_e_2',
      name: 'Fenêtre pignon Est',
      type: 'window',
      width: 1.1,
      height: 1.15,
      offsetX: 0,
      sillHeight: 3.2,
      glazingId: glazing,
      frameId: frame,
      hasShutters: true,
    },
  ];

  surfaces.wall_west.openings = [
    {
      id: 'op_w_1',
      name: 'Fenêtre pignon Ouest',
      type: 'window',
      width: 1.1,
      height: 1.15,
      offsetX: 0,
      sillHeight: 3.2,
      glazingId: glazing,
      frameId: frame,
      hasShutters: true,
    },
  ];

  surfaces.roof_south.openings = [
    {
      id: 'op_rs_1',
      name: 'Velux chambre Sud 1',
      type: 'roof_window',
      width: 1.14,
      height: 1.18,
      offsetX: -2.2,
      sillHeight: 1.6,
      glazingId: glazing,
      frameId: 'bois_recent',
      hasShutters: renovated,
    },
    {
      id: 'op_rs_2',
      name: 'Velux chambre Sud 2',
      type: 'roof_window',
      width: 1.14,
      height: 1.18,
      offsetX: 2.2,
      sillHeight: 1.6,
      glazingId: glazing,
      frameId: 'bois_recent',
      hasShutters: renovated,
    },
  ];

  surfaces.roof_north.openings = [
    {
      id: 'op_rn_1',
      name: 'Velux palier Nord',
      type: 'roof_window',
      width: 0.78,
      height: 0.98,
      offsetX: 0,
      sillHeight: 1.8,
      glazingId: glazing,
      frameId: 'bois_recent',
      hasShutters: false,
    },
  ];

  return {
    id: renovated ? 'scen_renov_1975' : 'scen_actuel_1975',
    name: renovated ? 'Scénario Rénovation' : 'État actuel (1975)',
    description: renovated
      ? 'ITE fibre de bois 160 mm + rampants laine de bois 280 mm + vitrages VIR + VMC Hygro B'
      : 'Pavillon parpaing non isolé, rampants LDV 100 mm, double vitrage ancien',
    volumes: [
      {
        id: 'vol_main_1975',
        name: 'Corps principal',
        heated: true,
        position: { x: 0, z: 0 },
        dimensions: {
          length: 10.5,
          width: 8.2,
          wallHeight: 2.9,
          floorsCount: 1,
        },
        roof: {
          type: 'gable',
          ridgeAxis: 'x',
          pitchDeg: 38,
          atticType: 'heated',
        },
        surfaces,
      },
    ],
    climate: {
      departmentCode: '69',
      cityLabel: 'Rhône (Lyon)',
      zone: 'H1c',
      altitudeM: 220,
      tBase: -10,
      tIndoor: 20,
      dju: 2450,
    },
    ventilation: {
      type: renovated ? 'vmc_sf_hygro_b' : 'vmc_sf_auto',
      heatRecoveryEfficiency: 0.82,
      airtightness: renovated ? 'good' : 'poor',
      achOverride: null,
    },
    thermalBridges: {
      mode: 'percent',
      percentOfTransmission: renovated ? 5 : 10,
      fixedWK: 25,
    },
    heatPump: {
      sizingFactor: 1.2,
      includeDhw: true,
      dhwPowerW: 500,
      scop: 3.6,
      electricityPriceEur: 0.25,
    },
  };
}

function buildMaisonEnLScenario(): HouseScenario {
  const mainSurfaces = createDefaultSurfaces({
    wallLayers: [
      { materialId: 'placo_ba13', thicknessMm: 13 },
      { materialId: 'laine_verre_gr32', thicknessMm: 120 },
      { materialId: 'brique_monomur', thicknessMm: 200 },
      { materialId: 'enduit_ciment', thicknessMm: 15 },
    ],
    roofLayers: [
      { materialId: 'placo_ba13', thicknessMm: 13 },
      {
        materialId: 'laine_bois_semi_rigide',
        thicknessMm: 240,
        framingMaterialId: 'bois_resineux',
        framingFraction: 0.08,
      },
      { materialId: 'tuile_terre_cuite', thicknessMm: 20 },
    ],
    floorBoundary: 'crawlspace',
  });

  // Mur Est donnant en partie sur garage non chauffé
  mainSurfaces.wall_east.boundary = 'garage';
  mainSurfaces.wall_south.openings = [
    {
      id: 'op_l_s1',
      name: 'Grande baie Sud',
      type: 'sliding_door',
      width: 3.0,
      height: 2.15,
      offsetX: 1.2,
      sillHeight: 0.05,
      glazingId: 'dv_fe_argon',
      frameId: 'alu_rpt',
      hasShutters: true,
    },
    {
      id: 'op_l_s2',
      name: 'Fenêtre étage Sud 1',
      type: 'window',
      width: 1.2,
      height: 1.25,
      offsetX: -2.4,
      sillHeight: 3.6,
      glazingId: 'dv_fe_argon',
      frameId: 'pvc_recent',
      hasShutters: true,
    },
    {
      id: 'op_l_s3',
      name: 'Fenêtre étage Sud 2',
      type: 'window',
      width: 1.2,
      height: 1.25,
      offsetX: 2.4,
      sillHeight: 3.6,
      glazingId: 'dv_fe_argon',
      frameId: 'pvc_recent',
      hasShutters: true,
    },
  ];
  mainSurfaces.wall_north.openings = [
    {
      id: 'op_l_n1',
      name: "Porte d'entrée",
      type: 'door',
      width: 1.0,
      height: 2.15,
      offsetX: 0,
      sillHeight: 0,
      glazingId: 'porte_isolee',
      frameId: 'alu_rpt',
      hasShutters: false,
    },
  ];

  const extSurfaces = createDefaultSurfaces({
    wallLayers: [
      { materialId: 'fermacell', thicknessMm: 12.5 },
      { materialId: 'osb', thicknessMm: 15 },
      {
        materialId: 'laine_bois_semi_rigide',
        thicknessMm: 160,
        framingMaterialId: 'bois_resineux',
        framingFraction: 0.12,
      },
      { materialId: 'fibre_bois_haute_densite', thicknessMm: 60 },
      { materialId: 'bardage_bois', thicknessMm: 22 },
    ],
    roofLayers: [
      { materialId: 'beton_arme', thicknessMm: 180 },
      { materialId: 'polyurethane_pir', thicknessMm: 160 },
      { materialId: 'etancheite_epdm', thicknessMm: 5 },
    ],
    floorBoundary: 'ground_slab',
  });
  // Mur Nord de l'extension collé au corps principal chauffé
  extSurfaces.wall_north.boundary = 'party_wall_heated';
  extSurfaces.wall_south.openings = [
    {
      id: 'op_ext_s1',
      name: 'Baie vitrée extension',
      type: 'sliding_door',
      width: 2.6,
      height: 2.15,
      offsetX: 0,
      sillHeight: 0.05,
      glazingId: 'dv_fe_argon',
      frameId: 'alu_rpt',
      hasShutters: true,
    },
  ];

  const garageSurfaces = createDefaultSurfaces();

  return {
    id: 'scen_maison_l',
    name: 'Maison en L + Garage',
    description: 'Corps R+1 (toit 4 pans), extension ossature bois toit plat, garage accolé non chauffé',
    volumes: [
      {
        id: 'vol_l_main',
        name: 'Corps principal R+1',
        heated: true,
        position: { x: 0, z: 0 },
        dimensions: { length: 10.0, width: 7.5, wallHeight: 5.4, floorsCount: 2 },
        roof: { type: 'hip', ridgeAxis: 'x', pitchDeg: 30, atticType: 'unheated' },
        surfaces: mainSurfaces,
      },
      {
        id: 'vol_l_ext',
        name: 'Extension séjour (toit plat)',
        heated: true,
        position: { x: -2.5, z: 6.25 },
        dimensions: { length: 5.0, width: 5.0, wallHeight: 3.0, floorsCount: 1 },
        roof: { type: 'flat', ridgeAxis: 'x', pitchDeg: 0, atticType: 'heated' },
        surfaces: extSurfaces,
      },
      {
        id: 'vol_l_garage',
        name: 'Garage (non chauffé)',
        heated: false,
        position: { x: 7.25, z: 0.25 },
        dimensions: { length: 4.5, width: 6.5, wallHeight: 2.8, floorsCount: 1 },
        roof: { type: 'shed', ridgeAxis: 'z', pitchDeg: 14, atticType: 'unheated' },
        surfaces: garageSurfaces,
      },
    ],
    climate: {
      departmentCode: '44',
      cityLabel: 'Loire-Atlantique (Nantes)',
      zone: 'H2b',
      altitudeM: 40,
      tBase: -5,
      tIndoor: 20,
      dju: 2150,
    },
    ventilation: {
      type: 'vmc_sf_hygro_b',
      heatRecoveryEfficiency: 0.8,
      airtightness: 'rt2012',
      achOverride: null,
    },
    thermalBridges: {
      mode: 'percent',
      percentOfTransmission: 8,
      fixedWK: 20,
    },
    heatPump: {
      sizingFactor: 1.1,
      includeDhw: true,
      dhwPowerW: 500,
      scop: 3.8,
      electricityPriceEur: 0.25,
    },
  };
}

function buildMaisonMitoyenneScenario(): HouseScenario {
  const surfaces = createDefaultSurfaces({
    wallLayers: [
      { materialId: 'enduit_platre', thicknessMm: 15 },
      { materialId: 'brique_pleine', thicknessMm: 220 },
      { materialId: 'laine_verre_gr32', thicknessMm: 100 },
      { materialId: 'placo_ba13', thicknessMm: 13 },
    ],
    roofLayers: [
      { materialId: 'placo_ba13', thicknessMm: 13 },
      {
        materialId: 'ouate_cellulose_insufflee',
        thicknessMm: 240,
        framingMaterialId: 'bois_resineux',
        framingFraction: 0.08,
      },
      { materialId: 'tuile_terre_cuite', thicknessMm: 20 },
    ],
    floorBoundary: 'basement',
  });

  // Deux murs mitoyens chauffés (Est & Ouest)
  surfaces.wall_east.boundary = 'party_wall_heated';
  surfaces.wall_west.boundary = 'party_wall_heated';

  surfaces.wall_south.openings = [
    {
      id: 'op_m_s1',
      name: 'Baie jardin RDC',
      type: 'sliding_door',
      width: 2.2,
      height: 2.15,
      offsetX: 0,
      sillHeight: 0.05,
      glazingId: 'dv_fe_argon',
      frameId: 'pvc_recent',
      hasShutters: true,
    },
    {
      id: 'op_m_s2',
      name: 'Fenêtre chambre Sud 1',
      type: 'window',
      width: 1.15,
      height: 1.35,
      offsetX: -1.4,
      sillHeight: 3.6,
      glazingId: 'dv_fe_argon',
      frameId: 'pvc_recent',
      hasShutters: true,
    },
    {
      id: 'op_m_s3',
      name: 'Fenêtre chambre Sud 2',
      type: 'window',
      width: 1.15,
      height: 1.35,
      offsetX: 1.4,
      sillHeight: 3.6,
      glazingId: 'dv_fe_argon',
      frameId: 'pvc_recent',
      hasShutters: true,
    },
  ];

  surfaces.wall_north.openings = [
    {
      id: 'op_m_n1',
      name: "Porte d'entrée rue",
      type: 'door',
      width: 0.95,
      height: 2.15,
      offsetX: -1.6,
      sillHeight: 0,
      glazingId: 'porte_isolee',
      frameId: 'bois_recent',
      hasShutters: false,
    },
    {
      id: 'op_m_n2',
      name: 'Fenêtre rue RDC',
      type: 'window',
      width: 1.2,
      height: 1.35,
      offsetX: 1.2,
      sillHeight: 0.95,
      glazingId: 'dv_fe_argon',
      frameId: 'pvc_recent',
      hasShutters: true,
    },
    {
      id: 'op_m_n3',
      name: 'Fenêtre rue étage',
      type: 'window',
      width: 1.2,
      height: 1.35,
      offsetX: 0,
      sillHeight: 3.6,
      glazingId: 'dv_fe_argon',
      frameId: 'pvc_recent',
      hasShutters: true,
    },
  ];

  return {
    id: 'scen_mitoyenne',
    name: 'Maison de ville mitoyenne',
    description: 'Mitoyenne sur 2 côtés (Est & Ouest, b=0), R+1 + combles aménagés',
    volumes: [
      {
        id: 'vol_mit_main',
        name: 'Maison de ville',
        heated: true,
        position: { x: 0, z: 0 },
        dimensions: { length: 6.2, width: 9.5, wallHeight: 5.5, floorsCount: 2 },
        roof: { type: 'gable', ridgeAxis: 'x', pitchDeg: 40, atticType: 'heated' },
        surfaces,
      },
    ],
    climate: {
      departmentCode: '75',
      cityLabel: 'Paris / Île-de-France',
      zone: 'H1a',
      altitudeM: 60,
      tBase: -7,
      tIndoor: 20,
      dju: 2350,
    },
    ventilation: {
      type: 'vmc_df',
      heatRecoveryEfficiency: 0.82,
      airtightness: 'good',
      achOverride: null,
    },
    thermalBridges: {
      mode: 'percent',
      percentOfTransmission: 8,
      fixedWK: 15,
    },
    heatPump: {
      sizingFactor: 1.1,
      includeDhw: true,
      dhwPowerW: 400,
      scop: 3.7,
      electricityPriceEur: 0.25,
    },
  };
}

function buildMaisonLToitPlatScenario(renovated: boolean): HouseScenario {
  const mainWallLayers: Array<Omit<MaterialLayer, 'id'>> = renovated
    ? [
        { materialId: 'enduit_platre', thicknessMm: 15 },
        { materialId: 'parpaing_creux', thicknessMm: 200 },
        { materialId: 'fibre_bois_haute_densite', thicknessMm: 160 },
        { materialId: 'enduit_chaux', thicknessMm: 15 },
      ]
    : [
        { materialId: 'placo_ba13', thicknessMm: 13 },
        { materialId: 'laine_verre_gr32', thicknessMm: 100 },
        { materialId: 'parpaing_creux', thicknessMm: 200 },
        { materialId: 'enduit_ciment', thicknessMm: 20 },
      ];

  const flatRoofLayers: Array<Omit<MaterialLayer, 'id'>> = renovated
    ? [
        { materialId: 'beton_arme', thicknessMm: 200 },
        { materialId: 'polyurethane_pir', thicknessMm: 140 },
        { materialId: 'fibre_bois_sarking', thicknessMm: 80 },
        { materialId: 'etancheite_epdm', thicknessMm: 5 },
      ]
    : [
        { materialId: 'beton_arme', thicknessMm: 200 },
        { materialId: 'polyurethane_pir', thicknessMm: 100 },
        { materialId: 'etancheite_epdm', thicknessMm: 5 },
      ];

  const floorLayers: Array<Omit<MaterialLayer, 'id'>> = renovated
    ? [
        { materialId: 'chape_ciment', thicknessMm: 60 },
        { materialId: 'polyurethane_pir', thicknessMm: 100 },
        { materialId: 'beton_arme', thicknessMm: 180 },
      ]
    : [
        { materialId: 'chape_ciment', thicknessMm: 60 },
        { materialId: 'xps_extrude', thicknessMm: 60 },
        { materialId: 'beton_arme', thicknessMm: 180 },
      ];

  const glazing = renovated ? 'tv_argon' : 'dv_fe_argon';
  const frame = renovated ? 'alu_bois_perf' : 'alu_rpt';
  const doorGlazing = renovated ? 'porte_isolee' : 'porte_isolee';

  const mainSurfaces = createDefaultSurfaces({
    wallLayers: mainWallLayers,
    roofLayers: flatRoofLayers,
    floorLayers,
    floorBoundary: 'crawlspace',
  });

  mainSurfaces.wall_south.openings = [
    {
      id: 'op_ltp_s1',
      name: 'Baie séjour RDC Sud',
      type: 'sliding_door',
      width: 2.6,
      height: 2.15,
      offsetX: 2.4,
      sillHeight: 0.05,
      glazingId: glazing,
      frameId: frame,
      hasShutters: true,
      hasAirInlet: true,
      airInletMaxM3h: 45,
    },
    {
      id: 'op_ltp_s2',
      name: 'Fenêtre chambre étage Sud-Ouest',
      type: 'window',
      width: 1.35,
      height: 1.25,
      offsetX: -2.5,
      sillHeight: 3.55,
      glazingId: glazing,
      frameId: frame,
      hasShutters: true,
      hasAirInlet: true,
      airInletMaxM3h: 30,
    },
    {
      id: 'op_ltp_s3',
      name: 'Fenêtre chambre étage Sud-Est',
      type: 'window',
      width: 1.35,
      height: 1.25,
      offsetX: 2.4,
      sillHeight: 3.55,
      glazingId: glazing,
      frameId: frame,
      hasShutters: true,
      hasAirInlet: true,
      airInletMaxM3h: 30,
    },
  ];

  mainSurfaces.wall_north.openings = [
    {
      id: 'op_ltp_n1',
      name: "Porte d'entrée",
      type: 'door',
      width: 1.0,
      height: 2.15,
      offsetX: 0,
      sillHeight: 0,
      glazingId: doorGlazing,
      frameId: frame,
      hasShutters: false,
    },
    {
      id: 'op_ltp_n2',
      name: 'Fenêtre cuisine Nord',
      type: 'window',
      width: 1.2,
      height: 1.15,
      offsetX: -2.8,
      sillHeight: 1.0,
      glazingId: glazing,
      frameId: frame,
      hasShutters: true,
    },
    {
      id: 'op_ltp_n3',
      name: 'Fenêtre étage Nord',
      type: 'window',
      width: 1.1,
      height: 1.15,
      offsetX: 2.6,
      sillHeight: 3.55,
      glazingId: glazing,
      frameId: frame,
      hasShutters: true,
    },
  ];

  mainSurfaces.wall_east.openings = [
    {
      id: 'op_ltp_e1',
      name: 'Fenêtre bureau RDC Est',
      type: 'window',
      width: 1.2,
      height: 1.3,
      offsetX: 0,
      sillHeight: 0.9,
      glazingId: glazing,
      frameId: frame,
      hasShutters: true,
      hasAirInlet: true,
      airInletMaxM3h: 22,
    },
    {
      id: 'op_ltp_e2',
      name: 'Fenêtre étage Est',
      type: 'window',
      width: 1.15,
      height: 1.2,
      offsetX: 0,
      sillHeight: 3.55,
      glazingId: glazing,
      frameId: frame,
      hasShutters: true,
    },
  ];

  const extSurfaces = createDefaultSurfaces({
    wallLayers: mainWallLayers,
    roofLayers: flatRoofLayers,
    floorLayers,
    floorBoundary: 'ground_slab',
  });
  // Mur Nord de l'extension ouvert sur le bâtiment principal chauffé (pas de mur)
  extSurfaces.wall_north.boundary = 'open_interior';
  extSurfaces.wall_south.openings = [
    {
      id: 'op_ltp_ext_s1',
      name: 'Grande baie extension Sud',
      type: 'sliding_door',
      width: 3.2,
      height: 2.15,
      offsetX: 0,
      sillHeight: 0.05,
      glazingId: glazing,
      frameId: frame,
      hasShutters: true,
      hasAirInlet: true,
      airInletMaxM3h: 30,
    },
  ];
  extSurfaces.wall_east.openings = [
    {
      id: 'op_ltp_ext_e1',
      name: 'Baie terrasse Est',
      type: 'sliding_door',
      width: 1.8,
      height: 2.15,
      offsetX: 0,
      sillHeight: 0.05,
      glazingId: glazing,
      frameId: frame,
      hasShutters: true,
    },
  ];

  return {
    id: renovated ? 'scen_l_plat_renov' : 'scen_l_plat_actuel',
    name: renovated ? 'Variante ITE + Triple vitrage' : 'État actuel (Maison en L)',
    description: renovated
      ? 'Bâtiment R+1 + extension Sud toits plats avec ITE fibre de bois 160 mm, toiture renforcée et triple vitrage'
      : 'Bâtiment principal R+1 toit plat + extension toit plat côté Sud (sans garage)',
    orientationDeg: 0,
    volumes: [
      {
        id: 'vol_ltp_main',
        name: 'Bâtiment principal R+1',
        heated: true,
        position: { x: 0, z: 0 },
        dimensions: {
          length: 10.0,
          width: 7.5,
          wallHeight: 5.4,
          floorsCount: 2,
          ceilingHeight: 2.5,
        },
        roof: { type: 'flat', ridgeAxis: 'x', pitchDeg: 0, atticType: 'heated' },
        surfaces: mainSurfaces,
      },
      {
        id: 'vol_ltp_ext',
        name: 'Extension Sud (toit plat)',
        heated: true,
        position: { x: -2.5, z: 6.25 },
        anchor: { targetVolumeId: 'vol_ltp_main', side: 'south', align: 'west' },
        dimensions: {
          length: 5.0,
          width: 5.0,
          wallHeight: 3.0,
          floorsCount: 1,
          ceilingHeight: 2.6,
        },
        roof: { type: 'flat', ridgeAxis: 'x', pitchDeg: 0, atticType: 'heated' },
        surfaces: extSurfaces,
      },
    ],
    climate: {
      departmentCode: '69',
      cityLabel: 'Rhône (Lyon)',
      zone: 'H1c',
      altitudeM: 200,
      tBase: -10,
      tIndoor: 20,
      dju: 2450,
    },
    ventilation: {
      type: renovated ? 'vmc_df' : 'vmc_sf_hygro_b',
      heatRecoveryEfficiency: 0.85,
      airtightness: renovated ? 'rt2012' : 'good',
      achOverride: null,
    },
    thermalBridges: {
      mode: 'percent',
      percentOfTransmission: renovated ? 5 : 10,
      fixedWK: 20,
    },
    heatPump: {
      sizingFactor: 1.2,
      includeDhw: true,
      dhwPowerW: 500,
      scop: 3.7,
      electricityPriceEur: 0.25,
    },
  };
}

export const HOUSE_TEMPLATES: HouseTemplate[] = [
  {
    id: 'maison_l_toit_plat',
    name: 'Maison en L — Toits plats (par défaut)',
    subtitle: 'Bâtiment principal R+1 toit plat + extension Sud toit plat (sans garage)',
    scenarios: [buildMaisonLToitPlatScenario(false), buildMaisonLToitPlatScenario(true)],
  },
  {
    id: 'pavillon_1975',
    name: 'Pavillon 1975 (Avant / Après)',
    subtitle: '2 pans combles aménagés — inclut 2 scénarios comparables',
    scenarios: [buildPavillon1975Scenario(false), buildPavillon1975Scenario(true)],
  },
  {
    id: 'maison_en_l',
    name: 'Maison en L + Garage',
    subtitle: 'R+1 toit 4 pans + extension ossature bois toit plat + garage accolé',
    scenarios: [buildMaisonEnLScenario()],
  },
  {
    id: 'maison_mitoyenne',
    name: 'Maison de ville mitoyenne',
    subtitle: '2 murs mitoyens chauffés (b = 0) + VMC double flux',
    scenarios: [buildMaisonMitoyenneScenario()],
  },
];
