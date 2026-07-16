// Drapeaux de fonctionnalités — passer à true pour activer en production.
export const FEATURES = {
  // Bornes de recharge à proximité (concurrence / marché).
  // Codé et fonctionnel, gardé "en off" pour l'instant : activer quand on le décidera.
  bornes: false,
};

// Vue Italie : incluse dans le build UNIQUEMENT si VITE_ITALY=1 (cf. .env.local,
// non versionné). En production le drapeau est absent : la constante vaut false,
// les branches Italie deviennent du code mort et sont retirées du bundle.
// C'est la seule façon, sans backend, de ne laisser aucune trace publique.
export const ITALY_ENABLED = import.meta.env.VITE_ITALY === '1';
