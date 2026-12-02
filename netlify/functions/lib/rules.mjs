// Moteur de règles métier — seuils et overrides validés sur études réelles.
// CE FICHIER NE DOIT JAMAIS ÊTRE SERVI AU CLIENT (il vit côté fonction uniquement).

const SUP_MONUMENT = 'AC1';
const SUP_PPR_NATUREL = 'PM1';
const RACC_OK = 50;
const RACC_WATCH = 150;
// Puissance de raccordement en injection d'un site batterie Atlante (BT, bridage statique,
// symétrique au soutirage — cf. convention Enedis de Livarot). Au-delà de 250 kVA → HTA.
const INJECTION_POWER_KVA = 250;
const INJECTION_POWER_MW = INJECTION_POWER_KVA / 1000; // cos φ ≈ 1

// Tout critère qui menace la faisabilité est remonté en "point d'attention".
export function escalateFeasibility(criteria) {
  return criteria.map(c =>
    c.consequences.includes('feasibility') && c.level !== 'blocker'
      ? { ...c, level: 'blocker' }
      : c,
  );
}

export function raccordementCriterion(postes, postesOk = true, enedisServed = true) {
  if (!enedisServed) {
    return { id: 'raccordement', label: 'Raccordement réseau', level: 'watch', detail: 'Commune hors réseau Enedis (régie / ELD locale) — distance non estimable ici. Se rapprocher du gestionnaire de réseau local.', consequences: [] };
  }
  if (!postesOk) {
    return { id: 'raccordement', label: 'Raccordement réseau', level: 'watch', detail: 'Données réseau indisponibles — distance au poste à vérifier manuellement.', consequences: [] };
  }
  if (!postes.length) {
    return { id: 'raccordement', label: 'Raccordement réseau', level: 'risk', detail: 'Aucun poste HTA/BT dans le rayon de recherche.', consequences: ['financial', 'feasibility'] };
  }
  const d = Math.round(postes[0].dist);
  if (d < RACC_OK) {
    return { id: 'raccordement', label: 'Raccordement réseau', level: 'ok', detail: `Poste le plus proche à ${d} m — linéaire court.`, consequences: [] };
  }
  if (d <= RACC_WATCH) {
    return { id: 'raccordement', label: 'Raccordement réseau', level: 'watch', detail: `Poste le plus proche à ${d} m — linéaire modéré.`, consequences: ['financial'] };
  }
  return { id: 'raccordement', label: 'Raccordement réseau', level: 'risk', detail: `Poste le plus proche à ${d} m — linéaire important.`, consequences: ['financial'] };
}

// Réinjection batterie : réserve EnR (S3REnR) des postes sources proches.
// Cette réserve est un quota pour les projets de PRODUCTION EnR, pas la capacité
// physique du poste : une batterie n'y est pas imputée. Une réserve épuisée n'interdit
// donc pas le raccordement d'un stockage (cas réel : devis Enedis obtenu à Livarot,
// réserve 1,9 MW saturée). Le critère reste un signal : jamais au-dessus de "watch".
const fmtMw = (mw) => `${mw.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} MW`;
const fmtKm = (km) => `${km.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km`;

// Capareseau note parfois « Sans Objet » au lieu de laisser le champ vide.
const hasWorks = (tvx) => !!tvx && !/^(sans objet|so|-)$/i.test(tvx.trim());

function reserveText(p) {
  const total = p.cr != null ? `Réserve EnR (S3REnR) : ${fmtMw(p.cr)}, dont ` : 'Réserve EnR (S3REnR) : ';
  const fill = p.tx ? ` (remplissage ${p.tx})` : '';
  return `${total}${fmtMw(p.dispo)} encore disponible${p.dispo > 1 ? 's' : ''}${fill}.`;
}

export function injectionCriterion(postesSources) {
  const base = { id: 'injection', label: `Réinjection batterie (${INJECTION_POWER_KVA} kVA)` };
  const nearest = postesSources[0];
  if (!nearest || nearest.dispo == null) {
    return { ...base, level: 'watch', detail: 'Réserve d\'injection non publiée pour ce secteur — à vérifier auprès du gestionnaire de réseau.', consequences: [] };
  }

  const isEnough = nearest.dispo >= INJECTION_POWER_MW;
  const others = postesSources.slice(1)
    .filter(p => p.dispo != null)
    .map(p => `${p.n} (${fmtKm(p.km)}, ${fmtMw(p.dispo)} dispo.)`)
    .join(', ');
  const parts = [
    `Poste source le plus proche : ${nearest.n} (${fmtKm(nearest.km)}). ${reserveText(nearest)}`,
    isEnough
      ? `Suffisant pour ${INJECTION_POWER_KVA} kVA.`
      : `${nearest.dispo <= 0 ? 'Réserve épuisée' : `Réserve insuffisante pour ${INJECTION_POWER_KVA} kVA`} : c'est un quota pour la production EnR, qui n'interdit pas le raccordement d'une batterie, mais Enedis peut imposer une limitation d'injection, des travaux ou un délai.`,
    others ? `Autres postes proches : ${others}.` : '',
    !isEnough && hasWorks(nearest.tvx) ? `Travaux prévus : ${nearest.tvx}.` : '',
    nearest.qp != null ? `Quote-part S3REnR : ${nearest.qp.toLocaleString('fr-FR')} k€/MW pour la production EnR — non facturée pour le stockage (constaté sur un devis Enedis).` : '',
    `À confirmer par la demande de raccordement. Source : Capareseau (RTE), données du ${nearest.u}.`,
  ];
  const detail = parts.filter(Boolean).join(' ');

  return isEnough
    ? { ...base, level: 'ok', detail, consequences: [] }
    : { ...base, level: 'watch', detail, consequences: ['delay'] };
}

export function reseauxCriterion() {
  return { id: 'reseaux', label: 'Réseaux enterrés', level: 'watch', detail: 'Géodétection à prévoir avant travaux — open data et retours DT/DICT indicatifs seulement.', consequences: ['financial'] };
}

export function riskCriteria(r) {
  const out = [];

  if (r.seismeZone != null) {
    const z = r.seismeZone;
    out.push({ id: 'seisme', label: 'Séisme', level: z <= 2 ? 'ok' : z === 3 ? 'watch' : 'risk', detail: `Zone de sismicité ${z}/5.`, consequences: z >= 3 ? ['financial'] : [] });
  }

  if (r.argilesExposition != null) {
    const e = r.argilesExposition;
    const detail =
      e <= 1 ? 'Exposition 1/3 (faible).'
      : e === 2 ? 'Exposition 2/3 (moyenne) — dalles poste/BESS : fondations à adapter, étude de sol recommandée.'
      : 'Exposition 3/3 (forte) — dalles poste/BESS (5×5 m) : fondations spéciales + étude géotechnique G2 à prévoir.';
    out.push({ id: 'argiles', label: 'Retrait-gonflement argiles', level: e <= 1 ? 'ok' : e === 2 ? 'watch' : 'risk', detail, consequences: e >= 2 ? ['financial'] : [] });
  }

  if (r.radonClasse != null) {
    out.push({ id: 'radon', label: 'Radon', level: 'ok', detail: `Potentiel ${r.radonClasse}/3 — sans objet (pas de local occupé).`, consequences: [] });
  }

  out.push({
    id: 'mvt', label: 'Mouvement de terrain', level: r.mvtCount > 0 ? 'watch' : 'ok',
    detail: r.mvtCount > 0 ? `${r.mvtCount} mouvement(s) recensé(s) dans 500 m.` : 'Aucun mouvement recensé dans 500 m.',
    consequences: r.mvtCount > 0 ? ['financial'] : [],
  });

  out.push({
    id: 'cavites', label: 'Cavités souterraines', level: r.cavitesCount > 0 ? 'watch' : 'ok',
    detail: r.cavitesCount > 0 ? `${r.cavitesCount} cavité(s) recensée(s) dans 500 m.` : 'Aucune cavité recensée dans 500 m.',
    consequences: r.cavitesCount > 0 ? ['financial'] : [],
  });

  const n = r.pollutionSites.length;
  out.push({
    id: 'pollution', label: 'Pollution des sols', level: n === 0 ? 'ok' : n <= 2 ? 'risk' : 'blocker',
    detail: n === 0
      ? 'Aucun ancien site industriel dans 500 m.'
      : `${n} ancien(s) site(s) industriel(s) dans 500 m (ex. ${r.pollutionSites[0]}) — diagnostic de sol (G1/ESA) à prévoir, risque de surcoût et de délai de dépollution.`,
    consequences: n > 0 ? ['financial', 'delay'] : [],
  });

  out.push({
    id: 'icpe', label: 'Installations classées (ICPE)', level: r.icpeSeveso ? 'risk' : r.icpeCount > 0 ? 'watch' : 'ok',
    detail: r.icpeSeveso
      ? `Établissement SEVESO dans 500 m${r.icpeNames[0] ? ` (${r.icpeNames[0]})` : ''} — périmètre / PPRT à vérifier.`
      : r.icpeCount > 0
        ? `${r.icpeCount} ICPE dans 500 m${r.icpeNames[0] ? ` (ex. ${r.icpeNames[0]})` : ''} — voisinage industriel à prendre en compte.`
        : 'Aucune ICPE dans 500 m.',
    consequences: r.icpeSeveso ? ['feasibility'] : [],
  });

  const nappe = r.remonteeNappeStatut;
  if (nappe) {
    const existant = /existant/i.test(nappe);
    out.push({
      id: 'nappe', label: 'Remontée de nappe', level: existant ? 'watch' : 'ok',
      detail: existant
        ? 'Site en zone de remontée de nappe — fond de fouille / cuvelage des massifs à étudier (étude hydrogéologique en phase aval).'
        : `Statut « ${nappe} » à l'adresse.`,
      consequences: existant ? ['financial'] : [],
    });
  }

  return out;
}

// Liens publics vers le document d'urbanisme (Géoportail de l'Urbanisme).
const GPU_DOC_URL = 'https://www.geoportail-urbanisme.gouv.fr/document/by-id/';
const GPU_FILES_URL = 'https://data.geopf.fr/annexes/gpu/documents/';

function pluLinks(urb) {
  if (!urb.gpuDocId) return [];
  const id = encodeURIComponent(urb.gpuDocId);
  const links = [];
  if (urb.gpuPartition && urb.reglementFile) {
    const file = `${encodeURIComponent(urb.gpuPartition)}/${id}/${encodeURIComponent(urb.reglementFile)}`;
    links.push({ label: 'Règlement (PDF)', url: GPU_FILES_URL + file });
  }
  links.push({ label: "Document sur le Géoportail de l'Urbanisme", url: GPU_DOC_URL + id });
  return links;
}

export function urbanismeCriteria(urb, risks) {
  const out = [];
  const t = (urb.pluType ?? '').toUpperCase();
  if (urb.pluZone) {
    // Exemption équipements d'intérêt collectif : N/A ≠ NO-GO automatique.
    const isNA = t === 'A' || t === 'N';
    const level = t === 'U' ? 'ok' : t.startsWith('AU') ? 'watch' : isNA ? 'risk' : 'watch';
    const art = t === 'A' ? 'A2' : 'N2';
    const ref = urb.reglementFile ? ` (${urb.reglementFile}, art. ${art})` : ` (art. ${art})`;
    const detail = isNA
      ? `Zone ${urb.pluZone} (non constructible a priori). Les équipements d'intérêt collectif / réseaux publics y sont quasi systématiquement admis sous condition — à confirmer dans le règlement${ref}.`
      : `Zone ${urb.pluZone}${urb.pluLabel ? ` — ${urb.pluLabel}` : ''}.`;
    out.push({ id: 'plu', label: 'Zonage PLU', level, detail, consequences: isNA ? ['feasibility'] : [], links: pluLinks(urb) });
  } else {
    out.push({ id: 'plu', label: 'Zonage PLU', level: 'watch', detail: 'Aucun document d\'urbanisme numérisé au point — à vérifier en mairie.', consequences: [] });
  }

  const monument = urb.supTypes.includes(SUP_MONUMENT);
  out.push({
    id: 'monument', label: 'Monument historique', level: monument ? 'watch' : 'ok',
    detail: monument ? 'Site dans un périmètre de protection ABF — avis requis.' : 'Hors périmètre de protection des monuments historiques.',
    consequences: monument ? ['delay'] : [],
  });

  const pprNaturel = urb.supTypes.includes(SUP_PPR_NATUREL);
  const histo = [];
  if (risks && risks.aziCount > 0) histo.push('zone inondable à proximité (atlas)');
  if (risks && risks.catnatInondationCount > 0) histo.push(`${risks.catnatInondationCount} arrêté(s) CATNAT inondation sur la commune`);
  const ctx = histo.length ? ` Contexte : ${histo.join(', ')}.` : '';
  out.push({
    id: 'inondation', label: 'Inondation', level: pprNaturel ? 'risk' : 'ok',
    detail: (pprNaturel ? 'Site dans un PPR naturel — nature et zonage à confirmer.' : 'Site hors zone inondable réglementée (PPR).') + ctx,
    consequences: pprNaturel ? ['feasibility'] : [],
  });

  return out;
}

export function prescriptionCriterion(p) {
  if (!p.emplacementReserve && !p.margeRecul) {
    return { id: 'prescriptions', label: 'Emplacement réservé / recul', level: 'ok', detail: 'Aucun emplacement réservé ni marge de recul à proximité.', consequences: [] };
  }
  const reculVal = p.reculText && /\d/.test(p.reculText) ? ` de ${p.reculText}` : '';
  if (p.emplacementReserve) {
    const list = p.erLabels.length ? ` (${p.erLabels.slice(0, 3).join(', ')})` : '';
    const reculNote = p.margeRecul
      ? ` La marge de recul${reculVal} vise les bâtiments, pas l'IRVE (exemption équipements d'intérêt collectif, L111-7 CU).`
      : '';
    return {
      id: 'prescriptions', label: 'Emplacement réservé / recul', level: 'risk',
      detail: `Emplacement réservé à proximité${list} — vérifier que l'implantation n'empiète pas sur l'emprise réservée (ex. élargissement voirie).${reculNote}`,
      consequences: ['feasibility'],
    };
  }
  return {
    id: 'prescriptions', label: 'Emplacement réservé / recul', level: 'watch',
    detail: `Marge de recul${reculVal} le long de la voie — vise les bâtiments ; les IRVE / équipements d'intérêt collectif en sont généralement exemptés (L111-7 CU), a fortiori en zone urbanisée. À confirmer.`,
    consequences: [],
  };
}

export function bornesCriterion(s) {
  if (s.count === 0) {
    return { id: 'bornes', label: 'Bornes de recharge à proximité', level: 'ok', detail: 'Aucune station publique dans 500 m — zone non desservie (opportunité).', consequences: [] };
  }
  const op = s.sampleOperator ? ` (ex. ${s.sampleOperator})` : '';
  const pw = s.maxPowerKW ? `, jusqu'à ${Math.round(s.maxPowerKW)} kW` : '';
  return {
    id: 'bornes', label: 'Bornes de recharge à proximité', level: 'watch',
    detail: `${s.count} station(s) publique(s) dans 500 m${op}${pw}, la plus proche à ${s.nearestM} m — concurrence / cannibalisation à évaluer.`,
    consequences: [],
  };
}

export function natureCriterion(n) {
  if (n.natura2000) {
    return { id: 'nature', label: 'Zones naturelles protégées', level: 'risk', detail: 'Site en zone Natura 2000 — évaluation des incidences requise.', consequences: ['delay', 'feasibility'] };
  }
  if (n.znieff) {
    return { id: 'nature', label: 'Zones naturelles protégées', level: 'watch', detail: 'Site en ZNIEFF — sensibilité écologique à prendre en compte.', consequences: ['delay'] };
  }
  return { id: 'nature', label: 'Zones naturelles protégées', level: 'ok', detail: 'Hors Natura 2000 et ZNIEFF.', consequences: [] };
}
