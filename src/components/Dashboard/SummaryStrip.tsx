import React from 'react';
import { Flame, Gauge, Snowflake, Sun, Wind, Zap } from 'lucide-react';
import { HeatingSystemType, ScenarioThermalReport } from '../../types/thermal';

interface Props {
  report: ScenarioThermalReport;
  onOpenReport: () => void;
  onChangeHeatingSystem: (system: HeatingSystemType) => void;
  onToggleCooling: (enabled: boolean) => void;
}

const POSTES = [
  { key: 'walls', label: 'Murs', color: '#f97316' },
  { key: 'roofs', label: 'Toits', color: '#ef4444' },
  { key: 'openings', label: 'Fenêtres', color: '#38bdf8' },
  { key: 'floors', label: 'Sol', color: '#a855f7' },
  { key: 'thermalBridges', label: 'Ponts th.', color: '#eab308' },
  { key: 'ventilation', label: 'VMC', color: '#10b981' },
] as const;

export const SummaryStrip: React.FC<Props> = ({
  report,
  onOpenReport,
  onChangeHeatingSystem,
  onToggleCooling,
}) => {
  const total = Math.max(1, report.totalLossW);
  const isBoiler = report.heatingSystemType === 'boiler_condensing';
  const coolingOn = report.cooling.enabled;

  return (
    <div className="shrink-0 bg-slate-950 border-t border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
      {/* KPI temps réel + Switch système de chauffage */}
      <div className="flex flex-wrap items-center gap-4">
        {/* Switch PAC Air-Air <-> Chaudière Condensation */}
        <div
          className="flex items-center bg-slate-900 border border-slate-700/80 rounded-lg p-0.5 shadow-inner"
          role="group"
          aria-label="Choix du générateur de chauffage"
        >
          <button
            onClick={() => onChangeHeatingSystem('pac_air_air')}
            title="Pompe à chaleur Air-Air (électricité)"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition-all ${
              !isBoiler
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Wind className="w-3.5 h-3.5" />
            PAC Air-Air
          </button>
          <button
            onClick={() => onChangeHeatingSystem('boiler_condensing')}
            title="Chaudière gaz à condensation (type Saunier Duval ThemaPlus Condens)"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition-all ${
              isBoiler
                ? 'bg-orange-500 text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            Chaudière Condens.
          </button>
        </div>

        {/* Toggle Activer climatisation été (PAC Air-Air) */}
        <button
          onClick={() => onToggleCooling(!coolingOn)}
          title="Activer / désactiver le rafraîchissement d'été par PAC Air-Air réversible"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-all ${
            coolingOn
              ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/60 shadow-sm'
              : 'bg-slate-900 text-slate-400 border-slate-700/80 hover:text-slate-200'
          }`}
        >
          <Snowflake className={`w-3.5 h-3.5 ${coolingOn ? 'text-cyan-300' : 'text-slate-500'}`} />
          Clim été {coolingOn ? `${report.cooling.tSummerIndoor}°C` : 'OFF'}
        </button>

        <div className="h-7 w-px bg-slate-800 hidden sm:block" />

        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
            <Flame className="w-4 h-4 text-amber-400" />
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              Déperditions (ΔT {report.deltaT.toFixed(0)} K)
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-base font-mono font-bold text-white">
                {Math.round(report.totalLossW).toLocaleString('fr-FR')} W
              </span>
              <span className="text-[11px] font-mono text-slate-400">
                {report.lossPerM2W.toFixed(0)} W/m² ·{' '}
                <strong className="text-sky-300" title="Coefficient de déperdition volumique G en W/(m³·K)">
                  G = {report.coeffG.toFixed(2)} W/(m³·K)
                </strong>
              </span>
            </div>
          </div>
        </div>

        <div className="h-7 w-px bg-slate-800 hidden sm:block" />

        <div className="flex items-center gap-2">
          <div
            className={`w-8 h-8 rounded-lg border flex items-center justify-center ${
              isBoiler
                ? 'bg-orange-500/15 border-orange-500/30'
                : 'bg-emerald-500/15 border-emerald-500/30'
            }`}
          >
            <Gauge
              className={`w-4 h-4 ${isBoiler ? 'text-orange-400' : 'text-emerald-400'}`}
            />
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              {isBoiler ? 'Puissance chauffage (ThemaPlus)' : 'Puissance PAC Air-Air'}
            </div>
            <div className="flex items-baseline gap-1.5">
              <span
                className={`text-base font-mono font-bold ${
                  isBoiler ? 'text-orange-300' : 'text-emerald-300'
                }`}
              >
                {report.recommendedPacPowerKW.toFixed(1)} kW
              </span>
              <span className="text-[11px] text-slate-400">
                {isBoiler
                  ? `(modèle ${report.recommendedPacPowerKW <= 25 ? '25' : '30'} kW)`
                  : `(${Math.round(report.heatedFloorAreaM2)} m²)`}
              </span>
            </div>
          </div>
        </div>

        <div className="h-7 w-px bg-slate-800 hidden lg:block" />

        <div className="hidden lg:flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center">
            <Zap className="w-4 h-4 text-sky-400" />
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              {coolingOn ? 'Conso Hiver / Été (Clim)' : `Conso Hiver (${isBoiler ? 'Gaz' : 'PAC'})`}
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs font-mono font-bold text-amber-300">
                Hiv. {Math.round(report.annualHeatingCostEur)} €
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                ({Math.round(report.annualFinalEnergyKWh).toLocaleString('fr-FR')}{' '}
                {report.energyUnitLabel})
              </span>
              {coolingOn && (
                <>
                  <span className="text-slate-600">·</span>
                  <span className="text-xs font-mono font-bold text-cyan-300">
                    Été {Math.round(report.cooling.annualCoolingCostEur)} €
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">
                    ({Math.round(report.cooling.annualCoolingElecKWh)} kWh)
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="h-7 w-px bg-slate-800 hidden xl:block" />

        <div className="hidden xl:flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-orange-500/15 border border-orange-500/30 flex items-center justify-center">
            <Sun className="w-4 h-4 text-orange-400" />
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              Déphasage min (Toit / Murs)
            </div>
            <div className="text-sm font-mono font-bold text-slate-100">
              <span
                className={
                  (report.minRoofPhaseShiftH ?? 0) >= 9 ? 'text-emerald-300' : 'text-rose-300'
                }
              >
                {report.minRoofPhaseShiftH != null
                  ? `${report.minRoofPhaseShiftH.toFixed(1)} h`
                  : '—'}
              </span>
              <span className="text-slate-500 mx-1">/</span>
              <span
                className={
                  (report.minWallPhaseShiftH ?? 0) >= 9 ? 'text-emerald-300' : 'text-amber-300'
                }
              >
                {report.minWallPhaseShiftH != null
                  ? `${report.minWallPhaseShiftH.toFixed(1)} h`
                  : '—'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Mini barre empilée de répartition */}
      <button
        onClick={onOpenReport}
        title="Cliquer pour ouvrir le bilan détaillé par façade et par toit"
        className="w-56 xl:w-64 text-left group"
      >
        <div className="flex justify-between text-[10px] text-slate-400 mb-1">
          <span>Répartition des pertes</span>
          <span className="text-sky-400 group-hover:underline">Bilan →</span>
        </div>
        <div className="h-2.5 rounded-full overflow-hidden flex bg-slate-900 border border-slate-800">
          {POSTES.map((p) => {
            const val = report.breakdown[p.key].lossW;
            const pct = (val / total) * 100;
            if (pct <= 0.3) return null;
            return (
              <div
                key={p.key}
                style={{ width: `${pct}%`, backgroundColor: p.color }}
                title={`${p.label} : ${Math.round(val)} W (${pct.toFixed(1)}%)`}
                className="h-full transition-all duration-200"
              />
            );
          })}
        </div>
        <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-1">
          {POSTES.map((p) => {
            const pct = (report.breakdown[p.key].lossW / total) * 100;
            if (pct < 1) return null;
            return (
              <span key={p.key} className="flex items-center gap-1 text-[10px] text-slate-400">
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: p.color }} />
                {p.label} <strong className="font-mono text-slate-300">{pct.toFixed(0)}%</strong>
              </span>
            );
          })}
        </div>
      </button>
    </div>
  );
};
