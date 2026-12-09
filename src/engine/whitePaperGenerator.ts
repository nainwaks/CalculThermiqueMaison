import { HouseScenario, MaterialDef, ScenarioThermalReport, SurfaceResult } from '../types/thermal';
import { buildDefaultPacLayout } from '../data/defaultPacLayout';
import {
  evaluatePacInstallation,
  getVolumesForFloor,
  projectOpeningsTo2D,
} from './pacLayoutEngine';
import {
  runCoupledHouseAirflowSimulation,
  runFloorAirflowSimulation,
} from './airflowSimulation';
import { matchHardwareForBrand } from '../data/pacHardwareCatalog';
import { computeFloorExposedPerimeter, computeVolumeGeometry } from './geometry';
import { getFrameById, getGlazingById } from './materials';

function fmt(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return '—';
  return n.toFixed(digits).replace('.', ',');
}

function fmtInt(n: number): string {
  if (!Number.isFinite(n)) return '—';
  return Math.round(n).toLocaleString('fr-FR');
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface WorkedExampleData {
  scenario: HouseScenario;
  report: ScenarioThermalReport;
  sampleWall: SurfaceResult | null;
  sampleRoof: SurfaceResult | null;
  sampleFloor: SurfaceResult | null;
  sampleFloorVolGeom: {
    areaM2: number;
    exposedPerimeterM: number;
    bPrime: number;
  } | null;
  sampleOpening: {
    surface: SurfaceResult;
    openingRes: SurfaceResult['openings'][number];
    ug: number;
    uf: number;
    psiG: number;
    frameFraction: number;
    glazingName: string;
    frameName: string;
  } | null;
  pacLayout: NonNullable<HouseScenario['pacLayout']>;
  pacAudit: ReturnType<typeof evaluatePacInstallation>;
  airflowRdc: ReturnType<typeof runFloorAirflowSimulation>;
  airflowR1: ReturnType<typeof runFloorAirflowSimulation> | null;
  daikinRec: ReturnType<typeof matchHardwareForBrand>;
  hitachiRec: ReturnType<typeof matchHardwareForBrand>;
}

/**
 * Assemble l'ensemble des calculs intermédiaires et résultats réels du scénario actif
 * pour produire la section « Exemple numérique chiffré pas à pas ».
 */
export function computeWorkedExampleData(
  scenario: HouseScenario,
  report: ScenarioThermalReport
): WorkedExampleData {
  const exposedWalls = report.allSurfaces
    .filter((s) => s.category === 'wall' && s.bFactor > 0 && s.netOpaqueAreaM2 > 1)
    .sort((a, b) => b.opaqueLossW - a.opaqueLossW);
  const sampleWall = exposedWalls[0] ?? null;

  const exposedRoofs = report.allSurfaces
    .filter((s) => s.category === 'roof' && s.bFactor > 0 && s.netOpaqueAreaM2 > 1)
    .sort((a, b) => b.opaqueLossW - a.opaqueLossW);
  const sampleRoof = exposedRoofs[0] ?? null;

  const exposedFloors = report.allSurfaces
    .filter((s) => s.category === 'floor' && s.bFactor > 0 && s.netOpaqueAreaM2 > 1)
    .sort((a, b) => b.netOpaqueAreaM2 - a.netOpaqueAreaM2);
  const sampleFloor = exposedFloors[0] ?? null;

  let sampleFloorVolGeom: WorkedExampleData['sampleFloorVolGeom'] = null;
  if (sampleFloor) {
    const vol = scenario.volumes.find((v) => v.id === sampleFloor.volumeId);
    if (vol) {
      const p = computeFloorExposedPerimeter(vol, scenario.volumes);
      const a = sampleFloor.netOpaqueAreaM2;
      sampleFloorVolGeom = {
        areaM2: a,
        exposedPerimeterM: p,
        bPrime: Math.max(1.5, a / (0.5 * Math.max(2, p))),
      };
    }
  }

  let sampleOpening: WorkedExampleData['sampleOpening'] = null;
  for (const surf of report.allSurfaces) {
    for (const opRes of surf.openings) {
      if (opRes.opening.type === 'door') continue;
      if (!sampleOpening || opRes.areaM2 > sampleOpening.openingRes.areaM2) {
        const g = getGlazingById(opRes.opening.glazingId);
        const f = getFrameById(opRes.opening.frameId);
        sampleOpening = {
          surface: surf,
          openingRes: opRes,
          ug: g.ug,
          uf: f.uf,
          psiG: f.psiG,
          frameFraction: f.frameFraction,
          glazingName: g.name,
          frameName: f.name,
        };
      }
    }
  }

  const pacLayout = scenario.pacLayout ?? buildDefaultPacLayout(scenario, report);
  const pacAudit = evaluatePacInstallation(scenario, report, pacLayout);
  const openings2D = projectOpeningsTo2D(scenario, report);
  const hasR1 = getVolumesForFloor(scenario, 1).length > 0;
  const coupled = hasR1
    ? runCoupledHouseAirflowSimulation(
        scenario,
        report,
        pacLayout,
        openings2D,
        'winter',
        true,
        pacAudit.rooms
      )
    : null;
  const airflowRdc =
    coupled?.rdc ??
    runFloorAirflowSimulation(
      scenario,
      report,
      pacLayout,
      openings2D,
      0,
      'winter',
      true,
      pacAudit.rooms
    );
  const airflowR1 = hasR1
    ? (coupled?.r1 ??
      runFloorAirflowSimulation(
        scenario,
        report,
        pacLayout,
        openings2D,
        1,
        'winter',
        true,
        pacAudit.rooms
      ))
    : null;

  const daikinRec = matchHardwareForBrand('daikin', 'balanced', scenario, pacLayout, pacAudit);
  const hitachiRec = matchHardwareForBrand('hitachi', 'balanced', scenario, pacLayout, pacAudit);

  return {
    scenario,
    report,
    sampleWall,
    sampleRoof,
    sampleFloor,
    sampleFloorVolGeom,
    sampleOpening,
    pacLayout,
    pacAudit,
    airflowRdc,
    airflowR1,
    daikinRec,
    hitachiRec,
  };
}

/**
 * Génère la section Markdown + LaTeX « 10. Exemple Numérique Chiffré Pas à Pas »
 * directement calculée sur la maison fournie.
 */
export function buildWorkedExampleMarkdown(
  scenario: HouseScenario,
  report: ScenarioThermalReport
): string {
  const d = computeWorkedExampleData(scenario, report);
  const lines: string[] = [];

  lines.push(`## 10. Exemple Numérique Chiffré Pas à Pas : « ${scenario.name} »`);
  lines.push('');
  lines.push(
    `Cette étude chiffrée déroule l’intégralité de la chaîne de calcul de **ThermoMaison 3D** sur le scénario actif **« ${scenario.name} »** (${scenario.climate.cityLabel}, zone **${scenario.climate.zone}**, altitude ${scenario.climate.altitudeM} m).`
  );
  lines.push('');

  // 10.1 Données d'entrée et géométrie
  lines.push('### 10.1 Données climatiques et géométrie des volumes');
  lines.push('');
  lines.push(
    `- **Conditions hiver** : $T_{\\text{int}} = ${fmt(scenario.climate.tIndoor, 1)}\\,^\\circ\\text{C}$, $T_{\\text{base}} = ${fmt(scenario.climate.tBase, 1)}\\,^\\circ\\text{C}$ $\\Rightarrow \\Delta T = ${fmt(report.deltaT, 1)}\\text{ K}$, $\\text{DJU}_{18} = ${fmtInt(scenario.climate.dju)}$, orientation globale $\\psi_{\\text{maison}} = ${fmt(scenario.orientationDeg ?? 0, 0)}^\\circ$.`
  );
  lines.push(
    `- **Conditions été** : profil *${report.cooling.summerProfileLabel}*, $T_{\\text{ext,été}} = ${fmt(report.cooling.tSummerDesignExt, 1)}\\,^\\circ\\text{C}$, consigne $T_{\\text{int,été}} = ${fmt(report.cooling.tSummerIndoor, 1)}\\,^\\circ\\text{C}$, $\\text{DJC}_{\\text{eff}} = ${fmt(report.cooling.effectiveDjc, 0)}$, ${report.cooling.effectiveCoolingDays} jours climatisés.`
  );
  lines.push(
    `- **Totaux chauffés** : $A_{\\text{hab}} = ${fmt(report.heatedFloorAreaM2, 1)}\\text{ m}^2$, $V_{\\text{chauffé}} = ${fmt(report.heatedVolumeM3, 1)}\\text{ m}^3$.`
  );
  lines.push('');
  lines.push('| Volume | Statut | Dimensions $L \\times W \\times H$ (m) | Niveaux | Surface habitable ($\\text{m}^2$) | Volume chauffé ($\\text{m}^3$) | Déperdition (W) |');
  lines.push('| :--- | :---: | :---: | :---: | :---: | :---: | :---: |');
  for (const vol of scenario.volumes) {
    const geom = computeVolumeGeometry(vol);
    const vr = report.volumes.find((v) => v.volumeId === vol.id);
    lines.push(
      `| ${vol.name} | ${vol.heated ? 'Chauffé' : 'Non chauffé'} | ${fmt(vol.dimensions.length, 1)} × ${fmt(vol.dimensions.width, 1)} × ${fmt(vol.dimensions.wallHeight, 1)} | ${vol.dimensions.floorsCount} | ${fmt(geom.habitableAreaM2, 1)} | ${fmt(geom.heatedVolumeM3, 1)} | ${fmtInt(vr?.totalLossW ?? 0)} |`
    );
  }
  lines.push('');

  // 10.2 Exemple mur opaque
  if (d.sampleWall) {
    const w = d.sampleWall;
    lines.push(`### 10.2 Paroi opaque type : ${w.label} (${w.volumeName})`);
    lines.push('');
    lines.push('| Couche (Int. → Ext.) | Épaisseur $d_i$ (mm) | $\\lambda_{\\text{eff}}$ (W/(m·K)) | Résistance $R_i = d_i/\\lambda$ ($\\text{m}^2\\cdot\\text{K/W}$) |');
    lines.push('| :--- | :---: | :---: | :---: |');
    for (const l of w.layers) {
      lines.push(
        `| ${l.materialName} | ${l.thicknessMm} | ${fmt(l.lambdaEffective, 3)} | ${fmt(l.rValue, 3)} |`
      );
    }
    const rSum = w.layers.reduce((a, l) => a + l.rValue, 0);
    lines.push('');
    lines.push(
      `$$R_{\\text{tot}} = R_{si} + \\sum R_i + R_{se} = ${fmt(w.rsi, 2)} + ${fmt(rSum, 3)} + ${fmt(w.rse, 2)} = ${fmt(w.rTotal, 3)}\\;\\text{m}^2\\cdot\\text{K/W} \\implies U = \\frac{1}{${fmt(w.rTotal, 3)}} = ${fmt(w.uValue, 3)}\\;\\text{W/(m}^2\\cdot\\text{K)}$$`
    );
    lines.push(
      `$$H_{T,\\text{mur}} = U \\cdot A_{\\text{opaque}} \\cdot b = ${fmt(w.uValue, 3)} \\times ${fmt(w.netOpaqueAreaM2, 2)} \\times ${fmt(w.bFactor, 2)} = ${fmt(w.opaqueHtWK, 2)}\\;\\text{W/K} \\implies \\Phi_{\\text{mur}} = ${fmt(w.opaqueHtWK, 2)} \\times ${fmt(report.deltaT, 1)} = ${fmtInt(w.opaqueLossW)}\\;\\text{W}$$`
    );
    lines.push(
      `- **Comportement d’été (ISO 13786 + Sol-Air)** : déphasage $\\varphi = ${fmt(w.phaseShift.phaseShiftHours, 1)}\\text{ h}$, transmittance périodique $|Y_{12}| = ${fmt(w.phaseShift.periodicTransmittance, 4)}\\text{ W/(m}^2\\cdot\\text{K)}$, amortissement $\\mu = ${fmt(w.phaseShift.dampingFactor, 1)}$ (${fmt(w.phaseShift.attenuationPercent, 1)} % d’atténuation), $T_{\\text{surf,pic}} = ${fmt(w.summerSurface.peakSurfaceTempC, 1)}\\,^\\circ\\text{C}$, flux de pointe $\\varphi_{\\text{pic}} = ${fmt(w.summerSurface.peakHeatFluxWM2, 2)}\\text{ W/m}^2$ ($\\Phi_{\\text{été}} = ${fmtInt(w.summerSurface.peakHeatGainW)}\\text{ W}$).`
    );
    lines.push('');
  }

  // 10.3 Exemple toiture
  if (d.sampleRoof) {
    const r = d.sampleRoof;
    lines.push(`### 10.3 Toiture principale : ${r.label} (${r.volumeName})`);
    lines.push('');
    const rSum = r.layers.reduce((a, l) => a + l.rValue, 0);
    lines.push(
      `- **Composition** : ${r.layers.map((l) => `${l.materialName} (${l.thicknessMm} mm, $R=${fmt(l.rValue, 2)}$)`).join(' + ')}.`
    );
    lines.push(
      `$$R_{\\text{tot}} = ${fmt(r.rsi, 2)} + ${fmt(rSum, 3)} + ${fmt(r.rse, 2)} = ${fmt(r.rTotal, 3)}\\;\\text{m}^2\\cdot\\text{K/W}, \\qquad U = ${fmt(r.uValue, 3)}\\;\\text{W/(m}^2\\cdot\\text{K)}, \\qquad \\Phi_{\\text{toit}} = ${fmtInt(r.opaqueLossW)}\\;\\text{W}$$`
    );
    lines.push(
      `- **Été (SRI / Sol-Air + ISO 13786)** : absorptance $\\alpha_s = ${fmt(r.summerSurface.solarAbsorptance, 2)}$${r.summerSurface.sri != null ? ` (SRI ${r.summerSurface.sri})` : ''}, $T_{\\text{surf,pic}} = ${fmt(r.summerSurface.peakSurfaceTempC, 1)}\\,^\\circ\\text{C}$, déphasage $\\varphi = ${fmt(r.phaseShift.phaseShiftHours, 1)}\\text{ h}$, flux entrant $\\varphi_{\\text{pic}} = ${fmt(r.summerSurface.peakHeatFluxWM2, 2)}\\text{ W/m}^2$ ($\\Phi_{\\text{toit,été}} = ${fmtInt(r.summerSurface.peakHeatGainW)}\\text{ W}$).`
    );
    lines.push('');
  }

  // 10.4 Plancher bas ISO 13370
  if (d.sampleFloor && d.sampleFloorVolGeom) {
    const fl = d.sampleFloor;
    const fg = d.sampleFloorVolGeom;
    lines.push(`### 10.4 Plancher bas sur le sol (ISO 13370) : ${fl.volumeName}`);
    lines.push('');
    lines.push(
      `$$B' = \\frac{A_{\\text{sol}}}{0{,}5\\,P} = \\frac{${fmt(fg.areaM2, 1)}}{0{,}5 \\times ${fmt(fg.exposedPerimeterM, 1)}} = ${fmt(fg.bPrime, 2)}\\;\\text{m}$$`
    );
    lines.push(
      `$$R_{\\text{eq}} = ${fmt(fl.rTotal, 2)}\\;\\text{m}^2\\cdot\\text{K/W}, \\qquad U_{\\text{eq}} = ${fmt(fl.uValue, 3)}\\;\\text{W/(m}^2\\cdot\\text{K)}, \\qquad b_{\\text{eff}} = ${fmt(fl.bFactor, 2)}$$`
    );
    lines.push(
      `$$H_{T,\\text{sol}} = ${fmt(fl.uValue, 3)} \\times ${fmt(fl.netOpaqueAreaM2, 1)} \\times ${fmt(fl.bFactor, 2)} = ${fmt(fl.opaqueHtWK, 2)}\\;\\text{W/K} \\implies \\Phi_{\\text{sol}} = ${fmtInt(fl.opaqueLossW)}\\;\\text{W}$$`
    );
    if (fl.groundNote) {
      lines.push(`- *Détail ISO 13370* : ${fl.groundNote}.`);
    }
    lines.push('');
  }

  // 10.5 Menuiserie ISO 10077-1
  if (d.sampleOpening) {
    const { openingRes, surface, ug, uf, psiG, frameFraction, glazingName, frameName } =
      d.sampleOpening;
    const op = openingRes.opening;
    const isFixed = op.type === 'fixed_bay';
    const effFf = isFixed ? frameFraction * 0.55 : frameFraction;
    const effUf = isFixed ? uf * 0.88 : uf;
    const effPsi = isFixed ? psiG * 0.9 : psiG;
    const ag = openingRes.areaM2 * (1 - effFf);
    const af = openingRes.areaM2 * effFf;
    const lg = 2 * (op.width + op.height) * Math.sqrt(1 - effFf);

    lines.push(`### 10.5 Menuiserie représentative (ISO 10077-1) : ${op.name} (${surface.label})`);
    lines.push('');
    lines.push(
      `- Dimensions : $${fmt(op.width, 2)}\\times ${fmt(op.height, 2)}\\text{ m}$ ($A_w = ${fmt(openingRes.areaM2, 2)}\\text{ m}^2$), vitrage *${glazingName}* ($U_g = ${fmt(ug, 2)}$), cadre *${frameName}* ($U_{f,\\text{eff}} = ${fmt(effUf, 2)}$, $f_{f,\\text{eff}} = ${fmt(effFf * 100, 1)}\\%$, $\\psi_{g,\\text{eff}} = ${fmt(effPsi, 3)}$), volets : **${op.hasShutters ? 'oui ($\\Delta R = 0{,}12$)' : 'non'}**.`
    );
    lines.push(
      `$$U_{w,\\text{nu}} = \\frac{${fmt(ag, 2)}\\times ${fmt(ug, 2)} + ${fmt(af, 2)}\\times ${fmt(effUf, 2)} + ${fmt(lg, 2)}\\times ${fmt(effPsi, 3)}}{${fmt(openingRes.areaM2, 2)}} \\implies U_w = ${fmt(openingRes.uw, 2)}\\;\\text{W/(m}^2\\cdot\\text{K)}$$`
    );
    lines.push(
      `$$H_{T,w} = ${fmt(openingRes.uw, 2)} \\times ${fmt(openingRes.areaM2, 2)} \\times ${fmt(surface.bFactor, 2)} = ${fmt(openingRes.htWK, 2)}\\;\\text{W/K} \\implies \\Phi_w = ${fmtInt(openingRes.lossW)}\\;\\text{W}$$`
    );
    lines.push('');
  }

  // 10.6 Bilan thermique global hiver + DJU
  const b = report.breakdown;
  lines.push('### 10.6 Bilan thermique global Hiver (EN 12831 + DJU)');
  lines.push('');
  lines.push('| Poste de déperdition | Coefficient $H$ (W/K) | Déperdition à $T_{\\text{base}}$ (W) | Part (%) |');
  lines.push('| :--- | :---: | :---: | :---: |');
  const totW = Math.max(1, report.totalLossW);
  const rows = [
    ['Murs opaques', b.walls.htWK, b.walls.lossW],
    ['Toitures & plafonds opaques', b.roofs.htWK, b.roofs.lossW],
    ['Planchers bas (ISO 13370)', b.floors.htWK, b.floors.lossW],
    ['Menuiseries (fenêtres, baies, portes)', b.openings.htWK, b.openings.lossW],
    ['Ponts thermiques ($H_\\psi$)', b.thermalBridges.htWK, b.thermalBridges.lossW],
    [
      `Ventilation + Infiltrations ($Q_{\\text{vmc}}=${fmtInt(b.ventilation.airflowM3h)}$, $Q_{\\text{inf}}=${fmtInt(b.ventilation.infiltrationM3h)}\\text{ m}^3/\\text{h}$)`,
      b.ventilation.hvWK,
      b.ventilation.lossW,
    ],
  ] as const;
  for (const [lbl, h, w] of rows) {
    lines.push(`| ${lbl} | ${fmt(h, 1)} | ${fmtInt(w)} | ${fmt((w / totW) * 100, 1)} % |`);
  }
  lines.push(
    `| **TOTAL MAISON** | **${fmt(report.totalH_WK, 1)}** | **${fmtInt(report.totalLossW)}** | **100,0 %** |`
  );
  lines.push('');
  lines.push(
    `$$G = \\frac{${fmt(report.totalH_WK, 1)}}{${fmt(report.heatedVolumeM3, 1)}} = ${fmt(report.coeffG, 2)}\\;\\text{W/(m}^3\\cdot\\text{K)}, \\qquad U_{\\text{bât}} = ${fmt(report.uBat, 2)}\\;\\text{W/(m}^2\\cdot\\text{K)}, \\qquad q_{\\text{spec}} = ${fmt(report.lossPerM2W, 1)}\\;\\text{W/m}^2$$`
  );
  lines.push(
    `$$P_{\\text{reco}} = f_{\\text{sec}} \\cdot \\Phi_{\\text{tot}} = ${fmt(scenario.heatPump.sizingFactor, 2)} \\times ${fmt(report.totalLossW / 1000, 2)} = ${fmt(report.recommendedPacPowerKW, 2)}\\;\\text{kW}$$`
  );
  const effDju = Math.max(100, scenario.climate.dju + (scenario.climate.tIndoor - 19) * 210);
  const grossKWh = (report.totalH_WK * effDju * 24) / 1000;
  lines.push(
    `$$E_{\\text{brut}} = \\frac{${fmt(report.totalH_WK, 1)} \\times ${fmtInt(effDju)} \\times 24}{1000} = ${fmtInt(grossKWh)}\\;\\text{kWh/an} \\implies E_{\\text{chauf}} = 0{,}90\\,E_{\\text{brut}} - ${fmtInt(report.annualSolarGainsKWh)} = ${fmtInt(report.annualHeatingNeedKWh)}\\;\\text{kWh/an}$$`
  );
  lines.push(
    `- **Consommation finale (${report.heatingSystemLabel})** : **${fmtInt(report.annualFinalEnergyKWh)} ${report.energyUnitLabel}/an**, soit **${fmtInt(report.annualHeatingCostEur)} €/an** et **${fmtInt(report.annualHeatingCo2Kg)} kgCO₂e/an**.`
  );
  lines.push('');

  // 10.7 Bilan été & pics extrêmes
  lines.push('### 10.7 Bilan d’Été & Comparaison des Pics Extrêmes');
  lines.push('');
  lines.push(
    `- **Charge frigorifique de pointe** : $\\Phi_{\\text{froid,pic}} = ${fmtInt(report.cooling.peakCoolingLoadW)}\\text{ W}$ $\\Rightarrow P_{\\text{froid,reco}} = 1{,}10\\,\\Phi_{\\text{froid,pic}} = ${fmt(report.cooling.recommendedCoolingPowerKW, 2)}\\text{ kW}$.`
  );
  lines.push(
    `- **Appel de puissance réseau** : en grand froid ($T_{\\text{base}} = ${fmt(scenario.climate.tBase, 1)}\\,^\\circ\\text{C}$), $\\text{COP}(T_{\\text{base}}) = ${fmt(report.peaks.winterCopAtTBase, 2)} \\Rightarrow ${fmt(report.peaks.winterPeakInputKW, 2)}\\text{ ${report.peaks.winterPeakInputUnit}}$ ; en pic canicule ($${fmt(report.cooling.tSummerDesignExt, 1)}\\,^\\circ\\text{C}$), $\\text{EER}_{\\text{pic}} = ${fmt(report.peaks.summerEerAtPeak, 2)} \\Rightarrow ${fmt(report.peaks.summerPeakElecKW, 2)}\\text{ kW élec}$.`
  );
  if (report.cooling.enabled) {
    lines.push(
      `- **Climatisation saisonnière** (SEER ${fmt(report.cooling.seer, 1)}) : besoin **${fmtInt(report.cooling.annualCoolingNeedKWh)} kWh froid/an**, consommation **${fmtInt(report.cooling.annualCoolingElecKWh)} kWh élec/an** (**${fmtInt(report.cooling.annualCoolingCostEur)} €/an**).`
    );
  }
  lines.push('');

  // 10.8 Implantation PAC 2D & Simulation aéraulique
  lines.push('### 10.8 Implantation PAC Air-Air 2D, Modulation & Portée Thermique');
  lines.push('');
  const allRoomStats = new Map(
    [...d.airflowRdc.roomStats, ...(d.airflowR1?.roomStats ?? [])].map((st) => [st.roomId, st])
  );
  lines.push('| Pièce | Étage | Surface ($\\text{m}^2$) | $\\Phi_{\\text{hiv}}$ (W) | $\\Phi_{\\text{req,hiv}}$ (W) | $\\Phi_{\\text{été}}$ (W) | Calibre reco. (kW) | $T_{\\text{moy}}$ / $T_{\\min}$ simu 2D (°C) |');
  lines.push('| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |');
  for (const r of d.pacAudit.rooms.filter((rm) => rm.heated)) {
    const st = allRoomStats.get(r.roomId);
    lines.push(
      `| ${r.roomName} | ${r.floorIndex === 0 ? 'RDC' : 'R+1'} | ${fmt(r.areaM2, 1)} | ${fmtInt(r.winterLossW)} | ${fmtInt(r.winterRequiredW)} | ${fmtInt(r.summerPeakW)} | ${fmt(r.recommendedUnitKW, 1)} | ${st ? `${fmt(st.avgTempC, 1)} / ${fmt(st.worstTempC, 1)}` : '—'} |`
    );
  }
  lines.push('');
  lines.push(
    `- **Synthèse audit implantation** : **${d.pacAudit.totalOutdoorUnits} UE** (${fmt(d.pacAudit.totalOutdoorKW, 1)} kW utiles), **${d.pacAudit.totalIndoorUnits} UI** (${fmt(d.pacAudit.totalIndoorKW, 1)} kW utiles), **${fmt(d.pacAudit.totalPipeLengthM, 1)} m** de liaisons frigo cumulées, **${d.pacAudit.pumpsNeededCount}** pompe(s) de relevage, score qualité **${d.pacAudit.score100}/100**.`
  );
  if (d.airflowR1?.stackEffect?.enabled) {
    const se = d.airflowR1.stackEffect;
    const regimeTxt =
      se.regime === 'buoyancy_up'
        ? `tirage ascendant par flottabilité (${fmtInt(se.buoyancyFlowM3h)} m³/h)`
        : se.regime === 'stratified'
          ? `stratification stable (${fmtInt(se.buoyancyFlowM3h)} m³/h résiduel)`
          : 'équilibre thermique inter-étages';
    const arrow = se.heatTransferRdcToR1W >= 0 ? '↑' : '↓';
    const sign = se.heatTransferRdcToR1W >= 0 ? '+' : '';
    lines.push(
      `- **Couplage 2,5D effet cheminée (trémie ${fmt(se.openingAreaM2, 1)} m², $\\Delta z = ${fmt(se.deltaZM, 2)}\\text{ m}$)** : cage RDC $${fmt(se.rdcStairTempC, 1)}\\,^\\circ\\text{C}$ → palier R+1 $${fmt(se.r1StairTempC, 1)}\\,^\\circ\\text{C}$, flux vertical **${arrow} ${sign}${fmtInt(se.heatTransferRdcToR1W)} W (RDC → R+1)**, régime : *${regimeTxt}*${se.vmcTransferM3h !== 0 ? `, transfert VMC inter-étages ${se.vmcTransferM3h > 0 ? '+' : ''}${fmtInt(se.vmcTransferM3h)} m³/h` : ''}.`
    );
  }
  lines.push('');

  // 10.9 Comparatif matériel Daikin vs Hitachi
  lines.push('### 10.9 Correspondance Matériel Commercial (Daikin vs Hitachi R-32)');
  lines.push('');
  lines.push('| Critère | Daikin (*Perfera / MXM-A*) | Hitachi (*airHome 600 / Multi Pro RAM-G*) |');
  lines.push('| :--- | :--- | :--- |');
  lines.push(
    `| Groupes extérieurs (UE) | ${d.daikinRec.groups.map((g) => `\`${g.spec.model}\``).join(' + ')} | ${d.hitachiRec.groups.map((g) => `\`${g.spec.model}\``).join(' + ')} |`
  );
  lines.push(
    `| Unités intérieures (UI) | ${d.daikinRec.groups.flatMap((g) => g.connectedIndoors.map((i) => `\`${i.spec.model}\``)).join(', ')} | ${d.hitachiRec.groups.flatMap((g) => g.connectedIndoors.map((i) => `\`${i.spec.model}\``)).join(', ')} |`
  );
  lines.push(
    `| Puissance chaud nominale (+7 °C) | ${fmt(d.daikinRec.totalRatedHeatKW, 1)} kW | ${fmt(d.hitachiRec.totalRatedHeatKW, 1)} kW |`
  );
  lines.push(
    `| **Plage modulation chaud (min–max)** | **${fmt(d.daikinRec.totalHeatModRangeKW[0], 1)} – ${fmt(d.daikinRec.totalHeatModRangeKW[1], 1)} kW** | **${fmt(d.hitachiRec.totalHeatModRangeKW[0], 1)} – ${fmt(d.hitachiRec.totalHeatModRangeKW[1], 1)} kW** |`
  );
  lines.push(
    `| Puissance estimée à $T_{\\text{base}}$ (${fmt(scenario.climate.tBase, 0)} °C) | ${fmt(d.daikinRec.totalHeatAtTBaseKW, 1)} kW | ${fmt(d.hitachiRec.totalHeatAtTBaseKW, 1)} kW |`
  );
  lines.push(
    `| SCOP / SEER pondérés | **${fmt(d.daikinRec.weightedScop, 2)}** (${d.daikinRec.heatEnergyClass}) / **${fmt(d.daikinRec.weightedSeer, 1)}** (${d.daikinRec.coolEnergyClass}) | **${fmt(d.hitachiRec.weightedScop, 2)}** (${d.hitachiRec.heatEnergyClass}) / **${fmt(d.hitachiRec.weightedSeer, 1)}** (${d.hitachiRec.coolEnergyClass}) |`
  );
  lines.push('');

  return lines.join('\n');
}

/**
 * Génère le White Paper complet en HTML A4 autonome et prêt à imprimer en PDF
 * (avec diagramme SVG vectoriel, formules mathématiques mises en page,
 * tableaux normatifs et l'exemple numérique pas à pas calculé en direct sur la maison active).
 */
export function buildPrintableWhitePaperHtml(
  scenario: HouseScenario,
  report: ScenarioThermalReport
): string {
  const d = computeWorkedExampleData(scenario, report);
  const nowStr = new Date().toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const b = report.breakdown;
  const totW = Math.max(1, report.totalLossW);
  const effDju = Math.max(100, scenario.climate.dju + (scenario.climate.tIndoor - 19) * 210);
  const grossKWh = (report.totalH_WK * effDju * 24) / 1000;

  const allRoomStats = new Map(
    [...d.airflowRdc.roomStats, ...(d.airflowR1?.roomStats ?? [])].map((st) => [st.roomId, st])
  );

  // Construire les sous-blocs de l'exemple chiffré
  const volumesRowsHtml = scenario.volumes
    .map((vol) => {
      const geom = computeVolumeGeometry(vol);
      const vr = report.volumes.find((v) => v.volumeId === vol.id);
      return `<tr>
        <td><strong>${escHtml(vol.name)}</strong></td>
        <td class="num">${vol.heated ? 'Chauffé' : 'Non chauffé'}</td>
        <td class="num">${fmt(vol.dimensions.length, 1)} × ${fmt(vol.dimensions.width, 1)} × ${fmt(vol.dimensions.wallHeight, 1)} m</td>
        <td class="num">${vol.dimensions.floorsCount}</td>
        <td class="num">${fmt(geom.habitableAreaM2, 1)} m²</td>
        <td class="num">${fmt(geom.heatedVolumeM3, 1)} m³</td>
        <td class="num"><strong>${fmtInt(vr?.totalLossW ?? 0)} W</strong></td>
      </tr>`;
    })
    .join('');

  const wallBlockHtml = d.sampleWall
    ? (() => {
        const w = d.sampleWall;
        const rSum = w.layers.reduce((a, l) => a + l.rValue, 0);
        const layersRows = w.layers
          .map(
            (l) => `<tr>
              <td>${escHtml(l.materialName)}</td>
              <td class="num">${l.thicknessMm} mm</td>
              <td class="num">${fmt(l.lambdaEffective, 3)}</td>
              <td class="num"><strong>${fmt(l.rValue, 3)}</strong></td>
            </tr>`
          )
          .join('');
        return `<div class="worked-card">
          <h4>10.2 Paroi opaque type : ${escHtml(w.label)} (${escHtml(w.volumeName)})</h4>
          <table>
            <thead><tr><th>Couche (Int. → Ext.)</th><th class="num">Épaisseur d<sub>i</sub></th><th class="num">&lambda;<sub>eff</sub> (W/m·K)</th><th class="num">R<sub>i</sub> = d<sub>i</sub>/&lambda; (m²·K/W)</th></tr></thead>
            <tbody>${layersRows}</tbody>
          </table>
          <div class="eq">
            R<sub>tot</sub> = R<sub>si</sub> + &Sigma;R<sub>i</sub> + R<sub>se</sub> = ${fmt(w.rsi, 2)} + ${fmt(rSum, 3)} + ${fmt(w.rse, 2)} = <strong>${fmt(w.rTotal, 3)} m²·K/W</strong> &nbsp;&rArr;&nbsp; U = 1 / ${fmt(w.rTotal, 3)} = <strong>${fmt(w.uValue, 3)} W/(m²·K)</strong>
          </div>
          <div class="eq">
            H<sub>T,mur</sub> = ${fmt(w.uValue, 3)} × ${fmt(w.netOpaqueAreaM2, 2)} m² × ${fmt(w.bFactor, 2)} = <strong>${fmt(w.opaqueHtWK, 2)} W/K</strong> &nbsp;&rArr;&nbsp; &Phi;<sub>mur</sub> = ${fmt(w.opaqueHtWK, 2)} × ${fmt(report.deltaT, 1)} K = <strong>${fmtInt(w.opaqueLossW)} W</strong>
          </div>
          <p class="small"><strong>Dynamique d’été (ISO 13786 + Sol-Air) :</strong> déphasage &phi; = <strong>${fmt(w.phaseShift.phaseShiftHours, 1)} h</strong>, |Y<sub>12</sub>| = ${fmt(w.phaseShift.periodicTransmittance, 4)} W/(m²·K), amortissement &mu; = ${fmt(w.phaseShift.dampingFactor, 1)} (${fmt(w.phaseShift.attenuationPercent, 1)} %), T<sub>surf,pic</sub> = ${fmt(w.summerSurface.peakSurfaceTempC, 1)} °C, flux entrant &varphi;<sub>pic</sub> = <strong>${fmt(w.summerSurface.peakHeatFluxWM2, 2)} W/m²</strong> (&Phi;<sub>été</sub> = ${fmtInt(w.summerSurface.peakHeatGainW)} W).</p>
        </div>`;
      })()
    : '';

  const roofBlockHtml = d.sampleRoof
    ? (() => {
        const r = d.sampleRoof;
        const rSum = r.layers.reduce((a, l) => a + l.rValue, 0);
        return `<div class="worked-card">
          <h4>10.3 Toiture principale : ${escHtml(r.label)} (${escHtml(r.volumeName)})</h4>
          <p class="small"><strong>Couches :</strong> ${r.layers.map((l) => `${escHtml(l.materialName)} (${l.thicknessMm} mm, R=${fmt(l.rValue, 2)})`).join(' + ')}.</p>
          <div class="eq">
            R<sub>tot</sub> = ${fmt(r.rsi, 2)} + ${fmt(rSum, 3)} + ${fmt(r.rse, 2)} = <strong>${fmt(r.rTotal, 3)} m²·K/W</strong> &nbsp;|&nbsp; U = <strong>${fmt(r.uValue, 3)} W/(m²·K)</strong> &nbsp;|&nbsp; &Phi;<sub>toit</sub> = <strong>${fmtInt(r.opaqueLossW)} W</strong>
          </div>
          <p class="small"><strong>Confort d’été (SRI + ISO 13786) :</strong> &alpha;<sub>s</sub> = ${fmt(r.summerSurface.solarAbsorptance, 2)}${r.summerSurface.sri != null ? ` (SRI ${r.summerSurface.sri})` : ''}, T<sub>surf,pic</sub> = <strong>${fmt(r.summerSurface.peakSurfaceTempC, 1)} °C</strong>, déphasage &phi; = <strong>${fmt(r.phaseShift.phaseShiftHours, 1)} h</strong>, flux entrant &varphi;<sub>pic</sub> = <strong>${fmt(r.summerSurface.peakHeatFluxWM2, 2)} W/m²</strong> (&Phi;<sub>toit,été</sub> = ${fmtInt(r.summerSurface.peakHeatGainW)} W).</p>
        </div>`;
      })()
    : '';

  const floorBlockHtml =
    d.sampleFloor && d.sampleFloorVolGeom
      ? (() => {
          const fl = d.sampleFloor;
          const fg = d.sampleFloorVolGeom;
          return `<div class="worked-card">
            <h4>10.4 Plancher bas sur le sol (NF EN ISO 13370) : ${escHtml(fl.volumeName)}</h4>
            <div class="eq">
              B' = A<sub>sol</sub> / (0,5·P) = ${fmt(fg.areaM2, 1)} / (0,5 × ${fmt(fg.exposedPerimeterM, 1)}) = <strong>${fmt(fg.bPrime, 2)} m</strong>
            </div>
            <div class="eq">
              R<sub>eq</sub> = <strong>${fmt(fl.rTotal, 2)} m²·K/W</strong> &nbsp;|&nbsp; U<sub>eq</sub> = <strong>${fmt(fl.uValue, 3)} W/(m²·K)</strong> &nbsp;|&nbsp; b<sub>eff</sub> = <strong>${fmt(fl.bFactor, 2)}</strong> &nbsp;&rArr;&nbsp; &Phi;<sub>sol</sub> = <strong>${fmtInt(fl.opaqueLossW)} W</strong>
            </div>
            ${fl.groundNote ? `<p class="small">${escHtml(fl.groundNote)}</p>` : ''}
          </div>`;
        })()
      : '';

  const openingBlockHtml = d.sampleOpening
    ? (() => {
        const { openingRes, surface, ug, uf, psiG, frameFraction, glazingName, frameName } =
          d.sampleOpening;
        const op = openingRes.opening;
        const isFixed = op.type === 'fixed_bay';
        const effFf = isFixed ? frameFraction * 0.55 : frameFraction;
        const effUf = isFixed ? uf * 0.88 : uf;
        const effPsi = isFixed ? psiG * 0.9 : psiG;
        const ag = openingRes.areaM2 * (1 - effFf);
        const af = openingRes.areaM2 * effFf;
        const lg = 2 * (op.width + op.height) * Math.sqrt(1 - effFf);
        return `<div class="worked-card">
          <h4>10.5 Menuiserie représentative (NF EN ISO 10077-1) : ${escHtml(op.name)} (${escHtml(surface.label)})</h4>
          <p class="small">${fmt(op.width, 2)} × ${fmt(op.height, 2)} m (A<sub>w</sub> = ${fmt(openingRes.areaM2, 2)} m²) · ${escHtml(glazingName)} (U<sub>g</sub>=${fmt(ug, 2)}) · ${escHtml(frameName)} (U<sub>f,eff</sub>=${fmt(effUf, 2)}, f<sub>f,eff</sub>=${fmt(effFf * 100, 1)} %, &psi;<sub>g,eff</sub>=${fmt(effPsi, 3)}) · Volets : ${op.hasShutters ? 'Oui (&Delta;R=0,12)' : 'Non'}.</p>
          <div class="eq">
            U<sub>w,nu</sub> = (${fmt(ag, 2)}×${fmt(ug, 2)} + ${fmt(af, 2)}×${fmt(effUf, 2)} + ${fmt(lg, 2)}×${fmt(effPsi, 3)}) / ${fmt(openingRes.areaM2, 2)} &nbsp;&rArr;&nbsp; U<sub>w</sub> = <strong>${fmt(openingRes.uw, 2)} W/(m²·K)</strong> &nbsp;&rArr;&nbsp; &Phi;<sub>w</sub> = <strong>${fmtInt(openingRes.lossW)} W</strong>
          </div>
        </div>`;
      })()
    : '';

  const roomsRowsHtml = d.pacAudit.rooms
    .filter((rm) => rm.heated)
    .map((r) => {
      const st = allRoomStats.get(r.roomId);
      return `<tr>
        <td>${escHtml(r.roomName)}</td>
        <td class="num">${r.floorIndex === 0 ? 'RDC' : 'R+1'}</td>
        <td class="num">${fmt(r.areaM2, 1)} m²</td>
        <td class="num">${fmtInt(r.winterLossW)} W</td>
        <td class="num">${fmtInt(r.winterRequiredW)} W</td>
        <td class="num">${fmtInt(r.summerPeakW)} W</td>
        <td class="num"><strong>${fmt(r.recommendedUnitKW, 1)} kW</strong></td>
        <td class="num">${st ? `${fmt(st.avgTempC, 1)}° / ${fmt(st.worstTempC, 1)}°` : '—'}</td>
      </tr>`;
    })
    .join('');

  const stackEffectHtml = d.airflowR1?.stackEffect?.enabled
    ? (() => {
        const se = d.airflowR1!.stackEffect!;
        const regimeTxt =
          se.regime === 'buoyancy_up'
            ? `tirage ascendant par flottabilité (${fmtInt(se.buoyancyFlowM3h)} m³/h)`
            : se.regime === 'stratified'
              ? `stratification stable (${fmtInt(se.buoyancyFlowM3h)} m³/h résiduel)`
              : 'équilibre thermique inter-étages';
        const arrow = se.heatTransferRdcToR1W >= 0 ? '&uarr;' : '&darr;';
        const sign = se.heatTransferRdcToR1W >= 0 ? '+' : '';
        return `<div class="callout">
      <strong>Couplage 2,5D Effet cheminée (cage d’escalier) :</strong> trémie <strong>${fmt(se.openingAreaM2, 1)} m²</strong> (&Delta;z = ${fmt(se.deltaZM, 2)} m) · RDC ${fmt(se.rdcStairTempC, 1)} °C &rarr; R+1 ${fmt(se.r1StairTempC, 1)} °C · flux vertical net <strong>${arrow} ${sign}${fmtInt(se.heatTransferRdcToR1W)} W (RDC &rarr; R+1)</strong> · régime : <em>${regimeTxt}</em>${se.vmcTransferM3h !== 0 ? ` · transfert VMC ${se.vmcTransferM3h > 0 ? '+' : ''}${fmtInt(se.vmcTransferM3h)} m³/h` : ''}.
    </div>`;
      })()
    : '';

  const breakdownRowsHtml = [
    ['Murs (partie opaque)', b.walls.htWK, b.walls.lossW],
    ['Toitures & plafonds (partie opaque)', b.roofs.htWK, b.roofs.lossW],
    ['Planchers bas (ISO 13370)', b.floors.htWK, b.floors.lossW],
    ['Menuiseries (fenêtres, baies, portes)', b.openings.htWK, b.openings.lossW],
    ['Ponts thermiques (H<sub>&psi;</sub>)', b.thermalBridges.htWK, b.thermalBridges.lossW],
    [
      `Ventilation + Infiltrations (${fmtInt(b.ventilation.airflowM3h)} + ${fmtInt(b.ventilation.infiltrationM3h)} m³/h)`,
      b.ventilation.hvWK,
      b.ventilation.lossW,
    ],
  ]
    .map(
      ([lbl, h, w]) => `<tr>
        <td>${lbl}</td>
        <td class="num">${fmt(h as number, 1)} W/K</td>
        <td class="num">${fmtInt(w as number)} W</td>
        <td class="num">${fmt(((w as number) / totW) * 100, 1)} %</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<title>ThermoMaison 3D — White Paper Technique (${escHtml(scenario.name)})</title>
<style>
  @page {
    size: A4 portrait;
    margin: 16mm 15mm 18mm 15mm;
  }
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    color: #0f172a;
    background: #ffffff;
    font-size: 9.6pt;
    line-height: 1.48;
    margin: 0;
    padding: 0;
  }
  .print-toolbar {
    position: sticky;
    top: 0;
    z-index: 100;
    background: #0f172a;
    color: #f8fafc;
    padding: 10px 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border-bottom: 2px solid #38bdf8;
  }
  .print-toolbar button {
    background: #38bdf8;
    color: #0f172a;
    border: none;
    border-radius: 6px;
    padding: 7px 14px;
    font-weight: 700;
    font-size: 12px;
    cursor: pointer;
  }
  .print-toolbar button:hover { background: #7dd3fc; }
  .page-wrap {
    max-width: 190mm;
    margin: 0 auto;
    padding: 8mm 4mm 14mm;
  }
  @media print {
    .print-toolbar { display: none !important; }
    .page-wrap { max-width: none; padding: 0; }
    .page-break { page-break-before: always; break-before: page; }
  }
  /* Cover banner */
  .cover {
    background: linear-gradient(135deg, #0f172a 0%, #1e3a5f 60%, #0369a1 100%);
    color: #ffffff;
    border-radius: 10px;
    padding: 20px 24px;
    margin-bottom: 16px;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .cover-tag {
    display: inline-block;
    font-size: 7.5pt;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    font-weight: 700;
    color: #7dd3fc;
    background: rgba(56,189,248,0.16);
    border: 1px solid rgba(125,211,252,0.4);
    padding: 2px 8px;
    border-radius: 99px;
    margin-bottom: 8px;
  }
  .cover h1 {
    margin: 0 0 6px;
    font-size: 19pt;
    line-height: 1.15;
    letter-spacing: -0.02em;
  }
  .cover p {
    margin: 0;
    font-size: 9.5pt;
    color: #e2e8f0;
  }
  .cover-meta {
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid rgba(255,255,255,0.2);
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    font-size: 8.5pt;
    color: #bae6fd;
  }
  h2 {
    font-size: 13pt;
    color: #0369a1;
    border-bottom: 1.5px solid #bae6fd;
    padding-bottom: 3px;
    margin: 18px 0 8px;
    page-break-after: avoid;
    break-after: avoid;
  }
  h3 {
    font-size: 10.5pt;
    color: #0f172a;
    margin: 11px 0 5px;
    page-break-after: avoid;
    break-after: avoid;
  }
  h4 {
    font-size: 9.6pt;
    color: #0369a1;
    margin: 0 0 6px;
  }
  p { margin: 4px 0 7px; }
  ul { margin: 4px 0 8px 18px; padding: 0; }
  li { margin-bottom: 3px; }
  .small { font-size: 8.6pt; color: #334155; }
  .module-ref {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 8pt;
    color: #475569;
    background: #f1f5f9;
    padding: 1px 6px;
    border-radius: 4px;
    border: 1px solid #e2e8f0;
  }
  .eq {
    font-family: "Cambria Math", "STIX Two Math", Georgia, "Times New Roman", serif;
    font-size: 9.4pt;
    background: #f8fafc;
    border-left: 3px solid #0284c7;
    padding: 6px 10px;
    margin: 5px 0 7px;
    border-radius: 0 5px 5px 0;
    color: #0f172a;
    line-height: 1.7;
    page-break-inside: avoid;
    break-inside: avoid;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .frac {
    display: inline-flex;
    flex-direction: column;
    vertical-align: middle;
    text-align: center;
    margin: 0 2px;
    font-size: 0.9em;
    line-height: 1.15;
  }
  .frac > .num {
    border-bottom: 1px solid #0f172a;
    padding: 0 3px 1px;
  }
  .frac > .den {
    padding: 1px 3px 0;
  }
  .mat {
    display: inline-table;
    width: auto !important;
    vertical-align: middle;
    border-left: 1.5px solid #0f172a;
    border-right: 1.5px solid #0f172a;
    border-radius: 5px;
    padding: 1px 6px;
    margin: 0 4px;
    border-collapse: separate;
    border-spacing: 10px 2px;
  }
  .mat td {
    border: none;
    padding: 0 2px;
    text-align: center;
    background: transparent;
  }
  .cases {
    display: inline-table;
    width: auto !important;
    vertical-align: middle;
    border-left: 2px solid #0f172a;
    border-radius: 6px 0 0 6px;
    padding-left: 8px;
    margin: 0 4px;
    border-collapse: separate;
    border-spacing: 12px 2px;
  }
  .cases td {
    border: none;
    padding: 1px 2px;
    background: transparent;
    text-align: left;
  }
  .toc {
    background: #f8fafc;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    padding: 10px 14px;
    margin: 10px 0 14px;
    columns: 2;
    column-gap: 18px;
    font-size: 8.4pt;
    page-break-inside: avoid;
    break-inside: avoid;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .toc-title {
    column-span: all;
    font-size: 8.2pt;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #0369a1;
    margin-bottom: 6px;
    border-bottom: 1px solid #e2e8f0;
    padding-bottom: 3px;
  }
  .toc div { margin-bottom: 2.5px; break-inside: avoid; }
  .warn-box {
    background: #fffbeb;
    border: 1px solid #fcd34d;
    border-left: 4px solid #d97706;
    border-radius: 6px;
    padding: 9px 12px;
    margin: 8px 0 10px;
    font-size: 8.7pt;
    page-break-inside: avoid;
    break-inside: avoid;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
    margin: 10px 0 12px;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .kpi {
    background: #f8fafc;
    border: 1px solid #cbd5e1;
    border-radius: 7px;
    padding: 8px 10px;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .kpi-lbl { font-size: 7.5pt; text-transform: uppercase; color: #64748b; font-weight: 700; }
  .kpi-val { font-size: 12.5pt; font-weight: 800; color: #0f172a; margin-top: 2px; font-family: ui-monospace, monospace; }
  .kpi-sub { font-size: 7.5pt; color: #475569; margin-top: 2px; }
  .worked-card {
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    padding: 10px 12px;
    margin: 9px 0;
    background: #ffffff;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .callout {
    background: #f0f9ff;
    border: 1px solid #7dd3fc;
    border-left: 4px solid #0284c7;
    border-radius: 6px;
    padding: 8px 11px;
    margin: 8px 0 10px;
    font-size: 8.8pt;
    page-break-inside: avoid;
    break-inside: avoid;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 6px 0 10px;
    font-size: 8.4pt;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  th, td {
    border: 1px solid #cbd5e1;
    padding: 4.5px 7px;
    text-align: left;
  }
  th {
    background: #f1f5f9;
    color: #0f172a;
    font-weight: 700;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  td.num, th.num { text-align: right; font-family: ui-monospace, Menlo, monospace; }
  tr.tot td {
    background: #e0f2fe;
    font-weight: 700;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  code {
    font-family: ui-monospace, Menlo, monospace;
    font-size: 8.2pt;
    background: #f1f5f9;
    padding: 0.5px 4px;
    border-radius: 3px;
  }
  .diagram-box {
    text-align: center;
    margin: 10px 0 12px;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .footer-note {
    margin-top: 16px;
    padding-top: 8px;
    border-top: 1px solid #cbd5e1;
    font-size: 7.8pt;
    color: #64748b;
    text-align: center;
  }
</style>
</head>
<body>
  <div class="print-toolbar">
    <div>
      <strong>ThermoMaison 3D — White Paper Technique &amp; Étude Chiffrée</strong>
      <span style="opacity:.75;font-size:12px;margin-left:8px;">(${escHtml(scenario.name)})</span>
    </div>
    <button onclick="window.print()">Imprimer / Enregistrer en PDF</button>
  </div>

  <div class="page-wrap">
    <div class="cover">
      <div class="cover-tag">White Paper Technique · Méthodologie &amp; Étude Chiffrée</div>
      <h1>ThermoMaison 3D — Modélisation Thermique, Aéraulique 2,5D &amp; Dimensionnement PAC</h1>
      <p>Documentation exhaustive des modèles physiques, normatifs et numériques implémentés dans les 9 modules de calcul, illustrée par une application numérique complète pas à pas sur le scénario actif.</p>
      <div class="cover-meta">
        <span><strong>Scénario étudié :</strong> ${escHtml(scenario.name)}</span>
        <span><strong>Climat :</strong> ${escHtml(scenario.climate.cityLabel)} (${escHtml(scenario.climate.zone)}, T<sub>base</sub> ${fmt(scenario.climate.tBase, 1)} °C)</span>
        <span><strong>Référentiels :</strong> ISO 6946 · ISO 13370 · ISO 10077-1 · ISO 13786 · EN 12831</span>
        <span><strong>Date :</strong> ${escHtml(nowStr)}</span>
      </div>
    </div>

    <!-- Schéma SVG vectoriel de la chaîne de calcul -->
    <div class="diagram-box">
      <svg viewBox="0 0 780 175" width="100%" xmlns="http://www.w3.org/2000/svg" style="max-height:165px;">
        <defs>
          <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#0284c7" />
          </marker>
        </defs>
        <g font-family="-apple-system, sans-serif" font-size="9.5" text-anchor="middle">
          <rect x="8" y="12" width="136" height="52" rx="7" fill="#f0f9ff" stroke="#0284c7" stroke-width="1.3"/>
          <text x="76" y="32" font-weight="700" fill="#0f172a">1. Géométrie 3D</text>
          <text x="76" y="47" font-size="8" fill="#475569">Surfaces · Volumes · Azimuts</text>

          <rect x="166" y="12" width="144" height="52" rx="7" fill="#f0f9ff" stroke="#0284c7" stroke-width="1.3"/>
          <text x="238" y="32" font-weight="700" fill="#0f172a">2. Parois, Sol, Vitrages</text>
          <text x="238" y="47" font-size="8" fill="#475569">ISO 6946 · 13370 · 10077-1</text>

          <rect x="332" y="12" width="136" height="52" rx="7" fill="#fff7ed" stroke="#ea580c" stroke-width="1.3"/>
          <text x="400" y="32" font-weight="700" fill="#0f172a">3. Dynamique Été</text>
          <text x="400" y="47" font-size="8" fill="#9a3412">Matrices 2×2 ISO 13786</text>

          <rect x="490" y="12" width="138" height="52" rx="7" fill="#ecfdf5" stroke="#059669" stroke-width="1.3"/>
          <text x="559" y="32" font-weight="700" fill="#0f172a">4. Bilan Hiver / Été</text>
          <text x="559" y="47" font-size="8" fill="#065f46">EN 12831 · DJU · DJC · SRI</text>

          <rect x="648" y="12" width="124" height="52" rx="7" fill="#fefce8" stroke="#ca8a04" stroke-width="1.3"/>
          <text x="710" y="32" font-weight="700" fill="#0f172a">5. Solaire 3D</text>
          <text x="710" y="47" font-size="8" fill="#854d0e">Hauteur &amp; Azimut</text>

          <rect x="78" y="108" width="160" height="52" rx="7" fill="#f8fafc" stroke="#64748b" stroke-width="1.3"/>
          <text x="158" y="128" font-weight="700" fill="#0f172a">8. Analyseur Plan Image</text>
          <text x="158" y="143" font-size="8" fill="#475569">Morphologie · BFS · Portes</text>

          <rect x="268" y="108" width="174" height="52" rx="7" fill="#eff6ff" stroke="#2563eb" stroke-width="1.5"/>
          <text x="355" y="128" font-weight="700" fill="#0f172a">6. Implantation PAC 2D</text>
          <text x="355" y="143" font-size="8" fill="#1e40af">Charges · Modulation · Audit</text>

          <rect x="472" y="108" width="144" height="52" rx="7" fill="#fdf2f8" stroke="#db2777" stroke-width="1.3"/>
          <text x="544" y="128" font-weight="700" fill="#0f172a">7. Flux 2,5D PAC+VMC</text>
          <text x="544" y="143" font-size="8" fill="#9d174d">Darcy · Multigrille · Cheminée</text>

          <rect x="636" y="108" width="136" height="52" rx="7" fill="#f0fdf4" stroke="#16a34a" stroke-width="1.3"/>
          <text x="704" y="128" font-weight="700" fill="#0f172a">9. Choix Matériel</text>
          <text x="704" y="143" font-size="8" fill="#166534">Daikin &amp; Hitachi R-32</text>

          <line x1="144" y1="38" x2="164" y2="38" stroke="#0284c7" stroke-width="1.5" marker-end="url(#arr)"/>
          <line x1="310" y1="38" x2="330" y2="38" stroke="#0284c7" stroke-width="1.5" marker-end="url(#arr)"/>
          <line x1="468" y1="38" x2="488" y2="38" stroke="#0284c7" stroke-width="1.5" marker-end="url(#arr)"/>
          <path d="M 559 64 L 559 86 L 355 86 L 355 106" fill="none" stroke="#0284c7" stroke-width="1.5" marker-end="url(#arr)"/>
          <line x1="238" y1="134" x2="266" y2="134" stroke="#0284c7" stroke-width="1.5" marker-end="url(#arr)"/>
          <line x1="442" y1="134" x2="470" y2="134" stroke="#0284c7" stroke-width="1.5" marker-end="url(#arr)"/>
          <path d="M 355 160 L 355 170 L 704 170 L 704 162" fill="none" stroke="#0284c7" stroke-width="1.3" stroke-dasharray="4 3" marker-end="url(#arr)"/>
        </g>
      </svg>
    </div>

    <!-- Sommaire -->
    <div class="toc">
      <div class="toc-title">Sommaire complet du White Paper</div>
      <div><strong>1.</strong> Géométrie 3D, surfaces d’enveloppe &amp; volumes chauffés</div>
      <div><strong>2.</strong> Thermique stationnaire : ISO 6946, ISO 13370 &amp; ISO 10077-1</div>
      <div><strong>3.</strong> Dynamique estivale : matrices complexes ISO 13786</div>
      <div><strong>4.</strong> Bilan thermique global Hiver (EN 12831 / DJU) &amp; Été (Sol-Air / DJC)</div>
      <div><strong>5.</strong> Astronomie solaire &amp; trajectoire 3D</div>
      <div><strong>6.</strong> Implantation PAC Air-Air 2D, modulation &amp; audit qualité</div>
      <div><strong>7.</strong> Simulation 2,5D des flux (Darcy VMC + Jets PAC + Effet cheminée)</div>
      <div><strong>8.</strong> Interprétation automatique des fonds de plan image</div>
      <div><strong>9.</strong> Sélection matériel commercial R-32 (Daikin &amp; Hitachi)</div>
      <div><strong>10.</strong> Exemple numérique chiffré pas à pas (« ${escHtml(scenario.name)} »)</div>
      <div><strong>11.</strong> Limites du modèle &amp; bonnes pratiques d’interprétation</div>
    </div>

    <!-- ============================================================
         SECTION 1 : GÉOMÉTRIE 3D
    ============================================================ -->
    <h2>1. Géométrie 3D, Surfaces d’Enveloppe &amp; Volumes Chauffés <span class="module-ref">src/engine/geometry.ts</span></h2>

    <h3>1.1 Surfaces d’enveloppe d’un volume rectangulaire</h3>
    <p>Pour un volume parallélépipédique de longueur <em>L</em> (axe Est–Ouest <em>X</em>), largeur <em>W</em> (axe Nord–Sud <em>Z</em>), hauteur sous sablière <em>H</em>, pente de toit <em>&theta; &isin; [5°, 60°]</em> (<em>&theta; = 0°</em> pour un toit plat) et nombre de niveaux <em>N<sub>niv</sub> &ge; 1</em> :</p>
    <div class="eq">
      A<sub>sol</sub> = L · W &nbsp;&nbsp;|&nbsp;&nbsp; A<sub>N</sub> = A<sub>S</sub> = L · H &nbsp;&nbsp;|&nbsp;&nbsp; A<sub>E</sub> = A<sub>O</sub> = W · H
    </div>
    <p><strong>Toitures en combles aménagés chauffés</strong> (en combles perdus non chauffés, seule la surface horizontale <em>A<sub>plaf</sub> = L · W</em> constitue la paroi déperditive) :</p>
    <ul>
      <li><strong>Toit plat :</strong> h<sub>faît</sub> = 0, A<sub>toit</sub> = L · W.</li>
      <li><strong>Toit 2 pans (pignon), faîtage selon X</strong> (permuter L &harr; W si faîtage selon Z) :
        <div class="eq">
          h<sub>faît</sub> = <span class="frac"><span class="num">W</span><span class="den">2</span></span>·tan(&theta;) &nbsp;&nbsp;|&nbsp;&nbsp;
          L<sub>ramp</sub> = <span class="frac"><span class="num">W</span><span class="den">2·cos(&theta;)</span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
          A<sub>pan</sub> = L · L<sub>ramp</sub> &nbsp;&nbsp;|&nbsp;&nbsp;
          &Delta;A<sub>pignon</sub> = <span class="frac"><span class="num">1</span><span class="den">2</span></span>·W·h<sub>faît</sub> &nbsp;&nbsp;|&nbsp;&nbsp;
          V<sub>combles</sub> = <span class="frac"><span class="num">1</span><span class="den">2</span></span>·L·W·h<sub>faît</sub>
        </div>
      </li>
      <li><strong>Toit 4 pans (croupe)</strong>, avec s<sub>min</sub> = min(L,W), s<sub>max</sub> = max(L,W) et longueur de faîtage L<sub>f</sub> = s<sub>max</sub> &minus; s<sub>min</sub> :
        <div class="eq">
          h<sub>faît</sub> = <span class="frac"><span class="num">s<sub>min</sub></span><span class="den">2</span></span>·tan(&theta;) &nbsp;&nbsp;|&nbsp;&nbsp;
          A<sub>trapèze</sub> = <span class="frac"><span class="num">(s<sub>max</sub> + L<sub>f</sub>)·(s<sub>min</sub>/2)</span><span class="den">2·cos(&theta;)</span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
          A<sub>croupe</sub> = <span class="frac"><span class="num">s<sub>min</sub><sup>2</sup></span><span class="den">4·cos(&theta;)</span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
          V<sub>combles</sub> = <span class="frac"><span class="num">h<sub>faît</sub>·s<sub>min</sub>·(2s<sub>max</sub> + L<sub>f</sub>)</span><span class="den">6</span></span>
        </div>
      </li>
      <li><strong>Toit monopente</strong>, faîtage selon X :
        <div class="eq">
          h<sub>faît</sub> = W·tan(&theta;) &nbsp;&nbsp;|&nbsp;&nbsp;
          A<sub>pan</sub> = <span class="frac"><span class="num">L · W</span><span class="den">cos(&theta;)</span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
          V<sub>combles</sub> = <span class="frac"><span class="num">1</span><span class="den">2</span></span>·L·W·h<sub>faît</sub>
        </div>
      </li>
    </ul>

    <h3>1.2 Surface habitable, trémie d’escalier et volume d’air chauffé</h3>
    <ul>
      <li><strong>Surface habitable sous combles (loi Carrez, hauteur &gt; 1,80 m) :</strong>
        2 pans : A<sub>hab,c</sub> = L·min(W, 2(h<sub>faît</sub>&minus;1,8)/tan&theta;) ;
        4 pans : A<sub>hab,c</sub> = 0,85·A<sub>sol</sub>·[(h<sub>faît</sub>&minus;1,8)/h<sub>faît</sub>]² ;
        Monopente : A<sub>hab,c</sub> = L·min(W, (h<sub>faît</sub>&minus;1,8)/tan&theta;).
      </li>
      <li><strong>Surface habitable automatique et volume d’air chauffé</strong> (avec hauteur sous plafond effective h<sub>sp</sub> et hauteur libre de cage d’escalier h<sub>esc</sub> = N<sub>niv</sub>·h<sub>sp</sub> + 0,25·(N<sub>niv</sub>&minus;1) par défaut) :
        <div class="eq">
          A<sub>hab,auto</sub> = max(0, A<sub>sol</sub>·N<sub>niv</sub> &minus; A<sub>trémie</sub>·(N<sub>niv</sub>&minus;1)) + A<sub>hab,combles</sub> &nbsp;&nbsp;|&nbsp;&nbsp;
          V<sub>chauffé</sub> = (A<sub>base</sub> &minus; A<sub>trémie</sub>)·h<sub>sp</sub> + A<sub>trémie</sub>·h<sub>esc</sub> + V<sub>combles</sub>
        </div>
        Si l’utilisateur saisit une surface habitable réelle A<sub>hab,réelle</sub> (hors épaisseur murs/cloisons), elle surcharge A<sub>hab,auto</sub> tout en conservant les surfaces d’enveloppe extérieures exactes.
      </li>
    </ul>

    <h3>1.3 Jonctions entre volumes chauffés &amp; orientation géographique</h3>
    <ul>
      <li><strong>Murs mitoyens chauffés :</strong> si deux volumes chauffés A et B sont accolés à &le; 8 cm, la surface de contact A<sub>adj</sub> = &Delta;<sub>horiz</sub>·min(H<sub>A</sub>, H<sub>B</sub>) est déduite : <strong>A<sub>exp</sub> = max(0, A<sub>brute</sub> &minus; A<sub>adj</sub>)</strong>.</li>
      <li><strong>Périmètre exposé du plancher bas P :</strong> somme des longueurs des 4 façades diminuée des jonctions chauffées ou en limite <code>open_interior</code> / <code>party_wall_heated</code> (planché à 2 m).</li>
      <li><strong>Azimut géographique réel :</strong> &gamma; = (&gamma;<sub>0</sub> + &psi;<sub>maison</sub>) mod 360°, avec &gamma;<sub>0</sub> &isin; {0° N, 90° E, 180° S, 270° O}.</li>
    </ul>
    <table>
      <thead><tr><th>Symbole</th><th>Signification physique</th><th class="num">Unité SI</th></tr></thead>
      <tbody>
        <tr><td><em>L, W, H</em></td><td>Longueur (E–O), largeur (N–S), hauteur sablière du volume</td><td class="num">m</td></tr>
        <tr><td><em>&theta;, h<sub>faît</sub></em></td><td>Pente de toiture et hauteur du faîtage au-dessus de la sablière</td><td class="num">°, m</td></tr>
        <tr><td><em>h<sub>sp</sub>, h<sub>esc</sub></em></td><td>Hauteur sous plafond moyenne et hauteur libre de cage d’escalier</td><td class="num">m</td></tr>
        <tr><td><em>A<sub>hab</sub>, V<sub>chauffé</sub></em></td><td>Surface habitable et volume d’air intérieur chauffé</td><td class="num">m², m³</td></tr>
        <tr><td><em>A<sub>exp</sub>, P</em></td><td>Surface d’enveloppe exposée et périmètre exposé du plancher bas</td><td class="num">m², m</td></tr>
        <tr><td><em>&gamma;, &psi;<sub>maison</sub></em></td><td>Azimut géographique réel de la paroi et rotation globale horaire</td><td class="num">°</td></tr>
      </tbody>
    </table>

    <!-- ============================================================
         SECTION 2 : THERMIQUE STATIONNAIRE
    ============================================================ -->
    <h2>2. Thermique Stationnaire des Parois, Sol &amp; Menuiseries <span class="module-ref">src/engine/thermal.ts</span></h2>

    <h3>2.1 Parois opaques multicouches (NF EN ISO 6946)</h3>
    <p>Pour une paroi de <em>n</em> couches d’épaisseur <em>d<sub>i</sub></em> (m) et de conductivité thermique <em>&lambda;<sub>i</sub></em> (W/(m·K)) :</p>
    <div class="eq">
      Couche homogène : R<sub>i</sub> = <span class="frac"><span class="num">d<sub>i</sub></span><span class="den">&lambda;<sub>i</sub></span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
      R<sub>tot</sub> = R<sub>si</sub> + &Sigma;<sub>i=1..n</sub> R<sub>i</sub> + R<sub>se</sub> &nbsp;&nbsp;|&nbsp;&nbsp;
      U = <span class="frac"><span class="num">1</span><span class="den">R<sub>tot</sub></span></span>
    </div>
    <p>Pour une <strong>couche hétérogène avec ossature bois</strong> (fraction surfacique <em>f &isin; [0 ; 0,4]</em>, isolant &lambda;<sub>iso</sub>, ossature &lambda;<sub>oss</sub>) — moyenne ISO 6946 entre borne supérieure (flux parallèles) et borne inférieure (isothermes parallèles) :</p>
    <div class="eq">
      &lambda;<sub>//</sub> = (1&minus;f)&lambda;<sub>iso</sub> + f&lambda;<sub>oss</sub> &nbsp;&nbsp;|&nbsp;&nbsp;
      R<sub>sup</sub> = <span class="frac"><span class="num">1</span><span class="den">(1&minus;f)/(d<sub>i</sub>/&lambda;<sub>iso</sub>) + f/(d<sub>i</sub>/&lambda;<sub>oss</sub>)</span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
      R<sub>inf</sub> = <span class="frac"><span class="num">d<sub>i</sub></span><span class="den">&lambda;<sub>//</sub></span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
      R<sub>i</sub> = <span class="frac"><span class="num">R<sub>sup</sub> + R<sub>inf</sub></span><span class="den">2</span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
      &lambda;<sub>eff,i</sub> = <span class="frac"><span class="num">d<sub>i</sub></span><span class="den">R<sub>i</sub></span></span>
    </div>
    <table>
      <thead><tr><th>Type de paroi</th><th>Sens du flux</th><th class="num">R<sub>si</sub> (m²·K/W)</th><th class="num">R<sub>se</sub> extérieur</th><th class="num">R<sub>se</sub> local NC</th><th class="num">R<sub>se</sub> terre-plein</th></tr></thead>
      <tbody>
        <tr><td>Mur</td><td>Horizontal</td><td class="num">0,13</td><td class="num">0,04</td><td class="num">0,13</td><td class="num">—</td></tr>
        <tr><td>Toiture / Plafond</td><td>Ascendant</td><td class="num">0,10</td><td class="num">0,04</td><td class="num">0,10</td><td class="num">—</td></tr>
        <tr><td>Plancher bas</td><td>Descendant</td><td class="num">0,17</td><td class="num">0,04</td><td class="num">0,17</td><td class="num">0,00</td></tr>
      </tbody>
    </table>

    <h3>2.2 Transfert thermique par le sol (NF EN ISO 13370 + NF EN 12831)</h3>
    <p>Avec conductivité standard du sol argilo-sableux <strong>&lambda;<sub>g</sub> = 2,0 W/(m·K)</strong> et épaisseur de mur périphérique <strong>w = 0,30 m</strong> :</p>
    <div class="eq">
      B' = max<big>(</big>1,5 ; <span class="frac"><span class="num">A<sub>sol</sub></span><span class="den">0,5·P</span></span><big>)</big> &nbsp;&nbsp;|&nbsp;&nbsp;
      b<sub>sol</sub> = clamp<sub>[0,1 ; 1,0]</sub><big>(</big><span class="frac"><span class="num">T<sub>int</sub> &minus; T<sub>sol,hiver</sub></span><span class="den">T<sub>int</sub> &minus; T<sub>base</sub></span></span><big>)</big>
    </div>
    <ul>
      <li><strong>Cas 1 — Dalle sur terre-plein (<code>ground_slab</code>) :</strong> avec d<sub>t</sub> = w + &lambda;<sub>g</sub>·(R<sub>si</sub> + &Sigma;R<sub>i</sub> + 0,04) :
        <div class="eq">
          U<sub>eq</sub> = <table class="cases">
            <tr><td><span class="frac"><span class="num">2&lambda;<sub>g</sub></span><span class="den">&pi;B' + d<sub>t</sub></span></span> · ln<big>(</big><span class="frac"><span class="num">&pi;B'</span><span class="den">d<sub>t</sub></span></span> + 1<big>)</big></td><td>si d<sub>t</sub> &lt; B'</td></tr>
            <tr><td><span class="frac"><span class="num">&lambda;<sub>g</sub></span><span class="den">0,457·B' + d<sub>t</sub></span></span></td><td>si d<sub>t</sub> &ge; B'</td></tr>
          </table> &nbsp;&nbsp;|&nbsp;&nbsp; R<sub>eq</sub> = <span class="frac"><span class="num">1</span><span class="den">U<sub>eq</sub></span></span> &nbsp;&nbsp;|&nbsp;&nbsp; b<sub>eff</sub> = b<sub>sol</sub>
        </div>
      </li>
      <li><strong>Cas 2 — Vide sanitaire ventilé (<code>crawlspace</code>) :</strong> conductance du sol nu U<sub>g</sub> calculée avec d<sub>g</sub> = w + 0,21·&lambda;<sub>g</sub>, en parallèle avec la ventilation périphérique U<sub>x</sub> = (2×0,6×1,5)/B' + 0,35 :
        <div class="eq">
          R<sub>tampon</sub> = <span class="frac"><span class="num">1</span><span class="den">U<sub>g</sub> + U<sub>x</sub></span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
          R<sub>eq</sub> = R<sub>si</sub> + &Sigma;R<sub>i</sub> + 0,17 + R<sub>tampon</sub> &nbsp;&nbsp;|&nbsp;&nbsp;
          b<sub>eff</sub> = <span class="frac"><span class="num">U<sub>g</sub>·b<sub>sol</sub> + 0,85·U<sub>x</sub></span><span class="den">U<sub>g</sub> + U<sub>x</sub></span></span>
        </div>
      </li>
      <li><strong>Cas 3 — Sous-sol enterré non chauffé (<code>basement</code>) :</strong>
        <div class="eq">
          R<sub>eq</sub> = R<sub>si</sub> + &Sigma;R<sub>i</sub> + 0,17 + 0,55 &nbsp;&nbsp;|&nbsp;&nbsp;
          T<sub>ss</sub> = 0,75·T<sub>sol,hiver</sub> + 0,25·T<sub>base</sub> &nbsp;&nbsp;|&nbsp;&nbsp;
          b<sub>eff</sub> = clamp<sub>[0,15 ; 0,85]</sub><big>(</big><span class="frac"><span class="num">T<sub>int</sub> &minus; T<sub>ss</sub></span><span class="den">T<sub>int</sub> &minus; T<sub>base</sub></span></span><big>)</big>
        </div>
      </li>
    </ul>

    <h3>2.3 Menuiseries et ouvertures (NF EN ISO 10077-1)</h3>
    <p>Pour une ouverture de dimensions <em>w<sub>o</sub> × h<sub>o</sub></em> (<em>A<sub>w</sub> = w<sub>o</sub>·h<sub>o</sub></em>) :</p>
    <ul>
      <li><strong>Baie vitrée fixe (<code>fixed_bay</code>) :</strong> pas d’ouvrant mobile ni de chicane centrale &rArr; <strong>f<sub>f,eff</sub> = 0,55·f<sub>f</sub></strong>, <strong>U<sub>f,eff</sub> = 0,88·U<sub>f</sub></strong>, <strong>&psi;<sub>g,eff</sub> = 0,90·&psi;<sub>g</sub></strong> (sinon valeurs nominales du profilé).</li>
      <li><strong>Surfaces, périmètre vitré et coefficient global U<sub>w</sub> :</strong>
        <div class="eq">
          A<sub>f</sub> = A<sub>w</sub>·f<sub>f,eff</sub> &nbsp;|&nbsp; A<sub>g</sub> = A<sub>w</sub>(1&minus;f<sub>f,eff</sub>) &nbsp;|&nbsp; l<sub>g</sub> = 2(w<sub>o</sub>+h<sub>o</sub>)&radic;(1&minus;f<sub>f,eff</sub>)
        </div>
        <div class="eq">
          U<sub>w</sub> = <span class="frac"><span class="num">A<sub>g</sub>·U<sub>g</sub> + A<sub>f</sub>·U<sub>f,eff</sub> + l<sub>g</sub>·&psi;<sub>g,eff</sub></span><span class="den">A<sub>w</sub></span></span> + &Delta;U<sub>toit</sub> &nbsp;&nbsp;|&nbsp;&nbsp;
          Avec volets (&Delta;R<sub>moy</sub>=0,12) : U<sub>w,volets</sub> = <span class="frac"><span class="num">1</span><span class="den">1/U<sub>w</sub> + 0,12</span></span>
        </div>
        Avec &Delta;U<sub>toit</sub> = +0,15 W/(m²·K) pour une fenêtre de toit (<code>roof_window</code>), 0 sinon.
      </li>
    </ul>
    <table>
      <thead><tr><th>Symbole</th><th>Signification physique</th><th class="num">Unité SI</th></tr></thead>
      <tbody>
        <tr><td><em>R<sub>i</sub>, R<sub>tot</sub>, R<sub>eq</sub></em></td><td>Résistances thermiques de couche, totale paroi, équivalente sol</td><td class="num">m²·K/W</td></tr>
        <tr><td><em>U, U<sub>eq</sub>, U<sub>w</sub></em></td><td>Coefficients de transmission thermique paroi, plancher sol, menuiserie</td><td class="num">W/(m²·K)</td></tr>
        <tr><td><em>B', d<sub>t</sub>, d<sub>g</sub></em></td><td>Dimension caractéristique du plancher et épaisseurs équivalentes ISO 13370</td><td class="num">m</td></tr>
        <tr><td><em>b, b<sub>eff</sub></em></td><td>Facteur de réduction de température vis-à-vis de T<sub>base</sub></td><td class="num">—</td></tr>
        <tr><td><em>U<sub>g</sub>, U<sub>f</sub>, &psi;<sub>g</sub>, f<sub>f</sub></em></td><td>Performances vitrage, cadre, pont linéaire intercalaire et part de cadre</td><td class="num">W/(m²·K), W/(m·K), —</td></tr>
      </tbody>
    </table>

    <!-- ============================================================
         SECTION 3 : ISO 13786
    ============================================================ -->
    <h2>3. Comportement Dynamique d’Été : Déphasage &amp; Amortissement (NF EN ISO 13786) <span class="module-ref">src/engine/phaseShift.ts</span></h2>
    <p>Le transfert d’une onde thermique sinusoïdale de période <em>T = 86 400 s</em> (24 h) et pulsation <em>&omega; = 2&pi;/T</em> est résolu <strong>exactement</strong> par la méthode des <strong>matrices de transfert complexes 2×2</strong>.</p>

    <h3>3.1 Matrice de transfert d’une couche <em>k</em></h3>
    <p>Pour une couche d’épaisseur <em>d<sub>k</sub></em>, conductivité <em>&lambda;<sub>k</sub></em>, masse volumique <em>&rho;<sub>k</sub></em> et chaleur spécifique <em>c<sub>p,k</sub></em> (pondérées par (1&minus;f) et f en cas d’ossature bois) :</p>
    <div class="eq">
      &delta;<sub>k</sub> = &radic;<span style="display:inline-block;border-top:1px solid #0f172a;padding:2px 2px 0;vertical-align:middle;"><span class="frac"><span class="num">2·&lambda;<sub>k</sub></span><span class="den">&omega;·&rho;<sub>k</sub>·c<sub>p,k</sub></span></span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
      &xi;<sub>k</sub> = <span class="frac"><span class="num">d<sub>k</sub></span><span class="den">&delta;<sub>k</sub></span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
      A = sinh(&xi;<sub>k</sub>)·cos(&xi;<sub>k</sub>), &nbsp; B = cosh(&xi;<sub>k</sub>)·sin(&xi;<sub>k</sub>)
    </div>
    <div class="eq">
      Z<sub>k</sub>(&omega;) = <table class="mat"><tr><td>Z<sub>11</sub></td><td>Z<sub>12</sub></td></tr><tr><td>Z<sub>21</sub></td><td>Z<sub>11</sub></td></tr></table> &nbsp;&nbsp;avec :&nbsp;
      Z<sub>11</sub> = cosh(&xi;<sub>k</sub>)cos(&xi;<sub>k</sub>) + i·sinh(&xi;<sub>k</sub>)sin(&xi;<sub>k</sub>)
    </div>
    <div class="eq">
      Z<sub>12</sub> = &minus;<span class="frac"><span class="num">&delta;<sub>k</sub></span><span class="den">2&lambda;<sub>k</sub></span></span>·[(A + B) + i·(B &minus; A)] &nbsp;&nbsp;|&nbsp;&nbsp;
      Z<sub>21</sub> = &minus;<span class="frac"><span class="num">&lambda;<sub>k</sub></span><span class="den">&delta;<sub>k</sub></span></span>·[(A &minus; B) + i·(A + B)] &nbsp;&nbsp;|&nbsp;&nbsp;
      Z<sub>R</sub>(R) = <table class="mat"><tr><td>1</td><td>&minus;R</td></tr><tr><td>0</td><td>1</td></tr></table>
    </div>

    <h3>3.2 Produit matriciel global, déphasage et transmittance périodique</h3>
    <div class="eq">
      Z<sub>tot</sub>(&omega;) = Z<sub>R</sub>(R<sub>se</sub>) · <big>(</big>&Pi;<sub>k=n..1</sub> Z<sub>k</sub>(&omega;)<big>)</big> · Z<sub>R</sub>(R<sub>si</sub>) &nbsp;&nbsp;|&nbsp;&nbsp;
      Y<sub>12</sub> = &minus;<span class="frac"><span class="num">1</span><span class="den">Z<sub>tot,12</sub>(&omega;<sub>24h</sub>)</span></span>
    </div>
    <div class="eq">
      &phi; = <span class="frac"><span class="num">arg<sub>unwrapped</sub>(&minus;Z<sub>tot,12</sub>(&omega;<sub>24h</sub>))</span><span class="den">2&pi;</span></span> × 24 h &nbsp;&nbsp;|&nbsp;&nbsp;
      |Y<sub>12</sub>| = <span class="frac"><span class="num">1</span><span class="den">|Z<sub>tot,12</sub>|</span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
      f<sub>d</sub> = min<big>(</big>1, <span class="frac"><span class="num">|Y<sub>12</sub>|</span><span class="den">U</span></span><big>)</big> &nbsp;&nbsp;|&nbsp;&nbsp;
      &mu; = <span class="frac"><span class="num">1</span><span class="den">f<sub>d</sub></span></span>
    </div>
    <p class="small">Le dépliage continu de phase (<em>phase unwrapping</em>) est intégré en 24 incréments de &omega; &isin; (0, &omega;<sub>24h</sub>] pour suivre sans ambiguïté les parois lourdes dépassant 12 h ou 24 h de déphasage. Atténuation = (1 &minus; f<sub>d</sub>) × 100 %.</p>
    <table>
      <thead><tr><th>Symbole</th><th>Signification physique</th><th class="num">Unité SI</th></tr></thead>
      <tbody>
        <tr><td><em>&omega;, T</em></td><td>Pulsation (2&pi;/86 400) et période du cycle thermique diurne (24 h)</td><td class="num">rad/s, s</td></tr>
        <tr><td><em>&delta;<sub>k</sub>, &xi;<sub>k</sub></em></td><td>Profondeur de pénétration périodique et épaisseur adimensionnelle</td><td class="num">m, —</td></tr>
        <tr><td><em>Z<sub>tot,12</sub>, |Y<sub>12</sub>|</em></td><td>Terme de transfert complexe et transmittance thermique périodique</td><td class="num">m²·K/W, W/(m²·K)</td></tr>
        <tr><td><em>&phi;, f<sub>d</sub>, &mu;</em></td><td>Déphasage thermique, facteur de décrément et facteur d’amortissement</td><td class="num">h, —, —</td></tr>
      </tbody>
    </table>

    <!-- ============================================================
         SECTION 4 : BILAN THERMIQUE HIVER & ÉTÉ
    ============================================================ -->
    <h2>4. Bilan Thermique Global : Chauffage Hiver &amp; Climatisation Été <span class="module-ref">heatLoss.ts · summer2026Bordeaux.ts</span></h2>

    <h3>4.1 Déperditions de dimensionnement par grand froid (NF EN 12831)</h3>
    <p>Avec l’écart de température de base <strong>&Delta;T = max(1, T<sub>int</sub> &minus; T<sub>base</sub>)</strong> :</p>
    <div class="eq">
      H<sub>T,env</sub> = &Sigma;<sub>s</sub> <big>(</big>U<sub>eff,s</sub>·A<sub>opaque,s</sub>·b<sub>eff,s</sub> + &Sigma;<sub>o&isin;s</sub> U<sub>w,o</sub>·A<sub>w,o</sub>·b<sub>eff,s</sub><big>)</big> &nbsp;&nbsp;|&nbsp;&nbsp;
      H<sub>&psi;</sub> = <table class="cases"><tr><td>H<sub>T,env</sub> · (p<sub>&psi;</sub>/100)</td><td>mode forfaitaire (%)</td></tr><tr><td>H<sub>&psi;,fixe</sub></td><td>mode fixe (W/K)</td></tr></table> &nbsp;&nbsp;|&nbsp;&nbsp;
      H<sub>T</sub> = H<sub>T,env</sub> + H<sub>&psi;</sub>
    </div>
    <p><strong>Ventilation &amp; infiltrations</strong> (capacité thermique volumique de l’air &rho;<sub>air</sub>·c<sub>p,air</sub> = 0,34 Wh/(m³·K)) :</p>
    <ul>
      <li><strong>Débit hygiénique VMC Q<sub>vmc</sub> (m³/h) :</strong> en mode forfaitaire Q<sub>vmc</sub> = V<sub>chauffé</sub>·ACH<sub>vmc</sub> (Naturelle 0,55 · SF Auto 0,45 · Hygro A 0,35 · Hygro B 0,28 · DF 0,40 vol/h) ; en mode <em>entrées d’air menuiseries</em> (hors DF) : Q<sub>vmc</sub> = (&Sigma;Q<sub>entrée,max</sub>)·f<sub>usage</sub> (défaut f<sub>usage</sub> = 0,55 Hygro B, 0,75 Hygro A, 0,90 Auto).</li>
      <li><strong>Infiltrations parasites Q<sub>inf</sub> :</strong> V<sub>chauffé</sub>·ACH<sub>inf</sub> (Passif 0,03 · RT2012 0,08 · Bon 0,12 · Moyen 0,20 · Faible 0,35 vol/h).</li>
    </ul>
    <div class="eq">
      H<sub>v</sub> = 0,34·Q<sub>vmc</sub>·(1 &minus; &eta;<sub>DF</sub>) + 0,34·Q<sub>inf</sub> &nbsp;&nbsp;|&nbsp;&nbsp;
      H<sub>tot</sub> = H<sub>T</sub> + H<sub>v</sub> &nbsp;&nbsp;|&nbsp;&nbsp;
      &Phi;<sub>tot</sub> = H<sub>tot</sub>·&Delta;T
    </div>
    <div class="eq">
      G = <span class="frac"><span class="num">H<sub>tot</sub></span><span class="den">V<sub>chauffé</sub></span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
      U<sub>bât</sub> = <span class="frac"><span class="num">H<sub>T</sub></span><span class="den">A<sub>enveloppe,tot</sub></span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
      q<sub>spec</sub> = <span class="frac"><span class="num">&Phi;<sub>tot</sub></span><span class="den">A<sub>hab</sub></span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
      P<sub>reco</sub> = f<sub>sec</sub>·&Phi;<sub>tot</sub> + P<sub>ECS</sub>
    </div>

    <h3>4.2 Consommation annuelle de chauffage, coût et CO<sub>2</sub> (Méthode DJU)</h3>
    <div class="eq">
      DJU<sub>eff</sub> = max(100, DJU<sub>18</sub> + 210·(T<sub>int</sub> &minus; 19)) &nbsp;&nbsp;|&nbsp;&nbsp;
      E<sub>brut</sub> = <span class="frac"><span class="num">H<sub>tot</sub>·DJU<sub>eff</sub>·24</span><span class="den">1000</span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
      E<sub>chauf</sub> = max(0, 0,90·E<sub>brut</sub> &minus; E<sub>sol,hiv</sub>)
    </div>
    <div class="eq">
      I<sub>hiv</sub>(&gamma;) = [250 + 165·cos(&gamma;&minus;180°) + 25·cos²(&gamma;&minus;180°)]·k<sub>toit</sub>·k<sub>zone</sub> &nbsp;&nbsp;|&nbsp;&nbsp;
      E<sub>sol,hiv</sub> = &Sigma;<sub>o</sub> (0,75·A<sub>w,o</sub>)·g<sub>o</sub>·I<sub>hiv</sub>(&gamma;<sub>o</sub>)·0,72
    </div>
    <p class="small">Avec k<sub>toit</sub> = 1,15 (fenêtre de toit) ou 1,0 ; k<sub>zone</sub> = 1,30 (H3), 1,05 (H2), 0,90 (H1). <strong>PAC Air-Air :</strong> E<sub>fin</sub> = E<sub>chauf</sub>/SCOP, CO<sub>2</sub> = 0,064·E<sub>fin</sub> kgCO<sub>2</sub>e. <strong>Chaudière gaz condensation :</strong> E<sub>fin</sub> = E<sub>chauf</sub>/&eta;<sub>PCS</sub>, CO<sub>2</sub> = 0,227·E<sub>fin</sub> kgCO<sub>2</sub>e.</p>

    <h3>4.3 Charges estivales, SRI / Température Sol-Air, DJC &amp; Pics extrêmes</h3>
    <ul>
      <li><strong>Intégration horaire des DJC (série réelle Été 2026 Bordeaux-Mérignac ou CSV) :</strong>
        <div class="eq">
          T(h) = <span class="frac"><span class="num">T<sub>min,j</sub> + T<sub>max,j</sub></span><span class="den">2</span></span> + <span class="frac"><span class="num">T<sub>max,j</sub> &minus; T<sub>min,j</sub></span><span class="den">2</span></span>·sin<big>(</big><span class="frac"><span class="num">(h&minus;9)&pi;</span><span class="den">12</span></span><big>)</big> &nbsp;&nbsp;|&nbsp;&nbsp;
          DJC<sub>j</sub> = <span class="frac"><span class="num">1</span><span class="den">24</span></span>&Sigma;<sub>h=0..23</sub> max(0, T(h) &minus; T<sub>int,été</sub>)
        </div>
        La température extérieure de pointe T<sub>ext,été</sub> est le <strong>97ᵉ percentile</strong> des T<sub>max,j</sub>. En mode Normale de zone (écart &Delta;s = 25 &minus; T<sub>int,été</sub>) : N<sub>j,clim</sub> = N<sub>j,25</sub>·1,12<sup>&Delta;s</sup> et DJC<sub>eff</sub> = DJC<sub>25</sub>·1,20<sup>&Delta;s</sup> + 0,45·max(0,&Delta;s)·N<sub>j,25</sub>.
      </li>
      <li><strong>Température Sol-Air et flux entrant des parois opaques (EN ISO 52016 + ISO 13786) :</strong> R<sub>se,été</sub> = 0,055 m²·K/W, I<sub>pic</sub> = 850 W/m² en toiture ou 240 + 190·cos(&gamma;&minus;235°) en façade, &Delta;T<sub>ciel</sub> = 3 K en toiture ou 1 K en façade :
        <div class="eq">
          T<sub>surf,pic</sub> = T<sub>ext,été</sub> + max(0, &alpha;<sub>s</sub>·I<sub>pic</sub>·0,055 &minus; &Delta;T<sub>ciel</sub>) &nbsp;&nbsp;|&nbsp;&nbsp;
          &Delta;T<sub>sa,moy</sub> = max<big>(</big>0, <span class="frac"><span class="num">&alpha;<sub>s</sub>·I<sub>jour</sub>·1000·0,055</span><span class="den">24</span></span> &minus; 0,6·&Delta;T<sub>ciel</sub><big>)</big>
        </div>
        <div class="eq">
          &Delta;T<sub>stat</sub> = max(0, T<sub>ext,été</sub> &minus; 5 + &Delta;T<sub>sa,moy</sub> &minus; T<sub>int,été</sub>) &nbsp;&nbsp;|&nbsp;&nbsp;
          &varphi;<sub>pic</sub> = b<sub>eff</sub>·(U<sub>eff</sub>·&Delta;T<sub>stat</sub> + |Y<sub>12</sub>|·A<sub>onde</sub>) &nbsp;&nbsp;|&nbsp;&nbsp;
          &Phi;<sub>paroi,été</sub> = &varphi;<sub>pic</sub>·A<sub>opaque</sub>
        </div>
      </li>
      <li><strong>Charge frigorifique de pointe, besoin saisonnier et appels réseau extrêmes :</strong>
        <div class="eq">
          &Phi;<sub>sol,vit</sub> = &Sigma;<sub>o</sub> (0,75·A<sub>w,o</sub>)·g<sub>o</sub>·f<sub>occult</sub>·I<sub>pic</sub>(&gamma;<sub>o</sub>) &nbsp;(f<sub>occult</sub> = 0,35 volets / 0,90 sans) &nbsp;&nbsp;|&nbsp;&nbsp;
          &Phi;<sub>froid,pic</sub> = &Phi;<sub>sol,vit</sub> + &Phi;<sub>env,été</sub> + H<sub>v</sub>&Delta;T<sub>été</sub> + 4,0·A<sub>hab</sub> &minus; &Phi;<sub>crédit,sol</sub>
        </div>
        <div class="eq">
          E<sub>clim</sub> = <span class="frac"><span class="num">(H<sub>tot</sub>&minus;H<sub>T,sol</sub>)·DJC<sub>eff</sub>·24</span><span class="den">1000</span></span> + (0,55·E<sub>sol,j</sub> + E<sub>opaq,j</sub> + 0,045·A<sub>hab</sub> &minus; 0,01·&Phi;<sub>crédit,sol</sub>)·N<sub>j,clim</sub> &nbsp;&nbsp;|&nbsp;&nbsp;
          E<sub>élec,clim</sub> = <span class="frac"><span class="num">E<sub>clim</sub></span><span class="den">SEER</span></span>
        </div>
        <div class="eq">
          COP(T<sub>base</sub>) = clamp<sub>[1,7 ; SCOP]</sub>(SCOP·[0,72 + 0,018(T<sub>base</sub>+5)]) &nbsp;&nbsp;|&nbsp;&nbsp;
          EER(T<sub>été</sub>) = clamp<sub>[1,9 ; SEER]</sub>(SEER·[0,58 &minus; 0,015(T<sub>été</sub>&minus;35)])
        </div>
      </li>
    </ul>

    <!-- ============================================================
         SECTION 5 : ASTRONOMIE SOLAIRE 3D
    ============================================================ -->
    <h2>5. Astronomie Solaire &amp; Trajectoire 3D <span class="module-ref">src/engine/solarPath.ts</span></h2>
    <p>Pour une latitude <em>&phi;</em> (déduite du département, défaut 44,84°), une déclinaison <em>&delta; &isin; {+23,44° été, 0° équinoxe, &minus;23,44° hiver}</em> et une heure solaire vraie <em>t<sub>s</sub></em> (angle horaire <em>H<sub>s</sub> = 15°·(t<sub>s</sub> &minus; 12)</em>) :</p>
    <div class="eq">
      sin(&alpha;<sub>s</sub>) = sin(&phi;)·sin(&delta;) + cos(&phi;)·cos(&delta;)·cos(H<sub>s</sub>) &nbsp;&nbsp;|&nbsp;&nbsp;
      cos(&gamma;<sub>s</sub>) = <span class="frac"><span class="num">sin(&delta;) &minus; sin(&phi;)·sin(&alpha;<sub>s</sub>)</span><span class="den">cos(&phi;)·cos(&alpha;<sub>s</sub>)</span></span>
    </div>
    <div class="eq">
      x = R<sub>ciel</sub>·cos(&alpha;<sub>s</sub>)·sin(&gamma;<sub>s</sub>) &nbsp;&nbsp;|&nbsp;&nbsp;
      y = R<sub>ciel</sub>·sin(&alpha;<sub>s</sub>) &nbsp;&nbsp;|&nbsp;&nbsp;
      z = &minus;R<sub>ciel</sub>·cos(&alpha;<sub>s</sub>)·cos(&gamma;<sub>s</sub>) &nbsp;&nbsp;(Nord = &minus;Z, Sud = +Z, Est = +X)
    </div>

    <!-- ============================================================
         SECTION 6 : IMPLANTATION PAC 2D
    ============================================================ -->
    <h2>6. Implantation PAC Air-Air 2D, Modulation &amp; Audit Qualité <span class="module-ref">src/engine/pacLayoutEngine.ts</span></h2>

    <h3>6.1 Ventilation des charges pièce par pièce &amp; réconciliation exacte</h3>
    <p>Chaque pièce chauffée <em>r</em> reçoit ses parts exactes de plancher bas (RDC), toiture (dernier niveau), façades extérieures touchées (&le; 0,45 m), fenêtres projetées et ventilation/ponts thermiques, puis l’ensemble est recalé exactement sur les totaux du bilan 3D :</p>
    <div class="eq">
      &Phi;<sub>hiv,r</sub> = &Phi;<sub>hiv,brut,r</sub> · <span class="frac"><span class="num">&Phi;<sub>tot,3D</sub></span><span class="den">&Sigma;<sub>j</sub> &Phi;<sub>hiv,brut,j</sub></span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
      &Phi;<sub>été,r</sub> = &Phi;<sub>été,brut,r</sub> · <span class="frac"><span class="num">&Phi;<sub>froid,pic,3D</sub></span><span class="den">&Sigma;<sub>j</sub> &Phi;<sub>été,brut,j</sub></span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
      &Phi;<sub>dim,r</sub> = max(f<sub>sec</sub>·&Phi;<sub>hiv,r</sub>, 1,10·&Phi;<sub>été,r</sub>)
    </div>

    <h3>6.2 Modulation de puissance (Demand Control) &amp; critères de non-surpuissance</h3>
    <p>Chaque UE et chaque UI dispose d’un taux de modulation maximal <em>&tau;<sub>lim</sub> &isin; [40 %, 100 %]</em> (<code>powerLimitPct</code>) et d’un plancher Inverter <em>P<sub>min</sub></em> (W) :</p>
    <div class="eq">
      P<sub>UE,ch,eff</sub> = P<sub>UE,ch</sub>·<span class="frac"><span class="num">&tau;<sub>UE</sub></span><span class="den">100</span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
      P<sub>UI,eff</sub> = <table class="cases">
        <tr><td>min(P<sub>UI</sub>·&tau;<sub>UI</sub>/100 , P<sub>UE,ch,eff</sub>)</td><td>monosplit</td></tr>
        <tr><td>P<sub>UI</sub>·&tau;<sub>UI</sub>/100</td><td>multisplit</td></tr>
      </table> &nbsp;&nbsp;|&nbsp;&nbsp;
      P<sub>min,eff</sub> = min<big>(</big>500·P<sub>UI,eff</sub> , P<sub>min,base</sub>·(0,65 + 0,35·&tau;<sub>comb</sub>)<big>)</big>
    </div>
    <ul>
      <li><strong>Critères UI :</strong> couverture r<sub>cov</sub> = 1000·P<sub>UI,eff</sub> / &Phi;<sub>dim,zone</sub>. Critique si r<sub>cov</sub> &lt; 0,88 ; alerte <strong>surpuissance / court-cycle</strong> si r<sub>cov</sub> &gt; 2,20 ou (A<sub>zone</sub> &le; 14 m² et P<sub>min,eff</sub> &gt; 1,65 × 0,40·&Phi;<sub>hiv,zone</sub>).</li>
      <li><strong>Critères UE :</strong> ratio r<sub>UE</sub> = P<sub>UE,ch,eff</sub> / (&Phi;<sub>req,hiv,UE</sub>/1000) et foisonnement F<sub>UE</sub> = (&Sigma;P<sub>UI,eff</sub>)/P<sub>UE,ch,eff</sub>. Critique si r<sub>UE</sub> &lt; 0,85 ; alerte <strong>surpuissance UE</strong> si r<sub>UE</sub> &gt; 1,75 ou (r<sub>UE</sub> &gt; 1,45 et P<sub>min,UE</sub> &gt; 1,65 × 0,40·&Phi;<sub>hiv,UE</sub>) ; alerte foisonnement si F<sub>UE</sub> &gt; 1,35.</li>
      <li><strong>Auto-modulation optimale :</strong> plus petit multiple de 5 % dans [40 %, 100 %] assurant P<sub>nom</sub>·&tau;/100 &ge; 1,15·&Phi;<sub>cible</sub> (tout en maintenant F<sub>UE</sub> &le; 1,30).</li>
    </ul>

    <h3>6.3 Liaisons frigorifiques, condensats, court-circuit VMC &amp; score qualité /100</h3>
    <div class="eq">
      L<sub>frigo</sub> = |x<sub>UI</sub>&minus;x<sub>UE</sub>| + |z<sub>UI</sub>&minus;z<sub>UE</sub>| + |y<sub>UI</sub>&minus;y<sub>UE</sub>| + 1,5 m &nbsp;&nbsp;|&nbsp;&nbsp;
      S<sub>100</sub> = clamp<sub>[15;100]</sub>(100 &minus; 18·N<sub>crit</sub> &minus; 6·N<sub>warn</sub> &minus; 0,35·max(0, L<sub>frigo,tot</sub> &minus; 35))
    </div>
    <p class="small">Alerte liaison frigo &gt; 15 m (critique &gt; 25 m) ou dénivelé &Delta;h &gt; 10 m. Court-circuit flux VMC signalé si une bouche d’extraction se trouve à distance d &le; min(4,0 m, L<sub>portée</sub>) dans le cône &plusmn;31,8° du soufflage (u<sub>jet</sub>·u<sub>ext</sub> &ge; 0,85).</p>

    <!-- ============================================================
         SECTION 7 : SIMULATION 2D FLUX & PORTÉE THERMIQUE
    ============================================================ -->
    <h2>7. Simulation 2,5D des Flux d’Air (PAC + VMC), Portée Thermique &amp; Effet Cheminée <span class="module-ref">src/engine/airflowSimulation.ts</span></h2>
    <p>Résolution couplée sur grille cartésienne 2D de pas <strong>&Delta;x = 0,35 m</strong> par étage, étendue en <strong>2,5D</strong> par couplage vertical RDC &harr; R+1 dans la cage d’escalier.</p>

    <h3>7.1 Perméabilités des interfaces (base de diffusion turbulente G<sub>0</sub> = 850 W/K)</h3>
    <table>
      <thead><tr><th>Interface traversée</th><th class="num">p<sub>vmc</sub></th><th class="num">p<sub>th</sub></th><th>Signification physique</th></tr></thead>
      <tbody>
        <tr><td>Volume ouvert / Passage ouvert (<code>open_arch</code>)</td><td class="num">1,00</td><td class="num">1,00</td><td>Brassage turbulent libre (850 W/K par face)</td></tr>
        <tr><td>Porte battante <strong>ouverte</strong></td><td class="num">0,95</td><td class="num">0,09</td><td>Convexion naturelle porte 0,83 m (&approx; 230 W/K cumulés)</td></tr>
        <tr><td>Porte battante <strong>fermée</strong></td><td class="num">0,55</td><td class="num">0,006</td><td>Détalonnage VMC conservé ; échanges thermiques &approx; 15 W/K</td></tr>
        <tr><td>Cloison pleine (Placo 72 mm)</td><td class="num">0,00</td><td class="num">0,0016</td><td>Imperméable à l’air ; conduction pure U·h·&Delta;x &approx; 1,35 W/K</td></tr>
      </tbody>
    </table>

    <h3>7.2 Champ VMC (Potentiel de Darcy) &amp; Champ PAC (Jet + Recirculation)</h3>
    <div class="eq">
      Darcy VMC (SOR &omega;=1,45, 95 it.) : &Sigma;<sub>j&isin;N(i)</sub> p<sub>vmc,ij</sub>·(&phi;<sub>i</sub> &minus; &phi;<sub>j</sub>) = 0,25·S<sub>i</sub> &nbsp;&nbsp;|&nbsp;&nbsp;
      v<sub>vmc</sub> = &minus;<span class="frac"><span class="num">0,018</span><span class="den">&Delta;x</span></span>·&nabla;<sub>p</sub>&phi;
    </div>
    <div class="eq">
      Jet PAC (cône cos&alpha; &ge; 0,35) : w<sub>ang</sub> = <big>(</big><span class="frac"><span class="num">cos&alpha; &minus; 0,35</span><span class="den">0,65</span></span><big>)</big><sup>1,3</sup> &nbsp;&nbsp;|&nbsp;&nbsp;
      ‖v<sub>jet</sub>‖ = v<sub>0</sub>·w<sub>ang</sub>·e<sup>&minus;d/(0,55·L<sub>max</sub>)</sup>·&tau;<sub>ray</sub>
    </div>
    <p class="small">L’atténuation &tau;<sub>ray</sub> est calculée par lancer de rayon à travers p<sub>th</sub> (coupée à 0 si p<sub>th</sub> &lt; 0,05, donc bloquée par cloisons et portes fermées). Une recirculation convective secondaire &minus;&nabla;&phi;<sub>jet</sub> (dissipation 0,96) assure le contournement vers les pièces reliées par portes ouvertes hors axe.</p>

    <h3>7.3 Équation thermique stationnaire, thermostat critique &amp; multigrille 2 niveaux</h3>
    <p>Dans chaque pièce <em>r</em>, les pertes/apports sont distribués avec un poids 1,75 sur le périmètre (vs 0,85 au cœur, renforcé sous les entrées d’air VMC) et normalisés afin que &Sigma;<sub>i&isin;r</sub> Q<sub>env,i</sub> = &Phi;<sub>r</sub> exactement (zéro double comptage), donnant G<sub>ext,i</sub> = |Q<sub>env,i</sub>| / |T<sub>cons</sub> &minus; T<sub>ext</sub>|.</p>
    <div class="eq">
      G<sub>diff,ij</sub> = G<sub>0</sub>·p<sub>th,ij</sub>·[1 + min(3,5 ; 2,5·W<sub>jet,i</sub>) si p<sub>th</sub>&gt;0,05] &nbsp;&nbsp;|&nbsp;&nbsp;
      G<sub>adv,ij</sub> = min(480 ; 0,25·&rho;c<sub>p</sub>h<sub>sp</sub>·max(0, v<sub>j&rarr;i</sub>)·&Delta;x·min(1, 6p<sub>th,ij</sub>))
    </div>
    <div class="eq">
      T<sub>i</sub><sup>GS</sup> = <span class="frac"><span class="num">&Sigma;<sub>j&isin;N(i)</sub> (G<sub>diff,ij</sub> + G<sub>adv,ij</sub>)·T<sub>j</sub> + G<sub>ext,i</sub>·T<sub>ext</sub> + Q<sub>PAC,i</sub></span><span class="den">&Sigma;<sub>j&isin;N(i)</sub> (G<sub>diff,ij</sub> + G<sub>adv,ij</sub>) + G<sub>ext,i</sub></span></span> &nbsp;&nbsp;(180 it. SOR &omega;=1,42 + correction multigrille &Delta;T<sub>r</sub> = 0,48·&Phi;<sub>net,r</sub>/&Sigma;G<sub>sort,r</sub>)
    </div>
    <div class="eq">
      Thermostat critique : K<sub>u</sub> = clamp<sub>[0,008 ; 0,12]</sub><big>(</big><span class="frac"><span class="num">1,4·&Sigma;<sub>i&isin;Zu</sub> G<sub>ext,i</sub></span><span class="den">P<sub>max,u</sub></span></span><big>)</big> &nbsp;&nbsp;|&nbsp;&nbsp;
      m<sub>u</sub> &larr; clamp<sub>[0;1]</sub>(m<sub>u</sub> + K<sub>u</sub>·(e<sub>zone</sub> &minus; 3·e<sub>sur-confort</sub>))
    </div>
    <p class="small">La borne de sur-confort e<sub>sur-confort</sub> limite strictement la surchauffe de la pièce de pose à +0,6 °C en mono-pièce (coupure rapide au-delà de +1,2 °C) et +3,0 °C en diffusion multi-pièces.</p>

    <h3>7.4 Couplage 2,5D RDC &harr; R+1 : Effet cheminée par la cage d’escalier</h3>
    <p>Lorsque le bâtiment possède un étage R+1 relié par une trémie d’escalier de surface libre <em>A<sub>trémie</sub></em> et hauteur inter-étages <em>&Delta;z = h<sub>sp</sub> + 0,25 m</em>, le solveur couple les deux grilles 2D par un point fixe sous-relaxé (jusqu’à 6 passes, convergence &lt; 8 W). L’écart moteur intègre le biais de stratification en plafond du RDC (<strong>&Delta;T<sub>plaf</sub> = +1,0 °C</strong> en chauffage, <strong>&minus;0,4 °C</strong> en climatisation si le RDC est équipé d’UI) :</p>
    <div class="eq">
      &Delta;T<sub>eff</sub> = T<sub>esc,RDC</sub> + &Delta;T<sub>plaf</sub> &minus; T<sub>esc,R+1</sub> &nbsp;&nbsp;|&nbsp;&nbsp;
      T<sub>m</sub> = 273,15 + <span class="frac"><span class="num">T<sub>esc,RDC</sub> + T<sub>esc,R+1</sub></span><span class="den">2</span></span>
    </div>
    <div class="eq">
      Q<sub>arch</sub> = <table class="cases">
        <tr><td>C<sub>d</sub>·A<sub>trémie</sub>·&radic;<span style="display:inline-block;border-top:1px solid #0f172a;padding:2px 2px 0;vertical-align:middle;"><span class="frac"><span class="num">g·&Delta;z·&Delta;T<sub>eff</sub></span><span class="den">T<sub>m</sub></span></span></span></td><td>si &Delta;T<sub>eff</sub> &gt; 0,05 K &nbsp;(tirage ascendant instable &prop; &Delta;T<sup>3/2</sup>)</td></tr>
        <tr><td>0,15·C<sub>d</sub>·A<sub>trémie</sub>·&radic;<span style="display:inline-block;border-top:1px solid #0f172a;padding:2px 2px 0;vertical-align:middle;"><span class="frac"><span class="num">g·&Delta;z·0,3</span><span class="den">T<sub>m</sub></span></span></span></td><td>si &Delta;T<sub>eff</sub> &lt; &minus;0,05 K &nbsp;(stratification stable bloquante)</td></tr>
      </table>
    </div>
    <div class="eq">
      &Phi;<sub>RDC&rarr;R+1</sub> = clamp<sub>[&minus;3500;+3500]</sub><big>(</big>&rho;c<sub>p</sub>·Q<sub>arch</sub>·&Delta;T<sub>eff</sub> + 0,34·|Q<sub>vmc,0&rarr;1</sub>|·(T<sub>esc,RDC</sub> &minus; T<sub>esc,R+1</sub>)<big>)</big>
    </div>
    <p class="small">Avec C<sub>d</sub> = 0,22 (corrélation Brown &amp; Solvason / Riffat pour cage d’escalier ouverte), g = 9,81 m/s² et &rho;c<sub>p</sub> = 1 206 J/(m³·K). La conservation d’énergie est exacte : <strong>&minus;&Phi;<sub>RDC&rarr;R+1</sub></strong> est prélevé uniformément sur la cage d’escalier du RDC et <strong>+&Phi;<sub>RDC&rarr;R+1</sub></strong> est injecté sur le palier R+1 (à la fois dans le solveur fin SOR et dans la correction multigrille grossière). En hiver, l’air chaud monte naturellement au R+1 (chauffage passif) ; en été, l’air frais du RDC reste piégé en bas par stratification stable.</p>

    <!-- ============================================================
         SECTION 8 : ANALYSEUR DE PLAN IMAGE
    ============================================================ -->
    <h2>8. Interprétation Automatique des Fonds de Plan Image <span class="module-ref">src/engine/blueprintAnalyzer.ts</span></h2>
    <ul>
      <li><strong>Projection affine image &harr; monde :</strong> transformation bidirectionnelle entre (u,v) &isin; [0,1]² et (x,z) intégrant l’échelle W<sub>plan</sub>, le ratio d’aspect, le miroir horizontal éventuel, la rotation &theta;<sub>plan</sub> et le décalage (x<sub>0</sub>, z<sub>0</sub>).</li>
      <li><strong>Binarisation &amp; débruitage :</strong> seuillage sur la luminance (<code>wallThreshold</code>, défaut 155/255), suivi d’un filtre supprimant tout pixel mural isolé (&lt; 2 voisins actifs en 8-connexité).</li>
      <li><strong>Fermeture morphologique séparable :</strong> dilatation horizontale puis verticale de rayon r<sub>px</sub> = round(0,45 m × px/m) refermant les baies de portes jusqu’à ~0,95 m pour séparer les pièces.</li>
      <li><strong>Extraction BFS &amp; détection des portes :</strong> parcours en largeur des composantes connexes intérieures (&ge; 2,2 m²), aimantation des arêtes adjacentes (&le; 0,35 m), puis détection des ouvertures de portes par analyse de la continuité des pixels muraux sur chaque cloison partagée.</li>
    </ul>

    <!-- ============================================================
         SECTION 9 : SÉLECTION MATÉRIEL COMMERCIAL
    ============================================================ -->
    <h2>9. Sélection de Matériel Commercial (Daikin &amp; Hitachi R-32) <span class="module-ref">src/data/pacHardwareCatalog.ts</span></h2>
    <ul>
      <li><strong>Sélection UI :</strong> parmi les références compatibles de la marque, du même type et autorisées pour la topologie (les modèles <code>multiOnly</code> tels que <code>CTXM15A</code> sont réservés au multisplit), le moteur minimise :
        <div class="eq">
          J<sub>UI</sub> = <table class="cases">
            <tr><td>(P<sub>froid,spec</sub> &minus; P<sub>UI,eff</sub>)</td><td>si P<sub>froid,spec</sub> &ge; P<sub>UI,eff</sub></td></tr>
            <tr><td>1,45·|P<sub>froid,spec</sub> &minus; P<sub>UI,eff</sub>|</td><td>sinon</td></tr>
          </table> + 1,2·max(0, &Phi;<sub>req,hiv</sub> &minus; P<sub>chaud,spec</sub>)
        </div>
      </li>
      <li><strong>Sélection UE :</strong> appairage officiel en monosplit (<code>RXM-A</code>, <code>RXTM-R</code>, <code>RAC-VJ/XJ..WHAE</code>, <code>RAC-FXE/NPE</code>) ; en multisplit (Daikin <code>MXM-A</code>, Hitachi <em>airHome Multi Pro</em> <code>RAM-G..N..HAE</code>), sélection du plus petit groupe satisfaisant ports, foisonnement (&le; 145 %), puissance nominale et puissance maintenue à T<sub>base</sub>.</li>
      <li><strong>Interpolation de puissance grand froid, rendements pondérés &amp; plage globale :</strong>
        <div class="eq">
          P(T<sub>base</sub>) = <table class="cases">
            <tr><td>P<sub>+7</sub></td><td>si T<sub>base</sub> &ge; 7 °C</td></tr>
            <tr><td>P<sub>+7</sub> &minus; <span class="frac"><span class="num">7 &minus; T<sub>base</sub></span><span class="den">14</span></span>·(P<sub>+7</sub> &minus; P<sub>&minus;7</sub>)</td><td>si &minus;7 °C &le; T<sub>base</sub> &lt; 7 °C</td></tr>
            <tr><td>P<sub>&minus;7</sub>·max(0,60 ; 1 &minus; k<sub>froid</sub>·(&minus;7 &minus; T<sub>base</sub>))</td><td>si T<sub>base</sub> &lt; &minus;7 °C</td></tr>
          </table> &nbsp;(k<sub>froid</sub> = 0,008 / 0,022 K<sup>&minus;1</sup>)
        </div>
        <div class="eq">
          SCOP<sub>global</sub> = <span class="frac"><span class="num">&Sigma; SCOP<sub>k</sub>·P<sub>ch,k</sub></span><span class="den">&Sigma; P<sub>ch,k</sub></span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
          SEER<sub>global</sub> = <span class="frac"><span class="num">&Sigma; SEER<sub>k</sub>·P<sub>fr,k</sub></span><span class="den">&Sigma; P<sub>fr,k</sub></span></span> &nbsp;&nbsp;|&nbsp;&nbsp;
          Plage<sub>tot</sub> = [min<sub>k</sub> P<sub>min,k</sub> ; &Sigma;<sub>k</sub> P<sub>max,k</sub>]
        </div>
      </li>
    </ul>

    <!-- ============================================================
         SECTION 10 : EXEMPLE NUMÉRIQUE CHIFFRÉ PAS À PAS
    ============================================================ -->
    <div class="page-break"></div>
    <h2>10. Exemple Numérique Chiffré Pas à Pas : « ${escHtml(scenario.name)} »</h2>
    <p>Application intégrale des équations précédentes aux données réelles du scénario <strong>« ${escHtml(scenario.name)} »</strong> (${escHtml(scenario.climate.cityLabel)}, zone <strong>${escHtml(scenario.climate.zone)}</strong>, T<sub>base</sub> = ${fmt(scenario.climate.tBase, 1)} °C, T<sub>int</sub> = ${fmt(scenario.climate.tIndoor, 1)} °C, &Delta;T = ${fmt(report.deltaT, 1)} K, orientation ${fmt(scenario.orientationDeg ?? 0, 0)}°).</p>

    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-lbl">Déperdition totale</div>
        <div class="kpi-val">${fmtInt(report.totalLossW)} W</div>
        <div class="kpi-sub">H<sub>tot</sub> = ${fmt(report.totalH_WK, 1)} W/K · G = ${fmt(report.coeffG, 2)}</div>
      </div>
      <div class="kpi">
        <div class="kpi-lbl">Puissance conseillée</div>
        <div class="kpi-val">${fmt(report.recommendedPacPowerKW, 2)} kW</div>
        <div class="kpi-sub">Facteur &times;${fmt(scenario.heatPump.sizingFactor, 2)} · ${fmt(report.lossPerM2W, 1)} W/m²</div>
      </div>
      <div class="kpi">
        <div class="kpi-lbl">Chauffage annuel</div>
        <div class="kpi-val">${fmtInt(report.annualHeatingCostEur)} €/an</div>
        <div class="kpi-sub">${fmtInt(report.annualFinalEnergyKWh)} ${escHtml(report.energyUnitLabel)} · ${fmtInt(report.annualHeatingCo2Kg)} kgCO₂</div>
      </div>
      <div class="kpi">
        <div class="kpi-lbl">Pic froid été</div>
        <div class="kpi-val">${fmt(report.cooling.recommendedCoolingPowerKW, 2)} kW</div>
        <div class="kpi-sub">Charge ${fmtInt(report.cooling.peakCoolingLoadW)} W à ${fmt(report.cooling.tSummerDesignExt, 1)} °C</div>
      </div>
    </div>

    <h3>10.1 Géométrie des volumes</h3>
    <table>
      <thead><tr><th>Volume</th><th class="num">Statut</th><th class="num">L × W × H</th><th class="num">Niv.</th><th class="num">Surf. hab.</th><th class="num">Vol. chauffé</th><th class="num">Déperd.</th></tr></thead>
      <tbody>
        ${volumesRowsHtml}
        <tr class="tot">
          <td colspan="4">TOTAL CHAUFFÉ</td>
          <td class="num">${fmt(report.heatedFloorAreaM2, 1)} m²</td>
          <td class="num">${fmt(report.heatedVolumeM3, 1)} m³</td>
          <td class="num">${fmtInt(report.totalLossW)} W</td>
        </tr>
      </tbody>
    </table>

    ${wallBlockHtml}
    ${roofBlockHtml}
    ${floorBlockHtml}
    ${openingBlockHtml}

    <h3>10.6 Récapitulatif du bilan thermique global Hiver (EN 12831 + DJU)</h3>
    <table>
      <thead><tr><th>Poste de déperdition</th><th class="num">H (W/K)</th><th class="num">Déperdition à T<sub>base</sub></th><th class="num">Part</th></tr></thead>
      <tbody>
        ${breakdownRowsHtml}
        <tr class="tot">
          <td>TOTAL MAISON (&Delta;T = ${fmt(report.deltaT, 1)} K)</td>
          <td class="num">${fmt(report.totalH_WK, 1)} W/K</td>
          <td class="num">${fmtInt(report.totalLossW)} W</td>
          <td class="num">100,0 %</td>
        </tr>
      </tbody>
    </table>
    <div class="eq">
      E<sub>brut</sub> = (${fmt(report.totalH_WK, 1)} × ${fmtInt(effDju)} × 24) / 1000 = <strong>${fmtInt(grossKWh)} kWh/an</strong> &nbsp;&rArr;&nbsp; E<sub>chauf</sub> = 0,90·E<sub>brut</sub> &minus; ${fmtInt(report.annualSolarGainsKWh)} (solaire) = <strong>${fmtInt(report.annualHeatingNeedKWh)} kWh/an</strong>
    </div>

    <h3>10.7 Bilan d’Été &amp; Pics extrêmes (Grand Froid vs Canicule)</h3>
    <div class="callout">
      <strong>Profil été :</strong> ${escHtml(report.cooling.summerProfileLabel)} (T<sub>ext,été</sub> = ${fmt(report.cooling.tSummerDesignExt, 1)} °C, consigne ${fmt(report.cooling.tSummerIndoor, 1)} °C, DJC = ${fmt(report.cooling.effectiveDjc, 0)}, ${report.cooling.effectiveCoolingDays} jours clim.).<br/>
      <strong>Appel de puissance réseau :</strong> Hiver grand froid = <strong>${fmt(report.peaks.winterPeakInputKW, 2)} ${escHtml(report.peaks.winterPeakInputUnit)}</strong> (COP<sub>Tbase</sub> = ${fmt(report.peaks.winterCopAtTBase, 2)}) &nbsp;|&nbsp; Été canicule = <strong>${fmt(report.peaks.summerPeakElecKW, 2)} kW élec</strong> (EER<sub>pic</sub> = ${fmt(report.peaks.summerEerAtPeak, 2)}).
      ${report.cooling.enabled ? `<br/><strong>Climatisation saisonnière (SEER ${fmt(report.cooling.seer, 1)}) :</strong> ${fmtInt(report.cooling.annualCoolingNeedKWh)} kWh froid/an &rArr; <strong>${fmtInt(report.cooling.annualCoolingElecKWh)} kWh élec/an (${fmtInt(report.cooling.annualCoolingCostEur)} €/an)</strong>.` : ''}
    </div>

    <h3>10.8 Implantation PAC Air-Air 2D &amp; Simulation de Portée Thermique</h3>
    <table>
      <thead><tr><th>Pièce</th><th class="num">Étage</th><th class="num">Surf.</th><th class="num">&Phi;<sub>hiv</sub></th><th class="num">&Phi;<sub>req,hiv</sub></th><th class="num">&Phi;<sub>été</sub></th><th class="num">Calibre reco.</th><th class="num">T<sub>moy</sub>/T<sub>min</sub> 2D</th></tr></thead>
      <tbody>${roomsRowsHtml}</tbody>
    </table>
    <p class="small"><strong>Audit implantation active :</strong> ${d.pacAudit.totalOutdoorUnits} UE (${fmt(d.pacAudit.totalOutdoorKW, 1)} kW utiles) · ${d.pacAudit.totalIndoorUnits} UI (${fmt(d.pacAudit.totalIndoorKW, 1)} kW utiles) · ${fmt(d.pacAudit.totalPipeLengthM, 1)} m de liaisons frigo · ${d.pacAudit.pumpsNeededCount} pompe(s) de relevage · <strong>Score qualité ${d.pacAudit.score100}/100</strong>.</p>
    ${stackEffectHtml}

    <h3>10.9 Correspondance Matériel Commercial (Daikin vs Hitachi R-32)</h3>
    <table>
      <thead><tr><th>Critère</th><th>Daikin (Perfera / MXM-A)</th><th>Hitachi (airHome 600 / Multi Pro RAM-G)</th></tr></thead>
      <tbody>
        <tr><td>Groupes extérieurs (UE)</td><td>${d.daikinRec.groups.map((g) => `<code>${escHtml(g.spec.model)}</code>`).join(' + ')}</td><td>${d.hitachiRec.groups.map((g) => `<code>${escHtml(g.spec.model)}</code>`).join(' + ')}</td></tr>
        <tr><td>Unités intérieures (UI)</td><td>${d.daikinRec.groups.flatMap((g) => g.connectedIndoors.map((i) => `<code>${escHtml(i.spec.model)}</code>`)).join(', ')}</td><td>${d.hitachiRec.groups.flatMap((g) => g.connectedIndoors.map((i) => `<code>${escHtml(i.spec.model)}</code>`)).join(', ')}</td></tr>
        <tr><td>Puissance chaud nominale (+7 °C)</td><td>${fmt(d.daikinRec.totalRatedHeatKW, 1)} kW</td><td>${fmt(d.hitachiRec.totalRatedHeatKW, 1)} kW</td></tr>
        <tr><td><strong>Plage modulation chaud (min–max)</strong></td><td><strong>${fmt(d.daikinRec.totalHeatModRangeKW[0], 1)} – ${fmt(d.daikinRec.totalHeatModRangeKW[1], 1)} kW</strong></td><td><strong>${fmt(d.hitachiRec.totalHeatModRangeKW[0], 1)} – ${fmt(d.hitachiRec.totalHeatModRangeKW[1], 1)} kW</strong></td></tr>
        <tr><td>Puissance estimée à T<sub>base</sub> (${fmt(scenario.climate.tBase, 0)} °C)</td><td>${fmt(d.daikinRec.totalHeatAtTBaseKW, 1)} kW</td><td>${fmt(d.hitachiRec.totalHeatAtTBaseKW, 1)} kW</td></tr>
        <tr><td>SCOP / SEER pondérés</td><td><strong>${fmt(d.daikinRec.weightedScop, 2)}</strong> (${d.daikinRec.heatEnergyClass}) / <strong>${fmt(d.daikinRec.weightedSeer, 1)}</strong> (${d.daikinRec.coolEnergyClass})</td><td><strong>${fmt(d.hitachiRec.weightedScop, 2)}</strong> (${d.hitachiRec.heatEnergyClass}) / <strong>${fmt(d.hitachiRec.weightedSeer, 1)}</strong> (${d.hitachiRec.coolEnergyClass})</td></tr>
      </tbody>
    </table>

    <!-- ============================================================
         SECTION 11 : LIMITES DU MODÈLE
    ============================================================ -->
    <h2>11. Limites du Modèle &amp; Bonnes Pratiques d’Interprétation</h2>
    <div class="warn-box">
      <strong>Cadre d’utilisation :</strong> ThermoMaison 3D est un outil d’aide à la conception et au pré-dimensionnement thermique. Ses résultats (réconciliés entre 3D, bilan EN 12831 et simulation 2D) doivent être confirmés par un bureau d’études ou un installateur RGE sur les points suivants :
      <ul>
        <li><strong>Tables de combinabilité multisplit :</strong> les puissances exactes min/nom/max par combinaison précise d’UI doivent être validées sur les logiciels constructeurs (<em>Daikin Pro</em>, <em>Hitachi Hi-Toolkit</em>).</li>
        <li><strong>Modèle aéraulique 2,5D :</strong> la simulation résout chaque étage en régime stationnaire 2D et couple le RDC au R+1 par effet cheminée dans la cage d’escalier (flottabilité asymétrique + transfert VMC), mais ne réalise pas de CFD 3D complète de la stratification verticale sol/plafond au sein de chaque pièce ni des meubles/obstacles bas.</li>
        <li><strong>Inertie intérieure &amp; apports gratuits :</strong> en hiver, les apports internes sont forfaitisés à 10 % des pertes brutes ; en été, le comportement dynamique est basé sur les cycles périodiques ISO 13786 (24 h) sans simulation dynamique horaire multizone complète (type STD EnergyPlus).</li>
      </ul>
    </div>

    <div class="footer-note">
      ThermoMaison 3D — White Paper Technique &amp; Étude Chiffrée · Document généré automatiquement le ${escHtml(nowStr)} · Outil d’aide à la conception thermique (à confirmer par étude RGE / logiciels constructeurs Daikin Pro &amp; Hitachi Hi-Toolkit).
    </div>
  </div>
</body>
</html>`;
}

/**
 * Ouvre le White Paper complet (calculé sur la maison active du navigateur)
 * dans une fenêtre d'impression dédiée pour export PDF immédiat en 1 clic.
 */
export function openPrintableWhitePaper(
  scenario: HouseScenario,
  report: ScenarioThermalReport
): void {
  const html = buildPrintableWhitePaperHtml(scenario, report);
  const win = window.open('', '_blank', 'width=980,height=820');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    // Laisse le temps au rendu avant de proposer l'impression PDF
    window.setTimeout(() => {
      try {
        win.print();
      } catch {
        // L'utilisateur peut cliquer sur le bouton « Imprimer / Enregistrer en PDF » en haut
      }
    }, 350);
    return;
  }

  // Fallback si le bloqueur de pop-ups empêche window.open : téléchargement du HTML prêt à imprimer
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ThermoMaison3D-WhitePaper-${scenario.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '-')}.html`;
  a.click();
  URL.revokeObjectURL(url);
}
