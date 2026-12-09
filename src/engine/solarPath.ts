export type SolarSeasonPreset = 'summer' | 'equinox' | 'winter';

export interface SolarPosition3D {
  /** Hauteur angulaire au-dessus de l'horizon (degrés, négatif = nuit) */
  altitudeDeg: number;
  /** Azimut géographique (degrés : 0° = Nord, 90° = Est, 180° = Sud, 270° = Ouest) */
  azimuthDeg: number;
  /** Position dans le repère 3D (Nord = -Z, Sud = +Z, Est = +X, Ouest = -X) */
  x: number;
  y: number;
  z: number;
  isDaylight: boolean;
}

export const SOLAR_SEASON_DECLINATION_DEG: Record<SolarSeasonPreset, number> = {
  summer: 23.44, // Solstice d'été (21 juin)
  equinox: 0.0, // Équinoxes (21 mars / 21 sept.)
  winter: -23.44, // Solstice d'hiver (21 décembre)
};

/** Estime une latitude représentative en France selon le code département (défaut ~44.8° Bordeaux) */
export function getLatitudeForDepartment(deptCode?: string): number {
  if (!deptCode) return 44.84;
  const num = parseInt(deptCode, 10);
  if (Number.isNaN(num)) return 44.84;
  // Nord / Hauts-de-France / Île-de-France / Grand Est
  if ([59, 62, 80, 2, 60, 76, 8, 57, 67, 54, 55, 51].includes(num)) return 49.5;
  if ([75, 77, 78, 91, 92, 93, 94, 95, 14, 27, 50, 29, 22, 35, 56].includes(num)) return 48.6;
  // Sud / Méditerranée / Corse / Pyrénées
  if ([6, 11, 13, 30, 34, 66, 83, 84, 20].includes(num)) return 43.4;
  if ([31, 32, 40, 64, 65, 9].includes(num)) return 43.6;
  // Nouvelle-Aquitaine / Bordeaux / Centre-Ouest / Auvergne-Rhône-Alpes
  if ([33, 17, 16, 24, 47, 19, 87, 63, 69, 38, 73, 74].includes(num)) return 44.9;
  return 46.2;
}

/**
 * Calcule la position astronomique exacte du soleil (hauteur, azimut et coordonnées 3D sur une sphère de rayon `radius`)
 * pour une latitude donnée, une saison (déclinaison) et une heure solaire vraie (ex. 12.0 = midi solaire, plein Sud).
 */
export function computeSolarPosition3D(
  latitudeDeg: number,
  season: SolarSeasonPreset,
  solarHour: number,
  radius = 18
): SolarPosition3D {
  const latRad = (latitudeDeg * Math.PI) / 180;
  const decRad = (SOLAR_SEASON_DECLINATION_DEG[season] * Math.PI) / 180;
  // Angle horaire H : -15°/h le matin, 0° à midi solaire, +15°/h l'après-midi
  const hourAngleRad = (((solarHour - 12) * 15) * Math.PI) / 180;

  const sinAlt =
    Math.sin(latRad) * Math.sin(decRad) +
    Math.cos(latRad) * Math.cos(decRad) * Math.cos(hourAngleRad);
  const clampedSinAlt = Math.max(-1, Math.min(1, sinAlt));
  const altRad = Math.asin(clampedSinAlt);
  const cosAlt = Math.max(1e-5, Math.cos(altRad));

  // Azimut mesuré depuis le Nord (0° = N, 90° = E, 180° = S, 270° = O)
  const cosAz = (Math.sin(decRad) - Math.sin(latRad) * clampedSinAlt) / (Math.cos(latRad) * cosAlt);
  const clampedCosAz = Math.max(-1, Math.min(1, cosAz));
  let azRad = Math.acos(clampedCosAz);
  if (hourAngleRad > 0) {
    // Après-midi : côté Ouest (180°..360°)
    azRad = 2 * Math.PI - azRad;
  }

  const x = radius * Math.cos(altRad) * Math.sin(azRad);
  const y = radius * Math.sin(altRad);
  const z = -radius * Math.cos(altRad) * Math.cos(azRad);

  return {
    altitudeDeg: (altRad * 180) / Math.PI,
    azimuthDeg: ((azRad * 180) / Math.PI + 360) % 360,
    x,
    y,
    z,
    isDaylight: altRad > 0.01,
  };
}

/**
 * Génère les points d'arc diurne (au-dessus de l'horizon) d'une saison pour tracer la course du soleil en 3D.
 */
export function computeSolarArcPoints(
  latitudeDeg: number,
  season: SolarSeasonPreset,
  radius = 18,
  stepHours = 0.25
): Array<{ hour: number; pos: SolarPosition3D }> {
  const pts: Array<{ hour: number; pos: SolarPosition3D }> = [];
  for (let h = 4; h <= 20; h += stepHours) {
    const pos = computeSolarPosition3D(latitudeDeg, season, h, radius);
    if (pos.altitudeDeg >= 0) {
      pts.push({ hour: Math.round(h * 100) / 100, pos });
    }
  }
  return pts;
}
