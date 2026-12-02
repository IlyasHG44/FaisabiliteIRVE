// Rafraîchit les capacités d'accueil en injection des postes sources (Capareseau, RTE).
// Usage : node scripts/refresh-capareseau.mjs   (puis commit du fichier généré)
//
// Licence Capareseau : « Les données publiées sur le portail www.capareseau.fr sont
// publiques et leur réutilisation est permise sous réserve de mentionner la source. »
// → la source est citée dans le critère affiché.
//
// Le fichier généré vit côté fonction (netlify/functions/lib) : il n'est jamais servi au client.
import { writeFile } from 'node:fs/promises';

const BASE = 'https://www.capareseau.fr';
// Régions S3REnR de métropole (la Corse, hors S3REnR, n'est pas publiée).
const REGION_CODES = ['11', '24', '27', '28', '32', '44', '52', '53', '75', '76', '84', '93'];
const MIN_EXPECTED_POSTES = 3000; // garde-fou : on n'écrase jamais avec un export partiel
const OUT = new URL('../netlify/functions/lib/capareseau-data.mjs', import.meta.url);
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (SAFI refresh)' };

// Certains libellés arrivent en CP850 mal décodé (ex. « Cr\x82ation ») : on répare.
const CP850_FIX = {
  '\u0082': 'é', '\u008a': 'è', '\u0088': 'ê', '\u0089': 'ë', '\u0085': 'à', '\u0083': 'â',
  '\u0087': 'ç', '\u0093': 'ô', '\u0096': 'û', '\u0097': 'ù', '\u008b': 'ï', '\u008c': 'î',
};
const fixText = (s) => String(s ?? '').replace(/[\u0080-\u009f]/g, ch => CP850_FIX[ch] ?? '').trim();

const toNumber = (s) => {
  const n = parseFloat(String(s ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

async function getText(url) {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`${res.status} sur ${url}`);
  return res.text();
}

async function fetchRegion(code) {
  const html = await getText(`${BASE}/region/${code}`);
  const m = html.match(/regionPostUrl = '(\/medias\/[^']+)'/);
  if (!m) throw new Error(`URL des postes introuvable pour la région ${code}`);
  return JSON.parse(await getText(`${BASE}${m[1]}`));
}

function compact(p) {
  const v = Array.isArray(p.values) ? {} : (p.values ?? {});
  return {
    c: p.code,
    n: fixText(p.name),
    lat: Math.round(p.Y * 1e5) / 1e5,
    lon: Math.round(p.X * 1e5) / 1e5,
    g: p.grd1?.name ?? null,
    cr: toNumber(v.INFO_CR),     // MW de réserve EnR (S3REnR) du poste, au total
    grd: toNumber(v.GRD1_CDR),   // MW dispo sans travaux sur le poste (vue distribution)
    rte: toNumber(v.RTE_CDR),    // MW dispo vue réseau de transport
    tx: fixText(v.INFO_TX),      // taux de remplissage de la capacité réservée
    qp: toNumber(v.INFO_QP),     // quote-part S3REnR (k€/MW)
    tvx: fixText(v.GRD1_TVX || v.RTE_TVX),
    u: p.updated,
  };
}

const byCode = new Map();
for (const code of REGION_CODES) {
  const postes = await fetchRegion(code);
  for (const p of postes) {
    if (Number.isFinite(p.X) && Number.isFinite(p.Y)) byCode.set(p.code, compact(p));
  }
  console.info(`région ${code} : ${postes.length} postes`);
}

if (byCode.size < MIN_EXPECTED_POSTES) {
  throw new Error(`Export incomplet (${byCode.size} postes) — fichier existant conservé.`);
}

const generatedAt = new Date().toISOString().slice(0, 10);
const body = `// GÉNÉRÉ par scripts/refresh-capareseau.mjs le ${generatedAt} — ne pas éditer à la main.
// Source : Capareseau (RTE) — réutilisation permise sous réserve de mentionner la source.
export const CAPARESEAU_DATE = '${generatedAt}';
export const POSTES_SOURCES = ${JSON.stringify([...byCode.values()])};
`;
await writeFile(OUT, body, 'utf8');
console.info(`${byCode.size} postes sources écrits dans ${OUT.pathname}`);
