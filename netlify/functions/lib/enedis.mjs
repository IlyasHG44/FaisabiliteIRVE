// Postes de distribution (open data Enedis) + détection régie/ELD.
import { timedFetch } from './http.mjs';

const BASE = 'https://opendata.enedis.fr/data-fair/api/v1/datasets/poste-electrique/lines';

export async function fetchPostes(lat, lon, radiusM) {
  const url = `${BASE}?geo_distance=${lon},${lat},${radiusM}m&size=100`;
  const res = await timedFetch(url);
  if (!res.ok) throw new Error(`Enedis ${res.status}`);
  const data = await res.json();
  const postes = [];
  for (const rec of (data.results ?? [])) {
    if (!rec._geopoint || rec._geo_distance == null) continue;
    const [rlat, rlon] = rec._geopoint.split(',').map(Number);
    postes.push({ lat: rlat, lon: rlon, dist: rec._geo_distance, commune: rec.nom_commune ?? '' });
  }
  postes.sort((a, b) => a.dist - b.dist);
  return postes;
}

// Aucun poste Enedis de la commune à proximité → très probablement régie locale (ELD).
export async function isEnedisServed(lat, lon, citycode) {
  try {
    const url = `${BASE}?geo_distance=${lon},${lat},2500m&qs=code_commune:${encodeURIComponent(citycode)}&size=1`;
    const res = await timedFetch(url);
    if (!res.ok) return true;
    const data = await res.json();
    return (data.total ?? 0) > 0;
  } catch {
    return true;
  }
}
