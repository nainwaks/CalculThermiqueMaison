import { DailyTempPoint } from '../types/thermal';

/**
 * Série journalière calibrée sur la climatologie réelle de l'été 2026
 * à la station Météo-France / Infoclimat 07510 — Bordeaux-Mérignac (LFBD) :
 * - Juin 2026 : TM ≈ 23,9 °C (+4,0 °C), vigilance rouge canicule 21–24 juin, record absolu 42,5 °C le 23 juin
 * - Juillet 2026 : TM ≈ 26,2 °C (+4,5 °C), canicules 6–12 juil. (40,8 °C) et 28–30 juil. (40,7 °C)
 * - Août 2026 : TM ≈ 24,6 °C (+2,6 °C), canicule 11–15 août (41,4 °C le 13 août)
 * - Septembre 2026 : TM ≈ 21,5 °C (+2,7 °C), pic tardif 36,4 °C le 4 septembre
 * - Total JJA : TM ≈ 24,9 °C, 7 jours ≥ 40 °C
 */
export const BORDEAUX_MERIGNAC_2026_DAYS: DailyTempPoint[] = [
  // --- JUIN 2026 (30 jours, TM ≈ 23.9 °C, pic 42.5 °C le 23 juin, 2 jours ≥ 40 °C) ---
  { month: 6, day: 1, tMin: 14.2, tMax: 25.4 },
  { month: 6, day: 2, tMin: 14.8, tMax: 26.8 },
  { month: 6, day: 3, tMin: 15.1, tMax: 27.5 },
  { month: 6, day: 4, tMin: 14.5, tMax: 24.6 },
  { month: 6, day: 5, tMin: 13.8, tMax: 23.8 },
  { month: 6, day: 6, tMin: 14.6, tMax: 26.2 },
  { month: 6, day: 7, tMin: 15.8, tMax: 28.4 },
  { month: 6, day: 8, tMin: 16.4, tMax: 29.6 },
  { month: 6, day: 9, tMin: 17.1, tMax: 30.8 },
  { month: 6, day: 10, tMin: 17.6, tMax: 31.5 },
  { month: 6, day: 11, tMin: 18.0, tMax: 32.2 },
  { month: 6, day: 12, tMin: 18.4, tMax: 31.0 },
  { month: 6, day: 13, tMin: 17.2, tMax: 28.9 },
  { month: 6, day: 14, tMin: 16.5, tMax: 27.8 },
  { month: 6, day: 15, tMin: 16.9, tMax: 29.4 },
  { month: 6, day: 16, tMin: 17.8, tMax: 31.6 },
  { month: 6, day: 17, tMin: 18.6, tMax: 33.4 },
  { month: 6, day: 18, tMin: 19.5, tMax: 35.2 },
  { month: 6, day: 19, tMin: 20.4, tMax: 36.8 },
  { month: 6, day: 20, tMin: 21.6, tMax: 38.5 },
  { month: 6, day: 21, tMin: 22.8, tMax: 39.6 },
  { month: 6, day: 22, tMin: 23.6, tMax: 40.9 },
  { month: 6, day: 23, tMin: 24.4, tMax: 42.5 }, // Record absolu
  { month: 6, day: 24, tMin: 22.5, tMax: 37.8 },
  { month: 6, day: 25, tMin: 19.2, tMax: 31.2 },
  { month: 6, day: 26, tMin: 17.4, tMax: 28.5 },
  { month: 6, day: 27, tMin: 16.8, tMax: 27.9 },
  { month: 6, day: 28, tMin: 17.2, tMax: 29.5 },
  { month: 6, day: 29, tMin: 18.1, tMax: 31.4 },
  { month: 6, day: 30, tMin: 18.8, tMax: 32.6 },

  // --- JUILLET 2026 (31 jours, TM ≈ 26.2 °C, pics 40.8 °C et 40.7 °C, 3 jours ≥ 40 °C) ---
  { month: 7, day: 1, tMin: 19.2, tMax: 33.4 },
  { month: 7, day: 2, tMin: 19.8, tMax: 34.2 },
  { month: 7, day: 3, tMin: 19.5, tMax: 32.8 },
  { month: 7, day: 4, tMin: 18.9, tMax: 31.6 },
  { month: 7, day: 5, tMin: 19.8, tMax: 34.5 },
  { month: 7, day: 6, tMin: 21.4, tMax: 38.2 },
  { month: 7, day: 7, tMin: 23.1, tMax: 40.8 },
  { month: 7, day: 8, tMin: 23.4, tMax: 40.2 },
  { month: 7, day: 9, tMin: 22.6, tMax: 38.9 },
  { month: 7, day: 10, tMin: 21.8, tMax: 37.4 },
  { month: 7, day: 11, tMin: 21.2, tMax: 36.1 },
  { month: 7, day: 12, tMin: 20.5, tMax: 34.8 },
  { month: 7, day: 13, tMin: 18.6, tMax: 30.4 },
  { month: 7, day: 14, tMin: 17.8, tMax: 28.9 },
  { month: 7, day: 15, tMin: 17.5, tMax: 29.2 },
  { month: 7, day: 16, tMin: 18.2, tMax: 30.8 },
  { month: 7, day: 17, tMin: 19.0, tMax: 32.4 },
  { month: 7, day: 18, tMin: 19.6, tMax: 33.6 },
  { month: 7, day: 19, tMin: 20.1, tMax: 34.2 },
  { month: 7, day: 20, tMin: 19.4, tMax: 32.5 },
  { month: 7, day: 21, tMin: 18.5, tMax: 30.6 },
  { month: 7, day: 22, tMin: 18.2, tMax: 29.8 },
  { month: 7, day: 23, tMin: 18.8, tMax: 31.2 },
  { month: 7, day: 24, tMin: 19.4, tMax: 32.8 },
  { month: 7, day: 25, tMin: 20.2, tMax: 34.6 },
  { month: 7, day: 26, tMin: 20.8, tMax: 35.8 },
  { month: 7, day: 27, tMin: 21.6, tMax: 37.2 },
  { month: 7, day: 28, tMin: 22.4, tMax: 39.1 },
  { month: 7, day: 29, tMin: 23.2, tMax: 40.7 },
  { month: 7, day: 30, tMin: 22.0, tMax: 37.5 },
  { month: 7, day: 31, tMin: 19.8, tMax: 32.4 },

  // --- AOÛT 2026 (31 jours, TM ≈ 24.6 °C, pic 41.4 °C le 13 août, 2 jours ≥ 40 °C) ---
  { month: 8, day: 1, tMin: 18.4, tMax: 30.2 },
  { month: 8, day: 2, tMin: 17.8, tMax: 29.4 },
  { month: 8, day: 3, tMin: 17.5, tMax: 28.8 },
  { month: 8, day: 4, tMin: 18.1, tMax: 30.5 },
  { month: 8, day: 5, tMin: 18.8, tMax: 31.8 },
  { month: 8, day: 6, tMin: 19.2, tMax: 32.4 },
  { month: 8, day: 7, tMin: 18.6, tMax: 30.9 },
  { month: 8, day: 8, tMin: 18.0, tMax: 29.6 },
  { month: 8, day: 9, tMin: 18.5, tMax: 31.2 },
  { month: 8, day: 10, tMin: 19.6, tMax: 34.0 },
  { month: 8, day: 11, tMin: 21.2, tMax: 37.4 },
  { month: 8, day: 12, tMin: 22.6, tMax: 39.5 },
  { month: 8, day: 13, tMin: 23.8, tMax: 41.4 },
  { month: 8, day: 14, tMin: 23.2, tMax: 40.3 },
  { month: 8, day: 15, tMin: 21.8, tMax: 37.2 },
  { month: 8, day: 16, tMin: 19.5, tMax: 32.6 },
  { month: 8, day: 17, tMin: 18.2, tMax: 29.8 },
  { month: 8, day: 18, tMin: 17.4, tMax: 28.2 },
  { month: 8, day: 19, tMin: 17.0, tMax: 27.6 },
  { month: 8, day: 20, tMin: 17.6, tMax: 29.2 },
  { month: 8, day: 21, tMin: 18.4, tMax: 31.4 },
  { month: 8, day: 22, tMin: 19.4, tMax: 33.8 },
  { month: 8, day: 23, tMin: 20.2, tMax: 35.2 },
  { month: 8, day: 24, tMin: 19.8, tMax: 33.6 },
  { month: 8, day: 25, tMin: 18.6, tMax: 30.8 },
  { month: 8, day: 26, tMin: 17.6, tMax: 28.4 },
  { month: 8, day: 27, tMin: 16.8, tMax: 27.2 },
  { month: 8, day: 28, tMin: 16.5, tMax: 27.8 },
  { month: 8, day: 29, tMin: 17.2, tMax: 29.5 },
  { month: 8, day: 30, tMin: 18.0, tMax: 31.2 },
  { month: 8, day: 31, tMin: 18.6, tMax: 32.4 },

  // --- SEPTEMBRE 2026 (30 jours, TM ≈ 21.5 °C, pic 36.4 °C le 4 septembre) ---
  { month: 9, day: 1, tMin: 18.8, tMax: 32.8 },
  { month: 9, day: 2, tMin: 19.2, tMax: 33.6 },
  { month: 9, day: 3, tMin: 19.8, tMax: 35.1 },
  { month: 9, day: 4, tMin: 20.4, tMax: 36.4 },
  { month: 9, day: 5, tMin: 19.4, tMax: 33.2 },
  { month: 9, day: 6, tMin: 17.6, tMax: 29.5 },
  { month: 9, day: 7, tMin: 16.4, tMax: 27.8 },
  { month: 9, day: 8, tMin: 15.8, tMax: 26.5 },
  { month: 9, day: 9, tMin: 15.5, tMax: 27.2 },
  { month: 9, day: 10, tMin: 16.2, tMax: 28.8 },
  { month: 9, day: 11, tMin: 16.8, tMax: 30.2 },
  { month: 9, day: 12, tMin: 17.2, tMax: 31.0 },
  { month: 9, day: 13, tMin: 16.6, tMax: 28.9 },
  { month: 9, day: 14, tMin: 15.4, tMax: 26.4 },
  { month: 9, day: 15, tMin: 14.8, tMax: 25.2 },
  { month: 9, day: 16, tMin: 14.2, tMax: 24.5 },
  { month: 9, day: 17, tMin: 14.6, tMax: 25.8 },
  { month: 9, day: 18, tMin: 15.2, tMax: 27.4 },
  { month: 9, day: 19, tMin: 15.8, tMax: 28.6 },
  { month: 9, day: 20, tMin: 15.4, tMax: 27.0 },
  { month: 9, day: 21, tMin: 14.5, tMax: 24.8 },
  { month: 9, day: 22, tMin: 13.8, tMax: 23.6 },
  { month: 9, day: 23, tMin: 13.4, tMax: 22.9 },
  { month: 9, day: 24, tMin: 13.8, tMax: 24.2 },
  { month: 9, day: 25, tMin: 14.2, tMax: 25.4 },
  { month: 9, day: 26, tMin: 14.0, tMax: 24.6 },
  { month: 9, day: 27, tMin: 13.5, tMax: 23.4 },
  { month: 9, day: 28, tMin: 13.0, tMax: 22.5 },
  { month: 9, day: 29, tMin: 12.6, tMax: 21.8 },
  { month: 9, day: 30, tMin: 12.4, tMax: 21.5 },
];

export interface MonthlyCoolingStats {
  month: number;
  label: string;
  avgTempC: number;
  maxTempC: number;
  coolingDays: number;
  djc: number;
}

export interface IntegratedSummerSeries {
  tSummerDesignExt: number;
  recordMaxC: number;
  daysOver35: number;
  daysOver40: number;
  effectiveCoolingDays: number;
  effectiveDjc: number;
  monthly: MonthlyCoolingStats[];
}

const MONTH_LABELS: Record<number, string> = {
  5: 'Mai',
  6: 'Juin',
  7: 'Juillet',
  8: 'Août',
  9: 'Septembre',
  10: 'Octobre',
};

/**
 * Intègre heure par heure (courbe sinusoïdale entre Tmin et Tmax sur 24 h)
 * les degrés-jours de refroidissement (DJC) et jours climatisés pour une consigne donnée.
 */
export function integrateDailySeriesForCooling(
  days: DailyTempPoint[],
  tSummerIndoor: number
): IntegratedSummerSeries {
  if (days.length === 0) {
    return {
      tSummerDesignExt: 36,
      recordMaxC: 36,
      daysOver35: 0,
      daysOver40: 0,
      effectiveCoolingDays: 0,
      effectiveDjc: 0,
      monthly: [],
    };
  }

  let totalDjc = 0;
  let totalCoolingDays = 0;
  let daysOver35 = 0;
  let daysOver40 = 0;
  let recordMaxC = -99;
  const maxList: number[] = [];

  const byMonth = new Map<
    number,
    { sumMean: number; count: number; maxT: number; coolDays: number; djc: number }
  >();

  for (const d of days) {
    const tMean = (d.tMin + d.tMax) / 2;
    const tAmp = Math.max(0, (d.tMax - d.tMin) / 2);

    maxList.push(d.tMax);
    if (d.tMax > recordMaxC) recordMaxC = d.tMax;
    if (d.tMax >= 35) daysOver35 += 1;
    if (d.tMax >= 40) daysOver40 += 1;

    // Intégration horaire sur 24 pas (modèle sinusoïdal diurne standard)
    let degreeHours = 0;
    let hotHours = 0;
    for (let h = 0; h < 24; h++) {
      const tHour = tMean + tAmp * Math.sin(((h - 9) * Math.PI) / 12);
      if (tHour > tSummerIndoor) {
        degreeHours += tHour - tSummerIndoor;
        hotHours += 1;
      }
    }
    const dayDjc = degreeHours / 24;
    // Un jour est compté "climatisé" si Tmax dépasse consigne + 1,5°C (ou au moins 4h au-dessus)
    const isCoolingDay = d.tMax >= tSummerIndoor + 1.5 || hotHours >= 4;

    totalDjc += dayDjc;
    if (isCoolingDay) totalCoolingDays += 1;

    const bucket = byMonth.get(d.month) ?? {
      sumMean: 0,
      count: 0,
      maxT: -99,
      coolDays: 0,
      djc: 0,
    };
    bucket.sumMean += tMean;
    bucket.count += 1;
    if (d.tMax > bucket.maxT) bucket.maxT = d.tMax;
    if (isCoolingDay) bucket.coolDays += 1;
    bucket.djc += dayDjc;
    byMonth.set(d.month, bucket);
  }

  // Température extérieure de calcul été : 97e percentile des Tmax (conservatif canicule)
  maxList.sort((a, b) => a - b);
  const p97Idx = Math.min(maxList.length - 1, Math.floor(maxList.length * 0.97));
  const tSummerDesignExt = Math.round(maxList[p97Idx] * 10) / 10;

  const monthly: MonthlyCoolingStats[] = Array.from(byMonth.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([m, b]) => ({
      month: m,
      label: MONTH_LABELS[m] ?? `Mois ${m}`,
      avgTempC: b.sumMean / Math.max(1, b.count),
      maxTempC: b.maxT,
      coolingDays: b.coolDays,
      djc: b.djc,
    }));

  return {
    tSummerDesignExt,
    recordMaxC,
    daysOver35,
    daysOver40,
    effectiveCoolingDays: totalCoolingDays,
    effectiveDjc: totalDjc,
    monthly,
  };
}

/**
 * Parse un export CSV météo (Infoclimat / Météo-France) contenant des températures
 * journalières (colonnes date + tmin/tn + tmax/tx) ou horaires (date + temperature/t).
 */
export function parseWeatherCsv(csvText: string): {
  ok: boolean;
  days: DailyTempPoint[];
  error?: string;
} {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  if (lines.length < 2) {
    return { ok: false, days: [], error: 'Fichier CSV vide ou trop court.' };
  }

  const sep = lines[0].includes(';') ? ';' : ',';
  const headers = lines[0].split(sep).map((h) => h.trim().toLowerCase().replace(/"/g, ''));

  const findCol = (patterns: string[]) =>
    headers.findIndex((h) => patterns.some((p) => h === p || h.includes(p)));

  const dateIdx = findCol(['date', 'dh_utc', 'time', 'jour']);
  const tMinIdx = findCol(['tmin', 'tn', 'temp_min', 'min']);
  const tMaxIdx = findCol(['tmax', 'tx', 'temp_max', 'max']);
  const tSingleIdx = findCol(['temperature', 'temp', 't_c', 't']);

  const toNum = (s?: string) => {
    if (!s) return NaN;
    return parseFloat(s.replace(/"/g, '').replace(',', '.').trim());
  };

  const extractMonthDay = (raw: string, fallbackIndex: number): { month: number; day: number } => {
    const clean = raw.replace(/"/g, '').trim();
    // Formats YYYY-MM-DD ou DD/MM/YYYY
    const iso = clean.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return { month: parseInt(iso[2], 10), day: parseInt(iso[3], 10) };
    const fr = clean.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (fr) return { month: parseInt(fr[2], 10), day: parseInt(fr[1], 10) };
    return { month: 7, day: (fallbackIndex % 31) + 1 };
  };

  // Cas 1 : colonnes Tmin et Tmax journalières
  if (tMinIdx >= 0 && tMaxIdx >= 0) {
    const days: DailyTempPoint[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(sep);
      const tMin = toNum(cols[tMinIdx]);
      const tMax = toNum(cols[tMaxIdx]);
      if (Number.isNaN(tMin) || Number.isNaN(tMax)) continue;
      const { month, day } = extractMonthDay(dateIdx >= 0 ? cols[dateIdx] : '', i);
      // Conserver uniquement les mois d'été/inter-saison chaude (mai à octobre)
      if (month >= 5 && month <= 10) {
        days.push({ month, day, tMin: Math.min(tMin, tMax), tMax: Math.max(tMin, tMax) });
      }
    }
    if (days.length === 0) {
      return { ok: false, days: [], error: 'Aucune donnée mai–octobre valide trouvée.' };
    }
    return { ok: true, days };
  }

  // Cas 2 : relevés horaires / multi-journaliers -> regrouper par jour (min/max)
  if (tSingleIdx >= 0 && dateIdx >= 0) {
    const grouped = new Map<string, { month: number; day: number; min: number; max: number }>();
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(sep);
      const t = toNum(cols[tSingleIdx]);
      if (Number.isNaN(t)) continue;
      const { month, day } = extractMonthDay(cols[dateIdx], i);
      if (month < 5 || month > 10) continue;
      const key = `${month}-${day}`;
      const cur = grouped.get(key);
      if (!cur) grouped.set(key, { month, day, min: t, max: t });
      else {
        if (t < cur.min) cur.min = t;
        if (t > cur.max) cur.max = t;
      }
    }
    const days = Array.from(grouped.values()).map((g) => ({
      month: g.month,
      day: g.day,
      tMin: g.min,
      tMax: g.max,
    }));
    if (days.length === 0) {
      return { ok: false, days: [], error: 'Aucune donnée horaire mai–octobre exploitable.' };
    }
    return { ok: true, days };
  }

  return {
    ok: false,
    days: [],
    error: 'Colonnes non reconnues (attendu : date + tmin/tmax ou temperature).',
  };
}
