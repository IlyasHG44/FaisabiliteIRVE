import type { Consequence, Country, Criterion, RiskLevel } from '../types';
import { escapeHtml } from '../utils/escape';

const CONSEQUENCE_LABEL: Record<Consequence, string> = {
  financial: '€ coût',
  delay: '⏱ délai',
  feasibility: '✗ faisabilité',
};

const LEVEL_LABEL: Record<RiskLevel, string> = {
  blocker: 'Point d\'attention',
  risk: 'À vérifier',
  watch: 'À prendre en compte',
  ok: 'Conforme',
};

// Niveau → clé sémantique du design system SAFI + glyphe (jamais la couleur seule).
const SEM: Record<RiskLevel, string> = {
  blocker: 'attention',
  risk: 'verifier',
  watch: 'compte',
  ok: 'conforme',
};
const GLYPH: Record<RiskLevel, string> = {
  blocker: '▲',
  risk: '◆',
  watch: '●',
  ok: '✓',
};

const ORDER: RiskLevel[] = ['blocker', 'risk', 'watch', 'ok'];

interface Group { key: string; title: string; icon: string; ids: string[] }
const GROUPS: Group[] = [
  { key: 'reseau', title: 'Réseau électrique', icon: 'zap', ids: ['raccordement', 'injection', 'reseaux'] },
  { key: 'naturels', title: 'Risques naturels', icon: 'mountain', ids: ['seisme', 'argiles', 'radon', 'mvt', 'cavites', 'inondation', 'nappe', 'inondazione', 'frane'] },
  { key: 'techno', title: 'Risques technologiques', icon: 'flame', ids: ['pollution', 'icpe'] },
  { key: 'urba', title: 'Urbanisme & environnement', icon: 'landmark', ids: ['plu', 'prescriptions', 'monument', 'nature', 'urbanistica'] },
  { key: 'marche', title: 'Marché / concurrence', icon: 'store', ids: ['bornes'] },
];

// Table des matières (sidebar) : groupes non vides + comptes.
export interface ThemeTocEntry { key: string; title: string; count: number; icon: string }
export function getThemeToc(criteria: Criterion[]): ThemeTocEntry[] {
  const byId = new Map(criteria.map(c => [c.id, c]));
  return GROUPS
    .map(g => ({ key: g.key, title: g.title, icon: g.icon, count: g.ids.filter(id => byId.has(id)).length }))
    .filter(e => e.count > 0);
}

// Liens de référence : https uniquement (les URL viennent du backend, on ne fait pas
// confiance aveuglément), libellé et URL échappés, ouverture dans un nouvel onglet.
function renderLinks(c: Criterion): string {
  const safe = (c.links ?? []).filter(l => /^https:\/\//.test(l.url));
  if (!safe.length) return '';
  const items = safe
    .map(l => `<a class="crit-link" href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label)} ↗</a>`)
    .join('');
  return `<div class="crit-links">${items}</div>`;
}

function renderCriterion(c: Criterion): string {
  const tags = c.consequences
    .map(k => `<span class="impact impact-${k}">${CONSEQUENCE_LABEL[k]}</span>`)
    .join('');
  const dimmed = c.level === 'ok' ? ' is-dimmed' : '';
  return `
    <article class="crit">
      <span class="crit-glyph sem-${SEM[c.level]}" aria-hidden="true">${GLYPH[c.level]}</span>
      <div class="crit-body">
        <div class="crit-head">
          <span class="crit-label${dimmed}">${escapeHtml(c.label)}</span>
          <span class="safi-badge safi-badge--${SEM[c.level]}"><span class="safi-badge__glyph" aria-hidden="true">${GLYPH[c.level]}</span><span>${escapeHtml(c.badge ?? LEVEL_LABEL[c.level])}</span></span>
        </div>
        <p class="crit-detail">${escapeHtml(c.detail)}</p>
        ${c.note ? `<p class="crit-note">${escapeHtml(c.note)}</p>` : ''}
        ${tags ? `<div class="crit-tags">${tags}</div>` : ''}
        ${renderLinks(c)}
      </div>
    </article>`;
}

function worstLevel(criteria: Criterion[]): RiskLevel {
  return ORDER.find(l => criteria.some(c => c.level === l)) ?? 'ok';
}

function renderGroup(group: Group, criteria: Criterion[]): string {
  if (!criteria.length) return '';
  const worst = worstLevel(criteria);
  const open = criteria.some(c => c.level === 'risk' || c.level === 'blocker') ? ' open' : '';
  const n = criteria.length;
  const title = group.title;
  return `
    <details class="theme" id="theme-${group.key}"${open}>
      <summary class="theme-head">
        <span class="safi-badge safi-badge--${SEM[worst]} safi-badge--glyph-only"><span class="safi-badge__glyph" aria-hidden="true">${GLYPH[worst]}</span></span>
        <span class="theme-title">${title}</span>
        <span class="theme-meta">${n} critère${n > 1 ? 's' : ''}</span>
        <span class="theme-chev" aria-hidden="true">▾</span>
      </summary>
      <div class="crit-list">${criteria.map(renderCriterion).join('')}</div>
    </details>`;
}

function formatDate(): string {
  return new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
}

export function renderDiagnostic(
  synthEl: HTMLElement,
  themesEl: HTMLElement,
  criteria: Criterion[],
  siteLabel: string,
): void {
  const counts = criteria.reduce<Record<RiskLevel, number>>(
    (acc, c) => ({ ...acc, [c.level]: acc[c.level] + 1 }),
    { ok: 0, watch: 0, risk: 0, blocker: 0 },
  );
  const total = criteria.length || 1;

  const toAddress = counts.blocker + counts.risk + counts.watch;
  const summary = toAddress > 0
    ? `<b>${toAddress} point${toAddress > 1 ? 's' : ''} de vigilance</b> à intégrer à l'étude.`
    : 'Aucun point de vigilance détecté.';

  const cells = ORDER.map(l => {
    const pct = Math.round((counts[l] / total) * 100);
    return `
      <div class="safi-stat sem-${SEM[l]}">
        <div class="safi-stat__value">${counts[l]}<span class="safi-stat__unit">/ ${total}</span></div>
        <div class="safi-stat__label"><span class="lvl-glyph" aria-hidden="true">${GLYPH[l]}</span>${LEVEL_LABEL[l]}</div>
        <div class="safi-stat__bar"><span style="width:${pct}%"></span></div>
      </div>`;
  }).join('');

  synthEl.className = 'synth-card';
  synthEl.innerHTML = `
    <div class="synth-head">
      <div class="synth-meta"><span>${formatDate()}</span><span>·</span><span>Pré-diagnostic — filtre amont</span></div>
      <div class="synth-addr">${escapeHtml(siteLabel)}</div>
      <div class="synth-summary">${summary}</div>
    </div>
    <div class="safi-statrow">${cells}</div>
    <div class="synth-note">Filtre amont destiné à dégrossir et prioriser un portefeuille de sites. Ne se substitue pas à une étude détaillée et ne formule pas de GO/NO-GO.</div>`;

  const byId = new Map(criteria.map(c => [c.id, c]));
  themesEl.innerHTML = GROUPS
    .map(g => renderGroup(g, g.ids.map(id => byId.get(id)).filter((c): c is Criterion => !!c)))
    .join('');
}

// Libellés thématiques (output), jamais les noms des sources interrogées (comment).
const SCAN_SOURCES: [string, string][] = [
  ['reseau', 'Réseau électrique'],
  ['risques', 'Risques naturels & technologiques'],
  ['urbanisme', 'Urbanisme & servitudes'],
  ['nature', 'Zones naturelles protégées'],
  ['prescriptions', 'Emplacements réservés'],
  ['concurrents', 'Concurrents à proximité'],
];

// L'Italie n'expose ni le réseau ni l'urbanisme en open data : le scan est plus court.
const SCAN_IT: [string, string][] = [
  ['risques', 'Aléas naturels (inondation, glissements)'],
];

export function renderDiagnosticScan(el: HTMLElement, siteLabel: string, country: Country = 'fr'): void {
  const rows = country === 'it' ? SCAN_IT : SCAN_SOURCES;
  el.className = 'scan-card';
  el.innerHTML = `
    <p class="scan-kicker">Analyse en cours</p>
    <h2 class="scan-addr">${escapeHtml(siteLabel)}</h2>
    <p class="scan-lead">Interrogation des bases publiques. Aucune décision automatique — l'outil collecte et qualifie.</p>
    <div class="scan-track"><div class="scan-bar" id="scan-bar" style="width:0%"></div></div>
    <ul class="scan-list">
      ${rows.map(([id, label]) =>
        `<li class="scan-row" data-scan="${id}"><span class="scan-dot"></span><span class="scan-label">${label}</span><span class="scan-status">en attente</span></li>`,
      ).join('')}
    </ul>`;
}

export function markScan(el: HTMLElement, id: string, ok: boolean): void {
  const row = el.querySelector<HTMLElement>(`[data-scan="${id}"]`);
  if (row) {
    row.classList.add(ok ? 'scan-ok' : 'scan-fail');
    const status = row.querySelector('.scan-status');
    if (status) status.textContent = ok ? 'réponse · ok' : 'pas de réponse';
  }
  const rows = el.querySelectorAll('.scan-row');
  const done = el.querySelectorAll('.scan-ok, .scan-fail').length;
  const bar = el.querySelector<HTMLElement>('#scan-bar');
  if (bar && rows.length) bar.style.width = Math.round((done / rows.length) * 100) + '%';
}

export function renderDiagnosticError(el: HTMLElement, message: string): void {
  el.className = '';
  el.innerHTML = `<div class="diag-err">Diagnostic indisponible — ${escapeHtml(message)}</div>`;
}
