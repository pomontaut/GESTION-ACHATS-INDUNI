import data from './contratheque.json'

// Contrathèque achat : liste des accords/contrats fournisseurs (Excel « Contrathèque », régénéré par
// script/generer_contratheque.py) + calcul des RAPPELS (échéances, vérifications, dépense sur contrat échu…).
// Le CA 2025 / 2026 n'est jamais lu dans l'Excel : il est calculé d'après les journaux (voir ContrathequeTab).

export interface LigneBfa {
  remarque: string | null
  uniteSeuil: string | null
  seuils: number[]
  uniteTaux: string | null
  taux: number[]
}

export interface ContratFiche {
  id: number
  nom: string
  nfr: number[]
  refContrat: string | null
  acheteur: string | null
  acheteurCode: string | null
  famille: string | null
  format: string | null
  typeAccord: string | null
  paiement: string | null
  reconduction: string | null
  denonciation: string | null
  denonciationTexte: string | null
  debut: string | null
  debutAnnee: number | null
  debutTexte: string | null
  fin: string | null
  finAnnee: number | null
  finTexte: string | null
  bfa: boolean
  remarques: string
  lien: string | null
  logistique: string | null
  noteExploitation: string | null
  aVerifier: boolean
  sansDocument: boolean
  /** Même(s) n° fournisseur qu'un autre contrat : le CA n'est compté que sur ce dernier. */
  partageAvec: string | null
  lignesBfa: LigneBfa[]
}

export const CONTRATHEQUE = (data as { contrats: ContratFiche[] }).contrats
export const CONTRATHEQUE_GENERE = (data as { genere: string }).genere

export type Niveau = 'rouge' | 'orange' | 'jaune' | 'gris'
export type StatutEcheance = 'echu' | 'j30' | 'j90' | 'j180' | 'vigueur' | 'indetermine' | 'inconnu'

export const STATUT_LIB: Record<StatutEcheance, string> = {
  echu: 'Échu',
  j30: 'Échéance ≤ 30 j',
  j90: 'Échéance ≤ 90 j',
  j180: 'Échéance ≤ 180 j',
  vigueur: 'En vigueur',
  indetermine: 'Durée indéterminée',
  inconnu: 'Date de fin inconnue',
}
export const STATUT_STYLE: Record<StatutEcheance, string> = {
  echu: 'bg-red-100 text-red-800',
  j30: 'bg-red-50 text-red-700',
  j90: 'bg-orange-100 text-orange-800',
  j180: 'bg-amber-100 text-amber-800',
  vigueur: 'bg-green-100 text-green-800',
  indetermine: 'bg-slate-100 text-slate-700',
  inconnu: 'bg-slate-100 text-slate-500',
}
export const NIVEAU_STYLE: Record<Niveau, string> = {
  rouge: 'bg-red-100 text-red-800',
  orange: 'bg-orange-100 text-orange-800',
  jaune: 'bg-amber-100 text-amber-800',
  gris: 'bg-slate-100 text-slate-600',
}

const JOUR = 86400000
export const aujourdhui = () => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}
export const parseIso = (s: string | null) => (s ? new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))) : null)
export const joursEntre = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / JOUR)
export const fmtDate = (s: string | null) => (s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : '')

export function statutEcheance(c: ContratFiche, today = aujourdhui()): { statut: StatutEcheance; jours: number | null } {
  const fin = parseIso(c.fin)
  if (!fin) return { statut: c.finTexte || c.reconduction === 'oui' ? 'indetermine' : 'inconnu', jours: null }
  const j = joursEntre(today, fin)
  return { statut: j < 0 ? 'echu' : j <= 30 ? 'j30' : j <= 90 ? 'j90' : j <= 180 ? 'j180' : 'vigueur', jours: j }
}

export interface Rappel {
  contrat: ContratFiche
  niveau: Niveau
  /** Rang d'urgence (petit = urgent), pour le tri. */
  rang: number
  texte: string
}

/** Rappels d'un contrat. `ca26` = CA 2026 (période en cours) du contrat : une dépense sur un contrat échu est signalée. */
export function rappelsDe(c: ContratFiche, ca26: number, horizonJours: number, today = aujourdhui()): Rappel[] {
  const out: Rappel[] = []
  const add = (niveau: Niveau, rang: number, texte: string) => out.push({ contrat: c, niveau, rang, texte })
  const { statut, jours } = statutEcheance(c, today)
  if (statut === 'echu' && jours != null) {
    add('rouge', 0 + 1 / (1 + Math.abs(jours)), `Contrat échu depuis ${-jours} j (${fmtDate(c.fin)})${ca26 > 0 ? ` — dépense 2026 en cours : ${Math.round(ca26).toLocaleString('fr-CH')} CHF` : ''}`)
    if (c.reconduction === 'oui') add('jaune', 30, 'Reconduction automatique indiquée : vérifier la prolongation')
  } else if (jours != null && jours <= horizonJours) {
    add(jours <= 30 ? 'rouge' : jours <= 90 ? 'orange' : 'jaune', 1 + jours / 1000, `Échéance dans ${jours} j (${fmtDate(c.fin)})${c.reconduction === 'oui' ? ' — reconduction automatique : dénoncer avant le délai' : ' — à renouveler ou renégocier'}`)
  }
  const den = parseIso(c.denonciation)
  if (den) {
    const j = joursEntre(today, den)
    if (j >= 0 && j <= horizonJours) add(j <= 30 ? 'rouge' : 'orange', 2 + j / 1000, `Date limite de dénonciation dans ${j} j (${fmtDate(c.denonciation)})`)
  } else if (c.denonciationTexte) {
    add('jaune', 25, `Dénonciation : ${c.denonciationTexte}`)
  }
  if (c.aVerifier) add('orange', 10, 'À vérifier / à confirmer (voir remarques)')
  if (c.sansDocument) add('orange', 11, 'Aucun document contractuel trouvé : retrouver l’accord et le déposer')
  if (statut === 'inconnu') add('jaune', 20, 'Date de fin du contrat non renseignée')
  if (!c.debut && !c.debutAnnee && !c.debutTexte) add('gris', 40, 'Date de début non renseignée')
  if (c.partageAvec) add('gris', 43, `CA compté avec le contrat « ${c.partageAvec} » (même n° fournisseur)`)
  if (c.nfr.length === 0) add('gris', 41, 'Aucun n° fournisseur rattaché : CA non calculable')
  if (c.nfr.length > 0 && ca26 <= 0 && !c.partageAvec && (statut === 'vigueur' || statut === 'j180' || statut === 'j90' || statut === 'j30')) add('gris', 42, 'Contrat en vigueur sans aucune dépense en 2026')
  return out.sort((a, b) => a.rang - b.rang)
}
