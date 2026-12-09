import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  DoorOpen,
  Droplets,
  Image as ImageIcon,
  Layers,
  Plus,
  RefreshCw,
  ScanSearch,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  Wind,
} from 'lucide-react';
import {
  CeilingAccessType,
  CondensateDrainOverride,
  FloorIndex,
  IndoorUnitType,
  InteriorDoorKind,
  OutdoorMountType,
  PacInstallationAudit,
  PacLayoutConfig,
  PacProposalOption,
  RoomUsageType,
} from '../../types/pacLayout';
import { HouseScenario } from '../../types/thermal';
import {
  autoModulateOversizedLayout,
  clampPowerLimitPct,
  computeOptimalPowerLimitPct,
  getIndoorMinPowerW,
  getIndoorServedRoomIds,
  getMountPresetPosition,
  INDOOR_CALIBERS_KW,
  pickCommercialIndoorKW,
} from '../../engine/pacLayoutEngine';
import { analyzeBlueprintImage } from '../../engine/blueprintAnalyzer';
import { FloorAirflowSimulation } from '../../engine/airflowSimulation';
import { PacCanvasToolMode, PacSelectedItem } from './FloorPlanCanvas';
import { PacHardwareTab } from './PacHardwareTab';
import { uid } from '../../data/presets';

interface Props {
  scenario: HouseScenario;
  layout: PacLayoutConfig;
  audit: PacInstallationAudit;
  proposals: PacProposalOption[];
  airflowSim?: FloorAirflowSimulation | null;
  floorIndex: FloorIndex;
  selected: PacSelectedItem;
  toolMode: PacCanvasToolMode;
  wallThreshold: number;
  onSelect: (item: PacSelectedItem) => void;
  onChangeFloor: (f: FloorIndex) => void;
  onChangeToolMode: (mode: PacCanvasToolMode) => void;
  onChangeWallThreshold: (t: number) => void;
  onUpdateLayout: (updater: (cur: PacLayoutConfig) => PacLayoutConfig) => void;
  onApplyProposal: (prop: PacProposalOption) => void;
  onResetFrom3D: () => void;
}

type SidebarTab = 'proposals' | 'elements' | 'floor' | 'hardware';

const ROOM_TYPE_LABELS: Record<RoomUsageType, string> = {
  living: 'Séjour / Salon',
  bedroom: 'Chambre',
  office: 'Bureau',
  kitchen: 'Cuisine',
  bathroom: 'Salle de bain / WC',
  hallway: 'Couloir / Dégagement',
  stairwell: 'Cage d’escalier / Trémie',
};

const CEILING_ACCESS_LABELS: Record<CeilingAccessType, string> = {
  none: 'Aucun (plafond plein)',
  false_ceiling: 'Faux-plafond accessible (gainable OK)',
  attic: 'Combles accessibles (gainable OK)',
};

const MOUNT_LABELS: Record<OutdoorMountType, string> = {
  ground: 'Sol RDC / Jardin',
  wall: 'Console murale façade',
  flat_roof_ext: 'Toit plat RDC / Extension',
  flat_roof_main: 'Toit plat R+1 / Principal',
};

/** Compresse l'image importée pour qu'elle tienne proprement dans localStorage */
function compressBlueprintImage(
  file: File
): Promise<{ dataUrl: string; aspectRatio: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Lecture image impossible'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format image non supporté'));
      img.onload = () => {
        const maxW = 1400;
        const scale = Math.min(1, maxW / Math.max(1, img.width));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ dataUrl: String(reader.result), aspectRatio: img.height / Math.max(1, img.width) });
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        resolve({ dataUrl, aspectRatio: h / Math.max(1, w) });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const PacSidebar: React.FC<Props> = ({
  scenario,
  layout,
  audit,
  proposals,
  airflowSim,
  floorIndex,
  selected,
  toolMode,
  wallThreshold,
  onSelect,
  onChangeFloor,
  onChangeToolMode,
  onChangeWallThreshold,
  onUpdateLayout,
  onApplyProposal,
  onResetFrom3D,
}) => {
  const [tab, setTab] = useState<SidebarTab>('proposals');
  const [bpError, setBpError] = useState<string | null>(null);
  const [bpStatus, setBpStatus] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Basculer automatiquement sur l'onglet Éléments quand l'utilisateur clique un objet sur le plan
  React.useEffect(() => {
    if (selected) {
      setTab('elements');
    }
  }, [selected]);

  const floorSettings = layout.floors[floorIndex];
  const blueprint = floorSettings?.blueprint ?? null;
  const floorTotals = audit.floorTotals[floorIndex];

  const handleBlueprintUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { dataUrl, aspectRatio } = await compressBlueprintImage(file);
      setBpError(null);
      onUpdateLayout((cur) => ({
        ...cur,
        floors: {
          ...cur.floors,
          [floorIndex]: {
            ...cur.floors[floorIndex],
            blueprint: {
              dataUrl,
              fileName: file.name,
              widthM: 12,
              aspectRatio,
              offsetX: 0,
              offsetZ: 1,
              rotationDeg: 0,
              opacity: 0.55,
              flipX: false,
            },
          },
        },
      }));
    } catch (err) {
      setBpError(err instanceof Error ? err.message : 'Erreur import image');
    }
    e.target.value = '';
  };

  const addRoom = () => {
    const id = uid('room');
    onUpdateLayout((cur) => ({
      ...cur,
      rooms: [
        ...cur.rooms,
        {
          id,
          name: `Pièce ${cur.rooms.filter((r) => r.floorIndex === floorIndex).length + 1}`,
          floorIndex,
          type: 'bedroom',
          x: 0,
          z: 0,
          width: 3.5,
          depth: 3.5,
          heated: true,
        },
      ],
    }));
    onSelect({ kind: 'room', id });
  };

  const addIndoorUnit = () => {
    const id = uid('iu');
    const floorRooms = layout.rooms.filter((r) => r.floorIndex === floorIndex && r.heated);
    const defaultRoom = floorRooms[0];
    const defaultOu =
      layout.outdoorUnits.find((o) => o.floorIndex === floorIndex) ?? layout.outdoorUnits[0];
    const load = defaultRoom ? audit.rooms.find((r) => r.roomId === defaultRoom.id) : undefined;
    const kw = pickCommercialIndoorKW(load?.designRequiredW ?? 2000);
    onUpdateLayout((cur) => ({
      ...cur,
      activeProposalKind: 'custom',
      indoorUnits: [
        ...cur.indoorUnits,
        {
          id,
          name: `Split ${defaultRoom?.name ?? 'Nouveau'}`,
          roomId: defaultRoom?.id ?? '',
          outdoorUnitId: defaultOu?.id ?? '',
          floorIndex,
          type: 'wall_split',
          ratedKW: kw,
          minPowerW: getIndoorMinPowerW(kw, (defaultOu?.maxPorts ?? 1) > 1),
          x: defaultRoom?.x ?? 0,
          z: defaultRoom?.z ?? 0,
          blowAngleDeg: 90,
          throwM: 4.5,
        },
      ],
    }));
    onSelect({ kind: 'indoor', id });
  };

  const addOutdoorZone = () => {
    const id = uid('zone');
    onUpdateLayout((cur) => ({
      ...cur,
      outdoorZones: [
        ...cur.outdoorZones,
        {
          id,
          name: floorIndex === 1 ? 'Toit plat (zone UE)' : 'Zone UE façade',
          floorIndex,
          mount: floorIndex === 1 ? 'flat_roof_main' : 'ground',
          x: 0,
          z: -4.8,
          elevationM: floorIndex === 1 ? 5.6 : 0.3,
          enabled: true,
        },
      ],
    }));
    onSelect({ kind: 'zone', id });
  };

  const addDrain = () => {
    const id = uid('drain');
    onUpdateLayout((cur) => ({
      ...cur,
      drains: [
        ...cur.drains,
        {
          id,
          name: `Évacuation ${cur.drains.length + 1}`,
          floorIndex,
          x: 0,
          z: -2,
        },
      ],
    }));
    onSelect({ kind: 'drain', id });
  };

  const addVmcExtract = () => {
    const id = uid('vmc');
    onUpdateLayout((cur) => ({
      ...cur,
      vmcExtracts: [
        ...cur.vmcExtracts,
        {
          id,
          name: `Extraction ${cur.vmcExtracts.length + 1}`,
          floorIndex,
          x: -2,
          z: -2,
        },
      ],
    }));
    onSelect({ kind: 'vmc', id });
  };

  const addOutdoorUnit = () => {
    const id = uid('ou');
    const defaultMount: OutdoorMountType = floorIndex === 1 ? 'flat_roof_main' : 'ground';
    const preset = getMountPresetPosition(scenario, defaultMount);
    onUpdateLayout((cur) => ({
      ...cur,
      activeProposalKind: 'custom',
      outdoorUnits: [
        ...cur.outdoorUnits,
        {
          id,
          name: `UE ${cur.outdoorUnits.length + 1} (${defaultMount === 'flat_roof_main' ? 'Toit R+1' : 'Sol RDC'})`,
          floorIndex: preset.floorIndex,
          mount: defaultMount,
          x: preset.x,
          z: preset.z,
          elevationM: preset.elevationM,
          ratedHeatKW: 6.0,
          ratedCoolKW: 5.2,
          minPowerW: 1300,
          maxPorts: 3,
        },
      ],
    }));
    onSelect({ kind: 'outdoor', id });
  };

  const handleAnalyzeBlueprint = async () => {
    if (!blueprint) return;
    setIsAnalyzing(true);
    setBpError(null);
    setBpStatus(null);
    try {
      const res = await analyzeBlueprintImage(blueprint, scenario, floorIndex, {
        wallThreshold,
      });
      if (res.rooms.length === 0) {
        setBpError(
          'Aucune pièce fermée détectée. Essayez d’ajuster le curseur « Sensibilité murs » ou utilisez la Baguette magique.'
        );
      } else {
        onUpdateLayout((cur) => ({
          ...cur,
          activeProposalKind: 'custom',
          rooms: [
            ...cur.rooms.filter((r) => r.floorIndex !== floorIndex),
            ...res.rooms,
          ],
          doors: [
            ...(cur.doors ?? []).filter((d) => d.floorIndex !== floorIndex),
            ...res.doors,
          ],
        }));
        setBpStatus(
          `${res.rooms.length} pièce(s) et ${res.doors.length} porte(s) créées automatiquement sur ${
            floorIndex === 0 ? 'le RDC' : 'le R+1'
          }.`
        );
      }
    } catch (err) {
      setBpError(err instanceof Error ? err.message : 'Erreur d’analyse du plan');
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Objet actuellement sélectionné
  const selRoom =
    selected?.kind === 'room' ? layout.rooms.find((r) => r.id === selected.id) : undefined;
  const selRoomLoad = selRoom ? audit.rooms.find((r) => r.roomId === selRoom.id) : undefined;
  const selDoor =
    selected?.kind === 'door' ? (layout.doors ?? []).find((d) => d.id === selected.id) : undefined;
  const selIu =
    selected?.kind === 'indoor' ? layout.indoorUnits.find((u) => u.id === selected.id) : undefined;
  const selIuAudit = selIu ? audit.indoorAudits.find((a) => a.unitId === selIu.id) : undefined;
  const selOu =
    selected?.kind === 'outdoor'
      ? layout.outdoorUnits.find((u) => u.id === selected.id)
      : undefined;
  const selOuAudit = selOu ? audit.outdoorAudits.find((a) => a.unitId === selOu.id) : undefined;
  const selZone =
    selected?.kind === 'zone' ? layout.outdoorZones.find((z) => z.id === selected.id) : undefined;
  const selDrain =
    selected?.kind === 'drain' ? layout.drains.find((d) => d.id === selected.id) : undefined;
  const selVmc =
    selected?.kind === 'vmc' ? layout.vmcExtracts.find((v) => v.id === selected.id) : undefined;

  return (
    <aside className="w-[390px] xl:w-[420px] shrink-0 h-full bg-slate-950 border-l border-slate-800 flex flex-col">
      {/* Onglets panneau droit */}
      <div className="p-2 border-b border-slate-800 bg-slate-900/60">
        <div className="grid grid-cols-4 gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
          <button
            onClick={() => setTab('proposals')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-md text-[10px] font-medium transition-colors whitespace-nowrap ${
              tab === 'proposals'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Propositions
          </button>
          <button
            onClick={() => setTab('elements')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-md text-[10px] font-medium transition-colors whitespace-nowrap ${
              tab === 'elements'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            Éléments
          </button>
          <button
            onClick={() => setTab('floor')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-md text-[10px] font-medium transition-colors whitespace-nowrap ${
              tab === 'floor'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Plan &amp; Étage
          </button>
          <button
            onClick={() => setTab('hardware')}
            title="Choix Matériel (Daikin & Hitachi)"
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-md text-[10px] font-medium transition-colors whitespace-nowrap ${
              tab === 'hardware'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            Choix Matériel
          </button>
        </div>
      </div>

      {/* Corps scrollable */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* --- ONGLET 1 : PROPOSITIONS & AUDIT --- */}
        {tab === 'proposals' && (
          <>
            {/* Synthèse installation actuelle */}
            <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-sky-400">
                  Installation active
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-mono font-bold border ${
                    audit.score100 >= 80
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : audit.score100 >= 60
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                      : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                  }`}
                >
                  Score {audit.score100}/100
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5 font-mono text-center">
                <div className="bg-slate-950/70 border border-slate-800 rounded p-1.5">
                  <div className="text-[10px] text-slate-400">UE / UI</div>
                  <div className="text-xs font-bold text-white">
                    {audit.totalOutdoorUnits} / {audit.totalIndoorUnits}
                  </div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded p-1.5">
                  <div className="text-[10px] text-slate-400">Puiss. UE</div>
                  <div className="text-xs font-bold text-orange-300">
                    {audit.totalOutdoorKW.toFixed(1)} kW
                  </div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded p-1.5">
                  <div className="text-[10px] text-slate-400">Liaisons</div>
                  <div className="text-xs font-bold text-sky-300">
                    {audit.totalPipeLengthM.toFixed(0)} m
                  </div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded p-1.5">
                  <div className="text-[10px] text-slate-400">Pompes</div>
                  <div
                    className={`text-xs font-bold ${
                      audit.pumpsNeededCount === 0 ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {audit.pumpsNeededCount}
                  </div>
                </div>
              </div>

              {/* Action rapide de modulation anti-surpuissance sur toute la maison */}
              {(() => {
                const hasOversized =
                  audit.indoorAudits.some((a) => a.oversizedRisk || a.shortCycleRisk || a.coverageRatio > 1.6) ||
                  audit.outdoorAudits.some((a) => a.oversizedRisk || a.oversizeRatio > 1.55);
                const hasAnyModulated =
                  layout.indoorUnits.some((u) => clampPowerLimitPct(u.powerLimitPct) < 100) ||
                  layout.outdoorUnits.some((u) => clampPowerLimitPct(u.powerLimitPct) < 100);
                if (!hasOversized && !hasAnyModulated) return null;
                return (
                  <div className="flex items-center gap-1.5 pt-1 border-t border-slate-800/80">
                    {hasOversized && (
                      <button
                        onClick={() =>
                          onUpdateLayout((cur) => autoModulateOversizedLayout(cur, audit))
                        }
                        className="flex-1 py-1.5 px-2 rounded-lg text-[11px] font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 transition-colors"
                        title="Module automatiquement (Demand Control 40–100 %) les UE et UI en surpuissance tout en gardant +15 % de marge"
                      >
                        Auto-moduler UE/UI en surpuissance
                      </button>
                    )}
                    {hasAnyModulated && (
                      <button
                        onClick={() =>
                          onUpdateLayout((cur) => ({
                            ...cur,
                            activeProposalKind: 'custom',
                            outdoorUnits: cur.outdoorUnits.map((o) => ({
                              ...o,
                              powerLimitPct: 100,
                            })),
                            indoorUnits: cur.indoorUnits.map((u) => ({
                              ...u,
                              powerLimitPct: 100,
                            })),
                          }))
                        }
                        className="py-1.5 px-2 rounded-lg text-[10px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 shrink-0"
                        title="Remettre toutes les UE et UI à 100 % de leur puissance nominale"
                      >
                        100 %
                      </button>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Diagnostic portée & homogénéité thermique (simulation 2D PAC + VMC) */}
            {airflowSim && airflowSim.roomStats.length > 0 && (
              <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[11px] font-semibold uppercase tracking-wider ${
                      !airflowSim.pacActive ? 'text-rose-400' : 'text-sky-400'
                    }`}
                  >
                    {!airflowSim.pacActive
                      ? `Surchauffe sans clim (${floorIndex === 0 ? 'RDC' : 'R+1'})`
                      : `Portée thermique (${airflowSim.season === 'winter' ? 'Hiver' : 'Été'} · ${
                          floorIndex === 0 ? 'RDC' : 'R+1'
                        })`}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">
                    {!airflowSim.pacActive
                      ? `Jour ${airflowSim.exteriorTempC.toFixed(0)}° / Nuit ${airflowSim.summerNightMinC.toFixed(0)}° · ${
                          airflowSim.heatwaveDuration === 'prolonged' ? '5 j' : '4–5 h'
                        }`
                      : airflowSim.season === 'winter'
                      ? `Consigne ${airflowSim.setpointC}°C · PAC ${Math.round(
                          airflowSim.winterColdDeratingFactor * 100
                        )}% à ${airflowSim.exteriorTempC}°C`
                      : `Consigne ${airflowSim.setpointC}°C`}
                    {airflowSim.season === 'summer'
                      ? airflowSim.shuttersClosed
                        ? ' · Volets ferm.'
                        : ' · Volets ouv.'
                      : ''}
                    {' · '}Portes {airflowSim.doorsOpen ? 'ouv.' : 'ferm.'}
                  </span>
                </div>

                {/* Synthèse Effet Cheminée 2,5D (RDC ↔ R+1 par trémie d'escalier) */}
                {airflowSim.stackEffect?.enabled && (
                  <div className="px-2 py-1.5 rounded-lg bg-orange-950/35 border border-orange-500/35 text-[10.5px] space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-orange-300">
                        Effet cheminée 2,5D (trémie {airflowSim.stackEffect.openingAreaM2.toFixed(1)}{' '}
                        m²)
                      </span>
                      <span className="font-mono font-bold text-orange-200">
                        {airflowSim.stackEffect.heatTransferRdcToR1W >= 0 ? '↑ +' : '↓ '}
                        {airflowSim.stackEffect.heatTransferRdcToR1W} W
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[9.5px] text-slate-300 font-mono">
                      <span>
                        RDC {airflowSim.stackEffect.rdcStairTempC.toFixed(1)}° → R+1{' '}
                        {airflowSim.stackEffect.r1StairTempC.toFixed(1)}°
                      </span>
                      <span className="text-slate-400">
                        {airflowSim.stackEffect.regime === 'buoyancy_up'
                          ? `Tirage ~${airflowSim.stackEffect.buoyancyFlowM3h} m³/h`
                          : airflowSim.stackEffect.regime === 'stratified'
                          ? 'Stratifié (stable)'
                          : 'Équilibre'}
                      </span>
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  {airflowSim.roomStats.map((st) => (
                    <button
                      key={st.roomId}
                      onClick={() => onSelect({ kind: 'room', id: st.roomId })}
                      className="w-full flex items-center justify-between px-2 py-1 rounded bg-slate-950/70 hover:bg-slate-800/70 border border-slate-800/80 text-[11px] transition-colors"
                    >
                      <span className="truncate text-slate-200 font-medium">{st.roomName}</span>
                      <span className="flex items-center gap-1.5 font-mono shrink-0 ml-2">
                        <span className="text-slate-300">{st.avgTempC.toFixed(1)}°</span>
                        <span className="text-[10px] text-slate-500">
                          ({airflowSim.season === 'winter' ? 'min' : 'max'}{' '}
                          {st.worstTempC.toFixed(1)}°)
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                            st.status === 'good'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : st.status === 'marginal'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {st.status === 'good'
                            ? 'OK'
                            : st.status === 'marginal'
                            ? !airflowSim.pacActive
                              ? 'Chaud'
                              : 'Limite'
                            : airflowSim.season === 'winter'
                            ? 'Froid'
                            : !airflowSim.pacActive
                            ? 'Surchauffe'
                            : 'Chaud'}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>

                {airflowSim.worstFloorPoint && (
                  <div className="text-[10px] text-slate-400 pt-1 border-t border-slate-800 flex items-center justify-between">
                    <span>
                      Recoin critique :{' '}
                      <strong className="text-slate-200">
                        {airflowSim.worstFloorPoint.roomName}
                      </strong>
                    </span>
                    <span className="font-mono text-sky-300">
                      {airflowSim.worstFloorPoint.tempC.toFixed(1)}°C (Δ{' '}
                      {airflowSim.maxDeltaC.toFixed(1)}°C)
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* 3 Architectures automatiques comparées */}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                3 architectures proposées (Hiver ×{scenario.heatPump.sizingFactor.toFixed(2)} &amp; Été)
              </div>
              {proposals.map((prop) => {
                const isActive = layout.activeProposalKind === prop.kind;
                return (
                  <div
                    key={prop.kind}
                    className={`rounded-xl border p-3 space-y-2 transition-colors ${
                      isActive
                        ? 'bg-sky-950/30 border-sky-500/60'
                        : 'bg-slate-900/70 border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-white">{prop.title}</div>
                        <div className="text-[11px] text-slate-400">{prop.subtitle}</div>
                      </div>
                      <span className="text-xs font-mono font-bold text-sky-300 shrink-0">
                        {prop.audit.score100}/100
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono bg-slate-950/70 rounded-lg px-2 py-1.5 text-slate-300">
                      <span>
                        {prop.audit.totalOutdoorUnits} UE · {prop.audit.totalIndoorUnits} UI
                      </span>
                      <span className="text-center text-orange-300">
                        UE {prop.audit.totalOutdoorKW.toFixed(1)} kW
                      </span>
                      <span className="text-right text-sky-300">
                        Frigo {prop.audit.totalPipeLengthM.toFixed(0)} m
                      </span>
                    </div>

                    <ul className="space-y-0.5 text-[11px] text-slate-300">
                      {prop.pros.map((p, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <span className="text-emerald-400">+</span>
                          <span>{p}</span>
                        </li>
                      ))}
                      {prop.cons.map((c, i) => (
                        <li key={i} className="flex items-start gap-1.5 text-slate-400">
                          <span className="text-amber-400">–</span>
                          <span>{c}</span>
                        </li>
                      ))}
                    </ul>

                    <button
                      onClick={() => onApplyProposal(prop)}
                      className={`w-full py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        isActive
                          ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                          : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                      }`}
                    >
                      {isActive ? 'Ré-appliquer cette proposition' : 'Appliquer sur le plan'}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Alertes techniques de l'installation active */}
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Vérifications techniques ({audit.allAlerts.length})
              </div>
              {audit.allAlerts.length === 0 ? (
                <div className="flex items-center gap-2 bg-emerald-950/30 border border-emerald-500/30 rounded-lg p-3 text-xs text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  Aucune alerte : puissances, liaisons, condensats et flux VMC sont cohérents.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {audit.allAlerts.map((al) => (
                    <div
                      key={al.id}
                      onClick={() => {
                        if (al.floorIndex !== undefined) onChangeFloor(al.floorIndex);
                      }}
                      className={`rounded-lg border p-2.5 text-xs cursor-pointer ${
                        al.severity === 'critical'
                          ? 'bg-rose-950/30 border-rose-500/40 text-rose-200'
                          : al.severity === 'warning'
                          ? 'bg-amber-950/30 border-amber-500/40 text-amber-200'
                          : 'bg-slate-900 border-slate-700 text-slate-300'
                      }`}
                    >
                      <div className="font-semibold flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{al.title}</span>
                      </div>
                      <p className="text-[11px] opacity-85 mt-0.5">{al.detail}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* --- ONGLET 2 : ÉLÉMENTS & ÉDITION --- */}
        {tab === 'elements' && (
          <>
            {/* Barre d'ajout rapide */}
            <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-2.5 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Ajouter sur {floorIndex === 0 ? 'le RDC' : 'le R+1'}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={addRoom}
                  className="flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                >
                  <Plus className="w-3.5 h-3.5 text-sky-400" />
                  Pièce / Zone
                </button>
                <button
                  onClick={() =>
                    onChangeToolMode(toolMode === 'add_door' ? 'select' : 'add_door')
                  }
                  className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    toolMode === 'add_door'
                      ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                  }`}
                >
                  <DoorOpen className="w-3.5 h-3.5" />
                  {toolMode === 'add_door' ? 'Cliquer un mur…' : 'Porte / Passage'}
                </button>
                <button
                  onClick={addIndoorUnit}
                  className="flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                >
                  <Plus className="w-3.5 h-3.5 text-sky-400" />
                  Split / UI
                </button>
                <button
                  onClick={addOutdoorUnit}
                  className="flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                >
                  <Plus className="w-3.5 h-3.5 text-orange-400" />
                  Unité Ext. (UE)
                </button>
                <button
                  onClick={addOutdoorZone}
                  className="flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                >
                  <Plus className="w-3.5 h-3.5 text-amber-400" />
                  Zone UE / Toit
                </button>
                <button
                  onClick={addDrain}
                  className="flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                >
                  <Droplets className="w-3.5 h-3.5 text-cyan-400" />
                  Évac. condensat
                </button>
                <button
                  onClick={addVmcExtract}
                  className="col-span-2 flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                >
                  <Wind className="w-3.5 h-3.5 text-emerald-400" />
                  Bouche d'extraction VMC (pièce humide)
                </button>
              </div>
            </div>

            {/* Éditeur contextuel de l'élément sélectionné */}
            {selRoom && selRoomLoad && (
              <div className="bg-slate-900/90 border border-sky-500/40 rounded-xl p-3 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sky-300 uppercase text-[11px]">
                    Pièce ({selRoom.floorIndex === 0 ? 'RDC' : 'R+1'})
                  </span>
                  <button
                    onClick={() => {
                      onUpdateLayout((cur) => ({
                        ...cur,
                        rooms: cur.rooms.filter((r) => r.id !== selRoom.id),
                      }));
                      onSelect(null);
                    }}
                    className="text-rose-400 hover:text-rose-300 flex items-center gap-1 text-[11px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Supprimer
                  </button>
                </div>

                <input
                  type="text"
                  value={selRoom.name}
                  onChange={(e) =>
                    onUpdateLayout((cur) => ({
                      ...cur,
                      rooms: cur.rooms.map((r) =>
                        r.id === selRoom.id ? { ...r, name: e.target.value } : r
                      ),
                    }))
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 font-semibold text-white"
                />

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Type de pièce</label>
                    <select
                      value={selRoom.type}
                      onChange={(e) =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          rooms: cur.rooms.map((r) =>
                            r.id === selRoom.id
                              ? { ...r, type: e.target.value as RoomUsageType }
                              : r
                          ),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1"
                    >
                      {Object.entries(ROOM_TYPE_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end pb-1">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selRoom.heated}
                        onChange={(e) =>
                          onUpdateLayout((cur) => ({
                            ...cur,
                            rooms: cur.rooms.map((r) =>
                              r.id === selRoom.id ? { ...r, heated: e.target.checked } : r
                            ),
                          }))
                        }
                        className="rounded border-slate-600 bg-slate-950 text-sky-500"
                      />
                      <span>Zone chauffée / clim.</span>
                    </label>
                  </div>
                </div>

                {/* Dimensions */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Largeur X (m)</label>
                    <input
                      type="number"
                      step={0.1}
                      min={1}
                      max={20}
                      value={selRoom.width}
                      onChange={(e) =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          rooms: cur.rooms.map((r) =>
                            r.id === selRoom.id
                              ? { ...r, width: Math.max(1, parseFloat(e.target.value) || 1) }
                              : r
                          ),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">
                      Profondeur Z (m)
                    </label>
                    <input
                      type="number"
                      step={0.1}
                      min={1}
                      max={20}
                      value={selRoom.depth}
                      onChange={(e) =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          rooms: cur.rooms.map((r) =>
                            r.id === selRoom.id
                              ? { ...r, depth: Math.max(1, parseFloat(e.target.value) || 1) }
                              : r
                          ),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono"
                    />
                  </div>
                </div>

                {selRoom.type === 'stairwell' && (
                  <button
                    onClick={() => {
                      const otherFloor: FloorIndex = selRoom.floorIndex === 0 ? 1 : 0;
                      onUpdateLayout((cur) => {
                        const existing = cur.rooms.find(
                          (r) => r.floorIndex === otherFloor && r.type === 'stairwell'
                        );
                        if (existing) {
                          return {
                            ...cur,
                            rooms: cur.rooms.map((r) =>
                              r.id === existing.id
                                ? {
                                    ...r,
                                    x: selRoom.x,
                                    z: selRoom.z,
                                    width: selRoom.width,
                                    depth: selRoom.depth,
                                  }
                                : r
                            ),
                          };
                        }
                        return {
                          ...cur,
                          rooms: [
                            ...cur.rooms,
                            {
                              ...selRoom,
                              id: uid('stair'),
                              floorIndex: otherFloor,
                              name: `${selRoom.name} (${otherFloor === 0 ? 'RDC' : 'R+1'})`,
                            },
                          ],
                        };
                      });
                    }}
                    className="w-full py-1.5 rounded-lg text-[11px] font-semibold bg-purple-500/20 hover:bg-purple-500/30 text-purple-200 border border-purple-500/40 transition-colors"
                  >
                    Synchroniser la trémie escalier sur {selRoom.floorIndex === 0 ? 'le R+1' : 'le RDC'}
                  </button>
                )}

                {/* Bilan thermique de cette pièce */}
                <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-2.5 space-y-1 font-mono text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Surface :</span>
                    <span className="text-white">{selRoomLoad.areaM2.toFixed(1)} m²</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-amber-300">Besoin Hiver (×séc.) :</span>
                    <span className="text-amber-300 font-bold">
                      {Math.round(selRoomLoad.winterRequiredW)} W (perte{' '}
                      {Math.round(selRoomLoad.winterLossW)} W)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-cyan-300">Besoin Été (pic ×1,1) :</span>
                    <span className="text-cyan-300 font-bold">
                      {Math.round(selRoomLoad.summerRequiredW)} W
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-emerald-300">Entrées d'air VMC :</span>
                    <span>{selRoomLoad.airInletTotalM3h} m³/h</span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-slate-800 text-sky-300">
                    <span>Calibre conseillé :</span>
                    <strong>{selRoomLoad.recommendedUnitKW.toFixed(1)} kW</strong>
                  </div>
                </div>
              </div>
            )}

            {selDoor && (
              <div className="bg-slate-900/90 border border-amber-500/40 rounded-xl p-3 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-300 uppercase text-[11px]">
                    Porte / Passage ({selDoor.floorIndex === 0 ? 'RDC' : 'R+1'})
                  </span>
                  <button
                    onClick={() => {
                      onUpdateLayout((cur) => ({
                        ...cur,
                        doors: (cur.doors ?? []).filter((d) => d.id !== selDoor.id),
                      }));
                      onSelect(null);
                    }}
                    className="text-rose-400 hover:text-rose-300 flex items-center gap-1 text-[11px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Supprimer
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Type d’ouverture</label>
                    <select
                      value={selDoor.kind}
                      onChange={(e) =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          doors: (cur.doors ?? []).map((d) =>
                            d.id === selDoor.id
                              ? {
                                  ...d,
                                  kind: e.target.value as InteriorDoorKind,
                                  widthM: e.target.value === 'open_arch' ? Math.max(1.4, d.widthM) : 0.83,
                                }
                              : d
                          ),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1"
                    >
                      <option value="door">Porte battante</option>
                      <option value="open_arch">Passage ouvert (sans porte)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Largeur (m)</label>
                    <input
                      type="number"
                      step={0.1}
                      min={0.6}
                      max={5}
                      value={selDoor.widthM}
                      onChange={(e) =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          doors: (cur.doors ?? []).map((d) =>
                            d.id === selDoor.id
                              ? { ...d, widthM: Math.max(0.6, parseFloat(e.target.value) || 0.83) }
                              : d
                          ),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono"
                    />
                  </div>
                </div>

                {selDoor.kind === 'door' && (
                  <div className="space-y-1.5 pt-1 border-t border-slate-800">
                    <label className="block text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                      État de cette porte (simulation flux)
                    </label>
                    <div className="grid grid-cols-3 gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateLayout((cur) => ({
                            ...cur,
                            doors: (cur.doors ?? []).map((d) =>
                              d.id === selDoor.id ? { ...d, isClosed: null } : d
                            ),
                          }))
                        }
                        className={`py-1 rounded text-[11px] font-medium transition-colors ${
                          selDoor.isClosed == null
                            ? 'bg-slate-700 text-white font-semibold'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Global
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateLayout((cur) => ({
                            ...cur,
                            doors: (cur.doors ?? []).map((d) =>
                              d.id === selDoor.id ? { ...d, isClosed: false } : d
                            ),
                          }))
                        }
                        className={`py-1 rounded text-[11px] font-medium transition-colors ${
                          selDoor.isClosed === false
                            ? 'bg-emerald-500 text-slate-950 font-semibold'
                            : 'text-slate-400 hover:text-emerald-300'
                        }`}
                      >
                        Ouverte
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateLayout((cur) => ({
                            ...cur,
                            doors: (cur.doors ?? []).map((d) =>
                              d.id === selDoor.id ? { ...d, isClosed: true } : d
                            ),
                          }))
                        }
                        className={`py-1 rounded text-[11px] font-medium transition-colors ${
                          selDoor.isClosed === true
                            ? 'bg-rose-500 text-white font-semibold'
                            : 'text-slate-400 hover:text-rose-300'
                        }`}
                      >
                        Fermée
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between text-[11px] bg-slate-950/70 border border-slate-800 rounded-lg px-2.5 py-2">
                  <span className="text-slate-400">Relie :</span>
                  <span className="text-slate-200 font-medium truncate ml-2">
                    {layout.rooms.find((r) => r.id === selDoor.roomAId)?.name ?? '—'} ↔{' '}
                    {layout.rooms.find((r) => r.id === selDoor.roomBId)?.name ?? '—'}
                  </span>
                </div>
                <button
                  onClick={() =>
                    onUpdateLayout((cur) => ({
                      ...cur,
                      doors: (cur.doors ?? []).map((d) =>
                        d.id === selDoor.id
                          ? {
                              ...d,
                              orientation:
                                d.orientation === 'horizontal' ? 'vertical' : 'horizontal',
                            }
                          : d
                      ),
                    }))
                  }
                  className="w-full py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
                >
                  Pivoter H / V (actuellement{' '}
                  {selDoor.orientation === 'horizontal' ? 'Horizontal' : 'Vertical'})
                </button>
              </div>
            )}

            {selIu && selIuAudit && (
              <div className="bg-slate-900/90 border border-sky-500/40 rounded-xl p-3 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sky-300 uppercase text-[11px]">
                    Unité Intérieure (UI)
                  </span>
                  <button
                    onClick={() => {
                      onUpdateLayout((cur) => ({
                        ...cur,
                        activeProposalKind: 'custom',
                        indoorUnits: cur.indoorUnits.filter((u) => u.id !== selIu.id),
                      }));
                      onSelect(null);
                    }}
                    className="text-rose-400 hover:text-rose-300 flex items-center gap-1 text-[11px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Supprimer
                  </button>
                </div>

                <input
                  type="text"
                  value={selIu.name}
                  onChange={(e) =>
                    onUpdateLayout((cur) => ({
                      ...cur,
                      indoorUnits: cur.indoorUnits.map((u) =>
                        u.id === selIu.id ? { ...u, name: e.target.value } : u
                      ),
                    }))
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 font-semibold text-white"
                />

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Type d'unité</label>
                    <select
                      value={selIu.type}
                      onChange={(e) =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          activeProposalKind: 'custom',
                          indoorUnits: cur.indoorUnits.map((u) =>
                            u.id === selIu.id
                              ? { ...u, type: e.target.value as IndoorUnitType }
                              : u
                          ),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1"
                    >
                      <option value="wall_split">Split mural</option>
                      <option value="console">Console basse</option>
                      <option value="ducted">Gainable (faux-plafond)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">
                      Calibre commercial
                    </label>
                    <select
                      value={selIu.ratedKW}
                      onChange={(e) => {
                        const kw = parseFloat(e.target.value);
                        const parentOu = layout.outdoorUnits.find(
                          (o) => o.id === selIu.outdoorUnitId
                        );
                        onUpdateLayout((cur) => ({
                          ...cur,
                          activeProposalKind: 'custom',
                          indoorUnits: cur.indoorUnits.map((u) =>
                            u.id === selIu.id
                              ? {
                                  ...u,
                                  ratedKW: kw,
                                  minPowerW: getIndoorMinPowerW(kw, (parentOu?.maxPorts ?? 1) > 1),
                                }
                              : u
                          ),
                        }));
                      }}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-sky-300"
                    >
                      {INDOOR_CALIBERS_KW.map((c) => (
                        <option key={c} value={c}>
                          {c.toFixed(1)} kW
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">
                      Pièce d’installation (pose)
                    </label>
                    <select
                      value={selIu.roomId}
                      onChange={(e) => {
                        const nextRoomId = e.target.value;
                        onUpdateLayout((cur) => ({
                          ...cur,
                          activeProposalKind: 'custom',
                          indoorUnits: cur.indoorUnits.map((u) => {
                            if (u.id !== selIu.id) return u;
                            const prevServed = getIndoorServedRoomIds(u).filter(
                              (id) => id !== u.roomId
                            );
                            const nextServed = Array.from(new Set([nextRoomId, ...prevServed]));
                            return { ...u, roomId: nextRoomId, servedRoomIds: nextServed };
                          }),
                        }));
                      }}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1"
                    >
                      {layout.rooms
                        .filter((r) => r.floorIndex === selIu.floorIndex)
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">
                      UE extérieure reliée
                    </label>
                    <select
                      value={selIu.outdoorUnitId}
                      onChange={(e) =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          activeProposalKind: 'custom',
                          indoorUnits: cur.indoorUnits.map((u) =>
                            u.id === selIu.id ? { ...u, outdoorUnitId: e.target.value } : u
                          ),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1"
                    >
                      {layout.outdoorUnits.map((ou) => (
                        <option key={ou.id} value={ou.id}>
                          {ou.name} ({ou.ratedHeatKW} kW)
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Attribution multi-pièces : choisir quelles pièces de l'étage cette UI couvre */}
                {(() => {
                  const floorRooms = layout.rooms.filter(
                    (r) => r.floorIndex === selIu.floorIndex && r.heated
                  );
                  const servedSet = new Set(getIndoorServedRoomIds(selIu));
                  const recommendedKW = pickCommercialIndoorKW(selIuAudit.roomLoadW);
                  const needsResize = Math.abs(recommendedKW - selIu.ratedKW) >= 0.4;

                  return (
                    <div className="space-y-1.5 pt-1.5 border-t border-slate-800">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                          Pièces couvertes ({selIuAudit.servedRoomCount} ·{' '}
                          {selIuAudit.servedAreaM2.toFixed(0)} m²)
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              const allIds = floorRooms.map((r) => r.id);
                              onUpdateLayout((cur) => ({
                                ...cur,
                                activeProposalKind: 'custom',
                                indoorUnits: cur.indoorUnits.map((u) =>
                                  u.id === selIu.id ? { ...u, servedRoomIds: allIds } : u
                                ),
                              }));
                            }}
                            className="px-1.5 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 text-[10px] font-semibold"
                          >
                            Tout le {selIu.floorIndex === 0 ? 'RDC' : 'R+1'}
                          </button>
                          {servedSet.size > 1 && (
                            <button
                              onClick={() =>
                                onUpdateLayout((cur) => ({
                                  ...cur,
                                  activeProposalKind: 'custom',
                                  indoorUnits: cur.indoorUnits.map((u) =>
                                    u.id === selIu.id ? { ...u, servedRoomIds: [u.roomId] } : u
                                  ),
                                }))
                              }
                              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px]"
                            >
                              Pièce seule
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="max-h-32 overflow-y-auto space-y-1 pr-0.5">
                        {floorRooms.map((r) => {
                          const isInstallRoom = r.id === selIu.roomId;
                          const isChecked = servedSet.has(r.id);
                          const rLoad = audit.rooms.find((rl) => rl.roomId === r.id);
                          return (
                            <label
                              key={r.id}
                              className={`flex items-center justify-between px-2 py-1 rounded border text-[11px] cursor-pointer transition-colors ${
                                isChecked
                                  ? 'bg-sky-500/15 border-sky-500/40 text-white'
                                  : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              <span className="flex items-center gap-2 truncate">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  disabled={isInstallRoom}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    onUpdateLayout((cur) => ({
                                      ...cur,
                                      activeProposalKind: 'custom',
                                      indoorUnits: cur.indoorUnits.map((u) => {
                                        if (u.id !== selIu.id) return u;
                                        const curIds = new Set(getIndoorServedRoomIds(u));
                                        if (checked) curIds.add(r.id);
                                        else if (r.id !== u.roomId) curIds.delete(r.id);
                                        return { ...u, servedRoomIds: Array.from(curIds) };
                                      }),
                                    }));
                                  }}
                                  className="rounded border-slate-600 bg-slate-950 text-sky-500"
                                />
                                <span className="truncate">
                                  {r.name}
                                  {isInstallRoom && (
                                    <span className="ml-1 text-[9px] text-sky-300">(pose)</span>
                                  )}
                                </span>
                              </span>
                              <span className="font-mono text-[10px] text-slate-300 shrink-0 ml-1">
                                {((rLoad?.designRequiredW ?? 0) / 1000).toFixed(1)} kW
                              </span>
                            </label>
                          );
                        })}
                      </div>

                      {needsResize && (
                        <button
                          onClick={() => {
                            const parentOu = layout.outdoorUnits.find(
                              (o) => o.id === selIu.outdoorUnitId
                            );
                            onUpdateLayout((cur) => ({
                              ...cur,
                              activeProposalKind: 'custom',
                              indoorUnits: cur.indoorUnits.map((u) =>
                                u.id === selIu.id
                                  ? {
                                      ...u,
                                      ratedKW: recommendedKW,
                                      minPowerW: getIndoorMinPowerW(
                                        recommendedKW,
                                        (parentOu?.maxPorts ?? 1) > 1
                                      ),
                                    }
                                  : u
                              ),
                            }));
                          }}
                          className="w-full py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 text-[11px] font-semibold"
                        >
                          Adapter le calibre à la zone : {recommendedKW.toFixed(1)} kW conseillés
                        </button>
                      )}
                    </div>
                  );
                })()}

                {selIu.type !== 'ducted' && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                        <span>Orientation soufflage</span>
                        <span className="font-mono text-sky-300">{selIu.blowAngleDeg}°</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={355}
                        step={5}
                        value={selIu.blowAngleDeg}
                        onChange={(e) =>
                          onUpdateLayout((cur) => ({
                            ...cur,
                            indoorUnits: cur.indoorUnits.map((u) =>
                              u.id === selIu.id
                                ? { ...u, blowAngleDeg: parseInt(e.target.value, 10) }
                                : u
                            ),
                          }))
                        }
                        className="w-full"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                        <span>Portée du jet</span>
                        <span className="font-mono text-sky-300">{selIu.throwM.toFixed(1)} m</span>
                      </div>
                      <input
                        type="range"
                        min={2.5}
                        max={8.0}
                        step={0.5}
                        value={selIu.throwM}
                        onChange={(e) =>
                          onUpdateLayout((cur) => ({
                            ...cur,
                            indoorUnits: cur.indoorUnits.map((u) =>
                              u.id === selIu.id
                                ? { ...u, throwM: parseFloat(e.target.value) }
                                : u
                            ),
                          }))
                        }
                        className="w-full"
                      />
                    </div>
                  </div>
                )}

                {/* Attribution de l'évacuation des condensats pour ce split */}
                <div className="space-y-1.5 pt-1.5 border-t border-slate-800">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] uppercase tracking-wider text-cyan-300 font-semibold">
                      Évacuation des condensats
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          activeProposalKind: 'custom',
                          indoorUnits: cur.indoorUnits.map((u) => ({
                            ...u,
                            drainModeOverride: 'gravity_garden',
                          })),
                        }))
                      }
                      title="Définir une évacuation gravitaire vers le jardin pour tous les splits de la maison"
                      className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35"
                    >
                      Tous → jardin
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-1.5">
                    <select
                      value={
                        selIu.drainModeOverride ??
                        (selIu.drainPointId ? 'gravity_drain' : 'auto')
                      }
                      onChange={(e) => {
                        const mode = e.target.value as CondensateDrainOverride;
                        onUpdateLayout((cur) => ({
                          ...cur,
                          activeProposalKind: 'custom',
                          indoorUnits: cur.indoorUnits.map((u) =>
                            u.id === selIu.id
                              ? {
                                  ...u,
                                  drainModeOverride: mode,
                                  drainPointId:
                                    mode === 'gravity_drain'
                                      ? u.drainPointId ?? cur.drains[0]?.id ?? null
                                      : mode === 'auto'
                                      ? null
                                      : u.drainPointId ?? null,
                                }
                              : u
                          ),
                        }));
                      }}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100"
                    >
                      <option value="auto">Automatique (mur ext. ou chute proche)</option>
                      <option value="gravity_garden">
                        Gravitaire vers le jardin / extérieur (sans pompe)
                      </option>
                      <option value="gravity_drain">
                        Relier à un point d’évacuation précis…
                      </option>
                      <option value="condensate_pump">Pompe de relevage</option>
                    </select>

                    {((selIu.drainModeOverride ?? 'auto') === 'gravity_drain' ||
                      selIu.drainModeOverride === 'gravity_garden' ||
                      Boolean(selIu.drainPointId)) && (
                      <div className="flex items-center gap-1.5">
                        <select
                          value={selIu.drainPointId ?? ''}
                          onChange={(e) => {
                            const nextDrainId = e.target.value || null;
                            onUpdateLayout((cur) => ({
                              ...cur,
                              activeProposalKind: 'custom',
                              indoorUnits: cur.indoorUnits.map((u) =>
                                u.id === selIu.id
                                  ? {
                                      ...u,
                                      drainPointId: nextDrainId,
                                      drainModeOverride:
                                        nextDrainId && (u.drainModeOverride ?? 'auto') === 'auto'
                                          ? 'gravity_drain'
                                          : u.drainModeOverride,
                                    }
                                  : u
                              ),
                            }));
                          }}
                          className="flex-1 bg-slate-950 border border-cyan-500/40 rounded px-2 py-1 text-[11px] text-cyan-200"
                        >
                          <option value="">
                            {selIu.drainModeOverride === 'gravity_garden'
                              ? 'Direct jardin (sans point dédié)'
                              : '— Choisir un point d’évacuation —'}
                          </option>
                          {layout.drains.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name} ({d.floorIndex === 0 ? 'RDC' : 'R+1'})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            const newId = uid('drain');
                            onUpdateLayout((cur) => ({
                              ...cur,
                              activeProposalKind: 'custom',
                              drains: [
                                ...cur.drains,
                                {
                                  id: newId,
                                  name: `Évac. Jardin (${selIu.name})`,
                                  floorIndex: selIu.floorIndex,
                                  x: Math.round((selIu.x + 1.1) * 100) / 100,
                                  z: Math.round((selIu.z + 1.1) * 100) / 100,
                                },
                              ],
                              indoorUnits: cur.indoorUnits.map((u) =>
                                u.id === selIu.id
                                  ? {
                                      ...u,
                                      drainPointId: newId,
                                      drainModeOverride: 'gravity_garden',
                                    }
                                  : u
                              ),
                            }));
                          }}
                          title="Créer un point d'évacuation jardin à côté de ce split et l'y relier"
                          className="px-2 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 text-[10px] font-semibold shrink-0"
                        >
                          + Jardin
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Modulation de puissance UI & critères de non-surpuissance */}
                {(() => {
                  const limitPct = clampPowerLimitPct(selIu.powerLimitPct);
                  const optPct = computeOptimalPowerLimitPct(
                    selIu.ratedKW,
                    selIuAudit.roomLoadW,
                    1.15
                  );
                  const covPct = Math.round(selIuAudit.coverageRatio * 100);
                  const barPos = Math.min(100, Math.max(0, (covPct / 260) * 100));
                  const statusColor =
                    covPct < 88
                      ? 'text-rose-400'
                      : covPct <= 145
                      ? 'text-emerald-300'
                      : covPct <= 220
                      ? 'text-sky-300'
                      : 'text-amber-300';
                  const statusLabel =
                    covPct < 88
                      ? 'Sous-dim.'
                      : covPct <= 145
                      ? 'Optimal'
                      : covPct <= 220
                      ? 'Marge haute'
                      : 'Surpuissance';
                  return (
                    <div className="space-y-2 pt-1.5 border-t border-slate-800">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] uppercase tracking-wider text-amber-300 font-semibold">
                          Modulation &amp; non-surpuissance
                        </span>
                        <div className="flex items-center gap-1">
                          {(selIuAudit.oversizedRisk || selIuAudit.coverageRatio > 1.5) &&
                            optPct < limitPct && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateLayout((cur) => ({
                                    ...cur,
                                    activeProposalKind: 'custom',
                                    indoorUnits: cur.indoorUnits.map((u) =>
                                      u.id === selIu.id ? { ...u, powerLimitPct: optPct } : u
                                    ),
                                  }))
                                }
                                className="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 text-[10px] font-semibold"
                              >
                                Optimiser ({optPct} %)
                              </button>
                            )}
                          {limitPct < 100 && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateLayout((cur) => ({
                                  ...cur,
                                  activeProposalKind: 'custom',
                                  indoorUnits: cur.indoorUnits.map((u) =>
                                    u.id === selIu.id ? { ...u, powerLimitPct: 100 } : u
                                  ),
                                }))
                              }
                              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px]"
                            >
                              100 %
                            </button>
                          )}
                        </div>
                      </div>

                      <div>
                        <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                          <span>Modulation max (Demand Control)</span>
                          <span className="font-mono text-amber-300">
                            {limitPct} % → {selIuAudit.effectiveMaxKW.toFixed(2)} kW
                          </span>
                        </div>
                        <input
                          type="range"
                          min={40}
                          max={100}
                          step={5}
                          value={limitPct}
                          onChange={(e) => {
                            const pct = parseInt(e.target.value, 10);
                            onUpdateLayout((cur) => ({
                              ...cur,
                              activeProposalKind: 'custom',
                              indoorUnits: cur.indoorUnits.map((u) =>
                                u.id === selIu.id ? { ...u, powerLimitPct: pct } : u
                              ),
                            }));
                          }}
                          className="w-full"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                          <span>Puissance mini Inverter (UI)</span>
                          <span className="font-mono text-sky-300">
                            {selIu.minPowerW} W (eff. {selIuAudit.effectiveMinW} W)
                          </span>
                        </div>
                        <input
                          type="range"
                          min={350}
                          max={2000}
                          step={50}
                          value={selIu.minPowerW}
                          onChange={(e) => {
                            const minW = parseInt(e.target.value, 10);
                            onUpdateLayout((cur) => ({
                              ...cur,
                              activeProposalKind: 'custom',
                              indoorUnits: cur.indoorUnits.map((u) =>
                                u.id === selIu.id ? { ...u, minPowerW: minW } : u
                              ),
                            }));
                          }}
                          className="w-full"
                        />
                      </div>

                      {/* Jauge couverture / non-surpuissance */}
                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px]">
                          <span className="text-slate-400">
                            Dimensionnement ({(selIuAudit.roomLoadW / 1000).toFixed(2)} kW requis)
                          </span>
                          <span className={`font-mono font-semibold ${statusColor}`}>
                            {covPct} % · {statusLabel}
                          </span>
                        </div>
                        <div className="relative h-2 rounded-full overflow-hidden bg-slate-950 border border-slate-800 flex">
                          <div className="h-full bg-rose-500/45" style={{ width: '34%' }} />
                          <div className="h-full bg-emerald-500/50" style={{ width: '22%' }} />
                          <div className="h-full bg-sky-500/40" style={{ width: '29%' }} />
                          <div className="h-full bg-amber-500/50" style={{ width: '15%' }} />
                          <div
                            className="absolute top-0 bottom-0 w-1 bg-white shadow"
                            style={{ left: `calc(${barPos}% - 2px)` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Audit technique de cette UI */}
                <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-2.5 space-y-1 font-mono text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Couverture besoin :</span>
                    <span
                      className={
                        selIuAudit.coverageRatio < 0.88
                          ? 'text-rose-400'
                          : selIuAudit.oversizedRisk
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                      }
                    >
                      {Math.round(selIuAudit.coverageRatio * 100)}% (
                      {selIuAudit.effectiveMaxKW.toFixed(1)} /{' '}
                      {(selIuAudit.roomLoadW / 1000).toFixed(1)} kW)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Modulation basse :</span>
                    <span
                      className={
                        selIuAudit.shortCycleRisk ? 'text-amber-300' : 'text-emerald-300'
                      }
                    >
                      {selIuAudit.effectiveMinW} W (mi-sais. ~{selIuAudit.midSeasonLoadW} W)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Liaison frigo :</span>
                    <span className="text-sky-300">
                      {selIuAudit.pipeLengthM.toFixed(1)} m (Δh{' '}
                      {selIuAudit.elevationDiffM.toFixed(1)} m)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Condensats :</span>
                    <span
                      className={
                        selIuAudit.drainMode === 'condensate_pump'
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                      }
                    >
                      {selIuAudit.drainMode === 'gravity_garden'
                        ? selIu.drainPointId
                          ? `Gravitaire jardin (${selIuAudit.drainDistanceM} m)`
                          : 'Gravitaire (jardin)'
                        : selIuAudit.drainMode === 'gravity_wall'
                        ? 'Gravitaire (mur ext.)'
                        : selIuAudit.drainMode === 'gravity_drain'
                        ? `Gravitaire (${selIuAudit.drainDistanceM} m)`
                        : `Pompe relevage (${selIuAudit.drainDistanceM} m)`}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {selOu && selOuAudit && (
              <div className="bg-slate-900/90 border border-orange-500/40 rounded-xl p-3 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-orange-300 uppercase text-[11px]">
                    Unité Extérieure (UE)
                  </span>
                  <button
                    onClick={() => {
                      onUpdateLayout((cur) => ({
                        ...cur,
                        activeProposalKind: 'custom',
                        outdoorUnits: cur.outdoorUnits.filter((u) => u.id !== selOu.id),
                      }));
                      onSelect(null);
                    }}
                    className="text-rose-400 hover:text-rose-300 flex items-center gap-1 text-[11px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Supprimer
                  </button>
                </div>

                <input
                  type="text"
                  value={selOu.name}
                  onChange={(e) =>
                    onUpdateLayout((cur) => ({
                      ...cur,
                      outdoorUnits: cur.outdoorUnits.map((u) =>
                        u.id === selOu.id ? { ...u, name: e.target.value } : u
                      ),
                    }))
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 font-semibold text-white"
                />

                {/* Support / Emplacement de l'UE (Sol RDC, Toit RDC, Toit R+1, Façade) */}
                <div className="space-y-1.5">
                  <label className="block text-[10px] text-slate-400">
                    Emplacement / Support (met à jour l’altitude &amp; la position)
                  </label>
                  <select
                    value={selOu.mount}
                    onChange={(e) => {
                      const newMount = e.target.value as OutdoorMountType;
                      const matchingZone = layout.outdoorZones.find((z) => z.mount === newMount);
                      const preset = matchingZone
                        ? {
                            floorIndex: matchingZone.floorIndex,
                            elevationM: matchingZone.elevationM,
                            x: matchingZone.x,
                            z: matchingZone.z,
                          }
                        : getMountPresetPosition(scenario, newMount);
                      onUpdateLayout((cur) => ({
                        ...cur,
                        activeProposalKind: 'custom',
                        outdoorUnits: cur.outdoorUnits.map((u) =>
                          u.id === selOu.id
                            ? {
                                ...u,
                                mount: newMount,
                                zoneId: matchingZone?.id,
                                floorIndex: preset.floorIndex,
                                elevationM: preset.elevationM,
                                x: preset.x,
                                z: preset.z,
                              }
                            : u
                        ),
                      }));
                    }}
                    className="w-full bg-slate-950 border border-orange-500/40 rounded px-2 py-1.5 text-orange-200 font-medium"
                  >
                    {Object.entries(MOUNT_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>

                  {layout.outdoorZones.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {layout.outdoorZones.map((z) => (
                        <button
                          key={z.id}
                          onClick={() =>
                            onUpdateLayout((cur) => ({
                              ...cur,
                              activeProposalKind: 'custom',
                              outdoorUnits: cur.outdoorUnits.map((u) =>
                                u.id === selOu.id
                                  ? {
                                      ...u,
                                      zoneId: z.id,
                                      mount: z.mount,
                                      floorIndex: z.floorIndex,
                                      elevationM: z.elevationM,
                                      x: z.x,
                                      z: z.z,
                                    }
                                  : u
                              ),
                            }))
                          }
                          className={`px-2 py-0.5 rounded text-[10px] border transition-colors ${
                            selOu.zoneId === z.id
                              ? 'bg-orange-500/30 border-orange-400 text-orange-200 font-semibold'
                              : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-orange-400/60'
                          }`}
                        >
                          → {z.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Choix rapide des splits (RDC & R+1) rattachés à cette UE */}
                <div className="space-y-1.5 pt-1 border-t border-slate-800">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                    Splits / UI alimentés par cette UE (RDC &amp; R+1)
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                    {layout.indoorUnits.map((iu) => {
                      const checked = iu.outdoorUnitId === selOu.id;
                      const otherOu = layout.outdoorUnits.find(
                        (o) => o.id !== selOu.id
                      );
                      return (
                        <label
                          key={iu.id}
                          className={`flex items-center justify-between px-2 py-1 rounded border text-[11px] cursor-pointer transition-colors ${
                            checked
                              ? 'bg-orange-500/15 border-orange-500/40 text-white'
                              : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const assignToThis = e.target.checked;
                                const nextOuId = assignToThis
                                  ? selOu.id
                                  : otherOu?.id ?? '';
                                onUpdateLayout((cur) => {
                                  const nextUnits = cur.indoorUnits.map((u) =>
                                    u.id === iu.id ? { ...u, outdoorUnitId: nextOuId } : u
                                  );
                                  const countOnSel = nextUnits.filter(
                                    (u) => u.outdoorUnitId === selOu.id
                                  ).length;
                                  return {
                                    ...cur,
                                    activeProposalKind: 'custom',
                                    indoorUnits: nextUnits.map((u) =>
                                      u.id === iu.id
                                        ? {
                                            ...u,
                                            minPowerW: getIndoorMinPowerW(
                                              u.ratedKW,
                                              countOnSel > 1
                                            ),
                                          }
                                        : u
                                    ),
                                    outdoorUnits: cur.outdoorUnits.map((o) =>
                                      o.id === selOu.id
                                        ? { ...o, maxPorts: Math.max(o.maxPorts, countOnSel) }
                                        : o
                                    ),
                                  };
                                });
                              }}
                              className="rounded border-slate-600 bg-slate-950 text-orange-500"
                            />
                            <span className="truncate">{iu.name}</span>
                          </span>
                          <span className="font-mono text-[10px] text-sky-300 shrink-0 ml-1">
                            {iu.floorIndex === 0 ? 'RDC' : 'R+1'} · {iu.ratedKW.toFixed(1)}kW
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">
                      Chaud nominal (kW)
                    </label>
                    <input
                      type="number"
                      step={0.2}
                      min={1.5}
                      max={18}
                      value={selOu.ratedHeatKW}
                      onChange={(e) =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          activeProposalKind: 'custom',
                          outdoorUnits: cur.outdoorUnits.map((u) =>
                            u.id === selOu.id
                              ? { ...u, ratedHeatKW: parseFloat(e.target.value) || 4 }
                              : u
                          ),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-orange-300"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">
                      Froid nominal (kW)
                    </label>
                    <input
                      type="number"
                      step={0.2}
                      min={1.5}
                      max={16}
                      value={selOu.ratedCoolKW}
                      onChange={(e) =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          activeProposalKind: 'custom',
                          outdoorUnits: cur.outdoorUnits.map((u) =>
                            u.id === selOu.id
                              ? { ...u, ratedCoolKW: parseFloat(e.target.value) || 3.5 }
                              : u
                          ),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-cyan-300"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Sorties max</label>
                    <input
                      type="number"
                      min={1}
                      max={6}
                      value={selOu.maxPorts}
                      onChange={(e) =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          activeProposalKind: 'custom',
                          outdoorUnits: cur.outdoorUnits.map((u) =>
                            u.id === selOu.id
                              ? { ...u, maxPorts: parseInt(e.target.value, 10) || 1 }
                              : u
                          ),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Altitude (m)</label>
                    <input
                      type="number"
                      step={0.2}
                      value={selOu.elevationM}
                      onChange={(e) =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          outdoorUnits: cur.outdoorUnits.map((u) =>
                            u.id === selOu.id
                              ? { ...u, elevationM: parseFloat(e.target.value) || 0 }
                              : u
                          ),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono"
                    />
                  </div>
                </div>

                {/* Modulation de puissance UE & critères de non-surpuissance */}
                {(() => {
                  const ouPct = clampPowerLimitPct(selOu.powerLimitPct);
                  const minTargetW = Math.max(
                    selOuAudit.servedWinterRequiredKW * 1000 * 1.12,
                    (selOuAudit.sumIndoorRatedKW / 1.3) * 1000
                  );
                  const optOuPct =
                    selOuAudit.servedWinterRequiredKW > 0
                      ? computeOptimalPowerLimitPct(selOu.ratedHeatKW, minTargetW, 1.0)
                      : 100;
                  const ratioPct = Math.round(selOuAudit.oversizeRatio * 100);
                  const barPos = Math.min(100, Math.max(0, (ratioPct / 220) * 100));
                  const ratioColor =
                    ratioPct < 85
                      ? 'text-rose-400'
                      : ratioPct <= 145
                      ? 'text-emerald-300'
                      : ratioPct <= 175
                      ? 'text-sky-300'
                      : 'text-amber-300';
                  const ratioLabel =
                    ratioPct < 85
                      ? 'Sous-dim.'
                      : ratioPct <= 145
                      ? 'Optimal'
                      : ratioPct <= 175
                      ? 'Marge haute'
                      : 'Surpuissance';
                  return (
                    <div className="space-y-2 pt-1.5 border-t border-slate-800">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] uppercase tracking-wider text-amber-300 font-semibold">
                          Modulation UE &amp; non-surpuissance
                        </span>
                        <div className="flex items-center gap-1">
                          {(selOuAudit.oversizedRisk || selOuAudit.oversizeRatio > 1.5) &&
                            optOuPct < ouPct && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateLayout((cur) => ({
                                    ...cur,
                                    activeProposalKind: 'custom',
                                    outdoorUnits: cur.outdoorUnits.map((o) =>
                                      o.id === selOu.id ? { ...o, powerLimitPct: optOuPct } : o
                                    ),
                                  }))
                                }
                                className="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 text-[10px] font-semibold"
                              >
                                Optimiser ({optOuPct} %)
                              </button>
                            )}
                          {ouPct < 100 && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateLayout((cur) => ({
                                  ...cur,
                                  activeProposalKind: 'custom',
                                  outdoorUnits: cur.outdoorUnits.map((o) =>
                                    o.id === selOu.id ? { ...o, powerLimitPct: 100 } : o
                                  ),
                                }))
                              }
                              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px]"
                            >
                              100 %
                            </button>
                          )}
                        </div>
                      </div>

                      <div>
                        <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                          <span>Modulation max UE (Demand Control)</span>
                          <span className="font-mono text-orange-300">
                            {ouPct} % → {selOuAudit.effectiveHeatKW.toFixed(1)} kW ch.
                          </span>
                        </div>
                        <input
                          type="range"
                          min={40}
                          max={100}
                          step={5}
                          value={ouPct}
                          onChange={(e) => {
                            const pct = parseInt(e.target.value, 10);
                            onUpdateLayout((cur) => ({
                              ...cur,
                              activeProposalKind: 'custom',
                              outdoorUnits: cur.outdoorUnits.map((o) =>
                                o.id === selOu.id ? { ...o, powerLimitPct: pct } : o
                              ),
                            }));
                          }}
                          className="w-full"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                          <span>Puissance mini Inverter (UE)</span>
                          <span className="font-mono text-sky-300">{selOu.minPowerW} W</span>
                        </div>
                        <input
                          type="range"
                          min={450}
                          max={2800}
                          step={50}
                          value={selOu.minPowerW}
                          onChange={(e) => {
                            const minW = parseInt(e.target.value, 10);
                            onUpdateLayout((cur) => ({
                              ...cur,
                              activeProposalKind: 'custom',
                              outdoorUnits: cur.outdoorUnits.map((o) =>
                                o.id === selOu.id ? { ...o, minPowerW: minW } : o
                              ),
                            }));
                          }}
                          className="w-full"
                        />
                      </div>

                      {selOuAudit.connectedIndoorCount > 0 &&
                        selOuAudit.servedWinterRequiredKW > 0 && (
                          <div className="space-y-1">
                            <div className="flex justify-between text-[10px]">
                              <span className="text-slate-400">
                                Charge zone ({selOuAudit.servedWinterRequiredKW.toFixed(1)} kW hiv.)
                              </span>
                              <span className={`font-mono font-semibold ${ratioColor}`}>
                                {ratioPct} % · {ratioLabel}
                              </span>
                            </div>
                            <div className="relative h-2 rounded-full overflow-hidden bg-slate-950 border border-slate-800 flex">
                              <div className="h-full bg-rose-500/45" style={{ width: '38%' }} />
                              <div className="h-full bg-emerald-500/50" style={{ width: '28%' }} />
                              <div className="h-full bg-sky-500/40" style={{ width: '14%' }} />
                              <div className="h-full bg-amber-500/50" style={{ width: '20%' }} />
                              <div
                                className="absolute top-0 bottom-0 w-1 bg-white shadow"
                                style={{ left: `calc(${barPos}% - 2px)` }}
                              />
                            </div>
                          </div>
                        )}
                    </div>
                  );
                })()}

                <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-2.5 space-y-1 font-mono text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-slate-400">UI raccordées :</span>
                    <span>
                      {selOuAudit.connectedIndoorCount} / {selOu.maxPorts} (
                      {selOuAudit.sumIndoorRatedKW.toFixed(1)} kW utiles)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Puiss. UE utile :</span>
                    <span
                      className={
                        selOuAudit.oversizedRisk
                          ? 'text-amber-300'
                          : selOuAudit.oversizeRatio < 0.85
                          ? 'text-rose-400'
                          : 'text-emerald-300'
                      }
                    >
                      {selOuAudit.effectiveHeatKW.toFixed(1)} kW ch. /{' '}
                      {selOuAudit.effectiveCoolKW.toFixed(1)} kW fr.
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Foisonnement :</span>
                    <span
                      className={
                        selOuAudit.diversityRatio > 1.35 ? 'text-amber-300' : 'text-slate-200'
                      }
                    >
                      {Math.round(selOuAudit.diversityRatio * 100)} %
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Liaisons totales :</span>
                    <span className="text-sky-300">{selOuAudit.totalPipeLengthM.toFixed(1)} m</span>
                  </div>
                </div>
              </div>
            )}

            {selZone && (
              <div className="bg-slate-900/90 border border-amber-500/40 rounded-xl p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-300 uppercase text-[11px]">
                    Zone UE autorisée
                  </span>
                  <button
                    onClick={() => {
                      onUpdateLayout((cur) => ({
                        ...cur,
                        outdoorZones: cur.outdoorZones.filter((z) => z.id !== selZone.id),
                      }));
                      onSelect(null);
                    }}
                    className="text-rose-400 hover:text-rose-300 text-[11px] flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Supprimer
                  </button>
                </div>
                <input
                  type="text"
                  value={selZone.name}
                  onChange={(e) =>
                    onUpdateLayout((cur) => ({
                      ...cur,
                      outdoorZones: cur.outdoorZones.map((z) =>
                        z.id === selZone.id ? { ...z, name: e.target.value } : z
                      ),
                    }))
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-semibold text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Emplacement</label>
                    <select
                      value={selZone.mount}
                      onChange={(e) =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          outdoorZones: cur.outdoorZones.map((z) =>
                            z.id === selZone.id
                              ? { ...z, mount: e.target.value as OutdoorMountType }
                              : z
                          ),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1"
                    >
                      {Object.entries(MOUNT_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Altitude (m)</label>
                    <input
                      type="number"
                      step={0.2}
                      value={selZone.elevationM}
                      onChange={(e) =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          outdoorZones: cur.outdoorZones.map((z) =>
                            z.id === selZone.id
                              ? { ...z, elevationM: parseFloat(e.target.value) || 0 }
                              : z
                          ),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selZone.enabled}
                    onChange={(e) =>
                      onUpdateLayout((cur) => ({
                        ...cur,
                        outdoorZones: cur.outdoorZones.map((z) =>
                          z.id === selZone.id ? { ...z, enabled: e.target.checked } : z
                        ),
                      }))
                    }
                    className="rounded border-slate-600 bg-slate-950 text-amber-500"
                  />
                  <span>Autoriser cette zone dans les propositions auto</span>
                </label>
              </div>
            )}

            {(selDrain || selVmc) && (
              <div className="bg-slate-900/90 border border-slate-700 rounded-xl p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-cyan-300 uppercase text-[11px]">
                    {selDrain ? 'Évacuation condensats' : "Bouche d'extraction VMC"}
                  </span>
                  <button
                    onClick={() => {
                      if (selDrain) {
                        onUpdateLayout((cur) => ({
                          ...cur,
                          drains: cur.drains.filter((d) => d.id !== selDrain.id),
                          indoorUnits: cur.indoorUnits.map((u) =>
                            u.drainPointId === selDrain.id ? { ...u, drainPointId: null } : u
                          ),
                        }));
                      } else if (selVmc) {
                        onUpdateLayout((cur) => ({
                          ...cur,
                          vmcExtracts: cur.vmcExtracts.filter((v) => v.id !== selVmc.id),
                        }));
                      }
                      onSelect(null);
                    }}
                    className="text-rose-400 hover:text-rose-300 text-[11px] flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Supprimer
                  </button>
                </div>
                <input
                  type="text"
                  value={selDrain ? selDrain.name : selVmc!.name}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (selDrain) {
                      onUpdateLayout((cur) => ({
                        ...cur,
                        drains: cur.drains.map((d) =>
                          d.id === selDrain.id ? { ...d, name: val } : d
                        ),
                      }));
                    } else if (selVmc) {
                      onUpdateLayout((cur) => ({
                        ...cur,
                        vmcExtracts: cur.vmcExtracts.map((v) =>
                          v.id === selVmc.id ? { ...v, name: val } : v
                        ),
                      }));
                    }
                  }}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-semibold text-white"
                />

                {selDrain && layout.indoorUnits.length > 0 && (
                  <div className="space-y-1.5 pt-1.5 border-t border-slate-800">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                      Splits raccordés à cette évacuation (RDC &amp; R+1)
                    </div>
                    <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                      {layout.indoorUnits.map((iu) => {
                        const linked = iu.drainPointId === selDrain.id;
                        return (
                          <label
                            key={iu.id}
                            className={`flex items-center justify-between px-2 py-1 rounded border text-[11px] cursor-pointer transition-colors ${
                              linked
                                ? 'bg-cyan-500/15 border-cyan-500/40 text-white'
                                : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <span className="flex items-center gap-2 truncate">
                              <input
                                type="checkbox"
                                checked={linked}
                                onChange={(e) => {
                                  const isChecked = e.target.checked;
                                  onUpdateLayout((cur) => ({
                                    ...cur,
                                    activeProposalKind: 'custom',
                                    indoorUnits: cur.indoorUnits.map((u) =>
                                      u.id === iu.id
                                        ? {
                                            ...u,
                                            drainPointId: isChecked ? selDrain.id : null,
                                            drainModeOverride: isChecked
                                              ? u.drainModeOverride === 'gravity_garden'
                                                ? 'gravity_garden'
                                                : 'gravity_drain'
                                              : u.drainModeOverride === 'gravity_drain'
                                              ? 'auto'
                                              : u.drainModeOverride,
                                          }
                                        : u
                                    ),
                                  }));
                                }}
                                className="rounded border-slate-600 bg-slate-950 text-cyan-500"
                              />
                              <span className="truncate">{iu.name}</span>
                            </span>
                            <span className="font-mono text-[10px] text-cyan-300 shrink-0 ml-1">
                              {iu.floorIndex === 0 ? 'RDC' : 'R+1'}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {!selected && (
              <div className="text-xs text-slate-400 bg-slate-900/50 border border-slate-800 rounded-xl p-4 text-center">
                Cliquez sur une pièce, un split, une UE, une évacuation ou une bouche VMC sur le
                plan pour l'éditer.
              </div>
            )}

            {/* Liste rapide des Unités Extérieures (tous niveaux) */}
            {layout.outdoorUnits.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-orange-400">
                  Unités extérieures ({layout.outdoorUnits.length})
                </div>
                {layout.outdoorUnits.map((ou) => {
                  const count = layout.indoorUnits.filter((u) => u.outdoorUnitId === ou.id).length;
                  return (
                    <button
                      key={ou.id}
                      onClick={() => onSelect({ kind: 'outdoor', id: ou.id })}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                        selected?.kind === 'outdoor' && selected.id === ou.id
                          ? 'bg-orange-500/20 border-orange-500/60 text-white'
                          : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <span className="truncate font-medium">{ou.name}</span>
                      <span className="font-mono text-[10px] text-orange-300 shrink-0 ml-2">
                        {MOUNT_LABELS[ou.mount]?.split(' ')[0]} {ou.mount.includes('roof') ? (ou.mount === 'flat_roof_main' ? 'R+1' : 'RDC') : ''} · {count} UI
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Liste rapide des pièces de l'étage */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Pièces du {floorIndex === 0 ? 'RDC' : 'R+1'}
              </div>
              {audit.rooms
                .filter((r) => r.floorIndex === floorIndex)
                .map((r) => (
                  <button
                    key={r.roomId}
                    onClick={() => onSelect({ kind: 'room', id: r.roomId })}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                      selected?.kind === 'room' && selected.id === r.roomId
                        ? 'bg-sky-500/20 border-sky-500/60 text-white'
                        : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <span className="truncate font-medium">
                      {r.roomName} ({r.areaM2.toFixed(0)} m²)
                    </span>
                    <span className="font-mono text-[11px] shrink-0 ml-2">
                      <span className="text-amber-300">
                        {(r.winterRequiredW / 1000).toFixed(1)}
                      </span>
                      <span className="text-slate-600"> / </span>
                      <span className="text-cyan-300">
                        {(r.summerRequiredW / 1000).toFixed(1)} kW
                      </span>
                    </span>
                  </button>
                ))}
            </div>
          </>
        )}

        {/* --- ONGLET 3 : PLAN IMAGE, FAUX-PLAFONDS & ÉTAGE --- */}
        {tab === 'floor' && (
          <>
            {/* Bilan de l'étage actif */}
            <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-sky-400">
                Bilan thermique — {floorIndex === 0 ? 'Rez-de-chaussée' : 'Étage R+1'}
              </div>
              <div className="grid grid-cols-3 gap-1.5 font-mono text-center">
                <div className="bg-slate-950/70 border border-slate-800 rounded p-1.5">
                  <div className="text-[10px] text-slate-400">Hiver ×séc.</div>
                  <div className="text-xs font-bold text-amber-300">
                    {(floorTotals.winterRequiredW / 1000).toFixed(1)} kW
                  </div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded p-1.5">
                  <div className="text-[10px] text-slate-400">Été ×1,1</div>
                  <div className="text-xs font-bold text-cyan-300">
                    {(floorTotals.summerRequiredW / 1000).toFixed(1)} kW
                  </div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded p-1.5">
                  <div className="text-[10px] text-slate-400">UI posées</div>
                  <div className="text-xs font-bold text-sky-300">
                    {floorTotals.installedIndoorKW.toFixed(1)} kW
                  </div>
                </div>
              </div>
            </div>

            {/* Accessibilité faux-plafonds / combles */}
            <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3 space-y-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
                Faux-plafond / Combles ({floorIndex === 0 ? 'RDC' : 'R+1'})
              </label>
              <select
                value={floorSettings?.ceilingAccess ?? 'none'}
                onChange={(e) =>
                  onUpdateLayout((cur) => ({
                    ...cur,
                    floors: {
                      ...cur.floors,
                      [floorIndex]: {
                        ...cur.floors[floorIndex],
                        ceilingAccess: e.target.value as CeilingAccessType,
                      },
                    },
                  }))
                }
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
              >
                {Object.entries(CEILING_ACCESS_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-400">
                Si un faux-plafond ou des combles sont accessibles à cet étage, la proposition « 1
                UE par étage » privilégiera automatiquement un <strong>gainable</strong> discret.
              </p>
            </div>

            {/* Import & recalage fond de plan image */}
            <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-400">
                  <ImageIcon className="w-3.5 h-3.5" />
                  Fond de plan ({floorIndex === 0 ? 'RDC' : 'R+1'})
                </div>
                {blueprint && (
                  <button
                    onClick={() =>
                      onUpdateLayout((cur) => ({
                        ...cur,
                        floors: {
                          ...cur.floors,
                          [floorIndex]: { ...cur.floors[floorIndex], blueprint: null },
                        },
                      }))
                    }
                    className="text-[11px] text-rose-400 hover:text-rose-300"
                  >
                    Retirer
                  </button>
                )}
              </div>

              <button
                onClick={() => fileRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/40 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                {blueprint
                  ? `Remplacer (${blueprint.fileName})`
                  : `Importer une image de plan (${floorIndex === 0 ? 'RDC' : 'R+1'})`}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleBlueprintUpload}
                className="hidden"
              />
              {bpError && <div className="text-[11px] text-rose-400">{bpError}</div>}

              {blueprint && (
                <div className="space-y-2.5 pt-1 text-xs">
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-300 mb-0.5">
                      <span>Échelle (largeur image)</span>
                      <span className="font-mono text-sky-300">
                        {blueprint.widthM.toFixed(1)} m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={30}
                      step={0.2}
                      value={blueprint.widthM}
                      onChange={(e) =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          floors: {
                            ...cur.floors,
                            [floorIndex]: {
                              ...cur.floors[floorIndex],
                              blueprint: cur.floors[floorIndex].blueprint
                                ? {
                                    ...cur.floors[floorIndex].blueprint!,
                                    widthM: parseFloat(e.target.value),
                                  }
                                : null,
                            },
                          },
                        }))
                      }
                      className="w-full"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                        <span>Décalage X</span>
                        <span className="font-mono">{blueprint.offsetX.toFixed(1)} m</span>
                      </div>
                      <input
                        type="range"
                        min={-12}
                        max={12}
                        step={0.1}
                        value={blueprint.offsetX}
                        onChange={(e) =>
                          onUpdateLayout((cur) => ({
                            ...cur,
                            floors: {
                              ...cur.floors,
                              [floorIndex]: {
                                ...cur.floors[floorIndex],
                                blueprint: cur.floors[floorIndex].blueprint
                                  ? {
                                      ...cur.floors[floorIndex].blueprint!,
                                      offsetX: parseFloat(e.target.value),
                                    }
                                  : null,
                              },
                            },
                          }))
                        }
                        className="w-full"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                        <span>Décalage Z</span>
                        <span className="font-mono">{blueprint.offsetZ.toFixed(1)} m</span>
                      </div>
                      <input
                        type="range"
                        min={-12}
                        max={12}
                        step={0.1}
                        value={blueprint.offsetZ}
                        onChange={(e) =>
                          onUpdateLayout((cur) => ({
                            ...cur,
                            floors: {
                              ...cur.floors,
                              [floorIndex]: {
                                ...cur.floors[floorIndex],
                                blueprint: cur.floors[floorIndex].blueprint
                                  ? {
                                      ...cur.floors[floorIndex].blueprint!,
                                      offsetZ: parseFloat(e.target.value),
                                    }
                                  : null,
                              },
                            },
                          }))
                        }
                        className="w-full"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                        <span>Rotation plan</span>
                        <span className="font-mono">{blueprint.rotationDeg}°</span>
                      </div>
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        step={1}
                        value={blueprint.rotationDeg}
                        onChange={(e) =>
                          onUpdateLayout((cur) => ({
                            ...cur,
                            floors: {
                              ...cur.floors,
                              [floorIndex]: {
                                ...cur.floors[floorIndex],
                                blueprint: cur.floors[floorIndex].blueprint
                                  ? {
                                      ...cur.floors[floorIndex].blueprint!,
                                      rotationDeg: parseInt(e.target.value, 10),
                                    }
                                  : null,
                              },
                            },
                          }))
                        }
                        className="w-full"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                        <span>Opacité</span>
                        <span className="font-mono">{Math.round(blueprint.opacity * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={blueprint.opacity}
                        onChange={(e) =>
                          onUpdateLayout((cur) => ({
                            ...cur,
                            floors: {
                              ...cur.floors,
                              [floorIndex]: {
                                ...cur.floors[floorIndex],
                                blueprint: cur.floors[floorIndex].blueprint
                                  ? {
                                      ...cur.floors[floorIndex].blueprint!,
                                      opacity: parseFloat(e.target.value),
                                    }
                                  : null,
                              },
                            },
                          }))
                        }
                        className="w-full"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer text-[11px] text-slate-300">
                    <input
                      type="checkbox"
                      checked={Boolean(blueprint.flipX)}
                      onChange={(e) =>
                        onUpdateLayout((cur) => ({
                          ...cur,
                          floors: {
                            ...cur.floors,
                            [floorIndex]: {
                              ...cur.floors[floorIndex],
                              blueprint: cur.floors[floorIndex].blueprint
                                ? {
                                    ...cur.floors[floorIndex].blueprint!,
                                    flipX: e.target.checked,
                                  }
                                : null,
                            },
                          },
                        }))
                      }
                      className="rounded border-slate-600 bg-slate-950 text-sky-500"
                    />
                    <span>Miroir horizontal</span>
                  </label>

                  {/* Interprétation automatique du plan image (pièces + murs + portes) */}
                  <div className="pt-2.5 mt-2 border-t border-slate-800 space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                      <ScanSearch className="w-3.5 h-3.5" />
                      Interprétation automatique du plan
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                        <span>Sensibilité détection murs</span>
                        <span className="font-mono text-emerald-300">{wallThreshold}</span>
                      </div>
                      <input
                        type="range"
                        min={70}
                        max={220}
                        step={5}
                        value={wallThreshold}
                        onChange={(e) => onChangeWallThreshold(parseInt(e.target.value, 10))}
                        className="w-full"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-1.5">
                      <button
                        disabled={isAnalyzing}
                        onClick={handleAnalyzeBlueprint}
                        className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 transition-colors"
                      >
                        <ScanSearch className="w-3.5 h-3.5" />
                        {isAnalyzing
                          ? 'Analyse du plan en cours…'
                          : 'Détecter pièces & portes automatiquement'}
                      </button>

                      <button
                        onClick={() =>
                          onChangeToolMode(toolMode === 'magic_room' ? 'select' : 'magic_room')
                        }
                        className={`w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                          toolMode === 'magic_room'
                            ? 'bg-sky-500 text-slate-950 border-sky-400 font-semibold'
                            : 'bg-slate-800 hover:bg-slate-700 text-sky-300 border-slate-700'
                        }`}
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        {toolMode === 'magic_room'
                          ? 'Baguette active — cliquez une pièce sur le plan'
                          : 'Baguette magique (cliquer 1 pièce à la fois)'}
                      </button>
                    </div>

                    {bpStatus && (
                      <div className="text-[11px] text-emerald-300 bg-emerald-950/40 border border-emerald-500/30 rounded px-2 py-1.5">
                        {bpStatus}
                      </div>
                    )}
                    <p className="text-[10px] text-slate-400 leading-relaxed">
                      Calez d’abord votre image sur le contour 3D ci-dessus, puis lancez la
                      détection : les murs fermés sont convertis en pièces aimantées et les
                      interruptions de cloison en portes.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Réinitialisation depuis la 3D */}
            <button
              onClick={onResetFrom3D}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Recaler les pièces &amp; zones par défaut sur la 3D
            </button>
          </>
        )}

        {/* --- ONGLET 4 : CHOIX MATÉRIEL (DAIKIN & HITACHI) --- */}
        {tab === 'hardware' && (
          <PacHardwareTab
            scenario={scenario}
            layout={layout}
            audit={audit}
            onSelect={onSelect}
            onUpdateLayout={onUpdateLayout}
          />
        )}
      </div>
    </aside>
  );
};
