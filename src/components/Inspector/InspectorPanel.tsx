import React from 'react';
import { Box, Layers, SlidersHorizontal } from 'lucide-react';
import { HouseScenario, ScenarioThermalReport, SelectionTarget } from '../../types/thermal';
import { useHouseStore } from '../../store/useHouseStore';
import { SurfaceEditor } from './SurfaceEditor';
import { VolumeEditor } from './VolumeEditor';
import { GlobalSettings } from './GlobalSettings';

interface Props {
  scenario: HouseScenario;
  report: ScenarioThermalReport;
  selection: SelectionTarget;
}

export const InspectorPanel: React.FC<Props> = ({ scenario, report, selection }) => {
  const { setSelection } = useHouseStore();

  const currentVolumeId =
    selection.kind === 'global'
      ? scenario.volumes[0]?.id
      : selection.volumeId;

  const currentVolume =
    scenario.volumes.find((v) => v.id === currentVolumeId) ?? scenario.volumes[0];

  const currentVolumeResult = report.volumes.find((v) => v.volumeId === currentVolume?.id);

  const selectedSurfaceResult =
    (selection.kind === 'surface' || selection.kind === 'opening') && currentVolumeResult
      ? currentVolumeResult.surfaces.find((s) => s.slot === selection.slot)
      : undefined;

  const activeSection: 'surface' | 'volume' | 'global' =
    selection.kind === 'global'
      ? 'global'
      : selection.kind === 'volume'
      ? 'volume'
      : 'surface';

  return (
    <aside className="w-[380px] xl:w-[410px] shrink-0 h-full bg-slate-950 border-l border-slate-800 flex flex-col">
      {/* Onglets de l'inspecteur */}
      <div className="p-2 border-b border-slate-800 bg-slate-900/60">
        <div className="grid grid-cols-3 gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
          <button
            onClick={() => {
              if (currentVolume) {
                const firstSlot = currentVolumeResult?.surfaces[0]?.slot ?? 'wall_south';
                setSelection({ kind: 'surface', volumeId: currentVolume.id, slot: firstSlot });
              }
            }}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              activeSection === 'surface'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Paroi
          </button>
          <button
            onClick={() => {
              if (currentVolume) {
                setSelection({ kind: 'volume', volumeId: currentVolume.id });
              }
            }}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              activeSection === 'volume'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            Volume 3D
          </button>
          <button
            onClick={() => setSelection({ kind: 'global' })}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              activeSection === 'global'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Climat &amp; PAC
          </button>
        </div>

        {/* Sélecteur rapide de volume et de paroi (pratique sans cliquer dans la 3D) */}
        {activeSection !== 'global' && (
          <div className="mt-2 space-y-1.5">
            {scenario.volumes.length > 1 && (
              <div className="flex gap-1 overflow-x-auto pb-0.5">
                {scenario.volumes.map((v) => {
                  const isActive = v.id === currentVolume?.id;
                  return (
                    <button
                      key={v.id}
                      onClick={() =>
                        setSelection(
                          v.heated
                            ? { kind: 'surface', volumeId: v.id, slot: 'wall_south' }
                            : { kind: 'volume', volumeId: v.id }
                        )
                      }
                      className={`px-2 py-0.5 rounded text-[11px] font-medium whitespace-nowrap border transition-colors ${
                        isActive
                          ? 'bg-slate-800 text-sky-300 border-sky-500/50'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {v.name}
                    </button>
                  );
                })}
              </div>
            )}

            {activeSection === 'surface' && currentVolumeResult && currentVolume?.heated && (
              <div className="flex flex-wrap gap-1">
                {currentVolumeResult.surfaces.map((s) => {
                  const isSel =
                    (selection.kind === 'surface' || selection.kind === 'opening') &&
                    selection.volumeId === currentVolume.id &&
                    selection.slot === s.slot;
                  const shortLabel = s.label
                    .replace('Façade ', '')
                    .replace('Pan de toit ', 'Toit ')
                    .replace('Plafond combles perdus', 'Combles')
                    .replace('Toiture / Plafond', 'Toit')
                    .replace('Plancher bas', 'Sol');
                  const isOpen = s.boundary === 'open_interior';
                  return (
                    <button
                      key={s.slot}
                      onClick={() =>
                        setSelection({
                          kind: 'surface',
                          volumeId: currentVolume.id,
                          slot: s.slot,
                        })
                      }
                      className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                        isSel
                          ? 'bg-sky-500/20 text-sky-200 border-sky-400/60'
                          : isOpen
                          ? 'bg-slate-950 text-slate-500 border-slate-800 border-dashed line-through hover:text-slate-300'
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {shortLabel}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Corps scrollable de l'inspecteur */}
      <div className="flex-1 overflow-y-auto p-3.5">
        {activeSection === 'global' && (
          <GlobalSettings scenario={scenario} report={report} />
        )}

        {activeSection === 'volume' && currentVolume && (
          <VolumeEditor
            volume={currentVolume}
            allVolumes={scenario.volumes}
            volumeResult={currentVolumeResult}
            canDelete={scenario.volumes.length > 1}
          />
        )}

        {activeSection === 'surface' && currentVolume && selectedSurfaceResult && (
          <SurfaceEditor
            volume={currentVolume}
            slot={selectedSurfaceResult.slot}
            surfaceResult={selectedSurfaceResult}
            selectedOpeningId={selection.kind === 'opening' ? selection.openingId : undefined}
          />
        )}

        {activeSection === 'surface' && currentVolume && !currentVolume.heated && (
          <VolumeEditor
            volume={currentVolume}
            allVolumes={scenario.volumes}
            volumeResult={currentVolumeResult}
            canDelete={scenario.volumes.length > 1}
          />
        )}
      </div>
    </aside>
  );
};
