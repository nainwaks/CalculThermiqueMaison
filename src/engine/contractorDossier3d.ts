import * as THREE from 'three';
import {
  HouseScenario,
  HouseVolume,
  Opening,
  SurfaceSlot,
} from '../types/thermal';
import {
  computeAdjacentOpenWallCutouts,
  computeOrientedDirection,
  computeVolumeGeometry,
  WallCutoutRect,
} from './geometry';
import { getMaterialById } from './materials';

export interface Opening3DRef {
  code: string; // O1, O2, ...
  volumeId: string;
  volumeName: string;
  slot: SurfaceSlot;
  opening: Opening;
  worldCenter: [number, number, number];
  worldNormal: [number, number, number];
  azimuthDeg: number | null;
  sectorLabel: string;
}

export interface ProjectedOpeningPin {
  code: string;
  xPct: number; // 0..100 (target point on opening)
  yPct: number; // 0..100
  labelXPct: number; // 0..100 (badge center after anti-overlap)
  labelYPct: number; // 0..100
  type: Opening['type'];
}

export interface Captured3DView {
  id: 'iso_se' | 'iso_nw' | 'facade_south' | 'facade_north' | 'facade_east' | 'facade_west';
  title: string;
  subtitle: string;
  /** PNG Data URL rendu par Three.js (ou null si fallback SVG vectoriel) */
  imageDataUrl: string | null;
  /** SVG vectoriel complet si fallback sans WebGL */
  fallbackSvg: string;
  /** Repères d'ouvrants projetés sur cette vue */
  pins: ProjectedOpeningPin[];
  /** Angle boussole Nord dans le plan image (degrés, 0 = haut) */
  northArrowDeg: number;
}

interface Poly3D {
  volumeId: string;
  slot: SurfaceSlot;
  effectiveSlot: SurfaceSlot;
  category: 'wall' | 'roof' | 'floor' | 'opening';
  heated: boolean;
  pts: Array<[number, number, number]>;
  normal: [number, number, number];
  color: string;
  openingCode?: string;
  openingType?: Opening['type'];
}

function rotateY(
  pt: [number, number, number],
  cosY: number,
  sinY: number
): [number, number, number] {
  return [pt[0] * cosY + pt[2] * sinY, pt[1], -pt[0] * sinY + pt[2] * cosY];
}

function getEffectiveSlot(vol: HouseVolume, visualSlot: SurfaceSlot): SurfaceSlot {
  if (
    visualSlot.startsWith('roof_') &&
    (vol.roof.atticType === 'unheated' || vol.roof.type === 'flat')
  ) {
    return 'roof_flat';
  }
  return visualSlot;
}

function getWallTopProfile(
  vol: HouseVolume,
  slot: 'wall_north' | 'wall_south' | 'wall_east' | 'wall_west',
  R: number
): Array<[number, number]> {
  const { length: L, width: W, wallHeight: H } = vol.dimensions;
  const { type: roofType, ridgeAxis } = vol.roof;
  const rect = (span: number, h: number): Array<[number, number]> => [
    [-span / 2, h],
    [span / 2, h],
  ];
  const gable = (span: number, h: number, r: number): Array<[number, number]> => [
    [-span / 2, h],
    [0, h + r],
    [span / 2, h],
  ];
  const trap = (span: number, hL: number, hR: number): Array<[number, number]> => [
    [-span / 2, hL],
    [span / 2, hR],
  ];

  const span = slot === 'wall_north' || slot === 'wall_south' ? L : W;
  if (roofType === 'gable' && R > 0.01) {
    if (ridgeAxis === 'x' && (slot === 'wall_east' || slot === 'wall_west')) {
      return gable(span, H, R);
    }
    if (ridgeAxis === 'z' && (slot === 'wall_north' || slot === 'wall_south')) {
      return gable(span, H, R);
    }
  } else if (roofType === 'shed' && R > 0.01) {
    if (ridgeAxis === 'x') {
      if (slot === 'wall_north') return rect(L, H + R);
      if (slot === 'wall_south') return rect(L, H);
      if (slot === 'wall_east') return trap(W, H, H + R);
      if (slot === 'wall_west') return trap(W, H + R, H);
    } else {
      if (slot === 'wall_west') return rect(W, H + R);
      if (slot === 'wall_east') return rect(W, H);
      if (slot === 'wall_south') return trap(L, H + R, H);
      if (slot === 'wall_north') return trap(L, H, H + R);
    }
  }
  return rect(span, H);
}

/** Retourne les polygones 2D d'un mur (en coordonnées locales u, y) en découpant les ouvertures open_interior */
function buildWall2DPolygons(
  span: number,
  topProfile: Array<[number, number]>,
  cutouts: WallCutoutRect[]
): Array<Array<[number, number]>> {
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
    return [[[-half, 0], [half, 0], ...[...topProfile].reverse()]];
  }

  const rawXs = [-half, half, ...topProfile.map((p) => p[0])];
  for (const c of cutouts) {
    rawXs.push(Math.max(-half, Math.min(half, c.u0)));
    rawXs.push(Math.max(-half, Math.min(half, c.u1)));
  }
  rawXs.sort((a, b) => a - b);
  const xs: number[] = [];
  for (const x of rawXs) {
    if (xs.length === 0 || x - xs[xs.length - 1] > 0.01) xs.push(x);
  }

  const segs: Array<{ a: number; b: number; bottomY: number; active: boolean }> = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i];
    const b = xs[i + 1];
    const mid = (a + b) / 2;
    let bottomY = 0;
    for (const c of cutouts) {
      if (mid >= c.u0 - 1e-4 && mid <= c.u1 + 1e-4) bottomY = Math.max(bottomY, c.h);
    }
    const topMid = topYAt(mid);
    segs.push({ a, b, bottomY: Math.min(bottomY, topMid), active: topMid - bottomY > 0.02 });
  }

  const polys: Array<Array<[number, number]>> = [];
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
      if (!prev || Math.hypot(prev[0] - x, prev[1] - y) > 0.005) pts.push([x, y]);
    };
    for (const s of group) {
      pushPt(s.a, s.bottomY);
      pushPt(s.b, s.bottomY);
    }
    for (let k = group.length - 1; k >= 0; k--) {
      const s = group[k];
      pushPt(s.b, topYAt(s.b));
      pushPt(s.a, topYAt(s.a));
    }
    if (pts.length >= 3) polys.push(pts);
  }
  return polys;
}

function wallLocalToVolume3D(
  vol: HouseVolume,
  slot: 'wall_north' | 'wall_south' | 'wall_east' | 'wall_west',
  u: number,
  y: number,
  outwardOffset = 0
): [number, number, number] {
  const { length: L, width: W } = vol.dimensions;
  if (slot === 'wall_south') return [u, y, W / 2 + outwardOffset];
  if (slot === 'wall_north') return [-u, y, -W / 2 - outwardOffset];
  if (slot === 'wall_east') return [L / 2 + outwardOffset, y, -u];
  return [-L / 2 - outwardOffset, y, u];
}

function getWallOutwardNormalLocal(
  slot: 'wall_north' | 'wall_south' | 'wall_east' | 'wall_west'
): [number, number, number] {
  if (slot === 'wall_south') return [0, 0, 1];
  if (slot === 'wall_north') return [0, 0, -1];
  if (slot === 'wall_east') return [1, 0, 0];
  return [-1, 0, 0];
}

function getRoofPolygonsLocal(
  vol: HouseVolume,
  R: number
): Array<{ slot: SurfaceSlot; pts: Array<[number, number, number]>; normal: [number, number, number] }> {
  const { length: L, width: W, wallHeight: H } = vol.dimensions;
  const { type: roofType, ridgeAxis } = vol.roof;
  const halfL = L / 2;
  const halfW = W / 2;
  const ov = roofType === 'flat' ? 0 : 0.16;

  const makeNormal = (pts: Array<[number, number, number]>): [number, number, number] => {
    const v0 = new THREE.Vector3(...pts[0]);
    const v1 = new THREE.Vector3(...pts[1]);
    const v2 = new THREE.Vector3(...pts[2]);
    const n = new THREE.Vector3().subVectors(v1, v0).cross(new THREE.Vector3().subVectors(v2, v0));
    if (n.lengthSq() < 1e-6) return [0, 1, 0];
    n.normalize();
    if (n.y < 0) n.negate();
    return [n.x, n.y, n.z];
  };

  const out: Array<{ slot: SurfaceSlot; pts: Array<[number, number, number]>; normal: [number, number, number] }> = [];
  const push = (slot: SurfaceSlot, pts: Array<[number, number, number]>) =>
    out.push({ slot, pts, normal: makeNormal(pts) });

  if (roofType === 'flat' || R <= 0.01) {
    push('roof_flat', [
      [-halfL, H, halfW],
      [halfL, H, halfW],
      [halfL, H, -halfW],
      [-halfL, H, -halfW],
    ]);
  } else if (roofType === 'gable') {
    if (ridgeAxis === 'x') {
      push('roof_south', [
        [-halfL - ov, H, halfW + ov],
        [halfL + ov, H, halfW + ov],
        [halfL + ov, H + R, 0],
        [-halfL - ov, H + R, 0],
      ]);
      push('roof_north', [
        [halfL + ov, H, -halfW - ov],
        [-halfL - ov, H, -halfW - ov],
        [-halfL - ov, H + R, 0],
        [halfL + ov, H + R, 0],
      ]);
    } else {
      push('roof_east', [
        [halfL + ov, H, halfW + ov],
        [halfL + ov, H, -halfW - ov],
        [0, H + R, -halfW - ov],
        [0, H + R, halfW + ov],
      ]);
      push('roof_west', [
        [-halfL - ov, H, -halfW - ov],
        [-halfL - ov, H, halfW + ov],
        [0, H + R, halfW + ov],
        [0, H + R, -halfW - ov],
      ]);
    }
  } else if (roofType === 'hip') {
    const cSW: [number, number, number] = [-halfL - ov, H, halfW + ov];
    const cSE: [number, number, number] = [halfL + ov, H, halfW + ov];
    const cNE: [number, number, number] = [halfL + ov, H, -halfW - ov];
    const cNW: [number, number, number] = [-halfL - ov, H, -halfW - ov];
    if (L >= W) {
      const rHalf = (L - W) / 2;
      const pW: [number, number, number] = [-rHalf, H + R, 0];
      const pE: [number, number, number] = [rHalf, H + R, 0];
      push('roof_south', [cSW, cSE, pE, pW]);
      push('roof_north', [cNE, cNW, pW, pE]);
      push('roof_east', [cSE, cNE, pE]);
      push('roof_west', [cNW, cSW, pW]);
    } else {
      const rHalf = (W - L) / 2;
      const pN: [number, number, number] = [0, H + R, -rHalf];
      const pS: [number, number, number] = [0, H + R, rHalf];
      push('roof_east', [cSE, cNE, pN, pS]);
      push('roof_west', [cNW, cSW, pS, pN]);
      push('roof_south', [cSW, cSE, pS]);
      push('roof_north', [cNE, cNW, pN]);
    }
  } else if (roofType === 'shed') {
    if (ridgeAxis === 'x') {
      push('roof_south', [
        [-halfL - ov, H, halfW + ov],
        [halfL + ov, H, halfW + ov],
        [halfL + ov, H + R, -halfW - ov],
        [-halfL - ov, H + R, -halfW - ov],
      ]);
    } else {
      push('roof_east', [
        [halfL + ov, H, halfW + ov],
        [halfL + ov, H, -halfW - ov],
        [-halfL - ov, H + R, -halfW - ov],
        [-halfL - ov, H + R, halfW + ov],
      ]);
    }
  }

  return out;
}

function getFaceArchitecturalColor(vol: HouseVolume, visualSlot: SurfaceSlot): string {
  const effSlot = getEffectiveSlot(vol, visualSlot);
  if (!vol.heated) {
    if (visualSlot.startsWith('roof')) return '#7c8ba1';
    if (visualSlot === 'floor_ground') return '#64748b';
    return '#cbd5e1';
  }
  const surf = vol.surfaces[effSlot];
  const outerLayer = surf?.layers[surf.layers.length - 1];
  if (outerLayer) {
    const outerMat = getMaterialById(outerLayer.materialId);
    if (visualSlot.startsWith('roof_') && outerMat.category === 'roofing') {
      return outerMat.color;
    }
    if (
      visualSlot.startsWith('wall_') &&
      (outerLayer.materialId.includes('bardage') || outerLayer.materialId.includes('cladding'))
    ) {
      return outerMat.color;
    }
  }
  if (visualSlot === 'floor_ground') return '#64748b';
  if (visualSlot.startsWith('roof_')) return effSlot === 'roof_flat' ? '#7b8794' : '#a34828';
  if (surf?.boundary === 'party_wall_heated') return '#94a3b8';
  if (surf?.boundary === 'garage') return '#cbd5e1';
  return '#ebe5da';
}

export interface House3DModelData {
  polygons: Poly3D[];
  openings: Opening3DRef[];
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
    center: [number, number, number];
    radius: number;
  };
}

/**
 * Construit le modèle géométrique 3D complet de la maison (en coordonnées monde orientées)
 * + la liste ordonnée des ouvrants (O1, O2, ...) avec leurs centres et normales 3D exactes.
 */
export function buildHouse3DModel(scenario: HouseScenario): House3DModelData {
  const orientationDeg = scenario.orientationDeg ?? 0;
  const rotY = -(orientationDeg * Math.PI) / 180;
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);

  const toWorld = (vol: HouseVolume, local: [number, number, number]): [number, number, number] => {
    const housePt: [number, number, number] = [
      vol.position.x + local[0],
      local[1],
      vol.position.z + local[2],
    ];
    return rotateY(housePt, cosY, sinY);
  };

  const polygons: Poly3D[] = [];
  const openings: Opening3DRef[] = [];
  let openingIdx = 0;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const growBounds = (pt: [number, number, number]) => {
    minX = Math.min(minX, pt[0]);
    maxX = Math.max(maxX, pt[0]);
    minY = Math.min(minY, pt[1]);
    maxY = Math.max(maxY, pt[1]);
    minZ = Math.min(minZ, pt[2]);
    maxZ = Math.max(maxZ, pt[2]);
  };

  const wallSlots: Array<'wall_south' | 'wall_east' | 'wall_north' | 'wall_west'> = [
    'wall_south',
    'wall_east',
    'wall_north',
    'wall_west',
  ];

  for (const vol of scenario.volumes) {
    const geom = computeVolumeGeometry(vol);
    const { length: L, width: W, wallHeight: H } = vol.dimensions;
    const R = geom.ridgeHeight;

    // 1. Plancher bas
    const floorPtsLocal: Array<[number, number, number]> = [
      [-L / 2, 0, -W / 2],
      [L / 2, 0, -W / 2],
      [L / 2, 0, W / 2],
      [-L / 2, 0, W / 2],
    ];
    const floorPtsWorld = floorPtsLocal.map((p) => {
      const w = toWorld(vol, p);
      growBounds(w);
      return w;
    });
    polygons.push({
      volumeId: vol.id,
      slot: 'floor_ground',
      effectiveSlot: 'floor_ground',
      category: 'floor',
      heated: vol.heated,
      pts: floorPtsWorld,
      normal: [0, 1, 0],
      color: getFaceArchitecturalColor(vol, 'floor_ground'),
    });

    // 2. Murs + ouvrants muraux
    for (const slot of wallSlots) {
      const surf = vol.surfaces[slot];
      if (!surf || surf.boundary === 'open_interior') continue;
      const span = slot === 'wall_north' || slot === 'wall_south' ? L : W;
      const topProfile = getWallTopProfile(vol, slot, R);
      const cutouts = computeAdjacentOpenWallCutouts(vol, slot, scenario.volumes);
      const wallPolys2D = buildWall2DPolygons(span, topProfile, cutouts);
      const localNormal = getWallOutwardNormalLocal(slot);
      const worldNormal = rotateY(localNormal, cosY, sinY);
      const wallColor = getFaceArchitecturalColor(vol, slot);

      for (const poly2D of wallPolys2D) {
        const ptsWorld = poly2D.map(([u, y]) => {
          const w = toWorld(vol, wallLocalToVolume3D(vol, slot, u, y));
          growBounds(w);
          return w;
        });
        polygons.push({
          volumeId: vol.id,
          slot,
          effectiveSlot: slot,
          category: 'wall',
          heated: vol.heated,
          pts: ptsWorld,
          normal: worldNormal,
          color: wallColor,
        });
      }

      // Ouvrants sur ce mur (uniquement pour les volumes chauffés ou s'il y en a)
      if (vol.heated && surf.openings.length > 0) {
        const dir = computeOrientedDirection(slot, orientationDeg);
        const az = dir.azimuthDeg;
        const sectorLabel = az != null ? `${dir.cardinalLong} (${Math.round(az)}°)` : '—';
        for (const op of surf.openings) {
          openingIdx += 1;
          const code = `O${openingIdx}`;
          const hw = op.width / 2;
          const y0 = op.sillHeight;
          const y1 = op.sillHeight + op.height;
          const opQuadLocal: Array<[number, number, number]> = [
            wallLocalToVolume3D(vol, slot, op.offsetX - hw, y0, 0.045),
            wallLocalToVolume3D(vol, slot, op.offsetX + hw, y0, 0.045),
            wallLocalToVolume3D(vol, slot, op.offsetX + hw, y1, 0.045),
            wallLocalToVolume3D(vol, slot, op.offsetX - hw, y1, 0.045),
          ];
          const opQuadWorld = opQuadLocal.map((p) => toWorld(vol, p));
          const centerWorld = toWorld(
            vol,
            wallLocalToVolume3D(vol, slot, op.offsetX, op.sillHeight + op.height / 2, 0.08)
          );
          polygons.push({
            volumeId: vol.id,
            slot,
            effectiveSlot: slot,
            category: 'opening',
            heated: vol.heated,
            pts: opQuadWorld,
            normal: worldNormal,
            color: op.type === 'door' ? '#7c3a21' : '#38bdf8',
            openingCode: code,
            openingType: op.type,
          });
          openings.push({
            code,
            volumeId: vol.id,
            volumeName: vol.name,
            slot,
            opening: op,
            worldCenter: centerWorld,
            worldNormal,
            azimuthDeg: az,
            sectorLabel,
          });
        }
      }
    }

    // 3. Pans de toiture + fenêtres de toit (Velux)
    const roofPolys = getRoofPolygonsLocal(vol, R);
    for (const rp of roofPolys) {
      const effSlot = getEffectiveSlot(vol, rp.slot);
      const ptsWorld = rp.pts.map((p) => {
        const w = toWorld(vol, p);
        growBounds(w);
        return w;
      });
      const worldNormal = rotateY(rp.normal, cosY, sinY);
      polygons.push({
        volumeId: vol.id,
        slot: rp.slot,
        effectiveSlot: effSlot,
        category: 'roof',
        heated: vol.heated,
        pts: ptsWorld,
        normal: worldNormal,
        color: getFaceArchitecturalColor(vol, rp.slot),
      });

      // Velux sur ce pan (combles aménagés uniquement)
      if (vol.heated && vol.roof.atticType === 'heated' && vol.roof.type !== 'flat' && R > 0.01) {
        const surf = vol.surfaces[rp.slot];
        if (surf && surf.openings.length > 0) {
          const pitchRad = (Math.max(5, Math.min(60, vol.roof.pitchDeg)) * Math.PI) / 180;
          const halfL = L / 2;
          const halfW = W / 2;
          const dir = computeOrientedDirection(rp.slot, orientationDeg);
          const az = dir.azimuthDeg;
          const sectorLabel = az != null ? `${dir.cardinalLong} (${Math.round(az)}°)` : 'Toit';

          for (const op of surf.openings) {
            openingIdx += 1;
            const code = `O${openingIdx}`;
            const distUp = Math.max(0.4, op.sillHeight);
            const horizFromEave = distUp * Math.cos(pitchRad);
            const y = H + distUp * Math.sin(pitchRad) + 0.08;
            let cx = 0;
            let cz = 0;
            let uAxis: [number, number, number] = [1, 0, 0];
            let vAxis: [number, number, number] = [0, Math.sin(pitchRad), -Math.cos(pitchRad)];

            if (rp.slot === 'roof_south') {
              cx = op.offsetX;
              cz = halfW - horizFromEave;
              uAxis = [1, 0, 0];
              vAxis = [0, Math.sin(pitchRad), -Math.cos(pitchRad)];
            } else if (rp.slot === 'roof_north') {
              cx = -op.offsetX;
              cz = -halfW + horizFromEave;
              uAxis = [-1, 0, 0];
              vAxis = [0, Math.sin(pitchRad), Math.cos(pitchRad)];
            } else if (rp.slot === 'roof_east') {
              cx = halfL - horizFromEave;
              cz = -op.offsetX;
              uAxis = [0, 0, -1];
              vAxis = [-Math.cos(pitchRad), Math.sin(pitchRad), 0];
            } else if (rp.slot === 'roof_west') {
              cx = -halfL + horizFromEave;
              cz = op.offsetX;
              uAxis = [0, 0, 1];
              vAxis = [Math.cos(pitchRad), Math.sin(pitchRad), 0];
            }

            const hw = op.width / 2;
            const hh = op.height / 2;
            const corner = (su: number, sv: number): [number, number, number] => [
              cx + su * hw * uAxis[0] + sv * hh * vAxis[0],
              y + su * hw * uAxis[1] + sv * hh * vAxis[1],
              cz + su * hw * uAxis[2] + sv * hh * vAxis[2],
            ];
            const opQuadWorld = [
              corner(-1, -1),
              corner(1, -1),
              corner(1, 1),
              corner(-1, 1),
            ].map((p) => toWorld(vol, p));
            const centerWorld = toWorld(vol, [cx, y + 0.05, cz]);

            polygons.push({
              volumeId: vol.id,
              slot: rp.slot,
              effectiveSlot: effSlot,
              category: 'opening',
              heated: vol.heated,
              pts: opQuadWorld,
              normal: worldNormal,
              color: '#38bdf8',
              openingCode: code,
              openingType: op.type,
            });
            openings.push({
              code,
              volumeId: vol.id,
              volumeName: vol.name,
              slot: rp.slot,
              opening: op,
              worldCenter: centerWorld,
              worldNormal,
              azimuthDeg: az,
              sectorLabel,
            });
          }
        }
      }
    }
  }

  if (!Number.isFinite(minX)) {
    minX = -5;
    maxX = 5;
    minY = 0;
    maxY = 5;
    minZ = -5;
    maxZ = 5;
  }

  const center: [number, number, number] = [
    (minX + maxX) / 2,
    (minY + maxY) / 2,
    (minZ + maxZ) / 2,
  ];
  const radius = Math.max(
    3,
    Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5
  );

  return {
    polygons,
    openings,
    bounds: { minX, maxX, minY, maxY, minZ, maxZ, center, radius },
  };
}

/**
 * Projection orthographique 3D (repère caméra basé sur azimut & élévation en degrés).
 * azDeg = 0° => caméra au Sud (+Z) regardant vers le Nord (-Z)
 * azDeg = 90° => caméra à l'Est (+X) regardant vers l'Ouest (-X)
 */
function buildCameraBasis(azDeg: number, elDeg: number) {
  const az = (azDeg * Math.PI) / 180;
  const el = (elDeg * Math.PI) / 180;
  // Direction depuis la cible vers la caméra
  const forward: [number, number, number] = [
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    Math.cos(az) * Math.cos(el),
  ];
  // Droite = cross(up(0,1,0), forward) -> normalisé
  const rx = forward[2];
  const rz = -forward[0];
  const rLen = Math.hypot(rx, rz) || 1;
  const right: [number, number, number] = [rx / rLen, 0, rz / rLen];
  // Up caméra = cross(forward, right)
  const up: [number, number, number] = [
    forward[1] * right[2] - forward[2] * right[1],
    forward[2] * right[0] - forward[0] * right[2],
    forward[0] * right[1] - forward[1] * right[0],
  ];
  return { forward, right, up };
}

function dot3(a: [number, number, number], b: [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function shadeHex(hex: string, factor: number): string {
  const m = hex.replace('#', '');
  if (m.length !== 6) return hex;
  const r = Math.max(0, Math.min(255, Math.round(parseInt(m.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(m.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(m.slice(4, 6), 16) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b
    .toString(16)
    .padStart(2, '0')}`;
}

/**
 * Écarte légèrement les badges d'ouvrants qui se chevaucheraient sur une même vue 3D.
 */
function spreadPins(pins: ProjectedOpeningPin[], minDistPct = 6.2): ProjectedOpeningPin[] {
  const out = pins.map((p) => ({ ...p }));
  for (let iter = 0; iter < 14; iter++) {
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const dx = out[j].labelXPct - out[i].labelXPct;
        const dy = out[j].labelYPct - out[i].labelYPct;
        const dist = Math.hypot(dx, dy);
        if (dist < minDistPct) {
          const ux = dist > 0.01 ? dx / dist : 1;
          const uy = dist > 0.01 ? dy / dist : 0.25;
          const push = (minDistPct - dist) * 0.55;
          out[i].labelXPct = Math.max(5, Math.min(95, out[i].labelXPct - ux * push));
          out[i].labelYPct = Math.max(8, Math.min(92, out[i].labelYPct - uy * push));
          out[j].labelXPct = Math.max(5, Math.min(95, out[j].labelXPct + ux * push));
          out[j].labelYPct = Math.max(8, Math.min(92, out[j].labelYPct + uy * push));
        }
      }
    }
  }
  return out;
}

/**
 * Génère une mini-vue 3D isométrique SVG vectorielle de TOUTE la maison,
 * mettant en surbrillance une surface précise (volumeId + slot) avec repère et boussole Nord.
 */
export function renderSurfaceHighlightSvg(
  model: House3DModelData,
  scenario: HouseScenario,
  highlightVolumeId: string,
  highlightSlot: SurfaceSlot,
  badgeCode: string,
  width = 210,
  height = 148
): string {
  const orient = scenario.orientationDeg ?? 0;

  // Choisir l'angle caméra optimal pour voir la face concernée bien de face
  let localAz = 34;
  let elDeg = 27;
  if (highlightSlot === 'wall_south' || highlightSlot === 'roof_south') {
    localAz = 26;
    elDeg = highlightSlot.startsWith('roof') ? 38 : 24;
  } else if (highlightSlot === 'wall_east' || highlightSlot === 'roof_east') {
    localAz = 68;
    elDeg = highlightSlot.startsWith('roof') ? 38 : 24;
  } else if (highlightSlot === 'wall_north' || highlightSlot === 'roof_north') {
    localAz = 206;
    elDeg = highlightSlot.startsWith('roof') ? 38 : 24;
  } else if (highlightSlot === 'wall_west' || highlightSlot === 'roof_west') {
    localAz = -68;
    elDeg = highlightSlot.startsWith('roof') ? 38 : 24;
  } else if (highlightSlot === 'roof_flat') {
    localAz = 34;
    elDeg = 42;
  } else if (highlightSlot === 'floor_ground') {
    localAz = 36;
    elDeg = 34;
  }

  // Corriger l'azimut par l'orientation globale de la maison (rotation horaire)
  const worldAz = localAz - orient;
  const { forward, right, up } = buildCameraBasis(worldAz, elDeg);
  const { center } = model.bounds;

  const projectPt = (pt: [number, number, number]) => {
    const rel: [number, number, number] = [
      pt[0] - center[0],
      pt[1] - center[1],
      pt[2] - center[2],
    ];
    return {
      u: dot3(rel, right),
      v: dot3(rel, up),
      depth: dot3(rel, forward),
    };
  };

  // Calcul des bornes projetées pour cadrer parfaitement
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const poly of model.polygons) {
    for (const pt of poly.pts) {
      const p = projectPt(pt);
      minU = Math.min(minU, p.u);
      maxU = Math.max(maxU, p.u);
      minV = Math.min(minV, p.v);
      maxV = Math.max(maxV, p.v);
    }
  }
  const pad = 16;
  const spanU = Math.max(1, maxU - minU);
  const spanV = Math.max(1, maxV - minV);
  const scale = Math.min((width - pad * 2) / spanU, (height - pad * 2) / spanV);
  const midU = (minU + maxU) / 2;
  const midV = (minV + maxV) / 2;

  const toScreen = (u: number, v: number): [number, number] => [
    width / 2 + (u - midU) * scale,
    height / 2 - (v - midV) * scale,
  ];

  const isFloorHighlight = highlightSlot === 'floor_ground';
  const highlightAccent =
    highlightSlot === 'floor_ground'
      ? '#7c3aed'
      : highlightSlot.startsWith('roof')
      ? '#d97706'
      : '#ea580c';
  const highlightStroke =
    highlightSlot === 'floor_ground'
      ? '#4c1d95'
      : highlightSlot.startsWith('roof')
      ? '#92400e'
      : '#9a3412';

  // Préparer et trier les polygones (Painter's algorithm)
  const items = model.polygons
    .filter((p) => p.category !== 'opening')
    .map((poly) => {
      const isTarget =
        poly.volumeId === highlightVolumeId &&
        (poly.slot === highlightSlot || poly.effectiveSlot === highlightSlot);
      const proj = poly.pts.map(projectPt);
      const avgDepth = proj.reduce((s, p) => s + p.depth, 0) / proj.length;
      const screenPts = proj.map((p) => toScreen(p.u, p.v));
      const cx = screenPts.reduce((s, p) => s + p[0], 0) / screenPts.length;
      const cy = screenPts.reduce((s, p) => s + p[1], 0) / screenPts.length;
      return { poly, isTarget, avgDepth, screenPts, cx, cy };
    });

  // En mode surbrillance plancher, on dessine le plancher surligné bien visible + volumes translucides au-dessus
  items.sort((a, b) => {
    if (isFloorHighlight) {
      if (a.poly.category === 'floor' && b.poly.category !== 'floor') return -1;
      if (b.poly.category === 'floor' && a.poly.category !== 'floor') return 1;
    }
    return a.avgDepth - b.avgDepth;
  });

  const targetCenters: Array<[number, number]> = [];
  const polyPaths = items
    .map((it) => {
      const ptsStr = it.screenPts
        .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
        .join(' ');
      if (it.isTarget) {
        targetCenters.push([it.cx, it.cy]);
        return `<polygon points="${ptsStr}" fill="${highlightAccent}" fill-opacity="${
          isFloorHighlight ? '0.88' : '0.92'
        }" stroke="${highlightStroke}" stroke-width="1.8" stroke-linejoin="round" />`;
      }
      if (isFloorHighlight) {
        return `<polygon points="${ptsStr}" fill="#e2e8f0" fill-opacity="0.22" stroke="#64748b" stroke-width="0.7" stroke-linejoin="round" />`;
      }
      const light = 0.72 + 0.28 * Math.max(0, dot3(it.poly.normal, [0.4, 0.8, 0.45]));
      const fill = it.poly.heated
        ? shadeHex('#e2e8f0', light)
        : shadeHex('#cbd5e1', light * 0.92);
      const opacity = it.poly.category === 'floor' ? '0.35' : '0.82';
      return `<polygon points="${ptsStr}" fill="${fill}" fill-opacity="${opacity}" stroke="#64748b" stroke-width="0.75" stroke-linejoin="round" />`;
    })
    .join('');

  // Repère sur la surface surlignée
  let badgeMarkup = '';
  if (targetCenters.length > 0) {
    const bx = targetCenters.reduce((s, c) => s + c[0], 0) / targetCenters.length;
    const by = targetCenters.reduce((s, c) => s + c[1], 0) / targetCenters.length;
    const clampedX = Math.max(22, Math.min(width - 22, bx));
    const clampedY = Math.max(16, Math.min(height - 16, by));
    badgeMarkup = `
      <g>
        <rect x="${(clampedX - 15).toFixed(1)}" y="${(clampedY - 9).toFixed(1)}" width="30" height="18" rx="9" fill="#0f172a" stroke="#ffffff" stroke-width="1.5" />
        <text x="${clampedX.toFixed(1)}" y="${(clampedY + 3.5).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-size="9.5" font-weight="800" font-family="system-ui, sans-serif">${badgeCode}</text>
      </g>`;
  }

  // Mini-flèche Nord (direction -Z monde projetée dans l'écran)
  const northU = dot3([0, 0, -1], right);
  const northV = dot3([0, 0, -1], up);
  const nLen = Math.hypot(northU, northV) || 1;
  const ndx = (northU / nLen) * 10;
  const ndy = -(northV / nLen) * 10;
  const nCx = width - 19;
  const nCy = 19;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="display:block;background:#f8fafc;border-radius:8px;border:1px solid #cbd5e1;">
    ${polyPaths}
    ${badgeMarkup}
    <g transform="translate(${nCx},${nCy})">
      <circle cx="0" cy="0" r="13" fill="#ffffff" fill-opacity="0.92" stroke="#cbd5e1" stroke-width="1" />
      <line x1="${(-ndx * 0.55).toFixed(1)}" y1="${(-ndy * 0.55).toFixed(1)}" x2="${(ndx * 0.78).toFixed(1)}" y2="${(ndy * 0.78).toFixed(1)}" stroke="#dc2626" stroke-width="1.8" stroke-linecap="round" />
      <circle cx="${(ndx * 0.78).toFixed(1)}" cy="${(ndy * 0.78).toFixed(1)}" r="2.2" fill="#dc2626" />
      <text x="0" y="3" text-anchor="middle" fill="#0f172a" font-size="7.5" font-weight="800" font-family="system-ui, sans-serif">N</text>
    </g>
  </svg>`;
}

/**
 * Génère une vue 3D SVG vectorielle complète de la maison (utilisée en fallback si WebGL indisponible).
 */
function renderHouse3DFallbackSvg(
  model: House3DModelData,
  azDeg: number,
  elDeg: number,
  showOpenings: boolean,
  width = 560,
  height = 340
): { svg: string; pins: ProjectedOpeningPin[]; northArrowDeg: number } {
  const { forward, right, up } = buildCameraBasis(azDeg, elDeg);
  const { center } = model.bounds;

  const projectPt = (pt: [number, number, number]) => {
    const rel: [number, number, number] = [
      pt[0] - center[0],
      pt[1] - center[1],
      pt[2] - center[2],
    ];
    return {
      u: dot3(rel, right),
      v: dot3(rel, up),
      depth: dot3(rel, forward),
    };
  };

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const poly of model.polygons) {
    for (const pt of poly.pts) {
      const p = projectPt(pt);
      minU = Math.min(minU, p.u);
      maxU = Math.max(maxU, p.u);
      minV = Math.min(minV, p.v);
      maxV = Math.max(maxV, p.v);
    }
  }
  const pad = 34;
  const scale = Math.min(
    (width - pad * 2) / Math.max(1, maxU - minU),
    (height - pad * 2) / Math.max(1, maxV - minV)
  );
  const midU = (minU + maxU) / 2;
  const midV = (minV + maxV) / 2;
  const toScreen = (u: number, v: number): [number, number] => [
    width / 2 + (u - midU) * scale,
    height / 2 - (v - midV) * scale,
  ];

  const items = model.polygons
    .filter((p) => p.category !== 'floor')
    .map((poly) => {
      const proj = poly.pts.map(projectPt);
      const avgDepth =
        proj.reduce((s, p) => s + p.depth, 0) / proj.length +
        (poly.category === 'opening' ? 0.08 : 0);
      const screenPts = proj.map((p) => toScreen(p.u, p.v));
      const facing = dot3(poly.normal, forward);
      return { poly, avgDepth, screenPts, facing };
    })
    .filter((it) => it.poly.category === 'roof' || it.facing > -0.05);

  items.sort((a, b) => a.avgDepth - b.avgDepth);

  const sunDir: [number, number, number] = [0.42, 0.78, 0.46];
  const paths = items
    .map((it) => {
      const ptsStr = it.screenPts
        .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
        .join(' ');
      if (it.poly.category === 'opening') {
        const fill = it.poly.openingType === 'door' ? '#854d0e' : '#38bdf8';
        return `<polygon points="${ptsStr}" fill="${fill}" fill-opacity="0.88" stroke="#0f172a" stroke-width="1.3" />`;
      }
      const light = 0.74 + 0.26 * Math.max(0, dot3(it.poly.normal, sunDir));
      const fill = shadeHex(it.poly.color, light);
      return `<polygon points="${ptsStr}" fill="${fill}" stroke="#334155" stroke-width="0.9" stroke-linejoin="round" />`;
    })
    .join('');

  const rawPins: ProjectedOpeningPin[] = [];
  if (showOpenings) {
    for (const op of model.openings) {
      if (dot3(op.worldNormal, forward) > 0.18) {
        const p = projectPt(op.worldCenter);
        const [sx, sy] = toScreen(p.u, p.v);
        const xPct = (sx / width) * 100;
        const yPct = (sy / height) * 100;
        rawPins.push({
          code: op.code,
          xPct,
          yPct,
          labelXPct: xPct,
          labelYPct: Math.max(8, yPct - 6),
          type: op.opening.type,
        });
      }
    }
  }

  const northU = dot3([0, 0, -1], right);
  const northV = dot3([0, 0, -1], up);
  const northArrowDeg = (Math.atan2(northU, northV) * 180) / Math.PI;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" style="width:100%;height:auto;display:block;background:linear-gradient(180deg,#e0f2fe 0%,#f8fafc 65%,#e2e8f0 100%);">
    ${paths}
  </svg>`;

  return { svg, pins: spreadPins(rawPins), northArrowDeg };
}

/**
 * Construit une scène Three.js architecturale légère (sans textures externes) identique au Studio 3D,
 * puis rend les 6 vues (2 isométriques + 4 façades) en PNG haute définition avec projection exacte
 * des repères d'ouvrants (O1, O2, ...). Retourne automatiquement le fallback vectoriel si WebGL indisponible.
 */
export function captureHouse3DViews(
  scenario: HouseScenario,
  model: House3DModelData
): Captured3DView[] {
  const orient = scenario.orientationDeg ?? 0;

  // Direction réelle de chaque façade de la maison (en azimut boussole)
  const facadeDir = (slot: 'wall_south' | 'wall_north' | 'wall_east' | 'wall_west') => {
    const dir = computeOrientedDirection(slot, orient);
    return dir.azimuthDeg != null ? `${dir.cardinalLong} (${Math.round(dir.azimuthDeg)}°)` : '';
  };

  const viewSpecs: Array<{
    id: Captured3DView['id'];
    title: string;
    subtitle: string;
    azDeg: number;
    elDeg: number;
    isFacade: boolean;
    showPins: boolean;
  }> = [
    {
      id: 'iso_se',
      title: 'Vue 3D isométrique — Avant (Sud / Est)',
      subtitle: 'Perspective générale 3D — volumes, toitures et ouvrants',
      azDeg: 38 - orient,
      elDeg: 27,
      isFacade: false,
      showPins: true,
    },
    {
      id: 'iso_nw',
      title: 'Vue 3D isométrique — Arrière (Nord / Ouest)',
      subtitle: 'Perspective générale 3D — façades arrière et annexes',
      azDeg: 218 - orient,
      elDeg: 27,
      isFacade: false,
      showPins: true,
    },
    {
      id: 'facade_south',
      title: `Façade Sud — ${facadeDir('wall_south')}`,
      subtitle: 'Élévation 3D avec repérage des ouvrants visibles',
      azDeg: 0 - orient,
      elDeg: 10,
      isFacade: true,
      showPins: true,
    },
    {
      id: 'facade_east',
      title: `Façade Est — ${facadeDir('wall_east')}`,
      subtitle: 'Élévation 3D avec repérage des ouvrants visibles',
      azDeg: 90 - orient,
      elDeg: 10,
      isFacade: true,
      showPins: true,
    },
    {
      id: 'facade_north',
      title: `Façade Nord — ${facadeDir('wall_north')}`,
      subtitle: 'Élévation 3D avec repérage des ouvrants visibles',
      azDeg: 180 - orient,
      elDeg: 10,
      isFacade: true,
      showPins: true,
    },
    {
      id: 'facade_west',
      title: `Façade Ouest — ${facadeDir('wall_west')}`,
      subtitle: 'Élévation 3D avec repérage des ouvrants visibles',
      azDeg: -90 - orient,
      elDeg: 10,
      isFacade: true,
      showPins: true,
    },
  ];

  // Tentative de rendu WebGL Three.js haute qualité (navigateur uniquement)
  let renderer: THREE.WebGLRenderer | null = null;
  const imgW = 840;
  const imgH = 480;

  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        preserveDrawingBuffer: true,
        alpha: false,
      });
      renderer.setPixelRatio(1);
      renderer.setSize(imgW, imgH, false);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
    } catch {
      renderer = null;
    }
  }

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  let scene: THREE.Scene | null = null;

  if (renderer) {
    try {
      scene = new THREE.Scene();
      scene.background = new THREE.Color('#eef4fb');

      // Éclairage architectural propre et homogène (adapté à l'impression papier fond clair)
      const hemi = new THREE.HemisphereLight('#ffffff', '#94a3b8', 1.15);
      scene.add(hemi);

      const sun = new THREE.DirectionalLight('#fff8eb', 1.35);
      sun.position.set(16, 26, 18);
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.near = 2;
      sun.shadow.camera.far = 80;
      const d = Math.max(14, model.bounds.radius * 1.8);
      sun.shadow.camera.left = -d;
      sun.shadow.camera.right = d;
      sun.shadow.camera.top = d;
      sun.shadow.camera.bottom = -d;
      scene.add(sun);

      const fill = new THREE.DirectionalLight('#dbeafe', 0.55);
      fill.position.set(-14, 12, -14);
      scene.add(fill);

      // Sol propre + discrète grille métrique
      const groundGeo = new THREE.PlaneGeometry(120, 120);
      const groundMat = new THREE.MeshStandardMaterial({
        color: '#e2e8f0',
        roughness: 0.95,
        metalness: 0,
      });
      disposableGeos.push(groundGeo);
      disposableMats.push(groundMat);
      const ground = new THREE.Mesh(groundGeo, groundMat);
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = model.bounds.minY - 0.02;
      ground.receiveShadow = true;
      scene.add(ground);

      const grid = new THREE.GridHelper(60, 60, '#cbd5e1', '#cbd5e1');
      grid.position.y = model.bounds.minY - 0.01;
      scene.add(grid);

      // Maillage de toutes les faces de la maison
      const edgeMat = new THREE.LineBasicMaterial({ color: '#475569' });
      disposableMats.push(edgeMat);

      for (const poly of model.polygons) {
        if (poly.pts.length < 3) continue;

        if (poly.category === 'opening' && poly.pts.length === 4) {
          // Construire un cadre + vitrage en relief léger pour un rendu 3D fidèle
          const p0 = new THREE.Vector3(...poly.pts[0]);
          const p1 = new THREE.Vector3(...poly.pts[1]);
          const p2 = new THREE.Vector3(...poly.pts[2]);
          const p3 = new THREE.Vector3(...poly.pts[3]);
          const center = new THREE.Vector3().add(p0).add(p1).add(p2).add(p3).multiplyScalar(0.25);
          const uVec = new THREE.Vector3().subVectors(p1, p0);
          const w = uVec.length();
          const vVec = new THREE.Vector3().subVectors(p3, p0);
          const h = vVec.length();
          if (w > 0.05 && h > 0.05) {
            uVec.normalize();
            vVec.normalize();
            const nVec = new THREE.Vector3(...poly.normal).normalize();
            const basis = new THREE.Matrix4().makeBasis(uVec, vVec, nVec);
            const group = new THREE.Group();
            group.position.copy(center);
            group.quaternion.setFromRotationMatrix(basis);

            const frameGeo = new THREE.BoxGeometry(w + 0.07, h + 0.07, 0.06);
            const frameMat = new THREE.MeshStandardMaterial({
              color: '#1e293b',
              roughness: 0.45,
              metalness: 0.3,
            });
            const paneGeo = new THREE.BoxGeometry(
              Math.max(0.08, w - 0.06),
              Math.max(0.08, h - 0.06),
              0.075
            );
            const paneMat = new THREE.MeshStandardMaterial({
              color: poly.openingType === 'door' ? '#7c3a21' : '#38bdf8',
              roughness: poly.openingType === 'door' ? 0.6 : 0.15,
              metalness: poly.openingType === 'door' ? 0.1 : 0.4,
            });
            disposableGeos.push(frameGeo, paneGeo);
            disposableMats.push(frameMat, paneMat);
            group.add(new THREE.Mesh(frameGeo, frameMat));
            group.add(new THREE.Mesh(paneGeo, paneMat));
            scene.add(group);
          }
          continue;
        }

        // Polygone mur / toiture / plancher (triangulation éventail)
        const positions: number[] = [];
        for (let i = 1; i < poly.pts.length - 1; i++) {
          positions.push(...poly.pts[0], ...poly.pts[i], ...poly.pts[i + 1]);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.computeVertexNormals();
        const mat = new THREE.MeshStandardMaterial({
          color: poly.color,
          roughness: poly.category === 'roof' ? 0.78 : 0.88,
          metalness: 0.04,
          side: THREE.DoubleSide,
        });
        disposableGeos.push(geo);
        disposableMats.push(mat);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = poly.category !== 'floor';
        mesh.receiveShadow = true;
        scene.add(mesh);

        // Arêtes architecturales nettes pour la lisibilité PDF
        const linePts = [...poly.pts, poly.pts[0]].map((p) => new THREE.Vector3(...p));
        const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
        disposableGeos.push(lineGeo);
        scene.add(new THREE.Line(lineGeo, edgeMat));
      }
    } catch {
      scene = null;
    }
  }

  const results: Captured3DView[] = [];
  const { center } = model.bounds;

  // Tous les sommets réels de la maison (plus précis qu'une boîte englobante AABB pour les maisons en L / orientées)
  const houseVertices: Array<[number, number, number]> = [];
  for (const poly of model.polygons) {
    for (const pt of poly.pts) {
      houseVertices.push(pt);
    }
  }
  if (houseVertices.length === 0) {
    houseVertices.push(center);
  }

  for (const spec of viewSpecs) {
    const fallback = renderHouse3DFallbackSvg(model, spec.azDeg, spec.elDeg, spec.showPins, 560, 320);
    let imageDataUrl: string | null = null;
    let pins = fallback.pins;

    if (renderer && scene) {
      try {
        const aspect = imgW / imgH;
        const fov = spec.isFacade ? 24 : 30;
        const vFovRad = (fov * Math.PI) / 180;
        const tanHalfV = Math.tan(vFovRad / 2);
        const tanHalfH = tanHalfV * aspect;
        const camera = new THREE.PerspectiveCamera(fov, aspect, 0.2, 250);
        const { forward, right, up } = buildCameraBasis(spec.azDeg, spec.elDeg);

        // 1. Calcul du centre exact des sommets réels dans le plan caméra (u, v) pour centrer parfaitement la maison (même en L)
        let minU = Infinity;
        let maxU = -Infinity;
        let minV = Infinity;
        let maxV = -Infinity;
        for (const v of houseVertices) {
          const rel: [number, number, number] = [
            v[0] - center[0],
            v[1] - center[1],
            v[2] - center[2],
          ];
          const u = dot3(rel, right);
          const wv = dot3(rel, up);
          if (u < minU) minU = u;
          if (u > maxU) maxU = u;
          if (wv < minV) minV = wv;
          if (wv > maxV) maxV = wv;
        }
        const shiftU = (minU + maxU) / 2;
        const shiftV = (minV + maxV) / 2;
        const viewCenter: [number, number, number] = [
          center[0] + right[0] * shiftU + up[0] * shiftV,
          center[1] + right[1] * shiftU + up[1] * shiftV,
          center[2] + right[2] * shiftU + up[2] * shiftV,
        ];

        // 2. Distance caméra exacte par sommet pour que la maison remplisse ~82% du cadre (avec marge pour les badges O1..On)
        const fillH = spec.isFacade ? 0.78 : 0.84;
        const fillV = spec.isFacade ? 0.74 : 0.80;
        let dist = 4;
        for (const v of houseVertices) {
          const rel: [number, number, number] = [
            v[0] - viewCenter[0],
            v[1] - viewCenter[1],
            v[2] - viewCenter[2],
          ];
          const u = Math.abs(dot3(rel, right));
          const wv = Math.abs(dot3(rel, up));
          const depth = dot3(rel, forward);
          const reqH = depth + u / (fillH * tanHalfH);
          const reqV = depth + wv / (fillV * tanHalfV);
          if (reqH > dist) dist = reqH;
          if (reqV > dist) dist = reqV;
        }

        camera.position.set(
          viewCenter[0] + forward[0] * dist,
          viewCenter[1] + forward[1] * dist,
          viewCenter[2] + forward[2] * dist
        );
        camera.lookAt(new THREE.Vector3(...viewCenter));
        camera.updateMatrixWorld();
        camera.updateProjectionMatrix();

        renderer.render(scene, camera);
        imageDataUrl = renderer.domElement.toDataURL('image/png');

        // Projection exacte des ouvrants dans le repère de la caméra Three.js
        if (spec.showPins) {
          const rawPins: ProjectedOpeningPin[] = [];
          for (const op of model.openings) {
            const viewVec = new THREE.Vector3(
              camera.position.x - op.worldCenter[0],
              camera.position.y - op.worldCenter[1],
              camera.position.z - op.worldCenter[2]
            ).normalize();
            const nVec = new THREE.Vector3(...op.worldNormal).normalize();
            if (nVec.dot(viewVec) > 0.16) {
              const p = new THREE.Vector3(...op.worldCenter).project(camera);
              const xPct = (p.x * 0.5 + 0.5) * 100;
              const yPct = (-p.y * 0.5 + 0.5) * 100;
              if (xPct >= 2 && xPct <= 98 && yPct >= 2 && yPct <= 98) {
                rawPins.push({
                  code: op.code,
                  xPct,
                  yPct,
                  labelXPct: xPct,
                  labelYPct: Math.max(7, yPct - 6.5),
                  type: op.opening.type,
                });
              }
            }
          }
          pins = spreadPins(rawPins, 6.8);
        } else {
          pins = [];
        }
      } catch {
        imageDataUrl = null;
      }
    }

    results.push({
      id: spec.id,
      title: spec.title,
      subtitle: spec.subtitle,
      imageDataUrl,
      fallbackSvg: fallback.svg,
      pins,
      northArrowDeg: fallback.northArrowDeg,
    });
  }

  // Libération mémoire GPU immédiate
  disposableGeos.forEach((g) => g.dispose());
  disposableMats.forEach((m) => m.dispose());
  if (renderer) {
    renderer.dispose();
  }

  return results;
}
