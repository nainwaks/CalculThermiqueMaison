import React, { useMemo, useState } from 'react';
import {
  BatteryCharging,
  Download,
  Flame,
  Info,
  Receipt,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Sun,
  Zap,
} from 'lucide-react';
import { HouseScenario, MaterialDef } from '../../types/thermal';
import { useHouseStore } from '../../store/useHouseStore';
import {
  buildMonthlyPvCsv,
  computeMonthlyEnergyPvAnalysis,
  DEFAULT_MONTHLY_PV_OPTIONS,
  DHW_SOLAR_CONTROL_PRESETS,
  DhwSolarControlMode,
  GAZ_DE_BORDEAUX_SUBSCRIPTION_ANNUAL_EUR,
  ILEK_ELEC_SUBSCRIPTION_PRESETS,
  IlekElecPowerKva,
  MonthlyPvOptions,
  PV_ORIENTATION_PRESETS,
  PvOrientationPreset,
} from '../../engine/monthlyEnergyPv';

interface Props {
  scenario: HouseScenario;
  customMaterials: MaterialDef[];
}

type ChartMode = 'duel' | 'source_pac' | 'source_gas' | 'pac_clim' | 'gas_clim';

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('fr-FR');
}

export const MonthlyPvPanel: React.FC<Props> = ({ scenario, customMaterials }) => {
  const updateHeatPump = useHouseStore((s) => s.updateHeatPump);
  const updateMonthlyPvOptions = useHouseStore((s) => s.updateMonthlyPvOptions);
  const pvViewPrefs = useHouseStore((s) => s.pvViewPrefs);
  const updatePvViewPrefs = useHouseStore((s) => s.updatePvViewPrefs);

  const opts: MonthlyPvOptions = useMemo(
    () => ({ ...DEFAULT_MONTHLY_PV_OPTIONS, ...(scenario.monthlyPvOptions ?? {}) }),
    [scenario.monthlyPvOptions]
  );
  const chartMode: ChartMode = pvViewPrefs.chartMode;
  const setChartMode = (mode: ChartMode) => updatePvViewPrefs({ chartMode: mode });
  const showSurplusInChart = pvViewPrefs.showSurplusInChart;
  const setShowSurplusInChart = (val: boolean) => updatePvViewPrefs({ showSurplusInChart: val });
  const peakChartMode = pvViewPrefs.peakChartMode;
  const setPeakChartMode = (mode: 'pac' | 'gas') => updatePvViewPrefs({ peakChartMode: mode });
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);
  const [hoveredPeakMonth, setHoveredPeakMonth] = useState<number | null>(null);

  const analysis = useMemo(
    () => computeMonthlyEnergyPvAnalysis(scenario, customMaterials, opts),
    [scenario, customMaterials, opts]
  );

  const updateOpts = (patch: Partial<MonthlyPvOptions>) => updateMonthlyPvOptions(patch);

  const handleExportCsv = () => {
    const csv = buildMonthlyPvCsv(scenario.name, analysis);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `conso-mensuelle-pv-${scenario.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Calcul d'échelle pour le graphique SVG 12 mois
  const chartMaxKWh = useMemo(() => {
    let maxVal = 100;
    for (const m of analysis.months) {
      maxVal = Math.max(
        maxVal,
        m.pvProductionKWh,
        m.pacPlusClim.totalElecKWh,
        m.gasPlusClim.totalElecKWh
      );
    }
    // Arrondi supérieur propre (palier 100 ou 200 kWh)
    const step = maxVal > 1200 ? 200 : 100;
    return Math.ceil((maxVal * 1.1) / step) * step;
  }, [analysis.months]);

  const hoveredRow =
    hoveredMonth != null
      ? analysis.months.find((m) => m.month === hoveredMonth) ?? null
      : null;

  const gasAnn = analysis.gasPlusClimAnnual;
  const pacAnn = analysis.pacPlusClimAnnual;
  const baseRefCostEur = gasAnn.costWithoutPvEur;
  const deltaGasWithPvVsBase = gasAnn.costWithPvEur - baseRefCostEur;
  const deltaPacNoPvVsBase = pacAnn.costWithoutPvEur - baseRefCostEur;
  const deltaPacWithPvVsBase = pacAnn.costWithPvEur - baseRefCostEur;
  const deltaCostWithPv = pacAnn.costWithPvEur - gasAnn.costWithPvEur;
  const deltaCostNoPv = pacAnn.costWithoutPvEur - gasAnn.costWithoutPvEur;
  const pvConfigLabel =
    opts.pvPowerKWp > 0
      ? `${opts.pvPowerKWp} kWc${opts.batteryCapacityKWh > 0 ? ` + ${opts.batteryCapacityKWh} kWh` : ''}`
      : '0 kWc';

  // Dimensions internes du SVG graphique
  const svgW = 920;
  const svgH = 290;
  const padL = 52;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const colW = plotW / 12;

  const yOf = (val: number) => padT + plotH - (Math.max(0, val) / chartMaxKWh) * plotH;
  const hOf = (val: number) => (Math.max(0, val) / chartMaxKWh) * plotH;

  // Courbe PV polyline
  const pvLinePoints = analysis.months
    .map((m, idx) => `${(padL + idx * colW + colW / 2).toFixed(1)},${yOf(m.pvProductionKWh).toFixed(1)}`)
    .join(' ');
  const pvAreaPoints = `${(padL + colW / 2).toFixed(1)},${(padT + plotH).toFixed(1)} ${pvLinePoints} ${(
    padL +
    11 * colW +
    colW / 2
  ).toFixed(1)},${(padT + plotH).toFixed(1)}`;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(chartMaxKWh * f));

  return (
    <div className="h-full overflow-y-auto bg-slate-950 p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* En-tête */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="text-xs uppercase tracking-wider text-amber-400 font-semibold flex items-center gap-1.5">
              <Sun className="w-3.5 h-3.5" />
              Consommation mensuelle &amp; Dimensionnement Photovoltaïque
            </div>
            <h1 className="text-2xl font-bold text-white mt-0.5">
              Gaz + Clim vs PAC + Clim — Profil 12 mois ({scenario.name})
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Période froide (Oct–Mai) : normales DJU{' '}
              <strong className="text-slate-200">
                {scenario.climate.cityLabel} (Zone {scenario.climate.zone}, DJU {scenario.climate.dju})
              </strong>{' '}
              · Période chaude (Juin–Sep) :{' '}
              <strong className="text-cyan-300">{analysis.summerSourceLabel}</strong> (consigne{' '}
              {analysis.summer2026Report.cooling.tSummerIndoor}°C, SEER{' '}
              {analysis.summer2026Report.cooling.seer}) · SCOP {scenario.heatPump.scop} · Élec{' '}
              {(scenario.heatPump.electricityPriceEur ?? 0.25).toFixed(2)} €/kWh · Gaz{' '}
              {(scenario.heatPump.gasPriceEur ?? 0.12).toFixed(2)} €/kWh.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-lg shadow-amber-500/20 transition-colors shrink-0"
          >
            <Download className="w-4 h-4" />
            Exporter tableau CSV (Excel)
          </button>
        </div>

        {/* Barre de réglages PV & Usages */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4 grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Bloc 1 : Système Photovoltaïque */}
          <div className="bg-slate-950/70 border border-amber-500/30 rounded-lg p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <Sun className="w-3.5 h-3.5" /> Installation PV simulée
              </span>
              <span className="font-mono text-sm font-bold text-amber-300">
                {opts.pvPowerKWp.toFixed(1)} kWc
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[0, 3, 4.5, 6, 9].map((kwp) => (
                <button
                  key={kwp}
                  type="button"
                  onClick={() => updateOpts({ pvPowerKWp: kwp })}
                  className={`px-2.5 py-1 rounded text-xs font-mono font-semibold border transition-colors ${
                    Math.abs(opts.pvPowerKWp - kwp) < 0.05
                      ? 'bg-amber-400 text-slate-950 border-amber-300'
                      : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-amber-400/50'
                  }`}
                >
                  {kwp === 0 ? 'Sans PV' : `${kwp} kWc`}
                </button>
              ))}
            </div>

            <input
              type="range"
              min={0}
              max={12}
              step={0.5}
              value={opts.pvPowerKWp}
              onChange={(e) => updateOpts({ pvPowerKWp: parseFloat(e.target.value) })}
              className="w-full accent-amber-400"
            />

            <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
              <span>Productible : {fmtInt(analysis.effectivePvYieldKWhPerKWp)} kWh/kWc/an</span>
              <span className="text-amber-200 font-semibold">
                {fmtInt(analysis.annualPvProductionKWh)} kWh/an
              </span>
            </div>

            <div className="pt-1.5 border-t border-slate-800/80 flex items-center justify-between gap-2">
              <span className="text-[10px] text-slate-400 uppercase font-semibold">Tarifs :</span>
              <div className="grid grid-cols-2 gap-1 flex-1">
                <button
                  type="button"
                  onClick={() => updateOpts({ installMode: 'diy' })}
                  className={`px-2 py-1 rounded text-[10px] font-semibold border transition-colors ${
                    opts.installMode === 'diy'
                      ? 'bg-amber-400 text-slate-950 border-amber-300'
                      : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-amber-400/50'
                  }`}
                >
                  Auto-install DIY (Deye)
                </button>
                <button
                  type="button"
                  onClick={() => updateOpts({ installMode: 'pro_rge' })}
                  className={`px-2 py-1 rounded text-[10px] font-semibold border transition-colors ${
                    opts.installMode === 'pro_rge'
                      ? 'bg-sky-400 text-slate-950 border-sky-300'
                      : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-sky-400/50'
                  }`}
                >
                  Clé en main Pro RGE
                </button>
              </div>
            </div>
          </div>

          {/* Bloc 2 : Orientation toiture & Batterie */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5 space-y-2.5">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" /> Toiture, Batterie &amp; Revente
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400 block">Orientation / inclinaison PV</label>
              <select
                value={opts.pvOrientation}
                onChange={(e) =>
                  updateOpts({ pvOrientation: e.target.value as PvOrientationPreset })
                }
                className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
              >
                {Object.values(PV_ORIENTATION_PRESETS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} — {p.detail}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2 pt-0.5">
              <div>
                <div className="text-[11px] text-slate-400">Capacité batterie domestique</div>
                <div className="grid grid-cols-4 gap-1 mt-1">
                  {[0, 10, 16, 32].map((bat) => (
                    <button
                      key={bat}
                      type="button"
                      onClick={() => updateOpts({ batteryCapacityKWh: bat })}
                      className={`px-1.5 py-1 rounded text-[11px] font-mono border transition-colors ${
                        opts.batteryCapacityKWh === bat
                          ? bat === 0
                            ? 'bg-emerald-500 text-slate-950 font-semibold border-emerald-400'
                            : 'bg-fuchsia-500 text-slate-950 font-bold border-fuchsia-300'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-fuchsia-400/50'
                      }`}
                    >
                      {bat === 0 ? '0 (Sans)' : `${bat} kWh`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
                <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={opts.sellSurplusEnabled}
                    onChange={(e) => updateOpts({ sellSurplusEnabled: e.target.checked })}
                    className="accent-amber-400"
                  />
                  <span>Revente surplus</span>
                </label>
                {opts.sellSurplusEnabled ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      max={0.2}
                      step={0.01}
                      value={opts.surplusFeedInPriceEur}
                      onChange={(e) =>
                        updateOpts({
                          surplusFeedInPriceEur: Math.max(0, parseFloat(e.target.value) || 0),
                        })
                      }
                      className="w-16 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-xs font-mono text-right text-slate-100"
                    />
                    <span className="text-[11px] text-slate-400">€/kWh</span>
                  </div>
                ) : (
                  <span className="text-[11px] font-mono text-amber-300/90">
                    Désactivée (0 €/kWh)
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Bloc 3 : Talon domestique & ECS */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-sky-400" /> Périmètre électrique (hors CVC)
            </div>

            <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={opts.includeBaseLoad}
                  onChange={(e) => updateOpts({ includeBaseLoad: e.target.checked })}
                  className="accent-sky-400"
                />
                Talon domestique (électroménager, VMC…)
              </span>
              <span className="font-mono text-sky-300">
                {opts.includeBaseLoad ? `${fmtInt(opts.annualBaseLoadKWh)} kWh/an` : 'CVC seul'}
              </span>
            </label>
            {opts.includeBaseLoad && (
              <input
                type="range"
                min={1000}
                max={6500}
                step={200}
                value={opts.annualBaseLoadKWh}
                onChange={(e) =>
                  updateOpts({ annualBaseLoadKWh: parseInt(e.target.value, 10) })
                }
                className="w-full accent-sky-400"
              />
            )}

            <div className="pt-1.5 border-t border-slate-800/80 space-y-2">
              <label className="flex items-center justify-between gap-2 text-[11px] text-slate-200 font-medium cursor-pointer">
                <span className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={opts.includePacElectricDhw}
                    onChange={(e) =>
                      updateOpts({
                        includePacElectricDhw: e.target.checked,
                        includeGasDhw: e.target.checked,
                      })
                    }
                    className="accent-violet-400"
                  />
                  Inclure l’ECS annuelle (Chaudière gaz vs Cumulus / CET)
                </span>
              </label>
              {opts.includePacElectricDhw && (
                <div className="space-y-2 bg-slate-900/70 border border-slate-800 rounded-md p-2.5">
                  {/* Saisies libres ECS Gaz & ECS Cumulus/CET */}
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="space-y-1">
                      <label className="text-[10px] text-orange-300 font-semibold block">
                        ECS Chaudière gaz (kWh/an)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={8000}
                        step={100}
                        value={opts.annualGasDhwKWh}
                        onChange={(e) =>
                          updateOpts({
                            annualGasDhwKWh: Math.max(0, parseInt(e.target.value, 10) || 0),
                          })
                        }
                        className="w-full bg-slate-950 border border-slate-700 focus:border-orange-400 rounded px-2 py-1 text-xs font-mono text-orange-200 focus:outline-none"
                      />
                      <div className="flex gap-1 font-mono text-[9px]">
                        {[1800, 2400, 3200].map((v) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => updateOpts({ annualGasDhwKWh: v })}
                            className={`px-1.5 py-0.5 rounded border ${
                              opts.annualGasDhwKWh === v
                                ? 'bg-orange-500/25 border-orange-400 text-orange-200'
                                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] text-violet-300 font-semibold block">
                        ECS Cumulus / CET (kWh élec/an)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={6000}
                        step={100}
                        value={opts.annualPacDhwElecKWh}
                        onChange={(e) =>
                          updateOpts({
                            annualPacDhwElecKWh: Math.max(0, parseInt(e.target.value, 10) || 0),
                          })
                        }
                        className="w-full bg-slate-950 border border-slate-700 focus:border-violet-400 rounded px-2 py-1 text-xs font-mono text-violet-200 focus:outline-none"
                      />
                      <div className="flex gap-1 font-mono text-[9px]">
                        {[
                          { label: 'CET 900', val: 900 },
                          { label: 'Cum. 2200', val: 2200 },
                          { label: '3000', val: 3000 },
                        ].map((p) => (
                          <button
                            key={p.val}
                            type="button"
                            onClick={() => updateOpts({ annualPacDhwElecKWh: p.val })}
                            className={`px-1.5 py-0.5 rounded border ${
                              opts.annualPacDhwElecKWh === p.val
                                ? 'bg-violet-500/25 border-violet-400 text-violet-200'
                                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Pilotage solaire Cumulus / CET */}
                  <div className="pt-1 border-t border-slate-800/80 space-y-1">
                    <div className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">
                      Pilotage solaire du Cumulus / CET
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['night_hc', 'timer_midday', 'solar_router'] as DhwSolarControlMode[]).map(
                        (mode) => {
                          const info = DHW_SOLAR_CONTROL_PRESETS[mode];
                          const active = opts.dhwSolarControl === mode;
                          return (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => updateOpts({ dhwSolarControl: mode })}
                              title={info.detail}
                              className={`px-1.5 py-1 rounded text-[10px] font-medium border transition-colors ${
                                active
                                  ? 'bg-violet-500 text-slate-950 font-bold border-violet-300'
                                  : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-violet-400/50'
                              }`}
                            >
                              {info.shortLabel}
                            </button>
                          );
                        }
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400 leading-snug">
                      {DHW_SOLAR_CONTROL_PRESETS[opts.dhwSolarControl].detail}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Barre Abonnements fixes (Ilek 3–12 kVA + Gaz de Bordeaux TRV/CRE) & Entretiens réglementaires */}
          <div className="pt-3 border-t border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={opts.includeFixedCosts}
                  onChange={(e) => updateOpts({ includeFixedCosts: e.target.checked })}
                  className="rounded border-slate-600 bg-slate-950 text-sky-500"
                />
                <span>
                  Inclure les abonnements fixes (Ilek Élec 3–12 kVA + Gaz de Bordeaux B1) & entretiens (Chaudière + PAC RGE / 2 ans)
                </span>
              </label>
              {opts.includeFixedCosts && (
                <span className="text-[11px] font-mono text-slate-400">
                  Frais fixes/an :{' '}
                  <strong className="text-orange-300">
                    Mode Gaz {fmtInt(gasAnn.totalFixedAndMaintenanceAnnualEur)} €
                  </strong>{' '}
                  vs{' '}
                  <strong className="text-emerald-300">
                    Mode PAC {fmtInt(pacAnn.totalFixedAndMaintenanceAnnualEur)} €
                  </strong>
                </span>
              )}
            </div>

            {opts.includeFixedCosts && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-950/60 border border-slate-800/80 rounded-lg p-3">
                {/* 1. Abonnement Élec Ilek : Mode 1 (Gaz + Clim) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-orange-300 font-semibold">Élec Ilek · Mode Gaz</span>
                    <span className="font-mono text-slate-300">
                      {Math.round(ILEK_ELEC_SUBSCRIPTION_PRESETS[opts.elecPowerKvaGasMode].annualEur)} €/an
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1 font-mono">
                    {([3, 6, 9, 12] as IlekElecPowerKva[]).map((kva) => {
                      const active = opts.elecPowerKvaGasMode === kva;
                      return (
                        <button
                          key={kva}
                          type="button"
                          onClick={() => updateOpts({ elecPowerKvaGasMode: kva })}
                          title={`Ilek Base ${kva} kVA : ${ILEK_ELEC_SUBSCRIPTION_PRESETS[kva].monthlyEur.toFixed(2)} €/mois (${ILEK_ELEC_SUBSCRIPTION_PRESETS[kva].annualEur.toFixed(2)} €/an)`}
                          className={`py-1 rounded text-[11px] border transition-colors ${
                            active
                              ? 'bg-orange-500 text-slate-950 font-bold border-orange-300'
                              : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-orange-400/50'
                          }`}
                        >
                          {kva} kVA
                        </button>
                      );
                    })}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Ilek Base : {ILEK_ELEC_SUBSCRIPTION_PRESETS[opts.elecPowerKvaGasMode].monthlyEur.toFixed(2)} €/mois
                    {analysis.inverterAdvice.gasPlusClim.estimatedPeakLoadKW > opts.elecPowerKvaGasMode && (
                      <span className="text-amber-400 ml-1">
                        · pic {analysis.inverterAdvice.gasPlusClim.estimatedPeakLoadKW.toFixed(1)} kW
                      </span>
                    )}
                  </div>
                </div>

                {/* 2. Abonnement Élec Ilek : Mode 2 (PAC + Clim) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-emerald-300 font-semibold">Élec Ilek · Mode PAC</span>
                    <span className="font-mono text-slate-300">
                      {Math.round(ILEK_ELEC_SUBSCRIPTION_PRESETS[opts.elecPowerKvaPacMode].annualEur)} €/an
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1 font-mono">
                    {([3, 6, 9, 12] as IlekElecPowerKva[]).map((kva) => {
                      const active = opts.elecPowerKvaPacMode === kva;
                      return (
                        <button
                          key={kva}
                          type="button"
                          onClick={() => updateOpts({ elecPowerKvaPacMode: kva })}
                          title={`Ilek Base ${kva} kVA : ${ILEK_ELEC_SUBSCRIPTION_PRESETS[kva].monthlyEur.toFixed(2)} €/mois (${ILEK_ELEC_SUBSCRIPTION_PRESETS[kva].annualEur.toFixed(2)} €/an)`}
                          className={`py-1 rounded text-[11px] border transition-colors ${
                            active
                              ? 'bg-emerald-500 text-slate-950 font-bold border-emerald-300'
                              : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-emerald-400/50'
                          }`}
                        >
                          {kva} kVA
                        </button>
                      );
                    })}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Ilek Base : {ILEK_ELEC_SUBSCRIPTION_PRESETS[opts.elecPowerKvaPacMode].monthlyEur.toFixed(2)} €/mois
                    {analysis.inverterAdvice.pacPlusClim.estimatedPeakLoadKW > opts.elecPowerKvaPacMode && (
                      <span className="text-amber-400 ml-1">
                        · pic {analysis.inverterAdvice.pacPlusClim.estimatedPeakLoadKW.toFixed(1)} kW
                      </span>
                    )}
                  </div>
                </div>

                {/* 3. Abonnement Gaz de Bordeaux (TRV / Prix repère CRE B1 Chauffage) + Entretien Chaudière */}
                <div className="space-y-1.5">
                  <div className="text-[11px] text-orange-300 font-semibold">
                    Gaz de Bordeaux & Chaudière (Mode 1)
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 font-mono">
                    <div>
                      <label className="block text-[9px] text-slate-400 mb-0.5">Abo. Gaz B1 (€/an)</label>
                      <input
                        type="number"
                        min={0}
                        max={800}
                        step={1}
                        value={Math.round(opts.gasSubscriptionAnnualEur * 100) / 100}
                        onChange={(e) =>
                          updateOpts({
                            gasSubscriptionAnnualEur: Math.max(0, parseFloat(e.target.value) || 0),
                          })
                        }
                        className="w-full bg-slate-900 border border-slate-700 focus:border-orange-400 rounded px-2 py-1 text-xs text-orange-200 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] text-slate-400 mb-0.5">Entretien / an (€)</label>
                      <input
                        type="number"
                        min={0}
                        max={500}
                        step={10}
                        value={opts.gasBoilerMaintenanceAnnualEur}
                        onChange={(e) =>
                          updateOpts({
                            gasBoilerMaintenanceAnnualEur: Math.max(
                              0,
                              parseInt(e.target.value, 10) || 0
                            ),
                          })
                        }
                        className="w-full bg-slate-900 border border-slate-700 focus:border-orange-400 rounded px-2 py-1 text-xs text-orange-200 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Repère CRE B1 : {GAZ_DE_BORDEAUX_SUBSCRIPTION_ANNUAL_EUR.toFixed(2)} €/an · 0 € en Mode PAC
                  </div>
                </div>

                {/* 4. Entretien PAC Air-Air RGE (tous les 2 ans, décret 2020-912) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-emerald-300 font-semibold">Entretien PAC RGE / 2 ans</span>
                    <span className="font-mono text-emerald-200">
                      {Math.round(opts.pacMaintenanceBiennialEur / 2)} €/an
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono">
                    <input
                      type="number"
                      min={0}
                      max={600}
                      step={10}
                      value={opts.pacMaintenanceBiennialEur}
                      onChange={(e) =>
                        updateOpts({
                          pacMaintenanceBiennialEur: Math.max(0, parseInt(e.target.value, 10) || 0),
                        })
                      }
                      className="w-24 bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded px-2 py-1 text-xs text-emerald-200 focus:outline-none"
                    />
                    <span className="text-[10px] text-slate-400">€ TTC / visite (2 ans)</span>
                  </div>
                  <label className="flex items-center gap-1.5 text-[10px] text-slate-400 cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={opts.includePacMaintenanceInGasMode}
                      onChange={(e) =>
                        updateOpts({ includePacMaintenanceInGasMode: e.target.checked })
                      }
                      className="rounded border-slate-600 bg-slate-900 text-orange-400"
                    />
                    <span>Compter aussi en Mode 1 (clim multi-split ≥ 4 kW)</span>
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Comparaison des 2 Modes côte à côte */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Mode 1 : Chaudière Gaz + Climatisation */}
          <div className="bg-slate-900/75 border border-orange-500/30 rounded-xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-orange-300 flex items-center gap-1.5">
                  <Flame className="w-4 h-4" /> Mode 1 — Chaudière Gaz + Climatisation
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Chauffage gaz condensation (η {Math.round((scenario.heatPump.boilerEfficiency ?? 0.93) * 100)}
                  %) + Climatisation Été 2026
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  updateOpts({ pvPowerKWp: analysis.recommendedPvKWp.gasPlusClim.optimalKWp })
                }
                className="px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 transition-colors shrink-0"
                title="Appliquer la puissance PV optimale pour le mode Gaz + Clim"
              >
                PV conseillé : {analysis.recommendedPvKWp.gasPlusClim.optimalKWp}–
                {analysis.recommendedPvKWp.gasPlusClim.comfortKWp} kWc
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5 font-mono">
              <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5">
                <div className="text-[10px] text-slate-400 uppercase">Conso Élec / an</div>
                <div className="text-lg font-bold text-cyan-300 mt-0.5">
                  {fmtInt(gasAnn.totalElecKWh)} <span className="text-xs font-normal">kWh</span>
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  Clim {fmtInt(gasAnn.coolingElecKWh)} · Aux {fmtInt(gasAnn.heatingElecKWh)}
                  {opts.includeBaseLoad ? ` · Talon ${fmtInt(gasAnn.baseAndDhwElecKWh)}` : ''}
                </div>
              </div>
              <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5">
                <div className="text-[10px] text-slate-400 uppercase">Conso Gaz / an</div>
                <div className="text-lg font-bold text-orange-300 mt-0.5">
                  {fmtInt(gasAnn.totalGasKWh)} <span className="text-xs font-normal">kWh</span>
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  ≈ {fmtInt(gasAnn.gasCostEur)} €/an · {fmtInt(gasAnn.co2WithPvKg)} kgCO₂
                </div>
              </div>
              <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5">
                <div className="text-[10px] text-slate-400 uppercase">
                  {opts.includeFixedCosts ? 'Coût global / an' : 'Facture énergie'}
                </div>
                <div className="text-lg font-bold text-white mt-0.5">
                  {fmtInt(gasAnn.costWithPvEur)} <span className="text-xs font-normal">€/an</span>
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5 leading-tight">
                  Énerg. {fmtInt(gasAnn.energyCostWithPvEur)} €
                  {gasAnn.totalFixedAndMaintenanceAnnualEur > 0
                    ? ` + Abts/Entr. ${fmtInt(gasAnn.totalFixedAndMaintenanceAnnualEur)} €`
                    : ''}
                </div>
                <div className="text-[10px] text-emerald-300 mt-0.5">
                  {opts.pvPowerKWp > 0
                    ? `−${fmtInt(gasAnn.annualPvSavingsEur)} €/an grâce au PV`
                    : `Sans PV : ${fmtInt(gasAnn.costWithoutPvEur)} €`}
                </div>
              </div>
            </div>

            {opts.pvPowerKWp > 0 && (
              <div className="bg-slate-950/60 border border-slate-800/80 rounded-lg p-3 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                  <span className="text-slate-300">
                    Autoconso PV :{' '}
                    <strong className="text-emerald-300">
                      {fmtInt(gasAnn.pvSelfConsumedKWh)} kWh
                    </strong>{' '}
                    ({gasAnn.selfConsumptionRatePct.toFixed(0)} % du PV)
                  </span>
                  <span className="text-slate-300">
                    Couverture élec :{' '}
                    <strong className="text-amber-300">
                      {gasAnn.selfProductionRatePct.toFixed(0)} %
                    </strong>{' '}
                    <span className="text-cyan-300">
                      (été : {gasAnn.summerClimCoveragePct.toFixed(0)} %)
                    </span>
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>Soutirage réseau : {fmtInt(gasAnn.gridImportKWh)} kWh/an</span>
                  <span>Surplus injecté : {fmtInt(gasAnn.pvSurplusKWh)} kWh/an</span>
                </div>
                {opts.batteryCapacityKWh > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono pt-1 border-t border-slate-800/70">
                    <span className="text-emerald-300">
                      PV direct : <strong>{fmtInt(gasAnn.pvDirectSelfConsumedKWh)} kWh</strong> (
                      {gasAnn.directAutonomyPct.toFixed(0)} %)
                    </span>
                    <span className="text-fuchsia-300">
                      Batterie ({opts.batteryCapacityKWh} kWh) :{' '}
                      <strong>+{fmtInt(gasAnn.batteryDischargedKWh)} kWh</strong> (+
                      {gasAnn.batteryAutonomyPct.toFixed(0)} % auton.)
                    </span>
                  </div>
                )}
              </div>
            )}
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {analysis.recommendedPvKWp.gasPlusClim.rationale}
            </p>
          </div>

          {/* Mode 2 : Chauffage PAC + Climatisation */}
          <div className="bg-slate-900/75 border border-emerald-500/30 rounded-xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                  <Zap className="w-4 h-4" /> Mode 2 — Chauffage PAC Air-Air + Climatisation
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Tout-électrique : PAC Air-Air hiver (SCOP {scenario.heatPump.scop}, COP variable/mois)
                  + Clim Été 2026
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  updateOpts({ pvPowerKWp: analysis.recommendedPvKWp.pacPlusClim.optimalKWp })
                }
                className="px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 transition-colors shrink-0"
                title="Appliquer la puissance PV optimale pour le mode PAC + Clim"
              >
                PV conseillé : {analysis.recommendedPvKWp.pacPlusClim.optimalKWp}–
                {analysis.recommendedPvKWp.pacPlusClim.comfortKWp} kWc
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5 font-mono">
              <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5">
                <div className="text-[10px] text-slate-400 uppercase">Conso Élec / an</div>
                <div className="text-lg font-bold text-emerald-300 mt-0.5">
                  {fmtInt(pacAnn.totalElecKWh)} <span className="text-xs font-normal">kWh</span>
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  PAC {fmtInt(pacAnn.heatingElecKWh)} · Clim {fmtInt(pacAnn.coolingElecKWh)}
                  {pacAnn.baseAndDhwElecKWh > 0
                    ? ` · Autres ${fmtInt(pacAnn.baseAndDhwElecKWh)}`
                    : ''}
                </div>
              </div>
              <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5">
                <div className="text-[10px] text-slate-400 uppercase">Conso Gaz / CO₂</div>
                <div className="text-lg font-bold text-sky-300 mt-0.5">
                  0 <span className="text-xs font-normal">kWh gaz</span>
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  {fmtInt(pacAnn.co2WithPvKg)} kgCO₂/an (−
                  {fmtInt(Math.max(0, gasAnn.co2WithPvKg - pacAnn.co2WithPvKg))} kg)
                </div>
              </div>
              <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5">
                <div className="text-[10px] text-slate-400 uppercase">
                  {opts.includeFixedCosts ? 'Coût global / an' : 'Facture énergie'}
                </div>
                <div className="text-lg font-bold text-white mt-0.5">
                  {fmtInt(pacAnn.costWithPvEur)} <span className="text-xs font-normal">€/an</span>
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5 leading-tight">
                  Énerg. {fmtInt(pacAnn.energyCostWithPvEur)} €
                  {pacAnn.totalFixedAndMaintenanceAnnualEur > 0
                    ? ` + Abts/Entr. ${fmtInt(pacAnn.totalFixedAndMaintenanceAnnualEur)} €`
                    : ''}
                </div>
                <div className="text-[10px] text-emerald-300 mt-0.5">
                  {opts.pvPowerKWp > 0
                    ? `−${fmtInt(pacAnn.annualPvSavingsEur)} €/an grâce au PV`
                    : `Sans PV : ${fmtInt(pacAnn.costWithoutPvEur)} €`}
                </div>
              </div>
            </div>

            {opts.pvPowerKWp > 0 && (
              <div className="bg-slate-950/60 border border-slate-800/80 rounded-lg p-3 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                  <span className="text-slate-300">
                    Autoconso PV :{' '}
                    <strong className="text-emerald-300">
                      {fmtInt(pacAnn.pvSelfConsumedKWh)} kWh
                    </strong>{' '}
                    ({pacAnn.selfConsumptionRatePct.toFixed(0)} % du PV)
                  </span>
                  <span className="text-slate-300">
                    Couverture élec :{' '}
                    <strong className="text-amber-300">
                      {pacAnn.selfProductionRatePct.toFixed(0)} %
                    </strong>{' '}
                    <span className="text-cyan-300">
                      (été : {pacAnn.summerClimCoveragePct.toFixed(0)} %)
                    </span>
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>Soutirage réseau : {fmtInt(pacAnn.gridImportKWh)} kWh/an</span>
                  <span>Surplus injecté : {fmtInt(pacAnn.pvSurplusKWh)} kWh/an</span>
                </div>
                {opts.batteryCapacityKWh > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono pt-1 border-t border-slate-800/70">
                    <span className="text-emerald-300">
                      PV direct : <strong>{fmtInt(pacAnn.pvDirectSelfConsumedKWh)} kWh</strong> (
                      {pacAnn.directAutonomyPct.toFixed(0)} %)
                    </span>
                    <span className="text-fuchsia-300">
                      Batterie ({opts.batteryCapacityKWh} kWh) :{' '}
                      <strong>+{fmtInt(pacAnn.batteryDischargedKWh)} kWh</strong> (+
                      {pacAnn.batteryAutonomyPct.toFixed(0)} % auton.)
                    </span>
                  </div>
                )}
                {pacAnn.dhwElecKWh > 0 && (
                  <div className="flex items-center justify-between text-[11px] font-mono text-violet-300 pt-1 border-t border-slate-800/70">
                    <span>
                      ECS ({DHW_SOLAR_CONTROL_PRESETS[opts.dhwSolarControl].shortLabel}) couverte par PV :
                    </span>
                    <strong>
                      {fmtInt(pacAnn.dhwPvSelfConsumedKWh)} / {fmtInt(pacAnn.dhwElecKWh)} kWh (
                      {pacAnn.dhwSolarCoveragePct.toFixed(0)} %)
                    </strong>
                  </div>
                )}
              </div>
            )}
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {analysis.recommendedPvKWp.pacPlusClim.rationale}
            </p>
          </div>
        </div>

        {/* Bandeau Verdict Comparatif : 4 scénarios ancrés sur la référence « Gaz + Clim, sans PV » */}
        <div className="bg-sky-950/35 border border-sky-500/30 rounded-xl p-4 space-y-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold uppercase tracking-wider text-sky-300 text-[11px]">
              <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
              Comparatif des 4 scénarios par rapport à la base actuelle (Gaz + Clim, sans PV)
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              Référence : {fmtInt(baseRefCostEur)} €/an · {fmtInt(gasAnn.co2WithoutPvKg)} kgCO₂/an
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono">
            {/* 1. Base de référence : Gaz sans PV */}
            <div className="bg-slate-950/75 border border-slate-700 rounded-lg p-3">
              <div className="text-[10px] text-slate-400 uppercase font-sans font-semibold">
                1. Base · Gaz + Clim, sans PV
              </div>
              <div className="text-lg font-bold text-slate-100 mt-1">
                {fmtInt(baseRefCostEur)} <span className="text-xs font-normal text-slate-400">€/an</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1">Référence (0 €/an)</div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                {fmtInt(gasAnn.co2WithoutPvKg)} kgCO₂/an
              </div>
            </div>

            {/* 2. Gaz + PV */}
            <div className="bg-slate-950/75 border border-amber-500/35 rounded-lg p-3">
              <div className="text-[10px] text-amber-300 uppercase font-sans font-semibold">
                2. Gaz + Clim + PV ({pvConfigLabel})
              </div>
              <div className="text-lg font-bold text-white mt-1">
                {fmtInt(gasAnn.costWithPvEur)} <span className="text-xs font-normal text-slate-400">€/an</span>
              </div>
              <div
                className={`text-[11px] font-semibold mt-1 ${
                  deltaGasWithPvVsBase <= 0 ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {deltaGasWithPvVsBase <= 0 ? '−' : '+'}
                {fmtInt(Math.abs(deltaGasWithPvVsBase))} €/an vs base
                {baseRefCostEur > 0
                  ? ` (${deltaGasWithPvVsBase <= 0 ? '−' : '+'}${Math.round(
                      (Math.abs(deltaGasWithPvVsBase) / baseRefCostEur) * 100
                    )} %)`
                  : ''}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                {fmtInt(gasAnn.co2WithPvKg)} kgCO₂/an (
                −{fmtInt(Math.max(0, gasAnn.co2WithoutPvKg - gasAnn.co2WithPvKg))} kg)
              </div>
            </div>

            {/* 3. PAC sans PV */}
            <div className="bg-slate-950/75 border border-cyan-500/35 rounded-lg p-3">
              <div className="text-[10px] text-cyan-300 uppercase font-sans font-semibold">
                3. PAC + Clim, sans PV
              </div>
              <div className="text-lg font-bold text-white mt-1">
                {fmtInt(pacAnn.costWithoutPvEur)} <span className="text-xs font-normal text-slate-400">€/an</span>
              </div>
              <div
                className={`text-[11px] font-semibold mt-1 ${
                  deltaPacNoPvVsBase <= 0 ? 'text-emerald-300' : 'text-orange-300'
                }`}
              >
                {deltaPacNoPvVsBase <= 0 ? '−' : '+'}
                {fmtInt(Math.abs(deltaPacNoPvVsBase))} €/an vs base
                {baseRefCostEur > 0
                  ? ` (${deltaPacNoPvVsBase <= 0 ? '−' : '+'}${Math.round(
                      (Math.abs(deltaPacNoPvVsBase) / baseRefCostEur) * 100
                    )} %)`
                  : ''}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                {fmtInt(pacAnn.co2WithoutPvKg)} kgCO₂/an (
                −{fmtInt(Math.max(0, gasAnn.co2WithoutPvKg - pacAnn.co2WithoutPvKg))} kg)
              </div>
            </div>

            {/* 4. PAC + PV */}
            <div className="bg-emerald-950/35 border border-emerald-500/45 rounded-lg p-3">
              <div className="text-[10px] text-emerald-300 uppercase font-sans font-semibold">
                4. PAC + Clim + PV ({pvConfigLabel})
              </div>
              <div className="text-lg font-bold text-emerald-200 mt-1">
                {fmtInt(pacAnn.costWithPvEur)} <span className="text-xs font-normal text-emerald-300/70">€/an</span>
              </div>
              <div
                className={`text-[11px] font-semibold mt-1 ${
                  deltaPacWithPvVsBase <= 0 ? 'text-emerald-300' : 'text-orange-300'
                }`}
              >
                {deltaPacWithPvVsBase <= 0 ? '−' : '+'}
                {fmtInt(Math.abs(deltaPacWithPvVsBase))} €/an vs base
                {baseRefCostEur > 0
                  ? ` (${deltaPacWithPvVsBase <= 0 ? '−' : '+'}${Math.round(
                      (Math.abs(deltaPacWithPvVsBase) / baseRefCostEur) * 100
                    )} %)`
                  : ''}
              </div>
              <div className="text-[10px] text-emerald-200/70 mt-0.5">
                {fmtInt(pacAnn.co2WithPvKg)} kgCO₂/an (
                −{fmtInt(Math.max(0, gasAnn.co2WithoutPvKg - pacAnn.co2WithPvKg))} kg)
              </div>
            </div>
          </div>

          <div className="text-slate-200 leading-relaxed pt-1 border-t border-sky-500/20">
            <strong>Synthèse vs base (Gaz sans PV) :</strong>{' '}
            {deltaPacWithPvVsBase <= 0 ? (
              <>
                passer en <strong className="text-emerald-300">PAC + Clim + PV ({pvConfigLabel})</strong>{' '}
                réduit la facture énergie de{' '}
                <strong className="text-emerald-300">
                  −{fmtInt(Math.abs(deltaPacWithPvVsBase))} €/an
                </strong>{' '}
                et les émissions de{' '}
                <strong className="text-sky-300">
                  −{fmtInt(Math.max(0, gasAnn.co2WithoutPvKg - pacAnn.co2WithPvKg))} kgCO₂/an
                </strong>
                .
              </>
            ) : (
              <>
                le passage en <strong className="text-orange-300">PAC + Clim + PV</strong> augmente la
                facture énergie de{' '}
                <strong className="text-orange-300">
                  +{fmtInt(deltaPacWithPvVsBase)} €/an
                </strong>{' '}
                vs la base Gaz sans PV.
              </>
            )}{' '}
            <span className="text-slate-400">
              À PV identique ({pvConfigLabel}),{' '}
              {deltaCostWithPv <= 0
                ? `PAC + Clim économise ${fmtInt(Math.abs(deltaCostWithPv))} €/an face à Gaz + Clim`
                : `Gaz + Clim coûte ${fmtInt(deltaCostWithPv)} €/an de moins que PAC + Clim`}{' '}
              ({deltaCostNoPv <= 0
                ? `−${fmtInt(Math.abs(deltaCostNoPv))} €/an`
                : `+${fmtInt(deltaCostNoPv)} €/an`}{' '}
              sans PV). En été 2026, le PV couvre ~{Math.round(pacAnn.summerClimCoveragePct)} % de
              l'électricité estivale.
            </span>
          </div>
        </div>

        {/* Détail transparent du calcul de la facture annuelle (Électricité + Gaz) */}
        <div className="bg-slate-900/75 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                <Receipt className="w-4 h-4 text-amber-400" />
                Détail du calcul des factures annuelles (Électricité + Gaz)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Décomposition exacte poste par poste :{' '}
                <span className="font-mono text-slate-300">
                  Coût global = Énergie (Gaz + Élec réseau − Revente PV)
                  {opts.includeFixedCosts ? ' + Abonnements (Ilek + Gaz) + Entretiens' : ' (hors abonnements)'}
                </span>
                .
              </p>
            </div>
            {/* Tarifs unitaires modifiables directement */}
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <label className="flex items-center gap-1.5 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5">
                <span className="text-cyan-300 text-[11px]">Élec :</span>
                <input
                  type="number"
                  step="0.005"
                  min="0.05"
                  max="1"
                  value={analysis.tariffs.elecPriceEurPerKWh}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v >= 0) updateHeatPump({ electricityPriceEur: v });
                  }}
                  className="w-16 bg-transparent text-white text-right focus:outline-none"
                />
                <span className="text-slate-400 text-[10px]">€/kWh</span>
              </label>
              <label className="flex items-center gap-1.5 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5">
                <span className="text-orange-300 text-[11px]">Gaz :</span>
                <input
                  type="number"
                  step="0.005"
                  min="0.04"
                  max="0.5"
                  value={analysis.tariffs.gasPriceEurPerKWh}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v >= 0) updateHeatPump({ gasPriceEur: v });
                  }}
                  className="w-16 bg-transparent text-white text-right focus:outline-none"
                />
                <span className="text-slate-400 text-[10px]">€/kWh</span>
              </label>
              <div className="bg-slate-950/80 border border-slate-800 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-300">
                Revente PV :{' '}
                <strong className={analysis.tariffs.sellSurplusEnabled ? 'text-emerald-300' : 'text-slate-500'}>
                  {analysis.tariffs.sellSurplusEnabled
                    ? `${analysis.tariffs.feedInPriceEurPerKWh.toFixed(2)} €/kWh`
                    : 'désactivée (0 €)'}
                </strong>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            {/* Tableau détail Mode 1 : Chaudière Gaz + Clim */}
            <div className="bg-slate-950/70 border border-orange-500/25 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="font-bold text-orange-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5" /> Mode 1 — Chaudière Gaz + Clim
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  η = {Math.round(analysis.tariffs.boilerEfficiency * 100)} % PCS · SEER {analysis.tariffs.seer.toFixed(1)}
                </span>
              </div>
              <table className="w-full font-mono text-[11px]">
                <tbody className="divide-y divide-slate-800/60">
                  <tr>
                    <td className="py-1.5 text-slate-300">
                      Gaz chauffage{' '}
                      <span className="text-slate-500">
                        ({fmtInt(analysis.summer2026Report.annualHeatingNeedKWh)} kWh ÷{' '}
                        {Math.round(analysis.tariffs.boilerEfficiency * 100)} %)
                      </span>
                    </td>
                    <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                      {fmtInt(gasAnn.gasHeatingKWh)} kWh × {analysis.tariffs.gasPriceEurPerKWh.toFixed(3)}
                    </td>
                    <td className="py-1.5 text-right font-semibold text-orange-300 w-20">
                      {fmtInt(gasAnn.gasHeatingCostEur)} €
                    </td>
                  </tr>
                  {gasAnn.gasDhwKWh > 0 && (
                    <tr>
                      <td className="py-1.5 text-slate-300">Gaz ECS (eau chaude)</td>
                      <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                        {fmtInt(gasAnn.gasDhwKWh)} kWh × {analysis.tariffs.gasPriceEurPerKWh.toFixed(3)}
                      </td>
                      <td className="py-1.5 text-right font-semibold text-orange-300">
                        {fmtInt(gasAnn.gasDhwCostEur)} €
                      </td>
                    </tr>
                  )}
                  <tr className="bg-orange-950/20">
                    <td className="py-1.5 font-semibold text-orange-200">Sous-total Gaz annuel</td>
                    <td className="py-1.5 text-right text-orange-200/80">{fmtInt(gasAnn.totalGasKWh)} kWh</td>
                    <td className="py-1.5 text-right font-bold text-orange-200">{fmtInt(gasAnn.gasCostEur)} €</td>
                  </tr>

                  <tr>
                    <td className="py-1.5 text-slate-300">
                      Auxiliaires chaudière <span className="text-slate-500">(veille + circulateur)</span>
                    </td>
                    <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                      {fmtInt(gasAnn.heatingElecKWh)} kWh × {analysis.tariffs.elecPriceEurPerKWh.toFixed(2)}
                    </td>
                    <td className="py-1.5 text-right text-slate-200">
                      {fmtInt(gasAnn.heatingElecKWh * analysis.tariffs.elecPriceEurPerKWh)} €
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 text-slate-300">
                      Climatisation Été 2026{' '}
                      <span className="text-slate-500">
                        ({fmtInt(analysis.summer2026Report.cooling.annualCoolingNeedKWh)} kWh froid)
                      </span>
                    </td>
                    <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                      {fmtInt(gasAnn.coolingElecKWh)} kWh × {analysis.tariffs.elecPriceEurPerKWh.toFixed(2)}
                    </td>
                    <td className="py-1.5 text-right text-cyan-300">
                      {fmtInt(gasAnn.coolingElecKWh * analysis.tariffs.elecPriceEurPerKWh)} €
                    </td>
                  </tr>
                  {gasAnn.baseElecKWh > 0 && (
                    <tr>
                      <td className="py-1.5 text-slate-300">Talon électrique domestique (hors CVC)</td>
                      <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                        {fmtInt(gasAnn.baseElecKWh)} kWh × {analysis.tariffs.elecPriceEurPerKWh.toFixed(2)}
                      </td>
                      <td className="py-1.5 text-right text-slate-200">
                        {fmtInt(gasAnn.baseElecKWh * analysis.tariffs.elecPriceEurPerKWh)} €
                      </td>
                    </tr>
                  )}
                  <tr className="bg-slate-900/70">
                    <td className="py-1.5 text-slate-200 font-semibold">Total Électricité brute (sans PV)</td>
                    <td className="py-1.5 text-right text-slate-300">{fmtInt(gasAnn.totalElecKWh)} kWh</td>
                    <td className="py-1.5 text-right font-semibold text-slate-200">
                      {fmtInt(gasAnn.elecGrossCostWithoutPvEur)} €
                    </td>
                  </tr>

                  {opts.pvPowerKWp > 0 && (
                    <>
                      <tr>
                        <td className="py-1.5 text-emerald-300">− Autoconsommation PV direct</td>
                        <td className="py-1.5 text-right text-emerald-400/80 whitespace-nowrap">
                          −{fmtInt(gasAnn.pvDirectSelfConsumedKWh)} kWh × {analysis.tariffs.elecPriceEurPerKWh.toFixed(2)}
                        </td>
                        <td className="py-1.5 text-right text-emerald-300">
                          −{fmtInt(gasAnn.pvDirectSavingsEur)} €
                        </td>
                      </tr>
                      {opts.batteryCapacityKWh > 0 && (
                        <tr>
                          <td className="py-1.5 text-fuchsia-300">− Autoconsommation Batterie ({opts.batteryCapacityKWh} kWh)</td>
                          <td className="py-1.5 text-right text-fuchsia-400/80 whitespace-nowrap">
                            −{fmtInt(gasAnn.batteryDischargedKWh)} kWh × {analysis.tariffs.elecPriceEurPerKWh.toFixed(2)}
                          </td>
                          <td className="py-1.5 text-right text-fuchsia-300">
                            −{fmtInt(gasAnn.batterySavingsEur)} €
                          </td>
                        </tr>
                      )}
                      <tr className="bg-cyan-950/25">
                        <td className="py-1.5 font-semibold text-cyan-200">= Électricité soutirée réseau</td>
                        <td className="py-1.5 text-right text-cyan-200/80">{fmtInt(gasAnn.gridImportKWh)} kWh</td>
                        <td className="py-1.5 text-right font-bold text-cyan-200">
                          {fmtInt(gasAnn.elecGridImportCostEur)} €
                        </td>
                      </tr>
                      <tr>
                        <td className="py-1.5 text-emerald-300">
                          − Revente surplus PV injecté
                          {!analysis.tariffs.sellSurplusEnabled && (
                            <span className="text-slate-500"> (désactivée)</span>
                          )}
                        </td>
                        <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                          {fmtInt(gasAnn.pvSurplusKWh)} kWh × {analysis.tariffs.feedInPriceEurPerKWh.toFixed(2)}
                        </td>
                        <td className="py-1.5 text-right text-emerald-300">
                          {gasAnn.surplusRevenueEur > 0.5 ? `−${fmtInt(gasAnn.surplusRevenueEur)} €` : '0 €'}
                        </td>
                      </tr>
                    </>
                  )}

                  {opts.includeFixedCosts && (
                    <>
                      <tr className="bg-slate-900/70">
                        <td className="py-1.5 font-semibold text-slate-200">Sous-total Énergie nette</td>
                        <td className="py-1.5 text-right text-[10px] text-slate-400">
                          Gaz + Élec réseau{gasAnn.surplusRevenueEur > 0.5 ? ' − Rev.' : ''}
                        </td>
                        <td className="py-1.5 text-right font-semibold text-slate-100">
                          {fmtInt(gasAnn.energyCostWithPvEur)} €
                        </td>
                      </tr>
                      <tr>
                        <td className="py-1.5 text-orange-300">
                          + Abonnement Gaz de Bordeaux <span className="text-slate-500">(B1 Chauffage)</span>
                        </td>
                        <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                          {(gasAnn.gasSubscriptionAnnualEur / 12).toFixed(2)} €/mois × 12
                        </td>
                        <td className="py-1.5 text-right text-orange-300">
                          +{fmtInt(gasAnn.gasSubscriptionAnnualEur)} €
                        </td>
                      </tr>
                      <tr>
                        <td className="py-1.5 text-cyan-300">
                          + Abonnement Élec Ilek <span className="text-slate-500">({gasAnn.elecPowerKva} kVA Base)</span>
                        </td>
                        <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                          {ILEK_ELEC_SUBSCRIPTION_PRESETS[gasAnn.elecPowerKva].monthlyEur.toFixed(2)} €/mois × 12
                        </td>
                        <td className="py-1.5 text-right text-cyan-300">
                          +{fmtInt(gasAnn.elecSubscriptionAnnualEur)} €
                        </td>
                      </tr>
                      <tr>
                        <td className="py-1.5 text-amber-300">
                          + Entretien chaudière gaz <span className="text-slate-500">(obligatoire 1×/an)</span>
                        </td>
                        <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">1 visite / an</td>
                        <td className="py-1.5 text-right text-amber-300">
                          +{fmtInt(gasAnn.boilerMaintenanceAnnualEur)} €
                        </td>
                      </tr>
                      {gasAnn.pacMaintenanceAnnualEur > 0 && (
                        <tr>
                          <td className="py-1.5 text-emerald-300">
                            + Entretien Clim/PAC RGE <span className="text-slate-500">(tous les 2 ans)</span>
                          </td>
                          <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                            {fmtInt(opts.pacMaintenanceBiennialEur)} € ÷ 2 ans
                          </td>
                          <td className="py-1.5 text-right text-emerald-300">
                            +{fmtInt(gasAnn.pacMaintenanceAnnualEur)} €
                          </td>
                        </tr>
                      )}
                    </>
                  )}

                  <tr className="bg-slate-800/70">
                    <td className="py-2 font-bold text-white">
                      = {opts.includeFixedCosts ? 'COÛT GLOBAL TOUT COMPRIS / AN' : 'FACTURE ÉNERGIE NETTE / AN'}
                      <div className="text-[10px] font-normal text-slate-400">
                        Sans PV : {fmtInt(gasAnn.costWithoutPvEur)} €/an · Gain PV : −
                        {fmtInt(gasAnn.annualPvSavingsEur)} €/an
                      </div>
                    </td>
                    <td className="py-2 text-right text-[10px] text-slate-400">
                      {opts.includeFixedCosts ? 'Énergie + Abts + Entr.' : 'Énergie seule'}
                    </td>
                    <td className="py-2 text-right font-bold text-sm text-white">
                      {fmtInt(gasAnn.costWithPvEur)} €
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Tableau détail Mode 2 : PAC Air-Air + Clim */}
            <div className="bg-slate-950/70 border border-emerald-500/25 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="font-bold text-emerald-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5" /> Mode 2 — Chauffage PAC Air-Air + Clim
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  SCOP {analysis.tariffs.scop.toFixed(1)} · SEER {analysis.tariffs.seer.toFixed(1)} · 0 € gaz
                </span>
              </div>
              <table className="w-full font-mono text-[11px]">
                <tbody className="divide-y divide-slate-800/60">
                  <tr>
                    <td className="py-1.5 text-slate-300">
                      Chauffage PAC Air-Air{' '}
                      <span className="text-slate-500">
                        ({fmtInt(analysis.summer2026Report.annualHeatingNeedKWh)} kWh ÷ SCOP {analysis.tariffs.scop.toFixed(1)})
                      </span>
                    </td>
                    <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                      {fmtInt(pacAnn.heatingElecKWh)} kWh × {analysis.tariffs.elecPriceEurPerKWh.toFixed(2)}
                    </td>
                    <td className="py-1.5 text-right font-semibold text-amber-300 w-20">
                      {fmtInt(pacAnn.heatingElecKWh * analysis.tariffs.elecPriceEurPerKWh)} €
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 text-slate-300">
                      Climatisation Été 2026{' '}
                      <span className="text-slate-500">
                        ({fmtInt(analysis.summer2026Report.cooling.annualCoolingNeedKWh)} kWh froid)
                      </span>
                    </td>
                    <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                      {fmtInt(pacAnn.coolingElecKWh)} kWh × {analysis.tariffs.elecPriceEurPerKWh.toFixed(2)}
                    </td>
                    <td className="py-1.5 text-right text-cyan-300">
                      {fmtInt(pacAnn.coolingElecKWh * analysis.tariffs.elecPriceEurPerKWh)} €
                    </td>
                  </tr>
                  {pacAnn.baseElecKWh > 0 && (
                    <tr>
                      <td className="py-1.5 text-slate-300">Talon électrique domestique (hors CVC)</td>
                      <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                        {fmtInt(pacAnn.baseElecKWh)} kWh × {analysis.tariffs.elecPriceEurPerKWh.toFixed(2)}
                      </td>
                      <td className="py-1.5 text-right text-slate-200">
                        {fmtInt(pacAnn.baseElecKWh * analysis.tariffs.elecPriceEurPerKWh)} €
                      </td>
                    </tr>
                  )}
                  {pacAnn.dhwElecKWh > 0 && (
                    <tr>
                      <td className="py-1.5 text-violet-300">
                        ECS électrique ({DHW_SOLAR_CONTROL_PRESETS[opts.dhwSolarControl].shortLabel})
                      </td>
                      <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                        {fmtInt(pacAnn.dhwElecKWh)} kWh × {analysis.tariffs.elecPriceEurPerKWh.toFixed(2)}
                      </td>
                      <td className="py-1.5 text-right text-violet-300">
                        {fmtInt(pacAnn.dhwElecKWh * analysis.tariffs.elecPriceEurPerKWh)} €
                      </td>
                    </tr>
                  )}
                  <tr className="bg-slate-900/70">
                    <td className="py-1.5 text-slate-200 font-semibold">Total Électricité brute (sans PV)</td>
                    <td className="py-1.5 text-right text-slate-300">{fmtInt(pacAnn.totalElecKWh)} kWh</td>
                    <td className="py-1.5 text-right font-semibold text-slate-200">
                      {fmtInt(pacAnn.elecGrossCostWithoutPvEur)} €
                    </td>
                  </tr>

                  {opts.pvPowerKWp > 0 && (
                    <>
                      <tr>
                        <td className="py-1.5 text-emerald-300">− Autoconsommation PV direct</td>
                        <td className="py-1.5 text-right text-emerald-400/80 whitespace-nowrap">
                          −{fmtInt(pacAnn.pvDirectSelfConsumedKWh)} kWh × {analysis.tariffs.elecPriceEurPerKWh.toFixed(2)}
                        </td>
                        <td className="py-1.5 text-right text-emerald-300">
                          −{fmtInt(pacAnn.pvDirectSavingsEur)} €
                        </td>
                      </tr>
                      {opts.batteryCapacityKWh > 0 && (
                        <tr>
                          <td className="py-1.5 text-fuchsia-300">− Autoconsommation Batterie ({opts.batteryCapacityKWh} kWh)</td>
                          <td className="py-1.5 text-right text-fuchsia-400/80 whitespace-nowrap">
                            −{fmtInt(pacAnn.batteryDischargedKWh)} kWh × {analysis.tariffs.elecPriceEurPerKWh.toFixed(2)}
                          </td>
                          <td className="py-1.5 text-right text-fuchsia-300">
                            −{fmtInt(pacAnn.batterySavingsEur)} €
                          </td>
                        </tr>
                      )}
                      <tr className="bg-cyan-950/25">
                        <td className="py-1.5 font-semibold text-cyan-200">= Électricité soutirée réseau</td>
                        <td className="py-1.5 text-right text-cyan-200/80">{fmtInt(pacAnn.gridImportKWh)} kWh</td>
                        <td className="py-1.5 text-right font-bold text-cyan-200">
                          {fmtInt(pacAnn.elecGridImportCostEur)} €
                        </td>
                      </tr>
                      <tr>
                        <td className="py-1.5 text-emerald-300">
                          − Revente surplus PV injecté
                          {!analysis.tariffs.sellSurplusEnabled && (
                            <span className="text-slate-500"> (désactivée)</span>
                          )}
                        </td>
                        <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                          {fmtInt(pacAnn.pvSurplusKWh)} kWh × {analysis.tariffs.feedInPriceEurPerKWh.toFixed(2)}
                        </td>
                        <td className="py-1.5 text-right text-emerald-300">
                          {pacAnn.surplusRevenueEur > 0.5 ? `−${fmtInt(pacAnn.surplusRevenueEur)} €` : '0 €'}
                        </td>
                      </tr>
                    </>
                  )}

                  {opts.includeFixedCosts && (
                    <>
                      <tr className="bg-slate-900/70">
                        <td className="py-1.5 font-semibold text-slate-200">Sous-total Énergie nette</td>
                        <td className="py-1.5 text-right text-[10px] text-slate-400">
                          Élec réseau{pacAnn.surplusRevenueEur > 0.5 ? ' − Rev.' : ''}
                        </td>
                        <td className="py-1.5 text-right font-semibold text-slate-100">
                          {fmtInt(pacAnn.energyCostWithPvEur)} €
                        </td>
                      </tr>
                      <tr>
                        <td className="py-1.5 text-slate-400">
                          + Abonnement Gaz <span className="text-emerald-400/90">(compteur résilié)</span>
                        </td>
                        <td className="py-1.5 text-right text-slate-500">0 €</td>
                        <td className="py-1.5 text-right text-emerald-300">0 €</td>
                      </tr>
                      <tr>
                        <td className="py-1.5 text-cyan-300">
                          + Abonnement Élec Ilek <span className="text-slate-500">({pacAnn.elecPowerKva} kVA Base)</span>
                        </td>
                        <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                          {ILEK_ELEC_SUBSCRIPTION_PRESETS[pacAnn.elecPowerKva].monthlyEur.toFixed(2)} €/mois × 12
                        </td>
                        <td className="py-1.5 text-right text-cyan-300">
                          +{fmtInt(pacAnn.elecSubscriptionAnnualEur)} €
                        </td>
                      </tr>
                      <tr>
                        <td className="py-1.5 text-emerald-300">
                          + Entretien PAC Air-Air RGE <span className="text-slate-500">(décret 2020-912 · /2 ans)</span>
                        </td>
                        <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">
                          {fmtInt(opts.pacMaintenanceBiennialEur)} € ÷ 2 ans
                        </td>
                        <td className="py-1.5 text-right text-emerald-300">
                          +{fmtInt(pacAnn.pacMaintenanceAnnualEur)} €
                        </td>
                      </tr>
                    </>
                  )}

                  <tr className="bg-slate-800/70">
                    <td className="py-2 font-bold text-white">
                      = {opts.includeFixedCosts ? 'COÛT GLOBAL TOUT COMPRIS / AN' : 'FACTURE ÉNERGIE NETTE / AN'}
                      <div className="text-[10px] font-normal text-slate-400">
                        Sans PV : {fmtInt(pacAnn.costWithoutPvEur)} €/an · Gain PV : −
                        {fmtInt(pacAnn.annualPvSavingsEur)} €/an
                      </div>
                    </td>
                    <td className="py-2 text-right text-[10px] text-slate-400">
                      {opts.includeFixedCosts ? 'Énergie + Abts + Entr.' : 'Énergie seule'}
                    </td>
                    <td className="py-2 text-right font-bold text-sm text-white">
                      {fmtInt(pacAnn.costWithPvEur)} €
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-slate-950/60 border border-slate-800/80 rounded-lg p-3 text-[11px] text-slate-400 leading-relaxed flex items-start gap-2">
            <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
            <div>
              <strong className="text-slate-200">Sources tarifaires abonnements & entretiens :</strong>{' '}
              abonnement gaz calibré sur <strong className="text-orange-300">Gaz de Bordeaux (profil Chauffage B1 / Prix repère CRE ex-TRV : 360,79 € TTC/an)</strong>,{' '}
              abonnement électricité sur <strong className="text-cyan-300">Ilek Option Base TTC</strong> (3 kVA : 219 € · 6 kVA : 301 € · 9 kVA : 409 € · 12 kVA : 520 €/an),{' '}
              entretien annuel obligatoire chaudière gaz (160 €/an) et entretien obligatoire PAC Air-Air tous les 2 ans par artisan RGE / attestation fluides (décret n° 2020-912, lissé sur 2 ans).{' '}
              <span className="text-slate-500">
                Tous ces montants sont ajustables dans le panneau de paramètres en haut ; l'onglet « Bilan Thermique » n'affiche quant à lui que l'énergie pure Chauffage + Clim.
              </span>
            </div>
          </div>
        </div>

        {/* Graphique mensuel SVG interactif */}
        <div className="bg-slate-900/75 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">
                Profil mensuel Électricité consommée vs Production PV (kWh / mois)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Survolez un mois pour inspecter le détail exact (chauffage, clim été 2026, PV
                autoconsommé, soutirage réseau).
              </p>
            </div>
            <div className="flex flex-wrap items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5 text-xs gap-0.5">
              {(
                [
                  ['duel', 'Duel Élec'],
                  ['source_pac', 'PV / Bat / Réseau (PAC)'],
                  ['source_gas', 'PV / Bat / Réseau (Gaz)'],
                  ['pac_clim', 'Usages PAC'],
                  ['gas_clim', 'Usages Gaz'],
                ] as const
              ).map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setChartMode(id)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    chartMode === id
                      ? 'bg-sky-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {/* Légende dynamique */}
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-300">
            {chartMode === 'duel' ? (
              <>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-orange-400/90 inline-block" />
                  Élec Mode Gaz + Clim
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-emerald-400/90 inline-block" />
                  Élec Mode PAC + Clim
                </span>
              </>
            ) : chartMode === 'source_pac' || chartMode === 'source_gas' ? (
              <>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-emerald-500 inline-block" />
                  PV direct autoconsommé
                </span>
                <span className="flex items-center gap-1.5 text-fuchsia-300">
                  <span className="w-3 h-3 rounded-sm bg-fuchsia-400 inline-block" />
                  Batterie restituée ({opts.batteryCapacityKWh} kWh)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-slate-600 inline-block" />
                  Soutiré réseau (EDF)
                </span>
              </>
            ) : chartMode === 'pac_clim' ? (
              <>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-amber-500 inline-block" />
                  Chauffage PAC
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-cyan-400 inline-block" />
                  Clim Été 2026
                </span>
                {opts.includePacElectricDhw && opts.annualPacDhwElecKWh > 0 && (
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-violet-400 inline-block" />
                    ECS Cumulus / CET
                  </span>
                )}
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-slate-500 inline-block" />
                  Talon domestique
                </span>
              </>
            ) : (
              <>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-orange-400 inline-block" />
                  Auxiliaires chaudière
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-cyan-400 inline-block" />
                  Clim Été 2026
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-slate-500 inline-block" />
                  Talon domestique
                </span>
              </>
            )}
            {opts.pvPowerKWp > 0 && (
              <>
                <span className="flex items-center gap-1.5 text-yellow-300 font-medium">
                  <span className="w-4 h-0.5 bg-yellow-300 inline-block" />
                  Production PV ({opts.pvPowerKWp} kWc)
                </span>
                <label className="flex items-center gap-1.5 text-yellow-200 cursor-pointer bg-yellow-500/10 border border-yellow-500/30 px-2 py-0.5 rounded select-none">
                  <input
                    type="checkbox"
                    checked={showSurplusInChart}
                    onChange={(e) => setShowSurplusInChart(e.target.checked)}
                    className="accent-yellow-400"
                  />
                  <span className="w-2.5 h-2.5 rounded-sm bg-yellow-300/60 border border-yellow-300 inline-block" />
                  Afficher surplus PV
                </label>
              </>
            )}
            <span className="ml-auto text-[10px] font-mono text-cyan-300/80 bg-cyan-500/10 border border-cyan-500/25 px-2 py-0.5 rounded">
              Zone bleutée (Juin–Sep) = Relevés réels Été 2026
            </span>
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full min-w-[680px] h-auto select-none"
            >
              {/* Fond été 2026 (Juin=5 .. Sep=8) */}
              <rect
                x={padL + 5 * colW}
                y={padT}
                width={4 * colW}
                height={plotH}
                fill="rgba(34, 211, 238, 0.06)"
                rx={4}
              />

              {/* Lignes horizontales & axes Y */}
              {yTicks.map((tick) => {
                const y = yOf(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={svgW - padR}
                      y2={y}
                      stroke="#1e293b"
                      strokeDasharray={tick === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={padL - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fontSize="10"
                      fill="#94a3b8"
                      fontFamily="ui-monospace, monospace"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {/* Aire + courbe PV en arrière-plan doux */}
              {opts.pvPowerKWp > 0 && (
                <polygon points={pvAreaPoints} fill="rgba(250, 204, 21, 0.11)" />
              )}

              {/* Barres par mois */}
              {analysis.months.map((m, idx) => {
                const x0 = padL + idx * colW;
                const isHov = hoveredMonth === m.month;

                return (
                  <g
                    key={m.month}
                    onMouseEnter={() => setHoveredMonth(m.month)}
                    onMouseLeave={() => setHoveredMonth(null)}
                    className="cursor-pointer"
                  >
                    {/* Surbrillance colonne */}
                    <rect
                      x={x0 + 2}
                      y={padT}
                      width={colW - 4}
                      height={plotH}
                      fill={isHov ? 'rgba(56, 189, 248, 0.09)' : 'transparent'}
                      rx={4}
                    />

                    {chartMode === 'duel' ? (
                      showSurplusInChart && opts.pvPowerKWp > 0 ? (
                        <>
                          {/* Barre Gaz + Clim */}
                          <rect
                            x={x0 + colW * 0.08}
                            y={yOf(m.gasPlusClim.totalElecKWh)}
                            width={colW * 0.25}
                            height={hOf(m.gasPlusClim.totalElecKWh)}
                            fill="#fb923c"
                            opacity={isHov ? 1 : 0.85}
                            rx={2}
                          />
                          {/* Barre PAC + Clim */}
                          <rect
                            x={x0 + colW * 0.36}
                            y={yOf(m.pacPlusClim.totalElecKWh)}
                            width={colW * 0.26}
                            height={hOf(m.pacPlusClim.totalElecKWh)}
                            fill="#34d399"
                            opacity={isHov ? 1 : 0.88}
                            rx={2}
                          />
                          {/* Surplus PV (mode PAC) */}
                          {m.pacPlusClim.pvSurplusKWh > 0 && (
                            <rect
                              x={x0 + colW * 0.66}
                              y={yOf(m.pacPlusClim.pvSurplusKWh)}
                              width={colW * 0.24}
                              height={hOf(m.pacPlusClim.pvSurplusKWh)}
                              fill="rgba(250, 204, 21, 0.45)"
                              stroke="#facc15"
                              strokeWidth="1"
                              rx={2}
                            />
                          )}
                        </>
                      ) : (
                        <>
                          {/* Barre Gaz + Clim */}
                          <rect
                            x={x0 + colW * 0.14}
                            y={yOf(m.gasPlusClim.totalElecKWh)}
                            width={colW * 0.32}
                            height={hOf(m.gasPlusClim.totalElecKWh)}
                            fill="#fb923c"
                            opacity={isHov ? 1 : 0.85}
                            rx={2}
                          />
                          {/* Barre PAC + Clim */}
                          <rect
                            x={x0 + colW * 0.52}
                            y={yOf(m.pacPlusClim.totalElecKWh)}
                            width={colW * 0.34}
                            height={hOf(m.pacPlusClim.totalElecKWh)}
                            fill="#34d399"
                            opacity={isHov ? 1 : 0.88}
                            rx={2}
                          />
                        </>
                      )
                    ) : chartMode === 'source_pac' || chartMode === 'source_gas' ? (
                      (() => {
                        const modeObj =
                          chartMode === 'source_pac' ? m.pacPlusClim : m.gasPlusClim;
                        const withSurplus = showSurplusInChart && opts.pvPowerKWp > 0;
                        const bw = withSurplus ? colW * 0.44 : colW * 0.54;
                        const bx = withSurplus ? x0 + colW * 0.1 : x0 + (colW - bw) / 2;
                        const pvDirV = modeObj.pvDirectSelfConsumedKWh;
                        const batV = modeObj.batteryDischargedKWh;
                        const gridV = modeObj.gridImportKWh;
                        const surpV = modeObj.pvSurplusKWh;
                        return (
                          <>
                            {pvDirV > 0 && (
                              <rect
                                x={bx}
                                y={yOf(pvDirV)}
                                width={bw}
                                height={hOf(pvDirV)}
                                fill="#10b981"
                                rx={1.5}
                              />
                            )}
                            {batV > 0 && (
                              <rect
                                x={bx}
                                y={yOf(pvDirV + batV)}
                                width={bw}
                                height={hOf(batV)}
                                fill="#e879f9"
                                rx={1.5}
                              />
                            )}
                            {gridV > 0 && (
                              <rect
                                x={bx}
                                y={yOf(pvDirV + batV + gridV)}
                                width={bw}
                                height={hOf(gridV)}
                                fill="#475569"
                                rx={1.5}
                              />
                            )}
                            {withSurplus && surpV > 0 && (
                              <rect
                                x={bx + bw + colW * 0.06}
                                y={yOf(surpV)}
                                width={colW * 0.3}
                                height={hOf(surpV)}
                                fill="rgba(250, 204, 21, 0.45)"
                                stroke="#facc15"
                                strokeWidth="1"
                                rx={1.5}
                              />
                            )}
                          </>
                        );
                      })()
                    ) : chartMode === 'pac_clim' ? (
                      (() => {
                        const withSurplus = showSurplusInChart && opts.pvPowerKWp > 0;
                        const bw = withSurplus ? colW * 0.44 : colW * 0.54;
                        const bx = withSurplus ? x0 + colW * 0.1 : x0 + (colW - bw) / 2;
                        const dhwV = m.pacPlusClim.dhwElecKWh;
                        const baseV = Math.max(0, m.pacPlusClim.baseAndDhwElecKWh - dhwV);
                        const coolV = m.pacPlusClim.coolingElecKWh;
                        const heatV = m.pacPlusClim.heatingElecKWh;
                        const surpV = m.pacPlusClim.pvSurplusKWh;
                        return (
                          <>
                            {baseV > 0 && (
                              <rect
                                x={bx}
                                y={yOf(baseV)}
                                width={bw}
                                height={hOf(baseV)}
                                fill="#64748b"
                                rx={1.5}
                              />
                            )}
                            {dhwV > 0 && (
                              <rect
                                x={bx}
                                y={yOf(baseV + dhwV)}
                                width={bw}
                                height={hOf(dhwV)}
                                fill="#a78bfa"
                                rx={1.5}
                              />
                            )}
                            {coolV > 0 && (
                              <rect
                                x={bx}
                                y={yOf(baseV + dhwV + coolV)}
                                width={bw}
                                height={hOf(coolV)}
                                fill="#22d3ee"
                                rx={1.5}
                              />
                            )}
                            {heatV > 0 && (
                              <rect
                                x={bx}
                                y={yOf(baseV + dhwV + coolV + heatV)}
                                width={bw}
                                height={hOf(heatV)}
                                fill="#f59e0b"
                                rx={1.5}
                              />
                            )}
                            {withSurplus && surpV > 0 && (
                              <rect
                                x={bx + bw + colW * 0.06}
                                y={yOf(surpV)}
                                width={colW * 0.3}
                                height={hOf(surpV)}
                                fill="rgba(250, 204, 21, 0.45)"
                                stroke="#facc15"
                                strokeWidth="1"
                                rx={1.5}
                              />
                            )}
                          </>
                        );
                      })()
                    ) : (
                      (() => {
                        const withSurplus = showSurplusInChart && opts.pvPowerKWp > 0;
                        const bw = withSurplus ? colW * 0.44 : colW * 0.54;
                        const bx = withSurplus ? x0 + colW * 0.1 : x0 + (colW - bw) / 2;
                        const baseV = m.gasPlusClim.baseAndDhwElecKWh;
                        const auxV = m.gasPlusClim.heatingElecKWh;
                        const coolV = m.gasPlusClim.coolingElecKWh;
                        const surpV = m.gasPlusClim.pvSurplusKWh;
                        return (
                          <>
                            {baseV > 0 && (
                              <rect
                                x={bx}
                                y={yOf(baseV)}
                                width={bw}
                                height={hOf(baseV)}
                                fill="#64748b"
                                rx={1.5}
                              />
                            )}
                            {auxV > 0 && (
                              <rect
                                x={bx}
                                y={yOf(baseV + auxV)}
                                width={bw}
                                height={hOf(auxV)}
                                fill="#fb923c"
                                rx={1.5}
                              />
                            )}
                            {coolV > 0 && (
                              <rect
                                x={bx}
                                y={yOf(baseV + auxV + coolV)}
                                width={bw}
                                height={hOf(coolV)}
                                fill="#22d3ee"
                                rx={1.5}
                              />
                            )}
                            {withSurplus && surpV > 0 && (
                              <rect
                                x={bx + bw + colW * 0.06}
                                y={yOf(surpV)}
                                width={colW * 0.3}
                                height={hOf(surpV)}
                                fill="rgba(250, 204, 21, 0.45)"
                                stroke="#facc15"
                                strokeWidth="1"
                                rx={1.5}
                              />
                            )}
                          </>
                        );
                      })()
                    )}

                    {/* Label mois */}
                    <text
                      x={x0 + colW / 2}
                      y={svgH - 12}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight={isHov ? '700' : '500'}
                      fill={m.seasonKind === 'summer_2026' ? '#67e8f9' : '#cbd5e1'}
                    >
                      {m.shortLabel}
                    </text>
                  </g>
                );
              })}

              {/* Courbe PV au premier plan */}
              {opts.pvPowerKWp > 0 && (
                <>
                  <polyline
                    points={pvLinePoints}
                    fill="none"
                    stroke="#facc15"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                  />
                  {analysis.months.map((m, idx) => (
                    <circle
                      key={`pv-${m.month}`}
                      cx={padL + idx * colW + colW / 2}
                      cy={yOf(m.pvProductionKWh)}
                      r={hoveredMonth === m.month ? 5 : 3.2}
                      fill="#fde047"
                      stroke="#0f172a"
                      strokeWidth="1.2"
                      pointerEvents="none"
                    />
                  ))}
                </>
              )}
            </svg>
          </div>

          {/* Barre d'inspection du mois survolé */}
          <div className="bg-slate-950/80 border border-slate-800 rounded-lg px-3.5 py-2 text-xs font-mono flex flex-wrap items-center justify-between gap-2 min-h-[38px]">
            {hoveredRow ? (
              <>
                <span className="font-bold text-white">
                  {hoveredRow.label}{' '}
                  <span className="font-normal text-slate-400">
                    ({hoveredRow.seasonKind === 'summer_2026' ? 'Été 2026' : 'Normale froide'} · TM{' '}
                    {hoveredRow.avgTempC.toFixed(1)}°C
                    {hoveredRow.maxTempC != null ? `, max ${hoveredRow.maxTempC.toFixed(1)}°C` : ''}
                    )
                  </span>
                </span>
                <div className="flex flex-wrap gap-4">
                  <span className="text-yellow-300">
                    PV : <strong>{fmtInt(hoveredRow.pvProductionKWh)} kWh</strong>
                  </span>
                  <span className="text-orange-300">
                    Gaz+Clim : <strong>{fmtInt(hoveredRow.gasPlusClim.totalElecKWh)} kWh</strong>{' '}
                    (PV {fmtInt(hoveredRow.gasPlusClim.pvDirectSelfConsumedKWh)}
                    {opts.batteryCapacityKWh > 0
                      ? ` + Bat ${fmtInt(hoveredRow.gasPlusClim.batteryDischargedKWh)}`
                      : ''}
                    {opts.pvPowerKWp > 0
                      ? ` · surp. ${fmtInt(hoveredRow.gasPlusClim.pvSurplusKWh)}`
                      : ''}{' '}
                    ·{' '}
                    <strong className="text-amber-200">
                      {Math.round(hoveredRow.gasPlusClim.autonomyPct)} %
                    </strong>
                    )
                  </span>
                  <span className="text-emerald-300">
                    PAC+Clim : <strong>{fmtInt(hoveredRow.pacPlusClim.totalElecKWh)} kWh</strong>{' '}
                    (PV {fmtInt(hoveredRow.pacPlusClim.pvDirectSelfConsumedKWh)}
                    {opts.batteryCapacityKWh > 0
                      ? ` + Bat ${fmtInt(hoveredRow.pacPlusClim.batteryDischargedKWh)}`
                      : ''}
                    {opts.pvPowerKWp > 0
                      ? ` · surp. ${fmtInt(hoveredRow.pacPlusClim.pvSurplusKWh)}`
                      : ''}{' '}
                    ·{' '}
                    <strong className="text-emerald-200">
                      {Math.round(hoveredRow.pacPlusClim.autonomyPct)} %
                    </strong>
                    )
                  </span>
                </div>
              </>
            ) : (
              <span className="text-slate-400 flex items-center gap-1.5 font-sans">
                <Info className="w-3.5 h-3.5 text-sky-400" />
                Passez la souris sur un mois du graphique pour comparer Gaz+Clim, PAC+Clim et
                autoconsommation PV.
              </span>
            )}
          </div>
        </div>

        {/* Frise visuelle : % d'autonomie électrique par mois (Jan → Déc) */}
        <div className="bg-slate-900/75 border border-slate-800 rounded-xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">
                Estimation du % d’autonomie électrique mois par mois
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Part de votre consommation électrique couverte par le photovoltaïque ({opts.pvPowerKWp}{' '}
                kWc
                {opts.batteryCapacityKWh > 0 ? ` + batterie ${opts.batteryCapacityKWh} kWh` : ''}
                {opts.includePacElectricDhw
                  ? ` + ECS ${DHW_SOLAR_CONTROL_PRESETS[opts.dhwSolarControl].shortLabel}`
                  : ''}
                ). En mode PAC + Clim, cela correspond à l’autonomie énergétique totale (zéro gaz).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <span className="px-2.5 py-1 rounded-md bg-orange-500/15 border border-orange-500/30 text-orange-200">
                Moy. Gaz+Clim : <strong>{gasAnn.selfProductionRatePct.toFixed(0)} %</strong>
                {opts.batteryCapacityKWh > 0 && (
                  <span className="text-fuchsia-300 ml-1">
                    ({gasAnn.directAutonomyPct.toFixed(0)}% PV + {gasAnn.batteryAutonomyPct.toFixed(0)}
                    % Bat)
                  </span>
                )}
              </span>
              <span className="px-2.5 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-200">
                Moy. PAC+Clim : <strong>{pacAnn.selfProductionRatePct.toFixed(0)} %</strong>
                {opts.batteryCapacityKWh > 0 && (
                  <span className="text-fuchsia-300 ml-1">
                    ({pacAnn.directAutonomyPct.toFixed(0)}% PV + {pacAnn.batteryAutonomyPct.toFixed(0)}
                    % Bat)
                  </span>
                )}
              </span>
            </div>
          </div>

          {opts.batteryCapacityKWh > 0 && (
            <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-300">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-orange-400 inline-block" />
                PV direct (Gaz+Clim)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400 inline-block" />
                PV direct (PAC+Clim)
              </span>
              <span className="flex items-center gap-1.5 text-fuchsia-300 font-medium">
                <span className="w-2.5 h-2.5 rounded-sm bg-fuchsia-400 inline-block" />
                Gain batterie ({opts.batteryCapacityKWh} kWh)
              </span>
            </div>
          )}

          <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-2">
            {analysis.months.map((m) => {
              const gasPct = Math.round(m.gasPlusClim.autonomyPct);
              const gasDirPct = Math.min(100, m.gasPlusClim.autonomyDirectPct);
              const gasBatPct = Math.min(100 - gasDirPct, m.gasPlusClim.autonomyBatteryPct);
              const pacPct = Math.round(m.pacPlusClim.autonomyPct);
              const pacDirPct = Math.min(100, m.pacPlusClim.autonomyDirectPct);
              const pacBatPct = Math.min(100 - pacDirPct, m.pacPlusClim.autonomyBatteryPct);
              const isSummer = m.seasonKind === 'summer_2026';
              const isHov = hoveredMonth === m.month;
              const pctBadgeClass = (p: number) =>
                p >= 70
                  ? 'text-emerald-300'
                  : p >= 40
                    ? 'text-amber-300'
                    : 'text-slate-400';

              return (
                <div
                  key={`auto-${m.month}`}
                  onMouseEnter={() => setHoveredMonth(m.month)}
                  onMouseLeave={() => setHoveredMonth(null)}
                  className={`rounded-lg border p-2.5 transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                    isHov
                      ? 'bg-sky-500/10 border-sky-400/60'
                      : isSummer
                        ? 'bg-cyan-500/[0.05] border-cyan-500/25'
                        : 'bg-slate-950/70 border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-bold ${
                        isSummer ? 'text-cyan-300' : 'text-slate-200'
                      }`}
                    >
                      {m.shortLabel}
                    </span>
                    <span className="text-[9px] font-mono text-slate-500">
                      {m.avgTempC.toFixed(0)}°
                    </span>
                  </div>

                  {/* Deux barres verticales empilées (PV direct + Gain Batterie fuchsia, 0 → 100 %) */}
                  <div className="h-20 flex items-end justify-center gap-2 px-1">
                    <div className="flex flex-col items-center h-full justify-end flex-1">
                      <div className="w-full h-full bg-slate-900 rounded-sm overflow-hidden flex flex-col justify-end border border-slate-800/80">
                        {gasBatPct > 0.2 && (
                          <div
                            className="w-full bg-fuchsia-400 transition-all duration-300"
                            style={{ height: `${gasBatPct}%` }}
                          />
                        )}
                        <div
                          className="w-full bg-orange-400/90 transition-all duration-300"
                          style={{ height: `${gasDirPct}%` }}
                        />
                      </div>
                    </div>
                    <div className="flex flex-col items-center h-full justify-end flex-1">
                      <div className="w-full h-full bg-slate-900 rounded-sm overflow-hidden flex flex-col justify-end border border-slate-800/80">
                        {pacBatPct > 0.2 && (
                          <div
                            className="w-full bg-fuchsia-400 transition-all duration-300"
                            style={{ height: `${pacBatPct}%` }}
                          />
                        )}
                        <div
                          className="w-full bg-emerald-400/90 transition-all duration-300"
                          style={{ height: `${pacDirPct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-0.5 font-mono text-[10px]">
                    <div className="flex items-center justify-between">
                      <span className="text-orange-300/80">Gaz</span>
                      <span className={`font-bold ${pctBadgeClass(gasPct)}`}>
                        {gasPct}%
                        {opts.batteryCapacityKWh > 0 && Math.round(gasBatPct) > 0 && (
                          <span className="text-[8.5px] text-fuchsia-300 font-normal ml-0.5">
                            +{Math.round(gasBatPct)}
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-emerald-300/80">PAC</span>
                      <span className={`font-bold ${pctBadgeClass(pacPct)}`}>
                        {pacPct}%
                        {opts.batteryCapacityKWh > 0 && Math.round(pacBatPct) > 0 && (
                          <span className="text-[8.5px] text-fuchsia-300 font-normal ml-0.5">
                            +{Math.round(pacBatPct)}
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Tableau complet Mois par Mois */}
        <div className="bg-slate-900/75 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">
              Tableau détaillé mois par mois (Janvier → Décembre)
            </h2>
            <span className="text-[11px] font-mono text-slate-400">
              Unités : kWh · PV {opts.pvPowerKWp} kWc ({fmtInt(analysis.annualPvProductionKWh)} kWh/an)
              {opts.batteryCapacityKWh > 0 ? ` · Batterie ${opts.batteryCapacityKWh} kWh` : ''}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950/80 text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-3 py-2.5">Mois</th>
                  <th className="px-2 py-2.5 text-right">T° ext</th>
                  <th className="px-2 py-2.5 text-right">Besoin th.</th>
                  <th className="px-2 py-2.5 text-right">COP / EER</th>
                  <th className="px-2.5 py-2.5 text-right text-yellow-300 bg-yellow-500/5">
                    Prod PV
                  </th>
                  <th className="px-2 py-2.5 text-right text-orange-300 border-l border-slate-800">
                    Gaz+Clim : Gaz
                  </th>
                  <th className="px-2 py-2.5 text-right text-orange-200">Élec tot.</th>
                  <th className="px-2 py-2.5 text-right text-emerald-300">PV dir.</th>
                  <th className="px-2 py-2.5 text-right text-fuchsia-300">Bat.</th>
                  <th className="px-2 py-2.5 text-right text-yellow-200">Surplus</th>
                  <th className="px-2 py-2.5 text-right text-amber-300">Auton.</th>
                  <th className="px-2 py-2.5 text-right text-slate-300">Réseau</th>
                  <th className="px-2 py-2.5 text-right text-amber-300 border-l border-slate-800">
                    PAC : Chauf
                  </th>
                  <th className="px-2 py-2.5 text-right text-cyan-300">Clim</th>
                  <th className="px-2 py-2.5 text-right text-emerald-200 font-bold">
                    Élec tot.
                  </th>
                  <th className="px-2 py-2.5 text-right text-emerald-300">PV dir.</th>
                  <th className="px-2 py-2.5 text-right text-fuchsia-300">Bat.</th>
                  <th className="px-2 py-2.5 text-right text-yellow-200">Surplus</th>
                  <th className="px-2 py-2.5 text-right text-amber-300">Auton.</th>
                  <th className="px-2 py-2.5 text-right text-slate-300">Réseau</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono">
                {analysis.months.map((m) => {
                  const isSummer = m.seasonKind === 'summer_2026';
                  return (
                    <tr
                      key={m.month}
                      onMouseEnter={() => setHoveredMonth(m.month)}
                      onMouseLeave={() => setHoveredMonth(null)}
                      className={`transition-colors ${
                        hoveredMonth === m.month
                          ? 'bg-sky-500/10'
                          : isSummer
                            ? 'bg-cyan-500/[0.04] hover:bg-slate-800/50'
                            : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="px-3 py-2 font-sans font-semibold text-slate-100 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {isSummer ? (
                            <Snowflake className="w-3 h-3 text-cyan-400 shrink-0" />
                          ) : (
                            <Flame className="w-3 h-3 text-amber-400/70 shrink-0" />
                          )}
                          <span>{m.label}</span>
                          {isSummer && (
                            <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                              2026
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-2 py-2 text-right text-slate-300">
                        {m.avgTempC.toFixed(1)}°
                      </td>
                      <td className="px-2 py-2 text-right">
                        {m.heatingNeedKWh > 0 ? (
                          <span className="text-amber-200">{fmtInt(m.heatingNeedKWh)}</span>
                        ) : m.coolingNeedKWh > 0 ? (
                          <span className="text-cyan-300">{fmtInt(m.coolingNeedKWh)}</span>
                        ) : (
                          <span className="text-slate-600">0</span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right text-slate-400">
                        {m.heatingNeedKWh > 0
                          ? `COP ${m.monthlyCop.toFixed(1)}`
                          : m.coolingNeedKWh > 0
                            ? `EER ${m.monthlyEer.toFixed(1)}`
                            : '—'}
                      </td>
                      <td className="px-2.5 py-2 text-right text-yellow-300 font-semibold bg-yellow-500/[0.04]">
                        {fmtInt(m.pvProductionKWh)}
                      </td>

                      {/* Gaz + Clim */}
                      <td className="px-2 py-2 text-right text-orange-300 border-l border-slate-800">
                        {m.gasPlusClim.gasKWh > 0 ? fmtInt(m.gasPlusClim.gasKWh) : '0'}
                      </td>
                      <td className="px-2 py-2 text-right text-orange-100 font-semibold">
                        {fmtInt(m.gasPlusClim.totalElecKWh)}
                      </td>
                      <td className="px-2 py-2 text-right text-emerald-300">
                        {fmtInt(m.gasPlusClim.pvDirectSelfConsumedKWh)}
                      </td>
                      <td className="px-2 py-2 text-right text-fuchsia-300">
                        {m.gasPlusClim.batteryDischargedKWh > 0.5
                          ? fmtInt(m.gasPlusClim.batteryDischargedKWh)
                          : '0'}
                      </td>
                      <td className="px-2 py-2 text-right text-yellow-200/90">
                        {m.gasPlusClim.pvSurplusKWh > 0.5
                          ? fmtInt(m.gasPlusClim.pvSurplusKWh)
                          : '0'}
                      </td>
                      <td className="px-2 py-2 text-right text-amber-300 font-semibold">
                        {Math.round(m.gasPlusClim.autonomyPct)}%
                      </td>
                      <td className="px-2 py-2 text-right text-slate-300">
                        {fmtInt(m.gasPlusClim.gridImportKWh)}
                      </td>

                      {/* PAC + Clim */}
                      <td className="px-2 py-2 text-right text-amber-300 border-l border-slate-800">
                        {m.pacPlusClim.heatingElecKWh > 0
                          ? fmtInt(m.pacPlusClim.heatingElecKWh)
                          : '0'}
                      </td>
                      <td className="px-2 py-2 text-right text-cyan-300">
                        {m.pacPlusClim.coolingElecKWh > 0
                          ? fmtInt(m.pacPlusClim.coolingElecKWh)
                          : '0'}
                      </td>
                      <td className="px-2 py-2 text-right text-emerald-200 font-bold">
                        {fmtInt(m.pacPlusClim.totalElecKWh)}
                      </td>
                      <td className="px-2 py-2 text-right text-emerald-300">
                        {fmtInt(m.pacPlusClim.pvDirectSelfConsumedKWh)}
                      </td>
                      <td className="px-2 py-2 text-right text-fuchsia-300">
                        {m.pacPlusClim.batteryDischargedKWh > 0.5
                          ? fmtInt(m.pacPlusClim.batteryDischargedKWh)
                          : '0'}
                      </td>
                      <td className="px-2 py-2 text-right text-yellow-200/90">
                        {m.pacPlusClim.pvSurplusKWh > 0.5
                          ? fmtInt(m.pacPlusClim.pvSurplusKWh)
                          : '0'}
                      </td>
                      <td className="px-2 py-2 text-right text-amber-300 font-semibold">
                        {Math.round(m.pacPlusClim.autonomyPct)}%
                      </td>
                      <td className="px-2 py-2 text-right text-slate-300">
                        {fmtInt(m.pacPlusClim.gridImportKWh)}
                      </td>
                    </tr>
                  );
                })}

                {/* Ligne TOTAL */}
                <tr className="bg-slate-950/90 font-bold text-white border-t-2 border-slate-700">
                  <td className="px-3 py-2.5 font-sans">TOTAL ANNUEL</td>
                  <td className="px-2 py-2.5 text-right text-slate-400">—</td>
                  <td className="px-2 py-2.5 text-right text-slate-200">
                    {fmtInt(analysis.summer2026Report.annualHeatingNeedKWh)} /{' '}
                    {fmtInt(analysis.summer2026Report.cooling.annualCoolingNeedKWh)}
                  </td>
                  <td className="px-2 py-2.5 text-right text-slate-400">
                    {scenario.heatPump.scop.toFixed(1)} /{' '}
                    {analysis.summer2026Report.cooling.seer.toFixed(1)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right text-yellow-300 bg-yellow-500/10">
                    {fmtInt(analysis.annualPvProductionKWh)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right text-orange-300 border-l border-slate-800">
                    {fmtInt(gasAnn.totalGasKWh)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right text-orange-100">
                    {fmtInt(gasAnn.totalElecKWh)}
                  </td>
                  <td className="px-2 py-2.5 text-right text-emerald-300">
                    {fmtInt(gasAnn.pvDirectSelfConsumedKWh)}
                  </td>
                  <td className="px-2 py-2.5 text-right text-fuchsia-300">
                    {fmtInt(gasAnn.batteryDischargedKWh)}
                  </td>
                  <td className="px-2 py-2.5 text-right text-yellow-200">
                    {fmtInt(gasAnn.pvSurplusKWh)}
                  </td>
                  <td className="px-2 py-2.5 text-right text-amber-300">
                    {Math.round(gasAnn.selfProductionRatePct)}%
                  </td>
                  <td className="px-2 py-2.5 text-right text-slate-200">
                    {fmtInt(gasAnn.gridImportKWh)}
                  </td>
                  <td className="px-2 py-2.5 text-right text-amber-300 border-l border-slate-800">
                    {fmtInt(pacAnn.heatingElecKWh)}
                  </td>
                  <td className="px-2 py-2.5 text-right text-cyan-300">
                    {fmtInt(pacAnn.coolingElecKWh)}
                  </td>
                  <td className="px-2 py-2.5 text-right text-emerald-200">
                    {fmtInt(pacAnn.totalElecKWh)}
                  </td>
                  <td className="px-2 py-2.5 text-right text-emerald-300">
                    {fmtInt(pacAnn.pvDirectSelfConsumedKWh)}
                  </td>
                  <td className="px-2 py-2.5 text-right text-fuchsia-300">
                    {fmtInt(pacAnn.batteryDischargedKWh)}
                  </td>
                  <td className="px-2 py-2.5 text-right text-yellow-200">
                    {fmtInt(pacAnn.pvSurplusKWh)}
                  </td>
                  <td className="px-2 py-2.5 text-right text-amber-300">
                    {Math.round(pacAnn.selfProductionRatePct)}%
                  </td>
                  <td className="px-2 py-2.5 text-right text-slate-200">
                    {fmtInt(pacAnn.gridImportKWh)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Tableau de sensibilité Dimensionnement PV (1.5 → 9 kWc) */}
        <div className="bg-slate-900/75 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-amber-300">
                Aide au dimensionnement Photovoltaïque (1,5 à 9 kWc)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Cliquez une ligne pour simuler cette puissance sur le graphique ci-dessus.
              </p>
            </div>
            <span className="text-[11px] text-slate-400">
              {opts.installMode === 'diy'
                ? 'Tarifs Auto-install DIY TTC (Solar Choc / Avel Heol / Wattuneed · Deye)'
                : 'Tarifs Clé en main Pro RGE TTC'}{' '}
              ·{' '}
              {opts.sellSurplusEnabled
                ? `revente surplus ${opts.surplusFeedInPriceEur.toFixed(2)} €/kWh`
                : 'revente surplus désactivée (autoconsommation pure)'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left font-mono">
              <thead className="bg-slate-950/80 text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-3 py-2.5">Puissance PV</th>
                  <th className="px-3 py-2.5 text-right">Prod / an</th>
                  <th className="px-3 py-2.5 text-right">Budget est.</th>
                  <th className="px-2.5 py-2.5 text-right text-orange-300 border-l border-slate-800">
                    Gaz+Clim Autoconso
                  </th>
                  <th className="px-2.5 py-2.5 text-right text-yellow-200">Surplus</th>
                  <th className="px-2.5 py-2.5 text-right text-orange-200">Auton.</th>
                  <th className="px-2.5 py-2.5 text-right text-orange-300">Économie / TRI</th>
                  <th className="px-2.5 py-2.5 text-right text-emerald-300 border-l border-slate-800">
                    PAC+Clim Autoconso
                  </th>
                  <th className="px-2.5 py-2.5 text-right text-yellow-200">Surplus</th>
                  <th className="px-2.5 py-2.5 text-right text-emerald-200">Auton.</th>
                  <th className="px-2.5 py-2.5 text-right text-emerald-300">Économie / TRI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {analysis.sizingSweep.map((row) => {
                  const isSelected = Math.abs(opts.pvPowerKWp - row.pvPowerKWp) < 0.05;
                  const isOptGas =
                    Math.abs(analysis.recommendedPvKWp.gasPlusClim.optimalKWp - row.pvPowerKWp) <
                    0.05;
                  const isOptPac =
                    Math.abs(analysis.recommendedPvKWp.pacPlusClim.optimalKWp - row.pvPowerKWp) <
                    0.05;
                  return (
                    <tr
                      key={row.pvPowerKWp}
                      onClick={() => updateOpts({ pvPowerKWp: row.pvPowerKWp })}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-amber-500/15 text-white'
                          : 'hover:bg-slate-800/50 text-slate-200'
                      }`}
                    >
                      <td className="px-3 py-2.5 font-bold whitespace-nowrap">
                        <span className="text-amber-300">{row.pvPowerKWp.toFixed(1)} kWc</span>
                        {isOptGas && (
                          <span className="ml-1.5 text-[9px] px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-200 border border-orange-500/40">
                            Opt. Gaz
                          </span>
                        )}
                        {isOptPac && (
                          <span className="ml-1.5 text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-500/40">
                            Opt. PAC
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right text-yellow-300">
                        {fmtInt(row.annualPvProductionKWh)} kWh
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-200 font-semibold">
                        {fmtInt(row.costBreakdown.totalEur)} €
                      </td>

                      <td className="px-2.5 py-2.5 text-right border-l border-slate-800">
                        {row.gasPlusClim.selfConsumptionPct.toFixed(0)} %{' '}
                        <span className="text-slate-500">
                          ({fmtInt(row.gasPlusClim.directSelfConsumedKWh)}
                          {opts.batteryCapacityKWh > 0 && (
                            <span className="text-fuchsia-300">
                              +{fmtInt(row.gasPlusClim.batteryDischargedKWh)}
                            </span>
                          )}
                          )
                        </span>
                      </td>
                      <td className="px-2.5 py-2.5 text-right text-yellow-200/90">
                        {fmtInt(row.gasPlusClim.surplusKWh)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right text-orange-200 font-semibold">
                        {row.gasPlusClim.selfProductionPct.toFixed(0)} %
                      </td>
                      <td className="px-2.5 py-2.5 text-right text-emerald-300">
                        {fmtInt(row.gasPlusClim.annualSavingsEur)} €/an{' '}
                        <span className="text-slate-400">
                          ({row.gasPlusClim.paybackYears < 40 ? `${row.gasPlusClim.paybackYears.toFixed(1)} ans` : '—'})
                        </span>
                      </td>

                      <td className="px-2.5 py-2.5 text-right border-l border-slate-800">
                        {row.pacPlusClim.selfConsumptionPct.toFixed(0)} %{' '}
                        <span className="text-slate-500">
                          ({fmtInt(row.pacPlusClim.directSelfConsumedKWh)}
                          {opts.batteryCapacityKWh > 0 && (
                            <span className="text-fuchsia-300">
                              +{fmtInt(row.pacPlusClim.batteryDischargedKWh)}
                            </span>
                          )}
                          )
                        </span>
                      </td>
                      <td className="px-2.5 py-2.5 text-right text-yellow-200/90">
                        {fmtInt(row.pacPlusClim.surplusKWh)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right text-emerald-200 font-semibold">
                        {row.pacPlusClim.selfProductionPct.toFixed(0)} %
                      </td>
                      <td className="px-2.5 py-2.5 text-right text-emerald-300">
                        {fmtInt(row.pacPlusClim.annualSavingsEur)} €/an{' '}
                        <span className="text-slate-400">
                          ({row.pacPlusClim.paybackYears < 40 ? `${row.pacPlusClim.paybackYears.toFixed(1)} ans` : '—'})
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Graphique séparé : Appels de puissance / courant max possibles mois par mois (kW & A) */}
        {(() => {
          const isPac = peakChartMode === 'pac';
          const invRec = isPac
            ? analysis.inverterAdvice.pacPlusClim.forSelectedPv.inverter
            : analysis.inverterAdvice.gasPlusClim.forSelectedPv.inverter;
          const batContKW =
            opts.batteryCapacityKWh > 0
              ? Math.round(((invRec.maxBatteryAmp * 51.2 * 0.95) / 1000) * 10) / 10
              : 0;
          const peakMaxVal = Math.max(
            invRec.acPowerKW * 1.08,
            batContKW * 1.05,
            ...analysis.months.map((m) =>
              Math.max(m.peakPower.pacPlusClim.totalKW, m.peakPower.gasPlusClim.totalKW)
            )
          );
          const peakScaleMax = Math.max(4, Math.ceil((peakMaxVal * 1.12) / 2) * 2);
          const pH = 240;
          const pPlotH = pH - padT - padB;
          const pyOf = (kw: number) => padT + pPlotH - (Math.max(0, kw) / peakScaleMax) * pPlotH;
          const phOf = (kw: number) => (Math.max(0, kw) / peakScaleMax) * pPlotH;
          const pTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(peakScaleMax * f * 10) / 10);
          const hovPeak =
            hoveredPeakMonth != null
              ? analysis.months.find((m) => m.month === hoveredPeakMonth) ?? null
              : null;

          return (
            <div className="bg-slate-900/75 border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold uppercase tracking-wider text-amber-300">
                    Appels de puissance &amp; courant max possibles mois par mois (kW / A à 230 V)
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Décomposition par source lors des pointes froides (COP pleine charge + givrage +
                    relance +25 %) et des pics caniculaires Été 2026 (EER dégradé), comparée à la
                    capacité de l’onduleur Deye préconisé.
                  </p>
                </div>
                <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setPeakChartMode('pac')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      isPac
                        ? 'bg-emerald-500 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Mode PAC + Clim
                  </button>
                  <button
                    type="button"
                    onClick={() => setPeakChartMode('gas')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      !isPac
                        ? 'bg-orange-400 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Mode Gaz + Clim
                  </button>
                </div>
              </div>

              {/* Réglage interactif : Appel max électroménager / cuisson (pire cas soir d'hiver) */}
              <div className="bg-slate-950/75 border border-rose-500/30 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-rose-300 flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-rose-400 inline-block" />
                    Appel max Électroménager / Cuisson (Four, Plaques induction, Lave-vaisselle…)
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Simule le pire cas simultané en soirée (ex. cuisson sur induction + four alors que
                    la PAC tourne par grand froid).
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex gap-1 font-mono text-[11px]">
                    {[
                      { val: 0, label: '0 kW (Délesté)' },
                      { val: 2.5, label: '2,5 kW (Four)' },
                      { val: 4.5, label: '4,5 kW (Ind.+Four)' },
                      { val: 6.5, label: '6,5 kW (Pire cas)' },
                    ].map((p) => (
                      <button
                        key={p.val}
                        type="button"
                        onClick={() => updateOpts({ appliancesPeakKW: p.val })}
                        className={`px-2 py-1 rounded border transition-colors ${
                          Math.abs(opts.appliancesPeakKW - p.val) < 0.1
                            ? 'bg-rose-500 text-slate-950 font-bold border-rose-300'
                            : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-rose-400/50'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="range"
                      min={0}
                      max={9}
                      step={0.5}
                      value={opts.appliancesPeakKW}
                      onChange={(e) =>
                        updateOpts({ appliancesPeakKW: parseFloat(e.target.value) })
                      }
                      className="w-24 accent-rose-400"
                    />
                    <span className="font-mono text-xs font-bold text-rose-300 w-12 text-right">
                      {opts.appliancesPeakKW.toFixed(1)} kW
                    </span>
                  </div>
                </div>
              </div>

              {/* Légende */}
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-300">
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-slate-500 inline-block" />
                  Talon permanent (frigo, VMC, box…)
                </span>
                {opts.appliancesPeakKW > 0 && (
                  <span className="flex items-center gap-1.5 text-rose-300">
                    <span className="w-3 h-3 rounded-sm bg-rose-400 inline-block" />
                    Électroménager / Cuisson ({opts.appliancesPeakKW.toFixed(1)} kW)
                  </span>
                )}
                {isPac && opts.includePacElectricDhw && (
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-violet-400 inline-block" />
                    ECS ({opts.dhwSolarControl === 'solar_router' ? '0 kW · délestée routeur' : 'ballon'})
                  </span>
                )}
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-cyan-400 inline-block" />
                  Clim Été 2026 (pic canicule)
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    className={`w-3 h-3 rounded-sm inline-block ${
                      isPac ? 'bg-amber-500' : 'bg-orange-400'
                    }`}
                  />
                  {isPac ? 'PAC Chauffage (relance / dégivrage)' : 'Auxiliaires chaudière gaz'}
                </span>
                <span className="flex items-center gap-1.5 text-sky-300 font-medium">
                  <span className="w-4 border-t-2 border-dashed border-sky-400 inline-block" />
                  Onduleur {invRec.acPowerKW} kW ({Math.round((invRec.acPowerKW * 1000) / 230)} A)
                </span>
                {batContKW > 0 && (
                  <span className="flex items-center gap-1.5 text-fuchsia-300 font-medium">
                    <span className="w-4 border-t-2 border-dotted border-fuchsia-400 inline-block" />
                    Décharge bat. max {batContKW.toFixed(1)} kW ({invRec.maxBatteryAmp} A)
                  </span>
                )}
              </div>

              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${svgW} ${pH}`}
                  className="w-full min-w-[680px] h-auto select-none"
                >
                  {/* Fond été 2026 */}
                  <rect
                    x={padL + 5 * colW}
                    y={padT}
                    width={4 * colW}
                    height={pPlotH}
                    fill="rgba(34, 211, 238, 0.06)"
                    rx={4}
                  />

                  {/* Grille Y (kW) */}
                  {pTicks.map((tick) => {
                    const y = pyOf(tick);
                    return (
                      <g key={`pt-${tick}`}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={svgW - padR}
                          y2={y}
                          stroke="#1e293b"
                          strokeDasharray={tick === 0 ? undefined : '3 3'}
                        />
                        <text
                          x={padL - 8}
                          y={y + 3.5}
                          textAnchor="end"
                          fontSize="10"
                          fill="#94a3b8"
                          fontFamily="ui-monospace, monospace"
                        >
                          {tick} kW
                        </text>
                      </g>
                    );
                  })}

                  {/* Barres empilées par source */}
                  {analysis.months.map((m, idx) => {
                    const x0 = padL + idx * colW;
                    const bw = colW * 0.52;
                    const bx = x0 + (colW - bw) / 2;
                    const pk = isPac ? m.peakPower.pacPlusClim : m.peakPower.gasPlusClim;
                    const isHov = hoveredPeakMonth === m.month;

                    return (
                      <g
                        key={`pk-${m.month}`}
                        onMouseEnter={() => setHoveredPeakMonth(m.month)}
                        onMouseLeave={() => setHoveredPeakMonth(null)}
                        className="cursor-pointer"
                      >
                        <rect
                          x={x0 + 2}
                          y={padT}
                          width={colW - 4}
                          height={pPlotH}
                          fill={isHov ? 'rgba(56, 189, 248, 0.09)' : 'transparent'}
                          rx={4}
                        />
                        {pk.basePeakKW > 0 && (
                          <rect
                            x={bx}
                            y={pyOf(pk.basePeakKW)}
                            width={bw}
                            height={phOf(pk.basePeakKW)}
                            fill="#64748b"
                            rx={1.5}
                          />
                        )}
                        {pk.appliancesPeakKW > 0 && (
                          <rect
                            x={bx}
                            y={pyOf(pk.basePeakKW + pk.appliancesPeakKW)}
                            width={bw}
                            height={phOf(pk.appliancesPeakKW)}
                            fill="#fb7185"
                            rx={1.5}
                          />
                        )}
                        {pk.dhwKW > 0 && (
                          <rect
                            x={bx}
                            y={pyOf(pk.basePeakKW + pk.appliancesPeakKW + pk.dhwKW)}
                            width={bw}
                            height={phOf(pk.dhwKW)}
                            fill="#a78bfa"
                            rx={1.5}
                          />
                        )}
                        {pk.coolingKW > 0 && (
                          <rect
                            x={bx}
                            y={pyOf(pk.basePeakKW + pk.appliancesPeakKW + pk.dhwKW + pk.coolingKW)}
                            width={bw}
                            height={phOf(pk.coolingKW)}
                            fill="#22d3ee"
                            rx={1.5}
                          />
                        )}
                        {pk.heatingOrAuxKW > 0 && (
                          <rect
                            x={bx}
                            y={pyOf(
                              pk.basePeakKW +
                                pk.appliancesPeakKW +
                                pk.dhwKW +
                                pk.coolingKW +
                                pk.heatingOrAuxKW
                            )}
                            width={bw}
                            height={phOf(pk.heatingOrAuxKW)}
                            fill={isPac ? '#f59e0b' : '#fb923c'}
                            rx={1.5}
                          />
                        )}

                        {/* Étiquette valeur kW au sommet */}
                        <text
                          x={x0 + colW / 2}
                          y={Math.max(padT + 10, pyOf(pk.totalKW) - 4)}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontWeight="700"
                          fill={pk.totalKW > invRec.acPowerKW ? '#fb7185' : '#e2e8f0'}
                          fontFamily="ui-monospace, monospace"
                        >
                          {pk.totalKW.toFixed(1)}
                        </text>

                        {/* Label mois */}
                        <text
                          x={x0 + colW / 2}
                          y={pH - 12}
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight={isHov ? '700' : '500'}
                          fill={m.seasonKind === 'summer_2026' ? '#67e8f9' : '#cbd5e1'}
                        >
                          {m.shortLabel}
                        </text>
                      </g>
                    );
                  })}

                  {/* Ligne de référence : Puissance AC Onduleur Deye */}
                  <line
                    x1={padL}
                    y1={pyOf(invRec.acPowerKW)}
                    x2={svgW - padR}
                    y2={pyOf(invRec.acPowerKW)}
                    stroke="#38bdf8"
                    strokeWidth="2"
                    strokeDasharray="6 4"
                    pointerEvents="none"
                  />
                  <text
                    x={svgW - padR - 4}
                    y={pyOf(invRec.acPowerKW) - 5}
                    textAnchor="end"
                    fontSize="10"
                    fontWeight="700"
                    fill="#38bdf8"
                    fontFamily="ui-monospace, monospace"
                    pointerEvents="none"
                  >
                    Onduleur {invRec.acPowerKW} kW ({Math.round((invRec.acPowerKW * 1000) / 230)} A)
                  </text>

                  {/* Ligne de référence batterie continue (si active et différente de l'onduleur) */}
                  {batContKW > 0 && Math.abs(batContKW - invRec.acPowerKW) > 0.3 && (
                    <line
                      x1={padL}
                      y1={pyOf(batContKW)}
                      x2={svgW - padR}
                      y2={pyOf(batContKW)}
                      stroke="#e879f9"
                      strokeWidth="1.5"
                      strokeDasharray="2 4"
                      pointerEvents="none"
                    />
                  )}
                </svg>
              </div>

              {/* Barre d'inspection pic du mois survolé */}
              <div className="bg-slate-950/80 border border-slate-800 rounded-lg px-3.5 py-2 text-xs font-mono flex flex-wrap items-center justify-between gap-2 min-h-[38px]">
                {hovPeak ? (
                  (() => {
                    const pk = isPac ? hovPeak.peakPower.pacPlusClim : hovPeak.peakPower.gasPlusClim;
                    const isSum = hovPeak.seasonKind === 'summer_2026';
                    return (
                      <>
                        <span className="font-bold text-white">
                          {hovPeak.label}{' '}
                          <span className="font-normal text-slate-400">
                            ({isSum ? `pic canicule ${hovPeak.peakPower.extremeTempC.toFixed(1)}°C` : `vague de froid ${hovPeak.peakPower.extremeTempC.toFixed(1)}°C`}
                            {isPac && hovPeak.peakPower.pacFullLoadCop != null
                              ? ` · COP pleine charge ${hovPeak.peakPower.pacFullLoadCop.toFixed(2)}`
                              : ''}
                            {isSum && hovPeak.peakPower.climPeakEer != null
                              ? ` · EER pic ${hovPeak.peakPower.climPeakEer.toFixed(2)}`
                              : ''}
                            )
                          </span>
                        </span>
                        <div className="flex flex-wrap gap-3">
                          <span className="text-white font-bold">
                            Total : {pk.totalKW.toFixed(2)} kW ({pk.totalAmps230V} A · abo ≥{' '}
                            {pk.totalKW <= 6 ? '6' : pk.totalKW <= 9 ? '9' : pk.totalKW <= 12 ? '12' : '15'}{' '}
                            kVA)
                          </span>
                          {pk.heatingOrAuxKW > 0 && (
                            <span className={isPac ? 'text-amber-300' : 'text-orange-300'}>
                              {isPac ? 'PAC' : 'Aux. gaz'} : {pk.heatingOrAuxKW.toFixed(2)} kW
                            </span>
                          )}
                          {pk.coolingKW > 0 && (
                            <span className="text-cyan-300">
                              Clim : {pk.coolingKW.toFixed(2)} kW
                            </span>
                          )}
                          {pk.dhwKW > 0 && (
                            <span className="text-violet-300">ECS : {pk.dhwKW.toFixed(2)} kW</span>
                          )}
                          {pk.appliancesPeakKW > 0 && (
                            <span className="text-rose-300">
                              Électroménager : {pk.appliancesPeakKW.toFixed(1)} kW
                            </span>
                          )}
                          <span className="text-slate-300">
                            Talon : {pk.basePeakKW.toFixed(2)} kW
                          </span>
                        </div>
                      </>
                    );
                  })()
                ) : (
                  <span className="text-slate-400 flex items-center gap-1.5 font-sans">
                    <Info className="w-3.5 h-3.5 text-amber-400" />
                    Survolez un mois pour voir la température extrême, le COP/EER pleine charge et
                    le courant maxi appelé (en kW et Ampères 230 V).
                  </span>
                )}
              </div>
            </div>
          );
        })()}

        {/* Préconisation Onduleur Hybride Deye par scénario */}
        <div className="bg-slate-900/75 border border-sky-500/30 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-sky-300">
                Préconisation de l’onduleur hybride PV (gamme Deye 48V) selon le scénario
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Dimensionné sur le ratio DC/AC optimal (1,0 à 1,25), la puissance de pointe
                électrique de votre maison et le courant de décharge batterie (48V LV).
              </p>
            </div>
            <label
              className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer transition-colors select-none ${
                opts.fullHouseBackup
                  ? 'bg-sky-500/20 border-sky-400 text-sky-200 shadow-sm shadow-sky-500/20'
                  : 'bg-slate-950/80 border-slate-700 text-slate-300 hover:border-sky-400/50'
              }`}
              title="Dimensionne l'onduleur Deye (sortie LOAD + décharge batterie + inverseur de source 63 A) pour encaisser les appels max PAC + talon/électroménager en cas de coupure Enedis"
            >
              <input
                type="checkbox"
                checked={opts.fullHouseBackup}
                onChange={(e) => updateOpts({ fullHouseBackup: e.target.checked })}
                className="accent-sky-400"
              />
              <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
              <span>Backup total maison (coupure réseau)</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(
              [
                {
                  key: 'gasPlusClim',
                  accentBorder: 'border-orange-500/30',
                  accentTitle: 'text-orange-300',
                  badgeBg: 'bg-orange-500/15 border-orange-500/40 text-orange-200',
                  adv: analysis.inverterAdvice.gasPlusClim,
                },
                {
                  key: 'pacPlusClim',
                  accentBorder: 'border-emerald-500/30',
                  accentTitle: 'text-emerald-300',
                  badgeBg: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200',
                  adv: analysis.inverterAdvice.pacPlusClim,
                },
              ] as const
            ).map(({ key, accentBorder, accentTitle, badgeBg, adv }) => {
              const inv = adv.forSelectedPv.inverter;
              return (
                <div
                  key={key}
                  className={`bg-slate-950/75 border ${accentBorder} rounded-xl p-4 space-y-2.5`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className={`text-xs font-bold uppercase tracking-wider ${accentTitle}`}>
                        {adv.scenarioLabel}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                        Pointe maxi :{' '}
                        <strong className="text-slate-200">
                          {adv.estimatedPeakLoadKW.toFixed(1)} kW
                        </strong>
                        {opts.fullHouseBackup && (
                          <span className="text-sky-300">
                            {' '}
                            → requis backup : <strong>{adv.backupRequiredKW.toFixed(1)} kW</strong>
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        ({adv.peakBreakdownLabel})
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded border text-[11px] font-mono font-bold ${badgeBg}`}>
                      {inv.acPowerKW.toFixed(1)} kW · {inv.phase}
                    </span>
                  </div>

                  <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-bold text-white">{inv.model}</span>
                      <span className="font-mono text-sm font-bold text-amber-300">
                        ~{fmtInt(inv.priceEur)} € TTC
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>PV max : {inv.maxPvKWp} kWc</span>
                      <span>Ratio DC/AC : {adv.forSelectedPv.dcAcRatio.toFixed(2)}</span>
                      <span>{inv.mpptCount} MPPT</span>
                      <span>Bat. max : {inv.maxBatteryAmp} A</span>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {adv.forSelectedPv.reason}
                  </p>
                  {adv.backupWarning && (
                    <div className="text-[11px] bg-amber-500/10 border border-amber-500/35 text-amber-200 rounded-md px-2.5 py-1.5 leading-snug">
                      {adv.backupWarning}
                    </div>
                  )}
                  <div className="text-[10.5px] font-mono text-slate-400 pt-1 border-t border-slate-800/80">
                    Avec calibre PV optimal ({adv.forOptimalPv.pvKWp} kWc) →{' '}
                    <strong className="text-sky-300">
                      {adv.forOptimalPv.inverter.model} ({adv.forOptimalPv.inverter.acPowerKW} kW)
                    </strong>{' '}
                    · DC/AC {adv.forOptimalPv.dcAcRatio.toFixed(2)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Tableau détaillé des estimations de coûts par poste (DIY Solar Choc / Avel Heol / Wattuneed · Deye) */}
        <div className="bg-slate-900/75 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-amber-300">
                Détail du budget TTC par poste (Matériel qualité ·{' '}
                {opts.installMode === 'diy'
                  ? 'Auto-installation DIY : Solar Choc, Avel Heol, Wattuneed'
                  : 'Clé en main Pro RGE'}
                )
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Base unitaire : panneaux 500 Wc bifaciaux TOPCon (~105 €/u), fixations toiture K2 /
                rails alu (~52 €/pan.), onduleur hybride Deye 48V, batterie LFP 48V ({opts.batteryCapacityKWh}{' '}
                kWh), coffrets AC/DC + câblage, Consuel (~230 €) &amp; port palette.
              </p>
            </div>
            <span className="text-[11px] font-mono text-fuchsia-300">
              Batterie sélectionnée :{' '}
              {opts.batteryCapacityKWh === 0
                ? '0 kWh (Sans)'
                : `${opts.batteryCapacityKWh} kWh LFP 48V`}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left font-mono">
              <thead className="bg-slate-950/80 text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-3 py-2.5">Puissance PV</th>
                  <th className="px-2.5 py-2.5 text-right">Panneaux 500W</th>
                  <th className="px-2.5 py-2.5 text-right">Fixations K2</th>
                  <th className="px-2.5 py-2.5">Onduleur Deye préconisé</th>
                  <th className="px-2.5 py-2.5 text-right">Prix Ondul.</th>
                  <th className="px-2.5 py-2.5 text-right text-fuchsia-300">
                    Batterie ({opts.batteryCapacityKWh} kWh)
                  </th>
                  <th className="px-2.5 py-2.5 text-right">Coffrets / Câbles</th>
                  <th className="px-2.5 py-2.5 text-right">Consuel + Port</th>
                  {opts.installMode === 'pro_rge' && (
                    <th className="px-2.5 py-2.5 text-right text-sky-300">Pose RGE</th>
                  )}
                  <th className="px-3 py-2.5 text-right text-amber-300 font-bold">Total TTC</th>
                  <th className="px-2.5 py-2.5 text-right text-slate-400">€/Wc</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {(() => {
                  const baseRows = analysis.sizingSweep.map((s) => s.costBreakdown);
                  const hasSelected =
                    analysis.selectedCostBreakdown != null &&
                    baseRows.some(
                      (b) => Math.abs(b.pvPowerKWp - analysis.selectedCostBreakdown!.pvPowerKWp) < 0.05
                    );
                  const rowsToShow =
                    analysis.selectedCostBreakdown && !hasSelected
                      ? [...baseRows, analysis.selectedCostBreakdown].sort(
                          (a, b) => a.pvPowerKWp - b.pvPowerKWp
                        )
                      : baseRows;

                  return rowsToShow.map((cb) => {
                    const isSelected = Math.abs(opts.pvPowerKWp - cb.pvPowerKWp) < 0.05;
                    return (
                      <tr
                        key={`cost-${cb.pvPowerKWp}`}
                        onClick={() => updateOpts({ pvPowerKWp: cb.pvPowerKWp })}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-amber-500/15 text-white'
                            : 'hover:bg-slate-800/50 text-slate-200'
                        }`}
                      >
                        <td className="px-3 py-2.5 font-bold whitespace-nowrap">
                          <span className="text-amber-300">{cb.pvPowerKWp.toFixed(1)} kWc</span>
                          <span className="text-[10px] text-slate-400 font-normal ml-1.5">
                            ({cb.panelCount} pan.)
                          </span>
                        </td>
                        <td className="px-2.5 py-2.5 text-right">{fmtInt(cb.panelsEur)} €</td>
                        <td className="px-2.5 py-2.5 text-right text-slate-300">
                          {fmtInt(cb.mountingEur)} €
                        </td>
                        <td className="px-2.5 py-2.5 font-sans text-[11px] text-sky-200 whitespace-nowrap">
                          <span className="font-mono font-semibold">{cb.inverter.model}</span>
                          <span className="text-[10px] text-slate-400 ml-1.5">
                            ({cb.inverter.acPowerKW} kW · {cb.inverter.phase === 'Monophasé' ? '1P' : '3P'} · DC/AC{' '}
                            {cb.dcAcRatio.toFixed(2)})
                          </span>
                        </td>
                        <td className="px-2.5 py-2.5 text-right text-sky-300">
                          {fmtInt(cb.inverterEur)} €
                        </td>
                        <td className="px-2.5 py-2.5 text-right text-fuchsia-300">
                          {cb.batteryEur > 0 ? `${fmtInt(cb.batteryEur)} €` : '0 €'}
                        </td>
                        <td className="px-2.5 py-2.5 text-right text-slate-300">
                          {fmtInt(cb.electricalProtectionsEur + cb.backupSwitchEur + cb.solarRouterEur)} €
                          {cb.backupSwitchEur > 0 && (
                            <span className="block text-[9px] text-sky-300">
                              dont {cb.backupSwitchEur}€ inv. backup 63A
                            </span>
                          )}
                          {cb.solarRouterEur > 0 && (
                            <span className="block text-[9px] text-violet-300">
                              dont {cb.solarRouterEur}€ routeur
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-right text-slate-400">
                          {fmtInt(cb.consuelAndShippingEur)} €
                        </td>
                        {opts.installMode === 'pro_rge' && (
                          <td className="px-2.5 py-2.5 text-right text-sky-300">
                            {fmtInt(cb.proLaborMarginEur)} €
                          </td>
                        )}
                        <td className="px-3 py-2.5 text-right font-bold text-amber-300">
                          {fmtInt(cb.totalEur)} €
                        </td>
                        <td className="px-2.5 py-2.5 text-right text-slate-400">
                          {cb.eurPerWp.toFixed(2)}
                        </td>
                      </tr>
                    );
                  });
                })()}
              </tbody>
            </table>
          </div>
          <div className="px-5 py-2.5 bg-slate-950/60 border-t border-slate-800 text-[11px] text-slate-400">
            Repères batteries LFP 48V constatés (DIY FR) : <strong className="text-fuchsia-300">10 kWh ≈ 1 750 €</strong> (2×Deye SE-G5.1 / Felicity),{' '}
            <strong className="text-fuchsia-300">16 kWh ≈ 2 250 €</strong> (Deye SE-F16-C / Felicity / EVE),{' '}
            <strong className="text-fuchsia-300">32 kWh ≈ 4 450 €</strong> (2×16 kWh en //). Gamme 100 % <strong>monophasée Deye LP1</strong> (3,6 à 12 kW) : en France, l’injection réseau Enedis est plafonnée à 6 kVA en monophasé (bridage logiciel Deye à 6 kVA ou zéro injection), tandis que la pleine puissance (8 / 10 / 12 kW) reste disponible sur la sortie <code>LOAD</code> en backup maison et pour charger batterie / cumulus.
          </div>
        </div>
      </div>
    </div>
  );
};
