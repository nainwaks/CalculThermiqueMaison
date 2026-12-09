import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Flame,
  Gauge,
  Info,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Volume2,
  Wind,
  XCircle,
} from 'lucide-react';
import {
  IndoorUnitType,
  PacInstallationAudit,
  PacLayoutConfig,
} from '../../types/pacLayout';
import { HouseScenario } from '../../types/thermal';
import {
  applyHardwareSpecsToLayout,
  BrandHardwareRecommendation,
  HardwareTier,
  matchHardwareForBrand,
  PacBrand,
} from '../../data/pacHardwareCatalog';
import { useHouseStore } from '../../store/useHouseStore';
import { PacSelectedItem } from './FloorPlanCanvas';

interface Props {
  scenario: HouseScenario;
  layout: PacLayoutConfig;
  audit: PacInstallationAudit;
  onSelect: (item: PacSelectedItem) => void;
  onUpdateLayout: (updater: (cur: PacLayoutConfig) => PacLayoutConfig) => void;
}

const UI_TYPE_SHORT: Record<IndoorUnitType, string> = {
  wall_split: 'Mural',
  console: 'Console',
  ducted: 'Gainable',
};

function statusBadge(status: 'optimal' | 'attention' | 'hors_limite') {
  if (status === 'optimal') {
    return {
      label: 'Compatible',
      cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
      Icon: CheckCircle2,
    };
  }
  if (status === 'attention') {
    return {
      label: 'À vérifier',
      cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
      Icon: AlertTriangle,
    };
  }
  return {
    label: 'Hors limite',
    cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    Icon: XCircle,
  };
}

export const PacHardwareTab: React.FC<Props> = ({
  scenario,
  layout,
  audit,
  onSelect,
  onUpdateLayout,
}) => {
  const { updateHeatPump, pacSimPrefs, updatePacSimPrefs } = useHouseStore();
  const selectedBrand: PacBrand = pacSimPrefs.selectedBrand;
  const setSelectedBrand = (brand: PacBrand) => updatePacSimPrefs({ selectedBrand: brand });
  const tier: HardwareTier = pacSimPrefs.hardwareTier;
  const setTier = (nextTier: HardwareTier) => updatePacSimPrefs({ hardwareTier: nextTier });
  const [feedback, setFeedback] = useState<string | null>(null);

  const daikinRec = useMemo(
    () => matchHardwareForBrand('daikin', tier, scenario, layout, audit),
    [tier, scenario, layout, audit]
  );

  const hitachiRec = useMemo(
    () => matchHardwareForBrand('hitachi', tier, scenario, layout, audit),
    [tier, scenario, layout, audit]
  );

  const activeRec: BrandHardwareRecommendation =
    selectedBrand === 'daikin' ? daikinRec : hitachiRec;

  const showToast = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((cur) => (cur === msg ? null : cur));
    }, 3500);
  };

  const handleApplyCalibers = () => {
    onUpdateLayout((cur) => applyHardwareSpecsToLayout(cur, activeRec));
    showToast(
      `Calibres, puissances mini et portées ${activeRec.brandLabel} appliqués sur le plan 2D.`
    );
  };

  const handleSyncScopSeer = () => {
    updateHeatPump({
      scop: activeRec.weightedScop,
      seer: activeRec.weightedSeer,
    });
    showToast(
      `SCOP ${activeRec.weightedScop.toFixed(2)} & SEER ${activeRec.weightedSeer.toFixed(1)} (${activeRec.brandLabel}) appliqués au bilan thermique.`
    );
  };

  const tBase = scenario.climate.tBase;

  if (layout.outdoorUnits.length === 0) {
    return (
      <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-300 space-y-2">
        <div className="font-semibold text-amber-300 flex items-center gap-1.5">
          <AlertTriangle className="w-4 h-4" />
          Aucune unité extérieure configurée
        </div>
        <p className="text-[11px] text-slate-400">
          Choisissez d’abord une architecture dans l’onglet <strong>Propos.</strong> ou ajoutez une UE
          et des unités intérieures dans <strong>Éléments</strong> pour obtenir les références
          commerciales Daikin et Hitachi correspondantes.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* En-tête + sélecteur de gamme chauffage */}
      <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-400 flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5" />
              Sélection matériel R-32
            </div>
            <div className="text-[10px] text-slate-400">
              Gammes performantes en chauffage principal + clim (Tbase {tBase} °C)
            </div>
          </div>
        </div>

        {/* Bascule gamme Équilibrée vs Grand Froid / SCOP Max */}
        <div className="grid grid-cols-2 gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
          <button
            onClick={() => setTier('balanced')}
            className={`px-2 py-1.5 rounded-md text-[11px] font-medium transition-colors text-center ${
              tier === 'balanced'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40 font-semibold'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <div>Chauffage principal</div>
            <div className="text-[9px] opacity-75">Perfera · airHome 600</div>
          </button>
          <button
            onClick={() => setTier('premium_heating')}
            className={`px-2 py-1.5 rounded-md text-[11px] font-medium transition-colors text-center ${
              tier === 'premium_heating'
                ? 'bg-indigo-500/25 text-indigo-200 border border-indigo-400/45 font-semibold'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <div>Grand Froid / SCOP+</div>
            <div className="text-[9px] opacity-75">Optimised · airHome 800</div>
          </button>
        </div>
      </div>

      {/* Comparateur rapide Daikin vs Hitachi */}
      <div className="grid grid-cols-2 gap-2">
        {[daikinRec, hitachiRec].map((rec) => {
          const isSelected = selectedBrand === rec.brand;
          const badge = statusBadge(rec.overallStatus);
          const StatusIcon = badge.Icon;
          const accentRing =
            rec.brand === 'daikin'
              ? isSelected
                ? 'border-sky-400 bg-sky-500/10 ring-1 ring-sky-400/40'
                : 'border-slate-800 bg-slate-900/80 hover:border-slate-700'
              : isSelected
                ? 'border-amber-400 bg-amber-500/10 ring-1 ring-amber-400/40'
                : 'border-slate-800 bg-slate-900/80 hover:border-slate-700';

          const coverOk =
            rec.totalWinterLossKW <= 0 || rec.totalHeatAtTBaseKW >= rec.totalWinterLossKW;
          const coverPct =
            rec.totalWinterLossKW > 0
              ? Math.round((rec.totalHeatAtTBaseKW / rec.totalWinterLossKW) * 100)
              : 100;

          return (
            <button
              key={rec.brand}
              onClick={() => setSelectedBrand(rec.brand)}
              className={`p-2.5 rounded-xl border text-left transition-all ${accentRing}`}
            >
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <span
                  className={`text-xs font-bold tracking-wide ${
                    rec.brand === 'daikin' ? 'text-sky-300' : 'text-amber-300'
                  }`}
                >
                  {rec.brandLabel.toUpperCase()}
                </span>
                <span
                  className={`inline-flex items-center gap-0.5 text-[9px] px-1.5 py-0.5 rounded-full border font-semibold ${badge.cls}`}
                >
                  <StatusIcon className="w-2.5 h-2.5" />
                  {badge.label}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1 text-[10px] mb-1.5">
                <div className="bg-slate-950/80 rounded px-1.5 py-1 border border-slate-800/80">
                  <div className="text-[9px] text-slate-400">SCOP</div>
                  <div className="font-mono font-bold text-orange-300">
                    {rec.weightedScop.toFixed(2)}{' '}
                    <span className="text-[9px] text-emerald-300">{rec.heatEnergyClass}</span>
                  </div>
                </div>
                <div className="bg-slate-950/80 rounded px-1.5 py-1 border border-slate-800/80">
                  <div className="text-[9px] text-slate-400">SEER</div>
                  <div className="font-mono font-bold text-cyan-300">
                    {rec.weightedSeer.toFixed(1)}{' '}
                    <span className="text-[9px] text-emerald-300">{rec.coolEnergyClass}</span>
                  </div>
                </div>
              </div>

              <div className="text-[10px] text-slate-300 flex items-center justify-between">
                <span className="text-slate-400">À {tBase} °C :</span>
                <span
                  className={`font-mono font-semibold ${
                    coverOk
                      ? 'text-emerald-300'
                      : coverPct < 90
                        ? 'text-rose-400'
                        : 'text-amber-300'
                  }`}
                >
                  {rec.totalHeatAtTBaseKW.toFixed(1)} kW ({coverPct} %)
                </span>
              </div>
              <div className="text-[9px] text-slate-500 flex items-center justify-between mt-0.5">
                <span>Plage chaud :</span>
                <span className="font-mono text-orange-200/90">
                  {rec.totalHeatModRangeKW[0].toFixed(1)}–{rec.totalHeatModRangeKW[1].toFixed(1)} kW
                </span>
              </div>
              <div className="text-[9px] text-slate-500 flex items-center justify-between mt-0.5">
                <span>Mini garanti :</span>
                <span className="font-mono text-slate-300">{rec.minOperatingTempC} °C</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Carte récapitulative de la marque active + actions 1-clic */}
      <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5">
        <div>
          <div className="text-xs font-bold text-white flex items-center justify-between gap-2">
            <span>{activeRec.rangeTitle}</span>
            <span className="text-[10px] font-mono text-slate-400">
              {activeRec.totalOutdoorUnits} UE · {activeRec.totalIndoorUnits} UI
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
            {activeRec.rangeSubtitle}
          </p>
        </div>

        {/* Synthèse puissances hiver / été */}
        <div className="grid grid-cols-3 gap-1.5 text-center">
          <div className="bg-slate-950 rounded-lg p-1.5 border border-slate-800">
            <div className="text-[9px] text-slate-400">Chaud +7 °C</div>
            <div className="text-xs font-mono font-bold text-orange-300">
              {activeRec.totalRatedHeatKW.toFixed(1)} kW
            </div>
            <div className="text-[8px] font-mono text-slate-400">
              mod. {activeRec.totalHeatModRangeKW[0].toFixed(1)}–
              {activeRec.totalHeatModRangeKW[1].toFixed(1)}
            </div>
          </div>
          <div className="bg-slate-950 rounded-lg p-1.5 border border-slate-800">
            <div className="text-[9px] text-slate-400">Réel à {tBase} °C (Eurovent)</div>
            <div
              className={`text-xs font-mono font-bold ${
                activeRec.totalHeatAtTBaseKW >= activeRec.totalWinterLossKW
                  ? 'text-emerald-300'
                  : activeRec.totalHeatAtTBaseKW >= activeRec.totalWinterLossKW * 0.9
                    ? 'text-amber-300'
                    : 'text-rose-400'
              }`}
            >
              {activeRec.totalHeatAtTBaseKW.toFixed(1)} kW
            </div>
            <div className="text-[8px] text-slate-400">
              besoin {activeRec.totalWinterLossKW.toFixed(1)} kW (
              {activeRec.totalWinterLossKW > 0
                ? Math.round((activeRec.totalHeatAtTBaseKW / activeRec.totalWinterLossKW) * 100)
                : 100}
              %)
            </div>
          </div>
          <div className="bg-slate-950 rounded-lg p-1.5 border border-slate-800">
            <div className="text-[9px] text-slate-400">Froid +35 °C</div>
            <div className="text-xs font-mono font-bold text-cyan-300">
              {activeRec.totalRatedCoolKW.toFixed(1)} kW
            </div>
            <div className="text-[8px] font-mono text-slate-400">
              mod. {activeRec.totalCoolModRangeKW[0].toFixed(1)}–
              {activeRec.totalCoolModRangeKW[1].toFixed(1)}
            </div>
          </div>
        </div>

        {/* Points forts chauffage principal */}
        <ul className="space-y-1 text-[10px] text-slate-300">
          {activeRec.brandHighlights.map((h, idx) => (
            <li key={idx} className="flex items-start gap-1.5">
              <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0 mt-0.5" />
              <span>{h}</span>
            </li>
          ))}
        </ul>

        {/* Actions 1-clic */}
        <div className="grid grid-cols-1 gap-1.5 pt-1 border-t border-slate-800">
          <button
            onClick={handleApplyCalibers}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-[11px] font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 transition-colors"
            title="Met à jour les calibres, puissances mini et portées sur le plan 2D pour simuler exactement ce matériel"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Appliquer les calibres &amp; portées {activeRec.brandLabel} au plan
          </button>
          <button
            onClick={handleSyncScopSeer}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30 transition-colors"
            title="Met à jour le SCOP et le SEER du scénario pour actualiser le bilan énergétique annuel (€/an)"
          >
            <Gauge className="w-3.5 h-3.5" />
            Sync SCOP ({activeRec.weightedScop.toFixed(2)}) &amp; SEER (
            {activeRec.weightedSeer.toFixed(1)}) au bilan thermique
          </button>
        </div>

        {feedback && (
          <div className="text-[11px] text-emerald-300 bg-emerald-950/50 border border-emerald-500/40 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}
      </div>

      {/* Alertes matérielles globales */}
      {activeRec.issues.length > 0 && (
        <div className="space-y-1.5">
          {activeRec.issues.map((issue, idx) => (
            <div
              key={idx}
              className={`p-2 rounded-lg border text-[11px] flex items-start gap-2 ${
                issue.severity === 'critical'
                  ? 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                  : 'bg-amber-950/35 border-amber-500/35 text-amber-200'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">{issue.title}</div>
                <div className="text-[10px] opacity-85 leading-snug mt-0.5">{issue.detail}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Nomenclature détaillée par Groupe Extérieur (UE) */}
      <div className="space-y-2.5">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-0.5">
          Nomenclature conseillée ({activeRec.brandLabel})
        </div>

        {activeRec.groups.map((group) => {
          const badge = statusBadge(group.status);
          const StatusIcon = badge.Icon;
          const pipeSingleOver = group.maxSinglePipeM > group.spec.maxSinglePipeM;
          const pipeTotalOver = group.totalPipeLengthM > group.spec.maxTotalPipeM;
          const divOver = group.isMulti && group.diversityRatio > group.spec.maxDiversityRatio;

          return (
            <div
              key={group.outdoorUnit.id}
              className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden"
            >
              {/* En-tête UE */}
              <div className="p-2.5 bg-slate-900/90 border-b border-slate-800 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        onClick={() =>
                          onSelect({ kind: 'outdoor', id: group.outdoorUnit.id })
                        }
                        className="text-[10px] font-medium text-slate-400 hover:text-sky-300 underline decoration-dotted truncate"
                        title="Sélectionner cette UE sur le plan"
                      >
                        {group.outdoorUnit.name}
                      </button>
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                        {group.isMulti
                          ? `Multi ${group.connectedIndoors.length}/${group.spec.maxPorts} sorties`
                          : 'Monosplit'}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2 mt-0.5">
                      <span
                        className={`text-sm font-mono font-bold ${
                          activeRec.brand === 'daikin' ? 'text-sky-300' : 'text-amber-300'
                        }`}
                      >
                        {group.spec.model}
                      </span>
                      <span className="text-[10px] text-slate-400 truncate">
                        {group.spec.series}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full border font-semibold shrink-0 ${badge.cls}`}
                  >
                    <StatusIcon className="w-2.5 h-2.5" />
                    {badge.label}
                  </span>
                </div>

                {/* Performances UE */}
                <div className="flex flex-wrap gap-1.5 text-[10px]">
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-orange-300 font-mono">
                    <Flame className="w-2.5 h-2.5" />
                    {group.spec.ratedHeatKW.toFixed(1)} kW
                    <span className="text-slate-400">
                      ({group.estimatedHeatAtTBaseKW.toFixed(1)} à {tBase}°)
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-cyan-300 font-mono">
                    <Snowflake className="w-2.5 h-2.5" />
                    {group.spec.ratedCoolKW.toFixed(1)} kW
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-emerald-300 font-mono">
                    SCOP {group.spec.scop.toFixed(2)} ({group.spec.energyClassHeat})
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300 font-mono">
                    min {group.spec.minOperatingTempC} °C
                  </span>
                </div>

                {/* Plage de modulation Inverter réelle de l'UE */}
                <div className="bg-slate-950/90 border border-slate-800/90 rounded-lg px-2 py-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px]">
                  <span className="text-slate-400 font-medium">Modulation Inverter UE :</span>
                  <div className="flex items-center gap-2 font-mono">
                    <span className="text-orange-300">
                      Chaud {group.spec.heatModRangeKW[0].toFixed(1)}–
                      {group.spec.heatModRangeKW[1].toFixed(1)} kW
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="text-cyan-300">
                      Froid {group.spec.coolModRangeKW[0].toFixed(1)}–
                      {group.spec.coolModRangeKW[1].toFixed(1)} kW
                    </span>
                  </div>
                </div>

                {/* Limites pose (liaisons, dénivelé, foisonnement) */}
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[9.5px] text-slate-400 pt-0.5">
                  <span className={pipeSingleOver ? 'text-rose-300 font-semibold' : ''}>
                    Liaison max : {group.maxSinglePipeM.toFixed(1)} / {group.spec.maxSinglePipeM} m
                  </span>
                  {group.isMulti && (
                    <>
                      <span className={pipeTotalOver ? 'text-rose-300 font-semibold' : ''}>
                        Cumul : {group.totalPipeLengthM.toFixed(1)} / {group.spec.maxTotalPipeM} m
                      </span>
                      <span className={divOver ? 'text-rose-300 font-semibold' : ''}>
                        Foison. : {Math.round(group.diversityRatio * 100)} % /{' '}
                        {Math.round(group.spec.maxDiversityRatio * 100)} %
                      </span>
                    </>
                  )}
                  <span>
                    Δh : {group.maxElevDiffM.toFixed(1)} / {group.spec.maxElevDiffM} m
                  </span>
                </div>
              </div>

              {/* Liste des UI raccordées */}
              <div className="divide-y divide-slate-800/80">
                {group.connectedIndoors.length === 0 ? (
                  <div className="p-2.5 text-[11px] text-slate-500 italic">
                    Aucune unité intérieure raccordée à cette UE.
                  </div>
                ) : (
                  group.connectedIndoors.map((item) => (
                    <div
                      key={item.indoorUnit.id}
                      className="p-2.5 hover:bg-slate-800/40 transition-colors space-y-1"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-mono font-bold text-white">
                              {item.spec.model}
                            </span>
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                              {UI_TYPE_SHORT[item.spec.type]}
                            </span>
                            {item.spec.multiOnly && (
                              <span className="text-[9px] px-1 py-0.5 rounded bg-indigo-500/20 text-indigo-300">
                                Spécial petite pièce
                              </span>
                            )}
                          </div>
                          <button
                            onClick={() =>
                              onSelect({ kind: 'indoor', id: item.indoorUnit.id })
                            }
                            className="text-[10px] text-slate-400 hover:text-sky-300 text-left block truncate max-w-full"
                            title="Sélectionner cette UI sur le plan"
                          >
                            {item.indoorUnit.name} — {item.servedRoomNames.join(' + ')}
                          </button>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-[10px] font-mono font-semibold text-orange-300">
                            {item.spec.ratedHeatKW.toFixed(1)} kW ch.
                          </div>
                          <div className="text-[9.5px] font-mono text-cyan-300">
                            {item.spec.ratedCoolKW.toFixed(1)} kW fr.
                          </div>
                        </div>
                      </div>

                      {/* Plage de modulation réelle de cette UI */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] font-mono bg-slate-950/70 border border-slate-800/70 rounded px-1.5 py-0.5">
                        <span className="text-slate-400 font-sans">Modulation :</span>
                        <span className="text-orange-200">
                          {item.spec.heatModRangeKW[0].toFixed(1)}–
                          {item.spec.heatModRangeKW[1].toFixed(1)} kW ch.
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className="text-cyan-200">
                          {item.spec.coolModRangeKW[0].toFixed(1)}–
                          {item.spec.coolModRangeKW[1].toFixed(1)} kW fr.
                        </span>
                        {group.isMulti && (
                          <span
                            className="text-[8.5px] font-sans text-slate-500"
                            title="En multisplit, si cette UI tourne seule, la puissance mini réelle dépend du plancher Inverter du groupe extérieur"
                          >
                            (plancher UE {group.spec.heatModRangeKW[0].toFixed(1)} kW)
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[9.5px] text-slate-400">
                        <span className="inline-flex items-center gap-0.5">
                          <Volume2 className="w-2.5 h-2.5 text-slate-500" />
                          {item.spec.soundDbMin} dB(A)
                        </span>
                        <span className="inline-flex items-center gap-0.5">
                          <Wind className="w-2.5 h-2.5 text-slate-500" />
                          Portée ~{item.spec.throwM.toFixed(1)} m
                        </span>
                        <span>
                          Besoin : {item.winterRequiredKW.toFixed(1)} kW hiv.
                        </span>
                        <span>Liaison {item.pipeLengthM.toFixed(1)} m</span>
                      </div>

                      {item.fitNote && (
                        <div className="text-[10px] text-amber-300 bg-amber-950/30 border border-amber-500/25 rounded px-1.5 py-1">
                          {item.fitNote}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Note de validation installateur */}
      <div className="p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 text-[10px] text-slate-400 flex items-start gap-2 leading-relaxed">
        <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
        <span>
          <strong>Note bureau d’études :</strong> les références, SCOP/SEER et puissances à{' '}
          {tBase} °C sont basés sur les fiches techniques R-32 Daikin (Perfera / MXM-A) et Hitachi
          (airHome 600–800 RHAE / airHome Multi Pro RAM-G). Pour un devis définitif en chauffage
          unique, faites confirmer la table de combinabilité exacte par votre installateur RGE
          (Daikin Pro / Hitachi Hi-Toolkit).
        </span>
      </div>
    </div>
  );
};
