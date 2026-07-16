import type { Criterion } from '../types';
import type { IdroGeoRaw } from '../api/italy';

// Règles Italie.
//
// Différence majeure avec la France : les indicateurs disponibles sont à l'échelle
// de la COMMUNE, pas au point. On ne peut donc PAS conclure sur le site lui-même —
// d'où deux garde-fous : on ne monte jamais en « point d'attention » sur une
// statistique communale, et chaque détail rappelle la portée de la donnée.

const pct = (v: number | null): string => (v == null ? '—' : `${v.toFixed(2).replace('.', ',')} %`);

// 0 % → conforme · < 5 % → à prendre en compte · ≥ 5 % → à vérifier
function levelFromShare(share: number | null): Criterion['level'] {
  if (share == null) return 'watch';
  if (share <= 0) return 'ok';
  return share < 5 ? 'watch' : 'risk';
}

export function italyRiskCriteria(d: IdroGeoRaw): Criterion[] {
  const out: Criterion[] = [];

  const inond = d.inondP3;
  out.push({
    id: 'inondazione',
    label: 'Inondation (aléa hydraulique)',
    level: levelFromShare(inond),
    detail: inond != null && inond > 0
      ? `${pct(inond)} de la surface communale en aléa fort (P3), ${pct(d.inondP2)} en aléa moyen (P2)${d.popInondP3 ? ` · ${d.popInondP3.toLocaleString('fr-FR')} habitants exposés` : ''}. Donnée à l'échelle de la commune — l'aléa au point exact reste à confirmer.`
      : 'Aucune surface communale recensée en aléa hydraulique fort. Donnée communale — à confirmer au point.',
    consequences: inond != null && inond > 0 ? ['financial'] : [],
  });

  const frane = d.franeP3P4;
  out.push({
    id: 'frane',
    label: 'Glissements de terrain',
    level: levelFromShare(frane),
    detail: frane != null && frane > 0
      ? `${pct(frane)} de la surface communale en aléa élevé à très élevé (P3–P4). Donnée à l'échelle de la commune — l'aléa au point exact reste à confirmer.`
      : 'Aucune surface communale recensée en aléa de glissement élevé. Donnée communale — à confirmer au point.',
    consequences: frane != null && frane > 0 ? ['financial'] : [],
  });

  return out;
}

// Critères « non couverts » : on affiche explicitement ce que l'open data italien
// ne permet pas — c'est une information utile, pas un trou qu'on masque.
export function italyGapCriteria(): Criterion[] {
  return [
    {
      id: 'raccordement',
      label: 'Raccordement réseau',
      level: 'watch',
      detail: 'Les données du réseau de distribution ne sont pas ouvertes en Italie — la distance au poste n\'est pas estimable ici. À vérifier auprès du distributeur local (zones de saturation).',
      consequences: ['delay'],
    },
    {
      id: 'urbanistica',
      label: 'Urbanisme (PRG / PGT)',
      level: 'watch',
      detail: 'Il n\'existe pas de portail national d\'urbanisme en Italie : le plan est communal (PRG / PGT). Zonage, contraintes et servitudes sont à consulter auprès de la commune.',
      consequences: ['delay'],
    },
  ];
}
