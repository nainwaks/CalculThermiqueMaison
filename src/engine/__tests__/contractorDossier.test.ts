import { describe, expect, it } from 'vitest';
import { HOUSE_TEMPLATES } from '../../data/presets';
import { computeScenarioReport } from '../heatLoss';
import { buildHouse3DModel, renderSurfaceHighlightSvg } from '../contractorDossier3d';
import {
  buildContractorDossierHtml,
  renderBlankFloorPlanSvg,
  renderWallSectionSvg,
} from '../contractorDossierGenerator';
import { buildDefaultPacLayout } from '../../data/defaultPacLayout';

describe('Dossier Technique Bâti — Entreprise PAC (sans pertes en Watts)', () => {
  const scenario = HOUSE_TEMPLATES[0].scenarios[0];
  const report = computeScenarioReport(scenario);

  it('construit le modèle 3D orienté avec toutes les faces et ouvrants O1..On', () => {
    const model = buildHouse3DModel(scenario);
    expect(model.polygons.length).toBeGreaterThan(10);
    expect(model.openings.length).toBeGreaterThan(0);
    expect(model.openings[0].code).toBe('O1');
    expect(model.openings[model.openings.length - 1].code).toBe(`O${model.openings.length}`);
  });

  it('génère la coupe graphique multicouche et la mini-vue 3D de repérage pour chaque paroi déperditive', () => {
    const model = buildHouse3DModel(scenario);
    const exposed = report.allSurfaces.filter((s) => s.bFactor > 0 && s.grossAreaM2 > 0.05);
    expect(exposed.length).toBeGreaterThan(0);

    const first = exposed[0];
    const sectionSvg = renderWallSectionSvg(first);
    expect(sectionSvg).toContain('<svg');
    expect(sectionSvg).toContain('INT');
    expect(sectionSvg).toContain(`${first.layers.length} couche`);

    const miniSvg = renderSurfaceHighlightSvg(model, scenario, first.volumeId, first.slot, 'P1');
    expect(miniSvg).toContain('<svg');
    expect(miniSvg).toContain('>P1<');
    expect(miniSvg).toContain('>N<');
  });

  it('génère un plan 2D des pièces vierge d’unités PAC (pièces + portes + VMC uniquement)', () => {
    const pacLayout = buildDefaultPacLayout(scenario, report);
    const svg = renderBlankFloorPlanSvg(scenario, report, pacLayout, 0);
    expect(svg).toContain('<svg');
    expect(svg).toContain('VMC Extr.');
    expect(svg).toContain('Porte');
    // Ne doit pas contenir de marqueurs d'unités PAC (UI/UE)
    expect(svg).not.toContain('UE-');
    expect(svg).not.toContain('UI-');
    expect(svg).not.toContain('Split');
  });

  it('produit un dossier complet (sections 1 à 6) avec caractéristiques intrinsèques et ZÉRO perte en Watts', () => {
    const html = buildContractorDossierHtml(scenario, report);

    // Vérifier la présence des 6 sections
    expect(html).toContain('1. Fiche d’Identité Géométrique, Orientation &amp; Climat');
    expect(html).toContain('2. Ventilation, Étanchéité à l’Air &amp; Ponts Thermiques');
    expect(html).toContain('3. Plan des Pièces par Étage &amp; Tableau des Volumes');
    expect(html).toContain('4. Cahier des Charges Confort, Existant &amp; Contraintes Techniques de Pose');
    expect(html).toContain('5. Détail des Surfaces Extérieures &amp; Déperditives');
    expect(html).toContain('6. Inventaire des Ouvrants');

    // Vérifier présence des propriétés intrinsèques (R, U, Uw, λ)
    expect(html).toContain('m²·K/W');
    expect(html).toContain('W/(m²·K)');
    expect(html).toContain('Coupe constructive');
    expect(html).toContain('Repérage sur la maison');
    expect(html).toContain('P1');
    expect(html).toContain('O1');

    // Vérifier présence des 6 vues 3D (2 iso + 4 façades)
    expect(html).toContain('Vue 3D isométrique — Avant');
    expect(html).toContain('Vue 3D isométrique — Arrière');
    expect(html).toContain('Façade Sud');
    expect(html).toContain('Façade Nord');
    expect(html).toContain('Façade Est');
    expect(html).toContain('Façade Ouest');

    // Vérifier STRICTEMENT l'absence de pertes en Watts / dimensionnement PAC calculé
    const totalLossWStr = `${Math.round(report.totalLossW).toLocaleString('fr-FR')} W`;
    expect(html).not.toContain(totalLossWStr);
    expect(html).not.toContain(`${Math.round(report.totalLossW)} W`);
    expect(html).toContain('Chaudière gaz à condensation');
    expect(html).not.toContain('Photovoltaïque');
    expect(html).not.toContain('Puissance PAC recommandée');
    expect(html).not.toContain('Déperditions totales');
    expect(html).not.toContain('Aucun bilan de déperditions');
    expect(html).not.toContain('sans calcul de déperditions');
    expect(html).not.toMatch(/\b\d[\d\s]*\s*W\b(?!\/)/); // Aucun nombre suivi de " W" seul (hors W/m·K, W/m²·K, W/K)
  });
});
