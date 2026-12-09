import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Compass,
  DoorOpen,
  Eye,
  Flame,
  GitBranch,
  Image as ImageIcon,
  Pause,
  Play,
  Snowflake,
  Thermometer,
  Wind,
} from 'lucide-react';
import { FloorIndex, PacProposalOption } from '../../types/pacLayout';
import { HouseScenario, ScenarioThermalReport } from '../../types/thermal';
import { buildDefaultPacLayout } from '../../data/defaultPacLayout';
import {
  evaluatePacInstallation,
  generatePacProposals,
  getVolumesForFloor,
  projectOpeningsTo2D,
  snapDoorToSharedWall,
} from '../../engine/pacLayoutEngine';
import {
  AirflowSeasonMode,
  runFloorAirflowSimulation,
  SummerHeatwaveDuration,
} from '../../engine/airflowSimulation';
import { detectRoomAtPoint, snapDetectedRooms } from '../../engine/blueprintAnalyzer';
import { uid } from '../../data/presets';
import { useHouseStore } from '../../store/useHouseStore';
import {
  FloorPlanCanvas,
  PacCanvasToolMode,
  PacSelectedItem,
  RoomColorOverlay,
} from './FloorPlanCanvas';
import { PacSidebar } from './PacSidebar';

interface Props {
  scenario: HouseScenario;
  report: ScenarioThermalReport;
}

export const PacLayoutTab: React.FC<Props> = ({ scenario, report }) => {
  const { setPacLayout, updatePacLayout, pacSimPrefs, updatePacSimPrefs } = useHouseStore();

  const [selected, setSelected] = useState<PacSelectedItem>(null);
  const [toolMode, setToolMode] = useState<PacCanvasToolMode>('select');
  const [wallThreshold, setWallThreshold] = useState<number>(155);

  const {
    floorIndex,
    alignWith3DCompass,
    roomOverlay,
    airflowMode,
    doorsOpen,
    shuttersClosed,
    heatwaveDuration,
    summerNightMinC,
    enableStackEffect,
    animateFlows,
    showBlueprint,
    showVmcFlow,
    showCones,
    showPipes,
  } = pacSimPrefs;

  const setFloorIndex = (v: FloorIndex) => updatePacSimPrefs({ floorIndex: v });
  const setAlignWith3DCompass = (u: boolean | ((prev: boolean) => boolean)) =>
    updatePacSimPrefs({
      alignWith3DCompass: typeof u === 'function' ? u(alignWith3DCompass) : u,
    });
  const setRoomOverlay = (v: RoomColorOverlay) => updatePacSimPrefs({ roomOverlay: v });
  const setAirflowMode = (v: 'off' | AirflowSeasonMode | 'summer_free') =>
    updatePacSimPrefs({ airflowMode: v });
  const setDoorsOpen = (u: boolean | ((prev: boolean) => boolean)) =>
    updatePacSimPrefs({ doorsOpen: typeof u === 'function' ? u(doorsOpen) : u });
  const setShuttersClosed = (u: boolean | ((prev: boolean) => boolean)) =>
    updatePacSimPrefs({ shuttersClosed: typeof u === 'function' ? u(shuttersClosed) : u });
  const setHeatwaveDuration = (
    u: SummerHeatwaveDuration | ((prev: SummerHeatwaveDuration) => SummerHeatwaveDuration)
  ) =>
    updatePacSimPrefs({
      heatwaveDuration: typeof u === 'function' ? u(heatwaveDuration) : u,
    });
  const setSummerNightMinC = (v: number) => updatePacSimPrefs({ summerNightMinC: v });
  const setEnableStackEffect = (u: boolean | ((prev: boolean) => boolean)) =>
    updatePacSimPrefs({
      enableStackEffect: typeof u === 'function' ? u(enableStackEffect) : u,
    });
  const setAnimateFlows = (u: boolean | ((prev: boolean) => boolean)) =>
    updatePacSimPrefs({ animateFlows: typeof u === 'function' ? u(animateFlows) : u });
  const setShowBlueprint = (u: boolean | ((prev: boolean) => boolean)) =>
    updatePacSimPrefs({ showBlueprint: typeof u === 'function' ? u(showBlueprint) : u });
  const setShowVmcFlow = (u: boolean | ((prev: boolean) => boolean)) =>
    updatePacSimPrefs({ showVmcFlow: typeof u === 'function' ? u(showVmcFlow) : u });
  const setShowCones = (u: boolean | ((prev: boolean) => boolean)) =>
    updatePacSimPrefs({ showCones: typeof u === 'function' ? u(showCones) : u });
  const setShowPipes = (u: boolean | ((prev: boolean) => boolean)) =>
    updatePacSimPrefs({ showPipes: typeof u === 'function' ? u(showPipes) : u });

  // Initialiser le pacLayout par défaut s'il n'existe pas encore sur ce scénario
  const layout = useMemo(
    () => scenario.pacLayout ?? buildDefaultPacLayout(scenario, report),
    [scenario, report]
  );

  useEffect(() => {
    if (!scenario.pacLayout) {
      setPacLayout(buildDefaultPacLayout(scenario, report));
    }
  }, [scenario.id, scenario.pacLayout, setPacLayout]);

  const hasR1 = useMemo(() => getVolumesForFloor(scenario, 1).length > 0, [scenario]);
  useEffect(() => {
    if (!hasR1 && floorIndex === 1) setFloorIndex(0);
  }, [hasR1, floorIndex]);

  const openings2D = useMemo(() => projectOpeningsTo2D(scenario, report), [scenario, report]);

  const audit = useMemo(
    () => evaluatePacInstallation(scenario, report, layout),
    [scenario, report, layout]
  );

  const proposals = useMemo(
    () => generatePacProposals(scenario, report, layout),
    [scenario, report, layout]
  );

  const airflowSim = useMemo(
    () =>
      runFloorAirflowSimulation(
        scenario,
        report,
        layout,
        openings2D,
        floorIndex,
        airflowMode === 'summer' || airflowMode === 'summer_free' ? 'summer' : 'winter',
        doorsOpen,
        audit.rooms,
        {
          enableStackEffect: hasR1 && enableStackEffect,
          disablePac: airflowMode === 'summer_free',
          shuttersClosed,
          heatwaveDuration,
          summerNightMinC,
        }
      ),
    [
      scenario,
      report,
      layout,
      openings2D,
      floorIndex,
      airflowMode,
      doorsOpen,
      shuttersClosed,
      heatwaveDuration,
      summerNightMinC,
      audit.rooms,
      hasR1,
      enableStackEffect,
    ]
  );

  const handleApplyProposal = (prop: PacProposalOption) => {
    updatePacLayout((cur) => ({
      ...cur,
      activeProposalKind: prop.kind,
      outdoorUnits: prop.outdoorUnits,
      indoorUnits: prop.indoorUnits,
    }));
    setSelected(null);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToolMode('select');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleCanvasClickPoint = async (worldX: number, worldZ: number) => {
    if (toolMode === 'add_door') {
      const id = uid('door');
      const rawDoor = {
        id,
        floorIndex,
        x: worldX,
        z: worldZ,
        widthM: 0.83,
        orientation: 'vertical' as const,
        kind: 'door' as const,
      };
      const snapped = snapDoorToSharedWall(rawDoor, layout.rooms, 0.85);
      updatePacLayout((cur) => ({
        ...cur,
        doors: [...(cur.doors ?? []), snapped],
      }));
      setSelected({ kind: 'door', id });
      setToolMode('select');
      return;
    }

    if (toolMode === 'magic_room') {
      const bp = layout.floors[floorIndex]?.blueprint;
      if (!bp) {
        setToolMode('select');
        return;
      }
      const detected = await detectRoomAtPoint(bp, worldX, worldZ, floorIndex, {
        wallThreshold,
      });
      if (detected) {
        updatePacLayout((cur) => {
          const otherFloorRooms = cur.rooms.filter((r) => r.floorIndex !== floorIndex);
          const curFloorRooms = cur.rooms.filter((r) => r.floorIndex === floorIndex);
          const snappedFloor = snapDetectedRooms([...curFloorRooms, detected], 0.3);
          return {
            ...cur,
            activeProposalKind: 'custom',
            rooms: [...otherFloorRooms, ...snappedFloor],
          };
        });
        setSelected({ kind: 'room', id: detected.id });
      }
    }
  };

  const handleResetFrom3D = () => {
    const fresh = buildDefaultPacLayout(scenario, report);
    // Conserver les éventuels fonds de plan déjà importés par l'utilisateur
    fresh.floors[0].blueprint = layout.floors[0]?.blueprint ?? null;
    fresh.floors[1].blueprint = layout.floors[1]?.blueprint ?? null;
    fresh.floors[0].ceilingAccess = layout.floors[0]?.ceilingAccess ?? 'none';
    fresh.floors[1].ceilingAccess = layout.floors[1]?.ceilingAccess ?? 'none';
    setPacLayout(fresh);
    setSelected(null);
  };

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden">
      {/* Zone Plan 2D + Barre d'outils supérieure */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Barre d'outils d'étage et calques */}
        <div className="shrink-0 bg-slate-900/80 border-b border-slate-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          {/* Sélecteur RDC / R+1 */}
          <div className="flex items-center gap-2">
            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5">
              <button
                onClick={() => {
                  setFloorIndex(0);
                  setSelected(null);
                }}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                  floorIndex === 0
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                RDC ({(audit.floorTotals[0].winterRequiredW / 1000).toFixed(1)} kW)
              </button>
              {hasR1 && (
                <button
                  onClick={() => {
                    setFloorIndex(1);
                    setSelected(null);
                  }}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                    floorIndex === 1
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Étage R+1 ({(audit.floorTotals[1].winterRequiredW / 1000).toFixed(1)} kW)
                </button>
              )}
            </div>

            {/* Orientation par rapport à la 3D */}
            <button
              onClick={() => setAlignWith3DCompass((v) => !v)}
              title="Basculer entre plan orthogonal droit et plan pivoté selon l'orientation boussole 3D"
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                alignWith3DCompass
                  ? 'bg-sky-500/20 text-sky-200 border-sky-500/50'
                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600'
              }`}
            >
              <Compass className="w-3.5 h-3.5 text-sky-400" />
              {alignWith3DCompass
                ? `Orienté Nord 3D (${Math.round(scenario.orientationDeg ?? 0)}°)`
                : 'Plan droit'}
            </button>
          </div>

          {/* Simulation flux PAC + VMC + toggles calques */}
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Sélecteur simulation aéraulique & thermique 2D */}
            <div className="flex items-center bg-slate-950 border border-sky-500/35 rounded-lg p-0.5 text-[11px]">
              <button
                onClick={() => setAirflowMode('off')}
                title="Masquer la carte de température et les lignes de flux PAC"
                className={`px-2 py-1 rounded font-medium ${
                  airflowMode === 'off' ? 'bg-slate-700 text-white' : 'text-slate-400'
                }`}
              >
                Plan
              </button>
              <button
                onClick={() => setAirflowMode('winter')}
                title="Simuler les flux PAC + VMC et températures en pic de grand froid"
                className={`flex items-center gap-1 px-2 py-1 rounded font-medium ${
                  airflowMode === 'winter'
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-amber-300'
                }`}
              >
                <Thermometer className="w-3 h-3" /> Flux Hiver
              </button>
              <button
                onClick={() => setAirflowMode('summer')}
                title="Simuler les flux PAC + VMC et températures en pic de canicule avec climatisation active"
                className={`flex items-center gap-1 px-2 py-1 rounded font-medium ${
                  airflowMode === 'summer'
                    ? 'bg-cyan-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-cyan-300'
                }`}
              >
                <Snowflake className="w-3 h-3" /> Flux Été
              </button>
              <button
                onClick={() => setAirflowMode('summer_free')}
                title="Étude thermique d'été au plus chaud SANS climatisation (surchauffe en évolution libre : solaire vitrages, toiture ISO 13786, inertie dalle RDC, VMC et effet cheminée)"
                className={`flex items-center gap-1 px-2 py-1 rounded font-medium ${
                  airflowMode === 'summer_free'
                    ? 'bg-rose-500 text-white font-semibold'
                    : 'text-slate-400 hover:text-rose-300'
                }`}
              >
                <Flame className="w-3 h-3" /> Été sans clim
              </button>
            </div>

            {airflowMode !== 'off' && (
              <button
                onClick={() => setDoorsOpen((v) => !v)}
                title="Tester la diffusion thermique avec les portes intérieures ouvertes ou fermées"
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border font-medium ${
                  doorsOpen
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                }`}
              >
                <DoorOpen className="w-3 h-3" />
                Portes {doorsOpen ? 'ouvertes' : 'fermées'}
              </button>
            )}

            {(airflowMode === 'summer' || airflowMode === 'summer_free') && (
              <button
                onClick={() => setShuttersClosed((v) => !v)}
                title="Baisser les volets roulants extérieurs coupe ~88 % des apports solaires directs des vitrages (NF EN ISO 52022-1)"
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border font-medium transition-colors ${
                  shuttersClosed
                    ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50'
                    : 'bg-amber-500/15 text-amber-200 border-amber-500/40'
                }`}
              >
                {shuttersClosed ? '🪟 Volets fermés (−88 %)' : '☀️ Volets ouverts'}
              </button>
            )}

            {airflowMode === 'summer_free' && (
              <>
                <button
                  onClick={() =>
                    setHeatwaveDuration((v) => (v === 'short_peak' ? 'prolonged' : 'short_peak'))
                  }
                  title="Pic 4–5 h (1–2 jours chauds, surventilation nocturne) vs Canicule 5 j (plusieurs nuits chaudes, inertie saturée)"
                  className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border font-medium transition-colors ${
                    heatwaveDuration === 'short_peak'
                      ? 'bg-sky-500/15 text-sky-200 border-sky-400/40'
                      : 'bg-rose-500/20 text-rose-200 border-rose-400/50'
                  }`}
                >
                  {heatwaveDuration === 'short_peak' ? '⏱️ Pic 4–5 h' : '🔥 Canicule 5 j'}
                </button>
                <label
                  className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-slate-950 border border-indigo-400/40 text-indigo-200 font-mono"
                  title="Température minimale extérieure la nuit en canicule (seuil canicule Gironde/Bordeaux : 22–24 °C)"
                >
                  <span>🌙 Nuit</span>
                  <input
                    type="number"
                    min={14}
                    max={28}
                    step={0.5}
                    value={summerNightMinC}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v)) setSummerNightMinC(Math.max(14, Math.min(28, v)));
                    }}
                    className="w-10 bg-slate-900 border border-slate-700 rounded px-1 py-0 text-center text-[11px] text-white focus:outline-none focus:border-indigo-400"
                  />
                  <span>°C</span>
                </label>
              </>
            )}

            {airflowMode !== 'off' && hasR1 && (
              <button
                onClick={() => setEnableStackEffect((v) => !v)}
                title="Active le couplage 2,5D RDC ↔ R+1 par effet cheminée (flottabilité d'Archimède + transfert VMC dans la trémie d'escalier)"
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border font-medium transition-colors ${
                  enableStackEffect
                    ? 'bg-orange-500/20 text-orange-200 border-orange-400/60'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:border-slate-600'
                }`}
              >
                <ArrowUpDown className="w-3 h-3" />
                Cheminée 2,5D
              </button>
            )}

            {airflowMode === 'off' && (
              <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5 text-[11px]">
                <button
                  onClick={() => setRoomOverlay('usage')}
                  className={`px-2 py-1 rounded font-medium ${
                    roomOverlay === 'usage' ? 'bg-slate-700 text-white' : 'text-slate-400'
                  }`}
                >
                  Pièces
                </button>
                <button
                  onClick={() => setRoomOverlay('winter')}
                  className={`flex items-center gap-1 px-2 py-1 rounded font-medium ${
                    roomOverlay === 'winter' ? 'bg-amber-500 text-slate-950' : 'text-slate-400'
                  }`}
                >
                  <Flame className="w-3 h-3" /> W Hiver
                </button>
                <button
                  onClick={() => setRoomOverlay('summer')}
                  className={`flex items-center gap-1 px-2 py-1 rounded font-medium ${
                    roomOverlay === 'summer' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400'
                  }`}
                >
                  <Snowflake className="w-3 h-3" /> W Été
                </button>
              </div>
            )}

            <button
              onClick={() => setAnimateFlows((v) => !v)}
              title="Animer les filets d'air PAC et VMC en mouvement le long des pièces et portes"
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border font-medium transition-colors ${
                animateFlows
                  ? 'bg-sky-500/20 text-sky-200 border-sky-400/60 shadow-sm'
                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600'
              }`}
            >
              {animateFlows ? <Pause className="w-3 h-3 text-sky-300" /> : <Play className="w-3 h-3 text-sky-400" />}
              Animer flux
            </button>

            <button
              onClick={() => setShowBlueprint((v) => !v)}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border ${
                showBlueprint
                  ? 'bg-slate-800 text-sky-300 border-slate-700'
                  : 'bg-slate-950 text-slate-500 border-slate-800'
              }`}
            >
              <ImageIcon className="w-3 h-3" /> Fond
            </button>
            <button
              onClick={() => setShowVmcFlow((v) => !v)}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border ${
                showVmcFlow
                  ? 'bg-slate-800 text-emerald-300 border-slate-700'
                  : 'bg-slate-950 text-slate-500 border-slate-800'
              }`}
            >
              <Wind className="w-3 h-3" /> Flux VMC
            </button>
            <button
              onClick={() => setShowCones((v) => !v)}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border ${
                showCones
                  ? 'bg-slate-800 text-sky-300 border-slate-700'
                  : 'bg-slate-950 text-slate-500 border-slate-800'
              }`}
            >
              <Eye className="w-3 h-3" /> Cônes
            </button>
            <button
              onClick={() => setShowPipes((v) => !v)}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border ${
                showPipes
                  ? 'bg-slate-800 text-orange-300 border-slate-700'
                  : 'bg-slate-950 text-slate-500 border-slate-800'
              }`}
            >
              <GitBranch className="w-3 h-3" /> Liaisons
            </button>
          </div>
        </div>

        {/* Canvas SVG 2D interactif */}
        <div className="flex-1 min-h-0">
          <FloorPlanCanvas
            scenario={scenario}
            layout={layout}
            audit={audit}
            openings2D={openings2D}
            airflowSim={airflowSim}
            summerDesignExtC={report.cooling.tSummerDesignExt}
            showAirflowHeatmap={airflowMode !== 'off'}
            animateFlows={animateFlows}
            doorsOpen={doorsOpen}
            floorIndex={floorIndex}
            alignWith3DCompass={alignWith3DCompass}
            roomOverlay={roomOverlay}
            showBlueprint={showBlueprint}
            showVmcFlow={showVmcFlow}
            showCones={showCones && airflowMode !== 'summer_free'}
            showPipes={showPipes}
            toolMode={toolMode}
            selected={selected}
            onSelect={setSelected}
            onCanvasClickPoint={handleCanvasClickPoint}
            onUpdateLayout={updatePacLayout}
          />
        </div>
      </div>

      {/* Panneau latéral droit */}
      <PacSidebar
        scenario={scenario}
        layout={layout}
        audit={audit}
        proposals={proposals}
        airflowSim={airflowSim}
        floorIndex={floorIndex}
        selected={selected}
        toolMode={toolMode}
        wallThreshold={wallThreshold}
        onSelect={setSelected}
        onChangeFloor={setFloorIndex}
        onChangeToolMode={setToolMode}
        onChangeWallThreshold={setWallThreshold}
        onUpdateLayout={updatePacLayout}
        onApplyProposal={handleApplyProposal}
        onResetFrom3D={handleResetFrom3D}
      />
    </div>
  );
};
