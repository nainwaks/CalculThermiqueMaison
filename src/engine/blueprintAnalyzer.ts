import {
  FloorBlueprint,
  FloorIndex,
  InteriorDoor,
  RoomUsageType,
  RoomZone,
} from '../types/pacLayout';
import { HouseScenario } from '../types/thermal';
import { computeSharedWalls, getVolumeFootprintRect, getVolumesForFloor } from './pacLayoutEngine';

export interface BlueprintAnalysisOptions {
  /** Seuil de luminance (0-255) en dessous duquel un pixel est considéré comme mur (défaut 155) */
  wallThreshold?: number;
  /** Surface minimale d'une pièce détectée en m² (défaut 2.2) */
  minAreaM2?: number;
  /** Rayon de fermeture des portes en mètres pour isoler les pièces (défaut 0.45 m => ferme jusqu'à ~0.95 m) */
  doorCloseRadiusM?: number;
}

export interface BlueprintAnalysisResult {
  rooms: RoomZone[];
  doors: InteriorDoor[];
  wallCoveragePct: number;
}

/** Transforme une coordonnée normalisée (u, v in [0..1]) de l'image de plan en coordonnées monde (x, z) */
export function imageUvToWorld(
  u: number,
  v: number,
  bp: FloorBlueprint
): { x: number; z: number } {
  const wM = bp.widthM;
  const hM = bp.widthM * bp.aspectRatio;
  const localX = ((bp.flipX ? 1 - u : u) - 0.5) * wM;
  const localZ = (v - 0.5) * hM;
  const rad = ((bp.rotationDeg || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: bp.offsetX + localX * cos - localZ * sin,
    z: bp.offsetZ + localX * sin + localZ * cos,
  };
}

/** Transforme une coordonnée monde (x, z) en coordonnée normalisée (u, v in [0..1]) sur l'image de plan */
export function worldToImageUv(
  x: number,
  z: number,
  bp: FloorBlueprint
): { u: number; v: number } {
  const dx = x - bp.offsetX;
  const dz = z - bp.offsetZ;
  const rad = (-(bp.rotationDeg || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const localX = dx * cos - dz * sin;
  const localZ = dx * sin + dz * cos;
  const wM = Math.max(0.5, bp.widthM);
  const hM = Math.max(0.5, bp.widthM * bp.aspectRatio);
  const rawU = localX / wM + 0.5;
  const u = bp.flipX ? 1 - rawU : rawU;
  const v = localZ / hM + 0.5;
  return { u, v };
}

/** Supprime les pixels sombres isolés (bruit, caractères fins isolés) */
function denoiseWallMask(mask: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const idx = y * w + x;
      if (!mask[idx]) continue;
      let neighbors = 0;
      if (mask[idx - 1]) neighbors += 1;
      if (mask[idx + 1]) neighbors += 1;
      if (mask[idx - w]) neighbors += 1;
      if (mask[idx + w]) neighbors += 1;
      if (mask[idx - w - 1]) neighbors += 1;
      if (mask[idx - w + 1]) neighbors += 1;
      if (mask[idx + w - 1]) neighbors += 1;
      if (mask[idx + w + 1]) neighbors += 1;
      if (neighbors >= 2) out[idx] = 1;
    }
  }
  return out;
}

/** Dilatation morphologique rapide (séparable horizontal + vertical) pour refermer les baies de portes */
function dilateMask(mask: Uint8Array, w: number, h: number, radiusPx: number): Uint8Array {
  if (radiusPx <= 0) return new Uint8Array(mask);
  const temp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);

  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    let lastWall = -9999;
    for (let x = 0; x < w; x += 1) {
      if (mask[row + x]) lastWall = x;
      if (x - lastWall <= radiusPx) temp[row + x] = 1;
    }
    lastWall = 999999;
    for (let x = w - 1; x >= 0; x -= 1) {
      if (mask[row + x]) lastWall = x;
      if (lastWall - x <= radiusPx) temp[row + x] = 1;
    }
  }

  for (let x = 0; x < w; x += 1) {
    let lastWall = -9999;
    for (let y = 0; y < h; y += 1) {
      if (temp[y * w + x]) lastWall = y;
      if (y - lastWall <= radiusPx) out[y * w + x] = 1;
    }
    lastWall = 999999;
    for (let y = h - 1; y >= 0; y -= 1) {
      if (temp[y * w + x]) lastWall = y;
      if (lastWall - y <= radiusPx) out[y * w + x] = 1;
    }
  }

  return out;
}

/** Deviner le type d'usage probable d'une pièce à partir de sa surface et de son étage */
function guessRoomType(
  areaM2: number,
  aspect: number,
  floorIndex: FloorIndex
): { type: RoomUsageType; namePrefix: string; heated: boolean } {
  if (aspect >= 2.6 && areaM2 < 14) {
    return { type: 'hallway', namePrefix: 'Couloir / Dégagement', heated: true };
  }
  if (areaM2 >= 20 && floorIndex === 0) {
    return { type: 'living', namePrefix: 'Séjour / Pièce de vie', heated: true };
  }
  if (areaM2 < 5.5) {
    return { type: 'bathroom', namePrefix: 'SDB / WC', heated: true };
  }
  if (areaM2 < 9.5 && floorIndex === 0) {
    return { type: 'kitchen', namePrefix: 'Cuisine / Bureau', heated: true };
  }
  return { type: 'bedroom', namePrefix: floorIndex === 1 ? 'Chambre' : 'Pièce', heated: true };
}

/** Aimante les bords des pièces détectées entre elles pour obtenir des murs parfaitement jointifs */
export function snapDetectedRooms(rooms: RoomZone[], snapTolM = 0.35): RoomZone[] {
  const result = rooms.map((r) => ({ ...r }));

  // Collecter les coordonnées d'arêtes X et Z
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i < result.length; i += 1) {
      const a = result[i];
      let ax0 = a.x - a.width / 2;
      let ax1 = a.x + a.width / 2;
      let az0 = a.z - a.depth / 2;
      let az1 = a.z + a.depth / 2;

      for (let j = 0; j < result.length; j += 1) {
        if (i === j) continue;
        const b = result[j];
        const bx0 = b.x - b.width / 2;
        const bx1 = b.x + b.width / 2;
        const bz0 = b.z - b.depth / 2;
        const bz1 = b.z + b.depth / 2;

        // Si les pièces se chevauchent en Z, aimanter leurs bords X adjacents
        if (Math.min(az1, bz1) - Math.max(az0, bz0) > 0.3) {
          if (Math.abs(ax1 - bx0) <= snapTolM && Math.abs(ax1 - bx0) > 0.01) {
            const mid = (ax1 + bx0) / 2;
            ax1 = mid;
          } else if (Math.abs(ax0 - bx1) <= snapTolM && Math.abs(ax0 - bx1) > 0.01) {
            const mid = (ax0 + bx1) / 2;
            ax0 = mid;
          }
        }
        // Si les pièces se chevauchent en X, aimanter leurs bords Z adjacents
        if (Math.min(ax1, bx1) - Math.max(ax0, bx0) > 0.3) {
          if (Math.abs(az1 - bz0) <= snapTolM && Math.abs(az1 - bz0) > 0.01) {
            const mid = (az1 + bz0) / 2;
            az1 = mid;
          } else if (Math.abs(az0 - bz1) <= snapTolM && Math.abs(az0 - bz1) > 0.01) {
            const mid = (az0 + bz1) / 2;
            az0 = mid;
          }
        }
      }

      const w = Math.max(0.8, ax1 - ax0);
      const d = Math.max(0.8, az1 - az0);
      result[i] = {
        ...a,
        x: Math.round(((ax0 + ax1) / 2) * 100) / 100,
        z: Math.round(((az0 + az1) / 2) * 100) / 100,
        width: Math.round(w * 100) / 100,
        depth: Math.round(d * 100) / 100,
      };
    }
  }
  return result;
}

/**
 * Cœur purement algorithmique (testable sans DOM) :
 * À partir d'un masque binaire de murs (1 = mur, 0 = vide), extrait les pièces fermées,
 * les aimante entre elles et détecte automatiquement les portes/passages dans les murs partagés.
 */
export function extractRoomsAndDoorsFromMask(
  rawWallMask: Uint8Array,
  gridW: number,
  gridH: number,
  blueprint: FloorBlueprint,
  floorIndex: FloorIndex,
  footprintBounds?: { minX: number; maxX: number; minZ: number; maxZ: number } | null,
  options?: BlueprintAnalysisOptions
): BlueprintAnalysisResult {
  const minAreaM2 = options?.minAreaM2 ?? 2.2;
  const doorCloseRadiusM = options?.doorCloseRadiusM ?? 0.45;
  const pxPerMeter = gridW / Math.max(1, blueprint.widthM);
  const closeRadiusPx = Math.max(1, Math.min(10, Math.round(doorCloseRadiusM * pxPerMeter)));

  const cleanWall = denoiseWallMask(rawWallMask, gridW, gridH);
  const closedWall = dilateMask(cleanWall, gridW, gridH, closeRadiusPx);

  let wallPixels = 0;
  for (let i = 0; i < cleanWall.length; i += 1) {
    if (cleanWall[i]) wallPixels += 1;
  }
  const wallCoveragePct = Math.round((wallPixels / Math.max(1, gridW * gridH)) * 1000) / 10;

  // Composantes connexes des espaces libres (0 dans closedWall)
  const visited = new Uint8Array(gridW * gridH);
  const queue = new Int32Array(gridW * gridH);
  const rawRooms: RoomZone[] = [];

  const countsByType: Record<string, number> = {};

  for (let sy = 0; sy < gridH; sy += 1) {
    for (let sx = 0; sx < gridW; sx += 1) {
      const startIdx = sy * gridW + sx;
      if (closedWall[startIdx] || visited[startIdx]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      visited[startIdx] = 1;

      let touchesBorder = false;
      let minX = sx;
      let maxX = sx;
      let minY = sy;
      let maxY = sy;
      let count = 0;

      while (head < tail) {
        const idx = queue[head++];
        const cx = idx % gridW;
        const cy = (idx - cx) / gridW;
        count += 1;
        if (cx === 0 || cy === 0 || cx === gridW - 1 || cy === gridH - 1) {
          touchesBorder = true;
        }
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        // 4-voisins
        if (cx > 0 && !closedWall[idx - 1] && !visited[idx - 1]) {
          visited[idx - 1] = 1;
          queue[tail++] = idx - 1;
        }
        if (cx < gridW - 1 && !closedWall[idx + 1] && !visited[idx + 1]) {
          visited[idx + 1] = 1;
          queue[tail++] = idx + 1;
        }
        if (cy > 0 && !closedWall[idx - gridW] && !visited[idx - gridW]) {
          visited[idx - gridW] = 1;
          queue[tail++] = idx - gridW;
        }
        if (cy < gridH - 1 && !closedWall[idx + gridW] && !visited[idx + gridW]) {
          visited[idx + gridW] = 1;
          queue[tail++] = idx + gridW;
        }
      }

      if (touchesBorder) continue;

      // Ré-élargir la boîte de closeRadiusPx pour retrouver les axes des murs
      const ex0 = Math.max(0, minX - closeRadiusPx);
      const ex1 = Math.min(gridW - 1, maxX + closeRadiusPx);
      const ey0 = Math.max(0, minY - closeRadiusPx);
      const ey1 = Math.min(gridH - 1, maxY + closeRadiusPx);

      const p00 = imageUvToWorld(ex0 / gridW, ey0 / gridH, blueprint);
      const p11 = imageUvToWorld(ex1 / gridW, ey1 / gridH, blueprint);
      const p10 = imageUvToWorld(ex1 / gridW, ey0 / gridH, blueprint);
      const p01 = imageUvToWorld(ex0 / gridW, ey1 / gridH, blueprint);

      const wx0 = Math.min(p00.x, p11.x, p10.x, p01.x);
      const wx1 = Math.max(p00.x, p11.x, p10.x, p01.x);
      const wz0 = Math.min(p00.z, p11.z, p10.z, p01.z);
      const wz1 = Math.max(p00.z, p11.z, p10.z, p01.z);

      const widthM = wx1 - wx0;
      const depthM = wz1 - wz0;
      const boxAreaM2 = widthM * depthM;
      const pixelAreaM2 = count / (pxPerMeter * pxPerMeter);

      if (boxAreaM2 < minAreaM2 || pixelAreaM2 < minAreaM2 * 0.35) continue;
      if (widthM < 0.85 || depthM < 0.85) continue;

      const cxW = (wx0 + wx1) / 2;
      const czW = (wz0 + wz1) / 2;

      // Exclure les faux positifs très loin en dehors de l'emprise 3D
      if (footprintBounds) {
        const margin = 1.6;
        if (
          cxW < footprintBounds.minX - margin ||
          cxW > footprintBounds.maxX + margin ||
          czW < footprintBounds.minZ - margin ||
          czW > footprintBounds.maxZ + margin
        ) {
          continue;
        }
      }

      const aspect = Math.max(widthM, depthM) / Math.max(0.5, Math.min(widthM, depthM));
      const guess = guessRoomType(boxAreaM2, aspect, floorIndex);
      countsByType[guess.namePrefix] = (countsByType[guess.namePrefix] ?? 0) + 1;
      const idxLabel = countsByType[guess.namePrefix];
      const name = idxLabel > 1 ? `${guess.namePrefix} ${idxLabel}` : guess.namePrefix;

      rawRooms.push({
        id: `room_auto_${floorIndex}_${rawRooms.length + 1}`,
        name,
        floorIndex,
        type: guess.type,
        x: Math.round(cxW * 100) / 100,
        z: Math.round(czW * 100) / 100,
        width: Math.round(widthM * 100) / 100,
        depth: Math.round(depthM * 100) / 100,
        heated: guess.heated,
      });
    }
  }

  // Trier par surface décroissante et limiter à 14 pièces max par étage
  rawRooms.sort((a, b) => b.width * b.depth - a.width * a.depth);
  const rooms = snapDetectedRooms(rawRooms.slice(0, 14), 0.35);

  // Détecter automatiquement les ouvertures (portes / passages) le long des murs partagés
  const sharedWalls = computeSharedWalls(rooms, floorIndex, 0.35);
  const doors: InteriorDoor[] = [];

  for (const sw of sharedWalls) {
    const steps = Math.max(6, Math.round(sw.lengthM * 12));
    const bandHalfPx = Math.max(2, Math.round(0.22 * pxPerMeter));
    const isGapAt: boolean[] = [];

    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const wx = sw.x1 + (sw.x2 - sw.x1) * t;
      const wz = sw.z1 + (sw.z2 - sw.z1) * t;
      const { u, v } = worldToImageUv(wx, wz, blueprint);
      const px = Math.round(u * gridW);
      const py = Math.round(v * gridH);

      // Vérifie s'il y a un pixel de mur dans une petite bande perpendiculaire à la cloison
      let hasWall = false;
      for (let d = -bandHalfPx; d <= bandHalfPx; d += 1) {
        const sx = sw.orientation === 'vertical' ? px + d : px;
        const sy = sw.orientation === 'vertical' ? py : py + d;
        if (sx >= 0 && sx < gridW && sy >= 0 && sy < gridH) {
          if (cleanWall[sy * gridW + sx]) {
            hasWall = true;
            break;
          }
        }
      }
      isGapAt.push(!hasWall);
    }

    // Trouver le plus grand segment continu sans mur (ouverture de porte)
    let bestStart = -1;
    let bestLen = 0;
    let curStart = -1;
    for (let s = 0; s <= steps; s += 1) {
      if (isGapAt[s]) {
        if (curStart < 0) curStart = s;
        const len = s - curStart + 1;
        if (len > bestLen) {
          bestLen = len;
          bestStart = curStart;
        }
      } else {
        curStart = -1;
      }
    }

    const gapWidthM = (bestLen / steps) * sw.lengthM;
    if (bestStart >= 0 && gapWidthM >= 0.55 && gapWidthM <= Math.min(3.5, sw.lengthM * 0.95)) {
      const midT = (bestStart + bestLen / 2) / steps;
      const dx = sw.x1 + (sw.x2 - sw.x1) * midT;
      const dz = sw.z1 + (sw.z2 - sw.z1) * midT;
      doors.push({
        id: `door_auto_${floorIndex}_${doors.length + 1}`,
        floorIndex,
        x: Math.round(dx * 100) / 100,
        z: Math.round(dz * 100) / 100,
        widthM: Math.round(Math.max(0.75, Math.min(2.6, gapWidthM)) * 100) / 100,
        orientation: sw.orientation,
        kind: gapWidthM >= 1.25 ? 'open_arch' : 'door',
        roomAId: sw.roomAId,
        roomBId: sw.roomBId,
      });
    }
  }

  return { rooms, doors, wallCoveragePct };
}

/**
 * Cœur testable de la « Baguette magique » : détecte la pièce contenant un point cliqué (worldX, worldZ).
 */
export function floodFillRoomFromMask(
  rawWallMask: Uint8Array,
  gridW: number,
  gridH: number,
  blueprint: FloorBlueprint,
  worldX: number,
  worldZ: number,
  floorIndex: FloorIndex,
  options?: BlueprintAnalysisOptions
): RoomZone | null {
  const doorCloseRadiusM = options?.doorCloseRadiusM ?? 0.45;
  const pxPerMeter = gridW / Math.max(1, blueprint.widthM);
  const closeRadiusPx = Math.max(1, Math.min(10, Math.round(doorCloseRadiusM * pxPerMeter)));

  const cleanWall = denoiseWallMask(rawWallMask, gridW, gridH);
  const closedWall = dilateMask(cleanWall, gridW, gridH, closeRadiusPx);

  const { u, v } = worldToImageUv(worldX, worldZ, blueprint);
  const cx0 = Math.round(u * gridW);
  const cy0 = Math.round(v * gridH);
  if (cx0 < 1 || cx0 >= gridW - 1 || cy0 < 1 || cy0 >= gridH - 1) return null;

  // Trouver un pixel libre autour du clic (au cas où l'utilisateur clique sur un texte)
  let seedIdx = -1;
  for (let r = 0; r <= 5 && seedIdx < 0; r += 1) {
    for (let dy = -r; dy <= r && seedIdx < 0; dy += 1) {
      for (let dx = -r; dx <= r && seedIdx < 0; dx += 1) {
        const nx = cx0 + dx;
        const ny = cy0 + dy;
        if (nx > 0 && nx < gridW - 1 && ny > 0 && ny < gridH - 1) {
          const idx = ny * gridW + nx;
          if (!closedWall[idx]) seedIdx = idx;
        }
      }
    }
  }
  if (seedIdx < 0) return null;

  const visited = new Uint8Array(gridW * gridH);
  const queue = new Int32Array(gridW * gridH);
  let head = 0;
  let tail = 0;
  queue[tail++] = seedIdx;
  visited[seedIdx] = 1;

  let minX = gridW;
  let maxX = 0;
  let minY = gridH;
  let maxY = 0;
  let touchesBorder = false;

  while (head < tail) {
    const idx = queue[head++];
    const cx = idx % gridW;
    const cy = (idx - cx) / gridW;
    if (cx === 0 || cy === 0 || cx === gridW - 1 || cy === gridH - 1) touchesBorder = true;
    if (cx < minX) minX = cx;
    if (cx > maxX) maxX = cx;
    if (cy < minY) minY = cy;
    if (cy > maxY) maxY = cy;

    if (cx > 0 && !closedWall[idx - 1] && !visited[idx - 1]) {
      visited[idx - 1] = 1;
      queue[tail++] = idx - 1;
    }
    if (cx < gridW - 1 && !closedWall[idx + 1] && !visited[idx + 1]) {
      visited[idx + 1] = 1;
      queue[tail++] = idx + 1;
    }
    if (cy > 0 && !closedWall[idx - gridW] && !visited[idx - gridW]) {
      visited[idx - gridW] = 1;
      queue[tail++] = idx - gridW;
    }
    if (cy < gridH - 1 && !closedWall[idx + gridW] && !visited[idx + gridW]) {
      visited[idx + gridW] = 1;
      queue[tail++] = idx + gridW;
    }
  }

  if (touchesBorder) return null;

  const ex0 = Math.max(0, minX - closeRadiusPx);
  const ex1 = Math.min(gridW - 1, maxX + closeRadiusPx);
  const ey0 = Math.max(0, minY - closeRadiusPx);
  const ey1 = Math.min(gridH - 1, maxY + closeRadiusPx);

  const p00 = imageUvToWorld(ex0 / gridW, ey0 / gridH, blueprint);
  const p11 = imageUvToWorld(ex1 / gridW, ey1 / gridH, blueprint);
  const p10 = imageUvToWorld(ex1 / gridW, ey0 / gridH, blueprint);
  const p01 = imageUvToWorld(ex0 / gridW, ey1 / gridH, blueprint);

  const wx0 = Math.min(p00.x, p11.x, p10.x, p01.x);
  const wx1 = Math.max(p00.x, p11.x, p10.x, p01.x);
  const wz0 = Math.min(p00.z, p11.z, p10.z, p01.z);
  const wz1 = Math.max(p00.z, p11.z, p10.z, p01.z);

  const widthM = Math.max(0.9, wx1 - wx0);
  const depthM = Math.max(0.9, wz1 - wz0);
  const areaM2 = widthM * depthM;
  const aspect = Math.max(widthM, depthM) / Math.min(widthM, depthM);
  const guess = guessRoomType(areaM2, aspect, floorIndex);

  return {
    id: `room_magic_${Date.now().toString(36)}`,
    name: guess.namePrefix,
    floorIndex,
    type: guess.type,
    x: Math.round(((wx0 + wx1) / 2) * 100) / 100,
    z: Math.round(((wz0 + wz1) / 2) * 100) / 100,
    width: Math.round(widthM * 100) / 100,
    depth: Math.round(depthM * 100) / 100,
    heated: guess.heated,
  };
}

/** Charge le fond de plan dans un canvas hors-écran et produit le masque binaire de murs */
function loadBlueprintWallMask(
  blueprint: FloorBlueprint,
  wallThreshold = 155
): Promise<{ mask: Uint8Array; gridW: number; gridH: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('Impossible de lire l’image du plan'));
    img.onload = () => {
      const gridW = 240;
      const gridH = Math.max(80, Math.round(gridW * (img.height / Math.max(1, img.width))));
      const canvas = document.createElement('canvas');
      canvas.width = gridW;
      canvas.height = gridH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Contexte Canvas 2D indisponible'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, gridW, gridH);
      ctx.drawImage(img, 0, 0, gridW, gridH);
      const data = ctx.getImageData(0, 0, gridW, gridH).data;
      const mask = new Uint8Array(gridW * gridH);
      for (let i = 0; i < gridW * gridH; i += 1) {
        const r = data[i * 4];
        const g = data[i * 4 + 1];
        const b = data[i * 4 + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        if (luma < wallThreshold) mask[i] = 1;
      }
      resolve({ mask, gridW, gridH });
    };
    img.src = blueprint.dataUrl;
  });
}

function getFootprintBoundsForFloor(scenario: HouseScenario, floorIndex: FloorIndex) {
  const vols = getVolumesForFloor(scenario, floorIndex);
  if (vols.length === 0) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const v of vols) {
    const r = getVolumeFootprintRect(v);
    if (r.x0 < minX) minX = r.x0;
    if (r.x1 > maxX) maxX = r.x1;
    if (r.z0 < minZ) minZ = r.z0;
    if (r.z1 > maxZ) maxZ = r.z1;
  }
  return { minX, maxX, minZ, maxZ };
}

/** Analyse automatique complète d'un plan image calibré pour générer pièces + portes */
export async function analyzeBlueprintImage(
  blueprint: FloorBlueprint,
  scenario: HouseScenario,
  floorIndex: FloorIndex,
  options?: BlueprintAnalysisOptions
): Promise<BlueprintAnalysisResult> {
  const { mask, gridW, gridH } = await loadBlueprintWallMask(
    blueprint,
    options?.wallThreshold ?? 155
  );
  const bounds = getFootprintBoundsForFloor(scenario, floorIndex);
  return extractRoomsAndDoorsFromMask(mask, gridW, gridH, blueprint, floorIndex, bounds, options);
}

/** Baguette magique : détecte la pièce sous un clic (worldX, worldZ) sur le plan image */
export async function detectRoomAtPoint(
  blueprint: FloorBlueprint,
  worldX: number,
  worldZ: number,
  floorIndex: FloorIndex,
  options?: BlueprintAnalysisOptions
): Promise<RoomZone | null> {
  const { mask, gridW, gridH } = await loadBlueprintWallMask(
    blueprint,
    options?.wallThreshold ?? 155
  );
  return floodFillRoomFromMask(
    mask,
    gridW,
    gridH,
    blueprint,
    worldX,
    worldZ,
    floorIndex,
    options
  );
}
