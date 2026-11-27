// Postes sources les plus proches d'un site + leur capacité d'accueil en injection.
// Données Capareseau (RTE) embarquées côté fonction — cf. scripts/refresh-capareseau.mjs.
import { POSTES_SOURCES, CAPARESEAU_DATE } from './capareseau-data.mjs';

const EARTH_RADIUS_KM = 6371;
const NEAREST_COUNT = 3;

function distanceKm(lat1, lon1, lat2, lon2) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

// Capacité réellement disponible = la plus contraignante des deux vues (distribution / transport).
function availableMw(p) {
  const values = [p.grd, p.rte].filter(v => v != null);
  return values.length ? Math.min(...values) : null;
}

export function nearestPostesSources(lat, lon, count = NEAREST_COUNT) {
  return POSTES_SOURCES
    .map(p => ({ ...p, km: distanceKm(lat, lon, p.lat, p.lon), dispo: availableMw(p) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, count);
}

export { CAPARESEAU_DATE };
