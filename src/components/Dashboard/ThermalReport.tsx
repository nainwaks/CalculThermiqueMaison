import React from 'react';
import { ArrowUpRight, FileText, Flame, Gauge, Sun, Zap } from 'lucide-react';
import {
  HouseScenario,
  ScenarioThermalReport,
  SurfaceSlot,
} from '../../types/thermal';
import { BOUNDARY_PRESETS } from '../../engine/materials';
import { getPhaseShiftBadgeClass } from '../../engine/colors';
import { openPrintableWhitePaper } from '../../engine/whitePaperGenerator';

interface Props {
  scenario: HouseScenario;
  report: ScenarioThermalReport;
  onJumpToSurface: (volumeId: string, slot: SurfaceSlot) => void;
  onUpdateSizingFactor?: (factor: number) => void;
}

function getCoeffGBenchmark(g: number): {
  label: string;
  badgeClass: string;
} {
  if (g <= 0.35) {
    return {
      label: 'Très performant (RE2020 / Passif)',
      badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    };
  }
  if (g <= 0.6) {
    return {
      label: 'Performant (BBC / RT2012 / Rénov. globale)',
      badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    };
  }
  if (g <= 0.9) {
    return {
      label: 'Moyen (RT2005 / Rénov. partielle)',
      badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    };
  }
  if (g <= 1.3) {
    return {
      label: 'Énergivore (années 1980–2000)',
      badgeClass: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
    };
  }
  return {
    label: 'Passoire thermique (non isolé)',
    badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  };
}

export const ThermalReport: React.FC<Props> = ({
  scenario,
  report,
  onJumpToSurface,
  onUpdateSizingFactor,
}) => {
  const total = Math.max(1, report.totalLossW);
  const gBenchmark = getCoeffGBenchmark(report.coeffG);
  const gTransmission =
    report.heatedVolumeM3 > 0 ? report.totalTransmissionWK / report.heatedVolumeM3 : 0;
  const gVentilation =
    report.heatedVolumeM3 > 0 ? report.breakdown.ventilation.hvWK / report.heatedVolumeM3 : 0;
  const gGaugePct = Math.max(2, Math.min(98, (report.coeffG / 1.6) * 100));

  const breakdownRows = [
    {
      label: 'Murs (partie opaque)',
      color: '#f97316',
      lossW: report.breakdown.walls.lossW,
      hWK: report.breakdown.walls.htWK,
      detail: `${report.breakdown.walls.areaM2.toFixed(1)} m²`,
    },
    {
      label: 'Toitures & Combles (opaque)',
      color: '#ef4444',
      lossW: report.breakdown.roofs.lossW,
      hWK: report.breakdown.roofs.htWK,
      detail: `${report.breakdown.roofs.areaM2.toFixed(1)} m²`,
    },
    {
      label: 'Fenêtres, Baies & Portes',
      color: '#38bdf8',
      lossW: report.breakdown.openings.lossW,
      hWK: report.breakdown.openings.htWK,
      detail: `${report.breakdown.openings.areaM2.toFixed(1)} m²`,
    },
    {
      label: 'Planchers bas',
      color: '#a855f7',
      lossW: report.breakdown.floors.lossW,
      hWK: report.breakdown.floors.htWK,
      detail: `${report.breakdown.floors.areaM2.toFixed(1)} m²`,
    },
    {
      label: 'Ponts thermiques',
      color: '#eab308',
      lossW: report.breakdown.thermalBridges.lossW,
      hWK: report.breakdown.thermalBridges.htWK,
      detail: `Forfait ${scenario.thermalBridges.percentOfTransmission}%`,
    },
    {
      label: 'Ventilation (VMC) & Infiltrations',
      color: '#10b981',
      lossW: report.breakdown.ventilation.lossW,
      hWK: report.breakdown.ventilation.hvWK,
      detail: `VMC ${Math.round(report.breakdown.ventilation.airflowM3h)} m³/h (${Math.round(
        report.breakdown.ventilation.vmcLossW
      )} W) + Infilt. ${Math.round(
        report.breakdown.ventilation.infiltrationM3h
      )} m³/h (${Math.round(report.breakdown.ventilation.infiltrationLossW)} W)`,
    },
  ];

  const allOpenings = report.allSurfaces.flatMap((s) =>
    s.openings.map((o) => ({
      ...o,
      volumeId: s.volumeId,
      slot: s.slot,
      surfaceLabel: `${s.volumeName} · ${s.label}`,
    }))
  );

  return (
    <div className="h-full overflow-y-auto bg-slate-950 p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* En-tête */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="text-xs uppercase tracking-wider text-sky-400 font-semibold">
              Bilan thermique EN 12831 &amp; Confort d'été ISO 13786
            </div>
            <h1 className="text-2xl font-bold text-white mt-0.5">{scenario.name}</h1>
            <p className="text-sm text-slate-400 mt-1">
              {scenario.climate.cityLabel} (Zone {scenario.climate.zone}, alt.{' '}
              {scenario.climate.altitudeM} m) · T° base {scenario.climate.tBase}°C / Consigne{' '}
              {scenario.climate.tIndoor}°C (ΔT = {report.deltaT.toFixed(0)} K) · Surface habitable{' '}
              <strong className="text-slate-200">{report.heatedFloorAreaM2.toFixed(0)} m²</strong> ·
              Volume chauffé{' '}
              <strong className="text-slate-200">{report.heatedVolumeM3.toFixed(0)} m³</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={() => openPrintableWhitePaper(scenario, report)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 shadow-lg shadow-sky-500/20 transition-colors shrink-0"
            title="Génère et imprime le White Paper complet (méthodologie + exemple numérique pas à pas sur votre maison actuelle) en PDF"
          >
            <FileText className="w-4 h-4" />
            Exporter White Paper PDF (ma maison)
          </button>
        </div>

        {/* 4 Grandes Cartes KPI */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4">
            <div className="flex items-center gap-2 text-amber-400 text-xs font-semibold uppercase">
              <Flame className="w-4 h-4" /> Déperdition totale
            </div>
            <div className="text-3xl font-mono font-bold text-white mt-2">
              {Math.round(report.totalLossW).toLocaleString('fr-FR')}{' '}
              <span className="text-lg text-slate-400">W</span>
            </div>
            <div className="text-xs text-slate-400 mt-1 font-mono">
              {report.totalH_WK.toFixed(0)} W/K · {report.lossPerM2W.toFixed(0)} W/m² · G ={' '}
              <strong className="text-sky-300">{report.coeffG.toFixed(2)} W/(m³·K)</strong>
            </div>
          </div>

          <div
            className={`bg-slate-900/80 border rounded-xl p-4 ${
              report.heatingSystemType === 'boiler_condensing'
                ? 'border-orange-500/30'
                : 'border-emerald-500/30'
            }`}
          >
            <div
              className={`flex items-center gap-2 text-xs font-semibold uppercase ${
                report.heatingSystemType === 'boiler_condensing'
                  ? 'text-orange-400'
                  : 'text-emerald-400'
              }`}
            >
              <Gauge className="w-4 h-4" />{' '}
              {report.heatingSystemType === 'boiler_condensing'
                ? 'Chaudière Condens.'
                : 'Puissance PAC Air-Air'}
            </div>
            <div
              className={`text-3xl font-mono font-bold mt-2 ${
                report.heatingSystemType === 'boiler_condensing'
                  ? 'text-orange-300'
                  : 'text-emerald-300'
              }`}
            >
              {report.recommendedPacPowerKW.toFixed(1)}{' '}
              <span className="text-lg opacity-70">kW</span>
            </div>
            <div className="text-xs text-slate-400 mt-1">
              {report.heatingSystemType === 'boiler_condensing'
                ? `Type ThemaPlus Condens ${
                    report.recommendedPacPowerKW <= 25 ? '25' : '30'
                  } kW (coef ×${scenario.heatPump.sizingFactor.toFixed(2)})`
                : `Puissance calorifique à Tbase (coef ×${scenario.heatPump.sizingFactor.toFixed(
                    2
                  )})`}
            </div>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4">
            <div className="flex items-center gap-2 text-sky-400 text-xs font-semibold uppercase">
              <Zap className="w-4 h-4" /> Consommation Hiver {report.cooling.enabled ? '& Été' : ''}
            </div>
            <div className="text-2xl font-mono font-bold text-white mt-2">
              {Math.round(report.annualCostEur).toLocaleString('fr-FR')}{' '}
              <span className="text-base text-slate-400">€/an</span>
            </div>
            <div className="text-xs text-slate-400 mt-1.5 font-mono space-y-1">
              <div className="flex justify-between">
                <span className="text-amber-300">
                  Hiver ({report.energyUnitLabel} @{' '}
                  {(report.heatingSystemType === 'boiler_condensing'
                    ? scenario.heatPump.gasPriceEur ?? 0.12
                    : scenario.heatPump.electricityPriceEur
                  ).toFixed(2)}{' '}
                  €) :
                </span>
                <span>
                  {Math.round(report.annualFinalEnergyKWh).toLocaleString('fr-FR')} kWh ·{' '}
                  <strong className="text-white">
                    {Math.round(report.annualHeatingCostEur)} €
                  </strong>
                </span>
              </div>
              {report.cooling.enabled && (
                <div className="flex justify-between">
                  <span className="text-cyan-300">
                    Été (SEER {report.cooling.seer} @{' '}
                    {scenario.heatPump.electricityPriceEur.toFixed(2)} €) :
                  </span>
                  <span>
                    {Math.round(report.cooling.annualCoolingElecKWh).toLocaleString('fr-FR')} kWh ·{' '}
                    <strong className="text-cyan-200">
                      {Math.round(report.cooling.annualCoolingCostEur)} €
                    </strong>
                  </span>
                </div>
              )}
              <div className="text-[11px] text-slate-500 pt-0.5">
                Besoin hiver : {Math.round(report.annualHeatingNeedKWh).toLocaleString('fr-FR')} kWh
                {report.cooling.enabled
                  ? ` · Besoin froid : ${Math.round(
                      report.cooling.annualCoolingNeedKWh
                    ).toLocaleString('fr-FR')} kWh (pic ${report.cooling.recommendedCoolingPowerKW.toFixed(
                      1
                    )} kW)`
                  : ` · Apports sol. -${Math.round(report.annualSolarGainsKWh)} kWh`}
                {' · '}Hors talon domestique, ECS et abonnements (voir onglet Conso & PV).
              </div>
            </div>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4">
            <div className="flex items-center gap-2 text-orange-400 text-xs font-semibold uppercase">
              <Sun className="w-4 h-4" /> Déphasage été (min)
            </div>
            <div className="text-3xl font-mono font-bold text-white mt-2">
              {report.minRoofPhaseShiftH != null
                ? `${report.minRoofPhaseShiftH.toFixed(1)} h`
                : '—'}{' '}
              <span className="text-xs font-sans font-normal text-slate-400">toiture</span>
            </div>
            <div className="text-xs text-slate-400 mt-1 font-mono">
              Murs min :{' '}
              {report.minWallPhaseShiftH != null
                ? `${report.minWallPhaseShiftH.toFixed(1)} h`
                : '—'}{' '}
              · Ubat = {report.uBat.toFixed(2)} W/(m²·K)
            </div>
          </div>
        </div>

        {/* Encart dédié Coefficient de déperdition volumique G */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300">
                Coefficient de déperdition volumique G
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 font-mono">
                G = (H_T + H_V) / V_chauffé = ({report.totalTransmissionWK.toFixed(1)} +{' '}
                {report.breakdown.ventilation.hvWK.toFixed(1)}) / {report.heatedVolumeM3.toFixed(0)}{' '}
                m³ = <strong className="text-sky-300">{report.coeffG.toFixed(2)} W/(m³·K)</strong>{' '}
                (Enveloppe {gTransmission.toFixed(2)} + VMC {gVentilation.toFixed(2)})
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-2xl font-mono font-bold text-sky-300">
                {report.coeffG.toFixed(2)}{' '}
                <span className="text-xs font-normal text-slate-400">W/(m³·K)</span>
              </span>
              <span
                className={`px-2.5 py-1 rounded-full border text-xs font-semibold ${gBenchmark.badgeClass}`}
              >
                {gBenchmark.label}
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="relative h-3 rounded-full overflow-hidden bg-slate-950 border border-slate-800">
              <div
                className="h-full w-full"
                style={{
                  background:
                    'linear-gradient(90deg, #0ea5e9 0%, #22c55e 28%, #eab308 55%, #f97316 78%, #dc2626 100%)',
                }}
              />
              <div
                style={{ left: `${gGaugePct}%` }}
                className="absolute top-0 bottom-0 w-1 bg-white shadow-[0_0_8px_rgba(255,255,255,0.9)] -translate-x-1/2"
              />
            </div>
            <div className="flex justify-between text-[10px] font-mono text-slate-400">
              <span>0,0 (Passif)</span>
              <span>0,35 (RE2020)</span>
              <span>0,60 (BBC/RT2012)</span>
              <span>0,90 (Moyen)</span>
              <span>1,30+ (Ancien)</span>
            </div>
          </div>
        </div>

        {/* Duel des Pics : Grand Froid (Hiver) vs Grand Chaud (Canicule) */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300">
                Pics extrêmes : Grand Froid vs Grand Chaud (Qu'est-ce qui dimensionne ?)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Compare la puissance PAC requise, l'appel au compteur et la consommation sur une
                journée extrême (avec COP/EER dégradés en conditions limites).
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded-full border text-xs font-semibold ${
                report.peaks.sizingDriver === 'winter'
                  ? 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                  : 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40'
              }`}
            >
              {report.peaks.sizingDriver === 'winter'
                ? `Hiver plus pénalisant (×${(
                    report.peaks.winterRecommendedKW /
                    Math.max(0.1, report.peaks.summerRecommendedKW)
                  ).toFixed(1)} en puissance PAC)`
                : `Été plus pénalisant (×${(
                    report.peaks.summerRecommendedKW /
                    Math.max(0.1, report.peaks.winterRecommendedKW)
                  ).toFixed(1)} en puissance PAC)`}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Carte Grand Froid */}
            <div className="bg-slate-950/70 border border-amber-500/30 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  ❄️ Pic Grand Froid (Tbase {scenario.climate.tBase}°C)
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  {report.heatingSystemType === 'boiler_condensing'
                    ? `η ${Math.round((scenario.heatPump.boilerEfficiency ?? 0.93) * 100)}%`
                    : `COP pic ≈ ${report.peaks.winterCopAtTBase.toFixed(2)}`}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 font-mono">
                <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-2">
                  <div className="text-[10px] text-slate-400">
                    {report.heatingSystemType === 'boiler_condensing'
                      ? 'Chaudière conseillée'
                      : 'PAC conseillée'}
                  </div>
                  <div className="text-base font-bold text-amber-300">
                    {report.peaks.winterRecommendedKW.toFixed(1)} kW
                  </div>
                  <div className="text-[10px] text-slate-400 flex items-center flex-wrap gap-1 mt-0.5">
                    <span>
                      {report.peaks.winterThermalKW.toFixed(1)} ×{' '}
                      <strong className="text-amber-200">
                        {scenario.heatPump.sizingFactor.toFixed(2)}
                      </strong>
                      {report.heatingSystemType === 'boiler_condensing' &&
                        scenario.heatPump.includeDhw &&
                        scenario.heatPump.dhwPowerW > 0 &&
                        ` + ${(scenario.heatPump.dhwPowerW / 1000).toFixed(1)} ECS`}
                    </span>
                    {onUpdateSizingFactor && Math.abs(scenario.heatPump.sizingFactor - 1.2) > 0.005 && (
                      <button
                        type="button"
                        onClick={() => onUpdateSizingFactor(1.2)}
                        title="Passer le facteur de sécurité de ce scénario à ×1,20"
                        className="px-1 py-0.2 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-[9px]"
                      >
                        → ×1,20
                      </button>
                    )}
                  </div>
                </div>
                <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-2">
                  <div className="text-[10px] text-slate-400">Appel pic</div>
                  <div className="text-base font-bold text-white">
                    {report.peaks.winterPeakInputKW.toFixed(2)}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {report.peaks.winterPeakInputUnit}
                  </div>
                </div>
                <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-2">
                  <div className="text-[10px] text-slate-400">Journée -ext</div>
                  <div className="text-base font-bold text-amber-200">
                    {Math.round(report.peaks.winterExtremeDayKWh)} kWh
                  </div>
                  <div className="text-[10px] text-slate-500">sur 24 h froid</div>
                </div>
              </div>
            </div>

            {/* Carte Grand Chaud / Canicule */}
            <div className="bg-slate-950/70 border border-cyan-500/30 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                  ☀️ Pic Canicule ({report.cooling.tSummerDesignExt.toFixed(1)}°C ext · consigne{' '}
                  {report.cooling.tSummerIndoor}°C)
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  EER pic ≈ {report.peaks.summerEerAtPeak.toFixed(2)}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 font-mono">
                <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-2">
                  <div className="text-[10px] text-slate-400">Froid conseillé</div>
                  <div className="text-base font-bold text-cyan-300">
                    {report.peaks.summerRecommendedKW.toFixed(1)} kW
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {report.peaks.summerThermalKW.toFixed(1)} × 1.10
                  </div>
                </div>
                <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-2">
                  <div className="text-[10px] text-slate-400">Appel pic</div>
                  <div className="text-base font-bold text-white">
                    {report.peaks.summerPeakElecKW.toFixed(2)}
                  </div>
                  <div className="text-[10px] text-slate-500">kW élec</div>
                </div>
                <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-2">
                  <div className="text-[10px] text-slate-400">Jour canicule</div>
                  <div className="text-base font-bold text-cyan-200">
                    {Math.round(report.peaks.summerExtremeDayKWh)} kWh
                  </div>
                  <div className="text-[10px] text-slate-500">pic diurne élec</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Détail climatisation été par mois (si profil journalier Été 2026 / CSV actif) */}
        {report.cooling.enabled && report.cooling.monthlyBreakdown.length > 0 && (
          <div className="bg-slate-900/70 border border-cyan-500/30 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wider text-cyan-300">
                  Climatisation été — {report.cooling.summerProfileLabel}
                </h2>
                <p className="text-xs text-slate-400 font-mono mt-0.5">
                  Consigne {report.cooling.tSummerIndoor}°C · SEER {report.cooling.seer} · Pic{' '}
                  {report.cooling.tSummerDesignExt.toFixed(1)}°C (record{' '}
                  {report.cooling.recordMaxC.toFixed(1)}°C) · {report.cooling.effectiveCoolingDays}{' '}
                  j climatisés · DJC = {Math.round(report.cooling.effectiveDjc)} K·j
                </p>
              </div>
              <div className="text-right font-mono">
                <div className="text-lg font-bold text-cyan-300">
                  {Math.round(report.cooling.annualCoolingElecKWh)} kWh élec
                </div>
                <div className="text-xs text-slate-400">
                  ≈ {Math.round(report.cooling.annualCoolingCostEur)} € · Pic{' '}
                  {report.cooling.recommendedCoolingPowerKW.toFixed(1)} kW froid
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {report.cooling.monthlyBreakdown.map((m) => (
                <div
                  key={m.month}
                  className="bg-slate-950/70 border border-slate-800 rounded-lg p-3 space-y-1"
                >
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                    <span>{m.label}</span>
                    <span className="font-mono text-rose-300">max {m.maxTempC.toFixed(1)}°C</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    TM {m.avgTempC.toFixed(1)}°C · {m.coolingDays} j chauds
                  </div>
                  <div className="text-sm font-mono font-bold text-cyan-300 pt-1">
                    {Math.round(m.coolingElecKWh)} kWh{' '}
                    <span className="text-xs font-normal text-slate-400">
                      ({Math.round(m.coolingCostEur)} €)
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Répartition par poste */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300 mb-4">
            Répartition des déperditions par poste
          </h2>
          <div className="space-y-3">
            {breakdownRows.map((row) => {
              const pct = (row.lossW / total) * 100;
              return (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: row.color }}
                      />
                      <span className="font-medium text-slate-200">{row.label}</span>
                      <span className="text-slate-500">({row.detail})</span>
                    </div>
                    <div className="font-mono flex items-center gap-3">
                      <span className="text-slate-400">{row.hWK.toFixed(1)} W/K</span>
                      <span className="text-white font-semibold w-20 text-right">
                        {Math.round(row.lossW).toLocaleString('fr-FR')} W
                      </span>
                      <span className="text-sky-300 w-12 text-right">{pct.toFixed(1)}%</span>
                    </div>
                  </div>
                  <div className="h-2.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${Math.min(100, pct)}%`, backgroundColor: row.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Tableau Façade par Façade & Toit par Toit */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300">
              Détail façade par façade, toit par toit et plancher
            </h2>
            <span className="text-xs text-slate-400">
              Cliquez une ligne pour l'éditer dans le Studio 3D
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-2.5">Paroi</th>
                  <th className="px-3 py-2.5">Exposition (b)</th>
                  <th className="px-3 py-2.5 text-right">Surf. nette</th>
                  <th className="px-3 py-2.5 text-right">R / U</th>
                  <th className="px-3 py-2.5 text-right">Opaque</th>
                  <th className="px-3 py-2.5 text-right">Vitrages</th>
                  <th className="px-3 py-2.5 text-right">Total W</th>
                  <th className="px-3 py-2.5 text-right">Déphasage</th>
                  <th className="px-3 py-2.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {report.allSurfaces
                  .filter((s) => s.boundary !== 'open_interior')
                  .map((s) => (
                  <tr
                    key={`${s.volumeId}_${s.slot}`}
                    onClick={() => onJumpToSurface(s.volumeId, s.slot)}
                    className="hover:bg-slate-800/50 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-100 flex items-center gap-1.5">
                        <span>{s.label}</span>
                        {s.azimuthDeg !== null && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-sky-300">
                            {Math.round(s.azimuthDeg)}°
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {s.volumeName} · {Math.round(s.totalThicknessMm)} mm
                        {s.adjacentHeatedAreaM2 > 0 && (
                          <span className="text-sky-400">
                            {' '}
                            (jonction -{s.adjacentHeatedAreaM2.toFixed(1)} m²)
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${
                          s.bFactor === 0
                            ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {BOUNDARY_PRESETS[s.boundary]?.shortLabel ?? s.boundary} ({s.bFactor.toFixed(2)})
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-300">
                      {s.netOpaqueAreaM2.toFixed(1)} m²
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      <div className="text-sky-300">R {s.rTotal.toFixed(2)}</div>
                      <div className="text-[11px] text-slate-400">U {s.uValue.toFixed(2)}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-200">
                      {Math.round(s.opaqueLossW)} W
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-sky-300">
                      {s.openings.length > 0 ? `${Math.round(s.openingsLossW)} W` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-amber-300">
                      {Math.round(s.totalLossW)} W
                      <div className="text-[10px] font-normal text-slate-400">
                        {((s.totalLossW / total) * 100).toFixed(1)}%
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full border font-mono text-[11px] ${getPhaseShiftBadgeClass(
                          s.summerSurface.comfortRating
                        )}`}
                      >
                        {s.phaseShift.phaseShiftHours.toFixed(1)} h
                      </span>
                      <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                        {s.category !== 'floor' && s.bFactor > 0
                          ? `${s.summerSurface.peakSurfaceTempC.toFixed(0)}°C · ${s.summerSurface.peakHeatFluxWM2.toFixed(1)} W/m²`
                          : `attén. ${s.phaseShift.attenuationPercent.toFixed(0)}%`}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-500">
                      <ArrowUpRight className="w-4 h-4" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Inventaire des menuiseries */}
        {allOpenings.length > 0 && (
          <div className="bg-slate-900/70 border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300">
                Inventaire des fenêtres, baies &amp; portes ({allOpenings.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5">Ouverture</th>
                    <th className="px-3 py-2.5">Façade / Pan</th>
                    <th className="px-3 py-2.5 text-right">Dimensions</th>
                    <th className="px-3 py-2.5 text-right">Surface</th>
                    <th className="px-3 py-2.5 text-right">Uw</th>
                    <th className="px-3 py-2.5 text-right">Déperdition</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {allOpenings.map((o) => (
                    <tr
                      key={o.opening.id}
                      onClick={() => onJumpToSurface(o.volumeId, o.slot)}
                      className="hover:bg-slate-800/50 cursor-pointer"
                    >
                      <td className="px-4 py-2 font-medium text-slate-100">
                        {o.opening.name}
                        {o.opening.hasShutters && (
                          <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                            volets
                          </span>
                        )}
                        {o.opening.hasAirInlet && (o.opening.airInletMaxM3h ?? 0) > 0 && (
                          <span className="ml-1.5 text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            entrée d'air {o.opening.airInletMaxM3h} m³/h
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-400">{o.surfaceLabel}</td>
                      <td className="px-3 py-2 text-right font-mono text-slate-300">
                        {o.opening.width.toFixed(2)} × {o.opening.height.toFixed(2)} m
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-slate-300">
                        {o.areaM2.toFixed(2)} m²
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-sky-300">
                        {o.uw.toFixed(2)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-amber-300">
                        {Math.round(o.lossW)} W
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
