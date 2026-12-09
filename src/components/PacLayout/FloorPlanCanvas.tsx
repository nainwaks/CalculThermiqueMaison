import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import {
  FloorIndex,
  PacInstallationAudit,
  PacLayoutConfig,
  ProjectedOpening2D,
} from '../../types/pacLayout';
import { HouseScenario } from '../../types/thermal';
import {
  clampPowerLimitPct,
  computeSharedWalls,
  getIndoorEffectiveKW,
  getIndoorServedRoomIds,
  getOutdoorEffectiveHeatKW,
  getVolumeFootprintRect,
  getVolumesForFloor,
  snapDoorToSharedWall,
} from '../../engine/pacLayoutEngine';
import { FloorAirflowSimulation } from '../../engine/airflowSimulation';

export type PacSelectedItem =
  | { kind: 'room'; id: string }
  | { kind: 'door'; id: string }
  | { kind: 'indoor'; id: string }
  | { kind: 'outdoor'; id: string }
  | { kind: 'zone'; id: string }
  | { kind: 'drain'; id: string }
  | { kind: 'vmc'; id: string }
  | null;

export type PacCanvasToolMode = 'select' | 'magic_room' | 'add_door';

export type RoomColorOverlay = 'usage' | 'winter' | 'summer';

interface Props {
  scenario: HouseScenario;
  layout: PacLayoutConfig;
  audit: PacInstallationAudit;
  openings2D: ProjectedOpening2D[];
  airflowSim?: FloorAirflowSimulation | null;
  summerDesignExtC?: number;
  showAirflowHeatmap: boolean;
  animateFlows?: boolean;
  doorsOpen?: boolean;
  floorIndex: FloorIndex;
  alignWith3DCompass: boolean;
  roomOverlay: RoomColorOverlay;
  showBlueprint: boolean;
  showVmcFlow: boolean;
  showCones: boolean;
  showPipes: boolean;
  toolMode: PacCanvasToolMode;
  selected: PacSelectedItem;
  onSelect: (item: PacSelectedItem) => void;
  onCanvasClickPoint?: (x: number, z: number) => void;
  onUpdateLayout: (updater: (cur: PacLayoutConfig) => PacLayoutConfig) => void;
}

const ROOM_USAGE_COLORS: Record<string, string> = {
  living: '#0ea5e9',
  bedroom: '#8b5cf6',
  office: '#14b8a6',
  kitchen: '#f59e0b',
  bathroom: '#06b6d4',
  hallway: '#64748b',
  stairwell: '#c084fc',
};

const MOUNT_SHORT_BADGE: Record<string, string> = {
  ground: 'Sol RDC',
  wall: 'Façade',
  flat_roof_ext: 'Toit RDC',
  flat_roof_main: 'Toit R+1',
};

function heatDensityFill(wPerM2: number, season: 'winter' | 'summer'): string {
  const maxRef = season === 'winter' ? 90 : 75;
  const t = Math.max(0, Math.min(1, wPerM2 / maxRef));
  if (season === 'winter') {
    if (t < 0.35) return '#0ea5e9';
    if (t < 0.65) return '#f59e0b';
    return '#ef4444';
  }
  if (t < 0.35) return '#06b6d4';
  if (t < 0.65) return '#fb923c';
  return '#f43f5e';
}

type DragState =
  | { mode: 'pan_canvas'; startClientX: number; startClientY: number; origPanX: number; origPanY: number }
  | { mode: 'move_room'; id: string; startX: number; startZ: number; origX: number; origZ: number; origW: number; origD: number }
  | { mode: 'resize_room'; id: string; startX: number; startZ: number; origW: number; origD: number; origX: number; origZ: number }
  | { mode: 'move_door'; id: string }
  | { mode: 'move_indoor'; id: string }
  | { mode: 'rotate_indoor'; id: string; cx: number; cz: number }
  | { mode: 'move_outdoor'; id: string }
  | { mode: 'move_zone'; id: string }
  | { mode: 'move_drain'; id: string }
  | { mode: 'move_vmc'; id: string };

function lerpColorHex(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number
): string {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(c1[0] + (c2[0] - c1[0]) * k);
  const g = Math.round(c1[1] + (c2[1] - c1[1]) * k);
  const b = Math.round(c1[2] + (c2[2] - c1[2]) * k);
  return `rgb(${r},${g},${b})`;
}

interface ColorStop {
  pos: number; // 0..1
  rgb: [number, number, number];
}

interface DynamicThermalScale {
  minC: number;
  maxC: number;
  midC: number;
  setpointPct: number | null;
  cssGradient: string;
  colorForTemp: (tempC: number) => string;
}

/**
 * Construit une échelle de couleurs et une légende dynamiques adaptées exactement
 * au [minTempC, maxTempC] de la simulation en cours, tout en conservant le sens physique
 * des couleurs par rapport à la consigne (bleu = sous consigne, vert = consigne, ambre/rouge = au-dessus).
 */
function buildDynamicThermalScale(
  rawMinC: number,
  rawMaxC: number,
  setpointC: number
): DynamicThermalScale {
  const minC = rawMinC;
  const maxC = rawMaxC > rawMinC + 0.2 ? rawMaxC : rawMinC + 0.5;
  const span = maxC - minC;
  const midC = (minC + maxC) / 2;

  let stops: ColorStop[];
  let setpointPct: number | null = null;

  if (maxC <= setpointC - 0.3) {
    // Toute la zone simulée est sous la consigne -> dégradé froid bleu profond -> bleu -> cyan clair
    stops = [
      { pos: 0, rgb: [30, 58, 138] }, // #1e3a8a
      { pos: 0.5, rgb: [37, 99, 235] }, // #2563eb
      { pos: 1, rgb: [56, 189, 248] }, // #38bdf8
    ];
  } else if (minC >= setpointC + 0.3) {
    // Toute la zone simulée est au-dessus de la consigne -> dégradé chaud jaune -> orange -> rouge
    stops = [
      { pos: 0, rgb: [250, 204, 21] }, // #facc15
      { pos: 0.5, rgb: [249, 115, 22] }, // #f97316
      { pos: 1, rgb: [225, 29, 72] }, // #e11d48
    ];
  } else {
    // La consigne est dans [minC, maxC] -> vert ancré exactement sur la consigne, contraste max vers min et max
    const spPos = Math.max(0.08, Math.min(0.92, (setpointC - minC) / span));
    setpointPct = Math.max(0, Math.min(100, ((setpointC - minC) / span) * 100));
    stops = [
      { pos: 0, rgb: [29, 78, 216] }, // bleu froid (#1d4ed8)
      { pos: spPos * 0.5, rgb: [14, 165, 233] }, // bleu ciel (#0ea5e9)
      { pos: spPos, rgb: [34, 197, 94] }, // vert confort à la consigne (#22c55e)
      { pos: spPos + (1 - spPos) * 0.5, rgb: [245, 158, 11] }, // ambre (#f59e0b)
      { pos: 1, rgb: [239, 68, 68] }, // rouge chaud (#ef4444)
    ];
  }

  const cssGradient = `linear-gradient(90deg, ${stops
    .map((s) => `rgb(${s.rgb[0]},${s.rgb[1]},${s.rgb[2]}) ${Math.round(s.pos * 100)}%`)
    .join(', ')})`;

  const colorForTemp = (tempC: number): string => {
    const t = Math.max(0, Math.min(1, (tempC - minC) / span));
    for (let i = 0; i < stops.length - 1; i += 1) {
      const a = stops[i];
      const b = stops[i + 1];
      if (t <= b.pos || i === stops.length - 2) {
        const localT = b.pos > a.pos ? (t - a.pos) / (b.pos - a.pos) : 0;
        return lerpColorHex(a.rgb, b.rgb, localT);
      }
    }
    const last = stops[stops.length - 1].rgb;
    return `rgb(${last[0]},${last[1]},${last[2]})`;
  };

  return { minC, maxC, midC, setpointPct, cssGradient, colorForTemp };
}

/** Convertit une liste de points monde en chemin SVG lissé (courbe quadratique) */
function pointsToSmoothSvgPath(pts: Array<{ x: number; z: number }>, scale: number): string {
  if (pts.length < 2) return '';
  let d = `M ${(pts[0].x * scale).toFixed(1)} ${(pts[0].z * scale).toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const xc = ((pts[i].x + pts[i + 1].x) / 2) * scale;
    const yc = ((pts[i].z + pts[i + 1].z) / 2) * scale;
    d += ` Q ${(pts[i].x * scale).toFixed(1)} ${(pts[i].z * scale).toFixed(1)} ${xc.toFixed(1)} ${yc.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${(last.x * scale).toFixed(1)} ${(last.z * scale).toFixed(1)}`;
  return d;
}

const PX_PER_M = 46;

export const FloorPlanCanvas: React.FC<Props> = ({
  scenario,
  layout,
  audit,
  openings2D,
  airflowSim,
  summerDesignExtC,
  showAirflowHeatmap,
  animateFlows = false,
  doorsOpen = true,
  floorIndex,
  alignWith3DCompass,
  roomOverlay,
  showBlueprint,
  showVmcFlow,
  showCones,
  showPipes,
  toolMode,
  selected,
  onSelect,
  onCanvasClickPoint,
  onUpdateLayout,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const didPanRef = useRef(false);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    startDist: number;
    startMidX: number;
    startMidY: number;
    anchorSvgX: number;
    anchorSvgY: number;
    origZoom: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const orientationDeg = scenario.orientationDeg ?? 0;
  const viewRotationDeg = alignWith3DCompass ? orientationDeg : 0;

  const volumesOnFloor = useMemo(
    () => getVolumesForFloor(scenario, floorIndex),
    [scenario, floorIndex]
  );

  // Calcul du cadrage SVG centré sur les volumes de la maison (avec marge pour les UE extérieures)
  const bounds = useMemo(() => {
    let minX = -6;
    let maxX = 6;
    let minZ = -5;
    let maxZ = 9;
    for (const v of scenario.volumes) {
      const r = getVolumeFootprintRect(v);
      minX = Math.min(minX, r.x0 - 2.6);
      maxX = Math.max(maxX, r.x1 + 2.6);
      minZ = Math.min(minZ, r.z0 - 2.6);
      maxZ = Math.max(maxZ, r.z1 + 2.6);
    }
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const span = Math.max(maxX - minX, maxZ - minZ, 14);
    return {
      cx,
      cz,
      minX: cx - span / 2,
      minZ: cz - span / 2,
      span,
    };
  }, [scenario.volumes]);

  const vbSize = bounds.span * PX_PER_M;
  const centerPxX = bounds.cx * PX_PER_M;
  const centerPxY = bounds.cz * PX_PER_M;

  const effVbSize = vbSize / zoom;
  const effVbX = centerPxX + pan.x - effVbSize / 2;
  const effVbY = centerPxY + pan.y - effVbSize / 2;

  const clampZoom = (z: number) => Math.max(0.5, Math.min(4.5, Math.round(z * 100) / 100));

  const zoomByFactor = (factor: number, clientX?: number, clientY?: number) => {
    const svg = svgRef.current;
    if (!svg || clientX === undefined || clientY === undefined) {
      setZoom((z) => clampZoom(z * factor));
      return;
    }
    const ctm = svg.getScreenCTM();
    if (!ctm) {
      setZoom((z) => clampZoom(z * factor));
      return;
    }
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const before = pt.matrixTransform(ctm.inverse());

    setZoom((prevZoom) => {
      const nextZoom = clampZoom(prevZoom * factor);
      if (nextZoom === prevZoom) return prevZoom;
      const ratio = prevZoom / nextZoom;
      // Garder le point sous le curseur immobile pendant le zoom
      setPan((prevPan) => {
        const curCenterX = centerPxX + prevPan.x;
        const curCenterY = centerPxY + prevPan.y;
        const nextCenterX = before.x + (curCenterX - before.x) * ratio;
        const nextCenterY = before.y + (curCenterY - before.y) * ratio;
        return {
          x: nextCenterX - centerPxX,
          y: nextCenterY - centerPxY,
        };
      });
      return nextZoom;
    });
  };

  // Zoom fluide à la molette / trackpad sans faire défiler la page
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      zoomByFactor(factor, e.clientX, e.clientY);
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [centerPxX, centerPxY]);

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  /** Convertit un point écran (clientX/clientY) en coordonnées maison (x, z en mètres) en tenant compte de la rotation */
  const clientToHouseMeters = (clientX: number, clientY: number): { x: number; z: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, z: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, z: 0 };
    const svgPt = pt.matrixTransform(ctm.inverse());

    // Inversion éventuelle de la rotation boussole autour du centre
    let dx = svgPt.x - centerPxX;
    let dy = svgPt.y - centerPxY;
    if (viewRotationDeg !== 0) {
      const rad = (-viewRotationDeg * Math.PI) / 180;
      const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
      dx = rx;
      dy = ry;
    }
    return {
      x: (centerPxX + dx) / PX_PER_M,
      z: (centerPxY + dy) / PX_PER_M,
    };
  };

  const snap = (v: number) => Math.round(v * 20) / 20; // pas 5 cm

  /** Collecte les axes X et Z d'aimantation (murs extérieurs 3D + bords des autres pièces) */
  const getSnapTargets = (excludeRoomId: string) => {
    const xs: number[] = [];
    const zs: number[] = [];
    for (const v of volumesOnFloor) {
      const r = getVolumeFootprintRect(v);
      xs.push(r.x0, r.x1);
      zs.push(r.z0, r.z1);
    }
    for (const rm of layout.rooms) {
      if (rm.floorIndex !== floorIndex || rm.id === excludeRoomId) continue;
      xs.push(rm.x - rm.width / 2, rm.x + rm.width / 2);
      zs.push(rm.z - rm.depth / 2, rm.z + rm.depth / 2);
    }
    return { xs, zs };
  };

  const snapEdge = (val: number, targets: number[], tol = 0.24): number => {
    let best = val;
    let bestD = tol;
    for (const t of targets) {
      const d = Math.abs(val - t);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Pinch-to-zoom & panoramique à 2 doigts (iPadOS / tactile)
    if (activePointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const p = pinchRef.current;
      const nextZoom = clampZoom(p.origZoom * (dist / p.startDist));
      const ratio = p.origZoom / nextZoom;

      const svg = svgRef.current;
      const rect = svg?.getBoundingClientRect();
      const minDim = rect ? Math.max(1, Math.min(rect.width, rect.height)) : 600;
      const nextScale = (vbSize / nextZoom) / minDim;

      const origCenterX = centerPxX + p.origPanX;
      const origCenterY = centerPxY + p.origPanY;
      const dxMid = midX - p.startMidX;
      const dyMid = midY - p.startMidY;

      const nextCenterX = p.anchorSvgX + (origCenterX - p.anchorSvgX) * ratio - dxMid * nextScale;
      const nextCenterY = p.anchorSvgY + (origCenterY - p.anchorSvgY) * ratio - dyMid * nextScale;

      didPanRef.current = true;
      setZoom(nextZoom);
      setPan({
        x: nextCenterX - centerPxX,
        y: nextCenterY - centerPxY,
      });
      return;
    }

    if (!drag) return;

    if (drag.mode === 'pan_canvas') {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const scale = effVbSize / Math.max(1, Math.min(rect.width, rect.height));
      const dxClient = e.clientX - drag.startClientX;
      const dyClient = e.clientY - drag.startClientY;
      if (Math.hypot(dxClient, dyClient) > 3) {
        didPanRef.current = true;
      }
      setPan({
        x: drag.origPanX - dxClient * scale,
        y: drag.origPanY - dyClient * scale,
      });
      return;
    }

    const pos = clientToHouseMeters(e.clientX, e.clientY);

    if (drag.mode === 'move_room') {
      let nx = snap(drag.origX + (pos.x - drag.startX));
      let nz = snap(drag.origZ + (pos.z - drag.startZ));
      const { xs, zs } = getSnapTargets(drag.id);
      const halfW = drag.origW / 2;
      const halfD = drag.origD / 2;
      const snappedLeft = snapEdge(nx - halfW, xs);
      const snappedRight = snapEdge(nx + halfW, xs);
      if (Math.abs(snappedLeft - (nx - halfW)) > 0.001) nx = snap(snappedLeft + halfW);
      else if (Math.abs(snappedRight - (nx + halfW)) > 0.001) nx = snap(snappedRight - halfW);

      const snappedTop = snapEdge(nz - halfD, zs);
      const snappedBottom = snapEdge(nz + halfD, zs);
      if (Math.abs(snappedTop - (nz - halfD)) > 0.001) nz = snap(snappedTop + halfD);
      else if (Math.abs(snappedBottom - (nz + halfD)) > 0.001) nz = snap(snappedBottom - halfD);

      onUpdateLayout((cur) => ({
        ...cur,
        rooms: cur.rooms.map((r) => (r.id === drag.id ? { ...r, x: nx, z: nz } : r)),
      }));
    } else if (drag.mode === 'resize_room') {
      const left = drag.origX - drag.origW / 2;
      const top = drag.origZ - drag.origD / 2;
      const { xs, zs } = getSnapTargets(drag.id);
      const rawRight = snap(left + Math.max(1.0, drag.origW + (pos.x - drag.startX)));
      const rawBottom = snap(top + Math.max(1.0, drag.origD + (pos.z - drag.startZ)));
      const right = snapEdge(rawRight, xs);
      const bottom = snapEdge(rawBottom, zs);
      const newW = Math.max(1.0, snap(right - left));
      const newD = Math.max(1.0, snap(bottom - top));
      onUpdateLayout((cur) => ({
        ...cur,
        rooms: cur.rooms.map((r) =>
          r.id === drag.id
            ? { ...r, width: newW, depth: newD, x: snap(left + newW / 2), z: snap(top + newD / 2) }
            : r
        ),
      }));
    } else if (drag.mode === 'move_door') {
      const nx = snap(pos.x);
      const nz = snap(pos.z);
      onUpdateLayout((cur) => ({
        ...cur,
        doors: (cur.doors ?? []).map((d) =>
          d.id === drag.id
            ? snapDoorToSharedWall({ ...d, x: nx, z: nz }, cur.rooms)
            : d
        ),
      }));
    } else if (drag.mode === 'move_indoor') {
      const nx = snap(pos.x);
      const nz = snap(pos.z);
      onUpdateLayout((cur) => ({
        ...cur,
        activeProposalKind: 'custom',
        indoorUnits: cur.indoorUnits.map((u) => (u.id === drag.id ? { ...u, x: nx, z: nz } : u)),
      }));
    } else if (drag.mode === 'rotate_indoor') {
      const angle = Math.round(((Math.atan2(pos.z - drag.cz, pos.x - drag.cx) * 180) / Math.PI + 360) % 360);
      const snappedAngle = Math.round(angle / 5) * 5;
      onUpdateLayout((cur) => ({
        ...cur,
        activeProposalKind: 'custom',
        indoorUnits: cur.indoorUnits.map((u) =>
          u.id === drag.id ? { ...u, blowAngleDeg: snappedAngle } : u
        ),
      }));
    } else if (drag.mode === 'move_outdoor') {
      const nx = snap(pos.x);
      const nz = snap(pos.z);
      onUpdateLayout((cur) => ({
        ...cur,
        activeProposalKind: 'custom',
        outdoorUnits: cur.outdoorUnits.map((u) => (u.id === drag.id ? { ...u, x: nx, z: nz } : u)),
      }));
    } else if (drag.mode === 'move_zone') {
      const nx = snap(pos.x);
      const nz = snap(pos.z);
      onUpdateLayout((cur) => ({
        ...cur,
        outdoorZones: cur.outdoorZones.map((z) => (z.id === drag.id ? { ...z, x: nx, z: nz } : z)),
      }));
    } else if (drag.mode === 'move_drain') {
      const nx = snap(pos.x);
      const nz = snap(pos.z);
      onUpdateLayout((cur) => ({
        ...cur,
        drains: cur.drains.map((d) => (d.id === drag.id ? { ...d, x: nx, z: nz } : d)),
      }));
    } else if (drag.mode === 'move_vmc') {
      const nx = snap(pos.x);
      const nz = snap(pos.z);
      onUpdateLayout((cur) => ({
        ...cur,
        vmcExtracts: cur.vmcExtracts.map((v) => (v.id === drag.id ? { ...v, x: nx, z: nz } : v)),
      }));
    }
  };

  const roomsOnFloor = layout.rooms.filter((r) => r.floorIndex === floorIndex);
  const sharedWalls = useMemo(
    () => computeSharedWalls(layout.rooms, floorIndex),
    [layout.rooms, floorIndex]
  );
  const doorsOnFloor = (layout.doors ?? []).filter((d) => d.floorIndex === floorIndex);
  const roomLoadMap = useMemo(
    () => new Map(audit.rooms.map((r) => [r.roomId, r])),
    [audit.rooms]
  );
  const iuAuditMap = useMemo(
    () => new Map(audit.indoorAudits.map((a) => [a.unitId, a])),
    [audit.indoorAudits]
  );
  const ouMap = useMemo(
    () => new Map(layout.outdoorUnits.map((o) => [o.id, o])),
    [layout.outdoorUnits]
  );

  const openingsOnFloor = openings2D.filter((o) => o.floorIndex === floorIndex);
  const indoorOnFloor = layout.indoorUnits.filter((u) => u.floorIndex === floorIndex);
  const linkedDrainIdsOnFloor = new Set(
    indoorOnFloor.map((u) => u.drainPointId).filter((id): id is string => Boolean(id))
  );
  const drainsOnFloor = layout.drains.filter(
    (d) => d.floorIndex === floorIndex || linkedDrainIdsOnFloor.has(d.id)
  );
  const drainMap = useMemo(
    () => new Map(layout.drains.map((d) => [d.id, d])),
    [layout.drains]
  );
  const vmcOnFloor = layout.vmcExtracts.filter((v) => v.floorIndex === floorIndex);
  const blueprint = layout.floors[floorIndex]?.blueprint ?? null;

  const selectedIu =
    selected?.kind === 'indoor'
      ? indoorOnFloor.find((u) => u.id === selected.id) ?? null
      : null;
  const selectedIuServedSet = useMemo(
    () => new Set(selectedIu ? getIndoorServedRoomIds(selectedIu) : []),
    [selectedIu]
  );

  const thermalScale = useMemo(
    () =>
      airflowSim
        ? buildDynamicThermalScale(airflowSim.minTempC, airflowSim.maxTempC, airflowSim.setpointC)
        : null,
    [airflowSim]
  );

  // Boussole : quand le plan est aligné 3D, le Nord pointe toujours vers le haut (0°) ;
  // quand le plan est orthogonal droit, la flèche Nord tourne de -orientationDeg !
  const compassNorthDeg = alignWith3DCompass ? 0 : -orientationDeg;

  return (
    <div className="relative w-full h-full bg-slate-950 overflow-hidden select-none">
      {/* Mini boussole de synchronisation 3D en haut à gauche */}
      <div className="absolute top-3 left-3 z-10 bg-slate-900/90 backdrop-blur-md border border-slate-700/80 rounded-xl px-2.5 py-2 flex items-center gap-2 shadow-lg pointer-events-none">
        <svg viewBox="0 0 40 40" className="w-8 h-8">
          <circle cx="20" cy="20" r="18" fill="#0f172a" stroke="#334155" strokeWidth="1.2" />
          <g transform={`rotate(${compassNorthDeg} 20 20)`}>
            <polygon points="20,4 16.5,19 23.5,19" fill="#f43f5e" />
            <polygon points="20,36 16.5,21 23.5,21" fill="#475569" />
            <text x="20" y="13" textAnchor="middle" fill="#fff" fontSize="6.5" fontWeight="bold">
              N
            </text>
          </g>
        </svg>
        <div className="text-[10px] leading-tight">
          <div className="font-semibold text-slate-200">
            {floorIndex === 0 ? 'Plan RDC' : 'Plan R+1'}
          </div>
          <div className="font-mono text-sky-300">
            Orient. 3D : {Math.round(orientationDeg)}°
          </div>
          <div className="text-slate-400">
            {alignWith3DCompass ? 'Nord en haut' : 'Plan droit'}
          </div>
        </div>
      </div>

      {/* Badge Température extérieure bien visible en haut au centre du plan */}
      {toolMode === 'select' && (
        <div
          className={`absolute top-3 left-1/2 -translate-x-1/2 z-10 backdrop-blur-md rounded-xl px-3.5 py-1.5 shadow-lg pointer-events-none border flex items-center gap-2.5 ${
            showAirflowHeatmap && airflowSim
              ? airflowSim.season === 'winter'
                ? 'bg-sky-950/90 border-sky-400/50 text-sky-100'
                : !airflowSim.pacActive
                ? 'bg-rose-950/90 border-rose-400/55 text-rose-100'
                : 'bg-cyan-950/90 border-cyan-400/50 text-cyan-100'
              : 'bg-slate-900/90 border-slate-700/80 text-slate-200'
          }`}
        >
          {showAirflowHeatmap && airflowSim ? (
            <>
              <span className="text-base leading-none">
                {airflowSim.season === 'winter'
                  ? '❄️'
                  : !airflowSim.pacActive
                  ? '🔥'
                  : '☀️'}
              </span>
              <div className="leading-tight">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[10px] uppercase tracking-wider opacity-80 font-semibold">
                    T° extérieure
                  </span>
                  <span className="text-sm font-mono font-bold">
                    {airflowSim.exteriorTempC > 0 ? `+${airflowSim.exteriorTempC.toFixed(0)}` : airflowSim.exteriorTempC.toFixed(0)} °C
                  </span>
                  {!airflowSim.pacActive && (
                    <span className="text-[11px] font-mono text-indigo-200">
                      (nuit {airflowSim.summerNightMinC.toFixed(0)} °C)
                    </span>
                  )}
                </div>
                <div className="text-[10px] font-mono opacity-80">
                  {airflowSim.season === 'winter'
                    ? `Consigne int. ${airflowSim.setpointC} °C · Puiss. PAC ${Math.round(
                        airflowSim.winterColdDeratingFactor * 100
                      )} %`
                    : !airflowSim.pacActive
                    ? `Sans clim · ${
                        airflowSim.heatwaveDuration === 'prolonged' ? 'Canicule 5 j' : 'Pic 4–5 h'
                      } · ${airflowSim.shuttersClosed ? 'Volets fermés' : 'Volets ouverts'}`
                    : `Consigne clim ${airflowSim.setpointC} °C · ${
                        airflowSim.shuttersClosed ? 'Volets fermés' : 'Volets ouverts'
                      }`}
                </div>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2 text-[11px] font-mono">
              <span className="text-slate-400 font-sans uppercase text-[10px] font-semibold">
                T° ext. de calcul :
              </span>
              <span className="text-sky-300 font-bold">
                ❄️ Hiver {scenario.climate.tBase} °C
              </span>
              {summerDesignExtC != null && (
                <>
                  <span className="text-slate-600">·</span>
                  <span className="text-amber-300 font-bold">
                    ☀️ Été +{summerDesignExtC.toFixed(0)} °C
                  </span>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Contrôles de zoom & recentrage en haut à droite */}
      <div className="absolute top-3 right-3 z-20 bg-slate-900/90 backdrop-blur-md border border-slate-700/80 rounded-xl p-1 flex items-center gap-0.5 shadow-lg">
        <button
          type="button"
          onClick={() => zoomByFactor(1 / 1.25)}
          title="Dézoomer"
          className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={resetView}
          title="Réinitialiser le zoom et recentrer le plan (100 %)"
          className="px-2 py-1 rounded-lg text-[11px] font-mono font-semibold text-sky-300 hover:bg-slate-800 transition-colors min-w-[46px] text-center"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() => zoomByFactor(1.25)}
          title="Zoomer"
          className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        {(zoom !== 1 || Math.abs(pan.x) > 1 || Math.abs(pan.y) > 1) && (
          <button
            type="button"
            onClick={resetView}
            title="Recentrer la vue"
            className="p-1.5 rounded-lg text-amber-300 hover:text-amber-200 hover:bg-slate-800 transition-colors ml-0.5 border-l border-slate-700/80"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Légende compacte en bas à gauche */}
      <div className="absolute bottom-3 left-3 z-10 bg-slate-900/85 backdrop-blur-md border border-slate-800 rounded-lg px-2.5 py-1.5 flex flex-wrap items-center gap-3 text-[10px] text-slate-300 pointer-events-none">
        <span className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-sky-400" /> Split / UI
        </span>
        <span className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-orange-400" /> UE extérieure
        </span>
        <span className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" /> Entrée / Extr. VMC
        </span>
        <span className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-cyan-400" /> Évac. condensats
        </span>
        <span className="text-slate-500">· Molette : zoom · Glisser le fond : déplacer la vue</span>
      </div>

      {/* Légende thermomètre simulation 2D dynamique en bas à droite */}
      {showAirflowHeatmap && airflowSim && thermalScale && (
        <div className="absolute bottom-3 right-3 z-10 bg-slate-900/92 backdrop-blur-md border border-slate-700/80 rounded-xl px-3 py-2 text-[10px] text-slate-200 shadow-lg pointer-events-none space-y-1.5 min-w-[235px]">
          <div className="flex items-center justify-between font-semibold gap-2">
            <span>
              {airflowSim.season === 'winter'
                ? '❄️ Température Hiver'
                : !airflowSim.pacActive
                ? '🔥 Été sans clim (pic)'
                : '☀️ Température Été'}
            </span>
            <span className={`font-mono ${!airflowSim.pacActive ? 'text-rose-300' : 'text-sky-300'}`}>
              {!airflowSim.pacActive
                ? `Jour ${airflowSim.exteriorTempC.toFixed(0)}° / Nuit ${airflowSim.summerNightMinC.toFixed(0)}°`
                : `Consigne ${airflowSim.setpointC}°C`}
            </span>
          </div>
          <div className="relative h-2.5 rounded-full w-full">
            <div
              className="h-full rounded-full w-full"
              style={{ background: thermalScale.cssGradient }}
            />
            {thermalScale.setpointPct !== null && (
              <div
                style={{ left: `${thermalScale.setpointPct}%` }}
                className="absolute top-[-2px] bottom-[-2px] w-[2px] bg-white rounded-full shadow-[0_0_5px_rgba(255,255,255,0.95)] -translate-x-1/2"
                title={`Consigne ${airflowSim.setpointC}°C`}
              />
            )}
          </div>
          <div className="flex justify-between font-mono text-[9.5px] text-slate-300">
            <span>{thermalScale.minC.toFixed(1)}°C</span>
            <span className="text-slate-400">
              {thermalScale.setpointPct !== null
                ? `│ ${airflowSim.setpointC}°C`
                : `${thermalScale.midC.toFixed(1)}°C`}
            </span>
            <span>{thermalScale.maxC.toFixed(1)}°C</span>
          </div>
          <div className="text-[9.5px] text-slate-400 border-t border-slate-800 pt-1 flex justify-between font-mono gap-2">
            <span>
              Portes : {airflowSim.doorsOpen ? 'Ouv.' : 'Ferm.'}
              {airflowSim.season === 'winter' && airflowSim.pacActive
                ? ` · PAC ${Math.round(airflowSim.winterColdDeratingFactor * 100)}% (${airflowSim.exteriorTempC}°C)`
                : ''}
              {airflowSim.season === 'summer'
                ? airflowSim.shuttersClosed
                  ? ' · Volets ferm.'
                  : ' · Volets ouv.'
                : ''}
              {!airflowSim.pacActive
                ? airflowSim.heatwaveDuration === 'prolonged'
                  ? ' · 5 j'
                  : ' · 4–5 h'
                : ''}
            </span>
            <span
              className={
                !airflowSim.pacActive
                  ? airflowSim.maxTempC <= 29
                    ? 'text-emerald-300'
                    : airflowSim.maxTempC <= 31
                    ? 'text-amber-300'
                    : 'text-rose-400 font-bold'
                  : airflowSim.maxDeltaC <= 1.6
                  ? 'text-emerald-300'
                  : airflowSim.maxDeltaC <= 3.2
                  ? 'text-amber-300'
                  : 'text-rose-400 font-bold'
              }
            >
              {!airflowSim.pacActive
                ? `Pic ${airflowSim.maxTempC.toFixed(1)}°C`
                : `Δmax ${airflowSim.maxDeltaC.toFixed(1)}°C`}
            </span>
          </div>
        </div>
      )}

      {/* Bandeau outil actif (Baguette magique / Placement porte) */}
      {toolMode !== 'select' && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 bg-sky-500 text-slate-950 font-semibold text-xs px-3.5 py-1.5 rounded-full shadow-xl flex items-center gap-2 pointer-events-none">
          {toolMode === 'magic_room'
            ? '✨ Baguette magique : cliquez à l’intérieur d’une pièce du plan image pour la créer automatiquement'
            : '🚪 Mode Porte : cliquez sur une cloison entre deux pièces pour poser une porte / un passage'}
        </div>
      )}

      <svg
        ref={svgRef}
        viewBox={`${effVbX} ${effVbY} ${effVbSize} ${effVbSize}`}
        className={`w-full h-full touch-none ${
          toolMode !== 'select'
            ? 'cursor-crosshair'
            : drag?.mode === 'pan_canvas'
            ? 'cursor-grabbing'
            : 'cursor-grab'
        }`}
        onPointerDownCapture={(e) => {
          activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (activePointersRef.current.size >= 2) {
            e.stopPropagation();
            // Passage immédiat en geste 2 doigts (pinch-to-zoom + pan) : annule tout drag en cours
            setDrag(null);
            didPanRef.current = true;
          }
          if (activePointersRef.current.size === 2) {
            const pts = Array.from(activePointersRef.current.values());
            const startDist = Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
            const startMidX = (pts[0].x + pts[1].x) / 2;
            const startMidY = (pts[0].y + pts[1].y) / 2;
            let anchorSvgX = centerPxX + pan.x;
            let anchorSvgY = centerPxY + pan.y;
            const svg = svgRef.current;
            const ctm = svg?.getScreenCTM();
            if (svg && ctm) {
              const svgPt = svg.createSVGPoint();
              svgPt.x = startMidX;
              svgPt.y = startMidY;
              const transformed = svgPt.matrixTransform(ctm.inverse());
              anchorSvgX = transformed.x;
              anchorSvgY = transformed.y;
            }
            pinchRef.current = {
              startDist,
              startMidX,
              startMidY,
              anchorSvgX,
              anchorSvgY,
              origZoom: zoom,
              origPanX: pan.x,
              origPanY: pan.y,
            };
          }
        }}
        onPointerDown={(e) => {
          if (activePointersRef.current.size >= 2) return;
          // Clic-glisser sur le fond (ou bouton milieu / Alt+clic) pour déplacer la vue
          if (e.button === 1 || e.altKey || toolMode === 'select') {
            didPanRef.current = false;
            setDrag({
              mode: 'pan_canvas',
              startClientX: e.clientX,
              startClientY: e.clientY,
              origPanX: pan.x,
              origPanY: pan.y,
            });
          }
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => {
          activePointersRef.current.delete(e.pointerId);
          if (activePointersRef.current.size < 2) pinchRef.current = null;
          setDrag(null);
        }}
        onPointerCancel={(e) => {
          activePointersRef.current.delete(e.pointerId);
          if (activePointersRef.current.size < 2) pinchRef.current = null;
          setDrag(null);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') {
            activePointersRef.current.delete(e.pointerId);
            if (activePointersRef.current.size < 2) pinchRef.current = null;
            setDrag(null);
          }
        }}
        onClick={(e) => {
          if (didPanRef.current) {
            didPanRef.current = false;
            return;
          }
          if (toolMode !== 'select' && onCanvasClickPoint) {
            const p = clientToHouseMeters(e.clientX, e.clientY);
            onCanvasClickPoint(snap(p.x), snap(p.z));
            return;
          }
          onSelect(null);
        }}
      >
        <defs>
          <pattern
            id="grid-1m"
            width={PX_PER_M}
            height={PX_PER_M}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${PX_PER_M} 0 L 0 0 0 ${PX_PER_M}`}
              fill="none"
              stroke="#1e293b"
              strokeWidth="0.8"
            />
          </pattern>
          <marker
            id="vmc-arrow"
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#34d399" fillOpacity="0.9" />
          </marker>
          <marker
            id="pac-arrow-winter"
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#fbbf24" fillOpacity="0.95" />
          </marker>
          <marker
            id="pac-arrow-summer"
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#22d3ee" fillOpacity="0.95" />
          </marker>
          <filter id="heatmap-blur" x="-10%" y="-10%" width="120%" height="120%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
          <clipPath id="floor-rooms-clip">
            {roomsOnFloor
              .filter((r) => r.heated)
              .map((r) => (
                <rect
                  key={`clip_${r.id}`}
                  x={(r.x - r.width / 2) * PX_PER_M}
                  y={(r.z - r.depth / 2) * PX_PER_M}
                  width={r.width * PX_PER_M}
                  height={r.depth * PX_PER_M}
                />
              ))}
          </clipPath>
        </defs>

        {/* Grille métrique 1 m */}
        <rect
          x={effVbX - 800}
          y={effVbY - 800}
          width={effVbSize + 1600}
          height={effVbSize + 1600}
          fill="url(#grid-1m)"
        />

        {/* Groupe pivotant selon l'orientation 3D si demandé */}
        <g transform={`rotate(${viewRotationDeg} ${centerPxX} ${centerPxY})`}>
          {/* 1. Fond de plan image importé et recalé */}
          {showBlueprint && blueprint && (
            <g
              transform={`translate(${blueprint.offsetX * PX_PER_M}, ${
                blueprint.offsetZ * PX_PER_M
              }) rotate(${blueprint.rotationDeg}) scale(${blueprint.flipX ? -1 : 1}, 1)`}
              opacity={blueprint.opacity}
              style={{ pointerEvents: 'none' }}
            >
              <image
                href={blueprint.dataUrl}
                x={-(blueprint.widthM * PX_PER_M) / 2}
                y={-(blueprint.widthM * blueprint.aspectRatio * PX_PER_M) / 2}
                width={blueprint.widthM * PX_PER_M}
                height={blueprint.widthM * blueprint.aspectRatio * PX_PER_M}
                preserveAspectRatio="none"
              />
            </g>
          )}

          {/* 2. Enveloppe 3D de l'étage (murs extérieurs + passages ouverts en pointillés) */}
          {volumesOnFloor.map((vol) => {
            const r = getVolumeFootprintRect(vol);
            const x0 = r.x0 * PX_PER_M;
            const x1 = r.x1 * PX_PER_M;
            const z0 = r.z0 * PX_PER_M;
            const z1 = r.z1 * PX_PER_M;

            const edges: Array<{
              slot: 'wall_north' | 'wall_south' | 'wall_east' | 'wall_west';
              x1: number;
              y1: number;
              x2: number;
              y2: number;
            }> = [
              { slot: 'wall_north', x1: x0, y1: z0, x2: x1, y2: z0 },
              { slot: 'wall_south', x1: x0, y1: z1, x2: x1, y2: z1 },
              { slot: 'wall_west', x1: x0, y1: z0, x2: x0, y2: z1 },
              { slot: 'wall_east', x1: x1, y1: z0, x2: x1, y2: z1 },
            ];

            return (
              <g key={vol.id}>
                <rect
                  x={x0}
                  y={z0}
                  width={x1 - x0}
                  height={z1 - z0}
                  fill="#0f172a"
                  fillOpacity={showBlueprint && blueprint ? 0.25 : 0.72}
                />
                {edges.map((ed) => {
                  const b = vol.surfaces[ed.slot]?.boundary;
                  const isOpen = b === 'open_interior';
                  const isParty = b === 'party_wall_heated';
                  return (
                    <line
                      key={ed.slot}
                      x1={ed.x1}
                      y1={ed.y1}
                      x2={ed.x2}
                      y2={ed.y2}
                      stroke={isOpen ? '#38bdf8' : isParty ? '#64748b' : '#cbd5e1'}
                      strokeWidth={isOpen ? 1.5 : 5}
                      strokeDasharray={isOpen ? '6 5' : undefined}
                      strokeLinecap="square"
                    />
                  );
                })}
              </g>
            );
          })}

          {/* 2b. Carte thermique 2D fluide (simulation aéraulique PAC + VMC) */}
          {showAirflowHeatmap && airflowSim && thermalScale && (
            <g
              clipPath="url(#floor-rooms-clip)"
              opacity={0.76}
              style={{ pointerEvents: 'none' }}
            >
              <g filter="url(#heatmap-blur)">
                {(() => {
                  const cells: React.ReactNode[] = [];
                  const stepPx = airflowSim.cellSizeM * PX_PER_M;
                  for (let r = 0; r < airflowSim.rows; r += 1) {
                    const y = (airflowSim.originZ + r * airflowSim.cellSizeM) * PX_PER_M;
                    for (let c = 0; c < airflowSim.cols; c += 1) {
                      const idx = r * airflowSim.cols + c;
                      if (!airflowSim.insideMask[idx]) continue;
                      const t = airflowSim.tempGrid[idx];
                      if (!Number.isFinite(t)) continue;
                      const x = (airflowSim.originX + c * airflowSim.cellSizeM) * PX_PER_M;
                      cells.push(
                        <rect
                          key={idx}
                          x={x - 0.6}
                          y={y - 0.6}
                          width={stepPx + 1.2}
                          height={stepPx + 1.2}
                          fill={thermalScale.colorForTemp(t)}
                        />
                      );
                    }
                  }
                  return cells;
                })()}
              </g>
            </g>
          )}

          {/* 3. Pièces / Zones thermiques (déplaçables et redimensionnables) */}
          {roomsOnFloor.map((room) => {
            const load = roomLoadMap.get(room.id);
            const rx = (room.x - room.width / 2) * PX_PER_M;
            const rz = (room.z - room.depth / 2) * PX_PER_M;
            const rw = room.width * PX_PER_M;
            const rd = room.depth * PX_PER_M;
            const isSel = selected?.kind === 'room' && selected.id === room.id;
            const isCoveredBySelectedIu = selectedIuServedSet.has(room.id);

            let fillHex = ROOM_USAGE_COLORS[room.type] ?? '#64748b';
            if (!room.heated) {
              fillHex = '#334155';
            } else if (load && roomOverlay === 'winter') {
              fillHex = heatDensityFill(load.winterRequiredW / Math.max(1, load.areaM2), 'winter');
            } else if (load && roomOverlay === 'summer') {
              fillHex = heatDensityFill(load.summerRequiredW / Math.max(1, load.areaM2), 'summer');
            }

            return (
              <g
                key={room.id}
                onClick={(e) => {
                  if (toolMode !== 'select') return;
                  e.stopPropagation();
                  onSelect({ kind: 'room', id: room.id });
                }}
                onPointerDown={(e) => {
                  if (toolMode !== 'select') return;
                  e.stopPropagation();
                  onSelect({ kind: 'room', id: room.id });
                  const p = clientToHouseMeters(e.clientX, e.clientY);
                  setDrag({
                    mode: 'move_room',
                    id: room.id,
                    startX: p.x,
                    startZ: p.z,
                    origX: room.x,
                    origZ: room.z,
                    origW: room.width,
                    origD: room.depth,
                  });
                }}
                style={{ cursor: toolMode === 'select' ? 'move' : 'crosshair' }}
              >
                <rect
                  x={rx}
                  y={rz}
                  width={rw}
                  height={rd}
                  fill={fillHex}
                  fillOpacity={
                    showAirflowHeatmap
                      ? isSel
                        ? 0.16
                        : 0.04
                      : isSel
                      ? 0.34
                      : isCoveredBySelectedIu
                      ? 0.28
                      : 0.18
                  }
                  stroke={isSel || isCoveredBySelectedIu ? '#38bdf8' : fillHex}
                  strokeWidth={isSel ? 2.5 : isCoveredBySelectedIu ? 2.2 : 1.2}
                  strokeDasharray={isCoveredBySelectedIu && !isSel ? '5 3' : undefined}
                  strokeOpacity={isSel || isCoveredBySelectedIu ? 1 : 0.7}
                  rx={3}
                />
                {/* Représentation architecturale des marches pour une cage d'escalier */}
                {room.type === 'stairwell' && (() => {
                  const steps = Math.max(5, Math.min(12, Math.round(Math.max(room.width, room.depth) * 3)));
                  const horiz = room.width >= room.depth;
                  return (
                    <g style={{ pointerEvents: 'none' }} opacity={0.55}>
                      {Array.from({ length: steps - 1 }, (_, idx) => {
                        const t = (idx + 1) / steps;
                        return horiz ? (
                          <line
                            key={idx}
                            x1={rx + rw * t}
                            y1={rz + 2}
                            x2={rx + rw * t}
                            y2={rz + rd - 2}
                            stroke="#d8b4fe"
                            strokeWidth="1"
                          />
                        ) : (
                          <line
                            key={idx}
                            x1={rx + 2}
                            y1={rz + rd * t}
                            x2={rx + rw - 2}
                            y2={rz + rd * t}
                            stroke="#d8b4fe"
                            strokeWidth="1"
                          />
                        );
                      })}
                      <line
                        x1={horiz ? rx + 8 : room.x * PX_PER_M}
                        y1={horiz ? room.z * PX_PER_M : rz + rd - 8}
                        x2={horiz ? rx + rw - 8 : room.x * PX_PER_M}
                        y2={horiz ? room.z * PX_PER_M : rz + 8}
                        stroke="#e9d5ff"
                        strokeWidth="1.5"
                        strokeDasharray="3 2"
                      />
                    </g>
                  );
                })()}
                {/* Étiquette pièce + besoins W hiver / été */}
                <text
                  x={room.x * PX_PER_M}
                  y={room.z * PX_PER_M - 6}
                  textAnchor="middle"
                  fill="#f1f5f9"
                  fontSize="11"
                  fontWeight="700"
                  style={{ pointerEvents: 'none' }}
                >
                  {room.name}
                </text>
                {load && room.heated && (
                  <text
                    x={room.x * PX_PER_M}
                    y={room.z * PX_PER_M + 9}
                    textAnchor="middle"
                    fill="#cbd5e1"
                    fontSize="9.5"
                    fontFamily="monospace"
                    style={{ pointerEvents: 'none' }}
                  >
                    {load.areaM2.toFixed(0)}m² · ❄{(load.winterRequiredW / 1000).toFixed(1)}kW · ☀
                    {(load.summerRequiredW / 1000).toFixed(1)}kW
                  </text>
                )}
                {!room.heated && (
                  <text
                    x={room.x * PX_PER_M}
                    y={room.z * PX_PER_M + 9}
                    textAnchor="middle"
                    fill="#94a3b8"
                    fontSize="9"
                    style={{ pointerEvents: 'none' }}
                  >
                    Non chauffée
                  </text>
                )}

                {/* Poignée de redimensionnement (coin bas-droite) */}
                {isSel && (
                  <rect
                    x={rx + rw - 10}
                    y={rz + rd - 10}
                    width={10}
                    height={10}
                    rx={2}
                    fill="#38bdf8"
                    stroke="#0f172a"
                    strokeWidth="1.5"
                    style={{ cursor: 'nwse-resize' }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const p = clientToHouseMeters(e.clientX, e.clientY);
                      setDrag({
                        mode: 'resize_room',
                        id: room.id,
                        startX: p.x,
                        startZ: p.z,
                        origW: room.width,
                        origD: room.depth,
                        origX: room.x,
                        origZ: room.z,
                      });
                    }}
                  />
                )}
              </g>
            );
          })}

          {/* 3b. Cloisons / murs partagés entre pièces adjacentes */}
          {sharedWalls.map((sw) => (
            <line
              key={sw.id}
              x1={sw.x1 * PX_PER_M}
              y1={sw.z1 * PX_PER_M}
              x2={sw.x2 * PX_PER_M}
              y2={sw.z2 * PX_PER_M}
              stroke="#94a3b8"
              strokeWidth="3.2"
              strokeLinecap="round"
              style={{ pointerEvents: 'none' }}
            />
          ))}

          {/* 3c. Portes intérieures & passages ouverts liant les pièces */}
          {doorsOnFloor.map((door) => {
            const dx = door.x * PX_PER_M;
            const dz = door.z * PX_PER_M;
            const halfW = (door.widthM * PX_PER_M) / 2;
            const isSel = selected?.kind === 'door' && selected.id === door.id;
            const isHoriz = door.orientation === 'horizontal';
            const rArc = Math.min(door.widthM * PX_PER_M, 42);
            const isDoorClosed =
              door.kind === 'door' && (door.isClosed != null ? door.isClosed : !doorsOpen);

            return (
              <g
                key={door.id}
                onClick={(e) => {
                  if (toolMode !== 'select') return;
                  e.stopPropagation();
                  onSelect({ kind: 'door', id: door.id });
                }}
                onPointerDown={(e) => {
                  if (toolMode !== 'select') return;
                  e.stopPropagation();
                  onSelect({ kind: 'door', id: door.id });
                  setDrag({ mode: 'move_door', id: door.id });
                }}
                style={{ cursor: toolMode === 'select' ? 'grab' : 'crosshair' }}
              >
                {/* Découpe propre de la cloison sous la porte */}
                <line
                  x1={isHoriz ? dx - halfW : dx}
                  y1={isHoriz ? dz : dz - halfW}
                  x2={isHoriz ? dx + halfW : dx}
                  y2={isHoriz ? dz : dz + halfW}
                  stroke="#0f172a"
                  strokeWidth="6"
                  strokeLinecap="butt"
                />
                {door.kind === 'open_arch' ? (
                  <line
                    x1={isHoriz ? dx - halfW : dx}
                    y1={isHoriz ? dz : dz - halfW}
                    x2={isHoriz ? dx + halfW : dx}
                    y2={isHoriz ? dz : dz + halfW}
                    stroke={isSel ? '#38bdf8' : '#34d399'}
                    strokeWidth={isSel ? 3 : 2}
                    strokeDasharray="4 4"
                  />
                ) : isDoorClosed ? (
                  <g>
                    {/* Porte fermée : battant plaqué rouge fermant le passage */}
                    <line
                      x1={isHoriz ? dx - halfW : dx}
                      y1={isHoriz ? dz : dz - halfW}
                      x2={isHoriz ? dx + halfW : dx}
                      y2={isHoriz ? dz : dz + halfW}
                      stroke={isSel ? '#38bdf8' : '#f43f5e'}
                      strokeWidth={isSel ? 4.5 : 3.8}
                      strokeLinecap="round"
                    />
                    <circle
                      cx={dx}
                      cy={dz}
                      r={4.5}
                      fill="#f43f5e"
                      stroke="#0f172a"
                      strokeWidth="1.2"
                    />
                  </g>
                ) : (
                  <g>
                    {/* Battant + arc d'ouverture classique (porte ouverte) */}
                    {isHoriz ? (
                      <>
                        <line
                          x1={dx - halfW}
                          y1={dz}
                          x2={dx - halfW}
                          y2={dz + rArc}
                          stroke={isSel ? '#38bdf8' : '#fbbf24'}
                          strokeWidth={isSel ? 2.4 : 1.8}
                        />
                        <path
                          d={`M ${dx - halfW} ${dz + rArc} A ${rArc} ${rArc} 0 0 0 ${dx - halfW + rArc} ${dz}`}
                          fill="#fbbf24"
                          fillOpacity={isSel ? 0.18 : 0.08}
                          stroke={isSel ? '#38bdf8' : '#fbbf24'}
                          strokeWidth="1.2"
                          strokeDasharray="3 2"
                        />
                      </>
                    ) : (
                      <>
                        <line
                          x1={dx}
                          y1={dz - halfW}
                          x2={dx + rArc}
                          y2={dz - halfW}
                          stroke={isSel ? '#38bdf8' : '#fbbf24'}
                          strokeWidth={isSel ? 2.4 : 1.8}
                        />
                        <path
                          d={`M ${dx + rArc} ${dz - halfW} A ${rArc} ${rArc} 0 0 1 ${dx} ${dz - halfW + rArc}`}
                          fill="#fbbf24"
                          fillOpacity={isSel ? 0.18 : 0.08}
                          stroke={isSel ? '#38bdf8' : '#fbbf24'}
                          strokeWidth="1.2"
                          strokeDasharray="3 2"
                        />
                      </>
                    )}
                  </g>
                )}
                {/* Zone cliquable confortable */}
                <circle
                  cx={dx}
                  cy={dz}
                  r={Math.max(10, halfW * 0.6)}
                  fill="transparent"
                />
              </g>
            );
          })}

          {/* 4. Fenêtres 3D projetées & Entrées d'air VMC */}
          {openingsOnFloor.map((op) => {
            const ox = op.x * PX_PER_M;
            const oz = op.z * PX_PER_M;
            const halfLen = (op.width * PX_PER_M) / 2;
            const isHoriz = op.orientation === 'horizontal';
            return (
              <g key={op.id} style={{ pointerEvents: 'none' }}>
                <line
                  x1={isHoriz ? ox - halfLen : ox}
                  y1={isHoriz ? oz : oz - halfLen}
                  x2={isHoriz ? ox + halfLen : ox}
                  y2={isHoriz ? oz : oz + halfLen}
                  stroke="#38bdf8"
                  strokeWidth="6.5"
                  strokeLinecap="butt"
                />
                {op.hasAirInlet && (
                  <g>
                    <circle
                      cx={ox}
                      cy={oz}
                      r={6.5}
                      fill="#10b981"
                      stroke="#022c22"
                      strokeWidth="1.5"
                    />
                    <text
                      x={ox}
                      y={oz - 9}
                      textAnchor="middle"
                      fill="#6ee7b7"
                      fontSize="8.5"
                      fontFamily="monospace"
                      fontWeight="700"
                    >
                      {op.airInletMaxM3h}m³/h
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* 5. Flux de balayage VMC respectant murs & portes (lignes de courant courbes) */}
          {showVmcFlow && airflowSim && airflowSim.vmcStreamlines.length > 0 && (
            <g style={{ pointerEvents: 'none' }}>
              {airflowSim.vmcStreamlines.map((sl) => {
                const pathD = pointsToSmoothSvgPath(sl.points, PX_PER_M);
                return (
                  <g key={sl.id}>
                    <path
                      d={pathD}
                      fill="none"
                      stroke="#34d399"
                      strokeOpacity={animateFlows ? 0.35 : showAirflowHeatmap ? 0.85 : 0.65}
                      strokeWidth={showAirflowHeatmap ? 2.1 : 1.9}
                      strokeDasharray={animateFlows ? undefined : '6 4'}
                      strokeLinecap="round"
                      markerEnd="url(#vmc-arrow)"
                    />
                    {animateFlows && (
                      <path
                        d={pathD}
                        fill="none"
                        stroke="#6ee7b7"
                        strokeOpacity="0.95"
                        strokeWidth="2.6"
                        strokeLinecap="round"
                        className="animate-airflow-vmc"
                      />
                    )}
                  </g>
                );
              })}
            </g>
          )}

          {/* 5b. Flux d'air des unités PAC respectant murs & portes (lignes de courant courbes) */}
          {(showAirflowHeatmap || animateFlows) && airflowSim && airflowSim.pacStreamlines.length > 0 && (
            <g style={{ pointerEvents: 'none' }}>
              {airflowSim.pacStreamlines.map((sl) => {
                const pathD = pointsToSmoothSvgPath(sl.points, PX_PER_M);
                const baseColor = airflowSim.season === 'winter' ? '#fbbf24' : '#22d3ee';
                const pulseColor = airflowSim.season === 'winter' ? '#fef08a' : '#a5f3fc';
                return (
                  <g key={sl.id}>
                    <path
                      d={pathD}
                      fill="none"
                      stroke={baseColor}
                      strokeOpacity={animateFlows ? 0.38 : 0.88}
                      strokeWidth="2.0"
                      strokeLinecap="round"
                      markerEnd={
                        airflowSim.season === 'winter'
                          ? 'url(#pac-arrow-winter)'
                          : 'url(#pac-arrow-summer)'
                      }
                    />
                    {animateFlows && (
                      <path
                        d={pathD}
                        fill="none"
                        stroke={pulseColor}
                        strokeOpacity="0.95"
                        strokeWidth="2.8"
                        strokeLinecap="round"
                        className="animate-airflow-pac"
                      />
                    )}
                  </g>
                );
              })}
            </g>
          )}

          {/* 5c. Pastilles de température simulée par pièce + marqueur du recoin critique (y compris sans clim / sans UI sur l'étage) */}
          {showAirflowHeatmap && airflowSim && (
            <g style={{ pointerEvents: 'none' }}>
              {airflowSim.roomStats.map((st) => {
                const rm = roomsOnFloor.find((r) => r.id === st.roomId);
                if (!rm) return null;
                const badgeColor =
                  st.status === 'good'
                    ? '#10b981'
                    : st.status === 'marginal'
                    ? '#f59e0b'
                    : '#f43f5e';
                return (
                  <g key={`temp_badge_${st.roomId}`}>
                    <rect
                      x={rm.x * PX_PER_M - 38}
                      y={rm.z * PX_PER_M + 16}
                      width={76}
                      height={16}
                      rx={4}
                      fill="#020617"
                      fillOpacity="0.86"
                      stroke={badgeColor}
                      strokeWidth="1.2"
                    />
                    <text
                      x={rm.x * PX_PER_M}
                      y={rm.z * PX_PER_M + 27}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="8.5"
                      fontFamily="monospace"
                      fontWeight="700"
                    >
                      {st.avgTempC.toFixed(1)}° ({airflowSim.season === 'winter' ? 'min' : 'max'}{' '}
                      {st.worstTempC.toFixed(1)}°)
                    </text>
                  </g>
                );
              })}

              {airflowSim.worstFloorPoint && (
                <g>
                  <circle
                    cx={airflowSim.worstFloorPoint.x * PX_PER_M}
                    cy={airflowSim.worstFloorPoint.z * PX_PER_M}
                    r={9}
                    fill={airflowSim.season === 'winter' ? '#1d4ed8' : '#e11d48'}
                    fillOpacity="0.35"
                    stroke="#fff"
                    strokeWidth="1.6"
                  />
                  <circle
                    cx={airflowSim.worstFloorPoint.x * PX_PER_M}
                    cy={airflowSim.worstFloorPoint.z * PX_PER_M}
                    r={3.5}
                    fill="#fff"
                  />
                  <rect
                    x={airflowSim.worstFloorPoint.x * PX_PER_M - 44}
                    y={airflowSim.worstFloorPoint.z * PX_PER_M - 26}
                    width={88}
                    height={15}
                    rx={4}
                    fill={airflowSim.season === 'winter' ? '#1e3a8a' : '#881337'}
                    stroke="#fff"
                    strokeWidth="0.9"
                  />
                  <text
                    x={airflowSim.worstFloorPoint.x * PX_PER_M}
                    y={airflowSim.worstFloorPoint.z * PX_PER_M - 15.5}
                    textAnchor="middle"
                    fill="#fff"
                    fontSize="8"
                    fontFamily="monospace"
                    fontWeight="700"
                  >
                    {airflowSim.season === 'winter' ? '❄ Point froid' : '🔥 Point chaud'}{' '}
                    {airflowSim.worstFloorPoint.tempC.toFixed(1)}°C
                  </text>
                </g>
              )}
            </g>
          )}

          {/* 6. Zones autorisées d'Unités Extérieures (y compris toits plats) */}
          {layout.outdoorZones.map((zone) => {
            const isSameFloor =
              zone.floorIndex === floorIndex ||
              zone.mount === 'flat_roof_ext' ||
              zone.mount === 'flat_roof_main';
            if (!isSameFloor) return null;
            const zx = zone.x * PX_PER_M;
            const zz = zone.z * PX_PER_M;
            const isSel = selected?.kind === 'zone' && selected.id === zone.id;
            const isRoof = zone.mount === 'flat_roof_ext' || zone.mount === 'flat_roof_main';

            return (
              <g
                key={zone.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect({ kind: 'zone', id: zone.id });
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onSelect({ kind: 'zone', id: zone.id });
                  setDrag({ mode: 'move_zone', id: zone.id });
                }}
                style={{ cursor: 'grab' }}
                opacity={zone.enabled ? 1 : 0.4}
              >
                <rect
                  x={zx - 28}
                  y={zz - 16}
                  width={56}
                  height={32}
                  rx={5}
                  fill={isRoof ? '#f59e0b' : '#fb923c'}
                  fillOpacity={0.12}
                  stroke={isSel ? '#38bdf8' : isRoof ? '#fbbf24' : '#fb923c'}
                  strokeWidth={isSel ? 2 : 1.3}
                  strokeDasharray="4 3"
                />
                <text
                  x={zx}
                  y={zz - 20}
                  textAnchor="middle"
                  fill={isRoof ? '#fcd34d' : '#fdba74'}
                  fontSize="8.5"
                  fontWeight="600"
                  style={{ pointerEvents: 'none' }}
                >
                  {zone.name} (+{zone.elevationM.toFixed(1)}m)
                </text>
              </g>
            );
          })}

          {/* 7. Liaisons frigorifiques UE <-> UI (trajet orthogonal réaliste) */}
          {showPipes &&
            indoorOnFloor.map((iu) => {
              const ou = ouMap.get(iu.outdoorUnitId);
              if (!ou) return null;
              const iuAudit = iuAuditMap.get(iu.id);
              const pipeLen = iuAudit?.pipeLengthM ?? 0;
              const isWarn = pipeLen > 15;
              const isCrit = pipeLen > 25;
              const x1 = iu.x * PX_PER_M;
              const y1 = iu.z * PX_PER_M;
              const x2 = ou.x * PX_PER_M;
              const y2 = ou.z * PX_PER_M;
              const midX = x2;
              const midY = y1;
              return (
                <g key={`pipe_${iu.id}`} style={{ pointerEvents: 'none' }}>
                  <polyline
                    points={`${x1},${y1} ${midX},${midY} ${x2},${y2}`}
                    fill="none"
                    stroke={isCrit ? '#ef4444' : isWarn ? '#f59e0b' : '#38bdf8'}
                    strokeWidth="2"
                    strokeOpacity="0.65"
                    strokeDasharray={ou.floorIndex !== iu.floorIndex ? '6 3' : undefined}
                  />
                  <rect
                    x={(x1 + midX) / 2 - 18}
                    y={(y1 + midY) / 2 - 7}
                    width={36}
                    height={14}
                    rx={3}
                    fill="#020617"
                    fillOpacity="0.85"
                    stroke={isCrit ? '#ef4444' : isWarn ? '#f59e0b' : '#0284c7'}
                    strokeWidth="0.8"
                  />
                  <text
                    x={(x1 + midX) / 2}
                    y={(y1 + midY) / 2 + 3}
                    textAnchor="middle"
                    fill="#e2e8f0"
                    fontSize="8"
                    fontFamily="monospace"
                  >
                    {pipeLen.toFixed(1)}m
                  </text>
                </g>
              );
            })}

          {/* 7b. Liaisons condensats explicitement attribuées (UI -> évacuation) */}
          {indoorOnFloor.map((iu) => {
            if (!iu.drainPointId) return null;
            const d = drainMap.get(iu.drainPointId);
            if (!d) return null;
            const isHighlighted =
              (selected?.kind === 'indoor' && selected.id === iu.id) ||
              (selected?.kind === 'drain' && selected.id === d.id);
            const x1 = iu.x * PX_PER_M;
            const y1 = iu.z * PX_PER_M;
            const x2 = d.x * PX_PER_M;
            const y2 = d.z * PX_PER_M;
            const distM = Math.hypot(iu.x - d.x, iu.z - d.z);
            return (
              <g key={`cond_${iu.id}`} style={{ pointerEvents: 'none' }}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="#22d3ee"
                  strokeWidth={isHighlighted ? 2.2 : 1.5}
                  strokeOpacity={isHighlighted ? 0.9 : 0.55}
                  strokeDasharray="3 3"
                />
                {isHighlighted && (
                  <text
                    x={(x1 + x2) / 2}
                    y={(y1 + y2) / 2 - 4}
                    textAnchor="middle"
                    fill="#67e8f9"
                    fontSize="8"
                    fontFamily="monospace"
                    fontWeight="700"
                  >
                    💧{distM.toFixed(1)}m
                  </text>
                )}
              </g>
            );
          })}

          {/* 8. Évacuations condensats (drains) */}
          {drainsOnFloor.map((d) => {
            const dx = d.x * PX_PER_M;
            const dz = d.z * PX_PER_M;
            const isSel = selected?.kind === 'drain' && selected.id === d.id;
            return (
              <g
                key={d.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect({ kind: 'drain', id: d.id });
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onSelect({ kind: 'drain', id: d.id });
                  setDrag({ mode: 'move_drain', id: d.id });
                }}
                style={{ cursor: 'grab' }}
              >
                <circle
                  cx={dx}
                  cy={dz}
                  r={8}
                  fill="#06b6d4"
                  fillOpacity="0.28"
                  stroke={isSel ? '#fff' : '#22d3ee'}
                  strokeWidth={isSel ? 2.2 : 1.5}
                />
                <text
                  x={dx}
                  y={dz + 3}
                  textAnchor="middle"
                  fill="#cffafe"
                  fontSize="9"
                  fontWeight="bold"
                  style={{ pointerEvents: 'none' }}
                >
                  💧
                </text>
                <text
                  x={dx}
                  y={dz + 18}
                  textAnchor="middle"
                  fill="#67e8f9"
                  fontSize="8"
                  style={{ pointerEvents: 'none' }}
                >
                  {d.name}
                </text>
              </g>
            );
          })}

          {/* 9. Bouches d'extraction VMC */}
          {vmcOnFloor.map((v) => {
            const vx = v.x * PX_PER_M;
            const vz = v.z * PX_PER_M;
            const isSel = selected?.kind === 'vmc' && selected.id === v.id;
            return (
              <g
                key={v.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect({ kind: 'vmc', id: v.id });
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onSelect({ kind: 'vmc', id: v.id });
                  setDrag({ mode: 'move_vmc', id: v.id });
                }}
                style={{ cursor: 'grab' }}
              >
                <circle
                  cx={vx}
                  cy={vz}
                  r={8.5}
                  fill="#10b981"
                  fillOpacity="0.25"
                  stroke={isSel ? '#fff' : '#34d399'}
                  strokeWidth={isSel ? 2.2 : 1.6}
                />
                <circle cx={vx} cy={vz} r={3} fill="#34d399" />
                <text
                  x={vx}
                  y={vz + 18}
                  textAnchor="middle"
                  fill="#6ee7b7"
                  fontSize="8"
                  style={{ pointerEvents: 'none' }}
                >
                  {v.name}
                </text>
              </g>
            );
          })}

          {/* 10. Unités Extérieures (UE) placées */}
          {layout.outdoorUnits.map((ou) => {
            const ox = ou.x * PX_PER_M;
            const oz = ou.z * PX_PER_M;
            const isSel = selected?.kind === 'outdoor' && selected.id === ou.id;
            const isOtherFloor = ou.floorIndex !== floorIndex;

            return (
              <g
                key={ou.id}
                opacity={isOtherFloor ? 0.55 : 1}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect({ kind: 'outdoor', id: ou.id });
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onSelect({ kind: 'outdoor', id: ou.id });
                  setDrag({ mode: 'move_outdoor', id: ou.id });
                }}
                style={{ cursor: 'grab' }}
              >
                <rect
                  x={ox - 20}
                  y={oz - 12}
                  width={40}
                  height={24}
                  rx={4}
                  fill="#ea580c"
                  stroke={isSel ? '#fff' : '#fed7aa'}
                  strokeWidth={isSel ? 2.4 : 1.4}
                />
                <circle cx={ox - 8} cy={oz} r={6} fill="#9a3412" stroke="#fed7aa" strokeWidth="1" />
                <text
                  x={ox + 7}
                  y={oz + 3}
                  textAnchor="middle"
                  fill="#fff"
                  fontSize="8.5"
                  fontFamily="monospace"
                  fontWeight="700"
                  style={{ pointerEvents: 'none' }}
                >
                  {getOutdoorEffectiveHeatKW(ou).toFixed(
                    clampPowerLimitPct(ou.powerLimitPct) < 100 ? 1 : 0
                  )}
                  kW
                </text>
                <text
                  x={ox}
                  y={oz + 22}
                  textAnchor="middle"
                  fill="#fdba74"
                  fontSize="8.5"
                  fontWeight="600"
                  style={{ pointerEvents: 'none' }}
                >
                  {ou.name}
                  {clampPowerLimitPct(ou.powerLimitPct) < 100
                    ? ` (${clampPowerLimitPct(ou.powerLimitPct)}%)`
                    : ''}
                </text>
                <text
                  x={ox}
                  y={oz - 16}
                  textAnchor="middle"
                  fill="#fef08a"
                  fontSize="7.8"
                  fontFamily="monospace"
                  fontWeight="700"
                  style={{ pointerEvents: 'none' }}
                >
                  {MOUNT_SHORT_BADGE[ou.mount] ?? ou.mount} (+{ou.elevationM.toFixed(1)}m)
                </text>
              </g>
            );
          })}

          {/* 11. Unités Intérieures (UI : Mural, Console, Gainable) + Cône de soufflage */}
          {indoorOnFloor.map((iu) => {
            const ix = iu.x * PX_PER_M;
            const iz = iu.z * PX_PER_M;
            const isSel = selected?.kind === 'indoor' && selected.id === iu.id;
            const auditRes = iuAuditMap.get(iu.id);
            const hasCrit = auditRes?.alerts.some((a) => a.severity === 'critical');
            const hasWarn = auditRes?.alerts.some((a) => a.severity === 'warning');

            const angleRad = (iu.blowAngleDeg * Math.PI) / 180;
            const throwPx = iu.throwM * PX_PER_M;
            const spreadRad = (28 * Math.PI) / 180;

            const tipX = ix + Math.cos(angleRad) * throwPx;
            const tipY = iz + Math.sin(angleRad) * throwPx;
            const leftX = ix + Math.cos(angleRad - spreadRad) * throwPx;
            const leftY = iz + Math.sin(angleRad - spreadRad) * throwPx;
            const rightX = ix + Math.cos(angleRad + spreadRad) * throwPx;
            const rightY = iz + Math.sin(angleRad + spreadRad) * throwPx;

            const unitFill = hasCrit ? '#ef4444' : hasWarn ? '#f59e0b' : '#0284c7';

            return (
              <g
                key={iu.id}
                opacity={showAirflowHeatmap && airflowSim && !airflowSim.pacActive ? 0.38 : 1}
              >
                {/* Cône de soufflage (ou diffusion circulaire pour gainable) */}
                {showCones && iu.type === 'ducted' && (
                  <circle
                    cx={ix}
                    cy={iz}
                    r={throwPx * 0.45}
                    fill="#38bdf8"
                    fillOpacity="0.16"
                    stroke="#38bdf8"
                    strokeOpacity="0.45"
                    strokeDasharray="4 3"
                    style={{ pointerEvents: 'none' }}
                  />
                )}
                {showCones && iu.type !== 'ducted' && (
                  <polygon
                    points={`${ix},${iz} ${leftX},${leftY} ${rightX},${rightY}`}
                    fill={roomOverlay === 'summer' ? '#22d3ee' : '#38bdf8'}
                    fillOpacity={isSel ? 0.28 : 0.16}
                    stroke={roomOverlay === 'summer' ? '#22d3ee' : '#38bdf8'}
                    strokeOpacity="0.5"
                    strokeWidth="1"
                    style={{ pointerEvents: 'none' }}
                  />
                )}

                {/* Corps de l'unité intérieure */}
                <g
                  transform={`translate(${ix}, ${iz}) rotate(${iu.blowAngleDeg - 90})`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect({ kind: 'indoor', id: iu.id });
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onSelect({ kind: 'indoor', id: iu.id });
                    setDrag({ mode: 'move_indoor', id: iu.id });
                  }}
                  style={{ cursor: 'grab' }}
                >
                  {iu.type === 'ducted' ? (
                    <rect
                      x={-14}
                      y={-14}
                      width={28}
                      height={28}
                      rx={5}
                      fill={unitFill}
                      stroke={isSel ? '#fff' : '#bae6fd'}
                      strokeWidth={isSel ? 2.4 : 1.4}
                    />
                  ) : (
                    <rect
                      x={-20}
                      y={-7}
                      width={40}
                      height={14}
                      rx={3}
                      fill={unitFill}
                      stroke={isSel ? '#fff' : '#bae6fd'}
                      strokeWidth={isSel ? 2.4 : 1.4}
                    />
                  )}
                </g>

                {/* Liaisons visuelles vers les pièces secondaires si cette UI multi-pièces est sélectionnée */}
                {isSel &&
                  getIndoorServedRoomIds(iu)
                    .filter((rid) => rid !== iu.roomId)
                    .map((rid) => {
                      const targetRoom = roomsOnFloor.find((rm) => rm.id === rid);
                      if (!targetRoom) return null;
                      return (
                        <line
                          key={`serve_${iu.id}_${rid}`}
                          x1={ix}
                          y1={iz}
                          x2={targetRoom.x * PX_PER_M}
                          y2={targetRoom.z * PX_PER_M}
                          stroke="#38bdf8"
                          strokeWidth="1.8"
                          strokeOpacity="0.7"
                          strokeDasharray="4 4"
                          style={{ pointerEvents: 'none' }}
                        />
                      );
                    })}

                {/* Étiquette calibre UI */}
                <text
                  x={ix}
                  y={iz - 12}
                  textAnchor="middle"
                  fill="#f8fafc"
                  fontSize="9"
                  fontFamily="monospace"
                  fontWeight="700"
                  style={{ pointerEvents: 'none' }}
                >
                  {iu.type === 'ducted' ? 'Gain.' : iu.type === 'console' ? 'Cons.' : 'Split'}{' '}
                  {getIndoorEffectiveKW(
                    iu,
                    layout.outdoorUnits.find((o) => o.id === iu.outdoorUnitId)
                  ).toFixed(1)}
                  kW
                  {clampPowerLimitPct(iu.powerLimitPct) < 100
                    ? `·${clampPowerLimitPct(iu.powerLimitPct)}%`
                    : ''}
                  {getIndoorServedRoomIds(iu).length > 1
                    ? ` (${getIndoorServedRoomIds(iu).length}p)`
                    : ''}
                </text>

                {/* Poignée de rotation du cône de soufflage quand l'UI est sélectionnée */}
                {isSel && iu.type !== 'ducted' && (
                  <g>
                    <line
                      x1={ix}
                      y1={iz}
                      x2={tipX}
                      y2={tipY}
                      stroke="#7dd3fc"
                      strokeWidth="1.2"
                      strokeDasharray="3 2"
                      style={{ pointerEvents: 'none' }}
                    />
                    <circle
                      cx={tipX}
                      cy={tipY}
                      r={6.5}
                      fill="#38bdf8"
                      stroke="#0f172a"
                      strokeWidth="1.5"
                      style={{ cursor: 'crosshair' }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setDrag({ mode: 'rotate_indoor', id: iu.id, cx: iu.x, cz: iu.z });
                      }}
                    />
                  </g>
                )}
              </g>
            );
          })}

          {/* 12. Badge Effet Cheminée 2,5D (RDC ↔ R+1) sur la cage d'escalier */}
          {showAirflowHeatmap &&
            airflowSim?.stackEffect?.enabled &&
            (() => {
              const se = airflowSim.stackEffect!;
              const sx = se.stairwellX * PX_PER_M;
              const sz = se.stairwellZ * PX_PER_M + 18;
              const flux = se.heatTransferRdcToR1W;
              // Flux local vu de l'étage affiché : -flux au RDC, +flux au R+1
              const localW = floorIndex === 0 ? -flux : flux;
              const absW = Math.abs(localW);
              const isWarmUp = se.regime === 'buoyancy_up' && flux > 15;
              const isStrat = se.regime === 'stratified';
              const arrow = flux >= 0 ? '↑' : '↓';
              const sign = localW >= 0 ? '+' : '−';
              const targetLbl = floorIndex === 0 ? 'R+1' : 'RDC';
              const label =
                absW < 10
                  ? `≈ 0 W (${targetLbl})`
                  : `${arrow} ${sign}${absW} W ${floorIndex === 0 ? '→' : '←'} ${targetLbl}`;
              const bgFill = isWarmUp
                ? '#7c2d12'
                : isStrat
                ? '#1e293b'
                : '#0c4a6e';
              const strokeCol = isWarmUp
                ? '#fb923c'
                : isStrat
                ? '#94a3b8'
                : '#38bdf8';
              const textCol = isWarmUp ? '#ffedd5' : '#e2e8f0';
              return (
                <g style={{ pointerEvents: 'none' }}>
                  <rect
                    x={sx - 48}
                    y={sz - 9}
                    width={96}
                    height={18}
                    rx={9}
                    fill={bgFill}
                    fillOpacity={0.92}
                    stroke={strokeCol}
                    strokeWidth={1.2}
                  />
                  <text
                    x={sx}
                    y={sz + 3}
                    textAnchor="middle"
                    fill={textCol}
                    fontSize="8.5"
                    fontFamily="monospace"
                    fontWeight="700"
                  >
                    {label}
                  </text>
                </g>
              );
            })()}
        </g>
      </svg>
    </div>
  );
};
