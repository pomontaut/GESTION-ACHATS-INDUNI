import { Fragment, useEffect, useMemo, useState } from 'react'
import { loadDepensesFournisseurs } from '../data/depenses'
import { MOIS_COURTS, dernierMois, lignesSpend } from '../data/spend'
import type { LigneSpend } from '../data/spend'
import {
  CONTRATHEQUE,
  CONTRATHEQUE_GENERE,
  NIVEAU_STYLE,
  STATUT_LIB,
  STATUT_STYLE,
  aujourdhui,
  fmtDate,
  parseIso,
  rappelsDe,
  statutEcheance,
} from '../data/contratheque'
import type { ContratFiche, Niveau, Rappel, StatutEcheance } from '../data/contratheque'
import { bfaRecu2025, estimerBfa } from '../data/bfaEstimation'
import type { Estimation } from '../data/bfaEstimation'
import { dateFichier, exportXlsx } from '../lib/exportExcel'
import { BarresH, CumulChart } from './DepenseCharts'

// Contrathèque achat : liste des accords fournisseurs (Excel du service achats) + CA 2025 / 2026 calculé d'après les
// journaux (HT, date COFI, période égale pour la comparaison) + RAPPELS d'échéance + tableaux de bord d'évolution.

const fmt = (v: number) => Math.round(v).toLocaleString('fr-CH')
const pct = (cur: number, prev: number) => (prev > 0 ? ((cur - prev) / prev) * 100 : null)
const fmtPct = (v: number | null) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toLocaleString('fr-CH', { maximumFractionDigits: 1 })} %`)
// Convention du propriétaire : vert = hausse, rouge = baisse.
const couleurEvol = (v: number | null) => (v == null ? 'text-slate-400' : v > 0.5 ? 'text-green-700' : v < -0.5 ? 'text-red-600' : 'text-slate-500')
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const ANNEE = 2026

interface Ca {
  ca25: number // année 2025 complète
  ca25eq: number // 2025 sur la même période que 2026
  ca26: number
  m25: number[]
  m26: number[]
  nomsJournal: string[]
}

const HORIZONS = [30, 60, 90, 180]

function Tuile({ t, v, s, c }: { t: string; v: string; s?: string; c?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3 bg-white">
      <div className="text-xs uppercase text-slate-500">{t}</div>
      <div className={`text-2xl font-semibold tabular-nums ${c ?? ''}`}>{v}</div>
      {s && <div className="text-[11px] text-slate-400">{s}</div>}
    </div>
  )
}

export default function ContrathequeTab({ onZoom }: { onZoom?: (nom: string) => void }) {
  const [lignes, setLignes] = useState<LigneSpend[] | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  useEffect(() => {
    loadDepensesFournisseurs()
      .then((f) => setLignes(lignesSpend(f)))
      .catch((e) => setErreur((e as Error).message))
  }, [])

  const today = useMemo(() => aujourdhui(), [])
  const moisMax = useMemo(() => (lignes ? dernierMois(lignes, String(ANNEE)) : 11), [lignes])
  const libPeriode = `janv.–${MOIS_COURTS[moisMax]} ${ANNEE}`

  // ---- CA par contrat (tous les n° fournisseur rattachés) -------------------------------------------------
  const caParContrat = useMemo(() => {
    const m = new Map<number, Ca>()
    if (!lignes) return m
    const parNfr = new Map<number, number>()
    for (const c of CONTRATHEQUE) for (const n of c.nfr) if (!parNfr.has(n)) parNfr.set(n, c.id)
    for (const c of CONTRATHEQUE) m.set(c.id, { ca25: 0, ca25eq: 0, ca26: 0, m25: Array(12).fill(0), m26: Array(12).fill(0), nomsJournal: [] })
    const noms = new Map<number, Set<string>>()
    for (const l of lignes) {
      const id = parNfr.get(l.nfr)
      if (id == null) continue
      const x = m.get(id)!
      if (l.annee === String(ANNEE - 1)) {
        x.ca25 += l.montant
        x.m25[l.mois] += l.montant
        if (l.mois <= moisMax) x.ca25eq += l.montant
      } else if (l.annee === String(ANNEE) && l.mois <= moisMax) {
        x.ca26 += l.montant
        x.m26[l.mois] += l.montant
      } else continue
      if (!noms.has(id)) noms.set(id, new Set())
      noms.get(id)!.add(l.nom)
    }
    for (const [id, s] of noms) m.get(id)!.nomsJournal = [...s]
    return m
  }, [lignes, moisMax])

  const [horizon, setHorizon] = useState(90)
  const lignesTab = useMemo(
    () =>
      CONTRATHEQUE.map((c) => {
        const ca = caParContrat.get(c.id)
        const e = statutEcheance(c, today)
        return { c, ca, ...e, rappels: rappelsDe(c, ca?.ca26 ?? 0, horizon, today) }
      }),
    [caParContrat, today, horizon],
  )

  // ---- Filtres ---------------------------------------------------------------------------------------------------
  const [q, setQ] = useState('')
  const [acheteur, setAcheteur] = useState('')
  const [type, setType] = useState('')
  const [statut, setStatut] = useState<StatutEcheance | ''>('')
  const [bfa, setBfa] = useState('')
  const [ouvert, setOuvert] = useState<number | null>(null)
  const acheteurs = useMemo(() => [...new Set(CONTRATHEQUE.map((c) => c.acheteur ?? 'Non attribué'))].sort(), [])
  const types = useMemo(() => [...new Set(CONTRATHEQUE.map((c) => c.typeAccord ?? '—'))].sort(), [])
  const filtrees = useMemo(() => {
    const nq = norm(q)
    return lignesTab
      .filter(
        (x) =>
          (!nq || norm(`${x.c.nom} ${x.c.famille ?? ''} ${x.c.remarques} ${x.c.nfr.join(' ')}`).includes(nq)) &&
          (!acheteur || (x.c.acheteur ?? 'Non attribué') === acheteur) &&
          (!type || (x.c.typeAccord ?? '—') === type) &&
          (!statut || x.statut === statut) &&
          (!bfa || (bfa === 'oui') === x.c.bfa),
      )
      .sort((a, b) => (b.ca?.ca26 ?? 0) - (a.ca?.ca26 ?? 0) || a.c.nom.localeCompare(b.c.nom))
  }, [lignesTab, q, acheteur, type, statut, bfa])

  // ---- Rappels ---------------------------------------------------------------------------------------------------
  const [niveauSel, setNiveauSel] = useState<Niveau | ''>('')
  const rappels = useMemo<Rappel[]>(() => lignesTab.flatMap((x) => x.rappels).sort((a, b) => a.rang - b.rang), [lignesTab])
  const rappelsAffiches = rappels.filter((r) => !niveauSel || r.niveau === niveauSel)
  const nbNiveau = (n: Niveau) => rappels.filter((r) => r.niveau === n).length

  // ---- Indicateurs et tableaux de bord ---------------------------------------------------------------------
  const tot = useMemo(() => {
    let ca25 = 0, ca25eq = 0, ca26 = 0
    for (const x of lignesTab) if (x.ca) { ca25 += x.ca.ca25; ca25eq += x.ca.ca25eq; ca26 += x.ca.ca26 }
    return { ca25, ca25eq, ca26 }
  }, [lignesTab])
  const nbUrgents = lignesTab.filter((x) => x.statut === 'echu' || x.statut === 'j30' || x.statut === 'j90').length
  const parStatut = (['echu', 'j30', 'j90', 'j180', 'vigueur', 'indetermine', 'inconnu'] as StatutEcheance[]).map((s) => ({ s, n: lignesTab.filter((x) => x.statut === s).length }))

  const series = useMemo(() => {
    const cum = (get: (c: Ca) => number[], jusqua: number) => {
      const t = Array(12).fill(0)
      for (const x of lignesTab) if (x.ca) get(x.ca).forEach((v, i) => (t[i] += v))
      let s = 0
      return t.map((v, i) => (i <= jusqua ? (s += v) : null)) as (number | null)[]
    }
    return [
      { label: `${ANNEE} (cumul)`, valeurs: cum((c) => c.m26, moisMax), couleur: '#4f46e5' },
      { label: `${ANNEE - 1} (cumul)`, valeurs: cum((c) => c.m25, 11), couleur: '#94a3b8' },
    ]
  }, [lignesTab, moisMax])

  // ---- BFA : estimation 2026 d'après les paliers du contrat (vide quand le calcul est impossible) --------------
  const bfaLignes = useMemo(() => {
    const rows = lignesTab
      .filter((x) => x.c.lignesBfa.length > 0 || bfaRecu2025(x.c.id).total != null)
      .map((x) => {
        const c = x.c
        const ca = x.ca
        const sansCa = c.nfr.length === 0 || !ca
        const ca26 = sansCa ? null : ca!.ca26
        // Année pleine projetée : CA 2026 réalisé + CA des mois restants de l'année précédente (niveau de 2025, hypothèse [H]).
        const caProj = sansCa ? null : ca!.ca26 + (ca!.ca25 - ca!.ca25eq)
        const recu = bfaRecu2025(c.id)
        const estReal: Estimation = estimerBfa(c, ca26)
        const estProj: Estimation = estimerBfa(c, caProj)
        // Même méthode appliquée à 2025 : permet de juger la fiabilité de l'estimation contrat par contrat (écart avec le BFA réellement reçu).
        const theo25 = estimerBfa(c, sansCa ? null : ca!.ca25).total
        const ligneRef = estProj.lignes.find((l) => l.calculable && l.uniteTaux === '%') ?? estProj.lignes.find((l) => l.calculable)
        const repere = recu.total != null && recu.total > 0 && recu.devise === 'CHF' && ca && ca.ca25 > 0 && caProj != null ? (recu.total * caProj) / ca.ca25 : null
        return { c, recu, theo25, ca25: ca?.ca25 ?? null, ca26, caProj, estReal, estProj, ligneRef, repere }
      })
    return rows.sort((a, b) => Math.max(b.estProj.total ?? 0, b.recu.total ?? 0) - Math.max(a.estProj.total ?? 0, a.recu.total ?? 0))
  }, [lignesTab])
  const totBfa = useMemo(() => {
    const somme = (f: (x: (typeof bfaLignes)[number]) => number | null) => bfaLignes.reduce((t, x) => t + (f(x) ?? 0), 0)
    return {
      recu: somme((x) => (x.recu.devise === 'CHF' ? x.recu.total : null)),
      real: somme((x) => x.estReal.total),
      proj: somme((x) => x.estProj.total),
      // Contrats pour lesquels le calcul est possible : comparaison à armes égales avec 2025 reçu.
      recuCalc: somme((x) => (x.estProj.total != null && x.recu.devise === 'CHF' ? x.recu.total : null)),
      nbCalc: bfaLignes.filter((x) => x.estProj.total != null).length,
    }
  }, [bfaLignes])
  const [bfaDetail, setBfaDetail] = useState<number | null>(null)

  const evolution = useMemo(
    () =>
      lignesTab
        .filter((x) => x.ca && (x.ca.ca26 > 0 || x.ca.ca25eq > 0))
        .map((x) => ({ nom: x.c.nom, cur: x.ca!.ca26, prev: x.ca!.ca25eq, ev: pct(x.ca!.ca26, x.ca!.ca25eq), diff: x.ca!.ca26 - x.ca!.ca25eq }))
        .sort((a, b) => b.cur - a.cur),
    [lignesTab],
  )
  const hausses = [...evolution].filter((x) => x.diff > 0).sort((a, b) => b.diff - a.diff).slice(0, 8)
  const baisses = [...evolution].filter((x) => x.diff < 0).sort((a, b) => a.diff - b.diff).slice(0, 8)

  const regrouper = (cle: (c: ContratFiche) => string) => {
    const m = new Map<string, { n: number; cur: number; prev: number }>()
    for (const x of lignesTab) {
      const k = cle(x.c)
      const v = m.get(k) ?? { n: 0, cur: 0, prev: 0 }
      v.n++
      v.cur += x.ca?.ca26 ?? 0
      v.prev += x.ca?.ca25eq ?? 0
      m.set(k, v)
    }
    return [...m.entries()].map(([k, v]) => ({ k, ...v })).sort((a, b) => b.cur - a.cur)
  }
  const parAcheteur = regrouper((c) => c.acheteur ?? 'Non attribué')
  const parType = regrouper((c) => c.typeAccord ?? '—')

  // Échéancier : contrats par mois de fin (échus + 18 prochains mois)
  const echeancier = useMemo(() => {
    const m = new Map<string, { n: number; ca: number }>()
    for (const x of lignesTab) {
      const f = parseIso(x.c.fin)
      if (!f) continue
      const k = f < today ? 'Échus' : `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}`
      const v = m.get(k) ?? { n: 0, ca: 0 }
      v.n++
      v.ca += x.ca?.ca26 ?? 0
      m.set(k, v)
    }
    return [...m.entries()].sort((a, b) => (a[0] === 'Échus' ? -1 : b[0] === 'Échus' ? 1 : a[0].localeCompare(b[0]))).map(([k, v]) => ({ k, ...v }))
  }, [lignesTab, today])
  const libMoisEch = (k: string) => (k === 'Échus' ? k : `${MOIS_COURTS[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}`)

  async function excel() {
    const l1: (string | number)[][] = [['Fournisseur', 'N° fournisseur', 'Acheteur', 'Famille', "Type d'accord", 'Début', 'Fin', 'Reconduction auto', 'BFA', 'Conditions de paiement', 'Conditions logistiques', `CA ${ANNEE - 1} (année)`, `CA ${ANNEE - 1} (${libPeriode.replace(String(ANNEE), String(ANNEE - 1))})`, `CA ${libPeriode}`, 'Évolution %', 'Échéance', 'Statut / remarques']]
    for (const x of filtrees) {
      const c = x.c
      l1.push([c.nom, c.nfr.join(' '), c.acheteur ?? '', c.famille ?? '', c.typeAccord ?? '', fmtDate(c.debut) || (c.debutAnnee ? String(c.debutAnnee) : c.debutTexte ?? ''), fmtDate(c.fin) || c.finTexte || '', c.reconduction ?? '', c.bfa ? 'oui' : 'non', c.paiement ?? '', c.logistique ?? '', Math.round(x.ca?.ca25 ?? 0), Math.round(x.ca?.ca25eq ?? 0), Math.round(x.ca?.ca26 ?? 0), x.ca ? Math.round((pct(x.ca.ca26, x.ca.ca25eq) ?? 0) * 10) / 10 : '', STATUT_LIB[x.statut], c.remarques])
    }
    const l2: (string | number)[][] = [['Niveau', 'Fournisseur', 'Acheteur', 'Rappel']]
    for (const r of rappels) l2.push([r.niveau, r.contrat.nom, r.contrat.acheteur ?? '', r.texte])
    const l3: (string | number)[][] = [['Fournisseur', `CA ${ANNEE - 1} (période égale)`, `CA ${ANNEE}`, 'Écart CHF', 'Évolution %']]
    for (const x of evolution) l3.push([x.nom, Math.round(x.prev), Math.round(x.cur), Math.round(x.diff), x.ev == null ? '' : Math.round(x.ev * 10) / 10])
    const l4: (string | number)[][] = [['Fournisseur', 'Acheteur', 'BFA 2025 reçu', 'Devise 2025', '2025 par la méthode', `CA ${ANNEE - 1}`, `CA ${ANNEE} réalisé`, `CA ${ANNEE} projeté`, `BFA ${ANNEE} estimé (sur CA réalisé)`, `BFA ${ANNEE} estimé (année projetée)`, 'Palier atteint', 'Taux', 'Écart au palier suivant (CHF)', `Repère : BFA 2025 × évolution du CA`, 'Remarques de calcul']]
    for (const x of bfaLignes) {
      const r = x.ligneRef
      l4.push([x.c.nom, x.c.acheteur ?? '', x.recu.total ?? '', x.recu.devise, x.theo25 == null ? '' : Math.round(x.theo25), x.ca25 == null ? '' : Math.round(x.ca25), x.ca26 == null ? '' : Math.round(x.ca26), x.caProj == null ? '' : Math.round(x.caProj), x.estReal.total == null ? '' : Math.round(x.estReal.total), x.estProj.total == null ? '' : Math.round(x.estProj.total), r ? `${r.palier + 1}/${r.nbPaliers}` : '', r?.taux == null ? '' : `${r.taux} ${r.uniteTaux ?? ''}`, r?.manque != null ? Math.round(r.manque) : '', x.repere == null ? '' : Math.round(x.repere), x.estProj.lignes.map((l) => (l.calculable ? l.flags.join(', ') : `non calculé : ${l.raison}`)).filter(Boolean).join(' | ')])
    }
    await exportXlsx(`contratheque_achat_${dateFichier()}`, [{ nom: 'Contrathèque', lignes: l1 }, { nom: 'Rappels', lignes: l2 }, { nom: 'Évolution CA', lignes: l3 }, { nom: `BFA ${ANNEE}`, lignes: l4 }])
  }

  if (erreur) return <p className="text-sm text-red-600">{erreur}</p>
  if (!lignes) return <p className="text-sm text-slate-500">Chargement de la contrathèque…</p>

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3 flex-wrap">
        <div>
          <h2 className="text-xl font-bold">Contrathèque achat</h2>
          <p className="text-xs text-slate-500">
            {CONTRATHEQUE.length} accords fournisseurs (liste du service achats, mise à jour {fmtDate(CONTRATHEQUE_GENERE)}) — CA HT d’après les journaux : {ANNEE - 1} année complète, {ANNEE} sur {libPeriode}, comparé à la même période {ANNEE - 1}.
          </p>
        </div>
        <button className="ml-auto text-xs border rounded px-3 py-1.5 hover:bg-slate-50" onClick={excel}>⬇ Excel</button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <Tuile t="Contrats" v={String(CONTRATHEQUE.length)} s={`${CONTRATHEQUE.filter((c) => c.bfa).length} avec BFA`} />
        <Tuile t={`CA ${ANNEE - 1} (année)`} v={fmt(tot.ca25)} s="CHF HT, contrats de la liste" />
        <Tuile t={`CA ${ANNEE}`} v={fmt(tot.ca26)} s={libPeriode} />
        <Tuile t="Évolution" v={fmtPct(pct(tot.ca26, tot.ca25eq))} s={`vs ${fmt(tot.ca25eq)} (même période ${ANNEE - 1})`} c={couleurEvol(pct(tot.ca26, tot.ca25eq))} />
        <Tuile t="Échus ou ≤ 90 j" v={String(nbUrgents)} s="contrats à renouveler" c={nbUrgents ? 'text-red-600' : ''} />
        <Tuile t="À vérifier" v={String(CONTRATHEQUE.filter((c) => c.aVerifier).length)} s={`${CONTRATHEQUE.filter((c) => c.sansDocument).length} sans document`} c="text-orange-600" />
      </div>

      {/* ---- Rappels ---- */}
      <div className="card space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h3 className="font-semibold">🔔 Rappels</h3>
          <label className="text-xs text-slate-500">
            Échéances à moins de{' '}
            <select className="border rounded px-1 py-0.5" value={horizon} onChange={(e) => setHorizon(Number(e.target.value))}>
              {HORIZONS.map((h) => (
                <option key={h} value={h}>{h} jours</option>
              ))}
            </select>
          </label>
          {(['rouge', 'orange', 'jaune', 'gris'] as Niveau[]).map((n) => (
            <button key={n} className={`px-2 py-0.5 rounded-full text-xs ${NIVEAU_STYLE[n]} ${niveauSel === n ? 'ring-2 ring-indigo-400' : ''}`} onClick={() => setNiveauSel(niveauSel === n ? '' : n)}>
              {n === 'rouge' ? 'Urgent' : n === 'orange' ? 'À traiter' : n === 'jaune' ? 'À surveiller' : 'Information'} ({nbNiveau(n)})
            </button>
          ))}
        </div>
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-sm border-collapse">
            <tbody>
              {rappelsAffiches.length === 0 && (
                <tr><td className="py-3 text-slate-400">Aucun rappel.</td></tr>
              )}
              {rappelsAffiches.slice(0, 300).map((r, i) => (
                <tr key={`${r.contrat.id}-${i}`} className="border-b border-slate-100 align-top">
                  <td className="py-1.5 pr-3 whitespace-nowrap"><span className={`px-2 py-0.5 rounded-full text-xs ${NIVEAU_STYLE[r.niveau]}`}>{r.niveau === 'rouge' ? 'Urgent' : r.niveau === 'orange' ? 'À traiter' : r.niveau === 'jaune' ? 'À surveiller' : 'Info'}</span></td>
                  <td className="py-1.5 pr-3 font-medium whitespace-nowrap">
                    {r.contrat.nom}
                  </td>
                  <td className="py-1.5 pr-3 text-xs text-slate-500 whitespace-nowrap">{r.contrat.acheteur ?? 'Non attribué'}</td>
                  <td className="py-1.5">{r.texte}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-400">Les rappels se recalculent à chaque ouverture d’après la date du jour (échéance, dénonciation, vérifications, dépense sur contrat échu).</p>
      </div>

      {/* ---- BFA estimé ---- */}
      <div className="card space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h3 className="font-semibold">💰 BFA {ANNEE} estimé</h3>
          <span className="text-xs text-slate-400">d’après les paliers du contrat — case vide = calcul impossible</span>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Tuile t="BFA 2025 reçu" v={fmt(totBfa.recu)} s="liste communiquée (CHF, hors EUR)" />
          <Tuile t={`BFA ${ANNEE} estimé : CA réalisé`} v={fmt(totBfa.real)} s={`${libPeriode} · ${totBfa.nbCalc} contrats calculables`} />
          <Tuile t={`BFA ${ANNEE} estimé : année projetée`} v={fmt(totBfa.proj)} s="CA 2026 + mois restants au niveau 2025" c="text-indigo-700" />
          <Tuile t="2025 reçu, mêmes contrats" v={fmt(totBfa.recuCalc)} s="comparaison à périmètre égal" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-3">Fournisseur</th>
                <th className="py-2 pr-3 text-right">BFA 2025 reçu</th>
                <th className="py-2 pr-3 text-right text-slate-400">2025 par la méthode</th>
                <th className="py-2 pr-3 text-right">CA 2025</th>
                <th className="py-2 pr-3 text-right">CA {ANNEE} réalisé</th>
                <th className="py-2 pr-3 text-right">CA {ANNEE} projeté</th>
                <th className="py-2 pr-3">Palier (projeté)</th>
                <th className="py-2 pr-3 text-right">BFA {ANNEE} sur CA réalisé</th>
                <th className="py-2 pr-3 text-right">BFA {ANNEE} année projetée</th>
                <th className="py-2 text-right text-slate-400">Repère*</th>
              </tr>
            </thead>
            <tbody>
              {bfaLignes.map((x) => {
                const r = x.ligneRef
                const ouv = bfaDetail === x.c.id
                const avert = x.estProj.lignes.some((l) => l.calculable && l.flags.length > 0)
                return (
                  <Fragment key={x.c.id}>
                    <tr className="border-b border-slate-100 align-top hover:bg-slate-50 cursor-pointer" onClick={() => setBfaDetail(ouv ? null : x.c.id)}>
                      <td className="py-1.5 pr-3"><div className="font-medium">{x.c.nom}</div><div className="text-[11px] text-slate-400">{x.c.acheteur ?? 'Non attribué'}{avert ? ' · ⚠ voir détail' : ''}</div></td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{x.recu.total != null ? `${fmt(x.recu.total)}${x.recu.devise !== 'CHF' ? ' ' + x.recu.devise : ''}` : ''}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums text-slate-400">{x.theo25 != null ? fmt(x.theo25) : ''}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{x.ca25 != null ? fmt(x.ca25) : ''}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{x.ca26 != null ? fmt(x.ca26) : ''}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{x.caProj != null ? fmt(x.caProj) : ''}</td>
                      <td className="py-1.5 pr-3 text-xs">{r ? (<><div>{r.palier >= 0 ? `palier ${r.palier + 1}/${r.nbPaliers} · ${r.taux} ${r.uniteTaux ?? ''}` : 'palier non atteint'}</div>{r.manque != null && r.manque > 0 && <div className="text-slate-400">+{fmt(r.manque)} pour le suivant</div>}</>) : ''}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{x.estReal.total != null ? fmt(x.estReal.total) : ''}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums font-semibold text-indigo-700">{x.estProj.total != null ? fmt(x.estProj.total) : ''}</td>
                      <td className="py-1.5 text-right tabular-nums text-slate-400">{x.repere != null ? fmt(x.repere) : ''}</td>
                    </tr>
                    {ouv && (
                      <tr className="bg-slate-50 border-b border-slate-100">
                        <td colSpan={10} className="px-3 py-2 text-xs space-y-1">
                          {x.estProj.lignes.length === 0 && <div className="text-slate-500">Aucun palier de BFA dans le contrat : rien à calculer.</div>}
                          {x.estProj.lignes.map((l, i) => (
                            <div key={i}>
                              <span className="font-medium">{l.remarque}</span> —{' '}
                              {l.calculable ? <>palier {l.palier >= 0 ? `${l.palier + 1}/${l.nbPaliers}` : 'non atteint'}{l.taux != null && l.palier >= 0 ? ` (${l.taux} ${l.uniteTaux ?? ''})` : ''} → <strong>{fmt(l.montant ?? 0)} CHF</strong>{l.flags.length > 0 && <span className="text-amber-700"> · ⚠ {l.flags.join(' ; ')}</span>}</> : <span className="text-slate-500">non calculé : {l.raison}</span>}
                            </div>
                          ))}
                          {x.recu.lignes.length > 0 && (
                            <div className="text-slate-500">2025 : {x.recu.lignes.map((l) => `${l.lib || 'BFA'} ${l.montant != null ? fmt(l.montant) + (l.devise !== 'CHF' ? ' ' + l.devise : '') : '—'}`).join(' · ')}</div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-400">
          Hypothèses : le taux du palier atteint s’applique à tout le CA ; CA = CA total HT du fournisseur d’après les journaux (exclusions « hors … » et consortiums du contrat NON déduites : estimation plutôt haute) ; année projetée = CA {ANNEE} réalisé + mois restants au niveau {ANNEE - 1}. Bonus au volume (To, m³, litres, cartes), devise EUR, périmètres partiels et contrats sans n° fournisseur : laissés vides. « 2025 par la méthode » = même calcul appliqué au CA 2025, à comparer au BFA 2025 réellement reçu pour juger la fiabilité (écart fort = exclusions du contrat, ex. HGC). * Repère = BFA 2025 reçu × évolution du CA projeté / CA 2025 (indicatif, sans lien avec les paliers).
        </p>
      </div>

      {/* ---- Liste des contrats ---- */}
      <div className="card space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="font-semibold">Contrats ({filtrees.length})</h3>
          <input className="input !w-56" placeholder="Rechercher (fournisseur, famille, n°…)" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="border rounded px-2 py-1 text-sm" value={acheteur} onChange={(e) => setAcheteur(e.target.value)}>
            <option value="">Tous les acheteurs</option>
            {acheteurs.map((a) => <option key={a}>{a}</option>)}
          </select>
          <select className="border rounded px-2 py-1 text-sm max-w-[16rem]" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Tous les types d’accord</option>
            {types.map((a) => <option key={a}>{a}</option>)}
          </select>
          <select className="border rounded px-2 py-1 text-sm" value={statut} onChange={(e) => setStatut(e.target.value as StatutEcheance | '')}>
            <option value="">Toutes les échéances</option>
            {(Object.keys(STATUT_LIB) as StatutEcheance[]).map((s) => <option key={s} value={s}>{STATUT_LIB[s]}</option>)}
          </select>
          <select className="border rounded px-2 py-1 text-sm" value={bfa} onChange={(e) => setBfa(e.target.value)}>
            <option value="">BFA : tous</option>
            <option value="oui">Avec BFA</option>
            <option value="non">Sans BFA</option>
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-3">Fournisseur</th>
                <th className="py-2 pr-3">Acheteur</th>
                <th className="py-2 pr-3">Type d’accord</th>
                <th className="py-2 pr-3">Début</th>
                <th className="py-2 pr-3">Fin</th>
                <th className="py-2 pr-3">Échéance</th>
                <th className="py-2 pr-3 text-center">BFA</th>
                <th className="py-2 pr-3 text-right">CA {ANNEE - 1}</th>
                <th className="py-2 pr-3 text-right">CA {ANNEE}</th>
                <th className="py-2 text-right">Évol.</th>
              </tr>
            </thead>
            <tbody>
              {filtrees.map((x) => {
                const c = x.c
                const ev = x.ca ? pct(x.ca.ca26, x.ca.ca25eq) : null
                const ouv = ouvert === c.id
                return (
                  <Fragment key={c.id}>
                    <tr className="border-b border-slate-100 align-top hover:bg-slate-50 cursor-pointer" onClick={() => setOuvert(ouv ? null : c.id)}>
                      <td className="py-1.5 pr-3">
                        <div className="font-medium">{c.nom}</div>
                        <div className="text-[11px] text-slate-400">{c.famille ?? ''}{c.aVerifier ? ' · ⚠ à vérifier' : ''}</div>
                      </td>
                      <td className="py-1.5 pr-3 text-xs">{c.acheteur ?? <span className="text-slate-400">Non attribué</span>}</td>
                      <td className="py-1.5 pr-3 text-xs">{c.typeAccord ?? '—'}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap text-xs">{fmtDate(c.debut) || (c.debutAnnee ? String(c.debutAnnee) : c.debutTexte ?? '—')}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap text-xs">{fmtDate(c.fin) || c.finTexte || '—'}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap"><span className={`px-2 py-0.5 rounded-full text-xs ${STATUT_STYLE[x.statut]}`}>{x.jours != null && x.jours >= 0 && x.jours <= 180 ? `${x.jours} j` : STATUT_LIB[x.statut]}</span></td>
                      <td className="py-1.5 pr-3 text-center">{c.bfa ? '✔' : ''}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{x.ca ? fmt(x.ca.ca25) : '—'}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{x.ca ? fmt(x.ca.ca26) : '—'}</td>
                      <td className={`py-1.5 text-right tabular-nums ${couleurEvol(ev)}`}>{fmtPct(ev)}</td>
                    </tr>
                    {ouv && (
                      <tr className="bg-slate-50 border-b border-slate-100">
                        <td colSpan={10} className="px-3 py-3 text-xs space-y-2">
                          <div className="grid md:grid-cols-3 gap-3">
                            <div><span className="text-slate-500">N° fournisseur :</span> {c.nfr.length ? c.nfr.join(', ') : '—'}{x.ca && x.ca.nomsJournal.length > 0 && <div className="text-slate-400">{x.ca.nomsJournal.slice(0, 6).map((n) => (
                              <button key={n} className="underline mr-2" onClick={(e) => { e.stopPropagation(); onZoom?.(n) }}>{n}</button>
                            ))}</div>}</div>
                            <div><span className="text-slate-500">Conditions de paiement :</span> {c.paiement ?? '—'}</div>
                            <div><span className="text-slate-500">Reconduction automatique :</span> {c.reconduction ?? '—'} · <span className="text-slate-500">Dénonciation :</span> {fmtDate(c.denonciation) || c.denonciationTexte || '—'}</div>
                            <div><span className="text-slate-500">Document :</span> {c.format ?? '—'}{c.lien ? ` (${c.lien})` : ''}</div>
                            <div className="md:col-span-2"><span className="text-slate-500">Conditions logistiques :</span> {c.logistique ?? '—'}</div>
                          </div>
                          {c.remarques && <div><span className="text-slate-500">Statut / remarques :</span> {c.remarques}</div>}
                          {c.noteExploitation && <div><span className="text-slate-500">Note :</span> {c.noteExploitation}</div>}
                          {c.lignesBfa.length > 0 && (
                            <div>
                              <div className="text-slate-500 mb-1">BFA par palier</div>
                              <table className="text-xs border-collapse">
                                <tbody>
                                  {c.lignesBfa.map((b, i) => (
                                    <tr key={i} className="border-b border-slate-200">
                                      <td className="pr-3 py-0.5">{b.remarque ?? 'BFA'}</td>
                                      <td className="pr-3 py-0.5">{b.seuils.map((s, k) => `${b.uniteSeuil === 'CHF' ? fmt(s) : s} ${b.uniteSeuil ?? ''}→${b.taux[k] ?? '?'} ${b.uniteTaux ?? ''}`).join(' · ')}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                          {x.rappels.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {x.rappels.map((r, i) => <span key={i} className={`px-2 py-0.5 rounded-full ${NIVEAU_STYLE[r.niveau]}`}>{r.texte}</span>)}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-400">Clic sur une ligne = détail (conditions, BFA par palier, rappels). CA des contrats sans n° fournisseur rattaché : « — ».</p>
      </div>

      {/* ---- Tableaux de bord d'évolution ---- */}
      <h3 className="text-lg font-semibold pt-2">Évolution</h3>
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="card">
          <div className="text-xs uppercase text-slate-500 mb-1">CA des contrats : cumul mensuel {ANNEE} vs {ANNEE - 1}</div>
          <CumulChart series={series} mois={MOIS_COURTS} />
        </div>
        <div className="card">
          <div className="text-xs uppercase text-slate-500 mb-2">Échéancier des contrats (par mois de fin)</div>
          <BarresH lignes={echeancier.map((e) => ({ label: `${libMoisEch(e.k)} · ${e.n} contrat(s)`, valeur: e.ca }))} couleur="#f59e0b" />
          <p className="text-[11px] text-slate-400 mt-1">Barre = CA {ANNEE} des contrats qui se terminent ce mois-là.</p>
        </div>
        <div className="card">
          <div className="text-xs uppercase text-slate-500 mb-2">Plus fortes hausses de CA ({libPeriode} vs {ANNEE - 1})</div>
          <table className="w-full text-sm"><tbody>
            {hausses.map((x) => (
              <tr key={x.nom} className="border-b border-slate-100"><td className="py-1">{x.nom}</td><td className="py-1 text-right tabular-nums text-green-700">+{fmt(x.diff)}</td><td className="py-1 text-right tabular-nums text-green-700 w-20">{fmtPct(x.ev)}</td></tr>
            ))}
          </tbody></table>
        </div>
        <div className="card">
          <div className="text-xs uppercase text-slate-500 mb-2">Plus fortes baisses de CA ({libPeriode} vs {ANNEE - 1})</div>
          <table className="w-full text-sm"><tbody>
            {baisses.map((x) => (
              <tr key={x.nom} className="border-b border-slate-100"><td className="py-1">{x.nom}</td><td className="py-1 text-right tabular-nums text-red-600">{fmt(x.diff)}</td><td className="py-1 text-right tabular-nums text-red-600 w-20">{fmtPct(x.ev)}</td></tr>
            ))}
          </tbody></table>
        </div>
        <div className="card">
          <div className="text-xs uppercase text-slate-500 mb-2">Par acheteur : CA {ANNEE} et évolution</div>
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-slate-400 text-left"><th>Acheteur</th><th className="text-right">Contrats</th><th className="text-right">CA {ANNEE - 1}*</th><th className="text-right">CA {ANNEE}</th><th className="text-right">Évol.</th></tr></thead>
            <tbody>
              {parAcheteur.map((x) => (
                <tr key={x.k} className="border-b border-slate-100"><td className="py-1">{x.k}</td><td className="py-1 text-right tabular-nums">{x.n}</td><td className="py-1 text-right tabular-nums">{fmt(x.prev)}</td><td className="py-1 text-right tabular-nums">{fmt(x.cur)}</td><td className={`py-1 text-right tabular-nums ${couleurEvol(pct(x.cur, x.prev))}`}>{fmtPct(pct(x.cur, x.prev))}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px] text-slate-400 mt-1">* même période que {ANNEE}.</p>
        </div>
        <div className="card">
          <div className="text-xs uppercase text-slate-500 mb-2">Par type d’accord : CA {ANNEE} et évolution</div>
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-slate-400 text-left"><th>Type d’accord</th><th className="text-right">Contrats</th><th className="text-right">CA {ANNEE}</th><th className="text-right">Évol.</th></tr></thead>
            <tbody>
              {parType.map((x) => (
                <tr key={x.k} className="border-b border-slate-100"><td className="py-1">{x.k}</td><td className="py-1 text-right tabular-nums">{x.n}</td><td className="py-1 text-right tabular-nums">{fmt(x.cur)}</td><td className={`py-1 text-right tabular-nums ${couleurEvol(pct(x.cur, x.prev))}`}>{fmtPct(pct(x.cur, x.prev))}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card lg:col-span-2">
          <div className="text-xs uppercase text-slate-500 mb-2">Situation des échéances (nombre de contrats)</div>
          <BarresH lignes={parStatut.filter((x) => x.n > 0).map((x) => ({ label: STATUT_LIB[x.s], valeur: x.n }))} couleur="#4f46e5" />
        </div>
      </div>
      <p className="text-[11px] text-slate-400">
        Reste à faire côté données : {lignesTab.filter((x) => x.c.nfr.length === 0).map((x) => x.c.nom).join(', ') || 'aucun contrat sans n° fournisseur'} (aucun n° trouvé dans les journaux). Jours restants calculés au {fmtDate(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`)}.
      </p>
    </div>
  )
}
