import { useMemo, useState } from 'react'
import type { EvaluationFormulaire } from '../types'
import { LIBELLES_MOIS } from '../data/invitationsEvaluation'
import { dateFichier, exportXlsx } from '../lib/exportExcel'

// Synthèse des évaluations envoyées par lien (année comptabilisée choisie) : indicateurs, synthèse mensuelle,
// meilleures / moins bonnes notations par chantier, et cumul tous chantiers de l'année. Notes sur 4.

const SEUIL_BAS = 3
const SEUIL_HAUT = 3.5
const nf = (v: number | null) => (v == null ? '—' : v.toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const fmt = (v: number) => Math.round(v).toLocaleString('fr-CH')
const norm = (s: string) => s.trim().toLowerCase()
const moy = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null)
const couleur = (n: number | null) => (n == null ? '' : n < SEUIL_BAS ? 'text-orange-600' : n >= SEUIL_HAUT ? 'text-green-700' : 'text-slate-700')
const cleFourn = (e: EvaluationFormulaire) => (e.fournisseurId != null ? `n${e.fournisseurId}` : norm(e.fournisseurNom))
const cleChantier = (e: EvaluationFormulaire) => e.numeroChantier || norm(e.nomChantier)

interface Ligne {
  cle: string
  nom: string
  sous?: string
  note: number
  nb: number
  chantiers: number
}

/** Moyenne par fournisseur (sur les évaluations données). */
function parFournisseur(evs: EvaluationFormulaire[]): Ligne[] {
  const m = new Map<string, { nom: string; notes: number[]; ch: Set<string> }>()
  for (const e of evs) {
    if (e.moyenne == null) continue
    const k = cleFourn(e)
    const x = m.get(k) ?? { nom: e.fournisseurNom, notes: [], ch: new Set<string>() }
    x.notes.push(e.moyenne)
    x.ch.add(cleChantier(e))
    m.set(k, x)
  }
  return [...m.entries()].map(([cle, x]) => ({ cle, nom: x.nom, note: moy(x.notes)!, nb: x.notes.length, chantiers: x.ch.size }))
}
const meilleurs = (l: Ligne[], n = 5) => [...l].sort((a, b) => b.note - a.note || b.nb - a.nb).slice(0, n)
const moinsBons = (l: Ligne[], n = 5) => [...l].sort((a, b) => a.note - b.note || b.nb - a.nb).slice(0, n)

function Classement({ titre, lignes, bon }: { titre: string; lignes: Ligne[]; bon: boolean }) {
  return (
    <div>
      <div className={`text-xs uppercase mb-1 ${bon ? 'text-green-700' : 'text-orange-600'}`}>{titre}</div>
      {lignes.length === 0 ? (
        <p className="text-sm text-slate-400">Aucune évaluation.</p>
      ) : (
        <table className="w-full text-sm">
          <tbody>
            {lignes.map((l) => (
              <tr key={l.cle} className="border-b border-slate-100">
                <td className="py-1 pr-2">{l.nom}</td>
                <td className="py-1 pr-2 text-right text-xs text-slate-400 whitespace-nowrap">{l.nb} éval.{l.chantiers > 1 ? ` · ${l.chantiers} chantiers` : ''}</td>
                <td className={`py-1 text-right font-semibold tabular-nums ${couleur(l.note)}`}>{nf(l.note)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

export default function SyntheseEnvoiEvaluations({ evaluations, annee, depenseEvaluee, nbEnvois, nbTermines, entite }: {
  /** Entité (ex. « BAT GE ») : tableaux limités aux évaluations de cette entité. */
  entite?: string
  evaluations: EvaluationFormulaire[]
  annee: number
  depenseEvaluee: number
  nbEnvois: number
  nbTermines: number
}) {
  const evs = evaluations
  const notees = useMemo(() => evs.filter((e) => e.moyenne != null), [evs])

  // ---- Indicateurs de l'année ---------------------------------------------------------------------------------
  const kpi = useMemo(() => {
    const notes = notees.map((e) => e.moyenne as number)
    return {
      nb: evs.length,
      fournisseurs: new Set(evs.map(cleFourn)).size,
      chantiers: new Set(evs.map(cleChantier)).size,
      evaluateurs: new Set(evs.map((e) => norm(e.evaluateur)).filter(Boolean)).size,
      note: moy(notes),
      bas: notes.filter((n) => n < SEUIL_BAS).length,
      haut: notes.filter((n) => n >= SEUIL_HAUT).length,
      min: notes.length ? Math.min(...notes) : null,
      max: notes.length ? Math.max(...notes) : null,
    }
  }, [evs, notees])

  // ---- Synthèse mensuelle (mois de saisie de l'évaluation) ---------------------------------------------------
  const mois = useMemo(() => {
    const m = new Map<number, EvaluationFormulaire[]>()
    for (const e of evs) {
      const mm = new Date(e.createdAt).getMonth()
      m.set(mm, [...(m.get(mm) ?? []), e])
    }
    return [...m.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([mm, l]) => {
        const notes = l.filter((e) => e.moyenne != null).map((e) => e.moyenne as number)
        return {
          mm,
          nb: l.length,
          chantiers: new Set(l.map(cleChantier)).size,
          fournisseurs: new Set(l.map(cleFourn)).size,
          note: moy(notes),
          min: notes.length ? Math.min(...notes) : null,
          max: notes.length ? Math.max(...notes) : null,
          bas: notes.filter((n) => n < SEUIL_BAS).length,
          haut: notes.filter((n) => n >= SEUIL_HAUT).length,
          liste: l,
        }
      })
  }, [evs])

  // ---- Par chantier (filtrable par mois) ---------------------------------------------------------------------
  const [moisSel, setMoisSel] = useState<string>('')
  const evsPeriode = useMemo(() => (moisSel === '' ? evs : evs.filter((e) => new Date(e.createdAt).getMonth() === Number(moisSel))), [evs, moisSel])
  const chantiers = useMemo(() => {
    const m = new Map<string, { nom: string; l: EvaluationFormulaire[] }>()
    for (const e of evsPeriode) {
      const k = cleChantier(e)
      const x = m.get(k) ?? { nom: `${e.numeroChantier ? e.numeroChantier + ' — ' : ''}${e.nomChantier}`, l: [] }
      x.l.push(e)
      m.set(k, x)
    }
    return [...m.entries()]
      .map(([cle, x]) => ({ cle, nom: x.nom, nb: x.l.length, note: moy(x.l.filter((e) => e.moyenne != null).map((e) => e.moyenne as number)), l: x.l }))
      .sort((a, b) => a.nom.localeCompare(b.nom))
  }, [evsPeriode])
  const [chSel, setChSel] = useState<string>('')
  const chCourant = chantiers.find((c) => c.cle === chSel) ?? chantiers[0]
  const lignesChantier = useMemo(() => (chCourant ? parFournisseur(chCourant.l) : []), [chCourant])

  // ---- Cumul tous chantiers de l'année -----------------------------------------------------------------------
  const cumul = useMemo(() => parFournisseur(evs), [evs])

  async function excel() {
    const feuilleMois: (string | number)[][] = [['Mois', 'Chantiers', 'Évaluations', 'Fournisseurs', 'Note moyenne /4', 'Meilleure', 'Moins bonne', `< ${SEUIL_BAS}`, `≥ ${SEUIL_HAUT}`]]
    for (const x of mois) feuilleMois.push([LIBELLES_MOIS[x.mm], x.chantiers, x.nb, x.fournisseurs, x.note == null ? '' : Math.round(x.note * 100) / 100, x.max ?? '', x.min ?? '', x.bas, x.haut])
    const feuilleCh: (string | number)[][] = [['Chantier', 'Fournisseur', 'Évaluations', 'Note moyenne /4']]
    for (const c of chantiers) for (const l of parFournisseur(c.l).sort((a, b) => b.note - a.note)) feuilleCh.push([c.nom, l.nom, l.nb, Math.round(l.note * 100) / 100])
    const feuilleCum: (string | number)[][] = [['Fournisseur', 'Évaluations', 'Chantiers', 'Note moyenne /4']]
    for (const l of [...cumul].sort((a, b) => b.note - a.note)) feuilleCum.push([l.nom, l.nb, l.chantiers, Math.round(l.note * 100) / 100])
    await exportXlsx(`synthese_evaluations_envoyees_${entite ? entite.replace(/\s+/g, '_') + '_' : ''}${annee}_${dateFichier()}`, [
      { nom: 'Mensuel', lignes: feuilleMois },
      { nom: 'Par chantier', lignes: feuilleCh },
      { nom: `Cumul ${annee}`, lignes: feuilleCum },
    ])
  }

  if (evs.length === 0) {
    return (
      <div className="card">
        <h3 className="font-semibold">Synthèse des évaluations {entite ? `${entite} ` : ''}{annee}</h3>
        <p className="text-sm text-slate-400 mt-1">Aucune évaluation reçue par lien pour cette {entite ? 'entité et cette ' : ''}année.</p>
      </div>
    )
  }

  const tuiles = [
    { t: 'Évaluations reçues', v: String(kpi.nb), s: `${nbEnvois} envoi(s) · ${nbTermines} terminé(s)` },
    { t: 'Fournisseurs évalués', v: String(kpi.fournisseurs), s: 'sans doublon' },
    { t: 'Chantiers évalués', v: String(kpi.chantiers), s: `${kpi.evaluateurs} évaluateur(s)` },
    { t: 'Note moyenne', v: nf(kpi.note), s: `sur 4 — min ${nf(kpi.min)} · max ${nf(kpi.max)}`, c: couleur(kpi.note) },
    { t: `Notes < ${SEUIL_BAS}`, v: String(kpi.bas), s: kpi.nb ? `${Math.round((kpi.bas / Math.max(1, notees.length)) * 100)} % des notes` : '', c: kpi.bas ? 'text-orange-600' : '' },
    { t: `Notes ≥ ${SEUIL_HAUT}`, v: String(kpi.haut), s: kpi.nb ? `${Math.round((kpi.haut / Math.max(1, notees.length)) * 100)} % des notes` : '', c: kpi.haut ? 'text-green-700' : '' },
    { t: 'Dépense évaluée (CHF HT)', v: fmt(depenseEvaluee), s: 'fournisseurs évalués, périodes des envois' },
  ]

  return (
    <div className="card space-y-5">
      <div className="flex items-center gap-3 flex-wrap">
        <h3 className="font-semibold">Synthèse des évaluations {entite ? `${entite} ` : ''}{annee}</h3>
        <span className="text-xs text-slate-400">évaluations reçues par lien · notes sur 4</span>
        <button className="ml-auto text-xs border rounded px-2 py-1 hover:bg-slate-50" onClick={excel}>⬇ Excel</button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {tuiles.map((x) => (
          <div key={x.t} className="rounded-lg border border-slate-200 p-3">
            <div className="text-xs uppercase text-slate-500">{x.t}</div>
            <div className={`text-2xl font-semibold tabular-nums ${x.c ?? ''}`}>{x.v}</div>
            <div className="text-[10px] text-slate-400">{x.s}</div>
          </div>
        ))}
      </div>

      <div>
        <div className="text-xs uppercase text-slate-500 mb-1">Synthèse mensuelle (mois de saisie de l’évaluation)</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-3">Mois</th>
                <th className="py-2 pr-3 text-right">Chantiers</th>
                <th className="py-2 pr-3 text-right">Évaluations</th>
                <th className="py-2 pr-3 text-right">Fournisseurs</th>
                <th className="py-2 pr-3 text-right">Note moy.</th>
                <th className="py-2 pr-3 text-right">Meilleure</th>
                <th className="py-2 pr-3 text-right">Moins bonne</th>
                <th className="py-2 pr-3 text-right">&lt; {SEUIL_BAS}</th>
                <th className="py-2 text-right">≥ {SEUIL_HAUT}</th>
              </tr>
            </thead>
            <tbody>
              {mois.map((x) => (
                <tr key={x.mm} className="border-b border-slate-100">
                  <td className="py-1.5 pr-3 capitalize">{LIBELLES_MOIS[x.mm]}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{x.chantiers}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{x.nb}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{x.fournisseurs}</td>
                  <td className={`py-1.5 pr-3 text-right tabular-nums font-medium ${couleur(x.note)}`}>{nf(x.note)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums text-green-700">{nf(x.max)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums text-orange-600">{nf(x.min)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{x.bas}</td>
                  <td className="py-1.5 text-right tabular-nums">{x.haut}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="text-xs uppercase text-slate-500">Meilleures et moins bonnes notations par chantier</div>
          <select className="border rounded px-2 py-1 text-sm" value={moisSel} onChange={(e) => { setMoisSel(e.target.value); setChSel('') }}>
            <option value="">Toute l’année</option>
            {mois.map((x) => (
              <option key={x.mm} value={x.mm}>{LIBELLES_MOIS[x.mm]}</option>
            ))}
          </select>
          <select className="border rounded px-2 py-1 text-sm max-w-xs" value={chCourant?.cle ?? ''} onChange={(e) => setChSel(e.target.value)}>
            {chantiers.map((c) => (
              <option key={c.cle} value={c.cle}>{c.nom} ({c.nb})</option>
            ))}
          </select>
          {chCourant && <span className="text-xs text-slate-500">Note moyenne du chantier : <strong className={couleur(chCourant.note)}>{nf(chCourant.note)}</strong></span>}
        </div>
        <div className="grid md:grid-cols-2 gap-6">
          <Classement titre="Meilleures notations" lignes={meilleurs(lignesChantier)} bon />
          <Classement titre="Moins bonnes notations" lignes={moinsBons(lignesChantier)} bon={false} />
        </div>
      </div>

      <div className="space-y-2">
        <div className="text-xs uppercase text-slate-500">Cumul {annee} — tous chantiers confondus ({cumul.length} fournisseurs, moyenne de toutes leurs évaluations)</div>
        <div className="grid md:grid-cols-2 gap-6">
          <Classement titre="Meilleures notations" lignes={meilleurs(cumul, 10)} bon />
          <Classement titre="Moins bonnes notations" lignes={moinsBons(cumul, 10)} bon={false} />
        </div>
      </div>
    </div>
  )
}
