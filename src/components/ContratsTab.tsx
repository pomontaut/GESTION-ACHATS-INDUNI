import { useEffect, useMemo, useState } from 'react'
import { loadGroupesFournisseurs } from '../data/depenses'
import type { GroupeFournisseur } from '../data/depenses'
import { SEUIL_CANDIDAT_CHF, calculContrats } from '../data/analyseContrat'
import type { StatutContrat } from '../data/analyseContrat'
import { entiteLabel } from '../data/palette'
import { variation } from '../data/spend'
import { usePeriodeSpend } from '../data/usePeriodeSpend'
import { dateFichier, exportXlsx } from '../lib/exportExcel'
import DepenseSousContrat from './DepenseSousContrat'

// Analyse contrat : où la dépense est couverte par un accord, où elle ne l'est pas alors qu'elle le mériterait,
// et quels contrats ne vivent plus. Périmètre commun (entité + année) ; comparaison à période égale.
// Rien d'estimé : uniquement les journaux de dépense et la liste des contrats (aucun gain « théorique » inventé).

const fmt = (v: number) => Math.round(v).toLocaleString('fr-CH')
const pc = (v: number) => `${v.toLocaleString('fr-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`

const STATUTS: Record<StatutContrat, { label: string; classe: string; aide: string }> = {
  nouveau: { label: 'Nouveau', classe: 'bg-sky-100 text-sky-700', aide: "Contrat de l'année en cours, déjà utilisé" },
  actif: { label: 'Actif', classe: 'bg-green-100 text-green-700', aide: 'Dépense sur la période' },
  baisse: { label: '▼ En baisse', classe: 'bg-amber-100 text-amber-700', aide: "Dépense en recul d'au moins 30 % (et 10'000 CHF) par rapport à N-1" },
  arret: { label: 'Plus utilisé', classe: 'bg-red-100 text-red-700', aide: "Dépense N-1, plus rien sur la période : l'accord n'est plus exploité" },
  aucune: { label: 'Aucune dépense', classe: 'bg-slate-200 text-slate-700', aide: "Aucune dépense au journal sur la période : contrat jamais utilisé ou fournisseur non retrouvé" },
}

function Bloc({ titre, aide, onExcel, children }: { titre: string; aide?: string; onExcel?: () => void; children: React.ReactNode }) {
  return (
    <div className="card">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-1">
        <h3 className="font-semibold">{titre}</h3>
        {onExcel && (
          <button className="px-2 py-0.5 rounded-full text-xs font-medium border border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100" onClick={onExcel}>
            ⬇ Excel
          </button>
        )}
      </div>
      {aide && <p className="text-xs text-slate-500 mb-3">{aide}</p>}
      {children}
    </div>
  )
}

export default function ContratsTab({ onZoom }: { onZoom?: (nom: string) => void }) {
  const P = usePeriodeSpend()
  const r = useMemo(() => (P.charge ? calculContrats(P) : null), [P])
  const [filtreStatut, setFiltreStatut] = useState<StatutContrat | ''>('')
  const [familleCand, setFamilleCand] = useState('')
  const [groupes, setGroupes] = useState<GroupeFournisseur[]>([])
  useEffect(() => { loadGroupesFournisseurs().then(setGroupes) }, [])
  if (!r) return <p className="text-sm text-slate-500">Chargement de l'analyse contrat…</p>

  const { comparer, libPeriode, libPrev, entite } = P
  const pts = r.taux != null && r.tauxPrev != null && comparer ? r.taux - r.tauxPrev : null
  const ctx = `${entite ? entiteLabel(entite) : 'Toutes entités'} · ${libPeriode}${comparer ? ` vs ${libPrev}` : ''}`

  // ---- Lecture : constats chiffrés issus des données (pas d'interprétation hors données) ----
  const lecture: string[] = []
  if (r.taux != null) {
    lecture.push(`${pc(r.taux)} de la dépense (${fmt(r.cCur)} CHF sur ${fmt(r.totCur)}) est sous contrat${pts != null ? ` : ${pts >= 0 ? '+' : ''}${pts.toLocaleString('fr-CH', { maximumFractionDigits: 1 })} pt vs ${libPrev}` : ''}.`)
  }
  if (r.candidats.length) {
    const top = r.candidats[0]
    lecture.push(`${r.candidats.length} fournisseur(s) hors contrat dépassent ${fmt(SEUIL_CANDIDAT_CHF)} CHF chaque année depuis 3 ans : ${fmt(r.candidatsMontant)} CHF, soit ${r.horsTotal > 0 ? pc((r.candidatsMontant / r.horsTotal) * 100) : '—'} de la dépense hors contrat. Le plus important : ${top.nom} (${fmt(top.cur)} CHF, ${pc(top.partFamille)} de sa famille « ${top.famille} »).`)
  }
  const peuCouvertes = r.familles.filter((x) => x.total >= 500000 && x.contrat / x.total < 0.1)
  if (peuCouvertes.length) {
    lecture.push(`Familles de plus de 500'000 CHF couvertes à moins de 10 % : ${peuCouvertes.slice(0, 4).map((x) => `${x.famille} (${fmt(x.total)} CHF)`).join(', ')}.`)
  }
  const aSurveiller = r.lignesContrat.filter((x) => x.statut === 'arret' || x.statut === 'baisse' || x.statut === 'aucune')
  if (aSurveiller.length) {
    const n = (s: StatutContrat) => aSurveiller.filter((x) => x.statut === s).length
    lecture.push(`Contrats à surveiller : ${n('arret')} plus utilisé(s), ${n('baisse')} en baisse, ${n('aucune')} sans aucune dépense.`)
  }

  const candidatsVus = r.candidats.filter((x) => !familleCand || x.famille === familleCand)
  const familleCandOptions = [...new Set(r.candidats.map((x) => x.famille))].sort()
  const surveiller = r.lignesContrat
    .filter((x) => (filtreStatut ? x.statut === filtreStatut : x.statut !== 'actif'))
    .sort((a, b) => b.prev - a.prev || a.contrat.localeCompare(b.contrat))

  const exportCandidats = () => {
    const groupeDe = (nfr: number) => groupes.find((g) => g.membres.some((m) => m.nfr === nfr))?.nom ?? ''
    const [a0, a1, a2] = r.candidats[0]?.ans ?? ['', '', '']
    const evo = (c: number, p: number) => (p > 0 ? Math.round(((c - p) / p) * 1000) / 10 : null)
    const pm = (ca: number, fac: number) => (fac > 0 ? Math.round(ca / fac) : null)
    exportXlsx(`candidats_contrat_${dateFichier()}`, [
      {
        nom: 'À contractualiser',
        lignes: [
          [`Fournisseurs hors contrat avec au moins ${fmt(SEUIL_CANDIDAT_CHF)} CHF HT par an sur ${a2}-${a1}-${a0} — ${ctx}`],
          [
            'N° fournisseur', 'Fournisseur', 'Famille', `CA HT ${libPeriode}`, `CA HT ${a1}`, `CA HT ${a2}`,
            `Évolution ${libPeriode} vs ${libPrev} (%)`, `Évolution ${a1} vs ${a2} (%)`,
            `% du CA total ${a0}`, `% du CA total ${a1}`, `% du CA total ${a2}`,
            'Multi-entités', 'Groupe', `Chantiers ${a0}`, `Chantiers ${a1}`, `Chantiers ${a2}`,
            `Panier moyen ${a0}`, `Panier moyen ${a1}`, `Panier moyen ${a2}`, 'Part de sa famille %', 'Entités',
          ],
          ...r.candidats.map((x) => [
            x.nfr, x.nom, x.famille, Math.round(x.ca[0]), Math.round(x.ca[1]), Math.round(x.ca[2]),
            comparer ? evo(x.ca[0], x.prev) : null, evo(x.ca[1], x.ca[2]),
            Math.round(x.partCa[0] * 100) / 100, Math.round(x.partCa[1] * 100) / 100, Math.round(x.partCa[2] * 100) / 100,
            x.entites.length > 1 ? 'Oui' : 'Non', groupeDe(x.nfr), x.chantiers[0], x.chantiers[1], x.chantiers[2],
            pm(x.ca[0], x.factures[0]), pm(x.ca[1], x.factures[1]), pm(x.ca[2], x.factures[2]),
            Math.round(x.partFamille * 10) / 10, x.entites.map(entiteLabel).join(', '),
          ] as (string | number | null)[]),
        ],
      },
    ])
  }
  const exportFamilles = () =>
    exportXlsx(`couverture_familles_${dateFichier()}`, [
      {
        nom: 'Couverture par famille',
        lignes: [
          [`Couverture contractuelle par famille d'achat — ${ctx}`],
          ["Famille d'achat", 'Dépense HT', 'Sous contrat', 'Taux de couverture %', 'Fournisseurs hors contrat', `dont ≥ ${SEUIL_CANDIDAT_CHF} CHF`],
          ...r.familles.map((x) => [x.famille, Math.round(x.total), Math.round(x.contrat), x.total > 0 ? Math.round((x.contrat / x.total) * 1000) / 10 : null, x.nbHors, x.nbCandidats] as (string | number | null)[]),
        ],
      },
    ])
  // Contrats en forte progression : +30 % et au moins 10'000 CHF d'écart vs N-1 (même règle que « Hausse » dans Analyse fournisseurs).
  const progression = comparer
    ? r.lignesContrat
        .filter((x) => x.prev > 0 && x.cur >= x.prev * 1.3 && x.cur - x.prev >= 10000)
        .map((x) => ({ ...x, ecart: x.cur - x.prev, evo: ((x.cur - x.prev) / x.prev) * 100 }))
        .sort((a, b) => b.ecart - a.ecart)
    : []
  const exportProgression = () =>
    exportXlsx(`contrats_progression_${dateFichier()}`, [
      {
        nom: 'Forte progression',
        lignes: [
          [`Contrats en forte progression (≥ +30 % et ≥ 10'000 CHF) — ${ctx}`],
          ['Contrat', 'N° fournisseur', `Montant HT ${libPeriode}`, `Montant HT ${libPrev}`, 'Écart CHF', 'Évolution %'],
          ...progression.map((x) => [x.contrat, x.nfr.join(' / '), Math.round(x.cur), Math.round(x.prev), Math.round(x.ecart), Math.round(x.evo * 10) / 10] as (string | number | null)[]),
        ],
      },
    ])
  const exportSurveiller = () =>
    exportXlsx(`contrats_a_surveiller_${dateFichier()}`, [
      {
        nom: 'Contrats',
        lignes: [
          [`Contrats : statut — ${ctx}`],
          ['Contrat', 'N° fournisseur', 'Statut', `Montant HT ${libPeriode}`, comparer ? `Montant ${libPrev}` : '', 'Depuis'],
          ...r.lignesContrat.map((x) => [x.contrat, x.nfr.join(' / '), STATUTS[x.statut].label, Math.round(x.cur), comparer ? Math.round(x.prev) : null, x.depuis] as (string | number | null)[]),
        ],
      },
    ])

  const tuile = (label: string, val: string, sous: string, ev?: string | null, bon = true) => (
    <div className="card text-center py-4">
      <div className="text-2xl font-bold text-indigo-600 whitespace-nowrap">
        {val}
        {ev && <span className="ml-2 text-xs font-semibold align-middle" style={{ color: bon ? '#15803d' : '#b91c1c' }}>{ev}</span>}
      </div>
      <div className="text-xs text-slate-500 mt-1">{label}</div>
      <div className="text-[11px] text-slate-400">{sous}</div>
    </div>
  )
  const maxTaux = Math.max(1, ...r.parAnnee.map((a) => (a.total > 0 ? (a.contrat / a.total) * 100 : 0)))

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">
        <strong>{libPeriode}</strong>
        {comparer ? ` comparé à ${libPrev} (même période)` : ''} — {entite ? entiteLabel(entite) : 'toutes entités'} — montants HT.
      </p>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {tuile('Couverture contractuelle', r.taux != null ? pc(r.taux) : '—', comparer && r.tauxPrev != null ? `${libPrev} : ${pc(r.tauxPrev)}` : 'part de la dépense sous contrat', pts != null ? `${pts >= 0 ? '+' : ''}${pts.toLocaleString('fr-CH', { maximumFractionDigits: 1 })} pt` : null, (pts ?? 0) >= 0)}
        {tuile('Dépense sous contrat', fmt(r.cCur), comparer ? `${libPrev} : ${fmt(r.cPrev)} CHF` : 'CHF HT', comparer && variation(r.cCur, r.cPrev) != null ? `${variation(r.cCur, r.cPrev)! > 0 ? '+' : ''}${variation(r.cCur, r.cPrev)!.toLocaleString('fr-CH', { maximumFractionDigits: 1 })} %` : null, (variation(r.cCur, r.cPrev) ?? 0) >= 0)}
        {tuile('Contrats actifs', `${r.nbActifs} / ${r.nbContrats}`, `${r.nbContrats - r.nbActifs} sans dépense sur la période`)}
        {tuile('Hors contrat', fmt(r.horsTotal), `${fmt(r.nbHors)} fournisseurs · dont ${r.candidats.length} ≥ ${fmt(SEUIL_CANDIDAT_CHF)} CHF`)}
      </div>

      {lecture.length > 0 && (
        <div className="card border-indigo-200 bg-indigo-50/40">
          <h3 className="font-semibold mb-1">Lecture</h3>
          <ul className="text-sm text-slate-700 space-y-1 list-disc pl-5">
            {lecture.map((t, i) => <li key={i}>{t}</li>)}
          </ul>
          <p className="text-[11px] text-slate-400 mt-2">Constats calculés sur les journaux de dépense ; aucun gain ni prix théorique n'est estimé.</p>
        </div>
      )}

      <Bloc
        titre="Fournisseurs hors contrat à fort volume"
        aide={`Fournisseurs sans contrat dont la dépense atteint ${fmt(SEUIL_CANDIDAT_CHF)} CHF HT chaque année sur les 3 dernières années (récurrence) : premiers candidats à un accord-cadre. Le poids dans la famille indique le levier de négociation.`}
        onExcel={r.candidats.length ? exportCandidats : undefined}
      >
        {r.candidats.length > 0 && (
          <label className="flex items-center gap-2 text-xs text-slate-500 mb-2">
            Famille
            <select className="input !w-64 !py-1" value={familleCand} onChange={(e) => setFamilleCand(e.target.value)}>
              <option value="">Toutes ({r.candidats.length})</option>
              {familleCandOptions.map((f) => <option key={f} value={f}>{f} ({r.candidats.filter((x) => x.famille === f).length})</option>)}
            </select>
            <span>{fmt(candidatsVus.reduce((s, x) => s + x.cur, 0))} CHF</span>
          </label>
        )}
        {r.candidats.length === 0 ? (
          <p className="text-sm text-slate-500">Aucun fournisseur hors contrat n'atteint ce seuil trois années de suite.</p>
        ) : (
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200 sticky top-0 bg-white">
                  <th className="py-1.5 px-2">Fournisseur</th>
                  <th className="py-1.5 px-2">Famille</th>
                  <th className="py-1.5 px-2 text-right">{libPeriode}</th>
                  {comparer && <th className="py-1.5 px-2 text-right">{r.candidats[0]?.ans[1]}</th>}
                  {comparer && <th className="py-1.5 px-2 text-right">{r.candidats[0]?.ans[2]}</th>}
                  <th className="py-1.5 px-2 text-right">Part de la famille</th>
                  <th className="py-1.5 px-2">Entités</th>
                  <th className="py-1.5 px-2 text-right">Chantiers</th>
                </tr>
              </thead>
              <tbody>
                {candidatsVus.slice(0, 50).map((x) => (
                  <tr key={x.nfr} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="py-1 px-2">{onZoom ? <button className="hover:text-indigo-600 hover:underline text-left" onClick={() => onZoom(x.nom)}>{x.nom}</button> : x.nom}</td>
                    <td className="py-1 px-2 text-slate-500">{x.famille}</td>
                    <td className="py-1 px-2 text-right tabular-nums font-medium">{fmt(x.cur)}</td>
                    {comparer && <td className="py-1 px-2 text-right tabular-nums text-slate-500">{fmt(x.ca[1])}</td>}
                    {comparer && <td className="py-1 px-2 text-right tabular-nums text-slate-500">{fmt(x.ca[2])}</td>}
                    <td className="py-1 px-2 text-right tabular-nums text-slate-500">{pc(x.partFamille)}</td>
                    <td className="py-1 px-2 text-slate-500">{x.entites.map(entiteLabel).join(', ') || '—'}</td>
                    <td className="py-1 px-2 text-right tabular-nums text-slate-500">{x.nbChantiers}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {candidatsVus.length > 50 && <p className="text-[11px] text-slate-400 mt-1">50 premiers sur {candidatsVus.length} : l'Excel contient la liste complète.</p>}
          </div>
        )}
      </Bloc>

      <Bloc titre="Couverture par famille d'achat" aide="Part de la dépense de chaque famille couverte par un contrat : repère les familles sans accord malgré un volume important." onExcel={exportFamilles}>
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-200 sticky top-0 bg-white">
                <th className="py-1.5 px-2">Famille</th>
                <th className="py-1.5 px-2 text-right">Dépense</th>
                <th className="py-1.5 px-2 text-right">Sous contrat</th>
                <th className="py-1.5 px-2 w-44">Couverture</th>
                <th className="py-1.5 px-2 text-right">Hors contrat</th>
                <th className="py-1.5 px-2 text-right">dont ≥ {fmt(SEUIL_CANDIDAT_CHF)}</th>
              </tr>
            </thead>
            <tbody>
              {r.familles.map((x) => {
                const t = x.total > 0 ? (x.contrat / x.total) * 100 : 0
                return (
                  <tr key={x.famille} className="border-b border-slate-100">
                    <td className="py-1 px-2">{x.famille}</td>
                    <td className="py-1 px-2 text-right tabular-nums">{fmt(x.total)}</td>
                    <td className="py-1 px-2 text-right tabular-nums">{fmt(x.contrat)}</td>
                    <td className="py-1 px-2">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 bg-slate-100 rounded"><div className="h-2 rounded bg-indigo-500" style={{ width: `${Math.max(0, Math.min(100, t))}%` }} /></div>
                        <span className="tabular-nums w-12 text-right text-slate-600">{pc(t)}</span>
                      </div>
                    </td>
                    <td className="py-1 px-2 text-right tabular-nums text-slate-500">{x.nbHors} fourn.</td>
                    <td className="py-1 px-2 text-right tabular-nums text-slate-500">{x.nbCandidats || '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Bloc>

      <Bloc
        titre="Contrats à surveiller"
        aide="Un contrat qui n'est plus utilisé ou dont la dépense recule peut signaler un accord non exploité (ristourne, prix) ou un fournisseur contourné. Filtrez par statut."
        onExcel={exportSurveiller}
      >
        <div className="flex flex-wrap gap-1.5 mb-3">
          {(['arret', 'baisse', 'aucune', 'nouveau', 'actif'] as StatutContrat[]).map((s) => {
            const n = r.lignesContrat.filter((x) => x.statut === s).length
            return (
              <button
                key={s}
                title={STATUTS[s].aide}
                className={`px-2 py-0.5 rounded-full text-xs font-medium border ${filtreStatut === s ? 'border-indigo-600 ring-1 ring-indigo-600' : 'border-transparent'} ${STATUTS[s].classe}`}
                onClick={() => setFiltreStatut(filtreStatut === s ? '' : s)}
              >
                {STATUTS[s].label} · {n}
              </button>
            )
          })}
        </div>
        {surveiller.length === 0 ? (
          <p className="text-sm text-slate-500">Aucun contrat à signaler.</p>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200 sticky top-0 bg-white">
                  <th className="py-1.5 px-2">Contrat</th>
                  <th className="py-1.5 px-2">Statut</th>
                  <th className="py-1.5 px-2 text-right">{libPeriode}</th>
                  {comparer && <th className="py-1.5 px-2 text-right">{libPrev}</th>}
                </tr>
              </thead>
              <tbody>
                {surveiller.map((x) => (
                  <tr key={x.contrat} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="py-1 px-2">{onZoom && x.nom ? <button className="hover:text-indigo-600 hover:underline text-left" onClick={() => onZoom(x.nom!)}>{x.contrat}</button> : x.contrat}{x.depuis ? <span className="text-[10px] text-slate-400"> · depuis {x.depuis}</span> : null}</td>
                    <td className="py-1 px-2"><span className={`text-[10px] font-semibold rounded px-1.5 py-0.5 ${STATUTS[x.statut].classe}`}>{STATUTS[x.statut].label}</span></td>
                    <td className="py-1 px-2 text-right tabular-nums">{fmt(x.cur)}</td>
                    {comparer && <td className="py-1 px-2 text-right tabular-nums text-slate-500">{x.prev ? fmt(x.prev) : '—'}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Bloc>

      {comparer && (
        <Bloc
          titre="Contrats en forte progression"
          aide="Fournisseurs sous contrat dont la dépense progresse d'au moins 30 % (et 10'000 CHF) par rapport à la même période de l'année précédente : volumes à valoriser dans l'accord (remises de volume, prix)."
          onExcel={progression.length ? exportProgression : undefined}
        >
          {progression.length === 0 ? (
            <p className="text-sm text-slate-500">Aucun contrat en forte progression sur la période.</p>
          ) : (
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="text-left text-slate-500 border-b border-slate-200 sticky top-0 bg-white">
                    <th className="py-1.5 px-2">Contrat</th>
                    <th className="py-1.5 px-2 text-right">{libPeriode}</th>
                    <th className="py-1.5 px-2 text-right">{libPrev}</th>
                    <th className="py-1.5 px-2 text-right">Écart</th>
                    <th className="py-1.5 px-2 text-right">Évolution</th>
                  </tr>
                </thead>
                <tbody>
                  {progression.map((x) => (
                    <tr key={x.contrat} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="py-1 px-2">{onZoom && x.nom ? <button className="hover:text-indigo-600 hover:underline text-left" onClick={() => onZoom(x.nom!)}>{x.contrat}</button> : x.contrat}{x.depuis ? <span className="text-[10px] text-slate-400"> · depuis {x.depuis}</span> : null}</td>
                      <td className="py-1 px-2 text-right tabular-nums font-medium">{fmt(x.cur)}</td>
                      <td className="py-1 px-2 text-right tabular-nums text-slate-500">{fmt(x.prev)}</td>
                      <td className="py-1 px-2 text-right tabular-nums text-green-600">+{fmt(x.ecart)}</td>
                      <td className="py-1 px-2 text-right tabular-nums font-semibold text-green-600">▲ +{pc(x.evo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Bloc>
      )}

      <Bloc titre="Évolution de la couverture par année" aide="Part de la dépense sous contrat chaque année (contrat en vigueur l'année de la dépense ; 2026 partielle).">
        <table className="w-full text-xs border-collapse">
          <tbody>
            {r.parAnnee.map((a) => {
              const t = a.total > 0 ? (a.contrat / a.total) * 100 : 0
              return (
                <tr key={a.annee} className="border-b border-slate-100">
                  <td className="py-1 px-2 w-16">{a.annee}</td>
                  <td className="py-1 px-2">
                    <div className="h-2.5 bg-slate-100 rounded"><div className="h-2.5 rounded bg-indigo-500" style={{ width: `${(t / maxTaux) * 100}%` }} /></div>
                  </td>
                  <td className="py-1 px-2 text-right tabular-nums w-16 font-medium">{pc(t)}</td>
                  <td className="py-1 px-2 text-right tabular-nums w-40 text-slate-500">{fmt(a.contrat)} / {fmt(a.total)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Bloc>

      <DepenseSousContrat onZoom={onZoom} />
    </div>
  )
}
