import {
  AirtightnessClass,
  BoundaryType,
  HouseScenario,
  MaterialDef,
  OpeningType,
  RoofType,
  ScenarioThermalReport,
  SurfaceResult,
  VentilationType,
} from '../types/thermal';
import type { CeilingAccessType, FloorIndex, RoomUsageType } from '../types/pacLayout';
import { buildDefaultPacLayout } from '../data/defaultPacLayout';
import { getVolumesForFloor, getVolumeFootprintRect, projectOpeningsTo2D } from './pacLayoutEngine';
import { computeVolumeGeometry, getCompassSector } from './geometry';
import { getFrameById, getGlazingById, getMaterialById } from './materials';
import { DEFAULT_MONTHLY_PV_OPTIONS } from './monthlyEnergyPv';
import {
  buildHouse3DModel,
  Captured3DView,
  captureHouse3DViews,
  House3DModelData,
  Opening3DRef,
  renderSurfaceHighlightSvg,
} from './contractorDossier3d';

function fmt(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return '—';
  return n.toFixed(digits).replace('.', ',');
}

function fmtInt(n: number): string {
  if (!Number.isFinite(n)) return '—';
  return Math.round(n).toLocaleString('fr-FR');
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const VENT_LABELS: Record<VentilationType, string> = {
  natural: 'Ventilation naturelle (grilles / fenêtres)',
  vmc_sf_auto: 'VMC Simple Flux autoréglable',
  vmc_sf_hygro_a: 'VMC Simple Flux hygroréglable A',
  vmc_sf_hygro_b: 'VMC Simple Flux hygroréglable B',
  vmc_df: 'VMC Double Flux (avec récupérateur)',
};

const AIRTIGHT_LABELS: Record<AirtightnessClass, string> = {
  poor: 'Ancienne non étanche (courants d’air)',
  average: 'Moyenne (rénovation partielle)',
  good: 'Bonne (rénovation soignée)',
  rt2012: 'Très bonne (RT2012 / RE2020)',
  passive: 'Excellente (Maison Passive)',
};

const BOUNDARY_LABELS: Record<BoundaryType, string> = {
  exterior: 'Extérieur (air libre)',
  open_interior: 'Ouvert sur volume chauffé',
  party_wall_heated: 'Mur mitoyen chauffé',
  garage: 'Local non chauffé (garage)',
  unheated_attic: 'Combles perdus non chauffés',
  basement: 'Sous-sol non chauffé',
  crawlspace: 'Vide sanitaire',
  ground_slab: 'Sol / Terre-plein',
  veranda: 'Véranda / Espace tampon',
  custom: 'Contact personnalisé',
};

const ROOF_TYPE_LABELS: Record<RoofType, string> = {
  flat: 'Toit plat / Terrasse',
  gable: 'Toit 2 pans (pignons)',
  hip: 'Toit 4 pans (croupes)',
  shed: 'Toit monopente (appentis)',
};

const OPENING_TYPE_LABELS: Record<OpeningType, string> = {
  window: 'Fenêtre',
  french_door: 'Porte-fenêtre',
  sliding_door: 'Baie coulissante',
  fixed_bay: 'Baie vitrée fixe',
  door: 'Porte extérieure pleine',
  roof_window: 'Fenêtre de toit (Velux)',
};

const ROOM_USAGE_LABELS: Record<RoomUsageType, string> = {
  living: 'Séjour / Salon',
  bedroom: 'Chambre',
  office: 'Bureau',
  kitchen: 'Cuisine',
  bathroom: 'Salle de bain / Eau',
  hallway: 'Couloir / Entrée',
  stairwell: 'Cage d’escalier',
};

const CEILING_ACCESS_LABELS: Record<CeilingAccessType, string> = {
  none: 'Aucun (plafond plein / inaccessible)',
  false_ceiling: 'Faux-plafond technique démontable / plénum',
  attic: 'Combles accessibles (passage gaines / liaisons aisé)',
};

const ROOM_FILL_COLORS: Record<RoomUsageType, string> = {
  living: '#fef3c7',
  bedroom: '#dbeafe',
  office: '#e0e7ff',
  kitchen: '#ffedd5',
  bathroom: '#cffafe',
  hallway: '#f1f5f9',
  stairwell: '#ede9fe',
};

/**
 * Génère le schéma graphique SVG de la coupe multicouche d'une paroi (Intérieur -> Extérieur).
 */
export function renderWallSectionSvg(
  surf: SurfaceResult,
  width = 390,
  height = 148
): string {
  const layers = surf.layers;
  const padL = 42;
  const padR = 44;
  const drawW = width - padL - padR;
  const barTop = 26;
  const barH = 74;

  const extLabel =
    surf.boundary === 'ground_slab'
      ? 'SOL'
      : surf.boundary === 'crawlspace'
      ? 'VS'
      : surf.boundary === 'basement'
      ? 'S-SOL'
      : surf.boundary === 'garage'
      ? 'GARAGE'
      : surf.boundary === 'unheated_attic'
      ? 'COMBLES'
      : 'EXT';

  if (layers.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="display:block;background:#f8fafc;border-radius:8px;border:1px solid #cbd5e1;">
      <text x="${width / 2}" y="${height / 2}" text-anchor="middle" fill="#64748b" font-size="11" font-family="system-ui, sans-serif">Aucune couche renseignée</text>
    </svg>`;
  }

  // Largeurs proportionnelles avec largeur minimale lisible (22 px) pour les couches fines (BA13, enduit…)
  const totalMm = Math.max(1, layers.reduce((s, l) => s + l.thicknessMm, 0));
  const minW = Math.min(24, drawW / Math.max(1, layers.length) * 0.72);
  const rawWidths = layers.map((l) => Math.max(minW, (l.thicknessMm / totalMm) * drawW));
  const sumRaw = rawWidths.reduce((s, w) => s + w, 0);
  const widths = rawWidths.map((w) => (w / sumRaw) * drawW);

  const patternId = `insulHatch_${surf.volumeId.replace(/[^a-zA-Z0-9]/g, '')}_${surf.slot}`;

  let xCursor = padL;
  const rects: string[] = [];
  const callouts: string[] = [];

  layers.forEach((layer, idx) => {
    const w = widths[idx];
    const cx = xCursor + w / 2;
    const fill = layer.color || '#cbd5e1';
    const isInsul = layer.lambdaEffective > 0 && layer.lambdaEffective <= 0.08;

    rects.push(
      `<rect x="${xCursor.toFixed(1)}" y="${barTop}" width="${w.toFixed(1)}" height="${barH}" fill="${escHtml(
        fill
      )}" stroke="#1e293b" stroke-width="0.9" />`
    );

    // Motif discret en diagonales pour repérer visuellement les couches isolantes
    if (isInsul && w >= 12) {
      rects.push(
        `<rect x="${xCursor.toFixed(1)}" y="${barTop}" width="${w.toFixed(1)}" height="${barH}" fill="url(#${patternId})" opacity="0.35" />`
      );
    }

    // Numéro de couche dans la barre
    const numY = barTop + barH / 2 + 4;
    rects.push(
      `<circle cx="${cx.toFixed(1)}" cy="${(numY - 3.5).toFixed(1)}" r="8.5" fill="#ffffff" fill-opacity="0.9" stroke="#0f172a" stroke-width="0.9" />` +
        `<text x="${cx.toFixed(1)}" y="${(numY).toFixed(1)}" text-anchor="middle" fill="#0f172a" font-size="9" font-weight="800" font-family="system-ui, sans-serif">${
          idx + 1
        }</text>`
    );

    // Cote d'épaisseur sous la barre (en quinconce si couches étroites)
    const tickY = barTop + barH + (idx % 2 === 0 ? 15 : 28);
    callouts.push(
      `<line x1="${cx.toFixed(1)}" y1="${barTop + barH}" x2="${cx.toFixed(1)}" y2="${
        tickY - 9
      }" stroke="#64748b" stroke-width="0.7" stroke-dasharray="2,1.5" />` +
        `<text x="${cx.toFixed(1)}" y="${tickY}" text-anchor="middle" fill="#0f172a" font-size="8.5" font-weight="700" font-family="system-ui, sans-serif">${Math.round(
          layer.thicknessMm
        )} mm</text>`
    );

    xCursor += w;
  });

  // Flèche épaisseur totale en haut
  const topDimY = 14;
  const totalDim = `
    <line x1="${padL}" y1="${topDimY}" x2="${padL + drawW}" y2="${topDimY}" stroke="#334155" stroke-width="1" />
    <line x1="${padL}" y1="${topDimY - 4}" x2="${padL}" y2="${topDimY + 4}" stroke="#334155" stroke-width="1" />
    <line x1="${padL + drawW}" y1="${topDimY - 4}" x2="${padL + drawW}" y2="${topDimY + 4}" stroke="#334155" stroke-width="1" />
    <rect x="${(width / 2 - 58).toFixed(1)}" y="5" width="116" height="16" rx="4" fill="#f8fafc" />
    <text x="${(width / 2).toFixed(1)}" y="16.5" text-anchor="middle" fill="#0f172a" font-size="9.5" font-weight="800" font-family="system-ui, sans-serif">${
      layers.length
    } couche${layers.length > 1 ? 's' : ''} · ${Math.round(surf.totalThicknessMm)} mm</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="display:block;width:100%;height:auto;background:#f8fafc;border-radius:8px;border:1px solid #cbd5e1;">
    <defs>
      <pattern id="${patternId}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <line x1="0" y1="0" x2="0" y2="8" stroke="#0f172a" stroke-width="1.2" />
      </pattern>
    </defs>
    ${totalDim}
    <!-- Côté Intérieur -->
    <rect x="6" y="${barTop}" width="30" height="${barH}" rx="4" fill="#e0f2fe" stroke="#7dd3fc" stroke-width="0.8" />
    <text x="21" y="${barTop + barH / 2 + 3}" text-anchor="middle" fill="#0369a1" font-size="8.5" font-weight="800" font-family="system-ui, sans-serif">INT</text>
    <!-- Couches -->
    ${rects.join('')}
    <!-- Côté Extérieur / Contact -->
    <rect x="${padL + drawW + 6}" y="${barTop}" width="32" height="${barH}" rx="4" fill="#ffedd5" stroke="#fdba74" stroke-width="0.8" />
    <text x="${padL + drawW + 22}" y="${barTop + barH / 2 + 3}" text-anchor="middle" fill="#c2410c" font-size="${
      extLabel.length > 5 ? '6.5' : '8'
    }" font-weight="800" font-family="system-ui, sans-serif">${extLabel}</text>
    ${callouts.join('')}
  </svg>`;
}

/**
 * Génère le plan 2D vectoriel SVG d'un étage, VIERGE d'unités PAC (pièces, surfaces, cotes, portes, VMC, boussole).
 */
export function renderBlankFloorPlanSvg(
  scenario: HouseScenario,
  report: ScenarioThermalReport,
  pacLayout: NonNullable<HouseScenario['pacLayout']>,
  floorIndex: FloorIndex,
  width = 680,
  height = 420
): string {
  const volumesOnFloor = getVolumesForFloor(scenario, floorIndex);
  const rooms = pacLayout.rooms.filter((r) => r.floorIndex === floorIndex);
  const doors = (pacLayout.doors ?? []).filter((d) => d.floorIndex === floorIndex);
  const vmcExtracts = (pacLayout.vmcExtracts ?? []).filter((v) => v.floorIndex === floorIndex);
  const vmcInlets = projectOpeningsTo2D(scenario, report).filter(
    (o) => o.floorIndex === floorIndex && o.hasAirInlet
  );

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const v of volumesOnFloor) {
    const r = getVolumeFootprintRect(v);
    minX = Math.min(minX, r.x0);
    maxX = Math.max(maxX, r.x1);
    minZ = Math.min(minZ, r.z0);
    maxZ = Math.max(maxZ, r.z1);
  }
  for (const rm of rooms) {
    minX = Math.min(minX, rm.x - rm.width / 2);
    maxX = Math.max(maxX, rm.x + rm.width / 2);
    minZ = Math.min(minZ, rm.z - rm.depth / 2);
    maxZ = Math.max(maxZ, rm.z + rm.depth / 2);
  }
  if (!Number.isFinite(minX)) {
    minX = -5;
    maxX = 5;
    minZ = -5;
    maxZ = 5;
  }

  const padTop = 36;
  const padBottom = 38;
  const padSide = 38;
  const spanX = Math.max(2, maxX - minX);
  const spanZ = Math.max(2, maxZ - minZ);
  const scale = Math.min(
    (width - padSide * 2) / spanX,
    (height - padTop - padBottom) / spanZ
  );
  const offsetX = (width - spanX * scale) / 2 - minX * scale;
  const offsetZ = padTop + (height - padTop - padBottom - spanZ * scale) / 2 - minZ * scale;

  const toX = (x: number) => offsetX + x * scale;
  const toY = (z: number) => offsetZ + z * scale;

  // Contours des volumes bâtis (enveloppe)
  const volRects = volumesOnFloor
    .map((v) => {
      const r = getVolumeFootprintRect(v);
      const x = toX(r.x0);
      const y = toY(r.z0);
      const w = (r.x1 - r.x0) * scale;
      const h = (r.z1 - r.z0) * scale;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(
        1
      )}" fill="${v.heated ? '#ffffff' : '#e2e8f0'}" stroke="#0f172a" stroke-width="2.4" ${
        v.heated ? '' : 'stroke-dasharray="5,3"'
      } />`;
    })
    .join('');

  // Découpe un nom de pièce en 1 ou 2 lignes courtes adaptées à la largeur disponible (en px)
  const wrapRoomLabel = (name: string, maxPx: number, fontSize: number): string[] => {
    const charW = fontSize * 0.56;
    const maxChars = Math.max(4, Math.floor((maxPx - 8) / charW));
    if (name.length <= maxChars) return [name];
    // Couper de préférence sur " / " ou un espace proche du milieu
    const clean = name.replace(/\s*\/\s*/g, ' / ');
    const words = clean.split(/\s+/);
    if (words.length === 1) {
      return [name.slice(0, Math.max(3, maxChars - 1)) + '…'];
    }
    let line1 = '';
    let line2 = '';
    for (const w of words) {
      if (!line1) {
        line1 = w;
      } else if ((line1 + ' ' + w).length <= maxChars && !line2) {
        line1 += ' ' + w;
      } else {
        line2 = line2 ? line2 + ' ' + w : w;
      }
    }
    if (line1.length > maxChars) line1 = line1.slice(0, Math.max(3, maxChars - 1)) + '…';
    if (line2.length > maxChars) line2 = line2.slice(0, Math.max(3, maxChars - 1)) + '…';
    return line2 ? [line1, line2] : [line1];
  };

  // Pièces avec nom ajusté à la largeur, clipPath strict et surface
  const roomClipDefs: string[] = [];
  const roomRects = rooms
    .map((rm, idx) => {
      const x = toX(rm.x - rm.width / 2);
      const y = toY(rm.z - rm.depth / 2);
      const w = rm.width * scale;
      const h = rm.depth * scale;
      const area = rm.width * rm.depth;
      const fill = rm.heated ? ROOM_FILL_COLORS[rm.type] || '#f8fafc' : '#e2e8f0';
      const cx = x + w / 2;
      const cy = y + h / 2;
      const clipId = `rmclip_${floorIndex}_${idx}`;
      roomClipDefs.push(
        `<clipPath id="${clipId}"><rect x="${(x + 1.5).toFixed(1)}" y="${(y + 1.5).toFixed(
          1
        )}" width="${Math.max(2, w - 3).toFixed(1)}" height="${Math.max(2, h - 3).toFixed(
          1
        )}" /></clipPath>`
      );

      const titleFont = w < 44 ? 6.8 : w < 66 ? 7.6 : w < 95 ? 8.6 : 9.6;
      const subFont = w < 44 ? 6.5 : w < 66 ? 7.4 : 8.4;
      const lines = wrapRoomLabel(rm.name, w, titleFont);
      const showDims = w >= 66 && h >= 44;
      const totalBlockH =
        lines.length * (titleFont + 1.5) + (subFont + 2) + (showDims ? subFont + 1 : 0);
      let curY = cy - totalBlockH / 2 + titleFont;

      const titleSvg = lines
        .map((ln) => {
          const t = `<text x="${cx.toFixed(1)}" y="${curY.toFixed(
            1
          )}" text-anchor="middle" fill="#0f172a" font-size="${titleFont}" font-weight="700" font-family="system-ui, sans-serif">${escHtml(
            ln
          )}</text>`;
          curY += titleFont + 1.5;
          return t;
        })
        .join('');

      const areaSvg = `<text x="${cx.toFixed(1)}" y="${(curY + 0.5).toFixed(
        1
      )}" text-anchor="middle" fill="#334155" font-size="${subFont}" font-weight="600" font-family="system-ui, sans-serif">${fmt(
        area,
        1
      )} m²</text>`;

      const dimsSvg = showDims
        ? `<text x="${cx.toFixed(1)}" y="${(curY + subFont + 2).toFixed(
            1
          )}" text-anchor="middle" fill="#64748b" font-size="${Math.max(
            6.5,
            subFont - 1
          )}" font-family="system-ui, sans-serif">${fmt(rm.width, 1)} × ${fmt(
            rm.depth,
            1
          )} m</text>`
        : '';

      return `
        <g>
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(
            1
          )}" fill="${fill}" fill-opacity="0.76" stroke="#334155" stroke-width="1.2" />
          <g clip-path="url(#${clipId})">
            ${titleSvg}
            ${areaSvg}
            ${dimsSvg}
          </g>
        </g>`;
    })
    .join('');

  // Portes et passages intérieurs
  const doorMarkup = doors
    .map((d) => {
      const cx = toX(d.x);
      const cy = toY(d.z);
      const halfPx = (d.widthM * scale) / 2;
      const stroke = d.kind === 'open_arch' ? '#0284c7' : '#d97706';
      const dash = d.kind === 'open_arch' ? 'stroke-dasharray="3,2"' : '';
      if (d.orientation === 'horizontal') {
        return `<line x1="${(cx - halfPx).toFixed(1)}" y1="${cy.toFixed(1)}" x2="${(
          cx + halfPx
        ).toFixed(1)}" y2="${cy.toFixed(1)}" stroke="#ffffff" stroke-width="4" />
          <line x1="${(cx - halfPx).toFixed(1)}" y1="${cy.toFixed(1)}" x2="${(
          cx + halfPx
        ).toFixed(1)}" y2="${cy.toFixed(1)}" stroke="${stroke}" stroke-width="2.4" ${dash} />`;
      }
      return `<line x1="${cx.toFixed(1)}" y1="${(cy - halfPx).toFixed(1)}" x2="${cx.toFixed(
        1
      )}" y2="${(cy + halfPx).toFixed(1)}" stroke="#ffffff" stroke-width="4" />
        <line x1="${cx.toFixed(1)}" y1="${(cy - halfPx).toFixed(1)}" x2="${cx.toFixed(
        1
      )}" y2="${(cy + halfPx).toFixed(1)}" stroke="${stroke}" stroke-width="2.4" ${dash} />`;
    })
    .join('');

  // Bouches VMC (extraction + entrées d'air sur menuiseries)
  const vmcMarkup = [
    ...vmcExtracts.map((v) => {
      const cx = toX(v.x);
      const cy = toY(v.z);
      return `<g>
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="6" fill="#0d9488" stroke="#ffffff" stroke-width="1.3" />
        <text x="${cx.toFixed(1)}" y="${(cy + 2.8).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-size="7" font-weight="800" font-family="system-ui, sans-serif">E</text>
      </g>`;
    }),
    ...vmcInlets.map((o) => {
      const cx = toX(o.x);
      const cy = toY(o.z);
      return `<g>
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5.5" fill="#0284c7" stroke="#ffffff" stroke-width="1.2" />
        <text x="${cx.toFixed(1)}" y="${(cy + 2.6).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-size="6.8" font-weight="800" font-family="system-ui, sans-serif">I</text>
      </g>`;
    }),
  ].join('');

  // Cotes globales d'encombrement
  const x0Px = toX(minX);
  const x1Px = toX(maxX);
  const y0Px = toY(minZ);
  const y1Px = toY(maxZ);
  const dimMarkup = `
    <g fill="#334155" stroke="#475569" stroke-width="1">
      <line x1="${x0Px.toFixed(1)}" y1="${(y1Px + 20).toFixed(1)}" x2="${x1Px.toFixed(1)}" y2="${(
    y1Px + 20
  ).toFixed(1)}" />
      <line x1="${x0Px.toFixed(1)}" y1="${(y1Px + 15).toFixed(1)}" x2="${x0Px.toFixed(1)}" y2="${(
    y1Px + 25
  ).toFixed(1)}" />
      <line x1="${x1Px.toFixed(1)}" y1="${(y1Px + 15).toFixed(1)}" x2="${x1Px.toFixed(1)}" y2="${(
    y1Px + 25
  ).toFixed(1)}" />
      <text x="${((x0Px + x1Px) / 2).toFixed(1)}" y="${(y1Px + 34).toFixed(
    1
  )}" text-anchor="middle" stroke="none" font-size="10" font-weight="700" font-family="system-ui, sans-serif">${fmt(
    spanX,
    2
  )} m</text>
      <line x1="${(x0Px - 20).toFixed(1)}" y1="${y0Px.toFixed(1)}" x2="${(x0Px - 20).toFixed(
    1
  )}" y2="${y1Px.toFixed(1)}" />
      <line x1="${(x0Px - 25).toFixed(1)}" y1="${y0Px.toFixed(1)}" x2="${(x0Px - 15).toFixed(
    1
  )}" y2="${y0Px.toFixed(1)}" />
      <line x1="${(x0Px - 25).toFixed(1)}" y1="${y1Px.toFixed(1)}" x2="${(x0Px - 15).toFixed(
    1
  )}" y2="${y1Px.toFixed(1)}" />
      <text x="${(x0Px - 26).toFixed(1)}" y="${((y0Px + y1Px) / 2).toFixed(
    1
  )}" text-anchor="middle" stroke="none" font-size="10" font-weight="700" font-family="system-ui, sans-serif" transform="rotate(-90 ${(
    x0Px - 26
  ).toFixed(1)} ${((y0Px + y1Px) / 2).toFixed(1)})">${fmt(spanZ, 2)} m</text>
    </g>`;

  // Boussole Nord (orientée selon scenario.orientationDeg : 0° => Nord en haut du plan)
  const orient = scenario.orientationDeg ?? 0;
  const nAngleRad = (-orient * Math.PI) / 180;
  const nCx = width - 24;
  const nCy = 22;
  const nDx = Math.sin(nAngleRad) * 11;
  const nDy = -Math.cos(nAngleRad) * 11;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" style="width:100%;height:auto;display:block;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;">
    <defs>${roomClipDefs.join('')}</defs>
    ${volRects}
    ${roomRects}
    ${doorMarkup}
    ${vmcMarkup}
    ${dimMarkup}
    <!-- Boussole Nord réel -->
    <g transform="translate(${nCx},${nCy})">
      <circle cx="0" cy="0" r="16" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.1" />
      <line x1="${(-nDx * 0.6).toFixed(1)}" y1="${(-nDy * 0.6).toFixed(1)}" x2="${nDx.toFixed(
        1
      )}" y2="${nDy.toFixed(1)}" stroke="#dc2626" stroke-width="2" stroke-linecap="round" />
      <circle cx="${nDx.toFixed(1)}" cy="${nDy.toFixed(1)}" r="2.3" fill="#dc2626" />
      <text x="0" y="3" text-anchor="middle" fill="#0f172a" font-size="8.5" font-weight="800" font-family="system-ui, sans-serif">N</text>
    </g>
    <!-- Légende compacte -->
    <g transform="translate(8, 7)" font-family="system-ui, sans-serif" font-size="7.5" fill="#475569">
      <rect x="0" y="0" width="234" height="19" rx="4" fill="#ffffff" fill-opacity="0.94" stroke="#cbd5e1" stroke-width="0.8" />
      <line x1="7" y1="9.5" x2="18" y2="9.5" stroke="#d97706" stroke-width="2.2" />
      <text x="22" y="12">Porte</text>
      <line x1="50" y1="9.5" x2="61" y2="9.5" stroke="#0284c7" stroke-width="2.2" stroke-dasharray="3,2" />
      <text x="65" y="12">Ouvert</text>
      <circle cx="104" cy="9.5" r="3.8" fill="#0d9488" />
      <text x="111" y="12">VMC Extr.</text>
      <circle cx="163" cy="9.5" r="3.8" fill="#0284c7" />
      <text x="170" y="12">VMC Insuf.</text>
    </g>
  </svg>`;
}

/**
 * Rend une carte de vue 3D (PNG Three.js ou fallback SVG) avec overlay vectoriel des repères d'ouvrants O1..On.
 */
function renderCaptured3DViewCard(view: Captured3DView): string {
  const vh = 57.143; // ratio 480 / 840 * 100
  const pinsSvg =
    view.pins.length > 0
      ? `<svg class="view3d-overlay" viewBox="0 0 100 ${vh}" preserveAspectRatio="none">
          ${view.pins
            .map((p) => {
              const tx = p.xPct;
              const ty = (p.yPct / 100) * vh;
              const lx = p.labelXPct;
              const ly = (p.labelYPct / 100) * vh;
              const pillColor = p.type === 'door' ? '#9a3412' : '#0284c7';
              const pillW = p.code.length >= 3 ? 6.6 : 5.6;
              return `
                <line x1="${tx.toFixed(2)}" y1="${ty.toFixed(2)}" x2="${lx.toFixed(2)}" y2="${ly.toFixed(
                2
              )}" stroke="#0f172a" stroke-width="0.45" />
                <circle cx="${tx.toFixed(2)}" cy="${ty.toFixed(2)}" r="0.8" fill="#ffffff" stroke="#0f172a" stroke-width="0.45" />
                <rect x="${(lx - pillW / 2).toFixed(2)}" y="${(ly - 2.0).toFixed(
                2
              )}" width="${pillW.toFixed(1)}" height="4.0" rx="1.8" fill="${pillColor}" stroke="#ffffff" stroke-width="0.42" />
                <text x="${lx.toFixed(2)}" y="${(ly + 1.05).toFixed(
                2
              )}" text-anchor="middle" fill="#ffffff" font-size="2.55" font-weight="800" font-family="system-ui, sans-serif">${escHtml(
                p.code
              )}</text>`;
            })
            .join('')}
        </svg>`
      : '';

  const media = view.imageDataUrl
    ? `<img src="${view.imageDataUrl}" alt="${escHtml(view.title)}" class="view3d-img" />`
    : view.fallbackSvg;

  return `<div class="view3d-card">
    <div class="view3d-header">
      <div class="view3d-title">${escHtml(view.title)}</div>
      <div class="view3d-sub">${escHtml(view.subtitle)}${
    view.pins.length > 0 ? ` · ${view.pins.length} ouvrant${view.pins.length > 1 ? 's' : ''} visible${view.pins.length > 1 ? 's' : ''}` : ''
  }</div>
    </div>
    <div class="view3d-frame">
      ${media}
      ${pinsSvg}
    </div>
  </div>`;
}

/**
 * Construit le dossier HTML/PDF complet destiné à une entreprise de pose de PAC.
 * IMPORTANT : n'inclut AUCUNE déperdition en Watts ni puissance PAC calculée — uniquement
 * les données géométriques, constructives, propriétés intrinsèques (λ, R, U, Uw, Sw), plans et vues 3D.
 */
export function buildContractorDossierHtml(
  scenario: HouseScenario,
  report: ScenarioThermalReport,
  customMaterials: MaterialDef[] = []
): string {
  const nowStr = new Date().toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const model: House3DModelData = buildHouse3DModel(scenario);
  const views3D = captureHouse3DViews(scenario, model);
  const isoViews = views3D.filter((v) => v.id === 'iso_se' || v.id === 'iso_nw');
  const facadeViews = views3D.filter((v) => v.id.startsWith('facade_'));

  const pacLayout = scenario.pacLayout ?? buildDefaultPacLayout(scenario, report);
  const hasR1 = getVolumesForFloor(scenario, 1).length > 0;

  const orient = scenario.orientationDeg ?? 0;
  const southAzimuth = (180 + orient) % 360;
  const southSector = getCompassSector(southAzimuth).long;

  // Emprise au sol totale des volumes chauffés
  const totalFootprintHeatedM2 = scenario.volumes
    .filter((v) => v.heated)
    .reduce((s, v) => s + computeVolumeGeometry(v).footprintM2, 0);
  const totalFootprintUnheatedM2 = scenario.volumes
    .filter((v) => !v.heated)
    .reduce((s, v) => s + computeVolumeGeometry(v).footprintM2, 0);

  // Parois extérieures & déperditives (bFactor > 0, volumes chauffés)
  const categoryOrder: Record<SurfaceResult['category'], number> = {
    wall: 0,
    roof: 1,
    floor: 2,
  };
  const exposedSurfaces = report.allSurfaces
    .filter((s) => s.bFactor > 0 && s.grossAreaM2 > 0.05)
    .sort((a, b) => {
      if (categoryOrder[a.category] !== categoryOrder[b.category]) {
        return categoryOrder[a.category] - categoryOrder[b.category];
      }
      if (a.volumeName !== b.volumeName) return a.volumeName.localeCompare(b.volumeName, 'fr');
      return a.label.localeCompare(b.label, 'fr');
    });

  const partyWalls = report.allSurfaces.filter(
    (s) => s.boundary === 'party_wall_heated' && s.grossAreaM2 > 0.05
  );

  // Attribution des repères P1, P2, ... aux surfaces déperditives
  const indexedSurfaces = exposedSurfaces.map((surf, idx) => ({
    code: `P${idx + 1}`,
    surf,
  }));

  // Map (volumeId, slot, openingId) -> OpeningResult pour récupérer Uw et surface calculée
  const openingResMap = new Map<string, { uw: number; areaM2: number; surfaceLabel: string }>();
  for (const s of report.allSurfaces) {
    for (const opR of s.openings) {
      openingResMap.set(`${s.volumeId}::${s.slot}::${opR.opening.id}`, {
        uw: opR.uw,
        areaM2: opR.areaM2,
        surfaceLabel: s.label,
      });
    }
  }

  // Enrichir chaque ouvrant O1..On avec ses caractéristiques intrinsèques (sans Watts !)
  const enrichedOpenings = model.openings.map((ref: Opening3DRef) => {
    const glazing = getGlazingById(ref.opening.glazingId);
    const frame = getFrameById(ref.opening.frameId);
    const res = openingResMap.get(`${ref.volumeId}::${ref.slot}::${ref.opening.id}`);
    const areaM2 = res?.areaM2 ?? ref.opening.width * ref.opening.height;
    const uw = res?.uw ?? ref.opening.uwOverride ?? glazing.ug;
    return {
      ...ref,
      surfaceLabel: res?.surfaceLabel ?? ref.slot,
      glazingName: glazing.name,
      ug: glazing.ug,
      sw: glazing.solarFactor,
      frameName: frame.name,
      uf: frame.uf,
      areaM2,
      uw,
    };
  });

  const totalOpeningsAreaM2 = enrichedOpenings.reduce((s, o) => s + o.areaM2, 0);
  const weightedUw =
    totalOpeningsAreaM2 > 0
      ? enrichedOpenings.reduce((s, o) => s + o.uw * o.areaM2, 0) / totalOpeningsAreaM2
      : 0;

  // Synthèse ouvrants par orientation
  const orientationBuckets = new Map<
    string,
    { label: string; count: number; areaM2: number; uwAreaSum: number; swAreaSum: number }
  >();
  for (const op of enrichedOpenings) {
    const key = op.slot.startsWith('roof_')
      ? 'Toiture (Velux)'
      : op.azimuthDeg != null
      ? getCompassSector(op.azimuthDeg).long
      : 'Autre';
    const cur = orientationBuckets.get(key) ?? {
      label: key,
      count: 0,
      areaM2: 0,
      uwAreaSum: 0,
      swAreaSum: 0,
    };
    cur.count += 1;
    cur.areaM2 += op.areaM2;
    cur.uwAreaSum += op.uw * op.areaM2;
    cur.swAreaSum += op.sw * op.areaM2;
    orientationBuckets.set(key, cur);
  }

  // Pièces & accès plafonds (Section 3 & 4)
  const getRoomHeight = (floorIdx: FloorIndex, rx: number, rz: number): number => {
    const vols = getVolumesForFloor(scenario, floorIdx);
    const match = vols.find((v) => {
      const r = getVolumeFootprintRect(v);
      return rx >= r.x0 - 0.1 && rx <= r.x1 + 0.1 && rz >= r.z0 - 0.1 && rz <= r.z1 + 0.1;
    });
    const vol = match ?? vols[0];
    if (!vol) return 2.5;
    return (
      vol.dimensions.ceilingHeight ??
      vol.dimensions.wallHeight / Math.max(1, vol.dimensions.floorsCount)
    );
  };

  const getFloorCeilingAccess = (floorIdx: FloorIndex): CeilingAccessType =>
    pacLayout.floors[floorIdx]?.ceilingAccess ?? 'none';

  // Contraintes & équipements existants (Section 4 — installation existante uniquement, hors projets futurs)
  const pvOpts = { ...DEFAULT_MONTHLY_PV_OPTIONS, ...(scenario.monthlyPvOptions ?? {}) };
  const currentHeatingLabel = 'Chaudière gaz à condensation (installation existante)';
  const dhwLabel = pvOpts.includeGasDhw
    ? 'Production ECS par chaudière gaz existante'
    : 'Ballon ECS existant (indépendant de la chaudière)';

  // Section 5 : fiches détaillées par surface (coupe + mini-vue maison + tableau couches)
  const surfaceCardsHtml = indexedSurfaces
    .map(({ code, surf }) => {
      const vol = scenario.volumes.find((v) => v.id === surf.volumeId);
      const rawSurface = vol?.surfaces[surf.slot];
      const sectionSvg = renderWallSectionSvg(surf, 390, 146);
      const miniHouseSvg = renderSurfaceHighlightSvg(
        model,
        scenario,
        surf.volumeId,
        surf.slot,
        code,
        215,
        146
      );

      const catBadge =
        surf.category === 'wall'
          ? { text: 'Mur', cls: 'badge-wall' }
          : surf.category === 'roof'
          ? { text: 'Toiture / Plafond', cls: 'badge-roof' }
          : { text: 'Plancher bas', cls: 'badge-floor' };

      const layerRows = surf.layers
        .map((layer, idx) => {
          const rawLayer = rawSurface?.layers[idx];
          let framingNote = '';
          if (rawLayer?.framingMaterialId && rawLayer.framingFraction && rawLayer.framingFraction > 0) {
            const fMat = getMaterialById(rawLayer.framingMaterialId, customMaterials);
            framingNote = `<div class="layer-sub">+ ossature ${escHtml(fMat.name)} (${Math.round(
              rawLayer.framingFraction * 100
            )} % surf.)</div>`;
          }
          return `<tr>
            <td class="num">${idx + 1}</td>
            <td>
              <span class="swatch" style="background:${escHtml(layer.color)}"></span>
              <strong>${escHtml(layer.materialName)}</strong>${framingNote}
            </td>
            <td class="num">${Math.round(layer.thicknessMm)} mm</td>
            <td class="num">${fmt(layer.lambdaEffective, 3)}</td>
            <td class="num"><strong>${fmt(layer.rValue, 2)}</strong></td>
          </tr>`;
        })
        .join('');

      const areaDetails = [
        `Brute : <strong>${fmt(surf.grossAreaM2, 2)} m²</strong>`,
        surf.adjacentHeatedAreaM2 > 0.05
          ? `Accolée chauffée : −${fmt(surf.adjacentHeatedAreaM2, 2)} m²`
          : null,
        surf.openingsAreaM2 > 0.05
          ? `Ouvrants déduits : −${fmt(surf.openingsAreaM2, 2)} m²`
          : null,
        `Nette opaque : <strong>${fmt(surf.netOpaqueAreaM2, 2)} m²</strong>`,
      ]
        .filter(Boolean)
        .join(' · ');

      return `<div class="surface-card">
        <div class="surface-card-header">
          <div class="surface-title-row">
            <span class="code-pill">${code}</span>
            <span class="cat-badge ${catBadge.cls}">${catBadge.text}</span>
            <span class="surface-name">${escHtml(surf.volumeName)} — ${escHtml(surf.label)}</span>
          </div>
          <div class="surface-kpis">
            <span class="kpi-chip">${surf.layers.length} couche${surf.layers.length > 1 ? 's' : ''} · ${Math.round(
              surf.totalThicknessMm
            )} mm</span>
            <span class="kpi-chip kpi-r">R = ${fmt(surf.rTotal, 2)} m²·K/W</span>
            <span class="kpi-chip kpi-u">U = ${fmt(surf.uValue, 3)} W/(m²·K)</span>
          </div>
        </div>

        <div class="surface-meta">
          <span><strong>Orientation :</strong> ${escHtml(surf.cardinalLabel)}${
            surf.azimuthDeg != null ? ` (${Math.round(surf.azimuthDeg)}°)` : ''
          }</span>
          <span><strong>Contact :</strong> ${escHtml(
            BOUNDARY_LABELS[surf.boundary] ?? surf.boundary
          )} (coeff. b = ${fmt(surf.bFactor, 2)})</span>
          <span><strong>Surfaces :</strong> ${areaDetails}</span>
          ${
            surf.groundNote
              ? `<span><strong>Note sol :</strong> ${escHtml(surf.groundNote)}</span>`
              : ''
          }
        </div>

        <div class="surface-visuals">
          <div class="vis-section">
            <div class="vis-caption">Coupe constructive (Intérieur → Extérieur)</div>
            ${sectionSvg}
          </div>
          <div class="vis-locator">
            <div class="vis-caption">Repérage sur la maison (${code})</div>
            ${miniHouseSvg}
          </div>
        </div>

        <table class="layers-table">
          <thead>
            <tr>
              <th class="num" style="width:32px">#</th>
              <th>Couche (Intérieur → Extérieur)</th>
              <th class="num" style="width:76px">Épaisseur</th>
              <th class="num" style="width:92px">λ (W/m·K)</th>
              <th class="num" style="width:96px">R (m²·K/W)</th>
            </tr>
          </thead>
          <tbody>
            ${layerRows}
            <tr class="summary-row">
              <td></td>
              <td>Résistances superficielles (R<sub>si</sub> = ${fmt(surf.rsi, 2)} + R<sub>se</sub> = ${fmt(
                surf.rse,
                2
              )}) · <strong>Total paroi</strong></td>
              <td class="num"><strong>${Math.round(surf.totalThicknessMm)} mm</strong></td>
              <td class="num">U = <strong>${fmt(surf.uValue, 3)}</strong></td>
              <td class="num"><strong>${fmt(surf.rTotal, 2)}</strong></td>
            </tr>
          </tbody>
        </table>
      </div>`;
    })
    .join('');

  // Plans 2D vierges d'unités PAC par étage (côte à côte si 2 étages pour un cadrage A4 optimal)
  const floorsToRender: FloorIndex[] = hasR1 ? [0, 1] : [0];
  const planSvgW = hasR1 ? 350 : 660;
  const planSvgH = hasR1 ? 320 : 320;
  const floorPlansHtml = `<div class="${hasR1 ? 'plans-grid' : 'plans-single'}">
    ${floorsToRender
      .map((fl) => {
        const flLabel = fl === 0 ? 'Rez-de-chaussée (RDC)' : 'Étage (R+1)';
        const flAccess = CEILING_ACCESS_LABELS[getFloorCeilingAccess(fl)];
        const svg = renderBlankFloorPlanSvg(scenario, report, pacLayout, fl, planSvgW, planSvgH);
        return `<div class="plan-block">
          <div class="plan-header">
            <strong>${flLabel}</strong>
            <span class="plan-access">${escHtml(flAccess)}</span>
          </div>
          ${svg}
        </div>`;
      })
      .join('')}
  </div>`;

  // Tableau des pièces
  const roomRowsHtml = pacLayout.rooms
    .slice()
    .sort((a, b) => a.floorIndex - b.floorIndex || a.name.localeCompare(b.name, 'fr'))
    .map((rm) => {
      const area = rm.width * rm.depth;
      const h = getRoomHeight(rm.floorIndex, rm.x, rm.z);
      const vol = area * h;
      const effAccess: CeilingAccessType =
        rm.ceilingAccessOverride ?? getFloorCeilingAccess(rm.floorIndex);
      return `<tr>
        <td><strong>${escHtml(rm.name)}</strong></td>
        <td>${rm.floorIndex === 0 ? 'RDC' : 'R+1'}</td>
        <td>${escHtml(ROOM_USAGE_LABELS[rm.type] ?? rm.type)}</td>
        <td class="num">${fmt(rm.width, 2)} × ${fmt(rm.depth, 2)} m</td>
        <td class="num"><strong>${fmt(area, 1)} m²</strong></td>
        <td class="num">${fmt(h, 2)} m</td>
        <td class="num">${fmt(vol, 1)} m³</td>
        <td>${escHtml(CEILING_ACCESS_LABELS[effAccess])}</td>
      </tr>`;
    })
    .join('');

  // Tableau des volumes bâtis
  const volumeRowsHtml = scenario.volumes
    .map((v) => {
      const g = computeVolumeGeometry(v);
      const level = v.dimensions.floorsCount >= 2 ? `RDC + R+${v.dimensions.floorsCount - 1}` : 'RDC';
      const hspPerFloor =
        v.dimensions.ceilingHeight ??
        v.dimensions.wallHeight / Math.max(1, v.dimensions.floorsCount);
      return `<tr>
        <td><strong>${escHtml(v.name)}</strong></td>
        <td>${level}</td>
        <td>${v.heated ? '<span class="tag-heated">Chauffé</span>' : '<span class="tag-unheated">Non chauffé (LNC)</span>'}</td>
        <td class="num">${fmt(v.dimensions.length, 2)} × ${fmt(v.dimensions.width, 2)} m</td>
        <td class="num">${fmt(hspPerFloor, 2)} m${v.dimensions.floorsCount >= 2 ? ` (tot. ${fmt(v.dimensions.wallHeight, 2)} m)` : ''}</td>
        <td>${escHtml(ROOF_TYPE_LABELS[v.roof.type])}${
          v.roof.type !== 'flat' ? ` (${Math.round(v.roof.pitchDeg)}°)` : ''
        }</td>
        <td class="num"><strong>${fmt(g.habitableAreaM2, 1)} m²</strong></td>
        <td class="num">${fmt(g.heatedVolumeM3, 1)} m³</td>
      </tr>`;
    })
    .join('');

  // Tableau récapitulatif de toutes les parois déperditives
  const surfaceSummaryRowsHtml = indexedSurfaces
    .map(({ code, surf }) => {
      return `<tr>
        <td><span class="code-pill sm">${code}</span></td>
        <td>${escHtml(surf.volumeName)}</td>
        <td><strong>${escHtml(surf.label)}</strong></td>
        <td>${escHtml(surf.cardinalLabel)}</td>
        <td>${escHtml(BOUNDARY_LABELS[surf.boundary] ?? surf.boundary)} (b=${fmt(surf.bFactor, 2)})</td>
        <td class="num">${surf.layers.length}</td>
        <td class="num">${Math.round(surf.totalThicknessMm)} mm</td>
        <td class="num">${fmt(surf.netOpaqueAreaM2, 2)} m²</td>
        <td class="num">${fmt(surf.rTotal, 2)}</td>
        <td class="num"><strong>${fmt(surf.uValue, 3)}</strong></td>
      </tr>`;
    })
    .join('');

  // Tableau détaillé de tous les ouvrants O1..On
  const openingRowsHtml = enrichedOpenings
    .map((op) => {
      const airInlet = op.opening.hasAirInlet
        ? `Oui (${Math.round(op.opening.airInletMaxM3h ?? 22)} m³/h)`
        : 'Non';
      return `<tr>
        <td><span class="code-pill opening-pill sm">${escHtml(op.code)}</span></td>
        <td><strong>${escHtml(op.opening.name)}</strong><div class="layer-sub">${escHtml(
          op.volumeName
        )} · ${escHtml(op.surfaceLabel)}</div></td>
        <td>${escHtml(op.sectorLabel)}</td>
        <td>${escHtml(OPENING_TYPE_LABELS[op.opening.type] ?? op.opening.type)}</td>
        <td class="num">${fmt(op.opening.width, 2)} × ${fmt(op.opening.height, 2)} m<div class="layer-sub">Allège ${fmt(
          op.opening.sillHeight,
          2
        )} m</div></td>
        <td class="num"><strong>${fmt(op.areaM2, 2)} m²</strong></td>
        <td>${escHtml(op.glazingName)}<div class="layer-sub">U<sub>g</sub>=${fmt(
          op.ug,
          2
        )} · S<sub>w</sub>=${fmt(op.sw, 2)}</div></td>
        <td>${escHtml(op.frameName)}<div class="layer-sub">U<sub>f</sub>=${fmt(op.uf, 2)}</div></td>
        <td class="num"><strong>${fmt(op.uw, 2)}</strong></td>
        <td>${op.opening.hasShutters ? 'Volets' : 'Sans'} · VMC : ${airInlet}</td>
      </tr>`;
    })
    .join('');

  const openingOrientRowsHtml = Array.from(orientationBuckets.values())
    .sort((a, b) => b.areaM2 - a.areaM2)
    .map((b) => {
      const avgUw = b.areaM2 > 0 ? b.uwAreaSum / b.areaM2 : 0;
      const avgSw = b.areaM2 > 0 ? b.swAreaSum / b.areaM2 : 0;
      return `<tr>
        <td><strong>${escHtml(b.label)}</strong></td>
        <td class="num">${b.count}</td>
        <td class="num"><strong>${fmt(b.areaM2, 2)} m²</strong></td>
        <td class="num">${fmt(avgUw, 2)} W/(m²·K)</td>
        <td class="num">${fmt(avgSw, 2)}</td>
      </tr>`;
    })
    .join('');

  const thermalBridgeDesc =
    scenario.thermalBridges.mode === 'percent'
      ? `Hypothèse forfaitaire : ${fmt(
          scenario.thermalBridges.percentOfTransmission,
          0
        )} % des transmissions d’enveloppe (${
          scenario.thermalBridges.percentOfTransmission <= 7
            ? 'traitement soigné / ITE'
            : scenario.thermalBridges.percentOfTransmission <= 13
            ? 'niveau intermédiaire / ITI'
            : 'bâti ancien non traité'
        })`
      : `Valeur globale estimée Ψ·L = ${fmt(scenario.thermalBridges.fixedWK, 1)} W/K`;

  const achEstimate =
    report.heatedVolumeM3 > 0
      ? report.breakdown.ventilation.airflowM3h / report.heatedVolumeM3
      : 0;

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>Dossier Technique Bâti — ${escHtml(scenario.name)} (Entreprise PAC)</title>
  <style>
    @page { size: A4 portrait; margin: 11mm 11mm 12mm 11mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #0f172a;
      background: #f1f5f9;
      font-size: 9.2pt;
      line-height: 1.36;
    }
    .print-toolbar {
      position: sticky;
      top: 0;
      z-index: 100;
      background: #0f172a;
      color: #f8fafc;
      padding: 10px 18px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      border-bottom: 2px solid #0ea5e9;
    }
    .print-toolbar button {
      background: #10b981;
      color: #022c22;
      border: none;
      border-radius: 7px;
      padding: 8px 15px;
      font-weight: 700;
      font-size: 12.5px;
      cursor: pointer;
    }
    .print-toolbar button:hover { background: #34d399; }
    .page-container {
      max-width: 920px;
      margin: 16px auto 36px auto;
      background: #ffffff;
      padding: 24px 28px;
      border-radius: 12px;
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.10);
    }
    .doc-header {
      border-bottom: 2px solid #0f172a;
      padding-bottom: 9px;
      margin-bottom: 10px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 14px;
    }
    .doc-kicker {
      font-size: 8pt;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #0369a1;
      margin-bottom: 2px;
    }
    h1 {
      margin: 0;
      font-size: 16.5pt;
      line-height: 1.15;
      color: #0f172a;
    }
    .doc-subtitle {
      margin: 3px 0 0 0;
      color: #475569;
      font-size: 8.8pt;
    }
    .doc-meta-box {
      text-align: right;
      font-size: 8pt;
      color: #334155;
      white-space: nowrap;
      line-height: 1.38;
    }
    .scope-notice {
      background: #f0f9ff;
      border: 1px solid #7dd3fc;
      border-left: 4px solid #0284c7;
      border-radius: 7px;
      padding: 7px 11px;
      font-size: 8.3pt;
      color: #0c4a6e;
      margin-bottom: 11px;
    }
    h2 {
      font-size: 11.8pt;
      margin: 14px 0 7px 0;
      padding-bottom: 4px;
      border-bottom: 1.5px solid #cbd5e1;
      color: #0f172a;
      page-break-after: avoid;
      break-after: avoid;
    }
    h2.first-on-page {
      margin-top: 0;
    }
    h3 {
      font-size: 9.6pt;
      margin: 10px 0 5px 0;
      color: #1e293b;
      page-break-after: avoid;
      break-after: avoid;
    }
    .keep-together {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .kpi-grid {
      display: flex;
      gap: 8px;
      margin: 8px 0 10px 0;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .kpi-card {
      flex: 1;
      min-width: 0;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 7px;
      padding: 7px 9px;
    }
    .kpi-label {
      font-size: 7.2pt;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #64748b;
      font-weight: 700;
    }
    .kpi-val {
      font-size: 12.2pt;
      font-weight: 800;
      color: #0f172a;
      margin-top: 2px;
      line-height: 1.18;
    }
    .kpi-sub {
      font-size: 7.4pt;
      color: #475569;
      margin-top: 2px;
    }
    table {
      width: 100%;
      max-width: 100%;
      border-collapse: separate;
      border-spacing: 0;
      border-top: 1px solid #cbd5e1;
      border-left: 1px solid #cbd5e1;
      margin: 5px 0 10px 0;
      font-size: 8.1pt;
    }
    thead { display: table-header-group; }
    tfoot { display: table-footer-group; }
    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    th, td {
      border: none;
      border-right: 1px solid #cbd5e1;
      border-bottom: 1px solid #cbd5e1;
      padding: 4px 6px;
      text-align: left;
      vertical-align: top;
      overflow-wrap: break-word;
    }
    th {
      background: #f1f5f9;
      color: #0f172a;
      font-weight: 700;
      font-size: 7.6pt;
    }
    td.num, th.num {
      text-align: right;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .openings-table {
      font-size: 7.6pt;
      line-height: 1.26;
    }
    .openings-table th, .openings-table td {
      padding: 3.5px 5px;
    }
    .layer-sub {
      font-size: 7.1pt;
      color: #64748b;
      margin-top: 1px;
    }
    .summary-row td {
      background: #f8fafc;
      border-top: 1.5px solid #94a3b8;
    }
    .tag-heated {
      display: inline-block;
      background: #dcfce7;
      color: #166534;
      border: 1px solid #86efac;
      border-radius: 4px;
      padding: 1px 5px;
      font-size: 7.4pt;
      font-weight: 700;
    }
    .tag-unheated {
      display: inline-block;
      background: #e2e8f0;
      color: #475569;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 1px 5px;
      font-size: 7.4pt;
      font-weight: 700;
    }
    /* Flex au lieu de Grid pour éviter la coupure Safari/WebKit en milieu de bloc à l'impression */
    .two-col {
      display: flex;
      align-items: stretch;
      gap: 10px;
      margin: 6px 0 10px 0;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .info-panel {
      flex: 1;
      min-width: 0;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 8px 11px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .info-panel h3 {
      margin: 0 0 5px 0;
      font-size: 9pt;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 3px;
    }
    .info-list {
      margin: 0;
      padding: 0;
      list-style: none;
      font-size: 8.1pt;
    }
    .info-list li {
      padding: 2.5px 0;
      border-bottom: 1px dashed #e2e8f0;
      display: flex;
      justify-content: space-between;
      gap: 8px;
    }
    .info-list li:last-child { border-bottom: none; }
    .info-list .k { color: #475569; }
    .info-list .v { font-weight: 700; color: #0f172a; text-align: right; }

    /* Vues 3D */
    .views3d-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin: 7px 0 10px 0;
    }
    .view3d-card {
      flex: 1 1 calc(50% - 6px);
      max-width: calc(50% - 5px);
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      overflow: hidden;
      background: #ffffff;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .view3d-header {
      padding: 5px 9px;
      background: #f8fafc;
      border-bottom: 1px solid #e2e8f0;
    }
    .view3d-title {
      font-size: 8.5pt;
      font-weight: 800;
      color: #0f172a;
    }
    .view3d-sub {
      font-size: 7.2pt;
      color: #64748b;
    }
    .view3d-frame {
      position: relative;
      width: 100%;
      aspect-ratio: 840 / 480;
      background: #eef4fb;
    }
    .view3d-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .view3d-overlay {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
    }

    /* Plans 2D */
    .plans-grid {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      margin: 6px 0 10px 0;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .plans-grid .plan-block {
      flex: 1;
      min-width: 0;
      margin: 0;
    }
    .plans-single .plan-block {
      margin: 6px 0 10px 0;
    }
    .plan-block {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .plan-header {
      display: flex;
      flex-direction: column;
      gap: 1px;
      margin-bottom: 4px;
      font-size: 8.6pt;
    }
    .plan-access {
      font-size: 7.3pt;
      color: #0369a1;
      font-weight: 600;
    }

    /* Fiches Surfaces */
    .surface-card {
      border: 1.2px solid #cbd5e1;
      border-radius: 9px;
      padding: 10px 12px;
      margin-bottom: 11px;
      background: #ffffff;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .surface-card-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      padding-bottom: 6px;
      border-bottom: 1px solid #e2e8f0;
    }
    .surface-title-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .code-pill {
      display: inline-block;
      background: #0f172a;
      color: #ffffff;
      font-weight: 800;
      font-size: 8.2pt;
      padding: 1.5px 7px;
      border-radius: 999px;
    }
    .code-pill.sm {
      font-size: 7.4pt;
      padding: 1px 5.5px;
    }
    .code-pill.opening-pill {
      background: #0284c7;
    }
    .cat-badge {
      display: inline-block;
      font-size: 7.4pt;
      font-weight: 700;
      padding: 1.5px 6px;
      border-radius: 4px;
    }
    .badge-wall { background: #ffedd5; color: #9a3412; border: 1px solid #fdba74; }
    .badge-roof { background: #fef3c7; color: #92400e; border: 1px solid #fcd34d; }
    .badge-floor { background: #ede9fe; color: #5b21b6; border: 1px solid #c4b5fd; }
    .surface-name {
      font-size: 9.6pt;
      font-weight: 800;
      color: #0f172a;
    }
    .surface-kpis {
      display: flex;
      gap: 5px;
      flex-wrap: wrap;
    }
    .kpi-chip {
      font-size: 7.6pt;
      font-weight: 700;
      padding: 1.5px 7px;
      border-radius: 4px;
      background: #f1f5f9;
      color: #1e293b;
      border: 1px solid #cbd5e1;
    }
    .kpi-chip.kpi-r { background: #ecfdf5; color: #065f46; border-color: #6ee7b7; }
    .kpi-chip.kpi-u { background: #eff6ff; color: #1e40af; border-color: #93c5fd; }
    .surface-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 14px;
      font-size: 7.9pt;
      color: #334155;
      margin: 5px 0 7px 0;
    }
    .surface-visuals {
      display: flex;
      gap: 9px;
      align-items: flex-start;
      margin-bottom: 6px;
    }
    .vis-section {
      flex: 1.75;
      min-width: 0;
    }
    .vis-locator {
      flex: 1;
      min-width: 0;
    }
    .vis-caption {
      font-size: 7.3pt;
      font-weight: 700;
      color: #475569;
      margin-bottom: 3px;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .vis-locator svg {
      width: 100%;
      height: auto;
    }
    .layers-table {
      margin: 3px 0 0 0;
      font-size: 7.8pt;
    }
    .layers-table th, .layers-table td {
      padding: 3.5px 6px;
    }
    .swatch {
      display: inline-block;
      width: 9px;
      height: 9px;
      border-radius: 2px;
      border: 1px solid #475569;
      vertical-align: middle;
      margin-right: 4px;
    }
    .page-break {
      page-break-before: always;
      break-before: page;
    }
    .footer-note {
      margin-top: 14px;
      padding-top: 8px;
      border-top: 1px solid #cbd5e1;
      font-size: 7.6pt;
      color: #64748b;
      text-align: center;
    }
    @media print {
      body { background: #ffffff; }
      .print-toolbar { display: none !important; }
      .page-container {
        margin: 0;
        padding: 0 2mm;
        max-width: none;
        width: 100%;
        box-shadow: none;
        border-radius: 0;
      }
      * {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
    }
  </style>
</head>
<body>
  <div class="print-toolbar">
    <div>
      <strong>Dossier Technique Bâti — Entreprise PAC</strong>
      <span style="opacity:0.75;margin-left:10px;font-size:12px;">${escHtml(scenario.name)} · Relevé descriptif du bâti &amp; vues 3D</span>
    </div>
    <button onclick="window.print()">Imprimer / Enregistrer en PDF</button>
  </div>

  <div class="page-container">
    <!-- EN-TÊTE -->
    <div class="doc-header">
      <div>
        <div class="doc-kicker">Dossier Descriptif du Bâti · Étude &amp; Chiffrage PAC</div>
        <h1>${escHtml(scenario.name)}</h1>
        ${
          scenario.description
            ? `<p class="doc-subtitle">${escHtml(scenario.description)}</p>`
            : ''
        }
      </div>
      <div class="doc-meta-box">
        <div><strong>Établi le :</strong> ${escHtml(nowStr)}</div>
        <div><strong>Localisation :</strong> ${escHtml(scenario.climate.cityLabel)} (${escHtml(
          scenario.climate.departmentCode
        )})</div>
        <div><strong>Zone climatique :</strong> ${escHtml(scenario.climate.zone)} · Alt. ${fmtInt(
          scenario.climate.altitudeM
        )} m</div>
      </div>
    </div>

    <div class="scope-notice">
      <strong>Objet du document :</strong> Relevé géométrique et descriptif constructif de l’habitation : composition couche par couche des parois isolées (caractéristiques intrinsèques λ, R, U), inventaire des ouvrants repérés sur vues 3D, plans des pièces, ventilation et cahier des charges technique pour étude et chiffrage d’une pompe à chaleur.
    </div>

    <!-- ============================================================
         SECTION 1 : FICHE D'IDENTITÉ GÉOMÉTRIQUE & CLIMATIQUE
    ============================================================ -->
    <h2>1. Fiche d’Identité Géométrique, Orientation &amp; Climat</h2>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Surface habitable</div>
        <div class="kpi-val">${fmt(report.heatedFloorAreaM2, 1)} m²</div>
        <div class="kpi-sub">Emprise chauffée : ${fmt(totalFootprintHeatedM2, 1)} m²</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Volume chauffé</div>
        <div class="kpi-val">${fmt(report.heatedVolumeM3, 1)} m³</div>
        <div class="kpi-sub">${scenario.volumes.filter((v) => v.heated).length} volume(s) chauffé(s)${
          totalFootprintUnheatedM2 > 0.1
            ? ` · LNC : ${fmt(totalFootprintUnheatedM2, 1)} m²`
            : ''
        }</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Orientation façade Sud</div>
        <div class="kpi-val">${escHtml(southSector)} (${Math.round(southAzimuth)}°)</div>
        <div class="kpi-sub">Rotation plan : ${Math.round(orient)}° horaire</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Climat de référence</div>
        <div class="kpi-val">Zone ${escHtml(scenario.climate.zone)}</div>
        <div class="kpi-sub">T<sub>base</sub> = ${fmt(scenario.climate.tBase, 0)} °C · Alt. ${fmtInt(
          scenario.climate.altitudeM
        )} m · ${fmtInt(scenario.climate.dju)} DJU</div>
      </div>
    </div>

    <div class="views3d-grid">
      ${isoViews.map(renderCaptured3DViewCard).join('')}
    </div>

    <h3>Inventaire des volumes bâtis</h3>
    <table>
      <thead>
        <tr>
          <th>Volume</th>
          <th>Niveau</th>
          <th>Statut</th>
          <th class="num">Dimensions (L × P)</th>
          <th class="num">HSP</th>
          <th>Toiture</th>
          <th class="num">Surface hab.</th>
          <th class="num">Volume</th>
        </tr>
      </thead>
      <tbody>
        ${volumeRowsHtml}
      </tbody>
    </table>

    <!-- ============================================================
         SECTION 2 : VENTILATION, ÉTANCHÉITÉ & PONTS THERMIQUES
    ============================================================ -->
    <section class="keep-together">
    <h2>2. Ventilation, Étanchéité à l’Air &amp; Ponts Thermiques</h2>
    <div class="two-col">
      <div class="info-panel">
        <h3>Ventilation &amp; Étanchéité à l’air</h3>
        <ul class="info-list">
          <li><span class="k">Système de ventilation</span><span class="v">${escHtml(
            VENT_LABELS[scenario.ventilation.type]
          )}</span></li>
          ${
            scenario.ventilation.type === 'vmc_df'
              ? `<li><span class="k">Efficacité échangeur DF</span><span class="v">${Math.round(
                  scenario.ventilation.heatRecoveryEfficiency * 100
                )} %</span></li>`
              : ''
          }
          <li><span class="k">Débit d’air hygiénique estimé</span><span class="v">${fmtInt(
            report.breakdown.ventilation.airflowM3h
          )} m³/h (${fmt(achEstimate, 2)} vol/h)</span></li>
          <li><span class="k">Infiltrations parasites estimées</span><span class="v">${fmtInt(
            report.breakdown.ventilation.infiltrationM3h
          )} m³/h</span></li>
          <li><span class="k">Classe d’étanchéité à l’air</span><span class="v">${escHtml(
            AIRTIGHT_LABELS[scenario.ventilation.airtightness]
          )}</span></li>
          <li><span class="k">Entrées d’air sur ouvrants</span><span class="v">${
            report.breakdown.ventilation.inletCount
          } grille(s)${
            report.breakdown.ventilation.inletMaxTotalM3h > 0
              ? ` (Σ ${fmtInt(report.breakdown.ventilation.inletMaxTotalM3h)} m³/h max)`
              : ''
          }</span></li>
        </ul>
      </div>
      <div class="info-panel">
        <h3>Ponts thermiques &amp; Particularités d’enveloppe</h3>
        <ul class="info-list">
          <li><span class="k">Hypothèse ponts thermiques</span><span class="v">${escHtml(
            thermalBridgeDesc
          )}</span></li>
          <li><span class="k">Parois déperditives recensées</span><span class="v">${
            indexedSurfaces.length
          } paroi(s) (b &gt; 0)</span></li>
          <li><span class="k">Murs mitoyens chauffés (b = 0)</span><span class="v">${
            partyWalls.length > 0
              ? `${partyWalls.length} (${fmt(
                  partyWalls.reduce((s, p) => s + p.netOpaqueAreaM2, 0),
                  1
                )} m²)`
              : 'Aucun'
          }</span></li>
          <li><span class="k">Ouvrants extérieurs recensés</span><span class="v">${
            enrichedOpenings.length
          } ouvrant(s) · ${fmt(totalOpeningsAreaM2, 2)} m² (U<sub>w</sub> moy. ${fmt(
            weightedUw,
            2
          )})</span></li>
        </ul>
      </div>
    </div>
    </section>

    <!-- ============================================================
         SECTION 3 : PLAN 2D DES PIÈCES (VIERGE PAC) & TABLEAU DES PIÈCES
    ============================================================ -->
    <div class="page-break"></div>
    <h2 class="first-on-page">3. Plan des Pièces par Étage &amp; Tableau des Volumes</h2>
    <p style="font-size:8.2pt;color:#475569;margin:0 0 6px 0;">
      Distribution des pièces par niveau avec dimensions, surfaces, portes et passages intérieurs, bouches VMC existantes et nature des accès combles / faux-plafonds.
    </p>

    ${floorPlansHtml}

    <h3>Tableau récapitulatif des pièces &amp; accès plafonds</h3>
    <table class="openings-table">
      <thead>
        <tr>
          <th>Pièce</th>
          <th>Niveau</th>
          <th>Usage</th>
          <th class="num">Dimensions</th>
          <th class="num">Surface</th>
          <th class="num">HSP</th>
          <th class="num">Volume</th>
          <th>Accès combles / faux-plafond</th>
        </tr>
      </thead>
      <tbody>
        ${roomRowsHtml}
      </tbody>
    </table>

    <!-- ============================================================
         SECTION 4 : CAHIER DES CHARGES & CONTRAINTES TECHNIQUES DE POSE
    ============================================================ -->
    <section class="keep-together">
    <h2>4. Cahier des Charges Confort, Existant &amp; Contraintes Techniques de Pose</h2>
    <div class="two-col">
      <div class="info-panel">
        <h3>Objectifs de confort souhaités</h3>
        <ul class="info-list">
          <li><span class="k">Température intérieure cible (hiver)</span><span class="v">${fmt(
            scenario.climate.tIndoor,
            1
          )} °C</span></li>
          <li><span class="k">Besoin climatisation réversible (été)</span><span class="v">${
            scenario.heatPump.coolingEnabled ? 'Oui (souhaitée)' : 'Non prioritaire'
          }</span></li>
          ${
            scenario.heatPump.coolingEnabled
              ? `<li><span class="k">Température intérieure cible (été)</span><span class="v">${fmt(
                  scenario.heatPump.tSummerIndoor ?? 25,
                  1
                )} °C</span></li>`
              : ''
          }
          <li><span class="k">Température sol hiver de référence</span><span class="v">${fmt(
            scenario.climate.tGroundWinter ?? scenario.climate.tGroundMean ?? 11,
            1
          )} °C</span></li>
        </ul>
      </div>
      <div class="info-panel">
        <h3>Existant, alimentation électrique &amp; passage réseaux</h3>
        <ul class="info-list">
          <li><span class="k">Chauffage existant</span><span class="v">${escHtml(
            currentHeatingLabel
          )}</span></li>
          <li><span class="k">Production ECS existante</span><span class="v">${escHtml(dhwLabel)}</span></li>
          <li><span class="k">Alimentation électrique existante</span><span class="v">Monophasé 230 V · Abonnement ${
            pvOpts.elecPowerKvaGasMode
          } kVA</span></li>
          <li><span class="k">Accès plafond RDC</span><span class="v">${escHtml(
            CEILING_ACCESS_LABELS[getFloorCeilingAccess(0)]
          )}</span></li>
          ${
            hasR1
              ? `<li><span class="k">Accès plafond R+1</span><span class="v">${escHtml(
                  CEILING_ACCESS_LABELS[getFloorCeilingAccess(1)]
                )}</span></li>`
              : ''
          }
        </ul>
      </div>
    </div>
    </section>

    <!-- ============================================================
         SECTION 5 : CATALOGUE COMPLET DES SURFACES EXTÉRIEURES / DÉPERDITIVES
    ============================================================ -->
    <div class="page-break"></div>
    <h2 class="first-on-page">5. Détail des Surfaces Extérieures &amp; Déperditives (${indexedSurfaces.length} Parois)</h2>
    <p style="font-size:8.2pt;color:#475569;margin:0 0 6px 0;">
      Chaque paroi ci-dessous présente sa composition complète couche par couche (Intérieur → Extérieur), son schéma de coupe à l’échelle, sa localisation exacte en surbrillance sur la maison 3D et ses propriétés thermiques intrinsèques (R et U).
    </p>

    <h3>Tableau de synthèse des parois déperditives</h3>
    <table>
      <thead>
        <tr>
          <th style="width:40px">Réf.</th>
          <th>Volume</th>
          <th>Paroi</th>
          <th>Orient.</th>
          <th>Contact</th>
          <th class="num">Couches</th>
          <th class="num">Ép. tot.</th>
          <th class="num">Surf. nette</th>
          <th class="num">R (m²·K/W)</th>
          <th class="num">U (W/m²·K)</th>
        </tr>
      </thead>
      <tbody>
        ${surfaceSummaryRowsHtml}
      </tbody>
    </table>

    <div class="page-break"></div>
    <h3 style="margin-top:0;">Fiches détaillées couche par couche, coupes &amp; repérage maison</h3>
    ${surfaceCardsHtml}

    <!-- ============================================================
         SECTION 6 : CATALOGUE COMPLET DES OUVRANTS & VUES 3D REPÉRÉES
    ============================================================ -->
    <div class="page-break"></div>
    <h2 class="first-on-page">6. Inventaire des Ouvrants (${enrichedOpenings.length}) &amp; Vues 3D Repérées</h2>
    <p style="font-size:8.2pt;color:#475569;margin:0 0 8px 0;">
      Les vues 3D par façade ci-dessous sont générées directement depuis la maquette 3D de la maison ; chaque ouvrant est repéré par son code (<strong>O1</strong> à <strong>O${
        enrichedOpenings.length
      }</strong>) correspondant au tableau détaillé page suivante.
    </p>

    <div class="views3d-grid">
      ${facadeViews.map(renderCaptured3DViewCard).join('')}
    </div>

    <div class="page-break"></div>
    <h3 style="margin-top:0;">Caractéristiques détaillées de tous les ouvrants (${enrichedOpenings.length})</h3>
    <table class="openings-table">
      <thead>
        <tr>
          <th style="width:36px">Réf.</th>
          <th>Désignation &amp; Paroi</th>
          <th>Orientation</th>
          <th>Type</th>
          <th class="num">Dimensions</th>
          <th class="num">Surface</th>
          <th>Vitrage (U<sub>g</sub>, S<sub>w</sub>)</th>
          <th>Menuiserie (U<sub>f</sub>)</th>
          <th class="num">U<sub>w</sub></th>
          <th>Protections &amp; VMC</th>
        </tr>
      </thead>
      <tbody>
        ${openingRowsHtml}
        <tr class="summary-row">
          <td colspan="5"><strong>Total ouvrants (${enrichedOpenings.length} unités)</strong></td>
          <td class="num"><strong>${fmt(totalOpeningsAreaM2, 2)} m²</strong></td>
          <td colspan="2">Coefficient U<sub>w</sub> moyen pondéré par surface</td>
          <td class="num"><strong>${fmt(weightedUw, 2)}</strong></td>
          <td></td>
        </tr>
      </tbody>
    </table>

    <section class="keep-together">
      <h3>Synthèse des surfaces vitrées par orientation</h3>
      <table>
        <thead>
          <tr>
            <th>Orientation</th>
            <th class="num">Nombre d’ouvrants</th>
            <th class="num">Surface totale</th>
            <th class="num">U<sub>w</sub> moyen pondéré</th>
            <th class="num">Facteur solaire S<sub>w</sub> moyen</th>
          </tr>
        </thead>
        <tbody>
          ${openingOrientRowsHtml}
        </tbody>
      </table>

      <div class="footer-note">
        Dossier Descriptif du Bâti — ${escHtml(scenario.name)} · Établi le ${escHtml(
          nowStr
        )} · Relevés géométriques, composition des parois et inventaire des ouvrants.
      </div>
    </section>
  </div>
</body>
</html>`;
}

/**
 * Ouvre le Dossier Technique Bâti (Entreprise PAC) dans une fenêtre prête à imprimer / enregistrer en PDF.
 */
export function openPrintableContractorDossier(
  scenario: HouseScenario,
  report: ScenarioThermalReport,
  customMaterials: MaterialDef[] = []
): void {
  const html = buildContractorDossierHtml(scenario, report, customMaterials);
  const win = window.open('', '_blank', 'width=1020,height=840');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    window.setTimeout(() => {
      try {
        win.print();
      } catch {
        // L'utilisateur peut cliquer sur le bouton « Imprimer / Enregistrer en PDF » en haut
      }
    }, 450);
    return;
  }

  // Fallback si le bloqueur de pop-ups empêche window.open : téléchargement du HTML prêt à imprimer
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Dossier-Bati-PAC-${scenario.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '-')}.html`;
  a.click();
  URL.revokeObjectURL(url);
}
