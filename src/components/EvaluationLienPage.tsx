import { useEffect, useMemo, useState } from 'react'
import { FAMILLES_EVALUATION, criteresPourFamille, criteresSousSeuil, erreurCommentaire, moyenneCriteres } from '../data/formulaireEvaluation'
import { SEUIL_EVALUATION_CHF, depenseDuChantier, familleEvaluationProposee } from '../data/chantierDepense'
import type { FournisseurChantier } from '../data/chantierDepense'
import { libMois, lienAction, lienGet, lienSave } from '../data/invitationsEvaluation'
import type { EtatSerie, LienEvaluation, StatutInvitation } from '../data/invitationsEvaluation'
import { NoteSelect } from './FormulaireEvaluationTab'

// Page ouverte par le LIEN envoyé au conducteur de travaux (sans compte) : chantier, évaluateur, période et année sont
// imposés par l'invitation. Série d'évaluations des fournisseurs du chantier, avec pause / reprise ; une fois terminée,
// le lien est fermé (le serveur refuse toute modification).

const norm = (s: string) => s.trim().toLowerCase()

export default function EvaluationLienPage({ token }: { token: string }) {
  const [lien, setLien] = useState<LienEvaluation | null | 'chargement'>('chargement')
  const [statut, setStatut] = useState<StatutInvitation>('envoye')
  const [erreur, setErreur] = useState<string | null>(null)
  const [fournisseurs, setFournisseurs] = useState<FournisseurChantier[] | null>(null)
  const [selection, setSelection] = useState<Record<number, boolean>>({})
  const [serie, setSerie] = useState<EtatSerie | null>(null)
  const [famille, setFamille] = useState(FAMILLES_EVALUATION[0].famille)
  const [criteres, setCriteres] = useState<Record<string, number | null>>({})
  const [remarques, setRemarques] = useState('')
  const [occupe, setOccupe] = useState(false)
  const [evalues, setEvalues] = useState<string[]>([])

  useEffect(() => {
    lienGet(token)
      .then((l) => {
        setLien(l)
        if (!l) return
        setStatut(l.statut)
        setEvalues(l.evaluations.map((e) => norm(e.fournisseur_nom)))
        if (l.etat.liste?.length) setSerie({ liste: l.etat.liste, index: l.etat.index ?? 0 })
        if (l.statut !== 'termine') {
          depenseDuChantier(l.numero_chantier, { de: l.periode_de, a: l.periode_a }).then((lignes) => {
            setFournisseurs(lignes)
            setSelection(Object.fromEntries(lignes.map((f) => [f.nfr, f.ca >= SEUIL_EVALUATION_CHF])))
          })
        }
      })
      .catch((e) => {
        setErreur((e as Error).message)
        setLien(null)
      })
  }, [token])

  const courant = serie && serie.index < serie.liste.length ? serie.liste[serie.index] : null
  const fini = serie != null && serie.index >= serie.liste.length
  const pause = statut === 'en_pause'

  useEffect(() => {
    if (!courant) return
    setFamille(familleEvaluationProposee(courant.familleAchat, FAMILLES_EVALUATION[0].famille))
    setCriteres({})
    setRemarques('')
  }, [courant?.nfr, courant?.nom]) // eslint-disable-line react-hooks/exhaustive-deps

  const criteresListe = useMemo(() => criteresPourFamille(famille), [famille])
  const moyenne = moyenneCriteres(criteres)
  const notes = Object.values(criteres).filter((v) => v != null).length

  async function agir(fn: () => Promise<void>) {
    setOccupe(true)
    setErreur(null)
    try {
      await fn()
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setOccupe(false)
    }
  }

  /** Position du prochain fournisseur pas encore évalué (reprise après pause ou rechargement). */
  const suivantNonEvalue = (s: EtatSerie, depuis: number, deja: string[]): number => {
    let i = depuis
    while (i < s.liste.length && deja.includes(norm(s.liste[i].nom))) i++
    return i
  }

  const valider = () =>
    agir(async () => {
      const liste = (fournisseurs ?? []).filter((f) => selection[f.nfr]).map((f) => ({ nfr: f.nfr, nom: f.nom, familleAchat: f.familleAchat }))
      // Pas deux fois le même fournisseur (même numéro ou même nom).
      const vus = new Set<string>()
      const unique = liste.filter((f) => (vus.has(norm(f.nom)) ? false : (vus.add(norm(f.nom)), true)))
      if (unique.length === 0) throw new Error('Cochez au moins un fournisseur à évaluer.')
      const s: EtatSerie = { liste: unique, index: suivantNonEvalue({ liste: unique, index: 0 }, 0, evalues) }
      setStatut(await lienAction(token, 'start', s))
      setSerie(s)
    })

  const avancer = async (s: EtatSerie, deja: string[]) => {
    const prochain: EtatSerie = { ...s, index: suivantNonEvalue(s, s.index + 1, deja) }
    setSerie(prochain)
    if (prochain.index >= prochain.liste.length) setStatut(await lienAction(token, 'complete', prochain))
    else await lienAction(token, 'progress', prochain)
  }

  const enregistrer = () =>
    agir(async () => {
      if (!serie || !courant) return
      if (notes === 0) throw new Error('Notez au moins un critère, ou utilisez « Passer ce fournisseur ».')
      const errCom = erreurCommentaire(criteres, remarques)
      if (errCom) throw new Error(errCom)
      await lienSave(token, { famille, fournisseurId: courant.nfr > 0 ? courant.nfr : null, fournisseurNom: courant.nom, criteres, moyenne, remarques })
      const deja = [...evalues, norm(courant.nom)]
      setEvalues(deja)
      await avancer(serie, deja)
    })

  const passer = () => agir(async () => { if (serie) await avancer(serie, evalues) })
  const mettreEnPause = () => agir(async () => setStatut(await lienAction(token, 'pause', serie ?? undefined)))
  const reprendre = () => agir(async () => setStatut(await lienAction(token, 'resume')))

  if (lien === 'chargement') return <p className="text-sm text-slate-500 text-center mt-10">Chargement…</p>
  if (!lien)
    return (
      <div className="max-w-lg mx-auto mt-16 px-4">
        <div className="card text-center">
          <h2 className="text-lg font-semibold mb-2">Lien invalide</h2>
          <p className="text-sm text-slate-600">{erreur ?? 'Ce lien d’évaluation n’existe pas ou n’est plus valable.'}</p>
        </div>
      </div>
    )

  const termine = statut === 'termine' || fini
  const entete = (
    <div className="card space-y-3">
      <h2 className="text-lg font-bold">Évaluation des fournisseurs</h2>
      <div className="grid sm:grid-cols-2 gap-3 text-sm">
        <div>
          <div className="text-xs uppercase text-slate-500">Chantier</div>
          <div className="font-medium">{lien.numero_chantier} — {lien.nom_chantier}</div>
          {lien.entite && <div className="text-xs text-slate-500">{lien.entite}</div>}
        </div>
        <div>
          <div className="text-xs uppercase text-slate-500">Évaluateur</div>
          <div className="font-medium">{lien.evaluateur}</div>
        </div>
        <div>
          <div className="text-xs uppercase text-slate-500">Période évaluée</div>
          <div className="font-medium">{libMois(lien.periode_de)} → {libMois(lien.periode_a)}</div>
        </div>
        <div>
          <div className="text-xs uppercase text-slate-500">Évaluation comptabilisée en</div>
          <div className="font-medium">{lien.annee_evaluation}</div>
        </div>
      </div>
    </div>
  )

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-4">
      {entete}
      {erreur && <p className="text-sm text-red-600">{erreur}</p>}

      {termine ? (
        <div className="card border-green-300 bg-green-50 text-center">
          <h3 className="font-semibold">Vous avez terminé l’évaluation fournisseur pour ce chantier.</h3>
          <p className="text-sm text-slate-600 mt-1">Merci. Ce lien est maintenant fermé : l’évaluation ne peut plus être modifiée.</p>
        </div>
      ) : !serie ? (
        <div className="card space-y-3">
          <h3 className="font-semibold">Fournisseurs à évaluer</h3>
          <p className="text-xs text-slate-500">
            Fournisseurs ayant facturé ce chantier sur la période ; ceux dont la dépense atteint {SEUIL_EVALUATION_CHF.toLocaleString('fr-CH')} CHF HT sont cochés d’office.
          </p>
          {!fournisseurs ? (
            <p className="text-sm text-slate-500">Chargement des fournisseurs…</p>
          ) : fournisseurs.length === 0 ? (
            <p className="text-sm text-slate-500">Aucune dépense sur ce chantier pour cette période.</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {fournisseurs.map((f) => (
                  <tr key={f.nfr} className="border-b border-slate-100">
                    <td className="py-1.5 w-8">
                      <input type="checkbox" checked={!!selection[f.nfr]} onChange={(e) => setSelection((s) => ({ ...s, [f.nfr]: e.target.checked }))} />
                    </td>
                    <td className="py-1.5">{f.nom}</td>
                    <td className="py-1.5 text-right tabular-nums text-slate-500">{Math.round(f.ca).toLocaleString('fr-CH')} CHF</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <button className="btn-primary" disabled={occupe || !fournisseurs?.length} onClick={valider}>
            Valider la sélection
          </button>
        </div>
      ) : (
        <div className="card space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="font-semibold">{courant?.nom}</h3>
            <span className="text-xs text-slate-500">
              Fournisseur {Math.min(serie.index + 1, serie.liste.length)} / {serie.liste.length}
            </span>
          </div>

          {pause ? (
            <div className="rounded-lg bg-amber-50 border border-amber-300 p-3 text-sm">
              <strong>Évaluation en pause.</strong> Vos évaluations déjà enregistrées sont conservées. Appuyez sur « Reprendre » pour continuer avec ce lien.
            </div>
          ) : (
            <>
              <div>
                <label className="text-sm font-medium">Famille</label>
                <select className="input mt-1" value={famille} onChange={(e) => { setFamille(e.target.value); setCriteres({}) }}>
                  {FAMILLES_EVALUATION.map((f) => (
                    <option key={f.famille}>{f.famille}</option>
                  ))}
                </select>
              </div>
              <p className="text-xs text-slate-500">0 = très insuffisant · 4 = excellent. Un critère non concerné peut rester vide.</p>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                {criteresListe.map((c) => (
                  <div key={c} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="text-sm">{c}</span>
                    <NoteSelect value={criteres[c] ?? null} onChange={(v) => setCriteres((x) => ({ ...x, [c]: v }))} />
                  </div>
                ))}
              </div>
              <div className="text-sm">
                <strong>Moyenne :</strong> {moyenne ?? '—'} <span className="text-slate-500">{notes} / {criteresListe.length} critères notés</span>
              </div>
              <div>
                <label className="text-sm font-medium">
                  Remarques{criteresSousSeuil(criteres).length > 0 && <span className="text-red-600"> * obligatoire (note ≤ 2)</span>}
                </label>
                <textarea
                  className={`input mt-1 ${criteresSousSeuil(criteres).length > 0 && !remarques.trim() ? '!border-red-400' : ''}`}
                  rows={3}
                  value={remarques}
                  placeholder={criteresSousSeuil(criteres).length > 0 ? 'Expliquez pourquoi : une note de 2 ou moins exige un commentaire.' : ''}
                  onChange={(e) => setRemarques(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="flex gap-2 flex-wrap border-t border-slate-200 pt-3">
            {pause ? (
              <button className="btn-primary" disabled={occupe} onClick={reprendre}>
                ▶ Reprendre
              </button>
            ) : (
              <>
                <button className="btn-primary" disabled={occupe} onClick={enregistrer}>
                  Enregistrer et suivant →
                </button>
                <button className="btn-secondary" disabled={occupe} onClick={passer}>
                  Passer ce fournisseur
                </button>
                <button className="btn-secondary" disabled={occupe} onClick={mettreEnPause}>
                  ⏸ Mettre en pause l’évaluation
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
