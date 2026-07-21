import './style.css';
import { geocode, reverseGeocode, parseCoords } from './api/ban';
import { fetchPostes, isEnedisServed } from './api/enedis';
import { fetchRisks } from './api/georisques';
import { fetchUrbanisme, fetchNature, fetchPrescriptions } from './api/apicarto';
import { fetchNearbyStations, fetchNearbyStationList, type Station } from './api/irve';
import { raccordementCriterion, reseauxCriterion, riskCriteria, urbanismeCriteria, natureCriterion, prescriptionCriterion, bornesCriterion, escalateFeasibility } from './diagnostic/rules';
import { initAutocomplete } from './ui/autocomplete';
import { renderMap, renderOverlays, addCompetitorMarkers } from './ui/map';
import { renderDiagnostic, renderDiagnosticScan, markScan, renderDiagnosticError, getThemeToc } from './ui/diagnostic';
import { renderSurelevation, renderSiteAltitude } from './ui/surelevation';
import { FEATURES } from './config';
import type { Criterion, Poste, Site } from './types';

const $ = (id: string) => document.getElementById(id)!;
const RADIUS_M = 2000; // rayon de recherche réseau par défaut

let picked: Site | null = null;

initAutocomplete(
  $('addr') as HTMLInputElement,
  $('ac'),
  site => { picked = site.lat !== 0 ? site : null; },
);

function lucideRefresh(): void {
  (window as unknown as { lucide?: { createIcons: () => void } }).lucide?.createIcons();
}

function showResults(): void {
  document.querySelector('.safi-shell')?.classList.remove('is-home');
  $('home').classList.add('hidden');
  $('results').classList.remove('hidden');
  window.scrollTo({ top: 0 });
}

function showHome(): void {
  document.querySelector('.safi-shell')?.classList.add('is-home');
  $('results').classList.add('hidden');
  $('home').classList.remove('hidden');
  window.scrollTo({ top: 0 });
}

// Export PDF = impression navigateur (le PDF reprend exactement la page, via le CSS print).
function exportPdf(): void { window.print(); }

// À l'impression, déplier tous les blocs repliés puis les restaurer après.
let collapsedForPrint: HTMLDetailsElement[] = [];
window.addEventListener('beforeprint', () => {
  collapsedForPrint = Array.from(document.querySelectorAll<HTMLDetailsElement>('details.theme:not([open])'));
  collapsedForPrint.forEach(d => { d.open = true; });
});
window.addEventListener('afterprint', () => {
  collapsedForPrint.forEach(d => { d.open = false; });
  collapsedForPrint = [];
});

// Icônes du design system SAFI (postes / bornes) pour les blocs latéraux.
const POSTE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7.5 12 4l8 3.5"></path><rect x="4.5" y="7.5" width="15" height="12.5" rx="1"></rect><path d="M12 7.5V20"></path><path d="M8.75 10.5l-1.5 2.75h2.25L8 16"></path><path d="M14.75 11h2.5M14.75 13.5h2.5"></path></svg>';
const BORNE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="3" width="10" height="18" rx="2"></rect><rect x="9.5" y="6" width="5" height="3.5" rx=".75"></rect><path d="M12.9 12l-1.9 3.4h2.4l-1.9 3.4"></path><path d="M5 21h14"></path></svg>';

// Bloc latéral : les 3 postes électriques les plus proches (numérotés comme sur la carte).
function renderPostes(el: HTMLElement, postes: Poste[]): void {
  const head = `<div class="postes-head"><span class="blk-ico">${POSTE_ICON}</span>Postes électriques</div>`;
  if (!postes.length) {
    el.innerHTML = `${head}<div class="postes-empty">Aucun poste répertorié dans le rayon.</div>`;
    return;
  }
  const rows = postes.slice(0, 3)
    .map((p, i) => `<li><span class="poste-id">P${i + 1}</span><span class="poste-dist">${Math.round(p.dist)} m</span></li>`)
    .join('');
  el.innerHTML = `${head}<ul class="postes-list">${rows}</ul>`;
}

// Bloc latéral : bornes de recharge concurrentes les plus proches.
function renderCompetitors(el: HTMLElement, stations: Station[]): void {
  const head = `<div class="postes-head"><span class="blk-ico blk-ico--borne">${BORNE_ICON}</span>Concurrents à proximité</div>`;
  if (!stations.length) {
    el.innerHTML = `${head}<div class="postes-empty">Aucune borne concurrente à proximité.</div>`;
    return;
  }
  const rows = stations.map(s => {
    const op = s.operator ?? s.name;
    const pw = s.powerKW ? ` · ${s.powerKW} kW` : '';
    return `<li><span class="comp-op">${BORNE_ICON}<span class="comp-name" title="${op}${pw}">${op}</span></span><span class="poste-dist">${Math.round(s.dist)} m</span></li>`;
  }).join('');
  el.innerHTML = `${head}<ul class="postes-list">${rows}</ul>`;
}

// Table des matières dans la sidebar (Synthèse + groupes non vides avec comptes).
function renderSidebarToc(criteria: Criterion[]): void {
  const toc = getThemeToc(criteria);
  const el = $('nav-toc');
  el.innerHTML =
    `<button type="button" class="safi-navitem safi-navitem--active" data-scroll="synth"><i data-lucide="layout-dashboard"></i><span>Synthèse</span></button>` +
    toc.map(t =>
      `<button type="button" class="safi-navitem" data-scroll="theme-${t.key}"><i data-lucide="${t.icon}"></i><span>${t.title}</span><span class="safi-navitem__count">${t.count}</span></button>`,
    ).join('');
  lucideRefresh();
}

// Clic sur un élément de la table des matières → défilement (et ouverture du groupe).
$('nav-toc').addEventListener('click', e => {
  const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-scroll]');
  if (!btn) return;
  const target = document.getElementById(btn.dataset['scroll']!);
  if (!target) return;
  if (target instanceof HTMLDetailsElement) target.open = true;
  target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('nav-toc').querySelectorAll('.safi-navitem').forEach(n => n.classList.remove('safi-navitem--active'));
  btn.classList.add('safi-navitem--active');
});

async function run() {
  const goBtn = $('go') as HTMLButtonElement;
  const statusEl = $('status');
  goBtn.disabled = true;
  statusEl.className = 'status';

  try {
    let site = picked;
    if (!site) {
      const q = ($('addr') as HTMLInputElement).value.trim();
      if (!q) { statusEl.textContent = 'Saisissez une adresse ou des coordonnées.'; return; }
      const coords = parseCoords(q);
      statusEl.textContent = coords ? 'Localisation des coordonnées…' : 'Géocodage de l\'adresse…';
      site = coords ? await reverseGeocode(coords.lat, coords.lon) : await geocode(q);
    }
    statusEl.textContent = '';
    showResults();

    // Réseau non bloquant : s'il est lent/down, le reste du diagnostic tourne quand même.
    let postes: Poste[] = [];
    let postesOk = true;
    try {
      postes = await fetchPostes(site.lat, site.lon, RADIUS_M);
    } catch {
      postesOk = false;
    }

    renderMap(site, postes);
    renderPostes($('postes-block'), postes);
    void runDiagnostic(site, postes, postesOk);
  } catch (e: unknown) {
    statusEl.className = 'status err';
    statusEl.textContent = 'Erreur : ' + (e instanceof Error ? e.message : String(e));
    showHome();
  } finally {
    goBtn.disabled = false;
  }
}

// Module surélévation : affiché uniquement si le site est en PPR inondation.
function mountSurelevation(site: Site, criteria: Criterion[]): void {
  const el = $('surelevation');
  const inPpri = criteria.some(c => c.id === 'inondation' && c.level !== 'ok');
  if (!inPpri) { el.classList.add('hidden'); el.innerHTML = ''; return; }
  el.classList.remove('hidden');
  renderSurelevation(el, site);
}

// Diagnostic faisabilité — isolé : un échec (CORS, API) n'efface pas la carte déjà rendue.
async function runDiagnostic(site: Site, postes: Poste[], postesOk: boolean) {
  const synthEl = $('synth');
  const themesEl = $('diagnostic');
  renderDiagnosticScan(synthEl, site.label);
  themesEl.innerHTML = '';
  $('nav-toc').innerHTML = '';
  if (!site.citycode) { renderDiagnosticError(themesEl, 'code INSEE manquant pour cette adresse'); return; }

  const cc = site.citycode;
  const track = <T, F>(id: string, p: Promise<T>, fallback: F): Promise<T | F> =>
    p.then((v): T | F => { markScan(synthEl, id, true); return v; })
     .catch((): T | F => { markScan(synthEl, id, false); return fallback; });

  const [risks, urb, nature, prescriptions, competitors, bornes, enedisServed] = await Promise.all([
    track('risques', fetchRisks(site.lat, site.lon, cc), null),
    track('urbanisme', fetchUrbanisme(site.lat, site.lon), null),
    track('nature', fetchNature(site.lat, site.lon), null),
    track('prescriptions', fetchPrescriptions(site.lat, site.lon), null),
    track('concurrents', fetchNearbyStationList(site.lat, site.lon), [] as Station[]),
    FEATURES.bornes ? track('bornes', fetchNearbyStations(site.lat, site.lon), null) : Promise.resolve(null),
    track('reseau', isEnedisServed(site.lat, site.lon, cc), true),
  ]);

  renderCompetitors($('competitors-block'), competitors);
  addCompetitorMarkers(competitors);

  const built: Criterion[] = [
    raccordementCriterion(postes, postesOk, enedisServed),
    reseauxCriterion(),
  ];
  if (risks) built.push(...riskCriteria(risks));
  if (urb) built.push(...urbanismeCriteria(urb, risks));
  if (nature) built.push(natureCriterion(nature));
  if (prescriptions) built.push(prescriptionCriterion(prescriptions));
  if (bornes) built.push(bornesCriterion(bornes));
  const criteria = escalateFeasibility(built);

  renderDiagnostic(synthEl, themesEl, criteria, site.label);
  renderSidebarToc(criteria);
  renderSiteAltitude($('map-meta'), site);
  mountSurelevation(site, criteria);
  renderOverlays({
    er: prescriptions?.erFeatures ?? [],
    zone: urb?.zoneFeature ?? null,
    ppr: urb?.pprFeatures ?? [],
  });
}

$('go').addEventListener('click', run);
$('brand-home').addEventListener('click', showHome);
$('nav-new').addEventListener('click', showHome);
document.getElementById('pdf-btn-top')?.addEventListener('click', exportPdf);

$('top-search').addEventListener('submit', e => {
  e.preventDefault();
  const v = ($('addr-top') as HTMLInputElement).value.trim();
  if (!v) return;
  picked = null;
  ($('addr') as HTMLInputElement).value = v;
  run();
});
($('addr') as HTMLInputElement).addEventListener('keydown', e => {
  if (e.key === 'Enter') run();
});
