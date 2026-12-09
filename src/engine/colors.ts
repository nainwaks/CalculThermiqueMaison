/**
 * Utilitaires de palettes chromatiques pour le mode « caméra thermique » 3D
 */

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
  );
}

function sampleGradient(stops: Array<[number, [number, number, number]]>, t: number): string {
  const x = Math.max(0, Math.min(1, t));
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (x >= t0 && x <= t1) {
      const local = t1 === t0 ? 0 : (x - t0) / (t1 - t0);
      return rgbToHex(lerp(c0[0], c1[0], local), lerp(c0[1], c1[1], local), lerp(c0[2], c1[2], local));
    }
  }
  const last = stops[stops.length - 1][1];
  return rgbToHex(last[0], last[1], last[2]);
}

// Palette caméra thermique : bleu froid -> cyan -> vert -> jaune -> orange -> rouge critique
const HEAT_LOSS_STOPS: Array<[number, [number, number, number]]> = [
  [0.0, [30, 64, 175]],   // Bleu profond (0 W/m² - mitoyen / très isolé)
  [0.2, [14, 165, 233]],  // Cyan (très bon)
  [0.4, [34, 197, 94]],   // Vert (correct)
  [0.65, [234, 179, 8]],  // Jaune (moyen)
  [0.85, [249, 115, 22]], // Orange (fortes pertes)
  [1.0, [220, 38, 38]],   // Rouge (passoire thermique)
];

/**
 * Couleur pour une densité de déperdition en W/m² (échelle 0 à 45 W/m² par défaut)
 */
export function getHeatLossColor(lossPerM2: number, maxRef = 45): string {
  if (lossPerM2 <= 0.01) return '#1e3a8a';
  return sampleGradient(HEAT_LOSS_STOPS, lossPerM2 / maxRef);
}

// Palette déphasage été : rouge (< 4h) -> orange (6h) -> jaune (8h) -> vert (10h) -> cyan/bleu (>= 13h)
const PHASE_SHIFT_STOPS: Array<[number, [number, number, number]]> = [
  [0.0, [220, 38, 38]],   // Rouge (< 4h)
  [0.3, [249, 115, 22]],  // Orange (6h)
  [0.55, [234, 179, 8]],  // Jaune (8.5h)
  [0.78, [34, 197, 94]],  // Vert (11h)
  [1.0, [14, 165, 233]],  // Bleu frais (>= 13h)
];

/**
 * Couleur pour le déphasage thermique en heures (échelle 2h à 14h)
 */
export function getPhaseShiftColor(hours: number): string {
  const norm = (hours - 2) / 12;
  return sampleGradient(PHASE_SHIFT_STOPS, norm);
}

export function getPhaseShiftBadgeClass(rating: 'faible' | 'moyen' | 'bon' | 'excellent'): string {
  switch (rating) {
    case 'excellent':
      return 'bg-sky-500/20 text-sky-300 border-sky-500/40';
    case 'bon':
      return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
    case 'moyen':
      return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
    case 'faible':
      return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
  }
}
