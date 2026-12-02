// Confronte le critère « Réinjection batterie » aux retours Enedis réels.
// Usage : node scripts/evaluate-retours.mjs [data/retours-enedis.csv]
//
// Le registre (CSV « ; ») reste HORS dépôt (data/ est ignoré par git) : il contient des
// données métier confidentielles. Colonnes : site;lat;lon;coord_source;puissance_kva;
// date_depot;date_retour;resultat;motif;reference
// resultat ∈ accepte | limite | travaux | refuse | suspendu | en_attente
import { readFile } from 'node:fs/promises';
import { nearestPostesSources } from '../netlify/functions/lib/capareseau.mjs';
import { enedisZoneStatus, ENEDIS_ZONES_DATE } from '../netlify/functions/lib/enedis-zones.mjs';
import { rteConstraint, rteDataDate } from '../netlify/functions/lib/rte-contraintes.mjs';
import { queuePressure } from '../netlify/functions/lib/file-attente.mjs';
import { injectionCriterion, escalateFeasibility } from '../netlify/functions/lib/rules.mjs';

const SRC = process.argv[2] ?? 'data/retours-enedis.csv';
const BLOCKING = new Set(['refuse', 'suspendu']);       // no-go (au moins à l'horizon du projet)
const CONDITIONAL = new Set(['travaux', 'limite']);     // go sous conditions
const KNOWN = new Set([...BLOCKING, ...CONDITIONAL, 'accepte', 'en_attente']);
const LEVELS = ['blocker', 'risk', 'watch', 'ok'];
const LEVEL_LABEL = { blocker: "point d'attention", risk: 'à vérifier', watch: 'à prendre en compte', ok: 'conforme' };

function parseCsv(text) {
  const [head, ...lines] = text.trim().split(/\r?\n/);
  const keys = head.split(';');
  return lines.filter(Boolean).map(l => Object.fromEntries(l.split(';').map((v, i) => [keys[i], v.trim()])));
}

// Code commune du point (API Adresse, géocodage inverse) : sert à la file d'attente du département.
async function citycodeAt(lat, lon) {
  try {
    const res = await fetch(`https://api-adresse.data.gouv.fr/reverse/?lon=${lon}&lat=${lat}`);
    return (await res.json()).features?.[0]?.properties?.citycode ?? null;
  } catch {
    return null;
  }
}

async function assess(row) {
  const lat = Number(row.lat);
  const lon = Number(row.lon);
  const postes = nearestPostesSources(lat, lon);
  const zone = enedisZoneStatus(lat, lon);
  const rte = rteConstraint(postes[0]?.c);
  const queue = queuePressure(await citycodeAt(lat, lon));
  const context = { zone: { status: zone, date: ENEDIS_ZONES_DATE }, rte, rteDate: rteDataDate(), queue };
  const [c] = escalateFeasibility([injectionCriterion(postes, context)]);
  return { level: c.level, zone: zone ?? 'hors carte', rte: !!rte };
}

const rows = parseCsv(await readFile(SRC, 'utf8'));
const unknown = rows.filter(r => !KNOWN.has(r.resultat));
if (unknown.length) throw new Error(`Résultats inconnus : ${unknown.map(r => `${r.site}=${r.resultat}`).join(', ')}`);

const resolved = await Promise.all(rows
  .filter(r => r.resultat !== 'en_attente' && Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lon)))
  .map(async r => ({ ...r, ...(await assess(r)) })));

console.info(`Retours exploitables : ${resolved.length} (en attente : ${rows.length - resolved.length}) — carte Enedis du ${ENEDIS_ZONES_DATE}\n`);
console.info('Niveau outil          | retours | bloqués | sous conditions | acceptés');
for (const lvl of LEVELS) {
  const g = resolved.filter(r => r.level === lvl);
  if (!g.length) continue;
  const n = (set) => g.filter(r => set.has(r.resultat)).length;
  const acc = g.filter(r => r.resultat === 'accepte').length;
  console.info(`${LEVEL_LABEL[lvl].padEnd(21)} | ${String(g.length).padStart(7)} | ${String(n(BLOCKING)).padStart(7)} | ${String(n(CONDITIONAL)).padStart(15)} | ${String(acc).padStart(8)}`);
}

// Désaccords à examiner : bloqué alors que l'outil disait conforme, ou accepté en point d'attention.
const misses = resolved.filter(r => (BLOCKING.has(r.resultat) && r.level === 'ok') || (r.resultat === 'accepte' && r.level === 'blocker'));
console.info(`\nDésaccords : ${misses.length}`);
for (const r of misses) console.info(`  - ${r.site} : ${r.resultat}, outil « ${LEVEL_LABEL[r.level]} » (zone ${r.zone}, RTE ${r.rte ? 'cité' : 'non'}, coord. ${r.coord_source})`);
const approx = resolved.filter(r => r.coord_source !== 'site').length;
if (approx) console.info(`\n⚠️  ${approx} retour(s) géolocalisé(s) au centre de la commune : à remplacer par les coordonnées réelles.`);
