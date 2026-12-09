import React from 'react';
import { Eye, Flame, Home, Plus, Sun, Tag } from 'lucide-react';
import { ViewColorMode } from '../../types/thermal';

interface Props {
  viewColorMode: ViewColorMode;
  showLabels3D: boolean;
  transparentRoof: boolean;
  onChangeColorMode: (mode: ViewColorMode) => void;
  onToggleLabels: () => void;
  onToggleTransparentRoof: () => void;
  onAddVolume: (heated: boolean) => void;
}

export const HeatmapLegend: React.FC<Props> = ({
  viewColorMode,
  showLabels3D,
  transparentRoof,
  onChangeColorMode,
  onToggleLabels,
  onToggleTransparentRoof,
  onAddVolume,
}) => {
  return (
    <>
      {/* Barre flottante haute gauche : Modes 3D */}
      <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-2">
        <div className="flex items-center bg-slate-900/90 backdrop-blur-md border border-slate-700/80 rounded-lg p-1 shadow-xl">
          <button
            onClick={() => onChangeColorMode('architectural')}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              viewColorMode === 'architectural'
                ? 'bg-sky-500 text-slate-950 shadow-sm'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Home className="w-3.5 h-3.5" />
            Architecture
          </button>
          <button
            onClick={() => onChangeColorMode('heat_loss')}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              viewColorMode === 'heat_loss'
                ? 'bg-gradient-to-r from-amber-500 to-rose-500 text-slate-950 shadow-sm'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            Déperditions (W/m²)
          </button>
          <button
            onClick={() => onChangeColorMode('phase_shift')}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              viewColorMode === 'phase_shift'
                ? 'bg-gradient-to-r from-emerald-400 to-sky-400 text-slate-950 shadow-sm'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
            Déphasage été (h)
          </button>
        </div>

        {/* Options visuelles */}
        <div className="flex items-center bg-slate-900/90 backdrop-blur-md border border-slate-700/80 rounded-lg p-1 shadow-xl gap-1">
          <button
            onClick={onToggleLabels}
            title="Afficher / masquer les étiquettes 3D"
            className={`flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium transition-colors ${
              showLabels3D
                ? 'bg-slate-700 text-sky-300'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            Étiquettes
          </button>
          <button
            onClick={onToggleTransparentRoof}
            title="Rendre la toiture translucide pour voir le plancher bas"
            className={`flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium transition-colors ${
              transparentRoof
                ? 'bg-slate-700 text-sky-300'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            Toit translucide
          </button>
        </div>
      </div>

      {/* Boutons d'ajout de volume en haut à droite du viewport */}
      <div className="absolute top-3 right-3 z-10 flex items-center gap-1.5">
        <button
          onClick={() => onAddVolume(true)}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-slate-700/80 shadow-lg backdrop-blur-md transition-colors"
        >
          <Plus className="w-3.5 h-3.5 text-sky-400" />
          Volume chauffé
        </button>
        <button
          onClick={() => onAddVolume(false)}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-900/90 hover:bg-slate-800 text-slate-300 border border-slate-700/80 shadow-lg backdrop-blur-md transition-colors"
        >
          <Plus className="w-3.5 h-3.5 text-slate-400" />
          Garage / Annexe
        </button>
      </div>

      {/* Légende chromatique en bas à gauche */}
      {viewColorMode !== 'architectural' && (
        <div className="absolute bottom-3 left-3 z-10 bg-slate-900/90 backdrop-blur-md border border-slate-700/80 rounded-lg px-3 py-2 shadow-xl w-64">
          {viewColorMode === 'heat_loss' ? (
            <>
              <div className="flex justify-between text-[11px] font-medium text-slate-300 mb-1">
                <span>Déperditions surfaciques</span>
                <span className="font-mono text-slate-400">W/m²</span>
              </div>
              <div
                className="h-2.5 rounded-full w-full"
                style={{
                  background:
                    'linear-gradient(90deg, #1e40af 0%, #0ea5e9 20%, #22c55e 40%, #eab308 65%, #f97316 85%, #dc2626 100%)',
                }}
              />
              <div className="flex justify-between text-[10px] font-mono text-slate-400 mt-1">
                <span>0 (Mitoyen)</span>
                <span>15</span>
                <span>30</span>
                <span>45+ W/m²</span>
              </div>
            </>
          ) : (
            <>
              <div className="flex justify-between text-[11px] font-medium text-slate-300 mb-1">
                <span>Déphasage thermique (été)</span>
                <span className="font-mono text-slate-400">ISO 13786</span>
              </div>
              <div
                className="h-2.5 rounded-full w-full"
                style={{
                  background:
                    'linear-gradient(90deg, #dc2626 0%, #f97316 30%, #eab308 55%, #22c55e 78%, #0ea5e9 100%)',
                }}
              />
              <div className="flex justify-between text-[10px] font-mono text-slate-400 mt-1">
                <span>&lt; 4 h</span>
                <span>7 h</span>
                <span>10 h</span>
                <span>13+ h</span>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
};
