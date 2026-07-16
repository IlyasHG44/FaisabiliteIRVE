import { timedFetch } from './http';
import type { Site } from '../types';

// Connecteurs Italie. Périmètre volontairement restreint : les données ouvertes
// italiennes ne couvrent ni le réseau électrique ni l'urbanisme (cf. rulesIT).
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const IDROGEO = 'https://idrogeo.isprambiente.it/api';

async function getJson(url: string): Promise<any> {
  const res = await timedFetch(url);
  if (!res.ok) throw new Error(`Italie ${res.status}`);
  return res.json();
}

// Code ISTAT de la commune au point — clé d'entrée de l'API des risques.
async function comuneIstat(lat: number, lon: number): Promise<string | null> {
  try {
    const d = await getJson(`${NOMINATIM}/reverse?lat=${lat}&lon=${lon}&format=json&zoom=10&extratags=1`);
    const code = d?.extratags?.['ref:ISTAT'];
    // Le code commune fait 6 chiffres (3 = province seulement).
    return typeof code === 'string' && code.length === 6 ? code : null;
  } catch {
    return null;
  }
}

export async function geocodeIT(q: string): Promise<Site> {
  const d = await getJson(
    `${NOMINATIM}/search?q=${encodeURIComponent(q)}&format=json&limit=1&countrycodes=it&addressdetails=1`,
  );
  if (!Array.isArray(d) || !d.length) throw new Error('adresse introuvable en Italie');
  const r = d[0];
  const lat = parseFloat(r.lat);
  const lon = parseFloat(r.lon);
  return { label: r.display_name as string, lat, lon, citycode: (await comuneIstat(lat, lon)) ?? undefined };
}

export async function reverseGeocodeIT(lat: number, lon: number): Promise<Site> {
  const d = await getJson(`${NOMINATIM}/reverse?lat=${lat}&lon=${lon}&format=json&addressdetails=1`);
  const label = (d?.display_name as string) ?? `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  return { label, lat, lon, citycode: (await comuneIstat(lat, lon)) ?? undefined };
}

// Indicateurs de pericolosità (ISPRA IdroGEO) — à l'échelle de la COMMUNE.
export interface IdroGeoRaw {
  nome: string;
  inondP3: number | null; // % surface communale en aléa hydraulique fort
  inondP2: number | null; // % en aléa moyen
  franeP3P4: number | null; // % surface en aléa glissement élevé/très élevé
  popInondP3: number | null; // habitants exposés à l'aléa fort
}

const num = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export async function fetchIdroGeo(istat: string): Promise<IdroGeoRaw> {
  const d = await getJson(`${IDROGEO}/pir/comuni/${istat}`);
  return {
    nome: (d?.nome as string) ?? '',
    inondP3: num(d?.aridp3_p),
    inondP2: num(d?.aridp2_p),
    franeP3P4: num(d?.ar_frp3p4p),
    popInondP3: num(d?.pop_idr_p3),
  };
}
