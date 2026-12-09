import React, { useMemo } from 'react';
import { ArrowRight, Copy, TrendingDown, TrendingUp } from 'lucide-react';
import { useHouseStore } from '../../store/useHouseStore';
import { computeScenarioReport } from '../../engine/heatLoss';

export const ScenarioCompare: React.FC = () => {
  const {
    scenarios,
    activeScenarioId,
    compareScenarioId,
    customMaterials,
    setActiveScenario,
    setCompareScenario,
    duplicateScenario,
  } = useHouseStore();

  const scenA = scenarios.find((s) => s.id === activeScenarioId) ?? scenarios[0];
  const scenB =
    scenarios.find((s) => s.id === compareScenarioId && s.id !== scenA?.id) ??
    scenarios.find((s) => s.id !== scenA?.id) ??
    null;

  const reportA = useMemo(
    () => (scenA ? computeScenarioReport(scenA, customMaterials) : null),
    [scenA, customMaterials]
  );
  const reportB = useMemo(
    () => (scenB ? computeScenarioReport(scenB, customMaterials) : null),
    [scenB, customMaterials]
  );

  if (!scenA || !reportA) return null;

  if (!scenB || !reportB) {
    return (
      <div className="h-full flex items-center justify-center bg-slate-950 p-6">
        <div className="max-w-md text-center bg-slate-900 border border-slate-800 rounded-2xl p-8 space-y-4">
          <h2 className="text-lg font-bold text-white">Créez un second scénario pour comparer</h2>
          <p className="text-sm text-slate-400">
            Dupliquez votre maison actuelle pour tester l'impact d'une ITE, d'un changement de
            fenêtres ou d'une isolation de toiture sur la puissance PAC et le déphasage.
          </p>
          <button
            onClick={() => duplicateScenario(scenA.id, 'Scénario Rénovation')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm transition-colors"
          >
            <Copy className="w-4 h-4" />
            Dupliquer « {scenA.name} »
          </button>
        </div>
      </div>
    );
  }

  const deltaLossW = reportB.totalLossW - reportA.totalLossW;
  const deltaLossPct =
    reportA.totalLossW > 0 ? (deltaLossW / reportA.totalLossW) * 100 : 0;
  const deltaPacKW = reportB.recommendedPacPowerKW - reportA.recommendedPacPowerKW;
  const deltaCostEur = reportB.annualCostEur - reportA.annualCostEur;
  const deltaKWh = reportB.annualHeatingNeedKWh - reportA.annualHeatingNeedKWh;
  const deltaRoofPhase =
    reportA.minRoofPhaseShiftH != null && reportB.minRoofPhaseShiftH != null
      ? reportB.minRoofPhaseShiftH - reportA.minRoofPhaseShiftH
      : 0;

  const categories = [
    { key: 'walls', label: 'Murs opaques', color: '#f97316' },
    { key: 'roofs', label: 'Toitures & Combles', color: '#ef4444' },
    { key: 'openings', label: 'Fenêtres & Portes', color: '#38bdf8' },
    { key: 'floors', label: 'Planchers bas', color: '#a855f7' },
    { key: 'thermalBridges', label: 'Ponts thermiques', color: '#eab308' },
    { key: 'ventilation', label: 'Ventilation (VMC)', color: '#10b981' },
  ] as const;

  const maxCatW = Math.max(
    1,
    ...categories.map((c) =>
      Math.max(reportA.breakdown[c.key].lossW, reportB.breakdown[c.key].lossW)
    )
  );

  return (
    <div className="h-full overflow-y-auto bg-slate-950 p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Sélecteur A vs B */}
        <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-900/80 border border-slate-800 rounded-xl p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                Scénario A (Référence)
              </label>
              <select
                value={scenA.id}
                onChange={(e) => setActiveScenario(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-sm font-semibold text-amber-300"
              >
                {scenarios.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <ArrowRight className="w-5 h-5 text-slate-500 mt-4" />

            <div>
              <label className="block text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                Scénario B (Cible / Variante)
              </label>
              <select
                value={scenB.id}
                onChange={(e) => setCompareScenario(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-sm font-semibold text-emerald-300"
              >
                {scenarios
                  .filter((s) => s.id !== scenA.id)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <button
            onClick={() => duplicateScenario(scenA.id, `Variante ${scenarios.length + 1}`)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30"
          >
            <Copy className="w-3.5 h-3.5" />
            Nouvelle variante
          </button>
        </div>

        {/* 4 Cartes de gains */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-400 uppercase font-semibold">
              Écart de déperditions
            </div>
            <div
              className={`text-2xl font-mono font-bold mt-2 flex items-center gap-1.5 ${
                deltaLossW <= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {deltaLossW <= 0 ? (
                <TrendingDown className="w-5 h-5" />
              ) : (
                <TrendingUp className="w-5 h-5" />
              )}
              {deltaLossW > 0 ? '+' : ''}
              {Math.round(deltaLossW).toLocaleString('fr-FR')} W
            </div>
            <div className="text-xs font-mono text-slate-400 mt-1">
              {deltaLossPct > 0 ? '+' : ''}
              {deltaLossPct.toFixed(1)}% ({Math.round(reportA.totalLossW)} →{' '}
              {Math.round(reportB.totalLossW)} W)
              <br />G : {reportA.coeffG.toFixed(2)} →{' '}
              <strong className="text-sky-300">{reportB.coeffG.toFixed(2)} W/(m³·K)</strong>
            </div>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-400 uppercase font-semibold">
              Puissance générateur
            </div>
            <div
              className={`text-2xl font-mono font-bold mt-2 ${
                deltaPacKW <= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {deltaPacKW > 0 ? '+' : ''}
              {deltaPacKW.toFixed(1)} kW
            </div>
            <div className="text-xs font-mono text-slate-400 mt-1">
              {reportA.recommendedPacPowerKW.toFixed(1)} kW ({reportA.heatingSystemLabel}) →{' '}
              <strong className="text-white">
                {reportB.recommendedPacPowerKW.toFixed(1)} kW ({reportB.heatingSystemLabel})
              </strong>
            </div>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-400 uppercase font-semibold">
              Économie annuelle estimée
            </div>
            <div
              className={`text-2xl font-mono font-bold mt-2 ${
                deltaCostEur <= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {deltaCostEur > 0 ? '+' : ''}
              {Math.round(deltaCostEur).toLocaleString('fr-FR')} €/an
            </div>
            <div className="text-xs font-mono text-slate-400 mt-1">
              Hiver : {Math.round(reportA.annualHeatingCostEur)} →{' '}
              {Math.round(reportB.annualHeatingCostEur)} €
              {(reportA.cooling.enabled || reportB.cooling.enabled) && (
                <>
                  {' '}
                  · Été : {Math.round(reportA.cooling.annualCoolingCostEur)} →{' '}
                  {Math.round(reportB.cooling.annualCoolingCostEur)} €
                </>
              )}{' '}
              · {Math.round(reportB.annualCo2Kg - reportA.annualCo2Kg) > 0 ? '+' : ''}
              {Math.round(reportB.annualCo2Kg - reportA.annualCo2Kg)} kg CO₂
            </div>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-400 uppercase font-semibold">
              Gain déphasage toiture
            </div>
            <div
              className={`text-2xl font-mono font-bold mt-2 ${
                deltaRoofPhase >= 0 ? 'text-sky-400' : 'text-rose-400'
              }`}
            >
              {deltaRoofPhase >= 0 ? '+' : ''}
              {deltaRoofPhase.toFixed(1)} h
            </div>
            <div className="text-xs font-mono text-slate-400 mt-1">
              {reportA.minRoofPhaseShiftH?.toFixed(1) ?? '—'} h →{' '}
              <strong className="text-white">
                {reportB.minRoofPhaseShiftH?.toFixed(1) ?? '—'} h
              </strong>
            </div>
          </div>
        </div>

        {/* Barres comparatives par poste */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300">
              Comparaison poste par poste (Watts à Tbase)
            </h2>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5 text-amber-300">
                <span className="w-3 h-2 rounded-sm bg-amber-400/80" />
                {scenA.name}
              </span>
              <span className="flex items-center gap-1.5 text-emerald-300">
                <span className="w-3 h-2 rounded-sm bg-emerald-400" />
                {scenB.name}
              </span>
            </div>
          </div>

          <div className="space-y-4">
            {categories.map((cat) => {
              const wA = reportA.breakdown[cat.key].lossW;
              const wB = reportB.breakdown[cat.key].lossW;
              const diff = wB - wA;
              return (
                <div key={cat.key} className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-200">{cat.label}</span>
                    <span className="font-mono text-slate-400">
                      {Math.round(wA)} W → <strong className="text-white">{Math.round(wB)} W</strong>{' '}
                      <span
                        className={diff <= 0 ? 'text-emerald-400 ml-1' : 'text-rose-400 ml-1'}
                      >
                        ({diff > 0 ? '+' : ''}
                        {Math.round(diff)} W)
                      </span>
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="h-2 bg-slate-950 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-amber-400/80 rounded-full transition-all duration-300"
                        style={{ width: `${(wA / maxCatW) * 100}%` }}
                      />
                    </div>
                    <div className="h-2 bg-slate-950 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-400 rounded-full transition-all duration-300"
                        style={{ width: `${(wB / maxCatW) * 100}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
