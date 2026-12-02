// GET /api/diagnostic?q=<adresse ou coordonnées>
// Orchestration complète côté serveur : géocodage, sources open data, moteur de
// règles. Le client ne reçoit que les résultats qualifiés — jamais la recette.
import { resolveSite } from './lib/ban.mjs';
import { fetchPostes, isEnedisServed } from './lib/enedis.mjs';
import { fetchRisks } from './lib/georisques.mjs';
import { fetchUrbanisme, fetchNature, fetchPrescriptions } from './lib/apicarto.mjs';
import { fetchStations } from './lib/irve.mjs';
import { fetchElevation } from './lib/alti.mjs';
import { nearestPostesSources } from './lib/capareseau.mjs';
import { enedisZoneStatus, ENEDIS_ZONES_DATE } from './lib/enedis-zones.mjs';
import { rteConstraint, rteDataDate } from './lib/rte-contraintes.mjs';
import { queuePressure } from './lib/file-attente.mjs';
import {
  escalateFeasibility, raccordementCriterion, reseauxCriterion, riskCriteria,
  urbanismeCriteria, natureCriterion, prescriptionCriterion, bornesCriterion, injectionCriterion,
} from './lib/rules.mjs';

const RADIUS_M = 2000;

// Rate-limit léger par IP (best effort — mémoire par instance)
const hits = new Map();
const RL_WINDOW_MS = 60000, RL_MAX = 20;
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) ?? []).filter(t => now - t < RL_WINDOW_MS);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 500) hits.clear();
  return arr.length > RL_MAX;
}

// Cache court par requête (évite les doubles clics et lisse la charge amont)
const cache = new Map();
const CACHE_TTL_MS = 5 * 60000;

export async function handler(event) {
  const q = (event.queryStringParameters?.q ?? '').trim().slice(0, 200);
  if (!q) return resp(400, { error: 'Paramètre q manquant.' });

  const ip = event.headers?.['x-nf-client-connection-ip'] ?? event.headers?.['x-forwarded-for'] ?? 'unknown';
  if (rateLimited(String(ip).split(',')[0])) {
    return resp(429, { error: 'Trop de requêtes — réessayez dans une minute.' });
  }

  const key = q.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < CACHE_TTL_MS) return resp(200, hit.body);

  let site;
  try {
    site = await resolveSite(q);
  } catch (e) {
    return resp(422, { error: e instanceof Error ? e.message : 'Adresse introuvable.' });
  }
  if (!site.citycode) return resp(422, { error: 'Commune non identifiée pour cette adresse.' });

  // Sources indépendantes ET parallèles : un échec n'efface pas le reste
  const ko = [];
  const track = (id, p, fallback) =>
    p.catch(() => { ko.push(id); return fallback; });

  let postesOk = true;
  const [postes, risks, urb, nature, prescriptions, stations, enedisServed, altitude] = await Promise.all([
    fetchPostes(site.lat, site.lon, RADIUS_M).catch(() => { postesOk = false; return []; }),
    track('risques', fetchRisks(site.lat, site.lon, site.citycode), null),
    track('urbanisme', fetchUrbanisme(site.lat, site.lon), null),
    track('nature', fetchNature(site.lat, site.lon), null),
    track('prescriptions', fetchPrescriptions(site.lat, site.lon), null),
    track('concurrents', fetchStations(site.lat, site.lon), null),
    isEnedisServed(site.lat, site.lon, site.citycode).catch(() => true),
    fetchElevation(site.lat, site.lon).catch(() => null),
  ]);
  if (!postesOk) ko.push('reseau');

  const postesSources = nearestPostesSources(site.lat, site.lon);
  const built = [
    raccordementCriterion(postes, postesOk, enedisServed),
    injectionCriterion(postesSources, {
      zone: { status: enedisZoneStatus(site.lat, site.lon), date: ENEDIS_ZONES_DATE },
      rte: rteConstraint(postesSources[0]?.c),
      rteDate: rteDataDate(),
      queue: queuePressure(site.citycode),
    }),
    reseauxCriterion(),
  ];
  if (risks) built.push(...riskCriteria(risks));
  if (urb) built.push(...urbanismeCriteria(urb, risks));
  if (nature) built.push(natureCriterion(nature));
  if (prescriptions) built.push(prescriptionCriterion(prescriptions));
  if (stations) built.push(bornesCriterion(stations.agg));
  const criteria = escalateFeasibility(built);

  const body = {
    site: { lat: site.lat, lon: site.lon, label: site.label, citycode: site.citycode },
    altitude,
    criteria,
    postes: postes.slice(0, 3).map(p => ({ lat: p.lat, lon: p.lon, dist: Math.round(p.dist) })),
    competitors: stations?.list ?? [],
    overlays: {
      er: prescriptions?.erFeatures ?? [],
      zone: urb?.zoneFeature ?? null,
      ppr: urb?.pprFeatures ?? [],
    },
    sourcesKo: ko,
  };
  cache.set(key, { t: Date.now(), body });
  if (cache.size > 100) cache.delete(cache.keys().next().value);
  return resp(200, body);
}

function resp(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body),
  };
}
