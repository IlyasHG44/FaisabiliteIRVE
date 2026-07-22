// Bornes de recharge publiques (fichier consolidé national) — concurrents à proximité.
import { timedFetch } from './http.mjs';

const BASE = 'https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets/bornes-irve/records';

function haversineM(la1, lo1, la2, lo2) {
  const R = 6371000, r = Math.PI / 180;
  const dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Stations dédupliquées triées par distance (rayon 3 km, top 6) + agrégat 500 m.
export async function fetchStations(lat, lon, radiusM = 3000) {
  const dLat = radiusM / 111320;
  const dLon = radiusM / (111320 * Math.cos(lat * Math.PI / 180));
  const where =
    `consolidated_latitude>=${lat - dLat} AND consolidated_latitude<=${lat + dLat}` +
    ` AND consolidated_longitude>=${lon - dLon} AND consolidated_longitude<=${lon + dLon}`;
  const url = `${BASE}?where=${encodeURIComponent(where)}&limit=100` +
    `&select=nom_station,id_station_itinerance,consolidated_latitude,consolidated_longitude,puissance_nominale,nom_operateur`;
  const res = await timedFetch(url);
  if (!res.ok) throw new Error(`IRVE ${res.status}`);
  const data = await res.json();

  const byStation = new Map();
  for (const rec of (data.results ?? [])) {
    const la = Number(rec.consolidated_latitude), lo = Number(rec.consolidated_longitude);
    if (!Number.isFinite(la) || !Number.isFinite(lo)) continue;
    const dist = haversineM(lat, lon, la, lo);
    if (dist > radiusM) continue;
    const id = rec.id_station_itinerance || `${rec.nom_station}@${la.toFixed(5)},${lo.toFixed(5)}`;
    let p = Number(rec.puissance_nominale);
    if (p > 1000) p /= 1000;
    const station = {
      name: rec.nom_station || 'Station',
      operator: rec.nom_operateur || null,
      lat: la, lon: lo, dist,
      powerKW: Number.isFinite(p) ? Math.round(p) : null,
    };
    const prev = byStation.get(id);
    if (!prev || dist < prev.dist) byStation.set(id, station);
  }
  const list = [...byStation.values()].sort((a, b) => a.dist - b.dist);

  // Agrégat 500 m pour le critère commercial
  const near = list.filter(s => s.dist <= 500);
  const agg = {
    count: near.length,
    nearestM: near.length ? Math.round(near[0].dist) : null,
    maxPowerKW: near.reduce((m, s) => Math.max(m, s.powerKW ?? 0), 0) || null,
    sampleOperator: near[0]?.operator ?? null,
  };
  return { list: list.slice(0, 6), agg };
}
