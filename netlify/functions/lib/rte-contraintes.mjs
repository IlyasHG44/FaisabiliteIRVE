// Contrainte résiduelle RTE (horizon 3–5 ans) touchant un poste source, par code de poste.
// Données embarquées côté fonction — cf. scripts/refresh-rte-contraintes.mjs.
import { RTE_CONTRAINTES, RTE_CONTRAINTES_DATE } from './rte-contraintes-data.mjs';

const toFrDate = (iso) => iso.split('-').reverse().join('/');

export const rteDataDate = () => toFrDate(RTE_CONTRAINTES_DATE);

export function rteConstraint(posteCode) {
  const c = posteCode ? RTE_CONTRAINTES[posteCode] : null;
  return c ? { ...c, date: toFrDate(RTE_CONTRAINTES_DATE) } : null;
}
