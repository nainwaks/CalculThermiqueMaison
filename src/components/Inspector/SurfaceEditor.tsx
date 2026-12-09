import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CopyCheck,
  Layers,
  Plus,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import {
  BoundaryType,
  HouseVolume,
  MaterialCategory,
  SurfaceResult,
  SurfaceSlot,
} from '../../types/thermal';
import {
  ASSEMBLY_PRESETS,
  BOUNDARY_PRESETS,
  getMaterialById,
  MATERIAL_CATEGORY_LABELS,
  MATERIALS_DB,
} from '../../engine/materials';
import { getPhaseShiftBadgeClass } from '../../engine/colors';
import { useHouseStore } from '../../store/useHouseStore';
import { OpeningsEditor } from './OpeningsEditor';

interface Props {
  volume: HouseVolume;
  slot: SurfaceSlot;
  surfaceResult: SurfaceResult;
  selectedOpeningId?: string;
}

const CATEGORIES_ORDER: MaterialCategory[] = [
  'insulation_bio',
  'insulation_mineral',
  'insulation_synthetic',
  'structure',
  'lining',
  'roofing',
  'air',
];

export const SurfaceEditor: React.FC<Props> = ({
  volume,
  slot,
  surfaceResult,
  selectedOpeningId,
}) => {
  const {
    customMaterials,
    updateSurfaceBoundary,
    setSurfaceLayers,
    applyLayersToCategory,
    addLayer,
    updateLayer,
    removeLayer,
    moveLayer,
    addCustomMaterial,
  } = useHouseStore();

  const surface = volume.surfaces[slot];
  const allMaterials = [...MATERIALS_DB, ...customMaterials];

  const [showCustomMatForm, setShowCustomMatForm] = useState(false);
  const [customName, setCustomName] = useState('Mon isolant perso');
  const [customLambda, setCustomLambda] = useState(0.036);
  const [customDensity, setCustomDensity] = useState(60);
  const [customCp, setCustomCp] = useState(1800);
  const [copiedFeedback, setCopiedFeedback] = useState(false);

  const presetsForCategory = ASSEMBLY_PRESETS.filter((p) => p.category === surface.category);

  const handleApplyAll = () => {
    applyLayersToCategory(surface.category, surface.layers, true);
    setCopiedFeedback(true);
    setTimeout(() => setCopiedFeedback(false), 1800);
  };

  const handleCreateCustomMaterial = (e: React.FormEvent) => {
    e.preventDefault();
    const id = addCustomMaterial({
      name: customName.trim() || 'Matériau personnalisé',
      category: 'insulation_bio',
      lambda: Math.max(0.01, customLambda),
      density: Math.max(10, customDensity),
      specificHeat: Math.max(200, customCp),
      color: '#a855f7',
      defaultThicknessMm: 100,
    });
    addLayer(volume.id, slot, id, 100);
    setShowCustomMatForm(false);
  };

  const totalThick = Math.max(1, surfaceResult.totalThicknessMm);

  return (
    <div className="space-y-4">
      {/* En-tête de la paroi */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-sky-400 font-semibold">
              {volume.name}
            </div>
            <h3 className="text-base font-bold text-white leading-tight flex items-center gap-2 flex-wrap">
              <span>{surfaceResult.label}</span>
              {surfaceResult.azimuthDeg !== null && (
                <span className="text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 border border-slate-700">
                  {Math.round(surfaceResult.azimuthDeg)}°
                </span>
              )}
            </h3>
            <div className="text-xs text-slate-400 mt-0.5">
              Surface brute{' '}
              <span className="font-mono text-slate-200">
                {surfaceResult.grossAreaM2.toFixed(1)} m²
              </span>
              {surfaceResult.adjacentHeatedAreaM2 > 0 && surface.boundary !== 'open_interior' && (
                <>
                  {' '}
                  · Jonction chauffée{' '}
                  <span className="font-mono text-sky-300">
                    -{surfaceResult.adjacentHeatedAreaM2.toFixed(1)} m²
                  </span>
                </>
              )}
              {surfaceResult.openingsAreaM2 > 0 && (
                <>
                  {' '}
                  · Nette opaque{' '}
                  <span className="font-mono text-slate-200">
                    {surfaceResult.netOpaqueAreaM2.toFixed(1)} m²
                  </span>
                </>
              )}
            </div>
            {surfaceResult.category !== 'floor' && surfaceResult.bFactor > 0 && (
              <div className="text-[11px] text-slate-400 mt-0.5">
                Exposition solaire été :{' '}
                <span
                  className={
                    surfaceResult.summerSolarExposure === 'forte'
                      ? 'text-orange-300 font-semibold'
                      : surfaceResult.summerSolarExposure === 'modérée'
                      ? 'text-amber-200'
                      : 'text-sky-300'
                  }
                >
                  {surfaceResult.summerSolarExposure}
                </span>
              </div>
            )}
          </div>
          <div className="text-right shrink-0">
            <div className="text-lg font-mono font-bold text-amber-300 leading-none">
              {Math.round(surfaceResult.totalLossW)} W
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-0.5">
              {surfaceResult.totalHtWK.toFixed(1)} W/K
            </div>
            {surfaceResult.openings.length > 0 && (
              <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                Mur {Math.round(surfaceResult.opaqueLossW)} W + Menuis.{' '}
                {Math.round(surfaceResult.openingsLossW)} W
              </div>
            )}
          </div>
        </div>

        {/* 4 Mini KPI thermiques */}
        <div className="grid grid-cols-4 gap-1.5 pt-1">
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg px-2 py-1.5">
            <div className="text-[10px] text-slate-400">R total</div>
            <div className="text-xs font-mono font-bold text-sky-300">
              {surfaceResult.rTotal.toFixed(2)}
            </div>
          </div>
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg px-2 py-1.5">
            <div className="text-[10px] text-slate-400">U paroi</div>
            <div className="text-xs font-mono font-bold text-slate-100">
              {surfaceResult.uValue.toFixed(2)}
            </div>
          </div>
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg px-2 py-1.5">
            <div className="text-[10px] text-slate-400">Déphasage</div>
            <div className="text-xs font-mono font-bold text-emerald-300">
              {surfaceResult.phaseShift.phaseShiftHours.toFixed(1)} h
            </div>
          </div>
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg px-2 py-1.5">
            <div className="text-[10px] text-slate-400">Amortiss.</div>
            <div className="text-xs font-mono font-bold text-slate-200">
              {surfaceResult.phaseShift.attenuationPercent.toFixed(0)}%
            </div>
          </div>
        </div>

        {/* Détail confort d'été (déphasage ISO 13786 + SRI / température de surface) */}
        <div className="pt-1 border-t border-slate-800/70 space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <div className="flex items-center gap-1.5 text-slate-400">
              <Sun className="w-3.5 h-3.5 text-amber-400" />
              <span>Confort d'été (ISO 13786 + SRI)</span>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold uppercase ${getPhaseShiftBadgeClass(
                surfaceResult.summerSurface.comfortRating
              )}`}
            >
              {surfaceResult.summerSurface.comfortRating} · ×
              {surfaceResult.phaseShift.dampingFactor.toFixed(1)}
            </span>
          </div>

          {surface.category !== 'floor' && surfaceResult.bFactor > 0 && (
            <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono bg-slate-950/60 border border-slate-800/80 rounded-lg px-2 py-1.5">
              <div>
                <div className="text-slate-500">SRI / α</div>
                <div className="text-slate-200 font-semibold">
                  {surfaceResult.summerSurface.sri != null
                    ? `SRI ${surfaceResult.summerSurface.sri}`
                    : `α ${surfaceResult.summerSurface.solarAbsorptance.toFixed(2)}`}
                </div>
              </div>
              <div>
                <div className="text-slate-500">T° surf. soleil</div>
                <div
                  className={`font-semibold ${
                    surfaceResult.summerSurface.peakSurfaceTempC >= 60
                      ? 'text-rose-400'
                      : surfaceResult.summerSurface.peakSurfaceTempC >= 48
                      ? 'text-amber-300'
                      : 'text-sky-300'
                  }`}
                >
                  {surfaceResult.summerSurface.peakSurfaceTempC.toFixed(0)} °C
                </div>
              </div>
              <div className="text-right">
                <div className="text-slate-500">Flux été</div>
                <div className="text-amber-300 font-semibold">
                  {surfaceResult.summerSurface.peakHeatFluxWM2.toFixed(1)} W/m²
                  <span className="text-slate-500 font-normal">
                    {' '}
                    ({Math.round(surfaceResult.summerSurface.peakHeatGainW)} W)
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Exposition / Mitoyenneté */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
            Exposition &amp; Mitoyenneté
          </label>
          {surface.category === 'wall' && (
            <button
              onClick={() =>
                updateSurfaceBoundary(
                  volume.id,
                  slot,
                  surface.boundary === 'open_interior' ? 'exterior' : 'open_interior'
                )
              }
              className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                surface.boundary === 'open_interior'
                  ? 'bg-sky-500/20 text-sky-300 border-sky-500/40 hover:bg-sky-500/30'
                  : 'bg-rose-500/10 text-rose-300 border-rose-500/30 hover:bg-rose-500/20'
              }`}
            >
              {surface.boundary === 'open_interior'
                ? '+ Remettre ce mur'
                : 'Enlever ce mur (ouvert)'}
            </button>
          )}
        </div>
        <select
          value={surface.boundary}
          onChange={(e) =>
            updateSurfaceBoundary(volume.id, slot, e.target.value as BoundaryType)
          }
          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
        >
          {Object.values(BOUNDARY_PRESETS).map((bp) => (
            <option key={bp.id} value={bp.id}>
              {bp.label} {bp.id !== 'custom' ? `(b = ${bp.b.toFixed(2)})` : ''}
            </option>
          ))}
        </select>

        {surface.boundary === 'custom' ? (
          <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-2">
            <div className="flex justify-between text-[11px] text-slate-300 mb-1">
              <span>Coefficient de réduction b</span>
              <span className="font-mono text-sky-300">{surface.customB.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={surface.customB}
              onChange={(e) =>
                updateSurfaceBoundary(volume.id, slot, 'custom', parseFloat(e.target.value))
              }
              className="w-full"
            />
          </div>
        ) : (
          <p className="text-[11px] text-slate-400">
            {BOUNDARY_PRESETS[surface.boundary].description}
          </p>
        )}

        {surfaceResult.groundNote && (
          <div className="text-[11px] font-mono bg-emerald-950/40 border border-emerald-500/30 text-emerald-200 rounded-lg px-2.5 py-1.5">
            {surfaceResult.groundNote}
          </div>
        )}
      </div>

      {surface.boundary === 'open_interior' ? (
        <div className="bg-sky-950/30 border border-sky-500/30 rounded-xl p-4 text-center space-y-2">
          <div className="text-sm font-semibold text-sky-200">
            Aucun mur sur cette face (ouverture intérieure)
          </div>
          <p className="text-xs text-slate-400">
            Cette face est ouverte sur un autre volume chauffé : elle est masquée en 3D et ne
            génère aucune déperdition thermique (0 W).
          </p>
        </div>
      ) : (
        <>

      {/* Coupe schématique visuelle */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>Intérieur ({surfaceResult.rsi} m²·K/W)</span>
          <span className="font-mono text-slate-300">
            Épaisseur : {Math.round(surfaceResult.totalThicknessMm)} mm
          </span>
          <span>Extérieur ({surfaceResult.rse})</span>
        </div>
        <div className="h-9 rounded-lg overflow-hidden border border-slate-700 flex bg-slate-950">
          {surface.layers.map((layer) => {
            const mat = getMaterialById(layer.materialId, customMaterials);
            const pct = Math.max(6, (layer.thicknessMm / totalThick) * 100);
            return (
              <div
                key={layer.id}
                style={{ width: `${pct}%`, backgroundColor: mat.color }}
                title={`${mat.name} — ${layer.thicknessMm} mm`}
                className="h-full border-r border-slate-950/50 last:border-r-0 flex items-center justify-center overflow-hidden"
              >
                {pct >= 14 && (
                  <span className="text-[10px] font-mono font-bold text-slate-950/85 bg-white/40 px-1 rounded">
                    {layer.thicknessMm}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Préréglage rapide + Appliquer à toutes les parois */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
            <Layers className="w-3.5 h-3.5 text-sky-400" />
            Composition ({surface.layers.length} couches)
          </div>
          <button
            onClick={handleApplyAll}
            title="Copier ces couches sur toutes les parois de même type (hors murs mitoyens)"
            className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
          >
            <CopyCheck className="w-3 h-3 text-emerald-400" />
            {copiedFeedback
              ? 'Appliqué !'
              : surface.category === 'wall'
              ? 'Tous les murs'
              : surface.category === 'roof'
              ? 'Tous les toits'
              : 'Tous les sols'}
          </button>
        </div>

        <select
          value=""
          onChange={(e) => {
            const preset = presetsForCategory.find((p) => p.id === e.target.value);
            if (preset) {
              setSurfaceLayers(
                volume.id,
                slot,
                preset.layers.map((l, i) => ({ ...l, id: `pre_${i}_${Date.now()}` }))
              );
            }
          }}
          className="w-full bg-slate-900 border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-sky-300 focus:outline-none focus:border-sky-500"
        >
          <option value="">✨ Charger une composition type…</option>
          {presetsForCategory.map((p) => (
            <option key={p.id} value={p.id} className="text-slate-100">
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {/* Liste éditable des couches (Intérieur -> Extérieur) */}
      <div className="space-y-2">
        {surface.layers.map((layer, index) => {
          const layerRes = surfaceResult.layers.find((lr) => lr.layerId === layer.id);
          const mat = getMaterialById(layer.materialId, customMaterials);
          const hasFraming = Boolean(layer.framingMaterialId && (layer.framingFraction ?? 0) > 0);

          return (
            <div
              key={layer.id}
              className="bg-slate-900/70 border border-slate-800 rounded-lg p-2.5 space-y-2"
            >
              <div className="flex items-center gap-1.5">
                <span
                  className="w-2.5 h-6 rounded-sm shrink-0 border border-white/20"
                  style={{ backgroundColor: mat.color }}
                />
                <select
                  value={layer.materialId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const nextMat = getMaterialById(nextId, customMaterials);
                    updateLayer(volume.id, slot, layer.id, {
                      materialId: nextId,
                      ...(nextMat.defaultThicknessMm <= 5 || nextMat.category === 'roofing'
                        ? { thicknessMm: nextMat.defaultThicknessMm }
                        : {}),
                    });
                  }}
                  className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  {CATEGORIES_ORDER.map((cat) => {
                    const items = allMaterials.filter((m) => m.category === cat);
                    if (items.length === 0) return null;
                    return (
                      <optgroup key={cat} label={MATERIAL_CATEGORY_LABELS[cat]}>
                        {items.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} (λ={m.lambda})
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>

                <div className="flex items-center shrink-0">
                  <button
                    disabled={index === 0}
                    onClick={() => moveLayer(volume.id, slot, layer.id, -1)}
                    title="Monter vers l'intérieur"
                    className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    disabled={index === surface.layers.length - 1}
                    onClick={() => moveLayer(volume.id, slot, layer.id, 1)}
                    title="Descendre vers l'extérieur"
                    className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    disabled={surface.layers.length <= 1}
                    onClick={() => removeLayer(volume.id, slot, layer.id)}
                    title="Supprimer cette couche"
                    className="p-1 text-rose-400/80 hover:text-rose-300 disabled:opacity-25"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Slider épaisseur en direct */}
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={layer.thicknessMm < 5 ? 0.5 : 5}
                  max={layer.thicknessMm < 5 ? 20 : 500}
                  step={layer.thicknessMm < 5 ? 0.1 : 5}
                  value={layer.thicknessMm}
                  onChange={(e) =>
                    updateLayer(volume.id, slot, layer.id, {
                      thicknessMm: parseFloat(e.target.value),
                    })
                  }
                  className="flex-1"
                />
                <div className="flex items-center gap-1 shrink-0">
                  <input
                    type="number"
                    min={0.5}
                    max={1000}
                    step="any"
                    value={layer.thicknessMm}
                    onChange={(e) =>
                      updateLayer(volume.id, slot, layer.id, {
                        thicknessMm: Math.max(0.5, parseFloat(e.target.value) || 0.5),
                      })
                    }
                    className="w-14 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                  <span className="text-[11px] text-slate-400">mm</span>
                </div>
              </div>

              {/* Propriétés physiques + Option ossature bois */}
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="font-mono">
                  R = <strong className="text-sky-300">{layerRes?.rValue.toFixed(2)}</strong> · ρ=
                  {mat.density} kg/m³
                </span>
                <label className="flex items-center gap-1.5 cursor-pointer hover:text-slate-200">
                  <input
                    type="checkbox"
                    checked={hasFraming}
                    onChange={(e) =>
                      updateLayer(volume.id, slot, layer.id, {
                        framingMaterialId: e.target.checked ? 'bois_resineux' : undefined,
                        framingFraction: e.target.checked ? 0.1 : 0,
                      })
                    }
                    className="rounded border-slate-600 bg-slate-950 text-sky-500"
                  />
                  <span>Entre chevrons/ossature</span>
                </label>
              </div>

              {hasFraming && (
                <div className="flex items-center gap-2 pt-1 border-t border-slate-800/70 text-[11px]">
                  <span className="text-slate-400">Part bois :</span>
                  <input
                    type="range"
                    min={0.04}
                    max={0.25}
                    step={0.01}
                    value={layer.framingFraction ?? 0.1}
                    onChange={(e) =>
                      updateLayer(volume.id, slot, layer.id, {
                        framingFraction: parseFloat(e.target.value),
                      })
                    }
                    className="flex-1"
                  />
                  <span className="font-mono text-amber-300 w-9 text-right">
                    {Math.round((layer.framingFraction ?? 0.1) * 100)}%
                  </span>
                </div>
              )}
            </div>
          );
        })}

        {/* Boutons Ajouter couche / Matériau personnalisé */}
        <div className="flex gap-2">
          <button
            onClick={() => addLayer(volume.id, slot, 'laine_bois_semi_rigide', 120)}
            className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Ajouter une couche
          </button>
          <button
            onClick={() => setShowCustomMatForm((v) => !v)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-purple-400" />
            Perso
          </button>
        </div>

        {showCustomMatForm && (
          <form
            onSubmit={handleCreateCustomMaterial}
            className="bg-slate-900 border border-purple-500/40 rounded-lg p-3 space-y-2 text-xs"
          >
            <div className="font-semibold text-purple-300">Nouveau matériau personnalisé</div>
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Nom du matériau"
              className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-100"
            />
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] text-slate-400">λ (W/m·K)</label>
                <input
                  type="number"
                  step="0.001"
                  value={customLambda}
                  onChange={(e) => setCustomLambda(parseFloat(e.target.value) || 0.04)}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400">ρ (kg/m³)</label>
                <input
                  type="number"
                  step="5"
                  value={customDensity}
                  onChange={(e) => setCustomDensity(parseFloat(e.target.value) || 50)}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400">cp (J/kg·K)</label>
                <input
                  type="number"
                  step="50"
                  value={customCp}
                  onChange={(e) => setCustomCp(parseFloat(e.target.value) || 1500)}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCustomMatForm(false)}
                className="px-2 py-1 text-slate-400 hover:text-white"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-3 py-1 rounded bg-purple-500 text-slate-950 font-semibold hover:bg-purple-400"
              >
                Créer &amp; ajouter
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Ouvertures (si mur ou pan de toit aménagé) */}
      {(surface.category === 'wall' ||
        (surface.category === 'roof' &&
          volume.roof.atticType === 'heated' &&
          volume.roof.type !== 'flat')) && (
        <div className="pt-2 border-t border-slate-800">
          <OpeningsEditor
            volumeId={volume.id}
            slot={slot}
            category={surface.category}
            openings={surface.openings}
            openingResults={surfaceResult.openings}
            selectedOpeningId={selectedOpeningId}
          />
        </div>
      )}
        </>
      )}
    </div>
  );
};
