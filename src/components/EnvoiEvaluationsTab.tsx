import { useCallback, useEffect, useMemo, useState } from 'react'
import type { EvaluationFormulaire, Profile } from '../types'
import { listEvaluationsFormulaire } from '../data/db'
import { depenseDuChantier } from '../data/chantierDepense'
import chantiersJson from '../data/chantiers.json'
import {
  PERIODE_MIN,
  STATUT_LABELS,
  anneeComptabilisee,
  createInvitation,
  envoyerLien,
  erreurPeriode,
  libMois,
  lienEvaluation,
  listInvitations,
  normaliserEvaluateur,
} from '../data/invitationsEvaluation'
import type { Invitation } from '../data/invitationsEvaluation'
import SyntheseEnvoiEvaluations from './SyntheseEnvoiEvaluations'
import SyntheseDepenseEntite from './SyntheseDepenseEntite'

// Entités suivies à part dans la revue mensuelle (tableaux d'évaluation + synthèse de dépense HT, sans la part sous contrat BFA).
const ENTITES_REVUE = ['BAT GE', 'BAT GE TRANSFO RENO']

// Onglet « Envoi et suivi des évaluations » (comptes acheteurs) : envoi d'un lien d'évaluation pour UN chantier à un
// conducteur de travaux (chantier, évaluateur, période et année imposés), puis suivi en temps réel (rafraîchi toutes les 20 s).

interface Chantier {
  numero: string
  nom: string
  entite: string
}
const CHANTIERS = chantiersJson as Chantier[]
const fmt = (v: number) => Math.round(v).toLocaleString('fr-CH')
const note = (v: number | null) => (v == null ? '—' : v.toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const norm = (s: string) => s.trim().toLowerCase()
const moy = (l: number[]) => (l.length ? Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 100) / 100 : null)

const STATUT_STYLE: Record<string, string> = {
  envoye: 'bg-slate-100 text-slate-700',
  commence: 'bg-blue-100 text-blue-800',
  en_pause: 'bg-amber-100 text-amber-800',
  termine: 'bg-green-100 text-green-800',
}

export default function EnvoiEvaluationsTab({ profile, onOuvrirDepense }: { profile: Profile; onOuvrirDepense?: (entite: string) => void }) {
  const [invitations, setInvitations] = useState<Invitation[] | null>(null)
  const [evaluations, setEvaluations] = useState<EvaluationFormulaire[]>([])
  const [erreurListe, setErreurListe] = useState<string | null>(null)

  const [numero, setNumero] = useState('')
  const [nom, setNom] = useState('')
  const [entite, setEntite] = useState('')
  const [evaluateur, setEvaluateur] = useState('')
  const [email, setEmail] = useState('')
  const [de, setDe] = useState(PERIODE_MIN)
  const [a, setA] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; texte: string; lien?: string } | null>(null)
  const [envoi, setEnvoi] = useState(false)

  const charger = useCallback(async () => {
    try {
      const [inv, evs] = await Promise.all([listInvitations(), listEvaluationsFormulaire()])
      setInvitations(inv)
      setEvaluations(evs)
      setErreurListe(null)
    } catch (e) {
      setErreurListe(`${(e as Error).message} — le script supabase/migration_envoi_evaluations.sql est-il lancé ?`)
      setInvitations((p) => p ?? [])
    }
  }, [])
  useEffect(() => {
    charger()
    const t = window.setInterval(charger, 20000)
    return () => window.clearInterval(t)
  }, [charger])

  const chantier = CHANTIERS.find((c) => c.numero === numero.trim())
  const nomNorm = normaliserEvaluateur(evaluateur)
  const erreurDates = a ? erreurPeriode(de, a) : null
  const anneesDeja = useMemo(
    () => [
      ...(invitations ?? []).filter((i) => i.numeroChantier === numero.trim()).map((i) => i.anneeEvaluation),
      ...evaluations.filter((e) => e.numeroChantier === numero.trim() && e.anneeEvaluation != null).map((e) => e.anneeEvaluation as number),
    ],
    [invitations, evaluations, numero],
  )
  const annee = a && !erreurDates ? anneeComptabilisee(de, a, anneesDeja) : null

  const setNumeroChantier = (v: string) => {
    setNumero(v)
    const c = CHANTIERS.find((x) => x.numero === v.trim())
    if (c) {
      setNom(c.nom)
      setEntite(c.entite)
    }
  }
  const setNomChantier = (v: string) => {
    setNom(v)
    const t = CHANTIERS.filter((x) => norm(x.nom) === norm(v))
    if (t.length === 1) {
      setNumero(t[0].numero)
      setEntite(t[0].entite)
    }
  }

  async function envoyer() {
    setMsg(null)
    if (!chantier) return setMsg({ ok: false, texte: 'Choisissez un chantier connu (numéro ou nom).' })
    if (nomNorm.erreur) return setMsg({ ok: false, texte: nomNorm.erreur })
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setMsg({ ok: false, texte: 'Adresse e-mail du conducteur invalide.' })
    const err = erreurPeriode(de, a)
    if (err || annee == null) return setMsg({ ok: false, texte: err ?? 'Période invalide.' })
    setEnvoi(true)
    let inv: Invitation | null = null
    try {
      inv = await createInvitation({
        numeroChantier: chantier.numero,
        nomChantier: chantier.nom,
        entite: chantier.entite,
        evaluateur: nomNorm.valeur,
        evaluateurEmail: email.trim().toLowerCase(),
        periodeDe: de,
        periodeA: a,
        anneeEvaluation: annee,
        envoyeParNom: profile.fullName || profile.email,
      })
      await envoyerLien(inv.id)
      setMsg({ ok: true, texte: `Lien envoyé à ${email.trim()}.`, lien: lienEvaluation(inv.token) })
      setEvaluateur('')
      setEmail('')
    } catch (e) {
      setMsg({
        ok: false,
        texte: `${(e as Error).message}${inv ? ' — l’invitation est créée : copiez le lien ci-dessous ou utilisez « Renvoyer ».' : ''}`,
        lien: inv ? lienEvaluation(inv.token) : undefined,
      })
    } finally {
      setEnvoi(false)
      charger()
    }
  }

  async function renvoyer(i: Invitation) {
    try {
      await envoyerLien(i.id)
      setMsg({ ok: true, texte: `Lien renvoyé à ${i.evaluateurEmail}.` })
      charger()
    } catch (e) {
      setMsg({ ok: false, texte: (e as Error).message, lien: lienEvaluation(i.token) })
    }
  }

  // ---- Suivi -------------------------------------------------------------------------------------------------
  const parInvitation = useMemo(() => {
    const m = new Map<string, EvaluationFormulaire[]>()
    for (const e of evaluations) if (e.invitationId) m.set(e.invitationId, [...(m.get(e.invitationId) ?? []), e])
    return m
  }, [evaluations])

  const [anneeSuivi, setAnneeSuivi] = useState(2026)
  const [depenses, setDepenses] = useState<Record<string, number>>({})
  const duneAnnee = useMemo(() => (invitations ?? []).filter((i) => i.anneeEvaluation === anneeSuivi), [invitations, anneeSuivi])

  // Dépense évaluée = dépense du chantier sur la période évaluée chez les fournisseurs évalués ; recalculée à chaque
  // ouverture d'après les journaux chargés, donc elle s'étoffe au fil des mois ajoutés dans l'analyse de dépense.
  useEffect(() => {
    let annule = false
    ;(async () => {
      const out: Record<string, number> = {}
      for (const i of duneAnnee) {
        const noms = new Set((parInvitation.get(i.id) ?? []).map((e) => norm(e.fournisseurNom)))
        if (noms.size === 0) continue
        const lignes = await depenseDuChantier(i.numeroChantier, { de: i.periodeDe, a: i.periodeA }).catch(() => [])
        out[i.id] = lignes.filter((l) => noms.has(norm(l.nom))).reduce((s, l) => s + l.ca, 0)
      }
      if (!annule) setDepenses(out)
    })()
    return () => {
      annule = true
    }
  }, [duneAnnee, parInvitation])

  const evsAnnee = useMemo(() => duneAnnee.flatMap((i) => parInvitation.get(i.id) ?? []), [duneAnnee, parInvitation])
  const fournisseursDistincts = new Set(evsAnnee.map((e) => (e.fournisseurId != null ? `n${e.fournisseurId}` : norm(e.fournisseurNom))))
  const parType = useMemo(() => {
    const m = new Map<string, number[]>()
    for (const e of evsAnnee) if (e.moyenne != null) m.set(e.famille, [...(m.get(e.famille) ?? []), e.moyenne])
    return [...m.entries()].map(([famille, l]) => ({ famille, note: moy(l), nb: l.length })).sort((x, y) => y.nb - x.nb)
  }, [evsAnnee])
  const noteGlobale = moy(evsAnnee.flatMap((e) => (e.moyenne != null ? [e.moyenne] : [])))
  const annees = useMemo(() => [...new Set([2026, ...(invitations ?? []).map((i) => i.anneeEvaluation)])].sort(), [invitations])

  return (
    <div className="max-w-6xl mx-auto px-6 py-6 space-y-5">
      <div>
        <h2 className="text-xl font-bold">Envoi et suivi des évaluations</h2>
        <p className="text-sm text-slate-500">
          Envoyez au conducteur de travaux un lien d’évaluation pour un chantier : le chantier et son nom sont préremplis, la période est fixée par vous. Une fois l’évaluation terminée, le lien est fermé.
        </p>
      </div>

      <div className="card space-y-3">
        <h3 className="font-semibold">Nouvel envoi</h3>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-sm font-medium">N° chantier</label>
            <input className="input mt-1" list="chantiers-num" value={numero} onChange={(e) => setNumeroChantier(e.target.value)} placeholder="Tapez un numéro…" />
            <datalist id="chantiers-num">
              {CHANTIERS.map((c) => (
                <option key={c.numero} value={c.numero}>{c.nom}</option>
              ))}
            </datalist>
          </div>
          <div>
            <label className="text-sm font-medium">Nom du chantier</label>
            <input className="input mt-1" list="chantiers-nom" value={nom} onChange={(e) => setNomChantier(e.target.value)} placeholder="Tapez un nom…" />
            <datalist id="chantiers-nom">
              {CHANTIERS.map((c) => (
                <option key={c.numero} value={c.nom} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="text-sm font-medium">Conducteur de travaux (NOM PRÉNOM)</label>
            <input className="input mt-1 uppercase" value={evaluateur} onChange={(e) => setEvaluateur(e.target.value)} placeholder="DUPONT JEAN" />
            {evaluateur && nomNorm.erreur && <p className="text-xs text-red-600 mt-1">{nomNorm.erreur}</p>}
            {evaluateur && !nomNorm.erreur && <p className="text-xs text-slate-500 mt-1">Sera affiché : {nomNorm.valeur}</p>}
          </div>
          <div>
            <label className="text-sm font-medium">Adresse e-mail du conducteur</label>
            <input className="input mt-1" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="prenom.nom@induni.ch" />
          </div>
          <div>
            <label className="text-sm font-medium">Période évaluée : du</label>
            <input className="input mt-1" type="month" min={PERIODE_MIN} value={de} onChange={(e) => setDe(e.target.value)} />
          </div>
          <div>
            <label className="text-sm font-medium">au</label>
            <input className="input mt-1" type="month" min={PERIODE_MIN} value={a} onChange={(e) => setA(e.target.value)} />
          </div>
        </div>
        {erreurDates && <p className="text-xs text-red-600">{erreurDates}</p>}
        {annee != null && (
          <p className="text-sm text-slate-600">
            Période : {libMois(de)} → {libMois(a)}. L’évaluation sera comptabilisée en <strong>{annee}</strong>.
          </p>
        )}
        <button className="btn-primary" disabled={envoi} onClick={envoyer}>
          {envoi ? 'Envoi…' : 'Envoyer le lien par e-mail'}
        </button>
        {msg && (
          <div className={`text-sm ${msg.ok ? 'text-green-700' : 'text-red-600'}`}>
            {msg.texte}
            {msg.lien && (
              <div className="mt-1 text-xs text-slate-600 break-all">
                Lien : <a className="underline" href={msg.lien}>{msg.lien}</a>
              </div>
            )}
          </div>
        )}
      </div>

      {erreurListe && <p className="text-sm text-red-600">{erreurListe}</p>}

      <div className="card space-y-4">
        <div className="flex items-center gap-3 flex-wrap">
          <h3 className="font-semibold">Suivi en temps réel</h3>
          <select className="border rounded px-2 py-1 text-sm" value={anneeSuivi} onChange={(e) => setAnneeSuivi(Number(e.target.value))}>
            {annees.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
          <span className="text-xs text-slate-400">Année comptabilisée · mise à jour toutes les 20 s</span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            { t: 'Évaluations envoyées', v: String(duneAnnee.length), s: `${duneAnnee.filter((i) => i.statut === 'termine').length} terminée(s)` },
            { t: 'Fournisseurs évalués', v: String(fournisseursDistincts.size), s: 'sans doublon' },
            { t: 'Évaluations de fournisseurs', v: String(evsAnnee.length), s: 'toutes entités' },
            { t: 'Note globale', v: note(noteGlobale), s: `sur 4 — ${anneeSuivi}` },
            { t: 'Dépense évaluée (CHF HT)', v: fmt(Object.values(depenses).reduce((s, v) => s + v, 0)), s: 'jusqu’à la fin de chaque période, mois disponibles' },
          ].map((x) => (
            <div key={x.t} className="rounded-lg border border-slate-200 p-3">
              <div className="text-xs uppercase text-slate-500">{x.t}</div>
              <div className="text-2xl font-semibold tabular-nums">{x.v}</div>
              <div className="text-[10px] text-slate-400">{x.s}</div>
            </div>
          ))}
        </div>

        {parType.length > 0 && (
          <div>
            <div className="text-xs uppercase text-slate-500 mb-1">Note par type de fournisseur — {anneeSuivi}</div>
            <div className="flex flex-wrap gap-2">
              {parType.map((t) => (
                <span key={t.famille} className="px-2 py-1 rounded-full bg-slate-100 text-xs">
                  {t.famille} : <strong>{note(t.note)}</strong> ({t.nb})
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-3">Chantier</th>
                <th className="py-2 pr-3">Évaluateur</th>
                <th className="py-2 pr-3">Envoyé par</th>
                <th className="py-2 pr-3">Période</th>
                <th className="py-2 pr-3">Statut</th>
                <th className="py-2 pr-3 text-right">Fourn.</th>
                <th className="py-2 pr-3 text-right">Note</th>
                <th className="py-2 pr-3 text-right">Dépense évaluée</th>
                <th className="py-2"></th>
              </tr>
            </thead>
            <tbody>
              {(invitations ?? []).length === 0 && (
                <tr>
                  <td colSpan={9} className="py-4 text-slate-400">Aucun envoi pour l’instant.</td>
                </tr>
              )}
              {(invitations ?? []).filter((i) => i.anneeEvaluation === anneeSuivi).map((i) => {
                const evs = parInvitation.get(i.id) ?? []
                return (
                  <tr key={i.id} className="border-b border-slate-100 align-top">
                    <td className="py-1.5 pr-3">{i.numeroChantier} — {i.nomChantier}</td>
                    <td className="py-1.5 pr-3">{i.evaluateur}</td>
                    <td className="py-1.5 pr-3">{i.envoyeParNom}</td>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{libMois(i.periodeDe)} → {libMois(i.periodeA)}</td>
                    <td className="py-1.5 pr-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs ${STATUT_STYLE[i.statut]}`}>{STATUT_LABELS[i.statut]}</span>
                      <div className="text-[10px] text-slate-400">
                        {i.completedAt ? `fini ${new Date(i.completedAt).toLocaleDateString('fr-CH')}` : i.lastActivityAt ? `activité ${new Date(i.lastActivityAt).toLocaleString('fr-CH')}` : i.sentAt ? `envoyé ${new Date(i.sentAt).toLocaleDateString('fr-CH')}` : 'pas encore envoyé'}
                      </div>
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{evs.length}{i.etat.liste ? ` / ${i.etat.liste.length}` : ''}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{note(moy(evs.flatMap((e) => (e.moyenne != null ? [e.moyenne] : []))))}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{depenses[i.id] != null ? fmt(depenses[i.id]) : '—'}</td>
                    <td className="py-1.5 text-right whitespace-nowrap">
                      {i.statut !== 'termine' && (
                        <>
                          <button className="text-xs text-indigo-700 hover:underline mr-2" onClick={() => renvoyer(i)}>Renvoyer</button>
                          <button className="text-xs text-indigo-700 hover:underline" onClick={() => navigator.clipboard?.writeText(lienEvaluation(i.token))}>Copier le lien</button>
                        </>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <SyntheseEnvoiEvaluations
        evaluations={evsAnnee}
        annee={anneeSuivi}
        depenseEvaluee={Object.values(depenses).reduce((s, v) => s + v, 0)}
        nbEnvois={duneAnnee.length}
        nbTermines={duneAnnee.filter((i) => i.statut === 'termine').length}
      />

      {ENTITES_REVUE.map((ent) => {
        const inv = duneAnnee.filter((i) => i.entite === ent)
        return (
          <div key={ent} className="space-y-5">
            <SyntheseDepenseEntite entite={ent} annee={anneeSuivi} onOuvrirDepense={onOuvrirDepense} />
            <SyntheseEnvoiEvaluations
              entite={ent}
              evaluations={inv.flatMap((i) => parInvitation.get(i.id) ?? [])}
              annee={anneeSuivi}
              depenseEvaluee={inv.reduce((s, i) => s + (depenses[i.id] ?? 0), 0)}
              nbEnvois={inv.length}
              nbTermines={inv.filter((i) => i.statut === 'termine').length}
            />
          </div>
        )
      })}
    </div>
  )
}
