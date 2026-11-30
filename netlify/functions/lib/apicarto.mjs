// API Carto IGN (GPU + nature) — point-dans-polygone : PLU, servitudes, ER, zones naturelles.
import { timedFetch } from './http.mjs';

const BASE = 'https://apicarto.ign.fr/api/gpu';

async function getJson(url) {
  const res = await timedFetch(url);
  if (!res.ok) throw new Error(`API Carto ${res.status}`);
  return res.json();
}

export async function fetchUrbanisme(lat, lon) {
  const geom = encodeURIComponent(JSON.stringify({ type: 'Point', coordinates: [lon, lat] }));
  const [zoneRes, supRes] = await Promise.all([
    getJson(`${BASE}/zone-urba?geom=${geom}`),
    getJson(`${BASE}/assiette-sup-s?geom=${geom}`),
  ]);
  const zoneFeature = zoneRes.features?.[0] ?? null;
  const zone = zoneFeature?.properties ?? null;
  const supFeatures = supRes.features ?? [];
  const supTypes = supFeatures.map(f => (f.properties?.suptype ?? '').toUpperCase()).filter(Boolean);
  const pprFeatures = supFeatures.filter(f => (f.properties?.suptype ?? '').toUpperCase() === 'PM1');
  return {
    pluZone: zone?.libelle ?? null,
    pluLabel: zone?.libelong ?? null,
    pluType: zone?.typezone ?? null,
    reglementFile: zone?.nomfic ?? null,
    gpuDocId: zone?.gpu_doc_id || null,
    gpuPartition: zone?.partition || null,
    supTypes: [...new Set(supTypes)],
    zoneFeature,
    pprFeatures,
  };
}

// ER & marges de recul dans un buffer ~140 m (l'ER longe souvent la voirie).
export async function fetchPrescriptions(lat, lon) {
  const d = 0.0016;
  const poly = {
    type: 'Polygon',
    coordinates: [[
      [lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d],
    ]],
  };
  const geom = encodeURIComponent(JSON.stringify(poly));
  const layer = async name => {
    try {
      const j = await getJson(`${BASE}/${name}?geom=${geom}`);
      return j.features ?? [];
    } catch {
      return [];
    }
  };
  const [surf, lin] = await Promise.all([layer('prescription-surf'), layer('prescription-lin')]);
  const all = [...surf, ...lin];
  const erRaw = all.filter(f => f.properties?.typepsc === '05');
  const reculFeature = all.find(f => f.properties?.typepsc === '15');
  const erFeatures = erRaw
    .filter(f => f.geometry)
    .map(f => ({ type: 'Feature', geometry: f.geometry, properties: { label: f.properties?.libelle ?? 'Emplacement réservé' } }));
  return {
    emplacementReserve: erRaw.length > 0,
    margeRecul: !!reculFeature,
    reculText: reculFeature?.properties?.txt ?? null,
    erLabels: [...new Set(erRaw.map(f => f.properties?.libelle).filter(Boolean))],
    erFeatures,
  };
}

export async function fetchNature(lat, lon) {
  const base = 'https://apicarto.ign.fr/api/nature';
  const geom = encodeURIComponent(JSON.stringify({ type: 'Point', coordinates: [lon, lat] }));
  const count = async path => {
    const j = await getJson(`${base}/${path}?geom=${geom}`);
    return (j.features ?? []).length;
  };
  const [habitat, oiseaux, znieff1, znieff2] = await Promise.all([
    count('natura-habitat'), count('natura-oiseaux'), count('znieff1'), count('znieff2'),
  ]);
  return { natura2000: habitat + oiseaux > 0, znieff: znieff1 + znieff2 > 0 };
}
