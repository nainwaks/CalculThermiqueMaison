import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  BoundaryType,
  ClimateConfig,
  HeatPumpConfig,
  HouseScenario,
  HouseVolume,
  MaterialDef,
  MaterialLayer,
  Opening,
  RoofConfig,
  SelectionTarget,
  SurfaceSlot,
  ThermalBridgeConfig,
  VentilationConfig,
  ViewColorMode,
  VolumeAnchor,
} from '../types/thermal';
import type { FloorIndex, PacLayoutConfig } from '../types/pacLayout';
import type { MonthlyPvOptions } from '../engine/monthlyEnergyPv';
import type { AirflowSeasonMode, SummerHeatwaveDuration } from '../engine/airflowSimulation';
import type { HardwareTier, PacBrand } from '../data/pacHardwareCatalog';
import { createNewVolume, HOUSE_TEMPLATES, uid } from '../data/presets';
import { computeVolumeGeometry, reconcileAnchoredVolumes } from '../engine/geometry';

export type ActiveTab = 'studio' | 'report' | 'compare' | 'pac_layout' | 'monthly_pv';
export type PvChartMode = 'duel' | 'source_pac' | 'source_gas' | 'pac_clim' | 'gas_clim';
export type RoomColorOverlayPref = 'usage' | 'winter' | 'summer';

export interface PacSimPrefs {
  floorIndex: FloorIndex;
  alignWith3DCompass: boolean;
  roomOverlay: RoomColorOverlayPref;
  airflowMode: 'off' | AirflowSeasonMode | 'summer_free';
  doorsOpen: boolean;
  shuttersClosed: boolean;
  heatwaveDuration: SummerHeatwaveDuration;
  summerNightMinC: number;
  enableStackEffect: boolean;
  animateFlows: boolean;
  showBlueprint: boolean;
  showVmcFlow: boolean;
  showCones: boolean;
  showPipes: boolean;
  selectedBrand: PacBrand;
  hardwareTier: HardwareTier;
}

export const DEFAULT_PAC_SIM_PREFS: PacSimPrefs = {
  floorIndex: 0,
  alignWith3DCompass: false,
  roomOverlay: 'usage',
  airflowMode: 'winter',
  doorsOpen: true,
  shuttersClosed: true,
  heatwaveDuration: 'short_peak',
  summerNightMinC: 22,
  enableStackEffect: false,
  animateFlows: false,
  showBlueprint: false,
  showVmcFlow: true,
  showCones: true,
  showPipes: true,
  selectedBrand: 'daikin',
  hardwareTier: 'balanced',
};

export interface PvViewPrefs {
  chartMode: PvChartMode;
  showSurplusInChart: boolean;
  peakChartMode: 'pac' | 'gas';
}

export const DEFAULT_PV_VIEW_PREFS: PvViewPrefs = {
  chartMode: 'duel',
  showSurplusInChart: false,
  peakChartMode: 'pac',
};

export interface HistorySnapshot {
  scenarios: HouseScenario[];
  activeScenarioId: string;
}

interface HouseStoreState {
  projectName: string;
  scenarios: HouseScenario[];
  activeScenarioId: string;
  compareScenarioId: string | null;
  customMaterials: MaterialDef[];
  selection: SelectionTarget;
  viewColorMode: ViewColorMode;
  showLabels3D: boolean;
  transparentRoof: boolean;
  activeTab: ActiveTab;
  /** Préférences d'affichage et simulation persistées pour Implantation PAC */
  pacSimPrefs: PacSimPrefs;
  /** Préférences graphiques persistées pour Conso & PV */
  pvViewPrefs: PvViewPrefs;
  /** Pile d'historique en mémoire (non persistée dans localStorage) */
  historyPast: HistorySnapshot[];
  historyFuture: HistorySnapshot[];

  // Historique Annuler / Rétablir
  undo: () => void;
  redo: () => void;

  // Navigation & UI
  setProjectName: (name: string) => void;
  setActiveTab: (tab: ActiveTab) => void;
  setSelection: (sel: SelectionTarget) => void;
  setViewColorMode: (mode: ViewColorMode) => void;
  setShowLabels3D: (show: boolean) => void;
  setTransparentRoof: (val: boolean) => void;

  // Scénarios
  setActiveScenario: (id: string) => void;
  setCompareScenario: (id: string | null) => void;
  duplicateScenario: (sourceId: string, newName?: string) => void;
  deleteScenario: (id: string) => void;
  renameScenario: (id: string, name: string, description?: string) => void;
  loadTemplate: (templateId: string) => void;
  importProjectJson: (jsonText: string) => { ok: boolean; error?: string };

  // Volumes
  addVolume: (heated?: boolean) => void;
  deleteVolume: (volumeId: string) => void;
  updateVolume: (
    volumeId: string,
    patch: Partial<Pick<HouseVolume, 'name' | 'heated' | 'position' | 'dimensions' | 'anchor'>>
  ) => void;
  setVolumeAnchor: (volumeId: string, anchor: VolumeAnchor | null) => void;
  updateVolumeRoof: (volumeId: string, patch: Partial<RoofConfig>) => void;

  // Surfaces & Couches
  updateSurfaceBoundary: (
    volumeId: string,
    slot: SurfaceSlot,
    boundary: BoundaryType,
    customB?: number
  ) => void;
  setSurfaceLayers: (volumeId: string, slot: SurfaceSlot, layers: MaterialLayer[]) => void;
  applyLayersToCategory: (
    category: 'wall' | 'roof' | 'floor',
    layers: MaterialLayer[],
    onlyExterior?: boolean
  ) => void;
  addLayer: (volumeId: string, slot: SurfaceSlot, materialId: string, thicknessMm: number) => void;
  updateLayer: (
    volumeId: string,
    slot: SurfaceSlot,
    layerId: string,
    patch: Partial<MaterialLayer>
  ) => void;
  removeLayer: (volumeId: string, slot: SurfaceSlot, layerId: string) => void;
  moveLayer: (volumeId: string, slot: SurfaceSlot, layerId: string, dir: -1 | 1) => void;

  // Ouvertures
  addOpening: (volumeId: string, slot: SurfaceSlot, opening: Omit<Opening, 'id'>) => void;
  updateOpening: (
    volumeId: string,
    slot: SurfaceSlot,
    openingId: string,
    patch: Partial<Opening>
  ) => void;
  removeOpening: (volumeId: string, slot: SurfaceSlot, openingId: string) => void;

  // Paramètres globaux du scénario actif
  recalibrateTotalHabitableArea: (targetTotalM2: number | null) => void;
  updateOrientation: (deg: number) => void;
  updateClimate: (patch: Partial<ClimateConfig>) => void;
  updateVentilation: (patch: Partial<VentilationConfig>) => void;
  updateThermalBridges: (patch: Partial<ThermalBridgeConfig>) => void;
  updateHeatPump: (patch: Partial<HeatPumpConfig>) => void;

  // Implantation PAC Air-Air (plan 2D RDC / R+1)
  setPacLayout: (layout: PacLayoutConfig) => void;
  updatePacLayout: (updater: (current: PacLayoutConfig) => PacLayoutConfig) => void;
  updatePacSimPrefs: (patch: Partial<PacSimPrefs>) => void;

  // Conso & PV (par scénario + préférences graphiques)
  updateMonthlyPvOptions: (patch: Partial<MonthlyPvOptions>) => void;
  updatePvViewPrefs: (patch: Partial<PvViewPrefs>) => void;

  // Matériaux personnalisés
  addCustomMaterial: (mat: Omit<MaterialDef, 'id' | 'isCustom'>) => string;
}

function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

const MAX_HISTORY_ENTRIES = 45;
const COALESCE_WINDOW_MS = 280;
let lastHistoryPushAt = 0;

function withHistoryPush(
  state: HouseStoreState,
  forceNew = false
): Pick<HouseStoreState, 'historyPast' | 'historyFuture'> {
  const now = Date.now();
  if (!forceNew && now - lastHistoryPushAt < COALESCE_WINDOW_MS && state.historyPast.length > 0) {
    lastHistoryPushAt = now;
    return {
      historyPast: state.historyPast,
      historyFuture: [],
    };
  }
  lastHistoryPushAt = now;
  const snapshot: HistorySnapshot = {
    scenarios: state.scenarios,
    activeScenarioId: state.activeScenarioId,
  };
  const nextPast =
    state.historyPast.length >= MAX_HISTORY_ENTRIES
      ? [...state.historyPast.slice(state.historyPast.length - MAX_HISTORY_ENTRIES + 1), snapshot]
      : [...state.historyPast, snapshot];
  return {
    historyPast: nextPast,
    historyFuture: [],
  };
}

function mutateActiveScenario(
  state: HouseStoreState,
  updater: (scen: HouseScenario) => HouseScenario,
  recordHistory = true
): Partial<HouseStoreState> {
  const nextScenarios = state.scenarios.map((s) =>
    s.id === state.activeScenarioId ? updater(s) : s
  );
  // Ne rien empiler si l'updater a retourné le scénario inchangé
  const changed = nextScenarios.some((s, i) => s !== state.scenarios[i]);
  if (!changed) return {};
  return {
    ...(recordHistory ? withHistoryPush(state) : {}),
    scenarios: nextScenarios,
  };
}

const initialTemplate = HOUSE_TEMPLATES[0];

export const useHouseStore = create<HouseStoreState>()(
  persist(
    (set, get) => ({
      projectName: 'Ma Maison — Simulation Thermique',
      scenarios: deepClone(initialTemplate.scenarios),
      activeScenarioId: initialTemplate.scenarios[0].id,
      compareScenarioId: initialTemplate.scenarios[1]?.id ?? null,
      customMaterials: [],
      selection: { kind: 'surface', volumeId: initialTemplate.scenarios[0].volumes[0].id, slot: 'wall_south' },
      viewColorMode: 'architectural',
      showLabels3D: true,
      transparentRoof: false,
      activeTab: 'studio',
      pacSimPrefs: { ...DEFAULT_PAC_SIM_PREFS },
      pvViewPrefs: { ...DEFAULT_PV_VIEW_PREFS },
      historyPast: [],
      historyFuture: [],

      undo: () =>
        set((state) => {
          if (state.historyPast.length === 0) return {};
          lastHistoryPushAt = 0;
          const prev = state.historyPast[state.historyPast.length - 1];
          const nextPast = state.historyPast.slice(0, -1);
          const currentSnapshot: HistorySnapshot = {
            scenarios: state.scenarios,
            activeScenarioId: state.activeScenarioId,
          };
          return {
            scenarios: prev.scenarios,
            activeScenarioId: prev.activeScenarioId,
            historyPast: nextPast,
            historyFuture: [currentSnapshot, ...state.historyFuture].slice(0, MAX_HISTORY_ENTRIES),
          };
        }),

      redo: () =>
        set((state) => {
          if (state.historyFuture.length === 0) return {};
          lastHistoryPushAt = 0;
          const next = state.historyFuture[0];
          const nextFuture = state.historyFuture.slice(1);
          const currentSnapshot: HistorySnapshot = {
            scenarios: state.scenarios,
            activeScenarioId: state.activeScenarioId,
          };
          return {
            scenarios: next.scenarios,
            activeScenarioId: next.activeScenarioId,
            historyPast: [...state.historyPast, currentSnapshot].slice(-MAX_HISTORY_ENTRIES),
            historyFuture: nextFuture,
          };
        }),

      setProjectName: (projectName) => set({ projectName }),
      setActiveTab: (activeTab) => set({ activeTab }),
      setSelection: (selection) => set({ selection }),
      setViewColorMode: (viewColorMode) => set({ viewColorMode }),
      setShowLabels3D: (showLabels3D) => set({ showLabels3D }),
      setTransparentRoof: (transparentRoof) => set({ transparentRoof }),

      setActiveScenario: (id) =>
        set((state) => {
          const target = state.scenarios.find((s) => s.id === id);
          if (!target) return {};
          const firstVol = target.volumes[0];
          return {
            activeScenarioId: id,
            selection: firstVol
              ? { kind: 'surface', volumeId: firstVol.id, slot: 'wall_south' }
              : { kind: 'global' },
          };
        }),

      setCompareScenario: (compareScenarioId) => set({ compareScenarioId }),

      duplicateScenario: (sourceId, newName) =>
        set((state) => {
          const src = state.scenarios.find((s) => s.id === sourceId);
          if (!src) return {};
          const copy = deepClone(src);
          copy.id = uid('scen');
          copy.name = newName || `${src.name} (copie)`;
          return {
            ...withHistoryPush(state, true),
            scenarios: [...state.scenarios, copy],
            activeScenarioId: copy.id,
            compareScenarioId: src.id,
          };
        }),

      deleteScenario: (id) =>
        set((state) => {
          if (state.scenarios.length <= 1) return {};
          const remaining = state.scenarios.filter((s) => s.id !== id);
          const nextActive =
            state.activeScenarioId === id ? remaining[0].id : state.activeScenarioId;
          const nextCompare =
            state.compareScenarioId === id
              ? remaining.find((s) => s.id !== nextActive)?.id ?? null
              : state.compareScenarioId;
          return {
            ...withHistoryPush(state, true),
            scenarios: remaining,
            activeScenarioId: nextActive,
            compareScenarioId: nextCompare,
          };
        }),

      renameScenario: (id, name, description) =>
        set((state) => ({
          ...withHistoryPush(state),
          scenarios: state.scenarios.map((s) =>
            s.id === id
              ? { ...s, name, description: description !== undefined ? description : s.description }
              : s
          ),
        })),

      loadTemplate: (templateId) =>
        set((state) => {
          const tpl = HOUSE_TEMPLATES.find((t) => t.id === templateId);
          if (!tpl) return {};
          const cloned = deepClone(tpl.scenarios);
          return {
            ...withHistoryPush(state, true),
            projectName: tpl.name,
            scenarios: cloned,
            activeScenarioId: cloned[0].id,
            compareScenarioId: cloned[1]?.id ?? null,
            selection: cloned[0].volumes[0]
              ? { kind: 'surface', volumeId: cloned[0].volumes[0].id, slot: 'wall_south' }
              : { kind: 'global' },
          };
        }),

      importProjectJson: (jsonText) => {
        try {
          const parsed = JSON.parse(jsonText);
          if (!parsed || !Array.isArray(parsed.scenarios) || parsed.scenarios.length === 0) {
            return { ok: false, error: 'Format JSON invalide (champ scenarios manquant).' };
          }
          const importedActiveId =
            typeof parsed.activeScenarioId === 'string' &&
            parsed.scenarios.some((s: HouseScenario) => s.id === parsed.activeScenarioId)
              ? parsed.activeScenarioId
              : parsed.scenarios[0].id;
          const activeScen =
            parsed.scenarios.find((s: HouseScenario) => s.id === importedActiveId) ??
            parsed.scenarios[0];
          set((state) => ({
            ...withHistoryPush(state, true),
            projectName: parsed.projectName || 'Projet importé',
            scenarios: parsed.scenarios,
            activeScenarioId: importedActiveId,
            compareScenarioId:
              parsed.scenarios.find((s: HouseScenario) => s.id !== importedActiveId)?.id ?? null,
            customMaterials: Array.isArray(parsed.customMaterials) ? parsed.customMaterials : [],
            pacSimPrefs:
              parsed.pacSimPrefs && typeof parsed.pacSimPrefs === 'object'
                ? { ...DEFAULT_PAC_SIM_PREFS, ...parsed.pacSimPrefs }
                : state.pacSimPrefs,
            pvViewPrefs:
              parsed.pvViewPrefs && typeof parsed.pvViewPrefs === 'object'
                ? { ...DEFAULT_PV_VIEW_PREFS, ...parsed.pvViewPrefs }
                : state.pvViewPrefs,
            selection: activeScen.volumes?.[0]
              ? { kind: 'surface', volumeId: activeScen.volumes[0].id, slot: 'wall_south' }
              : { kind: 'global' },
          }));
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : 'Erreur de lecture JSON',
          };
        }
      },

      addVolume: (heated = true) =>
        set((state) => {
          const active = state.scenarios.find((s) => s.id === state.activeScenarioId);
          if (!active) return {};
          const offset = active.volumes.length;
          const label = heated ? `Extension ${offset}` : `Garage / Annexe ${offset}`;
          const vol = createNewVolume(label, offset * 4.5, 4.5, heated);
          return {
            ...mutateActiveScenario(state, (s) => ({
              ...s,
              volumes: [...s.volumes, vol],
            })),
            selection: { kind: 'volume', volumeId: vol.id },
          };
        }),

      deleteVolume: (volumeId) =>
        set((state) => {
          const active = state.scenarios.find((s) => s.id === state.activeScenarioId);
          if (!active || active.volumes.length <= 1) return {};
          return {
            ...mutateActiveScenario(state, (s) => ({
              ...s,
              volumes: s.volumes.filter((v) => v.id !== volumeId),
            })),
            selection: { kind: 'global' },
          };
        }),

      updateVolume: (volumeId, patch) =>
        set((state) =>
          mutateActiveScenario(state, (s) => {
            const updated = s.volumes.map((v) =>
              v.id === volumeId
                ? {
                    ...v,
                    ...patch,
                    // Si l'utilisateur déplace manuellement la position sans spécifier d'ancre, on libère l'ancrage
                    anchor:
                      patch.anchor !== undefined
                        ? patch.anchor
                        : patch.position
                        ? null
                        : v.anchor,
                    position: patch.position ? { ...v.position, ...patch.position } : v.position,
                    dimensions: patch.dimensions
                      ? { ...v.dimensions, ...patch.dimensions }
                      : v.dimensions,
                  }
                : v
            );
            return {
              ...s,
              volumes: reconcileAnchoredVolumes(updated),
            };
          })
        ),

      setVolumeAnchor: (volumeId, anchor) =>
        set((state) =>
          mutateActiveScenario(state, (s) => {
            const updated = s.volumes.map((v) =>
              v.id === volumeId ? { ...v, anchor } : v
            );
            return {
              ...s,
              volumes: reconcileAnchoredVolumes(updated),
            };
          })
        ),

      updateVolumeRoof: (volumeId, patch) =>
        set((state) =>
          mutateActiveScenario(state, (s) => ({
            ...s,
            volumes: s.volumes.map((v) =>
              v.id === volumeId ? { ...v, roof: { ...v.roof, ...patch } } : v
            ),
          }))
        ),

      updateSurfaceBoundary: (volumeId, slot, boundary, customB) =>
        set((state) =>
          mutateActiveScenario(state, (s) => ({
            ...s,
            volumes: s.volumes.map((v) =>
              v.id === volumeId
                ? {
                    ...v,
                    surfaces: {
                      ...v.surfaces,
                      [slot]: {
                        ...v.surfaces[slot],
                        boundary,
                        customB: customB !== undefined ? customB : v.surfaces[slot].customB,
                      },
                    },
                  }
                : v
            ),
          }))
        ),

      setSurfaceLayers: (volumeId, slot, layers) =>
        set((state) =>
          mutateActiveScenario(state, (s) => ({
            ...s,
            volumes: s.volumes.map((v) =>
              v.id === volumeId
                ? {
                    ...v,
                    surfaces: {
                      ...v.surfaces,
                      [slot]: {
                        ...v.surfaces[slot],
                        layers: layers.map((l) => ({ ...l, id: l.id || uid('lay') })),
                      },
                    },
                  }
                : v
            ),
          }))
        ),

      applyLayersToCategory: (category, layers, onlyExterior = false) =>
        set((state) =>
          mutateActiveScenario(state, (s) => ({
            ...s,
            volumes: s.volumes.map((v) => {
              if (!v.heated) return v;
              const nextSurfaces = { ...v.surfaces };
              for (const key of Object.keys(nextSurfaces) as SurfaceSlot[]) {
                const surf = nextSurfaces[key];
                if (surf.category !== category) continue;
                if (onlyExterior && surf.boundary === 'party_wall_heated') continue;
                nextSurfaces[key] = {
                  ...surf,
                  layers: layers.map((l) => ({ ...l, id: uid('lay') })),
                };
              }
              return { ...v, surfaces: nextSurfaces };
            }),
          }))
        ),

      addLayer: (volumeId, slot, materialId, thicknessMm) =>
        set((state) =>
          mutateActiveScenario(state, (s) => ({
            ...s,
            volumes: s.volumes.map((v) => {
              if (v.id !== volumeId) return v;
              const surf = v.surfaces[slot];
              const newLayer: MaterialLayer = {
                id: uid('lay'),
                materialId,
                thicknessMm,
              };
              return {
                ...v,
                surfaces: {
                  ...v.surfaces,
                  [slot]: { ...surf, layers: [...surf.layers, newLayer] },
                },
              };
            }),
          }))
        ),

      updateLayer: (volumeId, slot, layerId, patch) =>
        set((state) =>
          mutateActiveScenario(state, (s) => ({
            ...s,
            volumes: s.volumes.map((v) => {
              if (v.id !== volumeId) return v;
              const surf = v.surfaces[slot];
              return {
                ...v,
                surfaces: {
                  ...v.surfaces,
                  [slot]: {
                    ...surf,
                    layers: surf.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l)),
                  },
                },
              };
            }),
          }))
        ),

      removeLayer: (volumeId, slot, layerId) =>
        set((state) =>
          mutateActiveScenario(state, (s) => ({
            ...s,
            volumes: s.volumes.map((v) => {
              if (v.id !== volumeId) return v;
              const surf = v.surfaces[slot];
              if (surf.layers.length <= 1) return v;
              return {
                ...v,
                surfaces: {
                  ...v.surfaces,
                  [slot]: {
                    ...surf,
                    layers: surf.layers.filter((l) => l.id !== layerId),
                  },
                },
              };
            }),
          }))
        ),

      moveLayer: (volumeId, slot, layerId, dir) =>
        set((state) =>
          mutateActiveScenario(state, (s) => ({
            ...s,
            volumes: s.volumes.map((v) => {
              if (v.id !== volumeId) return v;
              const surf = v.surfaces[slot];
              const idx = surf.layers.findIndex((l) => l.id === layerId);
              if (idx < 0) return v;
              const targetIdx = idx + dir;
              if (targetIdx < 0 || targetIdx >= surf.layers.length) return v;
              const next = [...surf.layers];
              const [moved] = next.splice(idx, 1);
              next.splice(targetIdx, 0, moved);
              return {
                ...v,
                surfaces: {
                  ...v.surfaces,
                  [slot]: { ...surf, layers: next },
                },
              };
            }),
          }))
        ),

      addOpening: (volumeId, slot, opening) =>
        set((state) => {
          const newOp: Opening = { ...opening, id: uid('op') };
          return {
            ...mutateActiveScenario(state, (s) => ({
              ...s,
              volumes: s.volumes.map((v) => {
                if (v.id !== volumeId) return v;
                const surf = v.surfaces[slot];
                return {
                  ...v,
                  surfaces: {
                    ...v.surfaces,
                    [slot]: { ...surf, openings: [...surf.openings, newOp] },
                  },
                };
              }),
            })),
          };
        }),

      updateOpening: (volumeId, slot, openingId, patch) =>
        set((state) =>
          mutateActiveScenario(state, (s) => ({
            ...s,
            volumes: s.volumes.map((v) => {
              if (v.id !== volumeId) return v;
              const surf = v.surfaces[slot];
              return {
                ...v,
                surfaces: {
                  ...v.surfaces,
                  [slot]: {
                    ...surf,
                    openings: surf.openings.map((o) =>
                      o.id === openingId ? { ...o, ...patch } : o
                    ),
                  },
                },
              };
            }),
          }))
        ),

      removeOpening: (volumeId, slot, openingId) =>
        set((state) =>
          mutateActiveScenario(state, (s) => ({
            ...s,
            volumes: s.volumes.map((v) => {
              if (v.id !== volumeId) return v;
              const surf = v.surfaces[slot];
              return {
                ...v,
                surfaces: {
                  ...v.surfaces,
                  [slot]: {
                    ...surf,
                    openings: surf.openings.filter((o) => o.id !== openingId),
                  },
                },
              };
            }),
          }))
        ),

      recalibrateTotalHabitableArea: (targetTotalM2) =>
        set((state) =>
          mutateActiveScenario(state, (s) => {
            if (targetTotalM2 == null || targetTotalM2 <= 0) {
              return {
                ...s,
                volumes: s.volumes.map((v) => ({
                  ...v,
                  dimensions: { ...v.dimensions, habitableAreaOverrideM2: null },
                })),
              };
            }
            const heatedIndices = s.volumes
              .map((v, i) => (v.heated ? i : -1))
              .filter((i) => i >= 0);
            const autoByVol = s.volumes.map((v) =>
              v.heated ? computeVolumeGeometry(v).autoHabitableAreaM2 : 0
            );
            const totalAuto = autoByVol.reduce((a, b) => a + b, 0);
            if (totalAuto <= 0 || heatedIndices.length === 0) return s;

            let allocated = 0;
            return {
              ...s,
              volumes: s.volumes.map((v, idx) => {
                if (!v.heated) return v;
                const isLastHeated = idx === heatedIndices[heatedIndices.length - 1];
                const share = isLastHeated
                  ? Math.max(1, Math.round((targetTotalM2 - allocated) * 10) / 10)
                  : Math.round(((autoByVol[idx] / totalAuto) * targetTotalM2) * 10) / 10;
                allocated += share;
                return {
                  ...v,
                  dimensions: {
                    ...v.dimensions,
                    habitableAreaOverrideM2: share,
                  },
                };
              }),
            };
          })
        ),

      updateOrientation: (deg) =>
        set((state) => {
          const norm = ((Math.round(deg) % 360) + 360) % 360;
          return mutateActiveScenario(state, (s) => ({
            ...s,
            orientationDeg: norm,
          }));
        }),

      updateClimate: (patch) =>
        set((state) =>
          mutateActiveScenario(state, (s) => ({
            ...s,
            climate: { ...s.climate, ...patch },
          }))
        ),

      updateVentilation: (patch) =>
        set((state) =>
          mutateActiveScenario(state, (s) => ({
            ...s,
            ventilation: { ...s.ventilation, ...patch },
          }))
        ),

      updateThermalBridges: (patch) =>
        set((state) =>
          mutateActiveScenario(state, (s) => ({
            ...s,
            thermalBridges: { ...s.thermalBridges, ...patch },
          }))
        ),

      updateHeatPump: (patch) =>
        set((state) =>
          mutateActiveScenario(state, (s) => ({
            ...s,
            heatPump: { ...s.heatPump, ...patch },
          }))
        ),

      setPacLayout: (layout) =>
        set((state) => {
          const active = state.scenarios.find((s) => s.id === state.activeScenarioId);
          // Ne pas créer d'étape d'annulation lors de l'initialisation automatique initiale
          const shouldRecord = Boolean(active?.pacLayout);
          return mutateActiveScenario(
            state,
            (s) => ({
              ...s,
              pacLayout: layout,
            }),
            shouldRecord
          );
        }),

      updatePacLayout: (updater) =>
        set((state) =>
          mutateActiveScenario(state, (s) => {
            if (!s.pacLayout) return s;
            return {
              ...s,
              pacLayout: updater(s.pacLayout),
            };
          })
        ),

      updatePacSimPrefs: (patch) =>
        set((state) => ({
          pacSimPrefs: { ...state.pacSimPrefs, ...patch },
        })),

      updateMonthlyPvOptions: (patch) =>
        set((state) =>
          mutateActiveScenario(state, (s) => ({
            ...s,
            monthlyPvOptions: { ...(s.monthlyPvOptions ?? {}), ...patch },
          }))
        ),

      updatePvViewPrefs: (patch) =>
        set((state) => ({
          pvViewPrefs: { ...state.pvViewPrefs, ...patch },
        })),

      addCustomMaterial: (mat) => {
        const id = uid('mat_custom');
        set((state) => ({
          customMaterials: [...state.customMaterials, { ...mat, id, isCustom: true }],
        }));
        return id;
      },
    }),
    {
      name: 'thermomaison-3d-storage-v2',
      partialize: (state) => ({
        projectName: state.projectName,
        scenarios: state.scenarios,
        activeScenarioId: state.activeScenarioId,
        compareScenarioId: state.compareScenarioId,
        customMaterials: state.customMaterials,
        activeTab: state.activeTab,
        viewColorMode: state.viewColorMode,
        showLabels3D: state.showLabels3D,
        transparentRoof: state.transparentRoof,
        pacSimPrefs: state.pacSimPrefs,
        pvViewPrefs: state.pvViewPrefs,
      }),
      merge: (persistedState, currentState) => {
        const p = (persistedState ?? {}) as Partial<HouseStoreState>;
        const mergedScenarios =
          Array.isArray(p.scenarios) && p.scenarios.length > 0
            ? p.scenarios
            : currentState.scenarios;
        const activeId =
          p.activeScenarioId && mergedScenarios.some((s) => s.id === p.activeScenarioId)
            ? p.activeScenarioId
            : mergedScenarios[0].id;
        const activeScen = mergedScenarios.find((s) => s.id === activeId) ?? mergedScenarios[0];
        const firstVolId = activeScen.volumes?.[0]?.id;
        return {
          ...currentState,
          ...p,
          scenarios: mergedScenarios,
          activeScenarioId: activeId,
          selection: firstVolId
            ? { kind: 'surface', volumeId: firstVolId, slot: 'wall_south' }
            : { kind: 'global' },
          pacSimPrefs: {
            ...DEFAULT_PAC_SIM_PREFS,
            ...(p.pacSimPrefs ?? {}),
          },
          pvViewPrefs: {
            ...DEFAULT_PV_VIEW_PREFS,
            ...(p.pvViewPrefs ?? {}),
          },
        };
      },
    }
  )
);
