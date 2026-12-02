// Pays couvert. Chaque pays a ses propres sources et ses propres règles.
export type Country = 'fr' | 'it';

export interface Site {
  lat: number;
  lon: number;
  label: string;
  citycode?: string; // code commune (INSEE en France, ISTAT en Italie)
}

export interface Poste {
  lat: number;
  lon: number;
  dist: number; // mètres
  commune: string;
}

export type VerdictLevel = 'good' | 'mid' | 'far';

export interface Verdict {
  level: VerdictLevel;
  text: string;
}

// ── Couche verdict (diagnostic faisabilité) ────────────────────────────────
// Échelle alignée sur la pratique des études de faisabilité : ok / watch / risk / blocker
export type RiskLevel = 'ok' | 'watch' | 'risk' | 'blocker';

// Étiquettes de conséquence cumulables
export type Consequence = 'financial' | 'delay' | 'feasibility';

export interface Criterion {
  id: string;
  label: string;
  level: RiskLevel;
  detail: string; // constat lisible (ex. "Séisme zone 2 - FAIBLE")
  consequences: Consequence[];
  links?: CriterionLink[]; // documents de référence (ex. règlement du PLU)
  badge?: string; // libellé de verdict propre au critère (ex. « Zone saturée »)
  note?: string; // mention secondaire affichée en petit (sources, réserves)
}

export interface CriterionLink {
  label: string;
  url: string;
}
