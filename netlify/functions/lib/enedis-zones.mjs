// Statut Enedis de la zone de poste source qui contient un site (carte des zones en contrainte).
// Données embarquées côté fonction — cf. scripts/convert-enedis-zones.mjs.
import { ENEDIS_ZONES, ENEDIS_ZONES_DATE } from './enedis-zones-data.mjs';

// Lancer de rayon : le point est-il dans l'anneau ? (coordonnées [lon, lat])
function inRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Polygone = anneau extérieur + trous éventuels.
function inPolygon(lon, lat, [outer, ...holes]) {
  return inRing(lon, lat, outer) && !holes.some(h => inRing(lon, lat, h));
}

// Renvoie 'TRES_FAVORABLE' | 'FAVORABLE' | 'EN_TENSION' | 'SATUREE' | 'ELD', ou null hors carte.
export function enedisZoneStatus(lat, lon) {
  for (const z of ENEDIS_ZONES) {
    const [minLon, minLat, maxLon, maxLat] = z.b;
    if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat) continue;
    if (z.p.some(poly => inPolygon(lon, lat, poly))) return z.s;
  }
  return null;
}

export { ENEDIS_ZONES_DATE };
