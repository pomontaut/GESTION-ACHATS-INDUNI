import { useEffect, useMemo, useState } from 'react'
import type { DepenseBucketStats, DepenseDocument, DepenseFournisseur, DepensesGlobal, DepenseTranche } from '../data/depenses'
import {
  anneeComptable,
  anneesSignificatives,
  computeBucketStats,
  computeTranches,
  formatCurrency,
  loadDepensesFournisseurs,
  loadDepensesGlobal,
  pct,
} from '../data/depenses'
import { entiteLabel, secteurColor } from '../data/palette'
import { dateFichier, exportXlsx } from '../lib/exportExcel'
import { Camembert } from './DepenseCharts'
import { useFiltresSpend } from './FiltresSpend'
import DepenseParMois from './DepenseParMois'
import { usePeriodeSpend } from '../data/usePeriodeSpend'
import { MOIS_COURTS, totaux, variation } from '../data/spend'
import type { LigneSpend } from '../data/spend'

function StatTile({
  label,
  value,
  sub,
  tone,
  title,
  extra,
}: {
  label: string
  value: string
  sub?: string
  tone?: 'good' | 'warning' | 'critical'
  /** Infobulle native au survol (ex. détail des exclusions du reporting). */
  title?: string
  /** Lignes d'évolution sous le chiffre. */
  extra?: React.ReactNode
}) {
  const toneClass =
    tone === 'good' ? 'text-green-600' : tone === 'warning' ? 'text-amber-600' : tone === 'critical' ? 'text-red-600' : 'text-indigo-600'
  return (
    <div className={`card text-center py-4 ${title ? 'cursor-help' : ''}`} title={title}>
      <div className={`text-2xl font-bold ${toneClass}`}>{value}</div>
      <div className="text-xs text-slate-500 mt-1">{label}</div>
      {sub && <div className="text-[11px] text-slate-400 mt-0.5">{sub}</div>}
      {extra}
    </div>
  )
}

function Evo({ v }: { v: number | null }) {
  if (v == null) return <span className="text-slate-300">—</span>
  const hausse = v >= 0
  return (
    <span className={`font-semibold whitespace-nowrap ${hausse ? 'text-green-600' : 'text-red-600'}`}>
      {hausse ? '▲ +' : '▼ −'}{Math.abs(v).toLocaleString('fr-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %
    </span>
  )
}

/** Sous un chiffre de tuile : évolution à période égale vs N-1, puis chiffre du dernier mois, vs mois précédent et vs même mois N-1. */
function EvolutionsTuile({ P, mesure, format }: { P: ReturnType<typeof usePeriodeSpend>; mesure: (l: LigneSpend[]) => number; format: (v: number) => string }) {
  const { base, comparer, an, moisMax, dansCur, dansPrev, libPrev, charge } = P
  const r = useMemo(() => {
    if (!charge || !comparer) return null
    const mois = (a: string, m: number) => mesure(base.filter((l) => l.annee === a && l.mois === m))
    const cur = mesure(base.filter(dansCur))
    const prev = mesure(base.filter(dansPrev))
    return { vPeriode: variation(cur, prev), m: mois(an, moisMax) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, comparer, an, moisMax, charge])
  if (!r) return null
  return (
    <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-500 whitespace-nowrap">
      <div>vs {libPrev} : <Evo v={r.vPeriode} /></div>
      <div className="font-medium text-slate-600">{MOIS_COURTS[moisMax]} {an} : {format(r.m)}</div>
    </div>
  )
}

function ExcelBtn({ onClick }: { onClick: () => void }) {
  return (
    <button className="px-2 py-0.5 rounded-full text-xs font-medium border border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 whitespace-nowrap" onClick={onClick}>
      ⬇ Excel
    </button>
  )
}

/** En-tête de carte : titre + bouton d'export Excel. */
function CardHead({ titre, onExcel }: { titre: string; onExcel?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2 mb-1">
      <h3 className="font-semibold">{titre}</h3>
      {onExcel && <ExcelBtn onClick={onExcel} />}
    </div>
  )
}


function EntiteTable({ parEntite }: { parEntite: Record<string, DepenseBucketStats> }) {
  const rows = Object.entries(parEntite).sort((a, b) => b[1].montantTotal - a[1].montantTotal)
  const total = rows.reduce((s, [, v]) => s + v.montantTotal, 0)
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
            <th className="py-2 pr-3">Entité</th>
            <th className="py-2 pr-3">Montant</th>
            <th className="py-2 pr-3">% du total</th>
            <th className="py-2 pr-3">Documents</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([entite, v]) => (
            <tr key={entite} className="border-b border-slate-100">
              <td className="py-1.5 pr-3">
                <span
                  className="inline-block px-1.5 py-0.5 rounded text-[10px] font-medium text-white"
                  style={{ backgroundColor: secteurColor(entite) }}
                >
                  {entiteLabel(entite)}
                </span>
              </td>
              <td className="py-1.5 pr-3 font-medium">{formatCurrency(v.montantTotal)}</td>
              <td className="py-1.5 pr-3">{pct(v.montantTotal, total)}%</td>
              <td className="py-1.5 pr-3">{v.nbDocuments}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function AnneeTable({ parAnnee }: { parAnnee: Record<string, DepenseBucketStats> }) {
  // Masque les années à volume négligeable (ex. une poignée de documents isolés en 2019-2022
  // dans ce jeu de données) — polluaient le tableau sans être représentatives.
  const anneesAffichees = anneesSignificatives(parAnnee)
  const rows = anneesAffichees.map((a) => [a, parAnnee[a]] as const)
  const total = rows.reduce((s, [, v]) => s + v.montantTotal, 0)
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
            <th className="py-2 pr-3">Année</th>
            <th className="py-2 pr-3">Montant</th>
            <th className="py-2 pr-3">% du total</th>
            <th className="py-2 pr-3">Documents</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([annee, v]) => (
            <tr key={annee} className="border-b border-slate-100">
              <td className="py-1.5 pr-3 font-medium">{annee}</td>
              <td className="py-1.5 pr-3 font-medium">{formatCurrency(v.montantTotal)}</td>
              <td className="py-1.5 pr-3">{pct(v.montantTotal, total)}%</td>
              <td className="py-1.5 pr-3">{v.nbDocuments}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Famille d'achat = classification reprise de l'historique d'évaluation (FOURNISSEURS/
 * SOUS-TRAITANTS/TRANSPORTEURS/codes CFC...) par correspondance de nom — "Non classé" = jamais
 * évalué, pas une erreur. Sert au rapprochement CA/fournisseur/famille. */
function FamilleAchatTable({ parFamilleAchat }: { parFamilleAchat: Record<string, DepenseBucketStats> }) {
  const rows = Object.entries(parFamilleAchat).sort((a, b) => b[1].montantTotal - a[1].montantTotal)
  const total = rows.reduce((s, [, v]) => s + v.montantTotal, 0)
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
            <th className="py-2 pr-3">Famille d'achat</th>
            <th className="py-2 pr-3">Montant</th>
            <th className="py-2 pr-3">% du total</th>
            <th className="py-2 pr-3">Fournisseurs</th>
            <th className="py-2">Documents</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([famille, v]) => (
            <tr key={famille} className={`border-b border-slate-100 ${famille === 'Non classé' ? 'text-slate-400' : ''}`}>
              <td className="py-1.5 pr-3">{famille}</td>
              <td className="py-1.5 pr-3 font-medium">{formatCurrency(v.montantTotal)}</td>
              <td className="py-1.5 pr-3">{pct(v.montantTotal, total)}%</td>
              <td className="py-1.5 pr-3">{v.nbFournisseurs ?? '—'}</td>
              <td className="py-1.5">{v.nbDocuments}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TrancheTable({ tranches }: { tranches: DepenseTranche[] }) {
  let cumNb = 0, cumPctNb = 0, cumCa = 0, cumPctCa = 0
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
            <th className="py-2 pr-3">Tranche de montant</th>
            <th className="py-2 pr-3">Nb factures</th>
            <th className="py-2 pr-3">% du nombre</th>
            <th className="py-2 pr-3">Montant</th>
            <th className="py-2 pr-3">% du montant</th>
            <th className="py-2 pr-3">Nb cumulé</th>
            <th className="py-2">CA cumulé</th>
          </tr>
        </thead>
        <tbody>
          {tranches.map((t) => {
            cumNb += t.nbFactures
            cumCa += t.montantFactures
            cumPctNb += t.pctNb ?? 0
            cumPctCa += t.pctMontant ?? 0
            return (
            <tr key={t.label} className="border-b border-slate-100">
              <td className="py-1.5 pr-3 font-medium">{t.label}</td>
              <td className="py-1.5 pr-3">{t.nbFactures}</td>
              <td className="py-1.5 pr-3">{t.pctNb != null ? `${t.pctNb.toFixed(1)}%` : '—'}</td>
              <td className="py-1.5 pr-3">{formatCurrency(t.montantFactures)}</td>
              <td className="py-1.5 pr-3">{t.pctMontant != null ? `${t.pctMontant.toFixed(1)}%` : '—'}</td>
              <td className="py-1.5 pr-3">{cumNb} <span className="text-slate-400">({cumPctNb.toFixed(1)}%)</span></td>
              <td className="py-1.5">{formatCurrency(cumCa)} <span className="text-slate-400">({cumPctCa.toFixed(1)}%)</span></td>
            </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export default function DepenseTab({ onZoom }: { onZoom: (nom: string) => void }) {
  const [data, setData] = useState<DepensesGlobal | null>(null)
  const [fournisseurs, setFournisseurs] = useState<DepenseFournisseur[] | null>(null)
  // Périmètre commun à la section (barre du haut) ; repli sur un état local hors de la section.
  const partage = useFiltresSpend()
  const P = usePeriodeSpend()
  const [localEntite, setLocalEntite] = useState<string | null>(null)
  const [localAnnee, setLocalAnnee] = useState<string | null>(null)
  const selectedEntite = partage ? partage.entite || null : localEntite
  const selectedAnnee = partage ? (partage.annee === 'toutes' ? null : partage.annee || null) : localAnnee
  const setSelectedEntite = (v: string | null) => (partage ? partage.setEntite(v ?? '') : setLocalEntite(v))
  const setSelectedAnnee = (v: string | null) => (partage ? partage.setAnnee(v ?? 'toutes') : setLocalAnnee(v))

  useEffect(() => {
    loadDepensesGlobal().then(setData)
    loadDepensesFournisseurs().then(setFournisseurs)
  }, [])

  const anneesDisponibles = useMemo(() => (data ? anneesSignificatives(data.parAnnee) : []), [data])


  // Le filtre par entité et/ou par année s'applique aux tuiles d'analyse achat et au Top 20
  // fournisseurs/groupes — mais pas au détail par chantier ni aux tranches, qui restent "toutes
  // entités/années confondues". Un seul filtre actif : on réutilise directement les agrégats déjà
  // précalculés et légers (data.parEntite / data.parAnnee), chargés indépendamment de
  // `fournisseurs` (depensesFournisseurs.json, 50+ Mo, bien plus long à charger) — sinon les tuiles
  // retomberaient silencieusement sur le total non filtré tant que ce gros fichier n'est pas prêt.
  // Les deux filtres combinés à la fois sont le seul cas qui a besoin de recalculer depuis les
  // documents bruts (aucune table précalculée entité × année).
  const filtered = useMemo(() => {
    if (!fournisseurs || !selectedEntite || !selectedAnnee) return null
    const docs: typeof fournisseurs[number]['documents'] = []
    let nbFournisseurs = 0
    for (const f of fournisseurs) {
      let has = false
      for (const d of f.documents) {
        if (d.entite !== selectedEntite) continue
        if (anneeComptable(d) !== selectedAnnee) continue
        docs.push(d)
        has = true
      }
      if (has) nbFournisseurs++
    }
    return { docs, nbFournisseurs }
  }, [fournisseurs, selectedEntite, selectedAnnee])

  const g = useMemo(() => {
    if (selectedEntite && selectedAnnee) {
      if (!filtered) return undefined // encore en cours de chargement de fournisseurs
      return { ...computeBucketStats(filtered.docs, false), nbFournisseurs: filtered.nbFournisseurs }
    }
    if (selectedAnnee) return data?.parAnnee[selectedAnnee]
    if (selectedEntite) return data?.parEntite[selectedEntite]
    return data?.global
  }, [filtered, data, selectedEntite, selectedAnnee])

  const chantierPct = useMemo(
    () => (data && !selectedEntite && !selectedAnnee ? pct(data.chantier.montantTotal, data.global.montantTotal) : null),
    [data, selectedEntite, selectedAnnee],
  )
  const consortiumPct = useMemo(
    () => (data && !selectedEntite && !selectedAnnee ? pct(data.consortium.montantTotal, data.global.montantTotal) : null),
    [data, selectedEntite, selectedAnnee],
  )

  // ---- Périmètre commun à toutes les sections : entité ET année choisies (calculé depuis les documents) ----
  const entrees = useMemo(() => {
    if (!fournisseurs) return null
    const out: { d: DepenseDocument; f: DepenseFournisseur }[] = []
    for (const f of fournisseurs) {
      for (const d of f.documents) {
        if (selectedEntite && d.entite !== selectedEntite) continue
        if (selectedAnnee && anneeComptable(d) !== selectedAnnee) continue
        out.push({ d, f })
      }
    }
    return out
  }, [fournisseurs, selectedEntite, selectedAnnee])

  function grouper<K extends string>(cle: (e: { d: DepenseDocument; f: DepenseFournisseur }) => K | null) {
    const m = new Map<K, { d: DepenseDocument; f: DepenseFournisseur }[]>()
    for (const e of entrees ?? []) {
      const k = cle(e)
      if (k == null) continue
      const l = m.get(k)
      if (l) l.push(e)
      else m.set(k, [e])
    }
    return m
  }

  const parAnneeEff = useMemo<Record<string, DepenseBucketStats> | null>(() => {
    if (entrees) {
      const m = grouper((e) => anneeComptable(e.d))
      return Object.fromEntries([...m].map(([a, l]) => [a, computeBucketStats(l.map((e) => e.d))]))
    }
    return !selectedEntite && !selectedAnnee && data ? data.parAnnee : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entrees, data])

  const parEntiteEff = useMemo<Record<string, DepenseBucketStats> | null>(() => {
    if (entrees) {
      const m = grouper((e) => e.d.entite)
      return Object.fromEntries([...m].map(([en, l]) => [en, computeBucketStats(l.map((e) => e.d))]))
    }
    return !selectedEntite && !selectedAnnee && data ? data.parEntite : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entrees, data])

  const parFamilleEff = useMemo<Record<string, DepenseBucketStats> | null>(() => {
    if (entrees) {
      const m = grouper((e) => e.f.familleAchat || 'Non classé')
      return Object.fromEntries([...m].map(([fa, l]) => [fa, { ...computeBucketStats(l.map((e) => e.d), true), nbFournisseurs: new Set(l.map((e) => e.f.nfr)).size }]))
    }
    return !selectedEntite && !selectedAnnee && data ? data.parFamilleAchat : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entrees, data])

  const tranchesEff = useMemo(() => {
    if (entrees) return computeTranches(entrees.map((e) => e.d))
    return null
  }, [entrees])

  // ---- Exports Excel ----
  const contexteXls = [selectedEntite ? entiteLabel(selectedEntite) : 'Toutes entités', selectedAnnee ?? 'Toutes années'].join(' · ')
  function exportBuckets(nom: string, colonne: string, rows: [string, DepenseBucketStats][], total: number) {
    exportXlsx(`depense_${nom}_${dateFichier()}`, [
      {
        nom,
        lignes: [
          [contexteXls],
          [colonne, 'Montant CHF HT', '% du total', 'Documents'],
          ...rows.map(([k, v]) => [k, v.montantTotal, pct(v.montantTotal, total), v.nbDocuments] as (string | number | null)[]),
        ],
      },
    ])
  }

  if (!data || !g) {
    return <p className="text-sm text-slate-500">Chargement des données de dépense…</p>
  }

  const entites = Object.keys(data.parEntite).sort((a, b) => data.parEntite[b].montantTotal - data.parEntite[a].montantTotal)

  return (
    <div className="space-y-4">
      <div className="card bg-amber-50 border border-amber-200">
        <p className="text-xs text-amber-800">
          <strong>Méthodologie :</strong> tous les montants ci-dessous sont <strong>HT (hors TVA)</strong> : montant du journal
          comptable moins l'impôt préalable (TVA) de chaque document. Seules les charges d'achat du plan comptable sont comptées.
          Les délais et retards de paiement sont dans l'onglet « Paiement ».
        </p>
      </div>

      {!partage && (
        <>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs uppercase text-slate-500 mr-1">Analyse achat — entité</span>
        <button
          className="px-2 py-0.5 rounded-full text-xs font-medium border transition-colors"
          style={
            !selectedEntite
              ? { backgroundColor: '#0039A6', borderColor: '#0039A6', color: 'white' }
              : { backgroundColor: 'white', borderColor: '#e2e8f0', color: '#475569' }
          }
          onClick={() => setSelectedEntite(null)}
        >
          Toutes entités
        </button>
        {entites.map((entite) => (
          <button
            key={entite}
            className="px-2 py-0.5 rounded-full text-xs font-medium border transition-colors"
            style={
              selectedEntite === entite
                ? { backgroundColor: secteurColor(entite), borderColor: secteurColor(entite), color: 'white' }
                : { backgroundColor: 'white', borderColor: '#e2e8f0', color: '#475569' }
            }
            onClick={() => setSelectedEntite(entite)}
          >
            {entiteLabel(entite)}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs uppercase text-slate-500 mr-1">Analyse achat — année</span>
        <button
          className="px-2 py-0.5 rounded-full text-xs font-medium border transition-colors"
          style={
            !selectedAnnee
              ? { backgroundColor: '#0039A6', borderColor: '#0039A6', color: 'white' }
              : { backgroundColor: 'white', borderColor: '#e2e8f0', color: '#475569' }
          }
          onClick={() => setSelectedAnnee(null)}
        >
          Toutes années
        </button>
        {anneesDisponibles.map((annee) => (
          <button
            key={annee}
            className="px-2 py-0.5 rounded-full text-xs font-medium border transition-colors"
            style={
              selectedAnnee === annee
                ? { backgroundColor: '#0039A6', borderColor: '#0039A6', color: 'white' }
                : { backgroundColor: 'white', borderColor: '#e2e8f0', color: '#475569' }
            }
            onClick={() => setSelectedAnnee(annee)}
            title={data.anneesPartielles?.[annee] ? `Année en cours : données ${data.anneesPartielles[annee]} seulement — ne pas comparer à une année complète.` : undefined}
          >
            {annee}
            {data.anneesPartielles?.[annee] ? ' (partielle)' : ''}
          </button>
        ))}
      </div>

        </>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatTile
          label="Dépense totale HT (hors TVA)"
          value={formatCurrency(g.montantTotal)}
          extra={<EvolutionsTuile P={P} mesure={(l) => totaux(l).total} format={(v) => `${Math.round(v).toLocaleString('fr-CH')} CHF`} />}
          title={[
            data.exclusions
              ? `${formatCurrency(data.exclusions.montantTotal)} exclus (${data.exclusions.nbLignes} ligne(s), montants TTC) : ${data.exclusions.details.map((e) => `${e.nom} (${formatCurrency(e.montant)}) — ${e.motif}`).join(' · ')}`
              : null,
            data.exclusionsCompte
              ? `Plan comptable : ${formatCurrency(data.exclusionsCompte.montantTotal)} retirés (${data.exclusionsCompte.nbLignes} document(s) hors charges d'achat — ${data.exclusionsCompte.details.slice(0, 6).map((e) => `${e.compte} ${e.libelle || ''} ${e.annee}: ${formatCurrency(e.montant)}`).join(' · ')}). ${data.exclusionsCompte.regle}`
              : null,
          ]
            .filter(Boolean)
            .join('\n\n') || undefined}
        />
        {!selectedEntite && !selectedAnnee && (
          <>
            <StatTile
              label="Chantier Induni"
              value={formatCurrency(data.chantier.montantTotal)}
              sub={chantierPct != null ? `${chantierPct}% du total` : undefined}
            />
            <StatTile
              label="Consortium"
              value={formatCurrency(data.consortium.montantTotal)}
              sub={consortiumPct != null ? `${consortiumPct}% du total` : undefined}
            />
          </>
        )}
        <StatTile
          label="Fournisseurs actifs"
          value={String(g.nbFournisseurs)}
          extra={<EvolutionsTuile P={P} mesure={(l) => totaux(l).nbFournisseurs} format={(v) => String(v)} />}
        />
        <StatTile
          label="Panier moyen"
          value={formatCurrency(g.montantTotal / g.nbDocuments)}
          sub={`${formatCurrency(g.montantTotal)} / ${g.nbDocuments} document(s)`}
          extra={<EvolutionsTuile P={P} mesure={(l) => (l.length ? totaux(l).total / l.length : 0)} format={(v) => `${Math.round(v).toLocaleString('fr-CH')} CHF`} />}
        />
        <StatTile
          label="Factures"
          value={String(g.nbFactures)}
          sub={`Facture moyenne : ${formatCurrency(g.montantFactures / g.nbFactures)}`}
          extra={<EvolutionsTuile P={P} mesure={(l) => totaux(l).nbFactures} format={(v) => v.toLocaleString('fr-CH')} />}
        />
      </div>

      <DepenseParMois onZoom={onZoom} />

      {/* Dépense par année : masquée quand une seule année est choisie (il n'y a plus qu'elle). */}
      {!selectedAnnee && (
        <div className="card">
          <CardHead
            titre="Dépense par année"
            onExcel={parAnneeEff ? () => exportBuckets('par_annee', 'Année', anneesSignificatives(parAnneeEff).map((a) => [a, parAnneeEff[a]]), Object.values(parAnneeEff).reduce((t, v) => t + v.montantTotal, 0)) : undefined}
          />
          <p className="text-xs text-slate-500 mb-3">
            Année de comptabilisation (date COFI){selectedEntite ? ` — entité ${entiteLabel(selectedEntite)}` : ''}.
          </p>
          {parAnneeEff ? <AnneeTable parAnnee={parAnneeEff} /> : <p className="text-sm text-slate-500">Chargement…</p>}
        </div>
      )}

      {/* Dépense par entité : masquée quand une seule entité est choisie. */}
      {!selectedEntite && (
        <div className="card">
          <CardHead
            titre="Dépense par entité"
            onExcel={parEntiteEff ? () => exportBuckets('par_entite', 'Entité', Object.entries(parEntiteEff).sort((a, b) => b[1].montantTotal - a[1].montantTotal).map(([e, v]) => [entiteLabel(e), v]), Object.values(parEntiteEff).reduce((t, v) => t + v.montantTotal, 0)) : undefined}
          />
          {selectedAnnee && <p className="text-xs text-slate-500 mb-2">Année {selectedAnnee}.</p>}
          {parEntiteEff ? (
            <div className="space-y-4">
              <Camembert lignes={Object.entries(parEntiteEff).map(([e, v]) => ({ label: entiteLabel(e), valeur: v.montantTotal }))} />
              <EntiteTable parEntite={parEntiteEff} />
            </div>
          ) : (
            <p className="text-sm text-slate-500">Chargement…</p>
          )}
        </div>
      )}

      <div className="card">
        <CardHead
          titre="Dépense par famille d'achat"
          onExcel={parFamilleEff ? () => exportBuckets('par_famille', "Famille d'achat", Object.entries(parFamilleEff).sort((a, b) => b[1].montantTotal - a[1].montantTotal), Object.values(parFamilleEff).reduce((t, v) => t + v.montantTotal, 0)) : undefined}
        />
        <p className="text-xs text-slate-500 mb-3">
          {contexteXls}. Famille reprise du Dashboard évaluations (par correspondance de nom) — « Non classé » = fournisseur jamais évalué.
        </p>
        {parFamilleEff ? (
          <div className="space-y-4">
            <Camembert lignes={Object.entries(parFamilleEff).map(([f2, v]) => ({ label: f2, valeur: v.montantTotal }))} />
            <FamilleAchatTable parFamilleAchat={parFamilleEff} />
          </div>
        ) : (
          <p className="text-sm text-slate-500">Chargement…</p>
        )}
      </div>


      <div className="card">
        <CardHead
          titre="Répartition des factures par tranche de montant"
          onExcel={
            tranchesEff
              ? () =>
                  exportXlsx(`repartition_factures_${dateFichier()}`, [
                    {
                      nom: 'Tranches',
                      lignes: [[contexteXls], ['Tranche', 'Nb factures', '% du nombre', 'Montant CHF HT', '% du montant', 'Nb cumulé', '% nb cumulé', 'CA cumulé CHF HT', '% CA cumulé'], ...(() => { let n = 0, pn = 0, c = 0, pc = 0; return tranchesEff.tranches.map((t) => { n += t.nbFactures; c += t.montantFactures; pn += t.pctNb ?? 0; pc += t.pctMontant ?? 0; return [t.label, t.nbFactures, t.pctNb, t.montantFactures, t.pctMontant, n, pn, c, pc] as (string | number | null)[] }) })()],
                    },
                  ])
              : undefined
          }
        />
        <p className="text-xs text-slate-500 mb-3">
          {contexteXls}. Uniquement les documents de genre « Facture » avec un montant renseigné
          {tranchesEff ? ` — ${tranchesEff.nbFactures.toLocaleString('fr-CH')} factures (${formatCurrency(tranchesEff.montantFactures)}). Panier moyen : ${formatCurrency(tranchesEff.panierMoyen)}.` : '.'}
        </p>
        {tranchesEff ? (
          <div className="space-y-4">
            <Camembert pareto={false} lignes={tranchesEff.tranches.map((t) => ({ label: t.label, valeur: t.montantFactures }))} />
            <TrancheTable tranches={tranchesEff.tranches} />
          </div>
        ) : (
          <p className="text-sm text-slate-500">Chargement…</p>
        )}
      </div>

    </div>
  )
}
