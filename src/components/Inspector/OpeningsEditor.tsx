import React, { useState } from 'react';
import { ChevronDown, ChevronUp, DoorOpen, Plus, Trash2, Wind } from 'lucide-react';
import {
  Opening,
  OpeningResult,
  OpeningType,
  SurfaceCategory,
  SurfaceSlot,
} from '../../types/thermal';
import { FRAMES_DB, GLAZINGS_DB } from '../../engine/materials';
import { useHouseStore } from '../../store/useHouseStore';

interface Props {
  volumeId: string;
  slot: SurfaceSlot;
  category: SurfaceCategory;
  openings: Opening[];
  openingResults: OpeningResult[];
  selectedOpeningId?: string;
}

const OPENING_TYPE_LABELS: Record<OpeningType, string> = {
  window: 'Fenêtre',
  french_door: 'Porte-fenêtre',
  sliding_door: 'Baie coulissante',
  fixed_bay: 'Baie vitrée fixe (haute isolation)',
  door: "Porte d'entrée / pleine",
  roof_window: 'Fenêtre de toit (Velux)',
};

export const OpeningsEditor: React.FC<Props> = ({
  volumeId,
  slot,
  category,
  openings,
  openingResults,
  selectedOpeningId,
}) => {
  const { addOpening, updateOpening, removeOpening, setSelection } = useHouseStore();
  const [expandedId, setExpandedId] = useState<string | null>(selectedOpeningId ?? null);

  React.useEffect(() => {
    if (selectedOpeningId) {
      setExpandedId(selectedOpeningId);
    }
  }, [selectedOpeningId]);

  const handleAdd = () => {
    const isRoof = category === 'roof';
    addOpening(volumeId, slot, {
      name: isRoof
        ? `Fenêtre de toit ${openings.length + 1}`
        : `Fenêtre ${openings.length + 1}`,
      type: isRoof ? 'roof_window' : 'window',
      width: isRoof ? 1.14 : 1.2,
      height: isRoof ? 1.18 : 1.35,
      offsetX: 0,
      sillHeight: isRoof ? 1.5 : 0.95,
      glazingId: 'dv_fe_argon',
      frameId: isRoof ? 'bois_recent' : 'pvc_recent',
      hasShutters: !isRoof,
    });
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
          <DoorOpen className="w-3.5 h-3.5 text-sky-400" />
          Menuiseries ({openings.length})
        </div>
        <button
          onClick={handleAdd}
          className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 transition-colors"
        >
          <Plus className="w-3 h-3" />
          {category === 'roof' ? 'Ajouter Velux' : 'Ajouter fenêtre'}
        </button>
      </div>

      {openings.length === 0 ? (
        <div className="text-xs text-slate-500 bg-slate-900/50 border border-slate-800/80 rounded-lg p-3 text-center">
          Aucune ouverture sur cette paroi.
        </div>
      ) : (
        <div className="space-y-2">
          {openings.map((op) => {
            const res = openingResults.find((r) => r.opening.id === op.id);
            const isOpen = expandedId === op.id;

            return (
              <div
                key={op.id}
                className={`rounded-lg border transition-colors ${
                  selectedOpeningId === op.id
                    ? 'bg-slate-900 border-sky-500/60'
                    : 'bg-slate-900/60 border-slate-800'
                }`}
              >
                <div
                  className="flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-slate-800/40 rounded-lg"
                  onClick={() => {
                    const next = isOpen ? null : op.id;
                    setExpandedId(next);
                    if (next) {
                      setSelection({ kind: 'opening', volumeId, slot, openingId: op.id });
                    }
                  }}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-200 truncate flex items-center gap-1.5">
                      <span className="truncate">{op.name}</span>
                      {op.type !== 'door' && op.hasAirInlet && (op.airInletMaxM3h ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-mono shrink-0">
                          <Wind className="w-2.5 h-2.5" />
                          {op.airInletMaxM3h} m³/h
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {op.width.toFixed(2)} × {op.height.toFixed(2)} m · Uw{' '}
                      {res ? res.uw.toFixed(2) : '—'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-mono font-semibold text-amber-300">
                      {res ? `${Math.round(res.lossW)} W` : '0 W'}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </div>
                </div>

                {isOpen && (
                  <div className="px-3 pb-3 pt-1 border-t border-slate-800/80 space-y-2.5 text-xs">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Nom</label>
                        <input
                          type="text"
                          value={op.name}
                          onChange={(e) =>
                            updateOpening(volumeId, slot, op.id, { name: e.target.value })
                          }
                          className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Type</label>
                        <select
                          value={op.type}
                          onChange={(e) =>
                            updateOpening(volumeId, slot, op.id, {
                              type: e.target.value as OpeningType,
                            })
                          }
                          className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                        >
                          {Object.entries(OPENING_TYPE_LABELS).map(([k, lbl]) => (
                            <option key={k} value={k}>
                              {lbl}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {op.type === 'fixed_bay' && (
                      <div className="text-[10px] text-emerald-300 bg-emerald-950/35 border border-emerald-500/30 rounded px-2 py-1">
                        Châssis fixe sans ouvrant ni chicane : dormant fin (-45 % de cadre) et
                        meilleure étanchéité → Uw amélioré.
                      </div>
                    )}

                    {/* Dimensions */}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-400 mb-0.5">
                          <span>Largeur</span>
                          <span className="font-mono text-slate-200">{op.width.toFixed(2)} m</span>
                        </div>
                        <input
                          type="range"
                          min={0.4}
                          max={5.0}
                          step={0.05}
                          value={op.width}
                          onChange={(e) =>
                            updateOpening(volumeId, slot, op.id, {
                              width: parseFloat(e.target.value),
                            })
                          }
                          className="w-full"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-400 mb-0.5">
                          <span>Hauteur</span>
                          <span className="font-mono text-slate-200">{op.height.toFixed(2)} m</span>
                        </div>
                        <input
                          type="range"
                          min={0.4}
                          max={3.0}
                          step={0.05}
                          value={op.height}
                          onChange={(e) =>
                            updateOpening(volumeId, slot, op.id, {
                              height: parseFloat(e.target.value),
                            })
                          }
                          className="w-full"
                        />
                      </div>
                    </div>

                    {/* Position 3D */}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-400 mb-0.5">
                          <span>Position horiz.</span>
                          <span className="font-mono text-slate-200">
                            {op.offsetX >= 0 ? `+${op.offsetX.toFixed(1)}` : op.offsetX.toFixed(1)} m
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-6}
                          max={6}
                          step={0.1}
                          value={op.offsetX}
                          onChange={(e) =>
                            updateOpening(volumeId, slot, op.id, {
                              offsetX: parseFloat(e.target.value),
                            })
                          }
                          className="w-full"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-400 mb-0.5">
                          <span>{category === 'roof' ? 'Hauteur rampant' : 'Allège (sol)'}</span>
                          <span className="font-mono text-slate-200">
                            {op.sillHeight.toFixed(2)} m
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={6}
                          step={0.05}
                          value={op.sillHeight}
                          onChange={(e) =>
                            updateOpening(volumeId, slot, op.id, {
                              sillHeight: parseFloat(e.target.value),
                            })
                          }
                          className="w-full"
                        />
                      </div>
                    </div>

                    {/* Vitrage & Châssis */}
                    <div className="space-y-2">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          Vitrage / Panneau
                        </label>
                        <select
                          value={op.glazingId}
                          onChange={(e) =>
                            updateOpening(volumeId, slot, op.id, { glazingId: e.target.value })
                          }
                          className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                        >
                          {GLAZINGS_DB.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name} (Ug {g.ug})
                            </option>
                          ))}
                        </select>
                      </div>

                      {op.type !== 'door' && (
                        <div>
                          <label className="block text-[11px] text-slate-400 mb-1">
                            Châssis / Menuiserie
                          </label>
                          <select
                            value={op.frameId}
                            onChange={(e) =>
                              updateOpening(volumeId, slot, op.id, { frameId: e.target.value })
                            }
                            className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                          >
                            {FRAMES_DB.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.name} (Uf {f.uf})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>

                    {/* Entrée d'air VMC (pièce sèche) */}
                    {op.type !== 'door' && (
                      <div className="bg-slate-950/70 border border-slate-800/80 rounded-lg p-2 space-y-2">
                        <label className="flex items-center justify-between cursor-pointer text-slate-200">
                          <span className="flex items-center gap-1.5 text-[11px] font-medium">
                            <Wind className="w-3.5 h-3.5 text-emerald-400" />
                            Entrée d'air VMC (pièce sèche)
                          </span>
                          <input
                            type="checkbox"
                            checked={Boolean(op.hasAirInlet)}
                            onChange={(e) =>
                              updateOpening(volumeId, slot, op.id, {
                                hasAirInlet: e.target.checked,
                                airInletMaxM3h:
                                  e.target.checked && !(op.airInletMaxM3h ?? 0)
                                    ? 30
                                    : op.airInletMaxM3h,
                              })
                            }
                            className="rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-0"
                          />
                        </label>

                        {op.hasAirInlet && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] text-slate-400">
                                Débit max entrée d'air :
                              </span>
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min={5}
                                  max={120}
                                  step={1}
                                  value={op.airInletMaxM3h ?? 30}
                                  onChange={(e) =>
                                    updateOpening(volumeId, slot, op.id, {
                                      airInletMaxM3h: Math.max(
                                        0,
                                        parseInt(e.target.value, 10) || 0
                                      ),
                                    })
                                  }
                                  className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-right text-[11px] font-mono text-emerald-300"
                                />
                                <span className="text-[10px] text-slate-400">m³/h</span>
                              </div>
                            </div>
                            <div className="grid grid-cols-4 gap-1">
                              {[15, 22, 30, 45].map((mod) => (
                                <button
                                  key={mod}
                                  type="button"
                                  onClick={() =>
                                    updateOpening(volumeId, slot, op.id, {
                                      airInletMaxM3h: mod,
                                    })
                                  }
                                  className={`py-0.5 rounded text-[10px] font-mono border transition-colors ${
                                    (op.airInletMaxM3h ?? 30) === mod
                                      ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-bold'
                                      : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                                  }`}
                                >
                                  {mod} m³/h
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Volets + Override Uw + Supprimer */}
                    <div className="flex items-center justify-between pt-1">
                      <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                        <input
                          type="checkbox"
                          checked={op.hasShutters}
                          onChange={(e) =>
                            updateOpening(volumeId, slot, op.id, { hasShutters: e.target.checked })
                          }
                          className="rounded border-slate-600 bg-slate-900 text-sky-500 focus:ring-0"
                        />
                        <span>Volets (réduit Uw)</span>
                      </label>

                      <button
                        onClick={() => removeOpening(volumeId, slot, op.id)}
                        className="flex items-center gap-1 text-rose-400 hover:text-rose-300 text-[11px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Supprimer
                      </button>
                    </div>

                    <div className="flex items-center gap-2 pt-1 border-t border-slate-800/60">
                      <span className="text-[11px] text-slate-400">Uw fabricant (optionnel) :</span>
                      <input
                        type="number"
                        step="0.1"
                        min="0.4"
                        max="6"
                        placeholder={res ? res.uw.toFixed(2) : 'auto'}
                        value={op.uwOverride ?? ''}
                        onChange={(e) => {
                          const val = e.target.value === '' ? null : parseFloat(e.target.value);
                          updateOpening(volumeId, slot, op.id, {
                            uwOverride: Number.isNaN(val as number) ? null : val,
                          });
                        }}
                        className="w-20 bg-slate-950 border border-slate-700 rounded px-2 py-0.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-500"
                      />
                      <span className="text-[10px] text-slate-500">W/(m²·K)</span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
