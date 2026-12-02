// File d'attente de raccordement du département d'un site (Enedis, projets en développement).
// Données embarquées côté fonction — cf. scripts/refresh-file-attente.mjs.
import { FILE_ATTENTE, FILE_ATTENTE_DATE } from './file-attente-data.mjs';

const OVERSEAS_PREFIX = '97'; // DROM : code département sur 3 caractères

// Code département à partir du code commune INSEE (ex. 14371 → 14, 97411 → 974).
function departmentOf(citycode) {
  const code = String(citycode ?? '');
  return code.startsWith(OVERSEAS_PREFIX) ? code.slice(0, 3) : code.slice(0, 2);
}

export function queuePressure(citycode) {
  const d = FILE_ATTENTE[departmentOf(citycode)];
  return d ? { ...d, date: FILE_ATTENTE_DATE.split('-').reverse().join('/') } : null;
}
