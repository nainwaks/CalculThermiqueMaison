import React, { useEffect, useMemo } from 'react';
import { useHouseStore } from './store/useHouseStore';
import { computeScenarioReport } from './engine/heatLoss';
import { TopBar } from './components/TopBar';
import { Scene3D } from './components/Viewport3D/Scene3D';
import { InspectorPanel } from './components/Inspector/InspectorPanel';
import { SummaryStrip } from './components/Dashboard/SummaryStrip';
import { ThermalReport } from './components/Dashboard/ThermalReport';
import { MonthlyPvPanel } from './components/Dashboard/MonthlyPvPanel';
import { ScenarioCompare } from './components/Dashboard/ScenarioCompare';
import { PacLayoutTab } from './components/PacLayout/PacLayoutTab';

export function App() {
  const {
    scenarios,
    activeScenarioId,
    customMaterials,
    selection,
    viewColorMode,
    showLabels3D,
    transparentRoof,
    activeTab,
    setSelection,
    setViewColorMode,
    setShowLabels3D,
    setTransparentRoof,
    setActiveTab,
    addVolume,
    updateHeatPump,
    undo,
    redo,
  } = useHouseStore();

  // Raccourcis clavier globaux : Cmd/Ctrl+Z (Annuler) et Cmd/Ctrl+Shift+Z ou Ctrl+Y (Rétablir)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo]);

  const activeScenario =
    scenarios.find((s) => s.id === activeScenarioId) ?? scenarios[0];

  const report = useMemo(
    () => computeScenarioReport(activeScenario, customMaterials),
    [activeScenario, customMaterials]
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      <TopBar />

      <main className="flex-1 min-h-0 flex overflow-hidden">
        {activeTab === 'studio' && (
          <>
            <div className="flex-1 min-w-0 flex flex-col">
              <div className="flex-1 min-h-0">
                <Scene3D
                  scenario={activeScenario}
                  report={report}
                  selection={selection}
                  viewColorMode={viewColorMode}
                  showLabels3D={showLabels3D}
                  transparentRoof={transparentRoof}
                  onSelect={setSelection}
                  onChangeColorMode={setViewColorMode}
                  onToggleLabels={() => setShowLabels3D(!showLabels3D)}
                  onToggleTransparentRoof={() => setTransparentRoof(!transparentRoof)}
                  onAddVolume={(heated) => addVolume(heated)}
                />
              </div>
              <SummaryStrip
                report={report}
                onOpenReport={() => setActiveTab('report')}
                onChangeHeatingSystem={(systemType) => updateHeatPump({ systemType })}
                onToggleCooling={(coolingEnabled) => updateHeatPump({ coolingEnabled })}
              />
            </div>

            <InspectorPanel
              scenario={activeScenario}
              report={report}
              selection={selection}
            />
          </>
        )}

        {activeTab === 'pac_layout' && (
          <div className="flex-1 min-w-0 flex">
            <PacLayoutTab scenario={activeScenario} report={report} />
          </div>
        )}

        {activeTab === 'report' && (
          <div className="flex-1 min-w-0">
            <ThermalReport
              scenario={activeScenario}
              report={report}
              onJumpToSurface={(volumeId, slot) => {
                setSelection({ kind: 'surface', volumeId, slot });
                setActiveTab('studio');
              }}
              onUpdateSizingFactor={(sizingFactor) => updateHeatPump({ sizingFactor })}
            />
          </div>
        )}

        {activeTab === 'monthly_pv' && (
          <div className="flex-1 min-w-0">
            <MonthlyPvPanel scenario={activeScenario} customMaterials={customMaterials} />
          </div>
        )}

        {activeTab === 'compare' && (
          <div className="flex-1 min-w-0">
            <ScenarioCompare />
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
