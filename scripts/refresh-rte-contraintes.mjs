// Rafraîchit les contraintes résiduelles prospectives du réseau de transport (RTE, ODRÉ).
// Usage : node scripts/refresh-rte-contraintes.mjs   (puis commit du fichier généré)
//
// Source : « Contraintes résiduelles prospectives sur le RPT à horizon 3 à 5 ans »,
// Licence Ouverte v2.0 (Etalab) — API publique ODRÉ, automatisable.
// Pour chaque ouvrage contraint, RTE liste les postes sources dont l'injection l'aggrave :
// c'est le motif des suspensions Enedis observées sur des demandes réelles.
import { writeFile } from 'node:fs/promises';

const DATASET = 'https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets/contraintes-region';
const OUT = new URL('../netlify/functions/lib/rte-contraintes-data.mjs', import.meta.url);
const MIN_EXPECTED_RECORDS = 200;
const POSTE_SLOTS = [1, 2, 3];

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`ODRÉ ${res.status} sur ${url}`);
  return res.json();
}

const meta = await getJson(DATASET);
const records = await getJson(`${DATASET}/exports/json`);
if (!Array.isArray(records) || records.length < MIN_EXPECTED_RECORDS) {
  throw new Error(`Export inattendu (${records?.length} enregistrements) — fichier existant conservé.`);
}

// Pour chaque poste cité, on garde l'ouvrage où sa sensibilité est la plus forte.
const byPoste = {};
for (const r of records) {
  for (const i of POSTE_SLOTS) {
    const code = r[`poste_${i}`];
    const pct = r[`pourcentage_${i}`];
    if (!code || pct == null) continue;
    const prev = byPoste[code];
    if (prev && Math.abs(prev.pct) >= Math.abs(pct)) continue;
    byPoste[code] = {
      o: String(r.nom_de_l_ouvrage ?? r.ouvrage).replace(/\s+/g, ' ').trim(),
      pct,
      occ: String(r.occurrence ?? '').trim(),
      per: String(r.perennite ?? '').trim(),
    };
  }
}

const date = String(meta?.metas?.default?.modified ?? '').slice(0, 10);
const body = `// GÉNÉRÉ par scripts/refresh-rte-contraintes.mjs — ne pas éditer à la main.
// Source : RTE (ODRÉ), contraintes résiduelles prospectives à 3–5 ans, Licence Ouverte v2.0.
export const RTE_CONTRAINTES_DATE = '${date}';
export const RTE_CONTRAINTES = ${JSON.stringify(byPoste)};
`;
await writeFile(OUT, body, 'utf8');
console.info(`${records.length} contraintes, ${Object.keys(byPoste).length} postes cités, données du ${date}.`);
