// Rafraîchit, par département, la file d'attente de stockage et le stockage en service (Enedis).
// Usage : node scripts/refresh-file-attente.mjs   (puis commit du fichier généré)
//
// Sources (open data Enedis, Licence Ouverte v2.0 — API publique, automatisable) :
//   - « Projets en développement – Maille régionale & départementale – Historiques cumulés »
//   - « Parc de production – Maille régionale & départementale – Historique cumulés »
// Indicateur : une file de stockage qui attend sans qu'aucune batterie ne soit mise en service
// dans le département signale un réseau bloqué (cas réels de refus / suspension observés).
import { writeFile } from 'node:fs/promises';

const BASE = 'https://opendata.enedis.fr/data-fair/api/v1/datasets/';
const QUEUE_DATASET = `${BASE}rf7c--nnyt6y4ca3tey-oxwz`;
const PARK_DATASET = `${BASE}cbw8453lmvv8eq627sgbsf4x`;
const OUT = new URL('../netlify/functions/lib/file-attente-data.mjs', import.meta.url);
const STORAGE = 'Stockage hors hydraulique';
const MIN_EXPECTED_DEPTS = 80;
const PAGE_SIZE = 10000;

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Enedis open data ${res.status} sur ${url}`);
  return res.json();
}

async function quarterLines(dataset, quarter, select) {
  const params = new URLSearchParams({ qs: `fin_de_trimestre:"${quarter}"`, size: String(PAGE_SIZE), select });
  const page = await getJson(`${dataset}/lines?${params}`);
  if (page.total > PAGE_SIZE) throw new Error(`Trimestre ${quarter} : ${page.total} lignes, pagination à ajouter.`);
  return page.results;
}

// Somme d'un champ, pour le stockage uniquement, par département.
function storageByDept(lines, field) {
  const byDept = {};
  for (const l of lines) {
    if (l.type_production !== STORAGE) continue;
    const d = (byDept[l.code_departement] ??= { nom: l.nom_departement, mw: 0 });
    d.mw += Number(l[field]) || 0;
  }
  return byDept;
}

const quarters = await getJson(`${QUEUE_DATASET}/values/fin_de_trimestre?size=100`);
const latest = quarters.map(String).sort().at(-1);
const yearAgo = `${Number(latest.slice(0, 4)) - 1}${latest.slice(4)}`;
const QUEUE_FIELDS = 'code_departement,nom_departement,type_production,fa_en_cours_puiss';
const PARK_FIELDS = 'code_departement,nom_departement,type_production,puissance_mw';
const [qNow, qBefore, pNow, pBefore] = await Promise.all([
  quarterLines(QUEUE_DATASET, latest, QUEUE_FIELDS),
  quarterLines(QUEUE_DATASET, yearAgo, QUEUE_FIELDS),
  quarterLines(PARK_DATASET, latest, PARK_FIELDS),
  quarterLines(PARK_DATASET, yearAgo, PARK_FIELDS),
]);
const queue = storageByDept(qNow, 'fa_en_cours_puiss');
const queue1y = storageByDept(qBefore, 'fa_en_cours_puiss');
const park = storageByDept(pNow, 'puissance_mw');
const park1y = storageByDept(pBefore, 'puissance_mw');

const codes = new Set([...Object.keys(queue), ...Object.keys(park)]);
if (codes.size < MIN_EXPECTED_DEPTS) {
  throw new Error(`Export incomplet (${codes.size} départements) — fichier existant conservé.`);
}

const round1 = (v) => Math.round(v * 10) / 10;
const depts = {};
for (const code of codes) {
  depts[code] = {
    nom: queue[code]?.nom ?? park[code]?.nom ?? code,
    qs: round1(queue[code]?.mw ?? 0),     // MW de stockage en file d'attente
    qs1y: round1(queue1y[code]?.mw ?? 0), // … un an plus tôt
    ps: round1(park[code]?.mw ?? 0),      // MW de stockage en service
    ps1y: round1(park1y[code]?.mw ?? 0),  // … un an plus tôt
  };
}

const body = `// GÉNÉRÉ par scripts/refresh-file-attente.mjs — ne pas éditer à la main.
// Source : Enedis, projets en développement et parc de production, Licence Ouverte v2.0.
export const FILE_ATTENTE_DATE = '${latest}';
export const FILE_ATTENTE = ${JSON.stringify(depts)};
`;
await writeFile(OUT, body, 'utf8');
console.info(`${codes.size} départements, trimestre ${latest} (comparé à ${yearAgo}).`);
