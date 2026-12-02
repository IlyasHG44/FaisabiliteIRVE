// Convertit la carte Enedis des zones en contrainte (capca.json) en données côté fonction.
// Usage : node scripts/convert-enedis-zones.mjs [chemin/vers/capca.json]
//   (par défaut : ~/Downloads/capca.json)
//
// Le fichier source se récupère depuis un navigateur, sur la carte
// https://observatoire.enedis.fr/services/carte-zones-contrainte-projets-enr/carte
// (le site bloque les accès automatisés : on ne contourne pas cette protection).
// Licence : « Données » de l'Observatoire Enedis — Licence Ouverte v2.0, source « Enedis » + date.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const SRC = process.argv[2] ?? join(homedir(), 'Downloads', 'capca.json');
const OUT = new URL('../netlify/functions/lib/enedis-zones-data.mjs', import.meta.url);
const HISTORY_DIR = new URL('../history/enedis-zones/', import.meta.url);
const PRECISION = 1e4;       // 4 décimales ≈ 11 m : suffisant pour situer un site dans sa zone
const EXPECTED_MIN_ZONES = 2000;
const KNOWN_STATUSES = new Set(['TRES_FAVORABLE', 'FAVORABLE', 'EN_TENSION', 'SATUREE', 'ELD']);

const TOLERANCE_DEG = 0.0005; // ≈ 50 m : écart max entre contour simplifié et d'origine (frontières Enedis déjà approximatives)

const round = (v) => Math.round(v * PRECISION) / PRECISION;

function segmentDistance([x, y], [x1, y1], [x2, y2]) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2)) : 0;
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

// Douglas-Peucker itératif (pas de récursion profonde sur les longs contours).
function douglasPeucker(pts) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segmentDistance(pts[i], pts[a], pts[b]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > TOLERANCE_DEG) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// Simplifie un anneau, arrondit, retire les doublons consécutifs ; anneau fermé d'au moins 4 points.
function simplifyRing(ring) {
  const out = [];
  for (const [lon, lat] of douglasPeucker(ring)) {
    const pt = [round(lon), round(lat)];
    const last = out[out.length - 1];
    if (!last || last[0] !== pt[0] || last[1] !== pt[1]) out.push(pt);
  }
  return out.length >= 4 ? out : null;
}

function bbox(polygons) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const poly of polygons) for (const [lon, lat] of poly[0]) {
    b[0] = Math.min(b[0], lon); b[1] = Math.min(b[1], lat);
    b[2] = Math.max(b[2], lon); b[3] = Math.max(b[3], lat);
  }
  return b;
}

const raw = JSON.parse(await readFile(SRC, 'utf8'));
const date = raw?.metadata?.dates_source?.capca;
const zonesIn = Object.values(raw?.data?.geo_status_data ?? {});
if (!date || zonesIn.length < EXPECTED_MIN_ZONES) {
  throw new Error(`Fichier inattendu (${zonesIn.length} zones, date ${date}) — rien n'est écrit.`);
}

const zones = [];
for (const z of zonesIn) {
  if (!KNOWN_STATUSES.has(z.status)) throw new Error(`Statut inconnu : ${z.status}`);
  const polys = (z.geometry?.type === 'Polygon' ? [z.geometry.coordinates] : z.geometry?.coordinates ?? [])
    .map(poly => poly.map(simplifyRing).filter(Boolean))
    .filter(poly => poly.length);
  if (polys.length) zones.push({ s: z.status, b: bbox(polys), p: polys });
}

const body = `// GÉNÉRÉ par scripts/convert-enedis-zones.mjs — ne pas éditer à la main.
// Source : Enedis, carte des zones en contrainte (Licence Ouverte v2.0), données du ${date}.
export const ENEDIS_ZONES_DATE = '${date.replace(/\./g, '/')}';
export const ENEDIS_ZONES = ${JSON.stringify(zones)};
`;
await writeFile(OUT, body, 'utf8');
console.info(`${zones.length} zones écrites (${(body.length / 1e6).toFixed(1)} Mo), données du ${date}.`);

// Instantané « zone → statut » de cette version de la carte : permettra de repérer les zones
// qui se dégradent d'une version à l'autre (données publiques, versionnées dans le dépôt).
const [dd, mm, yyyy] = date.split('.');
const snapshot = Object.fromEntries(zonesIn.map(z => [z.id, z.status]));
await mkdir(HISTORY_DIR, { recursive: true });
await writeFile(new URL(`${yyyy}-${mm}-${dd}.json`, HISTORY_DIR), JSON.stringify(snapshot), 'utf8');
console.info(`Instantané historisé : history/enedis-zones/${yyyy}-${mm}-${dd}.json`);
