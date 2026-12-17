import bfa2025 from './bfa2025.json'
import type { ContratFiche, LigneBfa } from './contratheque'

// Estimation du BFA (ristournes / bonus de fin d'année) d'après les PALIERS du contrat et le CA des journaux.
// Règle (hypothèse [H] : le taux du palier atteint s'applique à TOUT le CA, pas seulement à la tranche) ; paliers en CHF
// avec taux en % ou montant fixe en CHF. Laissé VIDE quand le calcul est impossible : bonus au volume (To, m³, litres,
// cartes…), devise EUR, périmètre partiel non mesurable (ex. « produits Comax seulement »), contrat sans n° fournisseur.
// Le CA retenu est le CA TOTAL du fournisseur : les exclusions du contrat (« hors … », consortiums…) ne sont pas déduites,
// l'estimation est donc plutôt HAUTE quand le contrat en prévoit (voir `flags`).

interface Fiche2025 {
  nom: string
  lignes: { lib: string; montant: number | null; devise: string }[]
}
const FICHES_2025 = bfa2025 as Record<string, Fiche2025>

/** BFA effectivement reçu en 2025 (liste du propriétaire) : null = rien de communiqué. `devise` ≠ CHF si en EUR. */
export function bfaRecu2025(idContrat: number): { total: number | null; devise: string; lignes: Fiche2025['lignes'] } {
  const f = FICHES_2025[String(idContrat)]
  if (!f) return { total: null, devise: 'CHF', lignes: [] }
  const vals = f.lignes.filter((l) => l.montant != null)
  return { total: vals.length ? vals.reduce((s, l) => s + (l.montant as number), 0) : null, devise: f.lignes.find((l) => l.devise !== 'CHF')?.devise ?? 'CHF', lignes: f.lignes }
}

export interface EstLigne {
  remarque: string
  calculable: boolean
  /** Raison quand `calculable` est faux. */
  raison?: string
  montant: number | null
  /** Taux appliqué (% ou CHF fixe) et index du palier atteint (-1 = aucun). */
  taux: number | null
  uniteTaux: string | null
  palier: number
  nbPaliers: number
  prochainSeuil: number | null
  manque: number | null
  flags: string[]
}
export interface Estimation {
  lignes: EstLigne[]
  /** Somme des lignes calculables ; null si aucune. */
  total: number | null
}

const RE_EXCL = /(^|[\s;,(])hors\s|exclu|sauf|uniquement/i
const RE_COND = /conditionn|si paiement|règl|regl|payées|payees/i

function estimerLigne(b: LigneBfa, base: number, dejaPct: boolean): EstLigne {
  const rem = b.remarque ?? 'BFA'
  const flags: string[] = []
  if (RE_EXCL.test(rem)) flags.push('exclusions du contrat non déduites du CA')
  if (RE_COND.test(rem)) flags.push('versement sous condition')
  if (/plafond/i.test(rem)) flags.push('plafonds par palier non appliqués')
  const vide = (raison: string): EstLigne => ({ remarque: rem, calculable: false, raison, montant: null, taux: null, uniteTaux: b.uniteTaux, palier: -1, nbPaliers: b.seuils.length, prochainSeuil: null, manque: null, flags })
  if (b.uniteSeuil !== 'CHF') return vide(b.uniteSeuil === 'EUR' ? 'seuils en EUR' : `bonus au volume (${b.uniteSeuil ?? '?'}) : volumes non disponibles`)
  const pct = b.uniteTaux === '%'
  if (!pct && b.uniteTaux !== 'CHF') return vide('unité du taux non reconnue')
  if (pct && dejaPct) return vide('périmètre partiel non mesurable (déjà calculé sur le CA total)')
  let palier = -1
  b.seuils.forEach((s, i) => { if (base >= s && (s > 0 || base > 0)) palier = i })
  const prochain = palier + 1 < b.seuils.length ? b.seuils[palier + 1] : null
  const taux = palier >= 0 ? b.taux[palier] ?? null : 0
  const montant = palier < 0 ? 0 : pct ? (base * (taux ?? 0)) / 100 : taux ?? 0
  return { remarque: rem, calculable: true, montant, taux, uniteTaux: b.uniteTaux, palier, nbPaliers: b.seuils.length, prochainSeuil: prochain, manque: prochain != null ? prochain - base : null, flags }
}

/** Estimation du BFA d'un contrat pour une base de CA (CHF HT). */
export function estimerBfa(c: ContratFiche, base: number | null): Estimation {
  if (base == null) return { lignes: c.lignesBfa.map((b) => ({ remarque: b.remarque ?? 'BFA', calculable: false, raison: 'aucun n° fournisseur : CA inconnu', montant: null, taux: null, uniteTaux: b.uniteTaux, palier: -1, nbPaliers: b.seuils.length, prochainSeuil: null, manque: null, flags: [] })), total: null }
  const lignes: EstLigne[] = []
  let dejaPct = false
  for (const b of c.lignesBfa) {
    const l = estimerLigne(b, base, dejaPct)
    if (l.calculable && b.uniteTaux === '%') dejaPct = true
    lignes.push(l)
  }
  const ok = lignes.filter((l) => l.calculable)
  return { lignes, total: ok.length ? ok.reduce((s, l) => s + (l.montant ?? 0), 0) : null }
}
