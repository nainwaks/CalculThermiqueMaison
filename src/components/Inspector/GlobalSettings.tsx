import React, { useEffect, useRef, useState } from 'react';
import {
  Compass,
  Flame,
  Gauge,
  Maximize2,
  RotateCcw,
  Snowflake,
  Thermometer,
  Upload,
  Wind,
} from 'lucide-react';
import {
  AirtightnessClass,
  HouseScenario,
  ScenarioThermalReport,
  SummerWeatherProfile,
  VentilationType,
} from '../../types/thermal';
import { parseWeatherCsv } from '../../data/summer2026Bordeaux';
import {
  adjustDjuForAltitude,
  adjustTBaseForAltitude,
  FRANCE_DEPARTMENTS,
  getDefaultGroundTemp,
  getDefaultWinterGroundTemp,
} from '../../engine/materials';
import { computeVolumeGeometry, getCompassSector } from '../../engine/geometry';
import { getDefaultInletUsageFactor } from '../../engine/heatLoss';
import { useHouseStore } from '../../store/useHouseStore';

interface Props {
  scenario: HouseScenario;
  report: ScenarioThermalReport;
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

export const GlobalSettings: React.FC<Props> = ({ scenario, report }) => {
  const {
    recalibrateTotalHabitableArea,
    updateOrientation,
    updateClimate,
    updateVentilation,
    updateThermalBridges,
    updateHeatPump,
  } = useHouseStore();
  const orientationDeg = scenario.orientationDeg ?? 0;
  const southAzimuth = (180 + orientationDeg) % 360;
  const southSector = getCompassSector(southAzimuth);

  const autoTotalAreaM2 = scenario.volumes.reduce(
    (acc, v) => acc + (v.heated ? computeVolumeGeometry(v).autoHabitableAreaM2 : 0),
    0
  );
  const hasAnyAreaOverride = scenario.volumes.some(
    (v) => v.heated && v.dimensions.habitableAreaOverrideM2 != null
  );

  const handleDeptChange = (code: string) => {
    const dept = FRANCE_DEPARTMENTS.find((d) => d.code === code);
    if (!dept) return;
    const alt = scenario.climate.altitudeM;
    const nextTBase = adjustTBaseForAltitude(dept.tBaseRef, alt);
    updateClimate({
      departmentCode: dept.code,
      cityLabel: dept.name,
      zone: dept.zone,
      tBase: nextTBase,
      dju: adjustDjuForAltitude(dept.djuRef, alt),
      tGroundMean: getDefaultGroundTemp(dept.zone, alt),
      tGroundWinter: getDefaultWinterGroundTemp(dept.zone, alt, nextTBase),
    });
  };

  const handleAltitudeChange = (alt: number) => {
    const dept = FRANCE_DEPARTMENTS.find((d) => d.code === scenario.climate.departmentCode);
    if (dept) {
      const nextTBase = adjustTBaseForAltitude(dept.tBaseRef, alt);
      updateClimate({
        altitudeM: alt,
        tBase: nextTBase,
        dju: adjustDjuForAltitude(dept.djuRef, alt),
        tGroundMean: getDefaultGroundTemp(dept.zone, alt),
        tGroundWinter: getDefaultWinterGroundTemp(dept.zone, alt, nextTBase),
      });
    } else {
      updateClimate({ altitudeM: alt });
    }
  };

  const effectiveWinterGroundTemp =
    scenario.climate.tGroundWinter ??
    getDefaultWinterGroundTemp(
      scenario.climate.zone,
      scenario.climate.altitudeM,
      scenario.climate.tBase
    );

  const csvInputRef = useRef<HTMLInputElement>(null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [sizingDraft, setSizingDraft] = useState<string>(
    scenario.heatPump.sizingFactor.toFixed(2)
  );

  useEffect(() => {
    setSizingDraft(scenario.heatPump.sizingFactor.toFixed(2));
  }, [scenario.id, scenario.heatPump.sizingFactor]);

  const handleSizingInputChange = (raw: string) => {
    setSizingDraft(raw);
    const parsed = parseFloat(raw.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed >= 0.8 && parsed <= 1.5) {
      updateHeatPump({ sizingFactor: Math.round(parsed * 100) / 100 });
    }
  };

  const handleSizingInputBlur = () => {
    const parsed = parseFloat(sizingDraft.replace(',', '.'));
    if (Number.isFinite(parsed)) {
      const clamped = Math.round(Math.max(0.8, Math.min(1.5, parsed)) * 100) / 100;
      updateHeatPump({ sizingFactor: clamped });
      setSizingDraft(clamped.toFixed(2));
    } else {
      setSizingDraft(scenario.heatPump.sizingFactor.toFixed(2));
    }
  };

  const handleImportWeatherCsv = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseWeatherCsv(String(reader.result || ''));
      if (!parsed.ok) {
        setCsvError(parsed.error || 'CSV non reconnu');
        setTimeout(() => setCsvError(null), 5000);
        return;
      }
      setCsvError(null);
      updateHeatPump({
        summerProfile: 'custom_csv',
        customSummerLabel: `${file.name} (${parsed.days.length} j)`,
        customSummerDays: parsed.days,
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      {/* Recalage global de la surface intérieure chauffée (somme de tous les volumes chauffés) */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-400">
            <Maximize2 className="w-3.5 h-3.5" />
            Surface intérieure totale (maison)
          </div>
          <span className="text-xs font-mono text-slate-400">
            {report.heatedVolumeM3.toFixed(0)} m³
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="text-[11px] text-slate-400">
            Total tous volumes chauffés (hors murs/cloisons)
            <div className="text-[10px] text-slate-500 font-mono">
              Auto cotes ext. : {autoTotalAreaM2.toFixed(1)} m²
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <input
              type="number"
              min={10}
              max={2000}
              step={1}
              value={
                hasAnyAreaOverride ? Number(report.heatedFloorAreaM2.toFixed(1)) : ''
              }
              placeholder={autoTotalAreaM2.toFixed(0)}
              onChange={(e) => {
                const raw = e.target.value;
                if (raw === '') {
                  recalibrateTotalHabitableArea(null);
                  return;
                }
                const val = parseFloat(raw);
                if (!Number.isNaN(val) && val > 0) {
                  recalibrateTotalHabitableArea(val);
                }
              }}
              className="w-20 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-right text-xs font-mono font-bold text-emerald-300 focus:outline-none focus:border-sky-500"
            />
            <span className="text-xs text-slate-400">m²</span>
            {hasAnyAreaOverride && (
              <button
                onClick={() => recalibrateTotalHabitableArea(null)}
                title="Revenir au calcul automatique"
                className="p-1 text-slate-400 hover:text-white"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Détail de la répartition par volume chauffé */}
        {report.volumes.filter((v) => v.heated).length > 1 && (
          <div className="bg-slate-950/60 border border-slate-800/80 rounded-lg px-2.5 py-1.5 space-y-0.5 text-[10px] font-mono text-slate-400">
            {report.volumes
              .filter((v) => v.heated)
              .map((v) => (
                <div key={v.volumeId} className="flex justify-between">
                  <span className="truncate">{v.volumeName}</span>
                  <span className="text-slate-200">{v.habitableAreaM2.toFixed(1)} m²</span>
                </div>
              ))}
          </div>
        )}
      </div>

      {/* Orientation de la maison */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-400">
            <Compass className="w-3.5 h-3.5" />
            Orientation sur le terrain
          </div>
          <span className="text-xs font-mono font-bold text-sky-300">
            {Math.round(orientationDeg)}°
          </span>
        </div>

        <input
          type="range"
          min={0}
          max={359}
          step={1}
          value={orientationDeg}
          onChange={(e) => updateOrientation(parseInt(e.target.value, 10))}
          className="w-full"
        />

        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>
            Façade principale :{' '}
            <strong className="text-slate-200">
              {southSector.long} ({Math.round(southAzimuth)}°)
            </strong>
          </span>
          <span className="font-mono text-amber-300">
            Apports solaires : {Math.round(report.annualSolarGainsKWh).toLocaleString('fr-FR')} kWh/an
          </span>
        </div>
      </div>

      {/* Climat & Localisation */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-400">
            <Thermometer className="w-3.5 h-3.5" />
            Climat &amp; Températures
          </div>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-sky-300">
            Zone {scenario.climate.zone} · ΔT = {report.deltaT.toFixed(0)} K
          </span>
        </div>

        <div>
          <label className="block text-[11px] text-slate-400 mb-1">
            Département / Station de référence
          </label>
          <select
            value={scenario.climate.departmentCode}
            onChange={(e) => handleDeptChange(e.target.value)}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
          >
            {FRANCE_DEPARTMENTS.map((d) => (
              <option key={d.code} value={d.code}>
                {d.code} — {d.name} ({d.zone}, Tbase {d.tBaseRef}°C)
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-slate-300">Altitude</span>
            <span className="font-mono text-sky-300">{scenario.climate.altitudeM} m</span>
          </div>
          <input
            type="range"
            min={0}
            max={1400}
            step={50}
            value={scenario.climate.altitudeM}
            onChange={(e) => handleAltitudeChange(parseInt(e.target.value, 10))}
            className="w-full"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">T° base ext (°C)</label>
            <input
              type="number"
              value={scenario.climate.tBase}
              onChange={(e) => {
                const nextTBase = parseFloat(e.target.value);
                if (Number.isNaN(nextTBase)) return;
                updateClimate({
                  tBase: nextTBase,
                  tGroundWinter: getDefaultWinterGroundTemp(
                    scenario.climate.zone,
                    scenario.climate.altitudeM,
                    nextTBase
                  ),
                });
              }}
              className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-sky-300"
            />
          </div>
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">T° consigne (°C)</label>
            <input
              type="number"
              step="0.5"
              value={scenario.climate.tIndoor}
              onChange={(e) => updateClimate({ tIndoor: parseFloat(e.target.value) || 20 })}
              className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-amber-300"
            />
          </div>
          <div>
            <label
              className="block text-[10px] text-slate-400 mb-1"
              title="Température effective du sol sous dalle en période de grand froid (à Tbase), plus basse que la moyenne annuelle"
            >
              T° sol grand froid (°C)
            </label>
            <input
              type="number"
              step="0.5"
              min="0"
              max="18"
              value={effectiveWinterGroundTemp}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!Number.isNaN(v)) {
                  updateClimate({ tGroundWinter: v });
                }
              }}
              className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-emerald-300"
            />
          </div>
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">DJU annuel</label>
            <input
              type="number"
              step="50"
              value={scenario.climate.dju}
              onChange={(e) => updateClimate({ dju: parseInt(e.target.value, 10) || 2300 })}
              className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-200"
            />
          </div>
        </div>
        <div className="text-[10px] text-slate-400">
          À {scenario.climate.tBase}°C dehors, le sol sous la dalle descend typiquement vers{' '}
          <strong className="font-mono text-emerald-300">
            {getDefaultWinterGroundTemp(
              scenario.climate.zone,
              scenario.climate.altitudeM,
              scenario.climate.tBase
            ).toFixed(1)}
            °C
          </strong>{' '}
          (moy. annuelle ~
          {getDefaultGroundTemp(scenario.climate.zone, scenario.climate.altitudeM).toFixed(0)}°C).
        </div>
      </div>

      {/* Ventilation & Étanchéité */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-400">
            <Wind className="w-3.5 h-3.5" />
            Ventilation &amp; Infiltrations
          </div>
          <span className="text-xs font-mono font-bold text-amber-300">
            {Math.round(report.breakdown.ventilation.lossW)} W
          </span>
        </div>

        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Système de ventilation</label>
          <select
            value={scenario.ventilation.type}
            onChange={(e) => {
              const nextType = e.target.value as VentilationType;
              updateVentilation({
                type: nextType,
                inletUsageFactor: getDefaultInletUsageFactor(nextType),
              });
            }}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
          >
            {Object.entries(VENT_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </div>

        {/* Mode de calcul du débit VMC : Auto (volume) ou Somme des entrées d'air fenêtres */}
        {scenario.ventilation.type !== 'vmc_df' && (
          <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-2.5 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300 font-medium">Mode de calcul du débit VMC</span>
              <span className="font-mono text-emerald-300">
                {report.breakdown.ventilation.inletCount} entrées · max{' '}
                {Math.round(report.breakdown.ventilation.inletMaxTotalM3h)} m³/h
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1 bg-slate-900 p-0.5 rounded-md border border-slate-800">
              <button
                onClick={() => updateVentilation({ flowMode: 'auto_volume' })}
                className={`py-1 rounded text-[11px] font-medium transition-colors ${
                  (scenario.ventilation.flowMode ?? 'auto_volume') === 'auto_volume'
                    ? 'bg-sky-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Auto (volume)
              </button>
              <button
                onClick={() => updateVentilation({ flowMode: 'from_inlets' })}
                className={`py-1 rounded text-[11px] font-medium transition-colors ${
                  scenario.ventilation.flowMode === 'from_inlets'
                    ? 'bg-emerald-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Entrées d'air fenêtres
              </button>
            </div>

            {scenario.ventilation.flowMode === 'from_inlets' && (
              <div className="space-y-1.5 pt-1">
                {report.breakdown.ventilation.inletCount === 0 ? (
                  <p className="text-[10px] text-amber-300">
                    Aucune entrée d'air cochée : coche « Entrée d'air VMC » sur tes fenêtres de
                    pièces sèches (séjour, chambres, bureau) dans l'onglet Paroi.
                  </p>
                ) : (
                  <>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-400">
                        Ouverture / modulation moyenne (hiver)
                      </span>
                      <span className="font-mono text-emerald-300">
                        {Math.round(
                          (scenario.ventilation.inletUsageFactor ??
                            getDefaultInletUsageFactor(scenario.ventilation.type)) * 100
                        )}
                        %
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.25}
                      max={1.0}
                      step={0.05}
                      value={
                        scenario.ventilation.inletUsageFactor ??
                        getDefaultInletUsageFactor(scenario.ventilation.type)
                      }
                      onChange={(e) =>
                        updateVentilation({ inletUsageFactor: parseFloat(e.target.value) })
                      }
                      className="w-full"
                    />
                    <div className="text-[10px] text-slate-400">
                      100 % = débit max des mortaises (pire cas) · ~55 % = modulation typique
                      VMC Hygro B par temps froid et sec.
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {scenario.ventilation.type === 'vmc_df' && (
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-300">Rendement échangeur double flux</span>
              <span className="font-mono text-emerald-300">
                {Math.round(scenario.ventilation.heatRecoveryEfficiency * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={0.92}
              step={0.02}
              value={scenario.ventilation.heatRecoveryEfficiency}
              onChange={(e) =>
                updateVentilation({ heatRecoveryEfficiency: parseFloat(e.target.value) })
              }
              className="w-full"
            />
          </div>
        )}

        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Étanchéité à l'air</label>
          <select
            value={scenario.ventilation.airtightness}
            onChange={(e) =>
              updateVentilation({ airtightness: e.target.value as AirtightnessClass })
            }
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
          >
            {Object.entries(AIRTIGHT_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </div>

        <div className="text-[11px] text-slate-400 bg-slate-950/60 rounded-lg px-2.5 py-2 font-mono space-y-1">
          <div className="flex justify-between">
            <span>VMC : {Math.round(report.breakdown.ventilation.airflowM3h)} m³/h</span>
            <span className="text-amber-300">
              {Math.round(report.breakdown.ventilation.vmcLossW)} W
            </span>
          </div>
          <div className="flex justify-between">
            <span>Infilt. : {Math.round(report.breakdown.ventilation.infiltrationM3h)} m³/h</span>
            <span className="text-slate-300">
              {Math.round(report.breakdown.ventilation.infiltrationLossW)} W
            </span>
          </div>
        </div>
      </div>

      {/* Ponts thermiques */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-400">
            <Flame className="w-3.5 h-3.5" />
            Ponts thermiques (ψ·L)
          </div>
          <span className="text-xs font-mono font-bold text-amber-300">
            {Math.round(report.breakdown.thermalBridges.lossW)} W
          </span>
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-slate-300">Forfait sur l'enveloppe</span>
            <span className="font-mono text-sky-300">
              {scenario.thermalBridges.percentOfTransmission}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={25}
            step={1}
            value={scenario.thermalBridges.percentOfTransmission}
            onChange={(e) =>
              updateThermalBridges({
                mode: 'percent',
                percentOfTransmission: parseInt(e.target.value, 10),
              })
            }
            className="w-full"
          />
          <div className="flex gap-1.5 mt-1.5">
            {[
              { lbl: 'ITE soignée (5%)', val: 5 },
              { lbl: 'ITI std (12%)', val: 12 },
              { lbl: 'Ancien (18%)', val: 18 },
            ].map((p) => (
              <button
                key={p.val}
                onClick={() =>
                  updateThermalBridges({ mode: 'percent', percentOfTransmission: p.val })
                }
                className="flex-1 text-[10px] py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300"
              >
                {p.lbl}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Générateur de chauffage : PAC Air-Air ou Chaudière Condensation */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3 space-y-3">
        <div className="flex items-center justify-between">
          <div
            className={`flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider ${
              report.heatingSystemType === 'boiler_condensing'
                ? 'text-orange-400'
                : 'text-emerald-400'
            }`}
          >
            <Gauge className="w-3.5 h-3.5" />
            Solution chauffage
          </div>
          <span
            className={`text-sm font-mono font-bold ${
              report.heatingSystemType === 'boiler_condensing'
                ? 'text-orange-300'
                : 'text-emerald-300'
            }`}
          >
            {report.recommendedPacPowerKW.toFixed(1)} kW
          </span>
        </div>

        {/* Switch PAC Air-Air / Chaudière Condensation */}
        <div className="grid grid-cols-2 gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
          <button
            onClick={() => updateHeatPump({ systemType: 'pac_air_air' })}
            className={`py-1.5 rounded-md text-xs font-semibold transition-colors ${
              report.heatingSystemType !== 'boiler_condensing'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            PAC Air-Air
          </button>
          <button
            onClick={() => updateHeatPump({ systemType: 'boiler_condensing' })}
            className={`py-1.5 rounded-md text-xs font-semibold transition-colors ${
              report.heatingSystemType === 'boiler_condensing'
                ? 'bg-orange-500 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Chaudière Condens.
          </button>
        </div>

        {report.heatingSystemType === 'boiler_condensing' ? (
          <>
            <div className="text-[11px] text-slate-400 bg-slate-950/60 border border-slate-800/80 rounded-lg px-2.5 py-1.5">
              Réf. <strong className="text-orange-300">Saunier Duval ThemaPlus Condens</strong>{' '}
              (micro-accumulée ECS, modulation chauffage)
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-300">Rendement saisonnier (sur PCS)</span>
                <span className="font-mono text-orange-300">
                  {Math.round((scenario.heatPump.boilerEfficiency ?? 0.93) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.82}
                max={0.98}
                step={0.01}
                value={scenario.heatPump.boilerEfficiency ?? 0.93}
                onChange={(e) =>
                  updateHeatPump({ boilerEfficiency: parseFloat(e.target.value) })
                }
                className="w-full"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">
                  Prix kWh gaz (€/kWh PCS)
                </label>
                <input
                  type="number"
                  step="0.005"
                  min="0.04"
                  max="0.5"
                  value={scenario.heatPump.gasPriceEur ?? 0.12}
                  onChange={(e) =>
                    updateHeatPump({ gasPriceEur: parseFloat(e.target.value) || 0.12 })
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-orange-300"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">
                  Coef. sécurité / relance
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={sizingDraft}
                  onChange={(e) => handleSizingInputChange(e.target.value)}
                  onBlur={handleSizingInputBlur}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-200"
                />
              </div>
            </div>

            <label className="flex items-center justify-between text-xs cursor-pointer">
              <span className="text-slate-300">
                Marge ECS micro-accumulée (+{scenario.heatPump.dhwPowerW} W)
              </span>
              <input
                type="checkbox"
                checked={scenario.heatPump.includeDhw}
                onChange={(e) => updateHeatPump({ includeDhw: e.target.checked })}
                className="rounded border-slate-600 bg-slate-950 text-orange-500"
              />
            </label>
          </>
        ) : (
          <>
            <div>
              <div className="flex justify-between items-center text-xs mb-1 gap-2">
                <span className="text-slate-300">Facteur sécurité PAC Air-Air</span>
                <div className="flex items-center gap-1.5">
                  <div className="flex items-center bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5">
                    <span className="text-[10px] font-mono text-slate-400 mr-0.5">×</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label="Facteur de sécurité PAC Air-Air"
                      value={sizingDraft}
                      onChange={(e) => handleSizingInputChange(e.target.value)}
                      onBlur={handleSizingInputBlur}
                      className="w-11 bg-transparent font-mono text-xs text-sky-300 text-right focus:outline-none"
                    />
                  </div>
                  {Math.abs(scenario.heatPump.sizingFactor - 1.2) > 0.005 && (
                    <button
                      type="button"
                      onClick={() => updateHeatPump({ sizingFactor: 1.2 })}
                      title="Appliquer le facteur conseillé ×1,20 (PAC Air-Air sans appoint grand froid)"
                      className="px-1.5 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-[10px] font-mono"
                    >
                      ×1,20
                    </button>
                  )}
                </div>
              </div>
              <input
                type="range"
                min={1.0}
                max={1.4}
                step={0.05}
                value={scenario.heatPump.sizingFactor}
                onChange={(e) => updateHeatPump({ sizingFactor: parseFloat(e.target.value) })}
                className="w-full"
              />
              <div className="text-[10px] text-slate-400 mt-0.5">
                Conseillé ×1,20 en PAC Air-Air (pas d'appoint électrique en cas de grand froid).
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">SCOP annuel estimé</label>
                <input
                  type="number"
                  step="0.1"
                  min="1.5"
                  max="6"
                  value={scenario.heatPump.scop}
                  onChange={(e) => updateHeatPump({ scop: parseFloat(e.target.value) || 3.5 })}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-emerald-300"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">Prix kWh élec (€)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.05"
                  max="1"
                  value={scenario.heatPump.electricityPriceEur}
                  onChange={(e) =>
                    updateHeatPump({ electricityPriceEur: parseFloat(e.target.value) || 0.25 })
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-200"
                />
              </div>
            </div>
          </>
        )}

        {/* Option Climatisation Été (PAC Air-Air réversible) */}
        <div className="pt-2.5 border-t border-slate-800 space-y-2.5">
          <label className="flex items-center justify-between cursor-pointer">
            <div className="flex items-center gap-1.5">
              <Snowflake className="w-3.5 h-3.5 text-cyan-400" />
              <div>
                <div className="text-xs font-semibold text-cyan-200">Activer climatisation</div>
                <div className="text-[10px] text-slate-400">
                  Rafraîchissement été par PAC Air-Air réversible
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={Boolean(scenario.heatPump.coolingEnabled)}
              onChange={(e) => updateHeatPump({ coolingEnabled: e.target.checked })}
              className="w-4 h-4 rounded border-slate-600 bg-slate-950 text-cyan-500"
            />
          </label>

          {scenario.heatPump.coolingEnabled && (
            <div className="bg-cyan-950/20 border border-cyan-500/30 rounded-lg p-2.5 space-y-2.5">
              {/* Base météo été : Normale zone vs Été 2026 Bordeaux-Mérignac vs CSV Infoclimat */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300 font-semibold uppercase tracking-wider">
                    Base météo été
                  </span>
                  <button
                    type="button"
                    onClick={() => csvInputRef.current?.click()}
                    title="Importer un export CSV Infoclimat / Météo-France (colonnes date + tmin/tmax ou temperature)"
                    className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200"
                  >
                    <Upload className="w-3 h-3" />
                    CSV Infoclimat
                  </button>
                  <input
                    ref={csvInputRef}
                    type="file"
                    accept=".csv,.txt,text/csv"
                    onChange={handleImportWeatherCsv}
                    className="hidden"
                  />
                </div>

                <select
                  value={report.cooling.summerProfile}
                  onChange={(e) =>
                    updateHeatPump({
                      summerProfile: e.target.value as SummerWeatherProfile,
                    })
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-cyan-200 focus:outline-none focus:border-cyan-400"
                >
                  <option value="normal_zone">
                    Normale 1991–2020 (Zone {scenario.climate.zone})
                  </option>
                  <option value="bordeaux_2026">
                    Été 2026 caniculaire · Bordeaux-Mérignac (07510)
                  </option>
                  {scenario.heatPump.customSummerDays &&
                    scenario.heatPump.customSummerDays.length > 0 && (
                      <option value="custom_csv">
                        CSV : {scenario.heatPump.customSummerLabel || 'Importé'}
                      </option>
                    )}
                </select>

                {csvError && <div className="text-[10px] text-rose-300">{csvError}</div>}

                <div className="text-[10px] font-mono text-slate-400 bg-slate-950/70 rounded px-2 py-1 flex flex-wrap justify-between gap-1">
                  <span>
                    Pic {report.cooling.tSummerDesignExt.toFixed(1)}°C (max{' '}
                    {report.cooling.recordMaxC.toFixed(1)}°C)
                  </span>
                  <span>
                    {report.cooling.effectiveCoolingDays} j · DJC{' '}
                    {Math.round(report.cooling.effectiveDjc)} K·j
                  </span>
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center text-xs mb-1">
                  <span className="text-slate-300">T° de consigne été</span>
                  <span className="font-mono font-bold text-cyan-300">
                    {report.cooling.tSummerIndoor.toFixed(1)} °C
                  </span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={28}
                  step={0.5}
                  value={report.cooling.tSummerIndoor}
                  onChange={(e) =>
                    updateHeatPump({ tSummerIndoor: parseFloat(e.target.value) })
                  }
                  className="w-full"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">
                    SEER (PAC réversible)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="2.5"
                    max="11"
                    value={scenario.heatPump.seer ?? 6.5}
                    onChange={(e) =>
                      updateHeatPump({ seer: parseFloat(e.target.value) || 6.5 })
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-cyan-300"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">
                    Pic froid (à {report.cooling.tSummerDesignExt}°C)
                  </label>
                  <div className="bg-slate-950/70 border border-slate-800 rounded px-2 py-1 text-xs font-mono text-cyan-200">
                    {report.cooling.recommendedCoolingPowerKW.toFixed(1)} kW froid
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Récapitulatif séparé Hiver vs Été */}
        <div className="text-[11px] font-mono bg-slate-950/60 rounded-lg px-2.5 py-2 text-slate-400 space-y-1">
          <div className="flex justify-between">
            <span>
              Hiver : {Math.round(report.annualFinalEnergyKWh).toLocaleString('fr-FR')}{' '}
              {report.energyUnitLabel}
            </span>
            <strong className="text-amber-300">
              {Math.round(report.annualHeatingCostEur)} €/an
            </strong>
          </div>
          {report.cooling.enabled && (
            <>
              <div className="flex justify-between">
                <span>
                  Été (clim) : {Math.round(report.cooling.annualCoolingElecKWh).toLocaleString('fr-FR')}{' '}
                  kWh élec
                </span>
                <strong className="text-cyan-300">
                  {Math.round(report.cooling.annualCoolingCostEur)} €/an
                </strong>
              </div>
              <div className="flex justify-between pt-1 border-t border-slate-800 text-slate-200">
                <span>Total annuel</span>
                <strong>
                  {Math.round(report.annualCostEur)} €/an · {Math.round(report.annualCo2Kg)} kg CO₂
                </strong>
              </div>
            </>
          )}
          {!report.cooling.enabled && (
            <div className="flex justify-between text-[10px] text-slate-500">
              <span>Émissions chauffage</span>
              <span>{Math.round(report.annualHeatingCo2Kg)} kg CO₂/an</span>
            </div>
          )}
        </div>

        {/* Mini duel des pics : Grand Froid vs Grand Chaud */}
        <div className="text-[10px] font-mono bg-slate-950/70 border border-slate-800 rounded-lg px-2.5 py-2 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-slate-300 font-sans font-semibold text-[11px]">
              Pics extrêmes : Froid vs Chaud
            </span>
            <span
              className={`px-1.5 py-0.5 rounded font-sans text-[10px] font-semibold ${
                report.peaks.sizingDriver === 'winter'
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'bg-cyan-500/20 text-cyan-300'
              }`}
            >
              {report.peaks.sizingDriver === 'winter'
                ? 'Hiver dimensionnant'
                : 'Été dimensionnant'}
            </span>
          </div>
          <div className="flex justify-between text-slate-400">
            <span>
              ❄️ Grand froid ({scenario.climate.tBase}°C) :{' '}
              <strong className="text-amber-300">
                {report.peaks.winterRecommendedKW.toFixed(1)} kW
              </strong>
            </span>
            <span>
              Pic {report.peaks.winterPeakInputKW.toFixed(1)} {report.peaks.winterPeakInputUnit} (
              {Math.round(report.peaks.winterExtremeDayKWh)} kWh/j)
            </span>
          </div>
          <div className="flex justify-between text-slate-400">
            <span>
              ☀️ Canicule ({report.cooling.tSummerDesignExt.toFixed(0)}°C) :{' '}
              <strong className="text-cyan-300">
                {report.peaks.summerRecommendedKW.toFixed(1)} kW
              </strong>
            </span>
            <span>
              Pic {report.peaks.summerPeakElecKW.toFixed(1)} kW élec (
              {Math.round(report.peaks.summerExtremeDayKWh)} kWh/j)
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
