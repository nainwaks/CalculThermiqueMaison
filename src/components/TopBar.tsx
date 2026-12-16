import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Box,
  Check,
  ClipboardList,
  Copy,
  Download,
  FileText,
  FolderOpen,
  GitCompare,
  Home,
  LayoutGrid,
  Pencil,
  Redo2,
  Sun,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { HOUSE_TEMPLATES } from '../data/presets';
import { ActiveTab, useHouseStore } from '../store/useHouseStore';
import { computeScenarioReport } from '../engine/heatLoss';
import { openPrintableWhitePaper } from '../engine/whitePaperGenerator';
import { openPrintableContractorDossier } from '../engine/contractorDossierGenerator';

export const TopBar: React.FC = () => {
  const {
    projectName,
    scenarios,
    activeScenarioId,
    activeTab,
    customMaterials,
    pacSimPrefs,
    pvViewPrefs,
    historyPast,
    historyFuture,
    undo,
    redo,
    setActiveTab,
    setActiveScenario,
    duplicateScenario,
    deleteScenario,
    renameScenario,
    loadTemplate,
    importProjectJson,
  } = useHouseStore();

  const [showTemplates, setShowTemplates] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const renameInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeScenario = scenarios.find((s) => s.id === activeScenarioId) ?? scenarios[0];

  useEffect(() => {
    setIsRenaming(false);
  }, [activeScenarioId]);

  useEffect(() => {
    if (isRenaming) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [isRenaming]);

  const startRenaming = () => {
    if (!activeScenario) return;
    setRenameDraft(activeScenario.name);
    setIsRenaming(true);
  };

  const commitRename = () => {
    const trimmed = renameDraft.trim();
    if (trimmed && activeScenario && trimmed !== activeScenario.name) {
      renameScenario(activeScenario.id, trimmed);
    }
    setIsRenaming(false);
  };

  const cancelRename = () => {
    setIsRenaming(false);
  };

  const handleExport = () => {
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      projectName,
      activeScenarioId,
      scenarios,
      customMaterials,
      pacSimPrefs,
      pvViewPrefs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectName.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = importProjectJson(String(reader.result || ''));
      if (!res.ok) {
        setImportError(res.error || 'Fichier invalide');
        setTimeout(() => setImportError(null), 4000);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const tabs: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: 'studio', label: 'Studio 3D', icon: <Box className="w-3.5 h-3.5" /> },
    { id: 'pac_layout', label: 'Implantation PAC', icon: <LayoutGrid className="w-3.5 h-3.5" /> },
    { id: 'report', label: 'Bilan détaillé', icon: <BarChart3 className="w-3.5 h-3.5" /> },
    { id: 'monthly_pv', label: 'Conso & PV', icon: <Sun className="w-3.5 h-3.5" /> },
    {
      id: 'compare',
      label: `Comparer (${scenarios.length})`,
      icon: <GitCompare className="w-3.5 h-3.5" />,
    },
  ];

  return (
    <header className="h-14 shrink-0 bg-slate-950 border-b border-slate-800 px-3 py-2 flex items-center justify-between gap-3 z-20">
      {/* Logo & titre */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center shadow-lg shadow-sky-500/20 shrink-0">
          <Home className="w-4 h-4 text-slate-950 stroke-[2.5]" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-bold text-white leading-none tracking-tight flex items-center gap-1.5">
            ThermoMaison <span className="text-sky-400">3D</span>
          </div>
          <div className="text-[11px] text-slate-400 truncate max-w-[200px] mt-0.5">
            EN 12831 · ISO 13786 · PAC
          </div>
        </div>
      </div>

      {/* Onglets centraux */}
      <nav className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              activeTab === t.id
                ? 'bg-sky-500 text-slate-950 font-semibold shadow-sm'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </nav>

      {/* Contrôles Annuler/Rétablir + Scénario + Modèles + Import/Export */}
      <div className="flex items-center gap-2">
        {/* Boutons Annuler / Rétablir */}
        <div className="flex items-center bg-slate-900 border border-slate-700/80 rounded-lg p-0.5">
          <button
            type="button"
            onClick={undo}
            disabled={historyPast.length === 0}
            title={
              historyPast.length > 0
                ? `Annuler la dernière action (⌘Z / Ctrl+Z) — ${historyPast.length} étape(s)`
                : 'Aucune action à annuler'
            }
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-slate-200 hover:bg-slate-800 hover:text-sky-300 disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-200 transition-colors"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Annuler</span>
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={historyFuture.length === 0}
            title={
              historyFuture.length > 0
                ? `Rétablir (⌘⇧Z / Ctrl+Y) — ${historyFuture.length} étape(s)`
                : 'Aucune action à rétablir'
            }
            className="p-1 rounded-md text-slate-300 hover:bg-slate-800 hover:text-sky-300 disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-300 transition-colors"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Sélecteur de scénario actif */}
        <div className="flex items-center gap-1 bg-slate-900 border border-slate-700/80 rounded-lg px-2 py-1">
          <span className="text-[11px] text-slate-400 hidden sm:inline">Scénario :</span>
          {isRenaming ? (
            <>
              <input
                ref={renameInputRef}
                type="text"
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitRename();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelRename();
                  }
                }}
                aria-label="Nouveau nom du scénario"
                className="bg-slate-950 border border-sky-500/70 rounded px-1.5 py-0.5 text-xs font-semibold text-white focus:outline-none w-40"
              />
              <button
                type="button"
                onClick={commitRename}
                title="Valider le nouveau nom"
                className="p-1 rounded hover:bg-slate-800 text-emerald-400 hover:text-emerald-300 transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={cancelRename}
                title="Annuler"
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <>
              <select
                value={activeScenarioId}
                onChange={(e) => setActiveScenario(e.target.value)}
                className="bg-transparent text-xs font-semibold text-sky-300 focus:outline-none max-w-[175px]"
              >
                {scenarios.map((s) => (
                  <option key={s.id} value={s.id} className="bg-slate-900 text-slate-100">
                    {s.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={startRenaming}
                title="Renommer ce scénario"
                className="p-1 rounded hover:bg-slate-800 text-slate-300 hover:text-sky-300 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() =>
                  duplicateScenario(
                    activeScenarioId,
                    `Variante ${scenarios.length + 1}`
                  )
                }
                title="Dupliquer ce scénario pour simuler une rénovation"
                className="p-1 rounded hover:bg-slate-800 text-slate-300 hover:text-sky-300 transition-colors"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>

              {scenarios.length > 1 && (
                <button
                  type="button"
                  onClick={() => deleteScenario(activeScenarioId)}
                  title="Supprimer ce scénario"
                  className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-rose-400 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          )}
        </div>

        {/* Menu Modèles types */}
        <div className="relative">
          <button
            onClick={() => setShowTemplates((v) => !v)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700/80 transition-colors"
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden md:inline">Modèles</span>
          </button>

          {showTemplates && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setShowTemplates(false)}
              />
              <div className="absolute right-0 mt-1.5 w-80 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-2 z-40 space-y-1">
                <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Charger une maison type
                </div>
                {HOUSE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    onClick={() => {
                      loadTemplate(tpl.id);
                      setShowTemplates(false);
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-800 transition-colors"
                  >
                    <div className="text-xs font-semibold text-white">{tpl.name}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{tpl.subtitle}</div>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Export Dossier Technique Bâti pour entreprise PAC (sans pertes W) */}
        <button
          onClick={() => {
            const activeScen =
              scenarios.find((s) => s.id === activeScenarioId) ?? scenarios[0];
            if (!activeScen) return;
            const rep = computeScenarioReport(activeScen, customMaterials);
            openPrintableContractorDossier(activeScen, rep, customMaterials);
          }}
          title="Exporter le Dossier Bâti Entreprise PAC (parois couche par couche, coupes, ouvrants repérés en 3D, plans vierges — sans pertes en Watts)"
          className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-xs font-medium transition-colors"
        >
          <ClipboardList className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Dossier PAC</span>
        </button>

        {/* Export White Paper PDF (sur la maison active) */}
        <button
          onClick={() => {
            const activeScen =
              scenarios.find((s) => s.id === activeScenarioId) ?? scenarios[0];
            if (!activeScen) return;
            const rep = computeScenarioReport(activeScen, customMaterials);
            openPrintableWhitePaper(activeScen, rep);
          }}
          title="Exporter le White Paper PDF (méthodologie + calcul chiffré pas à pas sur votre maison actuelle)"
          className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 text-xs font-medium transition-colors"
        >
          <FileText className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">White Paper PDF</span>
        </button>

        {/* Export / Import JSON */}
        <button
          onClick={handleExport}
          title="Exporter le projet en JSON"
          className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700/80 transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => fileInputRef.current?.click()}
          title="Importer un projet JSON"
          className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700/80 transition-colors"
        >
          <Upload className="w-3.5 h-3.5" />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleImportFile}
          className="hidden"
        />
      </div>

      {importError && (
        <div className="fixed top-14 right-4 z-50 bg-rose-950 border border-rose-500/60 text-rose-200 px-3 py-2 rounded-lg text-xs shadow-xl">
          {importError}
        </div>
      )}
    </header>
  );
};
