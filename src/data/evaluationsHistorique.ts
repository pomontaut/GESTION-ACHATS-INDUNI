export interface EvalRecord {
  nom: string
  type: string
  categorie: string
  secteur: string
  annee: number
  note: number | null
  ca: number | null
  caInduni: number | null
  pctCa?: number | null
  nbEvaluateurs: number | null
  remarques: string
  famille: string
  criteres?: Record<string, number> | null
}

export interface SecteurStat {
  secteur: string
  annee: number
  nbEvaluateurs: number | null
  moyenneMini: number | null
  moyenneMaxi: number | null
  nbInferieur2: number | null
  nbSuperieur35: number | null
  moyenneGlobale: number | null
}

export const ANNEE_MIN = 2017
/** Année en cours : toujours proposée dans les menus d'année des évaluations, même sans donnée (affichage « aucune donnée »). */
export const ANNEE_COURANTE = 2026
/** Ajoute l'année en cours à une liste d'années (ordre conservé : descendant ou ascendant selon la liste). */
export function avecAnneeCourante(annees: number[]): number[] {
  if (annees.includes(ANNEE_COURANTE)) return annees
  const desc = annees.length > 1 && annees[0] > annees[annees.length - 1]
  return desc ? [ANNEE_COURANTE, ...annees] : [...annees, ANNEE_COURANTE]
}

let cache: EvalRecord[] | null = null
let pending: Promise<EvalRecord[]> | null = null

export function loadEvaluationsHistorique(): Promise<EvalRecord[]> {
  if (cache) return Promise.resolve(cache)
  if (!pending) {
    pending = import('./evaluationsHistorique.json').then((mod) => {
      cache = (mod.default as unknown as EvalRecord[]).filter((r) => r.annee >= ANNEE_MIN)
      return cache
    })
  }
  return pending
}

let fullCache: EvalRecord[] | null = null
let fullPending: Promise<EvalRecord[]> | null = null

/** Historique complet, sans le filtre ANNEE_MIN — utilisé par le zoom fournisseur pour
 * ne pas perdre les évaluations antérieures à 2017 (notamment le bucket "Général"). */
export function loadEvaluationsHistoriqueFull(): Promise<EvalRecord[]> {
  if (fullCache) return Promise.resolve(fullCache)
  if (!fullPending) {
    fullPending = import('./evaluationsHistorique.json').then((mod) => {
      fullCache = mod.default as unknown as EvalRecord[]
      return fullCache
    })
  }
  return fullPending
}

let statsCache: SecteurStat[] | null = null
let statsPending: Promise<SecteurStat[]> | null = null

export function loadSecteurStats(): Promise<SecteurStat[]> {
  if (statsCache) return Promise.resolve(statsCache)
  if (!statsPending) {
    statsPending = import('./evaluationsSecteurStats.json').then((mod) => {
      statsCache = mod.default as unknown as SecteurStat[]
      return statsCache
    })
  }
  return statsPending
}

export function findSecteurStat(stats: SecteurStat[], secteur: string, annee: number): SecteurStat | null {
  return stats.find((s) => s.secteur === secteur && s.annee === annee) ?? null
}

export interface BlacklistEntry {
  nom: string
  type: string
  /** Une entrée par commentaire enregistré au fil des années dans le fichier source (ordre
   * chronologique approximatif) — le fichier ne date pas chaque ligne individuellement, donc
   * pas d'année exacte assignée sauf quand le texte la mentionne explicitement. */
  remarques: string[]
}

let blacklistCache: BlacklistEntry[] | null = null
let blacklistPending: Promise<BlacklistEntry[]> | null = null

/** Fournisseurs identifiés "à blacklister" dans le fichier historique Excel 2008-2025
 * (colonne Remarques), à ne plus consulter — cf. src/data/blacklist.json. */
export function loadBlacklist(): Promise<BlacklistEntry[]> {
  if (blacklistCache) return Promise.resolve(blacklistCache)
  if (!blacklistPending) {
    blacklistPending = import('./blacklist.json').then((mod) => {
      blacklistCache = mod.default as unknown as BlacklistEntry[]
      return blacklistCache
    })
  }
  return blacklistPending
}

export function normNom(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[\s\-'.,&()]/g, '')
    .toUpperCase()
}

// Les grilles d'évaluation ne partagent pas toutes le même libellé pour un même critère —
// notamment BAT GE, qui utilise des intitulés courts ("Délais livraison") là où BAT VD/GC/EG
// utilisent une formulation longue ("Respect des délais de livraison convenus") pour désigner
// exactement la même chose. Sans regroupement, "Détail par critère" (mode multi-secteurs et
// mode "Général") affiche ces deux libellés comme deux critères distincts au lieu de les aligner
// sur une même ligne. La table ci-dessous a été construite à partir de la liste exhaustive des
// libellés bruts présents dans evaluationsHistorique.json (recensement par secteur), en ne
// fusionnant que : (a) les 6 équivalences BAT GE ↔ BAT VD/GC signalées explicitement par la
// personne qui utilise l'outil, et (b) des variantes typographiques incontestables du même texte
// (casse, espaces autour de "/", coquilles comme "pévues"/"prévues" ou "yc."/"y.c."), ainsi que
// (c) deux fusions supplémentaires explicitement validées par l'utilisateur après revue du
// graphique "Moyenne par critère" : "Qualité des prestations" -> "Qualité des prestations /
// Compétence", et "Respect des quantités convenues" -> "Respect des quantités prévues".
const CRITERE_LABEL_MAP: Record<string, string> = {
  // Compétence / assistance technique
  'Compétence': 'Compétence / assistance technique',
  'Compétence / Assistance technique': 'Compétence / assistance technique',
  'Compétence/Assistance technique': 'Compétence / assistance technique',
  'Compétence/assistance technique': 'Compétence / assistance technique',

  // Respect des délais de livraison convenus
  'Délais livraison': 'Respect des délais de livraison convenus',

  // Respect de la qualité convenue
  'Qualité convenue': 'Respect de la qualité convenue',

  // Qualité des prestations / Compétence (variante orthographique, et version
  // raccourcie "Qualité des prestations" — fusion validée par l'utilisateur)
  'Qualité des prestations/Compétence': 'Qualité des prestations / Compétence',
  'Qualité des prestations': 'Qualité des prestations / Compétence',

  // Rapport qualité/prix
  'Qualité/Prix': 'Rapport qualité/prix',
  'Rapport Qualité/Prix': 'Rapport qualité/prix',
  'Rapport qualité / Prix': 'Rapport qualité/prix',
  'Rapport qualité / prix': 'Rapport qualité/prix',

  // Respect des quantités prévues (et "convenues" — fusion validée par l'utilisateur,
  // initialement laissées distinctes faute de confirmation qu'il s'agissait du même critère)
  'Quantités': 'Respect des quantités prévues',
  'Respect des quantités pévues': 'Respect des quantités prévues',
  'Respect des quantités convenues': 'Respect des quantités prévues',

  // Souplesse et façon de traiter nos réclamations
  'Réclamations': 'Souplesse et façon de traiter nos réclamations',
  'Souplesse et façon de traiter os réclamations': 'Souplesse et façon de traiter nos réclamations',

  // Gestion des litiges (y.c. levée de réserves) — variantes orthographiques
  'Gestion des litiges (y c. levée de réserves)': 'Gestion des litiges (y.c. levée de réserves)',
  'Gestion des litiges (yc. levée de réserves)': 'Gestion des litiges (y.c. levée de réserves)',
  'Gestion des litiges (yc levée des réserves)': 'Gestion des litiges (y.c. levée de réserves)',
  'Gestion des litiges (yc. levée des réserves)': 'Gestion des litiges (y.c. levée de réserves)',

  // Maîtrise du BIM (variante orthographique)
  'Maitrise du BIM': 'Maîtrise du BIM',

  // Suivi administratif et facturation (variantes orthographiques)
  'Suivi administratif / Facturation': 'Suivi administratif et facturation',
  'Suivi administratif / facturation': 'Suivi administratif et facturation',
}

export function canonicalCritereLabel(label: string): string {
  return CRITERE_LABEL_MAP[label] ?? label
}

/** Ramène un dictionnaire de critères aux libellés canoniques ci-dessus, pour que les mêmes
 * critères de secteurs différents (BAT GE vs BAT VD/GC/EG) s'alignent sur une même ligne dans
 * les comparatifs multi-secteurs et dans la moyenne "Général". */
export function canonicalizeCriteres(criteres: Record<string, number> | null | undefined): Record<string, number> {
  if (!criteres) return {}
  const out: Record<string, number> = {}
  for (const [label, value] of Object.entries(criteres)) {
    const canon = canonicalCritereLabel(label)
    // Si un même enregistrement contenait déjà deux variantes du même critère (ne devrait pas
    // arriver en pratique), on moyenne plutôt que d'en écraser une silencieusement.
    out[canon] = out[canon] != null ? Math.round(((out[canon] + value) / 2) * 100) / 100 : value
  }
  return out
}

export function findBlacklistEntry(blacklist: BlacklistEntry[], nom: string): BlacklistEntry | null {
  const n = normNom(nom)
  return blacklist.find((b) => normNom(b.nom) === n) ?? null
}

export const SECTEURS = ['GC', 'BAT GE', 'BAT VD', 'EG GE/VD', 'EG VS', 'Général'] as const

function avg(values: number[]): number | null {
  if (values.length === 0) return null
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0)
}

export interface SecteurKpis {
  annee: number
  secteur: string
  fournisseursEvalues: number
  moyenneGlobale: number | null
  moyennePrecedente: number | null
  evolution: number | null
  perimetreEvalue: number | null
  top10Montant: number | null
  top10PctPerimetre: number | null
  top10: EvalRecord[]
  excellents: number
  faibles: number
  tresFaibles: number
  uneEvaluation: number
  nonEvaluesAnneePrecedente: number
  jamaisEvaluesAvant: number
  fournisseursCommuns: number
  moyenneIsoPerimetre: number | null
  moyenneIsoPerimetrePrecedente: number | null
  evolutionIsoPerimetre: number | null
  moyenneNbEvaluateurs: number | null
  /** Périmètre CA de tous les fournisseurs présents dans les sources pour ce secteur/année
   * (candidats à évaluer), qu'ils aient reçu une note ou non — sert de référence pour la
   * couverture, à ne pas confondre avec perimetreEvalue (CA des seuls fournisseurs notés). */
  perimetrePotentiel: number | null
  perimetreCouverturePct: number | null
  fournisseursCandidats: number
  fournisseursCouverturePct: number | null
}

export function computeKpis(all: EvalRecord[], secteur: string, annee: number): SecteurKpis {
  const bySecteur = all.filter((r) => r.secteur === secteur)
  const current = bySecteur.filter((r) => r.annee === annee && r.note != null)
  const previous = bySecteur.filter((r) => r.annee === annee - 1 && r.note != null)

  const moyenneGlobale = avg(current.map((r) => r.note!))
  const moyennePrecedente = previous.length ? avg(previous.map((r) => r.note!)) : null
  const evolution = moyenneGlobale != null && moyennePrecedente != null ? Math.round((moyenneGlobale - moyennePrecedente) * 100) / 100 : null

  const withCa = current.filter((r) => r.ca != null)
  const perimetreEvalue = withCa.length ? sum(withCa.map((r) => r.ca!)) : null
  const top10 = [...withCa].sort((a, b) => b.ca! - a.ca!).slice(0, 10)
  const top10Montant = top10.length ? sum(top10.map((r) => r.ca!)) : null
  const top10PctPerimetre =
    top10Montant != null && perimetreEvalue ? Math.round((top10Montant / perimetreEvalue) * 1000) / 10 : null

  const currentNoms = new Set(current.map((r) => r.nom))
  const previousNoms = new Set(previous.map((r) => r.nom))
  const communsNoms = [...currentNoms].filter((n) => previousNoms.has(n))
  const historiqueNoms = new Set(bySecteur.filter((r) => r.annee < annee && r.note != null).map((r) => r.nom))

  const moyenneIsoPerimetre = avg(current.filter((r) => communsNoms.includes(r.nom)).map((r) => r.note!))
  const moyenneIsoPerimetrePrecedente = avg(previous.filter((r) => communsNoms.includes(r.nom)).map((r) => r.note!))
  const evolutionIsoPerimetre =
    moyenneIsoPerimetre != null && moyenneIsoPerimetrePrecedente != null
      ? Math.round((moyenneIsoPerimetre - moyenneIsoPerimetrePrecedente) * 100) / 100
      : null

  const nbEval = current.map((r) => r.nbEvaluateurs).filter((n): n is number => n != null)

  // Candidats = tous les fournisseurs présents dans les sources pour ce secteur/année,
  // notés ou non (ex. entreprises listées mais sans réponse reçue) — sert à mesurer la
  // couverture réelle de la campagne d'évaluation par rapport à son périmètre visé.
  const candidats = bySecteur.filter((r) => r.annee === annee)
  const candidatsNoms = new Set(candidats.map((r) => r.nom))
  const withCaCandidats = candidats.filter((r) => r.ca != null)
  const perimetrePotentiel = withCaCandidats.length ? sum(withCaCandidats.map((r) => r.ca!)) : null
  const perimetreCouverturePct =
    perimetrePotentiel && perimetreEvalue != null ? Math.round((perimetreEvalue / perimetrePotentiel) * 1000) / 10 : null
  const fournisseursCouverturePct =
    candidatsNoms.size > 0 ? Math.round((currentNoms.size / candidatsNoms.size) * 1000) / 10 : null

  return {
    annee,
    secteur,
    fournisseursEvalues: currentNoms.size,
    moyenneGlobale,
    moyennePrecedente,
    evolution,
    perimetreEvalue,
    top10Montant,
    top10PctPerimetre,
    top10,
    excellents: current.filter((r) => r.note! >= 3.5).length,
    faibles: current.filter((r) => r.note! < 3).length,
    tresFaibles: current.filter((r) => r.note! < 2).length,
    uneEvaluation: current.filter((r) => r.nbEvaluateurs === 1).length,
    nonEvaluesAnneePrecedente: [...currentNoms].filter((n) => !previousNoms.has(n)).length,
    jamaisEvaluesAvant: [...currentNoms].filter((n) => !historiqueNoms.has(n)).length,
    fournisseursCommuns: communsNoms.length,
    moyenneIsoPerimetre,
    moyenneIsoPerimetrePrecedente,
    evolutionIsoPerimetre,
    moyenneNbEvaluateurs: avg(nbEval),
    perimetrePotentiel,
    perimetreCouverturePct,
    fournisseursCandidats: candidatsNoms.size,
    fournisseursCouverturePct,
  }
}

export interface CritereMoyenne {
  label: string
  moyenne: number
  nbFournisseurs: number
}

export function critereMoyennes(records: EvalRecord[]): CritereMoyenne[] {
  const bucket = new Map<string, number[]>()
  for (const r of records) {
    if (!r.criteres) continue
    for (const [label, note] of Object.entries(canonicalizeCriteres(r.criteres))) {
      if (!bucket.has(label)) bucket.set(label, [])
      bucket.get(label)!.push(note)
    }
  }
  return Array.from(bucket.entries())
    .map(([label, notes]) => ({ label, moyenne: avg(notes)!, nbFournisseurs: notes.length }))
    .sort((a, b) => a.moyenne - b.moyenne)
}

export interface FamilleBreakdown {
  famille: string
  moyenne: number
  count: number
  ca: number | null
}

// Formes canoniques alignées sur normalizeType() (même singulier) pour éviter que
// "Fournisseurs" (via famille) et "Fournisseur" (via type) forment deux barres distinctes.
// "Fournisseur" et "Fournisseur de matériaux" fusionnés sous ce dernier libellé, et
// "Levage / machines" fusionné avec "Location" — demande explicite de l'utilisateur.
const FAMILLE_ALIASES: Record<string, string> = {
  FOURNISSEURS: 'Fournisseur de matériaux',
  'FOURNISSEURS (SANS FACTURATION DIRECTE)': 'Fournisseur de matériaux',
  'SOUS-TRAITANTS': 'Sous-traitant',
  MANDATAIRES: 'Mandataire',
  MARCHANDS: 'Marchand',
  TRANSPORTEURS: 'Transporteur',
  INTERIMAIRES: 'Intérimaire',
  'LEVAGE / MACHINES /LOCATION': 'Location',
  'LEVAGE / MACHINES': 'Location',
  'TRAITEMENT DECHETS': 'Traitement déchets',
}

/** Le champ "famille" mélange des catégories réelles (FOURNISSEURS, SOUS-TRAITANTS...),
 * des codes CFC de prestation (import EG GE/VD, EG VS — ex. "CFC 27 – ...") et des cases
 * vides selon la source. On unifie les variantes connues et on retombe sur le type
 * (normalisé) pour tout le reste, plutôt que de laisser des dizaines de codes CFC ou
 * une grosse case vide polluer le graphique "Moyenne par famille". */
function normalizeFamille(famille: string, type: string): string {
  const key = famille.trim().toUpperCase()
  if (FAMILLE_ALIASES[key]) return FAMILLE_ALIASES[key]
  if (key === '' || key.startsWith('CFC')) {
    const t = normalizeType(type)
    return t === 'Fournisseur' ? 'Fournisseur de matériaux' : t
  }
  return famille.trim()
}

export function familleBreakdown(records: EvalRecord[]): FamilleBreakdown[] {
  const bucket = new Map<string, EvalRecord[]>()
  for (const r of records) {
    const key = normalizeFamille(r.famille ?? '', r.type ?? '') || 'Non catégorisé'
    if (!bucket.has(key)) bucket.set(key, [])
    bucket.get(key)!.push(r)
  }
  return Array.from(bucket.entries())
    .map(([famille, recs]) => {
      const notes = recs.filter((r) => r.note != null).map((r) => r.note!)
      const withCa = recs.filter((r) => r.ca != null)
      return {
        famille,
        moyenne: avg(notes) ?? 0,
        count: recs.length,
        ca: withCa.length ? sum(withCa.map((r) => r.ca!)) : null,
      }
    })
    .filter((f) => f.count > 0)
    .sort((a, b) => a.moyenne - b.moyenne)
}

export interface SecteurComparison {
  a: SecteurKpis
  b: SecteurKpis
  fournisseursCommuns: string[]
  moyenneCommuneA: number | null
  moyenneCommuneB: number | null
  ecartsMax: { nom: string; noteA: number; noteB: number; ecart: number }[]
}

export function compareSecteurs(all: EvalRecord[], secteurA: string, secteurB: string, annee: number): SecteurComparison {
  return compareCells(all, { secteur: secteurA, annee }, { secteur: secteurB, annee })
}

/** Généralisation de compareSecteurs : compare deux couples (secteur, année) quelconques —
 * deux secteurs la même année, ou le même secteur sur deux années différentes. */
export function compareCells(
  all: EvalRecord[],
  cellA: { secteur: string; annee: number },
  cellB: { secteur: string; annee: number },
): SecteurComparison {
  const kpisA = computeKpis(all, cellA.secteur, cellA.annee)
  const kpisB = computeKpis(all, cellB.secteur, cellB.annee)

  const currentA = all.filter((r) => r.secteur === cellA.secteur && r.annee === cellA.annee && r.note != null)
  const currentB = all.filter((r) => r.secteur === cellB.secteur && r.annee === cellB.annee && r.note != null)
  const notesA = new Map(currentA.map((r) => [r.nom, r.note!]))
  const notesB = new Map(currentB.map((r) => [r.nom, r.note!]))
  const communs = [...notesA.keys()].filter((n) => notesB.has(n))

  const ecarts = communs
    .map((nom) => ({ nom, noteA: notesA.get(nom)!, noteB: notesB.get(nom)!, ecart: Math.abs(notesA.get(nom)! - notesB.get(nom)!) }))
    .sort((a, b) => b.ecart - a.ecart)
    .slice(0, 10)

  return {
    a: kpisA,
    b: kpisB,
    fournisseursCommuns: communs,
    moyenneCommuneA: communs.length ? avg(communs.map((n) => notesA.get(n)!)) : null,
    moyenneCommuneB: communs.length ? avg(communs.map((n) => notesB.get(n)!)) : null,
    ecartsMax: ecarts,
  }
}

export function anneesDisponibles(all: EvalRecord[], secteur: string): number[] {
  return Array.from(new Set(all.filter((r) => r.secteur === secteur && r.note != null).map((r) => r.annee))).sort(
    (a, b) => b - a,
  )
}

export function trendParAnnee(all: EvalRecord[], secteur: string): { annee: number; moyenne: number }[] {
  const annees = anneesDisponibles(all, secteur).sort((a, b) => a - b)
  return annees
    .map((annee) => {
      const notes = all.filter((r) => r.secteur === secteur && r.annee === annee && r.note != null).map((r) => r.note!)
      const moyenne = avg(notes)
      return moyenne != null ? { annee, moyenne } : null
    })
    .filter((v): v is { annee: number; moyenne: number } => v != null)
}

// ============ Filtres globaux (Vue d'ensemble) ============

export interface GlobalFilters {
  secteurs: string[]
  anneeMin: number
  anneeMax: number
  types: string[]
  noteMin: number
  noteMax: number
  search: string
  cfc: string
}

export function defaultFilters(all: EvalRecord[]): GlobalFilters {
  const annees = all.map((r) => r.annee)
  return {
    secteurs: [],
    anneeMin: annees.length ? Math.min(...annees) : ANNEE_MIN,
    anneeMax: annees.length ? Math.max(...annees) : new Date().getFullYear(),
    types: [],
    noteMin: 0,
    noteMax: 4,
    search: '',
    cfc: '',
  }
}

/** Liste des CFC disponibles (uniquement les imports EG GE/VD / EG VS qui les capturent —
 * ex. "CFC 27 – AMENAGEMENTS INTERIEURS 1" ; les autres secteurs n'en ont pas). */
export function distinctCfc(all: EvalRecord[]): string[] {
  return Array.from(new Set(all.map((r) => r.famille).filter((f) => f && f.toUpperCase().startsWith('CFC')))).sort()
}

/** Les fichiers sources orthographient le type de façon incohérente (casse, pluriel, espaces) :
 * on les regroupe sous un libellé canonique pour un filtre utilisable. */
export function normalizeType(raw: string): string {
  const t = raw.trim()
  const lower = t.toLowerCase()
  if (lower === 'fournisseur' || lower === 'fournisseurs') return 'Fournisseur'
  if (lower === 'sous-traitant' || lower === 'sous-traitants') return 'Sous-traitant'
  if (lower === 'mandataire' || lower === 'mandataires') return 'Mandataire'
  if (lower === 'transporteur' || lower === 'transporteurs') return 'Transporteur'
  if (lower === 'marchand' || lower === 'marchands') return 'Marchand'
  if (lower === 'location') return 'Location'
  if (lower === 'architecte' || lower === 'architectes') return 'Architecte'
  if (lower === 'fournisseur de mat.' || lower === 'fournisseurs matériaux/matériel') return 'Fournisseur de matériaux'
  if (lower === "fourn.main d'œuvre" || lower === "fournisseur main d'œuvre" || lower === 'fourniss. personnel')
    return "Fournisseur main d'œuvre"
  return t
}

export function applyFilters(all: EvalRecord[], f: GlobalFilters): EvalRecord[] {
  const q = f.search.trim().toLowerCase()
  const cfc = f.cfc.trim().toLowerCase()
  return all.filter((r) => {
    if (r.note == null) return false
    if (f.secteurs.length > 0 && !f.secteurs.includes(r.secteur)) return false
    if (r.annee < f.anneeMin || r.annee > f.anneeMax) return false
    if (f.types.length > 0 && !f.types.includes(normalizeType(r.type))) return false
    if (r.note < f.noteMin || r.note > f.noteMax) return false
    if (q && !r.nom.toLowerCase().includes(q)) return false
    if (cfc && !(r.famille ?? '').toLowerCase().includes(cfc)) return false
    return true
  })
}

export function distinctTypes(all: EvalRecord[]): string[] {
  return Array.from(new Set(all.map((r) => r.type).filter(Boolean).map(normalizeType))).sort()
}

// ============ Vue d'ensemble : KPIs multi-secteurs ============

export interface GlobalKpis {
  fournisseursEvalues: number
  evaluationsTotal: number
  moyenneGlobale: number | null
  perimetreEvalue: number | null
  secteursCouverts: number
  anneesCouvertes: number
}

export function globalKpis(records: EvalRecord[]): GlobalKpis {
  const notes = records.filter((r) => r.note != null)
  const withCa = notes.filter((r) => r.ca != null)
  return {
    fournisseursEvalues: new Set(notes.map((r) => r.nom)).size,
    evaluationsTotal: notes.length,
    moyenneGlobale: avg(notes.map((r) => r.note!)),
    perimetreEvalue: withCa.length ? sum(withCa.map((r) => r.ca!)) : null,
    secteursCouverts: new Set(notes.map((r) => r.secteur)).size,
    anneesCouvertes: new Set(notes.map((r) => r.annee)).size,
  }
}

export interface SecteurTrendSeries {
  secteur: string
  points: { annee: number; moyenne: number }[]
}

export function multiSecteurTrend(all: EvalRecord[], secteurs: string[]): SecteurTrendSeries[] {
  return secteurs.map((secteur) => ({ secteur, points: trendParAnnee(all, secteur) }))
}

const NOTE_BUCKETS = [
  { bucket: '< 2', min: -Infinity, max: 2 },
  { bucket: '2 – 2,5', min: 2, max: 2.5 },
  { bucket: '2,5 – 3', min: 2.5, max: 3 },
  { bucket: '3 – 3,5', min: 3, max: 3.5 },
  { bucket: '3,5 – 4', min: 3.5, max: 4 },
  { bucket: '≥ 4', min: 4, max: Infinity },
]

export function noteDistribution(records: EvalRecord[]): { bucket: string; count: number }[] {
  const notes = records.filter((r) => r.note != null).map((r) => r.note!)
  return NOTE_BUCKETS.map((b) => ({
    bucket: b.bucket,
    count: notes.filter((n) => n >= b.min && n < b.max).length,
  }))
}

/** Même répartition par tranche de note que `noteDistribution`, mais pondérée par le montant
 * (CA, même convention que `perimetreEvalue`/RiskMatrix) plutôt que par le nombre de fournisseurs
 * — permet de voir si les gros volumes sont plutôt bien ou mal notés. */
export function montantDistribution(records: EvalRecord[]): { bucket: string; count: number }[] {
  const withCa = records.filter((r) => r.note != null && r.ca != null)
  return NOTE_BUCKETS.map((b) => ({
    bucket: b.bucket,
    count: Math.round(withCa.filter((r) => r.note! >= b.min && r.note! < b.max).reduce((sum, r) => sum + r.ca!, 0)),
  }))
}

// ============ Zoom fournisseur ============

export interface SupplierSummary {
  nom: string
  secteurs: string[]
  dernierNote: number | null
  dernierAnnee: number | null
  nbEvaluations: number
}

export function listSuppliers(all: EvalRecord[]): SupplierSummary[] {
  const bucket = new Map<string, EvalRecord[]>()
  for (const r of all) {
    if (r.note == null) continue
    if (!bucket.has(r.nom)) bucket.set(r.nom, [])
    bucket.get(r.nom)!.push(r)
  }
  return Array.from(bucket.entries())
    .map(([nom, recs]) => {
      const sorted = [...recs].sort((a, b) => b.annee - a.annee)
      return {
        nom,
        secteurs: Array.from(new Set(recs.map((r) => r.secteur))),
        dernierNote: sorted[0]?.note ?? null,
        dernierAnnee: sorted[0]?.annee ?? null,
        nbEvaluations: recs.length,
      }
    })
    .sort((a, b) => a.nom.localeCompare(b.nom))
}

export function supplierHistory(all: EvalRecord[], nom: string): EvalRecord[] {
  return all
    .filter((r) => r.nom === nom && r.note != null)
    .sort((a, b) => b.annee - a.annee || a.secteur.localeCompare(b.secteur))
}

/** Comme supplierHistory, mais par nom normalisé — les entrées blacklist proviennent d'un
 * fichier distinct où l'orthographe peut varier légèrement (ex. "BUSCHINI S.A." vs "BUSCHINI SA"
 * dans l'historique d'évaluations). */
export function supplierHistoryFuzzy(all: EvalRecord[], nom: string): EvalRecord[] {
  const n = normNom(nom)
  return all
    .filter((r) => normNom(r.nom) === n && r.note != null)
    .sort((a, b) => b.annee - a.annee || a.secteur.localeCompare(b.secteur))
}

/** Type + familles/CFC observés dans l'historique pour un fournisseur (par nom normalisé) —
 * sert à filtrer la liste blacklist "par nature de fournisseur". */
export function supplierClassifications(all: EvalRecord[], nom: string): { types: string[]; cfc: string[]; secteurs: string[] } {
  const n = normNom(nom)
  const recs = all.filter((r) => normNom(r.nom) === n)
  const types = Array.from(new Set(recs.map((r) => normalizeType(r.type)).filter(Boolean)))
  const cfc = Array.from(new Set(recs.map((r) => r.famille).filter((f) => f && f.toUpperCase().startsWith('CFC'))))
  const secteurs = Array.from(new Set(recs.map((r) => r.secteur).filter((x) => x && x !== 'Général')))
  return { types, cfc, secteurs }
}
