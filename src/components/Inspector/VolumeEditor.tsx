import React from 'react';
import { Box, Compass, Link2, RotateCcw, Trash2, Unlink } from 'lucide-react';
import {
  AnchorAlign,
  AnchorSide,
  AtticType,
  HouseVolume,
  RidgeAxis,
  RoofType,
  VolumeResult,
} from '../../types/thermal';
import { computeVolumeGeometry, getCompassSector } from '../../engine/geometry';
import { useHouseStore } from '../../store/useHouseStore';

interface Props {
  volume: HouseVolume;
  allVolumes: HouseVolume[];
  volumeResult?: VolumeResult;
  canDelete: boolean;
}

const ROOF_TYPE_LABELS: Record<RoofType, string> = {
  gable: 'Toit 2 pans (pignons)',
  hip: 'Toit 4 pans (croupe)',
  shed: 'Mono-pente',
  flat: 'Toit plat / Terrasse',
};

const SIDE_LABELS: Record<AnchorSide, string> = {
  south: 'Au Sud de',
  north: 'Au Nord de',
  east: "À l'Est de",
  west: "À l'Ouest de",
};

export const VolumeEditor: React.FC<Props> = ({
  volume,
  allVolumes,
  volumeResult,
  canDelete,
}) => {
  const {
    scenarios,
    activeScenarioId,
    updateVolume,
    setVolumeAnchor,
    updateVolumeRoof,
    deleteVolume,
    setSelection,
    updateOrientation,
  } = useHouseStore();

  const activeScenario = scenarios.find((s) => s.id === activeScenarioId) ?? scenarios[0];
  const orientationDeg = activeScenario?.orientationDeg ?? 0;
  const southAzimuth = (180 + orientationDeg) % 360;
  const southSector = getCompassSector(southAzimuth);

  const otherVolumes = allVolumes.filter((v) => v.id !== volume.id);
  const currentAnchor = volume.anchor ?? null;
  const defaultTargetId = currentAnchor?.targetVolumeId ?? otherVolumes[0]?.id ?? '';
  const geomSummary = computeVolumeGeometry(volume);
  const effectiveCeilingH = geomSummary.effectiveCeilingHeightM;
  const levels = Math.max(1, volume.dimensions.floorsCount);
  const suggestedStairwellH =
    levels >= 2
      ? Math.round(
          Math.min(
            volume.dimensions.wallHeight + geomSummary.ridgeHeight,
            levels * effectiveCeilingH + (levels - 1) * 0.25
          ) * 100
        ) / 100
      : Math.round(Math.max(effectiveCeilingH, volume.dimensions.wallHeight) * 100) / 100;

  const alignOptionsForSide = (side: AnchorSide): Array<{ id: AnchorAlign; label: string }> =>
    side === 'south' || side === 'north'
      ? [
          { id: 'west', label: 'Mur Ouest continu' },
          { id: 'east', label: 'Mur Est continu' },
          { id: 'center', label: 'Centré' },
        ]
      : [
          { id: 'north', label: 'Mur Nord continu' },
          { id: 'south', label: 'Mur Sud continu' },
          { id: 'center', label: 'Centré' },
        ];

  return (
    <div className="space-y-4">
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sky-400">
            <Box className="w-4 h-4" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Géométrie du volume
            </span>
          </div>
          {canDelete && (
            <button
              onClick={() => deleteVolume(volume.id)}
              className="flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Supprimer
            </button>
          )}
        </div>

        <input
          type="text"
          value={volume.name}
          onChange={(e) => updateVolume(volume.id, { name: e.target.value })}
          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-white focus:outline-none focus:border-sky-500"
        />

        <label className="flex items-center justify-between bg-slate-950/70 border border-slate-800 rounded-lg px-2.5 py-2 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-slate-200">Volume chauffé</div>
            <div className="text-[11px] text-slate-400">
              Décochez pour un garage ou une annexe non chauffée
            </div>
          </div>
          <input
            type="checkbox"
            checked={volume.heated}
            onChange={(e) => updateVolume(volume.id, { heated: e.target.checked })}
            className="w-4 h-4 rounded border-slate-600 bg-slate-900 text-sky-500"
          />
        </label>

        {volumeResult && volume.heated && (
          <div className="grid grid-cols-3 gap-1.5 pt-1">
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg px-2 py-1.5">
              <div className="text-[10px] text-slate-400">Emprise sol</div>
              <div className="text-xs font-mono font-bold text-slate-200">
                {volumeResult.footprintM2.toFixed(1)} m²
              </div>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg px-2 py-1.5">
              <div className="text-[10px] text-slate-400">Surf. hab.</div>
              <div className="text-xs font-mono font-bold text-sky-300">
                {volumeResult.habitableAreaM2.toFixed(0)} m²
              </div>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg px-2 py-1.5">
              <div className="text-[10px] text-slate-400">Volume</div>
              <div className="text-xs font-mono font-bold text-slate-200">
                {volumeResult.heatedVolumeM3.toFixed(0)} m³
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Dimensions principales */}
      <div className="space-y-3 bg-slate-900/50 border border-slate-800/80 rounded-xl p-3">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Dimensions (m)
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-slate-300">Longueur Est–Ouest (X)</span>
            <span className="font-mono text-sky-300">{volume.dimensions.length.toFixed(1)} m</span>
          </div>
          <input
            type="range"
            min={2.5}
            max={25}
            step={0.1}
            value={volume.dimensions.length}
            onChange={(e) =>
              updateVolume(volume.id, {
                dimensions: { ...volume.dimensions, length: parseFloat(e.target.value) },
              })
            }
            className="w-full"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-slate-300">Largeur Nord–Sud (Z)</span>
            <span className="font-mono text-sky-300">{volume.dimensions.width.toFixed(1)} m</span>
          </div>
          <input
            type="range"
            min={2.5}
            max={20}
            step={0.1}
            value={volume.dimensions.width}
            onChange={(e) =>
              updateVolume(volume.id, {
                dimensions: { ...volume.dimensions, width: parseFloat(e.target.value) },
              })
            }
            className="w-full"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-slate-300">Hauteur murs (sablière)</span>
            <span className="font-mono text-sky-300">
              {volume.dimensions.wallHeight.toFixed(2)} m
            </span>
          </div>
          <input
            type="range"
            min={2.0}
            max={9.5}
            step={0.1}
            value={volume.dimensions.wallHeight}
            onChange={(e) =>
              updateVolume(volume.id, {
                dimensions: { ...volume.dimensions, wallHeight: parseFloat(e.target.value) },
              })
            }
            className="w-full"
          />
        </div>

        <div className="flex items-center justify-between pt-1">
          <span className="text-xs text-slate-300">Niveaux sous sablière</span>
          <div className="flex gap-1">
            {[1, 2, 3].map((n) => (
              <button
                key={n}
                onClick={() =>
                  updateVolume(volume.id, {
                    dimensions: { ...volume.dimensions, floorsCount: n },
                  })
                }
                className={`px-2.5 py-1 rounded text-xs font-mono font-semibold border transition-colors ${
                  volume.dimensions.floorsCount === n
                    ? 'bg-sky-500 text-slate-950 border-sky-400'
                    : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-slate-500'
                }`}
              >
                {n === 1 ? 'RDC' : `R+${n - 1}`}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Volume d'air chauffé : Surface intérieure recalée, HSP & Cage d'escalier toute hauteur */}
      {volume.heated && (
        <div className="space-y-3 bg-slate-900/50 border border-slate-800/80 rounded-xl p-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Surface intérieure &amp; Volume d'air
            </div>
            <span className="text-xs font-mono font-bold text-sky-300">
              {geomSummary.heatedVolumeM3.toFixed(0)} m³
            </span>
          </div>

          {/* Recalage surface intérieure chauffée de ce volume uniquement */}
          <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-slate-200">
                  Surface intérieure ({volume.name})
                </div>
                <div className="text-[10px] text-slate-400">
                  Ce volume seul (hors murs/cloisons) · Auto :{' '}
                  <span className="font-mono">{geomSummary.autoHabitableAreaM2.toFixed(1)} m²</span>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <input
                  type="number"
                  min={1}
                  max={1000}
                  step={0.5}
                  placeholder={geomSummary.autoHabitableAreaM2.toFixed(1)}
                  value={volume.dimensions.habitableAreaOverrideM2 ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === '') {
                      updateVolume(volume.id, {
                        dimensions: { ...volume.dimensions, habitableAreaOverrideM2: null },
                      });
                      return;
                    }
                    const val = parseFloat(raw);
                    if (!Number.isNaN(val) && val > 0) {
                      updateVolume(volume.id, {
                        dimensions: { ...volume.dimensions, habitableAreaOverrideM2: val },
                      });
                    }
                  }}
                  className="w-20 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-xs text-emerald-300 focus:outline-none focus:border-sky-500"
                />
                <span className="text-[11px] text-slate-400">m²</span>
                {volume.dimensions.habitableAreaOverrideM2 != null && (
                  <button
                    onClick={() =>
                      updateVolume(volume.id, {
                        dimensions: { ...volume.dimensions, habitableAreaOverrideM2: null },
                      })
                    }
                    title="Revenir au calcul automatique"
                    className="p-0.5 text-slate-400 hover:text-white"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Hauteur moyenne des plafonds */}
          <div>
            <div className="flex justify-between items-center text-xs mb-1">
              <span className="text-slate-300">Hauteur moyenne des plafonds</span>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={1.8}
                  max={5.0}
                  step={0.05}
                  value={Number(effectiveCeilingH.toFixed(2))}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (!Number.isNaN(val) && val >= 1.5 && val <= 8) {
                      updateVolume(volume.id, {
                        dimensions: { ...volume.dimensions, ceilingHeight: val },
                      });
                    }
                  }}
                  className="w-16 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-xs text-sky-300"
                />
                <span className="text-[11px] text-slate-400">m</span>
              </div>
            </div>
            <input
              type="range"
              min={2.0}
              max={4.2}
              step={0.05}
              value={Math.min(4.2, Math.max(2.0, effectiveCeilingH))}
              onChange={(e) =>
                updateVolume(volume.id, {
                  dimensions: {
                    ...volume.dimensions,
                    ceilingHeight: parseFloat(e.target.value),
                  },
                })
              }
              className="w-full"
            />
          </div>

          {/* Cage d'escalier toute hauteur */}
          <div className="pt-2 border-t border-slate-800/70 space-y-2.5">
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <div className="text-xs font-medium text-slate-200">
                  Cage d'escalier « toute hauteur »
                </div>
                <div className="text-[10px] text-slate-400">
                  Trémie / vide ouvert sur toute la hauteur intérieure
                </div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(volume.dimensions.hasFullHeightStairwell)}
                onChange={(e) => {
                  const checked = e.target.checked;
                  updateVolume(volume.id, {
                    dimensions: {
                      ...volume.dimensions,
                      hasFullHeightStairwell: checked,
                      stairwellAreaM2:
                        checked && !(volume.dimensions.stairwellAreaM2 ?? 0)
                          ? Math.min(6, Math.round(geomSummary.footprintM2 * 0.15 * 10) / 10)
                          : volume.dimensions.stairwellAreaM2,
                      stairwellHeightM:
                        checked && !(volume.dimensions.stairwellHeightM ?? 0)
                          ? suggestedStairwellH
                          : volume.dimensions.stairwellHeightM,
                    },
                  });
                }}
                className="w-4 h-4 rounded border-slate-600 bg-slate-900 text-sky-500"
              />
            </label>

            {volume.dimensions.hasFullHeightStairwell && (
              <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5 space-y-2.5">
                <div>
                  <div className="flex justify-between items-center text-[11px] mb-1">
                    <span className="text-slate-300">Emprise au sol de la cage</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={0}
                        max={Math.round(geomSummary.footprintM2)}
                        step={0.5}
                        value={volume.dimensions.stairwellAreaM2 ?? 0}
                        onChange={(e) =>
                          updateVolume(volume.id, {
                            dimensions: {
                              ...volume.dimensions,
                              stairwellAreaM2: Math.max(
                                0,
                                Math.min(geomSummary.footprintM2, parseFloat(e.target.value) || 0)
                              ),
                            },
                          })
                        }
                        className="w-16 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-[11px] text-sky-300"
                      />
                      <span className="text-[10px] text-slate-400">m²</span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(15, Math.min(40, Math.round(geomSummary.footprintM2 * 0.5)))}
                    step={0.5}
                    value={volume.dimensions.stairwellAreaM2 ?? 0}
                    onChange={(e) =>
                      updateVolume(volume.id, {
                        dimensions: {
                          ...volume.dimensions,
                          stairwellAreaM2: parseFloat(e.target.value),
                        },
                      })
                    }
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between items-center text-[11px] mb-1">
                    <span className="text-slate-300">Hauteur libre toute hauteur</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={2.0}
                        max={12.0}
                        step={0.1}
                        value={Number(
                          (volume.dimensions.stairwellHeightM ?? suggestedStairwellH).toFixed(2)
                        )}
                        onChange={(e) =>
                          updateVolume(volume.id, {
                            dimensions: {
                              ...volume.dimensions,
                              stairwellHeightM: Math.max(
                                effectiveCeilingH,
                                parseFloat(e.target.value) || suggestedStairwellH
                              ),
                            },
                          })
                        }
                        className="w-16 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-[11px] text-sky-300"
                      />
                      <span className="text-[10px] text-slate-400">m</span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={effectiveCeilingH}
                    max={Math.max(8, Math.ceil(volume.dimensions.wallHeight + geomSummary.ridgeHeight + 1))}
                    step={0.05}
                    value={volume.dimensions.stairwellHeightM ?? suggestedStairwellH}
                    onChange={(e) =>
                      updateVolume(volume.id, {
                        dimensions: {
                          ...volume.dimensions,
                          stairwellHeightM: parseFloat(e.target.value),
                        },
                      })
                    }
                    className="w-full"
                  />
                </div>

                <div className="text-[10px] font-mono text-slate-400 space-y-0.5 pt-1.5 border-t border-slate-800/70">
                  <div className="flex justify-between">
                    <span>
                      Hors cage (
                      {Math.max(
                        0,
                        geomSummary.habitableAreaM2 - (volume.dimensions.stairwellAreaM2 ?? 0)
                      ).toFixed(1)}{' '}
                      m² × {effectiveCeilingH.toFixed(2)} m) :
                    </span>
                    <span className="text-slate-200">
                      {Math.round(geomSummary.heatedVolumeM3 - geomSummary.stairwellVolumeM3)} m³
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>
                      Cage toute hauteur ({(volume.dimensions.stairwellAreaM2 ?? 0).toFixed(1)} m² ×{' '}
                      {(volume.dimensions.stairwellHeightM ?? suggestedStairwellH).toFixed(2)} m) :
                    </span>
                    <span className="text-sky-300">
                      +{geomSummary.stairwellVolumeM3.toFixed(1)} m³
                    </span>
                  </div>
                  <div className="text-[9px] text-slate-500 pt-0.5">
                    L'emprise au sol de la cage (incluse 1× dans la surface intérieure) est comptée
                    en toute hauteur sans double comptage.
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Toiture */}
      <div className="space-y-3 bg-slate-900/50 border border-slate-800/80 rounded-xl p-3">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Toiture &amp; Combles
        </div>

        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Forme de toiture</label>
          <select
            value={volume.roof.type}
            onChange={(e) => {
              const nextType = e.target.value as RoofType;
              updateVolumeRoof(volume.id, {
                type: nextType,
                pitchDeg: nextType === 'flat' ? 0 : Math.max(15, volume.roof.pitchDeg || 35),
              });
            }}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
          >
            {Object.entries(ROOF_TYPE_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </div>

        {volume.roof.type !== 'flat' && (
          <>
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-300">Pente de toiture</span>
                <span className="font-mono text-sky-300">{volume.roof.pitchDeg}°</span>
              </div>
              <input
                type="range"
                min={8}
                max={55}
                step={1}
                value={volume.roof.pitchDeg}
                onChange={(e) =>
                  updateVolumeRoof(volume.id, { pitchDeg: parseInt(e.target.value, 10) })
                }
                className="w-full"
              />
            </div>

            {(volume.roof.type === 'gable' || volume.roof.type === 'shed') && (
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300">Orientation faîtage</span>
                <div className="flex gap-1">
                  {(
                    [
                      ['x', 'Est–Ouest'],
                      ['z', 'Nord–Sud'],
                    ] as Array<[RidgeAxis, string]>
                  ).map(([axis, lbl]) => (
                    <button
                      key={axis}
                      onClick={() => updateVolumeRoof(volume.id, { ridgeAxis: axis })}
                      className={`px-2 py-1 rounded text-xs font-medium border ${
                        volume.roof.ridgeAxis === axis
                          ? 'bg-sky-500 text-slate-950 border-sky-400'
                          : 'bg-slate-950 text-slate-300 border-slate-700'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-300">Type de combles</span>
              <div className="flex gap-1">
                {(
                  [
                    ['heated', 'Aménagés'],
                    ['unheated', 'Perdus'],
                  ] as Array<[AtticType, string]>
                ).map(([at, lbl]) => (
                  <button
                    key={at}
                    onClick={() => updateVolumeRoof(volume.id, { atticType: at })}
                    className={`px-2 py-1 rounded text-xs font-medium border ${
                      volume.roof.atticType === at
                        ? 'bg-sky-500 text-slate-950 border-sky-400'
                        : 'bg-slate-950 text-slate-300 border-slate-700'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Positionnement 3D & Alignement continu */}
      <div className="space-y-3 bg-slate-900/50 border border-slate-800/80 rounded-xl p-3">
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Positionnement &amp; Continuité
          </div>
          {currentAnchor && (
            <button
              onClick={() => setVolumeAnchor(volume.id, null)}
              className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white"
              title="Libérer le positionnement manuel"
            >
              <Unlink className="w-3 h-3" />
              Libérer
            </button>
          )}
        </div>

        {/* Ancrage automatique sur un autre volume */}
        {otherVolumes.length > 0 && (
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1.5 font-semibold text-sky-300">
                <Link2 className="w-3.5 h-3.5" />
                Accoler &amp; maintenir aligné
              </span>
              {currentAnchor && (
                <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/40 text-[10px]">
                  Actif
                </span>
              )}
            </div>

            {/* Raccourcis 1-clic */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() =>
                  setVolumeAnchor(volume.id, {
                    targetVolumeId: defaultTargetId,
                    side: 'south',
                    align: 'west',
                  })
                }
                className={`px-2 py-1.5 rounded text-[11px] font-medium border transition-colors ${
                  currentAnchor?.side === 'south' && currentAnchor?.align === 'west'
                    ? 'bg-sky-500 text-slate-950 border-sky-400 font-semibold'
                    : 'bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-700'
                }`}
              >
                Sud · Mur Ouest continu
              </button>
              <button
                onClick={() =>
                  setVolumeAnchor(volume.id, {
                    targetVolumeId: defaultTargetId,
                    side: 'south',
                    align: 'east',
                  })
                }
                className={`px-2 py-1.5 rounded text-[11px] font-medium border transition-colors ${
                  currentAnchor?.side === 'south' && currentAnchor?.align === 'east'
                    ? 'bg-sky-500 text-slate-950 border-sky-400 font-semibold'
                    : 'bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-700'
                }`}
              >
                Sud · Mur Est continu
              </button>
            </div>

            {/* Configuration fine de l'ancrage */}
            <div className="grid grid-cols-3 gap-1.5 pt-0.5">
              <select
                value={currentAnchor?.side ?? 'south'}
                onChange={(e) => {
                  const nextSide = e.target.value as AnchorSide;
                  const nextAlign: AnchorAlign =
                    nextSide === 'south' || nextSide === 'north' ? 'west' : 'north';
                  setVolumeAnchor(volume.id, {
                    targetVolumeId: defaultTargetId,
                    side: nextSide,
                    align: nextAlign,
                  });
                }}
                className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
              >
                {Object.entries(SIDE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>

              <select
                value={defaultTargetId}
                onChange={(e) =>
                  setVolumeAnchor(volume.id, {
                    targetVolumeId: e.target.value,
                    side: currentAnchor?.side ?? 'south',
                    align: currentAnchor?.align ?? 'west',
                  })
                }
                className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
              >
                {otherVolumes.map((ov) => (
                  <option key={ov.id} value={ov.id}>
                    {ov.name}
                  </option>
                ))}
              </select>

              <select
                value={currentAnchor?.align ?? 'west'}
                onChange={(e) =>
                  setVolumeAnchor(volume.id, {
                    targetVolumeId: defaultTargetId,
                    side: currentAnchor?.side ?? 'south',
                    align: e.target.value as AnchorAlign,
                  })
                }
                className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
              >
                {alignOptionsForSide(currentAnchor?.side ?? 'south').map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {currentAnchor && (
              <p className="text-[10px] text-slate-400">
                Ce volume reste collé et aligné automatiquement quand tu modifies les dimensions de
                l'un ou l'autre bâtiment.
              </p>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="flex justify-between items-center text-[11px] mb-1">
              <span className="text-slate-400">Ouest ↔ Est (X)</span>
              <input
                type="number"
                step="0.05"
                value={Number(volume.position.x.toFixed(2))}
                onChange={(e) =>
                  updateVolume(volume.id, {
                    position: { ...volume.position, x: parseFloat(e.target.value) || 0 },
                  })
                }
                className="w-16 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-right font-mono text-[11px] text-slate-200"
              />
            </div>
            <input
              type="range"
              min={-15}
              max={15}
              step={0.05}
              value={volume.position.x}
              onChange={(e) =>
                updateVolume(volume.id, {
                  position: { ...volume.position, x: parseFloat(e.target.value) },
                })
              }
              className="w-full"
            />
          </div>
          <div>
            <div className="flex justify-between items-center text-[11px] mb-1">
              <span className="text-slate-400">Nord ↔ Sud (Z)</span>
              <input
                type="number"
                step="0.05"
                value={Number(volume.position.z.toFixed(2))}
                onChange={(e) =>
                  updateVolume(volume.id, {
                    position: { ...volume.position, z: parseFloat(e.target.value) || 0 },
                  })
                }
                className="w-16 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-right font-mono text-[11px] text-slate-200"
              />
            </div>
            <input
              type="range"
              min={-15}
              max={15}
              step={0.05}
              value={volume.position.z}
              onChange={(e) =>
                updateVolume(volume.id, {
                  position: { ...volume.position, z: parseFloat(e.target.value) },
                })
              }
              className="w-full"
            />
          </div>
        </div>
      </div>

      {/* Orientation globale de la maison par rapport au Nord */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-400">
            <Compass className="w-3.5 h-3.5" />
            Orientation maison
          </div>
          <div className="flex items-center gap-1">
            <input
              type="number"
              min={0}
              max={359}
              step={1}
              value={Math.round(orientationDeg)}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                updateOrientation(Number.isNaN(v) ? 0 : v);
              }}
              aria-label="Angle d'orientation maison en degrés"
              className="w-12 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right text-xs font-mono font-bold text-sky-300 focus:outline-none focus:border-sky-500"
            />
            <span className="text-xs font-mono text-slate-400">°</span>
            {orientationDeg !== 0 && (
              <button
                type="button"
                onClick={() => updateOrientation(0)}
                title="Réinitialiser à 0° (Nord)"
                className="p-0.5 text-slate-400 hover:text-white"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <svg viewBox="0 0 36 36" className="w-9 h-9 shrink-0" aria-hidden="true">
            <circle cx="18" cy="18" r="16" fill="#0f172a" stroke="#334155" strokeWidth="1.2" />
            <text x="18" y="7" textAnchor="middle" fill="#fb7185" fontSize="6" fontWeight="bold">
              N
            </text>
            <g transform={`rotate(${orientationDeg} 18 18)`}>
              <rect
                x="12"
                y="13"
                width="12"
                height="10"
                rx="1.5"
                fill="#38bdf8"
                fillOpacity="0.35"
                stroke="#38bdf8"
                strokeWidth="1.3"
              />
              <line x1="12" y1="18" x2="24" y2="18" stroke="#bae6fd" strokeWidth="1" />
              <polygon points="18,9.5 15.8,13 20.2,13" fill="#f43f5e" />
            </g>
          </svg>

          <div className="flex-1 space-y-1.5">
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
                Façade Sud :{' '}
                <strong className="text-sky-300 font-mono">
                  {southSector.short} ({Math.round(southAzimuth)}°)
                </strong>
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => updateOrientation(orientationDeg - 15)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-mono"
                >
                  -15°
                </button>
                <button
                  type="button"
                  onClick={() => updateOrientation(orientationDeg + 15)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-mono"
                >
                  +15°
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Raccourcis vers les parois de ce volume */}
      {volumeResult && volume.heated && (
        <div className="space-y-1.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Parois de ce volume
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {volumeResult.surfaces.map((s) => (
              <button
                key={s.slot}
                onClick={() =>
                  setSelection({ kind: 'surface', volumeId: volume.id, slot: s.slot })
                }
                className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-900/70 hover:bg-slate-800 border border-slate-800 text-left transition-colors"
              >
                <span className="text-xs text-slate-200 truncate">{s.label}</span>
                <span className="text-[11px] font-mono text-amber-300 shrink-0 ml-1">
                  {Math.round(s.totalLossW)} W
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
