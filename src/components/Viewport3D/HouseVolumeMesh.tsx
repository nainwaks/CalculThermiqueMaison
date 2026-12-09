import React, { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { Edges, Html } from '@react-three/drei';
import { ThreeEvent } from '@react-three/fiber';
import {
  HouseVolume,
  Opening,
  SelectionTarget,
  SurfaceResult,
  SurfaceSlot,
  ViewColorMode,
} from '../../types/thermal';
import {
  computeAdjacentOpenWallCutouts,
  computeVolumeGeometry,
  WallCutoutRect,
} from '../../engine/geometry';
import { getHeatLossColor, getPhaseShiftColor } from '../../engine/colors';
import { getMaterialById } from '../../engine/materials';
import { getProceduralPbrSet, ProceduralPbrSet } from './proceduralTextures';

interface Props {
  volume: HouseVolume;
  allVolumes: HouseVolume[];
  surfaceResultsMap: Map<SurfaceSlot, SurfaceResult>;
  selection: SelectionTarget;
  viewColorMode: ViewColorMode;
  showLabels3D: boolean;
  transparentRoof: boolean;
  onSelect: (target: SelectionTarget) => void;
}

/** Crée une géométrie planaire 2D (dans le plan XY local) à partir d'un polygone 2D */
function createPolygonGeo(points: Array<[number, number]>): THREE.ShapeGeometry {
  const shape = new THREE.Shape();
  points.forEach(([x, y], idx) => {
    if (idx === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

/**
 * Construit un ou plusieurs polygones 2D pour un mur (rectangulaire, pignon ou trapèze)
 * en découpant proprement les ouvertures vers des volumes chauffés adjacents (open_interior).
 */
function createWallWithCutoutsGeos(
  span: number,
  topProfile: Array<[number, number]>, // de gauche (-span/2) à droite (+span/2)
  cutouts: WallCutoutRect[]
): THREE.ShapeGeometry[] {
  const half = span / 2;
  const topYAt = (u: number): number => {
    for (let i = 0; i < topProfile.length - 1; i++) {
      const [x0, y0] = topProfile[i];
      const [x1, y1] = topProfile[i + 1];
      if (u >= x0 - 1e-4 && u <= x1 + 1e-4) {
        const t = x1 === x0 ? 0 : (u - x0) / (x1 - x0);
        return y0 + (y1 - y0) * t;
      }
    }
    return topProfile[0][1];
  };

  if (cutouts.length === 0) {
    const pts: Array<[number, number]> = [
      [-half, 0],
      [half, 0],
      ...[...topProfile].reverse(),
    ];
    return [createPolygonGeo(pts)];
  }

  // Points de rupture horizontaux (bords du mur + sommets du profil haut + bords des découpes)
  const rawXs = [-half, half, ...topProfile.map((p) => p[0])];
  for (const c of cutouts) {
    rawXs.push(Math.max(-half, Math.min(half, c.u0)));
    rawXs.push(Math.max(-half, Math.min(half, c.u1)));
  }
  rawXs.sort((a, b) => a - b);

  const xs: number[] = [];
  for (const x of rawXs) {
    if (xs.length === 0 || x - xs[xs.length - 1] > 0.01) {
      xs.push(x);
    }
  }

  // Pour chaque sous-intervalle, hauteur du bas (découpé) vs hauteur du haut
  const segs: Array<{ a: number; b: number; bottomY: number; active: boolean }> = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i];
    const b = xs[i + 1];
    const mid = (a + b) / 2;
    let bottomY = 0;
    for (const c of cutouts) {
      if (mid >= c.u0 - 1e-4 && mid <= c.u1 + 1e-4) {
        bottomY = Math.max(bottomY, c.h);
      }
    }
    const topMid = topYAt(mid);
    const active = topMid - bottomY > 0.02;
    segs.push({ a, b, bottomY: Math.min(bottomY, topMid), active });
  }

  // Regrouper les segments actifs contigus en polygones simples fermés
  const geos: THREE.ShapeGeometry[] = [];
  let idx = 0;
  while (idx < segs.length) {
    if (!segs[idx].active) {
      idx++;
      continue;
    }
    const group: typeof segs = [];
    while (idx < segs.length && segs[idx].active) {
      group.push(segs[idx]);
      idx++;
    }
    const pts: Array<[number, number]> = [];
    const pushPt = (x: number, y: number) => {
      const prev = pts[pts.length - 1];
      if (!prev || Math.hypot(prev[0] - x, prev[1] - y) > 0.005) {
        pts.push([x, y]);
      }
    };
    // Bord inférieur de gauche à droite
    for (const s of group) {
      pushPt(s.a, s.bottomY);
      pushPt(s.b, s.bottomY);
    }
    // Bord supérieur de droite à gauche
    for (let k = group.length - 1; k >= 0; k--) {
      const s = group[k];
      pushPt(s.b, topYAt(s.b));
      pushPt(s.a, topYAt(s.a));
    }
    if (pts.length >= 3) {
      geos.push(createPolygonGeo(pts));
    }
  }

  return geos;
}

/** Crée une géométrie 3D à partir de 3 ou 4 sommets dans l'espace (quad/triangle) avec UV métriques planaires */
function createQuadOrTriGeo(pts: Array<[number, number, number]>): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const triPts: Array<[number, number, number]> =
    pts.length === 3
      ? [pts[0], pts[1], pts[2]]
      : pts.length === 4
      ? [pts[0], pts[1], pts[2], pts[0], pts[2], pts[3]]
      : [];

  const positions: number[] = [];
  const uvs: number[] = [];

  if (triPts.length >= 3) {
    // Repère tangent orthonormé dans le plan du pan (u horizontal si possible, v suivant la pente)
    const p0 = new THREE.Vector3(...pts[0]);
    const p1 = new THREE.Vector3(...pts[1]);
    const p2 = new THREE.Vector3(...pts[2]);
    const uVec = new THREE.Vector3().subVectors(p1, p0);
    if (uVec.lengthSq() < 1e-6) uVec.set(1, 0, 0);
    uVec.normalize();
    const normal = new THREE.Vector3()
      .subVectors(p1, p0)
      .cross(new THREE.Vector3().subVectors(p2, p0));
    if (normal.lengthSq() < 1e-6) normal.set(0, 1, 0);
    normal.normalize();
    const vVec = new THREE.Vector3().crossVectors(normal, uVec).normalize();

    for (const p of triPts) {
      positions.push(p[0], p[1], p[2]);
      const rel = new THREE.Vector3(p[0] - p0.x, p[1] - p0.y, p[2] - p0.z);
      uvs.push(rel.dot(uVec), rel.dot(vVec));
    }
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function getArchitecturalColor(
  slot: SurfaceSlot,
  heated: boolean,
  boundary?: string
): string {
  if (!heated) {
    if (slot.startsWith('roof')) return '#64748b';
    if (slot === 'floor_ground') return '#475569';
    return '#94a3b8';
  }
  if (slot === 'floor_ground') return '#64748b';
  if (slot.startsWith('roof')) {
    return slot === 'roof_flat' ? '#64748b' : '#9a3412';
  }
  if (boundary === 'party_wall_heated') return '#475569';
  if (boundary === 'garage') return '#64748b';
  return '#e7e2d8';
}

export const HouseVolumeMesh: React.FC<Props> = ({
  volume,
  allVolumes,
  surfaceResultsMap,
  selection,
  viewColorMode,
  showLabels3D,
  transparentRoof,
  onSelect,
}) => {
  const [hoveredSlot, setHoveredSlot] = useState<string | null>(null);

  const geom = useMemo(() => computeVolumeGeometry(volume), [volume]);
  const { length: L, width: W, wallHeight: H } = volume.dimensions;
  const { type: roofType, ridgeAxis, pitchDeg, atticType } = volume.roof;
  const R = geom.ridgeHeight;

  const isVolumeSelected = selection.kind === 'volume' && selection.volumeId === volume.id;

  const resolveEffectiveSlot = (visualSlot: SurfaceSlot): SurfaceSlot => {
    if (
      visualSlot.startsWith('roof_') &&
      (atticType === 'unheated' || roofType === 'flat')
    ) {
      return 'roof_flat';
    }
    return visualSlot;
  };

  // Textures PBR procédurales (enduit fin, bardage, étanchéité membrane, graviers, tuiles)
  const pbrTextures = useMemo(
    () => ({
      stucco: getProceduralPbrSet('stucco'),
      wood: getProceduralPbrSet('wood_cladding'),
      membrane: getProceduralPbrSet('membrane_roof'),
      gravel: getProceduralPbrSet('gravel_roof'),
      tiles: getProceduralPbrSet('roof_tiles'),
    }),
    []
  );

  const getWallPbr = (
    slot: SurfaceSlot
  ): { pbr: ProceduralPbrSet | null; bumpScale: number; roughness: number } => {
    if (viewColorMode !== 'architectural') {
      return { pbr: null, bumpScale: 0, roughness: 0.78 };
    }
    const surf = volume.surfaces[slot];
    const outerLayer = surf?.layers[surf.layers.length - 1];
    const matId = outerLayer?.materialId ?? '';
    if (matId.includes('bardage') || matId.includes('bois')) {
      return { pbr: pbrTextures.wood, bumpScale: 0.028, roughness: 0.8 };
    }
    return { pbr: pbrTextures.stucco, bumpScale: 0.022, roughness: 0.9 };
  };

  const getRoofPbr = (
    visualSlot: SurfaceSlot
  ): { pbr: ProceduralPbrSet | null; bumpScale: number; roughness: number } => {
    if (viewColorMode !== 'architectural') {
      return { pbr: null, bumpScale: 0, roughness: 0.72 };
    }
    const effSlot = resolveEffectiveSlot(visualSlot);
    const surf = volume.surfaces[effSlot];
    const outerLayer = surf?.layers[surf.layers.length - 1];
    const matId = outerLayer?.materialId ?? '';
    const outerMat = outerLayer ? getMaterialById(matId) : null;

    if (roofType === 'flat' || effSlot === 'roof_flat') {
      if (matId.includes('gravier') || matId.includes('vegetal')) {
        return { pbr: pbrTextures.gravel, bumpScale: 0.032, roughness: 0.95 };
      }
      // Membrane blanche cool-roof légèrement plus satinée (0.62) qu'un EPDM/bitume mat (0.86)
      const isCoolMembrane = (outerMat?.sri ?? 30) >= 75;
      return {
        pbr: pbrTextures.membrane,
        bumpScale: 0.018,
        roughness: isCoolMembrane ? 0.64 : 0.86,
      };
    }
    return { pbr: pbrTextures.tiles, bumpScale: 0.038, roughness: 0.78 };
  };

  const getFaceColor = (visualSlot: SurfaceSlot): string => {
    const effSlot = resolveEffectiveSlot(visualSlot);
    const res = surfaceResultsMap.get(effSlot);
    if (!volume.heated) {
      return getArchitecturalColor(visualSlot, false);
    }
    if (viewColorMode === 'architectural') {
      const surf = volume.surfaces[effSlot];
      const outerLayer = surf?.layers[surf.layers.length - 1];
      if (outerLayer) {
        const outerMat = getMaterialById(outerLayer.materialId);
        // Sur les toitures, afficher la couleur exacte de la membrane / couverture
        if (visualSlot.startsWith('roof_') && outerMat.category === 'roofing') {
          return outerMat.color;
        }
        // Sur les murs avec bardage bois, utiliser la teinte bois
        if (
          visualSlot.startsWith('wall_') &&
          (outerLayer.materialId.includes('bardage') || outerLayer.materialId.includes('cladding'))
        ) {
          return outerMat.color;
        }
      }
      return getArchitecturalColor(visualSlot, true, res?.boundary);
    }
    if (!res) return '#64748b';
    if (viewColorMode === 'heat_loss') {
      return getHeatLossColor(res.lossPerM2, 42);
    }
    // phase_shift
    return getPhaseShiftColor(res.phaseShift.phaseShiftHours);
  };

  const isSlotSelected = (visualSlot: SurfaceSlot): boolean => {
    const effSlot = resolveEffectiveSlot(visualSlot);
    return (
      (selection.kind === 'surface' &&
        selection.volumeId === volume.id &&
        selection.slot === effSlot) ||
      (selection.kind === 'opening' &&
        selection.volumeId === volume.id &&
        selection.slot === effSlot)
    );
  };

  const handleSurfaceClick = (visualSlot: SurfaceSlot) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!volume.heated) {
      onSelect({ kind: 'volume', volumeId: volume.id });
      return;
    }
    const effSlot = resolveEffectiveSlot(visualSlot);
    onSelect({ kind: 'surface', volumeId: volume.id, slot: effSlot });
  };

  // --- Géométries des 4 murs (avec découpe des jonctions ouvertes sur volumes chauffés) ---
  const wallGeos = useMemo(() => {
    const rectTop = (w: number, h: number): Array<[number, number]> => [
      [-w / 2, h],
      [w / 2, h],
    ];
    const gableTop = (w: number, h: number, peak: number): Array<[number, number]> => [
      [-w / 2, h],
      [0, h + peak],
      [w / 2, h],
    ];
    const trapTop = (w: number, hLeft: number, hRight: number): Array<[number, number]> => [
      [-w / 2, hLeft],
      [w / 2, hRight],
    ];

    let topNorth = rectTop(L, H);
    let topSouth = rectTop(L, H);
    let topEast = rectTop(W, H);
    let topWest = rectTop(W, H);

    if (roofType === 'gable' && R > 0.01) {
      if (ridgeAxis === 'x') {
        topEast = gableTop(W, H, R);
        topWest = gableTop(W, H, R);
      } else {
        topNorth = gableTop(L, H, R);
        topSouth = gableTop(L, H, R);
      }
    } else if (roofType === 'shed' && R > 0.01) {
      if (ridgeAxis === 'x') {
        topNorth = rectTop(L, H + R);
        topSouth = rectTop(L, H);
        topEast = trapTop(W, H, H + R);
        topWest = trapTop(W, H + R, H);
      } else {
        topWest = rectTop(W, H + R);
        topEast = rectTop(W, H);
        topSouth = trapTop(L, H + R, H);
        topNorth = trapTop(L, H, H + R);
      }
    }

    return {
      north: createWallWithCutoutsGeos(
        L,
        topNorth,
        computeAdjacentOpenWallCutouts(volume, 'wall_north', allVolumes)
      ),
      south: createWallWithCutoutsGeos(
        L,
        topSouth,
        computeAdjacentOpenWallCutouts(volume, 'wall_south', allVolumes)
      ),
      east: createWallWithCutoutsGeos(
        W,
        topEast,
        computeAdjacentOpenWallCutouts(volume, 'wall_east', allVolumes)
      ),
      west: createWallWithCutoutsGeos(
        W,
        topWest,
        computeAdjacentOpenWallCutouts(volume, 'wall_west', allVolumes)
      ),
    };
  }, [L, W, H, R, roofType, ridgeAxis, volume, allVolumes]);

  // --- Géométries des pans de toit ---
  const roofPieces = useMemo(() => {
    const pieces: Array<{
      slot: SurfaceSlot;
      geo: THREE.BufferGeometry;
      labelPos: [number, number, number];
      slopeNormalEuler?: [number, number, number];
      slopeCenter?: [number, number, number];
    }> = [];

    const ov = roofType === 'flat' ? 0.0 : 0.18; // léger débord de toiture visuel
    const halfL = L / 2;
    const halfW = W / 2;

    if (roofType === 'flat' || R <= 0.01) {
      const geo = createQuadOrTriGeo([
        [-halfL, H, halfW],
        [halfL, H, halfW],
        [halfL, H, -halfW],
        [-halfL, H, -halfW],
      ]);
      pieces.push({
        slot: 'roof_flat',
        geo,
        labelPos: [0, H + 0.25, 0],
      });
    } else if (roofType === 'gable') {
      if (ridgeAxis === 'x') {
        // Pan Sud (+Z)
        const geoS = createQuadOrTriGeo([
          [-halfL - ov, H, halfW + ov],
          [halfL + ov, H, halfW + ov],
          [halfL + ov, H + R, 0],
          [-halfL - ov, H + R, 0],
        ]);
        // Pan Nord (-Z)
        const geoN = createQuadOrTriGeo([
          [halfL + ov, H, -halfW - ov],
          [-halfL - ov, H, -halfW - ov],
          [-halfL - ov, H + R, 0],
          [halfL + ov, H + R, 0],
        ]);
        pieces.push(
          { slot: 'roof_south', geo: geoS, labelPos: [0, H + R * 0.55, halfW * 0.52] },
          { slot: 'roof_north', geo: geoN, labelPos: [0, H + R * 0.55, -halfW * 0.52] }
        );
      } else {
        // Pan Est (+X)
        const geoE = createQuadOrTriGeo([
          [halfL + ov, H, halfW + ov],
          [halfL + ov, H, -halfW - ov],
          [0, H + R, -halfW - ov],
          [0, H + R, halfW + ov],
        ]);
        // Pan Ouest (-X)
        const geoW = createQuadOrTriGeo([
          [-halfL - ov, H, -halfW - ov],
          [-halfL - ov, H, halfW + ov],
          [0, H + R, halfW + ov],
          [0, H + R, -halfW - ov],
        ]);
        pieces.push(
          { slot: 'roof_east', geo: geoE, labelPos: [halfL * 0.52, H + R * 0.55, 0] },
          { slot: 'roof_west', geo: geoW, labelPos: [-halfL * 0.52, H + R * 0.55, 0] }
        );
      }
    } else if (roofType === 'hip') {
      if (L >= W) {
        const rHalf = (L - W) / 2;
        const pW: [number, number, number] = [-rHalf, H + R, 0];
        const pE: [number, number, number] = [rHalf, H + R, 0];
        const cSW: [number, number, number] = [-halfL - ov, H, halfW + ov];
        const cSE: [number, number, number] = [halfL + ov, H, halfW + ov];
        const cNE: [number, number, number] = [halfL + ov, H, -halfW - ov];
        const cNW: [number, number, number] = [-halfL - ov, H, -halfW - ov];

        pieces.push(
          {
            slot: 'roof_south',
            geo: createQuadOrTriGeo([cSW, cSE, pE, pW]),
            labelPos: [0, H + R * 0.55, halfW * 0.52],
          },
          {
            slot: 'roof_north',
            geo: createQuadOrTriGeo([cNE, cNW, pW, pE]),
            labelPos: [0, H + R * 0.55, -halfW * 0.52],
          },
          {
            slot: 'roof_east',
            geo: createQuadOrTriGeo([cSE, cNE, pE]),
            labelPos: [halfL * 0.65, H + R * 0.45, 0],
          },
          {
            slot: 'roof_west',
            geo: createQuadOrTriGeo([cNW, cSW, pW]),
            labelPos: [-halfL * 0.65, H + R * 0.45, 0],
          }
        );
      } else {
        const rHalf = (W - L) / 2;
        const pN: [number, number, number] = [0, H + R, -rHalf];
        const pS: [number, number, number] = [0, H + R, rHalf];
        const cSW: [number, number, number] = [-halfL - ov, H, halfW + ov];
        const cSE: [number, number, number] = [halfL + ov, H, halfW + ov];
        const cNE: [number, number, number] = [halfL + ov, H, -halfW - ov];
        const cNW: [number, number, number] = [-halfL - ov, H, -halfW - ov];

        pieces.push(
          {
            slot: 'roof_east',
            geo: createQuadOrTriGeo([cSE, cNE, pN, pS]),
            labelPos: [halfL * 0.52, H + R * 0.55, 0],
          },
          {
            slot: 'roof_west',
            geo: createQuadOrTriGeo([cNW, cSW, pS, pN]),
            labelPos: [-halfL * 0.52, H + R * 0.55, 0],
          },
          {
            slot: 'roof_south',
            geo: createQuadOrTriGeo([cSW, cSE, pS]),
            labelPos: [0, H + R * 0.45, halfW * 0.65],
          },
          {
            slot: 'roof_north',
            geo: createQuadOrTriGeo([cNE, cNW, pN]),
            labelPos: [0, H + R * 0.45, -halfW * 0.65],
          }
        );
      }
    } else if (roofType === 'shed') {
      if (ridgeAxis === 'x') {
        const geo = createQuadOrTriGeo([
          [-halfL - ov, H, halfW + ov],
          [halfL + ov, H, halfW + ov],
          [halfL + ov, H + R, -halfW - ov],
          [-halfL - ov, H + R, -halfW - ov],
        ]);
        pieces.push({ slot: 'roof_south', geo, labelPos: [0, H + R * 0.55, 0] });
      } else {
        const geo = createQuadOrTriGeo([
          [halfL + ov, H, halfW + ov],
          [halfL + ov, H, -halfW - ov],
          [-halfL - ov, H + R, -halfW - ov],
          [-halfL - ov, H + R, halfW + ov],
        ]);
        pieces.push({ slot: 'roof_east', geo, labelPos: [0, H + R * 0.55, 0] });
      }
    }

    return pieces;
  }, [L, W, H, R, roofType, ridgeAxis]);

  // Libérer la mémoire GPU des géométries lors des mises à jour paramétriques
  useEffect(() => {
    return () => {
      wallGeos.north.forEach((g) => g.dispose());
      wallGeos.south.forEach((g) => g.dispose());
      wallGeos.east.forEach((g) => g.dispose());
      wallGeos.west.forEach((g) => g.dispose());
    };
  }, [wallGeos]);

  useEffect(() => {
    return () => {
      roofPieces.forEach((p) => p.geo.dispose());
    };
  }, [roofPieces]);

  const wallTransforms: Array<{
    slot: SurfaceSlot;
    geos: THREE.ShapeGeometry[];
    position: [number, number, number];
    rotation: [number, number, number];
    labelPos: [number, number, number];
  }> = [
    {
      slot: 'wall_south',
      geos: wallGeos.south,
      position: [0, 0, W / 2],
      rotation: [0, 0, 0],
      labelPos: [0, H * 0.5, W / 2 + 0.15],
    },
    {
      slot: 'wall_north',
      geos: wallGeos.north,
      position: [0, 0, -W / 2],
      rotation: [0, Math.PI, 0],
      labelPos: [0, H * 0.5, -W / 2 - 0.15],
    },
    {
      slot: 'wall_east',
      geos: wallGeos.east,
      position: [L / 2, 0, 0],
      rotation: [0, Math.PI / 2, 0],
      labelPos: [L / 2 + 0.15, H * 0.5, 0],
    },
    {
      slot: 'wall_west',
      geos: wallGeos.west,
      position: [-L / 2, 0, 0],
      rotation: [0, -Math.PI / 2, 0],
      labelPos: [-L / 2 - 0.15, H * 0.5, 0],
    },
  ];

  // Rendu d'une ouverture sur un mur (dans le repère local du mur)
  const renderWallOpening = (slot: SurfaceSlot, op: Opening) => {
    const isSel =
      selection.kind === 'opening' &&
      selection.volumeId === volume.id &&
      selection.slot === slot &&
      selection.openingId === op.id;

    const surfRes = surfaceResultsMap.get(slot);
    const opRes = surfRes?.openings.find((o) => o.opening.id === op.id);
    const lossPerM2 = opRes && opRes.areaM2 > 0 ? opRes.lossW / opRes.areaM2 : 0;

    let glassColor = op.type === 'door' ? '#7c2d12' : '#38bdf8';
    let glassOpacity = op.type === 'door' ? 1 : 0.78;
    if (viewColorMode === 'heat_loss' && volume.heated) {
      glassColor = getHeatLossColor(lossPerM2, 42);
      glassOpacity = 0.95;
    } else if (viewColorMode === 'phase_shift' && volume.heated) {
      glassColor = '#94a3b8';
      glassOpacity = 0.7;
    }

    const isArch = viewColorMode === 'architectural';
    const isWoodFrame = op.frameId.includes('bois') && !op.frameId.includes('alu_bois');
    const isPvcFrame = op.frameId.includes('pvc');
    const frameColor = isSel
      ? '#38bdf8'
      : isWoodFrame
      ? '#7c4d2b'
      : isPvcFrame
      ? '#d8dde3'
      : '#262f3d';
    const framePad = op.type === 'fixed_bay' ? 0.04 : 0.08;
    const glassInset = op.type === 'fixed_bay' ? 0.03 : 0.07;
    const hasCenterMullion =
      op.type !== 'door' &&
      op.type !== 'fixed_bay' &&
      (op.type === 'sliding_door' || op.type === 'french_door' || op.width >= 1.35);

    return (
      <group
        key={op.id}
        position={[op.offsetX, op.sillHeight + op.height / 2, 0.035]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect({ kind: 'opening', volumeId: volume.id, slot, openingId: op.id });
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          document.body.style.cursor = 'auto';
        }}
      >
        {/* Cadre dormant / tableau extérieur */}
        <mesh castShadow receiveShadow>
          <boxGeometry args={[op.width + framePad, op.height + framePad, 0.07]} />
          <meshStandardMaterial
            color={frameColor}
            roughness={isWoodFrame ? 0.68 : 0.36}
            metalness={isWoodFrame || isPvcFrame ? 0.05 : 0.45}
          />
        </mesh>

        {/* Fond sombre en tableau pour donner de la profondeur réaliste au vitrage */}
        {isArch && op.type !== 'door' && (
          <mesh position={[0, 0, 0.015]}>
            <boxGeometry
              args={[
                Math.max(0.1, op.width - glassInset),
                Math.max(0.1, op.height - glassInset),
                0.03,
              ]}
            />
            <meshStandardMaterial color="#0b1526" roughness={0.9} />
          </mesh>
        )}

        {/* Vitrage réfléchissant (MeshPhysicalMaterial en mode architectural) ou panneau porte */}
        <mesh position={[0, 0, 0.032]} castShadow={op.type === 'door'}>
          <boxGeometry
            args={[
              Math.max(0.1, op.width - glassInset),
              Math.max(0.1, op.height - glassInset),
              0.016,
            ]}
          />
          {isArch && op.type !== 'door' ? (
            <meshPhysicalMaterial
              color="#7cb8dc"
              transparent
              opacity={0.44}
              roughness={0.05}
              metalness={0.18}
              clearcoat={1.0}
              clearcoatRoughness={0.04}
              reflectivity={0.95}
            />
          ) : (
            <meshStandardMaterial
              color={glassColor}
              transparent={glassOpacity < 1}
              opacity={glassOpacity}
              roughness={op.type === 'door' ? 0.58 : 0.15}
              metalness={op.type === 'door' ? 0.12 : 0.35}
            />
          )}
        </mesh>

        {/* Montant central / chicane sur coulissants et fenêtres 2 vantaux (absent sur baie fixe !) */}
        {hasCenterMullion && (
          <mesh position={[0, 0, 0.042]} castShadow>
            <boxGeometry args={[0.04, Math.max(0.1, op.height - 0.02), 0.025]} />
            <meshStandardMaterial
              color={frameColor}
              roughness={isWoodFrame ? 0.68 : 0.36}
              metalness={isWoodFrame || isPvcFrame ? 0.05 : 0.45}
            />
          </mesh>
        )}

        {/* Appui de fenêtre / seuil extérieur avec léger débord */}
        {isArch && op.sillHeight > 0.12 && op.type !== 'door' && (
          <mesh position={[0, -(op.height + framePad) / 2 - 0.022, 0.035]} castShadow receiveShadow>
            <boxGeometry args={[op.width + framePad + 0.08, 0.045, 0.11]} />
            <meshStandardMaterial color="#d6d3cd" roughness={0.78} metalness={0.05} />
          </mesh>
        )}
      </group>
    );
  };

  // Rendu d'une fenêtre de toit (Velux) posée sur un pan de toit en pente
  const renderRoofOpenings = (slot: SurfaceSlot) => {
    if (atticType !== 'heated' || roofType === 'flat' || R <= 0.01) return null;
    const surf = volume.surfaces[slot];
    if (!surf || surf.openings.length === 0) return null;

    const pitchRad = (Math.max(5, Math.min(60, pitchDeg)) * Math.PI) / 180;
    const halfL = L / 2;
    const halfW = W / 2;

    return surf.openings.map((op) => {
      const distUp = Math.max(0.4, op.sillHeight);
      const horizFromEave = distUp * Math.cos(pitchRad);
      const y = H + distUp * Math.sin(pitchRad) + 0.05;
      let pos: [number, number, number] = [0, y, 0];
      let yaw = 0;

      if (slot === 'roof_south') {
        pos = [op.offsetX, y, halfW - horizFromEave];
        yaw = 0;
      } else if (slot === 'roof_north') {
        pos = [-op.offsetX, y, -halfW + horizFromEave];
        yaw = Math.PI;
      } else if (slot === 'roof_east') {
        pos = [halfL - horizFromEave, y, -op.offsetX];
        yaw = Math.PI / 2;
      } else if (slot === 'roof_west') {
        pos = [-halfL + horizFromEave, y, op.offsetX];
        yaw = -Math.PI / 2;
      }

      const surfRes = surfaceResultsMap.get(slot);
      const opRes = surfRes?.openings.find((o) => o.opening.id === op.id);
      const lossPerM2 = opRes && opRes.areaM2 > 0 ? opRes.lossW / opRes.areaM2 : 0;
      const color =
        viewColorMode === 'heat_loss' ? getHeatLossColor(lossPerM2, 42) : '#38bdf8';

      return (
        <group
          key={op.id}
          position={pos}
          rotation={[0, yaw, 0]}
          onClick={(e) => {
            e.stopPropagation();
            onSelect({ kind: 'opening', volumeId: volume.id, slot, openingId: op.id });
          }}
        >
          <group rotation={[-(Math.PI / 2 - pitchRad), 0, 0]}>
            <mesh>
              <boxGeometry args={[op.width + 0.08, op.height + 0.08, 0.07]} />
              <meshStandardMaterial color="#1e293b" />
            </mesh>
            <mesh position={[0, 0, 0.02]}>
              <boxGeometry args={[op.width - 0.06, op.height - 0.06, 0.05]} />
              <meshStandardMaterial color={color} metalness={0.35} roughness={0.15} />
            </mesh>
          </group>
        </group>
      );
    });
  };

  const renderBadge = (visualSlot: SurfaceSlot, pos: [number, number, number]) => {
    if (!showLabels3D || !volume.heated) return null;
    if (volume.surfaces[visualSlot]?.boundary === 'open_interior') return null;
    const effSlot = resolveEffectiveSlot(visualSlot);
    const res = surfaceResultsMap.get(effSlot);
    if (!res) return null;

    // Si combles perdus, n'afficher qu'une seule étiquette toiture
    if (effSlot === 'roof_flat' && visualSlot !== roofPieces[0]?.slot) return null;

    const selected = isSlotSelected(visualSlot);
    const valueText =
      viewColorMode === 'phase_shift'
        ? `${res.phaseShift.phaseShiftHours.toFixed(1)} h`
        : res.bFactor === 0
        ? 'Mitoyen (0 W)'
        : `${Math.round(res.totalLossW)} W`;

    const shortName = res.label
      .replace('Façade ', '')
      .replace('Pan de toit ', 'Toit ')
      .replace('Plafond combles perdus', 'Combles')
      .replace('Toiture / Plafond', 'Toit');

    return (
      <Html
        key={`lbl_${visualSlot}`}
        position={pos}
        center
        distanceFactor={18}
        zIndexRange={[10, 0]}
        style={{ pointerEvents: 'none' }}
      >
        <div
          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap border shadow-lg backdrop-blur-md transition-all ${
            selected
              ? 'bg-sky-500/90 text-slate-950 border-sky-200 scale-110'
              : 'bg-slate-950/80 text-slate-100 border-slate-700/80'
          }`}
        >
          <span className="opacity-75 mr-1">{shortName}</span>
          <span className="font-mono">{valueText}</span>
        </div>
      </Html>
    );
  };

  const floorSelected = isSlotSelected('floor_ground');

  return (
    <group position={[volume.position.x, 0, volume.position.z]}>
      {/* Dalle / Plancher bas */}
      <mesh
        position={[0, 0.04, 0]}
        receiveShadow
        onClick={handleSurfaceClick('floor_ground')}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHoveredSlot('floor_ground');
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          setHoveredSlot(null);
          document.body.style.cursor = 'auto';
        }}
      >
        <boxGeometry args={[L + 0.06, 0.08, W + 0.06]} />
        <meshStandardMaterial
          color={getFaceColor('floor_ground')}
          roughness={0.85}
          emissive={floorSelected || isVolumeSelected ? '#0284c7' : '#000000'}
          emissiveIntensity={floorSelected ? 0.35 : isVolumeSelected ? 0.15 : 0}
        />
        <Edges
          color={floorSelected ? '#38bdf8' : '#334155'}
          threshold={15}
        />
      </mesh>

      {/* 4 Façades (les murs en 'open_interior' sont masqués et les jonctions ouvertes sont découpées en 3D) */}
      {wallTransforms.map(({ slot, geos, position, rotation }) => {
        if (volume.surfaces[slot]?.boundary === 'open_interior') return null;
        const selected = isSlotSelected(slot);
        const hovered = hoveredSlot === slot;
        const openings = volume.heated ? volume.surfaces[slot]?.openings ?? [] : [];

        const wallPbr = getWallPbr(slot);

        return (
          <group key={slot} position={position} rotation={rotation}>
            {geos.map((geo, idx) => (
              <mesh
                key={idx}
                geometry={geo}
                castShadow
                receiveShadow
                onClick={handleSurfaceClick(slot)}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  setHoveredSlot(slot);
                  document.body.style.cursor = 'pointer';
                }}
                onPointerOut={() => {
                  setHoveredSlot(null);
                  document.body.style.cursor = 'auto';
                }}
              >
                <meshStandardMaterial
                  color={getFaceColor(slot)}
                  map={wallPbr.pbr?.map ?? null}
                  bumpMap={wallPbr.pbr?.bumpMap ?? null}
                  bumpScale={wallPbr.bumpScale}
                  roughnessMap={wallPbr.pbr?.roughnessMap ?? null}
                  side={THREE.DoubleSide}
                  roughness={wallPbr.roughness}
                  metalness={0.02}
                  emissive={selected ? '#0ea5e9' : hovered ? '#38bdf8' : '#000000'}
                  emissiveIntensity={selected ? 0.25 : hovered ? 0.12 : 0}
                />
                <Edges
                  color={selected ? '#38bdf8' : hovered ? '#7dd3fc' : '#334155'}
                  threshold={15}
                  opacity={selected || hovered ? 1 : 0.35}
                  transparent
                />
              </mesh>
            ))}
            {openings.map((op) => renderWallOpening(slot, op))}
          </group>
        );
      })}

      {/* Étiquettes des façades */}
      {wallTransforms.map(({ slot, labelPos }) => renderBadge(slot, labelPos))}

      {/* Pans de toit */}
      {roofPieces.map(({ slot, geo, labelPos }) => {
        const selected = isSlotSelected(slot);
        const hovered = hoveredSlot === slot;
        const roofPbr = getRoofPbr(slot);

        return (
          <group key={slot}>
            <mesh
              geometry={geo}
              castShadow={!transparentRoof}
              receiveShadow
              onClick={handleSurfaceClick(slot)}
              onPointerOver={(e) => {
                e.stopPropagation();
                setHoveredSlot(slot);
                document.body.style.cursor = 'pointer';
              }}
              onPointerOut={() => {
                setHoveredSlot(null);
                document.body.style.cursor = 'auto';
              }}
            >
              <meshStandardMaterial
                color={getFaceColor(slot)}
                map={roofPbr.pbr?.map ?? null}
                bumpMap={roofPbr.pbr?.bumpMap ?? null}
                bumpScale={roofPbr.bumpScale}
                roughnessMap={roofPbr.pbr?.roughnessMap ?? null}
                side={THREE.DoubleSide}
                roughness={roofPbr.roughness}
                metalness={0.04}
                transparent={transparentRoof}
                opacity={transparentRoof ? 0.28 : 1}
                emissive={selected ? '#0ea5e9' : hovered ? '#38bdf8' : '#000000'}
                emissiveIntensity={selected ? 0.3 : hovered ? 0.14 : 0}
              />
              <Edges
                color={selected ? '#38bdf8' : hovered ? '#7dd3fc' : '#1e293b'}
                threshold={15}
                opacity={selected || hovered ? 1 : 0.35}
                transparent
              />
            </mesh>
            {renderRoofOpenings(slot)}
            {renderBadge(slot, labelPos)}
          </group>
        );
      })}

      {/* Acrotères & couvertines métalliques réalistes autour des toitures plates */}
      {roofType === 'flat' && !transparentRoof && viewColorMode === 'architectural' && (() => {
        const parapetH = 0.24;
        const parapetT = 0.14;
        const wallColor = getFaceColor('wall_south');
        const parapetEdges: Array<{
          slot: SurfaceSlot;
          pos: [number, number, number];
          size: [number, number, number];
          capSize: [number, number, number];
        }> = [
          {
            slot: 'wall_south',
            pos: [0, H + parapetH / 2 - 0.02, W / 2 - parapetT / 2],
            size: [L, parapetH, parapetT],
            capSize: [L + 0.04, 0.04, parapetT + 0.06],
          },
          {
            slot: 'wall_north',
            pos: [0, H + parapetH / 2 - 0.02, -W / 2 + parapetT / 2],
            size: [L, parapetH, parapetT],
            capSize: [L + 0.04, 0.04, parapetT + 0.06],
          },
          {
            slot: 'wall_east',
            pos: [L / 2 - parapetT / 2, H + parapetH / 2 - 0.02, 0],
            size: [parapetT, parapetH, W],
            capSize: [parapetT + 0.06, 0.04, W + 0.04],
          },
          {
            slot: 'wall_west',
            pos: [-L / 2 + parapetT / 2, H + parapetH / 2 - 0.02, 0],
            size: [parapetT, parapetH, W],
            capSize: [parapetT + 0.06, 0.04, W + 0.04],
          },
        ];

        return (
          <group>
            {parapetEdges.map((edge) => {
              if (volume.surfaces[edge.slot]?.boundary === 'open_interior') return null;
              return (
                <group key={`parapet_${edge.slot}`} position={edge.pos}>
                  {/* Muret d'acrotère enduit */}
                  <mesh castShadow receiveShadow>
                    <boxGeometry args={edge.size} />
                    <meshStandardMaterial
                      color={wallColor}
                      map={pbrTextures.stucco.map}
                      bumpMap={pbrTextures.stucco.bumpMap}
                      bumpScale={0.02}
                      roughnessMap={pbrTextures.stucco.roughnessMap}
                      roughness={0.9}
                    />
                  </mesh>
                  {/* Couvertine aluminium anthracite */}
                  <mesh position={[0, parapetH / 2 + 0.02, 0]} castShadow receiveShadow>
                    <boxGeometry args={edge.capSize} />
                    <meshStandardMaterial
                      color="#334155"
                      roughness={0.32}
                      metalness={0.68}
                    />
                  </mesh>
                </group>
              );
            })}
          </group>
        );
      })()}

      {/* Badge pour volume non chauffé */}
      {!volume.heated && showLabels3D && (
        <Html position={[0, H + R + 0.5, 0]} center distanceFactor={18} style={{ pointerEvents: 'none' }}>
          <div className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-800/90 text-slate-300 border border-slate-600/70 whitespace-nowrap">
            {volume.name}
          </div>
        </Html>
      )}
    </group>
  );
};
