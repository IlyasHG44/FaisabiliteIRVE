// Altitude au point (open data altimétrique) — cote indicative en m NGF.
import { timedFetch } from './http.mjs';

const ALTI_URL =
  'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json' +
  '?resource=ign_rge_alti_wld&zonly=true';

export async function fetchElevation(lat, lon) {
  const res = await timedFetch(`${ALTI_URL}&lon=${lon}&lat=${lat}`);
  if (!res.ok) throw new Error(`altimétrie ${res.status}`);
  const data = await res.json();
  const alt = data.elevations?.[0];
  if (typeof alt !== 'number' || alt < -1000) return null;
  return alt;
}
