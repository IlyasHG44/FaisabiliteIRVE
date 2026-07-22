// Géocodage BAN (adresse ↔ coordonnées) + autocomplétion.
import { timedFetch } from './http.mjs';

const BASE = 'https://api-adresse.data.gouv.fr/search/';

export async function suggest(q) {
  const url = `${BASE}?autocomplete=1&limit=6&q=${encodeURIComponent(q)}`;
  const res = await timedFetch(url);
  if (!res.ok) return [];
  const data = await res.json();
  return (data.features ?? []).map(f => ({
    label: f.properties.label,
    ctx: f.properties.context ?? '',
    lat: f.geometry.coordinates[1],
    lon: f.geometry.coordinates[0],
    citycode: f.properties.citycode ?? '',
  }));
}

// Détecte une saisie de coordonnées ("48.8566, 2.3522" ou l'ordre inversé).
export function parseCoords(q) {
  const nums = (q.match(/-?\d{1,3}\.\d+/g) ?? []).map(Number);
  if (nums.length !== 2) return null;
  const [a, b] = nums;
  if (Math.abs(a) > 90 && Math.abs(b) > 90) return null;
  let lat = a, lon = b;
  const inFrLat = n => n >= 41 && n <= 52;
  if (!inFrLat(a) && inFrLat(b)) { lat = b; lon = a; }
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

export async function reverseGeocode(lat, lon) {
  const url = `${BASE.replace('/search/', '/reverse/')}?lon=${lon}&lat=${lat}`;
  const res = await timedFetch(url);
  if (!res.ok) throw new Error(`Localisation indisponible (${res.status})`);
  const data = await res.json();
  const f = data.features?.[0];
  const commune = f?.properties?.city ?? '';
  return {
    lat, lon,
    label: `${lat.toFixed(5)}, ${lon.toFixed(5)}${commune ? ` · ${commune}` : ''}`,
    citycode: f?.properties?.citycode,
  };
}

export async function geocode(q) {
  const url = `${BASE}?limit=1&q=${encodeURIComponent(q)}`;
  const res = await timedFetch(url);
  if (!res.ok) throw new Error(`Géocodage indisponible (${res.status})`);
  const data = await res.json();
  if (!data.features?.length) throw new Error('Adresse introuvable. Précisez commune + code postal.');
  const f = data.features[0];
  return {
    lon: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
    label: f.properties.label,
    citycode: f.properties.citycode,
  };
}

export async function resolveSite(input) {
  const coords = parseCoords(input);
  if (coords) return reverseGeocode(coords.lat, coords.lon);
  return geocode(input);
}
