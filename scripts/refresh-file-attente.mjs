// Rafraîchit la pression de la file d'attente de raccordement par département (Enedis).
// Usage : node scripts/refresh-file-attente.mjs   (puis commit du fichier généré)
//
// Source : « Projets en développement – Maille régionale & départementale – Historiques
// cumulés », open data Enedis, Licence Ouverte v2.0 — API publique, automatisable.
// Indicateur d'anticipation : une file qui gonfle (surtout en stockage, concurrent direct
// des batteries) annonce des zones qui se dégradent. Information seule, pas un verdict.
import { writeFile } from 'node:fs/promises';

const DATASET = 'https://opendata.enedis.fr/data-fair/api/v1/datasets/rf7c--nnyt6y4ca3tey-oxwz';
const OUT = new URL('../netlify/functions/lib/file-attente-data.mjs', import.meta.url);
const STORAGE = 'Stockage hors hydraulique';
const MIN_EXPECTED_DEPTS = 80;
const PAGE_SIZE = 10000;

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Enedis open data ${res.status} sur ${url}`);
  return res.json();
}

async function quarterLines(quarter) {
  const params = new URLSearchParams({
    qs: `fin_de_trimestre:"${quarter}"`,
    size: String(PAGE_SIZE),
    select: 'code_departement,nom_departement,type_production,fa_en_cours_puiss',
  });
  const page = await getJson(`${DATASET}/lines?${params}`);
  if (page.total > PAGE_SIZE) throw new Error(`Trimestre ${quarter} : ${page.total} lignes, pagination à ajouter.`);
  return page.results;
}

// MW en file d'attente par département : total et stockage.
function aggregate(lines) {
  const byDept = {};
  for (const l of lines) {
    const d = (byDept[l.code_departement] ??= { nom: l.nom_departement, q: 0, qs: 0 });
    const mw = Number(l.fa_en_cours_puiss) || 0;
    d.q += mw;
    if (l.type_production === STORAGE) d.qs += mw;
  }
  return byDept;
}

// Rang centile (0 = le moins chargé, 100 = le plus chargé).
function percentiles(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return (v) => Math.round((100 * sorted.filter(x => x < v).length) / Math.max(1, sorted.length - 1));
}

const quarters = await getJson(`${DATASET}/values/fin_de_trimestre?size=100`);
const latest = quarters.map(String).sort().at(-1);
const yearAgo = `${Number(latest.slice(0, 4)) - 1}${latest.slice(4)}`;
const [now, before] = await Promise.all([quarterLines(latest), quarterLines(yearAgo)]);
const cur = aggregate(now);
const prev = aggregate(before);
if (Object.keys(cur).length < MIN_EXPECTED_DEPTS) {
  throw new Error(`Export incomplet (${Object.keys(cur).length} départements) — fichier existant conservé.`);
}

const rankQs = percentiles(Object.values(cur).map(d => d.qs));
const round1 = (v) => Math.round(v * 10) / 10;
const depts = {};
for (const [code, d] of Object.entries(cur)) {
  depts[code] = {
    nom: d.nom,
    q: round1(d.q),
    qs: round1(d.qs),
    q1y: round1(prev[code]?.q ?? 0),
    qs1y: round1(prev[code]?.qs ?? 0),
    pQs: rankQs(d.qs),
  };
}

const body = `// GÉNÉRÉ par scripts/refresh-file-attente.mjs — ne pas éditer à la main.
// Source : Enedis, projets en développement (file d'attente), Licence Ouverte v2.0.
export const FILE_ATTENTE_DATE = '${latest}';
export const FILE_ATTENTE = ${JSON.stringify(depts)};
`;
await writeFile(OUT, body, 'utf8');
console.info(`${Object.keys(depts).length} départements, trimestre ${latest} (comparé à ${yearAgo}).`);
