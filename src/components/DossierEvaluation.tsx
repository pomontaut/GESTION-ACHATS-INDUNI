import { useEffect, useMemo } from 'react'
import type { EvaluationFormulaire } from '../types'
import { STATUT_LABELS, libMois } from '../data/invitationsEvaluation'
import type { Invitation } from '../data/invitationsEvaluation'
import { SEUIL_COMMENTAIRE_OBLIGATOIRE, criteresPourFamille } from '../data/formulaireEvaluation'
import { dateFichier, exportXlsx } from '../lib/exportExcel'

// Dossier complet d'un envoi d'évaluation (onglet « Envoi et suivi des évaluations ») : pour chaque fournisseur évalué,
// toutes les notes par critère, la moyenne et les remarques saisies par le conducteur. Excel et impression.

const nf = (v: number | null) => (v == null ? '—' : v.toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const couleurNote = (n: number | null) => (n == null ? 'text-slate-400' : n <= SEUIL_COMMENTAIRE_OBLIGATOIRE ? 'text-orange-600' : n >= 3.5 ? 'text-green-700' : 'text-slate-800')
/** Critères notés d'une évaluation : ordre du formulaire de sa famille, puis tout critère enregistré hors liste (jamais de note perdue). */
function criteresNotes(e: EvaluationFormulaire): string[] {
  const ordre = criteresPourFamille(e.famille)
  const saisis = Object.keys(e.criteres).filter((c) => e.criteres[c] != null)
  return [...ordre.filter((c) => saisis.includes(c)), ...saisis.filter((c) => !ordre.includes(c))]
}
const dateHeure = (s: string) => new Date(s).toLocaleString('fr-CH', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export default function DossierEvaluation({ invitation, evaluations, onClose }: { invitation: Invitation; evaluations: EvaluationFormulaire[]; onClose: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])

  const evs = useMemo(() => [...evaluations].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [evaluations])
  const moyennes = evs.filter((e) => e.moyenne != null).map((e) => e.moyenne as number)
  const moyenneGlobale = moyennes.length ? moyennes.reduce((a, b) => a + b, 0) / moyennes.length : null
  const nbRemarques = evs.filter((e) => e.remarques.trim()).length

  async function excel() {
    const resume: (string | number)[][] = [
      ['Chantier', `${invitation.numeroChantier} — ${invitation.nomChantier}`],
      ['Entité', invitation.entite],
      ['Évaluateur', invitation.evaluateur],
      ['Envoyé par', invitation.envoyeParNom],
      ['Période', `${libMois(invitation.periodeDe)} → ${libMois(invitation.periodeA)}`],
      ['Année comptabilisée', invitation.anneeEvaluation],
      ['Statut', STATUT_LABELS[invitation.statut]],
      ['Fournisseurs évalués', evs.length],
      ['Note moyenne /4', moyenneGlobale == null ? '' : Math.round(moyenneGlobale * 100) / 100],
    ]
    const notes: (string | number)[][] = [['Fournisseur', 'Famille', 'Critère', 'Note /4']]
    const remarques: (string | number)[][] = [['Fournisseur', 'Famille', 'Moyenne /4', 'Date', 'Remarques']]
    for (const e of evs) {
      for (const c of criteresNotes(e)) notes.push([e.fournisseurNom, e.famille, c, e.criteres[c] as number])
      remarques.push([e.fournisseurNom, e.famille, e.moyenne ?? '', dateHeure(e.createdAt), e.remarques])
    }
    await exportXlsx(`dossier_evaluation_${invitation.numeroChantier}_${dateFichier()}`, [
      { nom: 'Résumé', lignes: resume },
      { nom: 'Notes par critère', lignes: notes },
      { nom: 'Remarques', lignes: remarques },
    ])
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 overflow-y-auto print:static print:bg-white print:p-0" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl my-6 p-6 space-y-5 print:shadow-none print:my-0" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3 flex-wrap">
          <div>
            <h2 className="text-xl font-bold">Dossier d’évaluation — {invitation.numeroChantier} {invitation.nomChantier}</h2>
            <p className="text-sm text-slate-500">
              Évaluateur : <strong>{invitation.evaluateur}</strong> · {libMois(invitation.periodeDe)} → {libMois(invitation.periodeA)} · comptabilisée {invitation.anneeEvaluation} · statut : {STATUT_LABELS[invitation.statut]}
              {invitation.completedAt ? ` (terminée le ${new Date(invitation.completedAt).toLocaleDateString('fr-CH')})` : ''}
            </p>
          </div>
          <div className="ml-auto flex gap-2 print:hidden">
            <button className="text-xs border rounded px-3 py-1.5 hover:bg-slate-50" onClick={excel}>⬇ Excel</button>
            <button className="text-xs border rounded px-3 py-1.5 hover:bg-slate-50" onClick={() => window.print()}>🖨 Imprimer</button>
            <button className="text-xs border rounded px-3 py-1.5 hover:bg-slate-50" onClick={onClose}>✕ Fermer</button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-lg border border-slate-200 p-3"><div className="text-xs uppercase text-slate-500">Fournisseurs évalués</div><div className="text-2xl font-semibold">{evs.length}</div></div>
          <div className="rounded-lg border border-slate-200 p-3"><div className="text-xs uppercase text-slate-500">Note moyenne</div><div className={`text-2xl font-semibold ${couleurNote(moyenneGlobale)}`}>{nf(moyenneGlobale)} <span className="text-sm font-normal text-slate-400">/ 4</span></div></div>
          <div className="rounded-lg border border-slate-200 p-3"><div className="text-xs uppercase text-slate-500">Remarques saisies</div><div className="text-2xl font-semibold">{nbRemarques}</div></div>
        </div>

        {evs.length === 0 && <p className="text-sm text-slate-400">Aucune évaluation enregistrée pour cet envoi.</p>}

        {evs.map((e) => {
          const notes = criteresNotes(e)
          return (
            <div key={e.id} className="border border-slate-200 rounded-lg p-4 space-y-2 break-inside-avoid">
              <div className="flex items-baseline gap-3 flex-wrap">
                <h3 className="font-semibold">{e.fournisseurNom}</h3>
                <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{e.famille}</span>
                <span className="text-xs text-slate-400">{dateHeure(e.createdAt)}</span>
                <span className={`ml-auto text-lg font-semibold tabular-nums ${couleurNote(e.moyenne)}`}>{nf(e.moyenne)} / 4</span>
              </div>
              <table className="w-full text-sm">
                <tbody>
                  {notes.map((c) => {
                    const n = e.criteres[c] as number
                    return (
                      <tr key={c} className="border-b border-slate-100">
                        <td className="py-1 pr-3">{c}</td>
                        <td className={`py-1 w-16 text-right font-semibold tabular-nums ${couleurNote(n)}`}>{n}</td>
                      </tr>
                    )
                  })}
                  {notes.length === 0 && <tr><td className="py-1 text-slate-400">Aucun critère noté.</td></tr>}
                </tbody>
              </table>
              <div className="text-sm">
                <span className="text-xs uppercase text-slate-500">Remarques</span>
                <div className={e.remarques.trim() ? 'whitespace-pre-wrap' : 'text-slate-400'}>{e.remarques.trim() || '—'}</div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
