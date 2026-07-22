// Indicateurs Géorisques (risques naturels & technologiques) au point / à la commune.
import { timedFetch } from './http.mjs';

const BASE = 'https://www.georisques.gouv.fr/api/v1';
const ll = (lat, lon) => `${lon},${lat}`;

async function getJson(url) {
  const res = await timedFetch(url);
  if (!res.ok) throw new Error(`Géorisques ${res.status}`);
  return res.json();
}

const num = v => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// Statut "remontée de nappe" à l'adresse (endpoint agrégé, isolé et non bloquant).
async function fetchRemonteeNappe(pt) {
  try {
    const r = await getJson(`${BASE}/resultats_rapport_risque?latlon=${pt}&rayon=10`);
    const find = o => {
      if (o && typeof o === 'object') {
        if ('remonteeNappe' in o) return o.remonteeNappe;
        for (const v of Object.values(o)) {
          const f = find(v);
          if (f) return f;
        }
      }
      return null;
    };
    const rn = find(r);
    return (rn?.libelleStatutAdresse ?? rn?.libelleStatutCommune) || null;
  } catch {
    return null;
  }
}

export async function fetchRisks(lat, lon, citycode) {
  const pt = ll(lat, lon);
  const [seisme, argiles, radon, mvt, cavites, azi, catnat, casias, icpe, remonteeNappeStatut] = await Promise.all([
    getJson(`${BASE}/zonage_sismique?latlon=${pt}`),
    getJson(`${BASE}/rga?latlon=${pt}`),
    getJson(`${BASE}/radon?code_insee=${citycode}`),
    getJson(`${BASE}/mvt?latlon=${pt}&rayon=500&page_size=1`),
    getJson(`${BASE}/cavites?latlon=${pt}&rayon=500&page_size=1`),
    getJson(`${BASE}/gaspar/azi?latlon=${pt}&rayon=1000&page_size=1`),
    getJson(`${BASE}/gaspar/catnat?code_insee=${citycode}&page_size=50`),
    getJson(`${BASE}/ssp/casias?latlon=${pt}&rayon=500&page_size=20`),
    getJson(`${BASE}/installations_classees?latlon=${pt}&rayon=500&page_size=20`),
    fetchRemonteeNappe(pt),
  ]);

  const icpeData = icpe.data ?? [];
  const isSeveso = s => /seveso/i.test(String(s)) && !/non[-\s]?seveso/i.test(String(s));
  const seismeRow = (seisme.data ?? []).find(d => d.code_insee === citycode) ?? seisme.data?.[0];
  const catnatInondation = (catnat.data ?? []).filter(d => /inondation/i.test(d.libelle_risque_jo ?? '')).length;

  return {
    seismeZone: num(seismeRow?.code_zone),
    argilesExposition: num(argiles?.codeExposition),
    radonClasse: num(radon.data?.[0]?.classe_potentiel),
    mvtCount: num(mvt?.results) ?? 0,
    cavitesCount: num(cavites?.results) ?? 0,
    aziCount: num(azi?.results) ?? 0,
    catnatInondationCount: catnatInondation,
    pollutionSites: (casias.data ?? []).map(d => d.nom_etablissement).filter(Boolean),
    icpeCount: num(icpe?.results) ?? icpeData.length,
    icpeSeveso: icpeData.some(d => isSeveso(d.statutSeveso)),
    icpeNames: icpeData.map(d => d.raisonSociale).filter(Boolean),
    remonteeNappeStatut,
  };
}
