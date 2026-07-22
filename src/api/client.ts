// Client de l'API SAFI — le navigateur n'appelle QUE notre backend.
// L'orchestration des sources et le moteur de règles vivent côté serveur.
import type { Criterion, Poste, Site } from '../types';

export interface Station {
  name: string;
  operator: string | null;
  lat: number;
  lon: number;
  dist: number;
  powerKW: number | null;
}

export interface DiagnosticPayload {
  site: Site;
  altitude: number | null;
  criteria: Criterion[];
  postes: Poste[];
  competitors: Station[];
  overlays: { er: GeoJSON.Feature[]; zone: GeoJSON.Feature | null; ppr: GeoJSON.Feature[] };
  sourcesKo: string[];
}

export async function fetchDiagnostic(q: string): Promise<DiagnosticPayload> {
  const res = await fetch(`/api/diagnostic?q=${encodeURIComponent(q)}`);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.error) {
    throw new Error(data?.error ?? `Service indisponible (${res.status}).`);
  }
  data.postes = (data.postes ?? []).map((p: Poste) => ({ ...p, commune: p.commune ?? '' }));
  return data as DiagnosticPayload;
}

export interface Suggestion {
  label: string;
  ctx: string;
  lat: number;
  lon: number;
  citycode: string;
}

export async function fetchSuggestions(q: string): Promise<Suggestion[]> {
  try {
    const res = await fetch(`/api/suggest?q=${encodeURIComponent(q)}`);
    if (!res.ok) return [];
    return await res.json();
  } catch {
    return [];
  }
}
