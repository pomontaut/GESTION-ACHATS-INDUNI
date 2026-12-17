import { useEffect, useMemo, useState } from 'react'
import type { BlacklistEntry, EvalRecord, GlobalFilters, SecteurKpis, SecteurStat } from '../data/evaluationsHistorique'
import type { Profile } from '../types'
import type { SectionKey, SousSectionView } from '../data/permissions'
import { can, isAdminProfile, visibleSubs } from '../data/permissions'
import {
  SECTEURS,
  anneesDisponibles,
  ANNEE_COURANTE,
  avecAnneeCourante,
  computeKpis,
  critereMoyennes,
  normalizeType,
  defaultFilters,
  familleBreakdown,
  findSecteurStat,
  loadBlacklist,
  loadEvaluationsHistorique,
  loadEvaluationsHistoriqueFull,
  loadSecteurStats,
  trendParAnnee,
} from '../data/evaluationsHistorique'
import { secteurColor, noteColor } from '../data/palette'
import BarChart from './BarChart'
import SecteurComparison from './SecteurComparison'
import OverviewTab from './OverviewTab'
import SupplierZoom from './SupplierZoom'
import { BlacklistBadge } from './Blacklist'
import BlacklistTab from './BlacklistTab'
import DepenseTab from './DepenseTab'
import ChantiersTab from './ChantiersTab'
import FicheEvolutionFournisseur from './FicheEvolutionFournisseur'
import PaiementTab from './PaiementTab'
import SyntheseTab from './SyntheseTab'
import ContrathequeTab from './ContrathequeTab'
import AnalyseFournisseursTab from './AnalyseFournisseursTab'
import RequeteTab from './RequeteTab'
import ContratsTab from './ContratsTab'
import { listEvaluationsFormulaire } from '../data/db'
import { fusionnerFormulaire } from '../data/fusionFormulaire'
import { BarreFiltresSpend, FiltresSpendProvider } from './FiltresSpend'

function formatCurrency(value: number | null): string {
  if (value == null) return 'Non disponible'
  return value.toLocaleString('fr-CH', { maximumFractionDigits: 0 }) + ' CHF'
}

const fmtNote = (v: number) => v.toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function StatTile({
  label,
  value,
  sub,
  tone,
}: {
  label: string
  value: string
  sub?: string
  tone?: 'good' | 'warning' | 'critical'
}) {
  const toneClass = tone === 'good' ? 'text-green-600' : tone === 'warning' ? 'text-amber-600' : tone === 'critical' ? 'text-red-600' : 'text-indigo-600'
  const isFallback = value === 'Non disponible'
  return (
    <div className="card text-center py-4">
      <div className={isFallback ? 'text-sm font-medium text-slate-400' : `text-2xl font-bold ${toneClass}`}>{value}</div>
      <div className="text-xs text-slate-500 mt-1">{label}</div>
      {sub && <div className="text-[11px] text-slate-400 mt-0.5">{sub}</div>}
    </div>
  )
}

function TrendChart({ data }: { data: { annee: number; moyenne: number }[] }) {
  const [hover, setHover] = useState<number | null>(null)
  if (data.length < 2) {
    return <p className="text-sm text-slate-500">Pas assez d'années disponibles pour tracer une évolution.</p>
  }

  const width = 640
  const height = 200
  const padding = { top: 16, right: 16, bottom: 28, left: 32 }
  const innerW = width - padding.left - padding.right
  const innerH = height - padding.top - padding.bottom
  const minNote = 0
  const maxNote = 4
  const x = (i: number) => padding.left + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW)
  const y = (v: number) => padding.top + innerH - ((v - minNote) / (maxNote - minNote)) * innerH

  const pathD = data.map((d, i) => `${i === 0 ? 'M' : 'L'} ${x(i)} ${y(d.moyenne)}`).join(' ')

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label="Évolution de la moyenne d'évaluation par année">
        {[0, 1, 2, 3, 4].map((v) => (
          <g key={v}>
            <line x1={padding.left} x2={width - padding.right} y1={y(v)} y2={y(v)} stroke="#e2e8f0" strokeWidth={1} />
            <text x={padding.left - 8} y={y(v)} textAnchor="end" dominantBaseline="middle" fontSize={10} fill="#94a3b8">
              {v}
            </text>
          </g>
        ))}
        <path d={pathD} fill="none" stroke="#0039A6" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        {data.map((d, i) => (
          <g key={d.annee}>
            <circle
              cx={x(i)}
              cy={y(d.moyenne)}
              r={hover === i ? 6 : 4}
              fill="#0039A6"
              stroke="white"
              strokeWidth={1.5}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              style={{ cursor: 'pointer' }}
            />
            <text x={x(i)} y={height - 8} textAnchor="middle" fontSize={10} fill="#64748b">
              {d.annee}
            </text>
          </g>
        ))}
      </svg>
      {hover != null && (
        <div
          className="absolute bg-slate-800 text-white text-xs rounded px-2 py-1 pointer-events-none -translate-x-1/2 -translate-y-full"
          style={{ left: `${(x(hover) / width) * 100}%`, top: `${(y(data[hover].moyenne) / height) * 100}%` }}
        >
          {data[hover].annee} : {data[hover].moyenne} / 4
        </div>
      )}
    </div>
  )
}

function SecteurTab({
  all,
  secteurStats,
  blacklist,
  secteur,
  setSecteur,
  annee,
  setAnnee,
  onZoom,
}: {
  all: EvalRecord[]
  secteurStats: SecteurStat[]
  blacklist: BlacklistEntry[]
  secteur: string
  setSecteur: (s: string) => void
  annee: number | null
  setAnnee: (a: number) => void
  onZoom: (nom: string) => void
}) {
  const annees = useMemo(() => anneesDisponibles(all, secteur), [all, secteur])

  useEffect(() => {
    if (annees.length > 0 && (annee == null || (!annees.includes(annee) && annee !== ANNEE_COURANTE))) {
      setAnnee(annees[0])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [annees, annee])

  const kpis: SecteurKpis | null = useMemo(() => {
    if (annee == null) return null
    return computeKpis(all, secteur, annee)
  }, [all, secteur, annee])

  const trend = useMemo(() => trendParAnnee(all, secteur), [all, secteur])

  const currentRows = useMemo(() => {
    if (annee == null) return []
    return all
      .filter((r) => r.secteur === secteur && r.annee === annee && r.note != null)
      .sort((a, b) => (b.ca ?? -1) - (a.ca ?? -1) || (b.note ?? 0) - (a.note ?? 0))
  }, [all, secteur, annee])

  // Les critères dépendent du type de fournisseur : on ne les moyenne jamais tous ensemble.
  const [typeCritere, setTypeCritere] = useState('')
  const typesCritere = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of currentRows) if (r.criteres && Object.keys(r.criteres).length > 0) m.set(normalizeType(r.type || 'Non classé'), (m.get(normalizeType(r.type || 'Non classé')) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [currentRows])
  const typeActif = typesCritere.some(([t]) => t === typeCritere) ? typeCritere : (typesCritere[0]?.[0] ?? '')
  const critereData = useMemo(
    () => critereMoyennes(currentRows.filter((r) => normalizeType(r.type || 'Non classé') === typeActif)),
    [currentRows, typeActif],
  )
  const familleData = useMemo(() => familleBreakdown(currentRows), [currentRows])
  const stat = useMemo(() => (annee != null ? findSecteurStat(secteurStats, secteur, annee) : null), [secteurStats, secteur, annee])

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1 flex-wrap">
          {SECTEURS.map((s) => (
            <button
              key={s}
              className="px-2.5 py-1.5 rounded-md text-sm font-medium border transition-colors"
              style={
                s === secteur
                  ? { backgroundColor: secteurColor(s), borderColor: secteurColor(s), color: 'white' }
                  : { backgroundColor: 'white', borderColor: '#e2e8f0', color: '#475569' }
              }
              onClick={() => setSecteur(s)}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {!kpis || kpis.fournisseursEvalues === 0 ? (
        <p className="text-sm text-slate-500">Aucune donnée pour cette section / cette année.</p>
      ) : (
        <>
          <div className="space-y-4">
            <div>
              <div className="text-xs uppercase text-slate-500 mb-1.5">Résultat {kpis.annee}</div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <StatTile label="Fournisseurs évalués" value={String(kpis.fournisseursEvalues)} />
                <StatTile
                  label="Moyenne globale"
                  value={kpis.moyenneGlobale != null ? `${fmtNote(kpis.moyenneGlobale)} / 4` : '—'}
                  sub={kpis.evolution != null ? `${kpis.evolution >= 0 ? '+' : ''}${kpis.evolution} pt vs ${kpis.annee - 1}` : undefined}
                />
                <StatTile label="Excellents (≥ 3,5)" value={String(kpis.excellents)} tone="good" />
                <StatTile label="À surveiller (< 3)" value={String(kpis.faibles)} tone="warning" />
                <StatTile label="Critiques (< 2)" value={String(kpis.tresFaibles)} tone="critical" />
              </div>
            </div>
            <div>
              <div className="text-xs uppercase text-slate-500 mb-1.5">Périmètre</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatTile label="Périmètre évalué" value={formatCurrency(kpis.perimetreEvalue)} />
                <StatTile
                  label="Couverture d'évaluation"
                  value={kpis.fournisseursCouverturePct != null ? `${kpis.fournisseursCouverturePct} %` : 'Non disponible'}
                  sub={
                    kpis.fournisseursCouverturePct != null
                      ? `${kpis.fournisseursEvalues} / ${kpis.fournisseursCandidats} fournisseurs${kpis.perimetreCouverturePct != null ? ` · ${kpis.perimetreCouverturePct} % du montant` : ''}`
                      : undefined
                  }
                />
                <StatTile
                  label="Poids des 10 premiers"
                  value={kpis.top10PctPerimetre != null ? `${kpis.top10PctPerimetre} %` : '—'}
                  sub={`${formatCurrency(kpis.top10Montant)} du périmètre`}
                />
                <StatTile
                  label="Évaluateurs"
                  value={stat?.nbEvaluateurs != null ? String(stat.nbEvaluateurs) : 'Non disponible'}
                  sub={kpis.moyenneNbEvaluateurs != null ? `Moyenne ${kpis.moyenneNbEvaluateurs} / fournisseur` : undefined}
                />
              </div>
            </div>
            <div>
              <div className="text-xs uppercase text-slate-500 mb-1.5">Suivi par rapport à {kpis.annee - 1}</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatTile
                  label="Fournisseurs communs"
                  value={String(kpis.fournisseursCommuns)}
                  sub={
                    kpis.moyenneIsoPerimetre != null
                      ? `Moyenne à périmètre identique : ${fmtNote(kpis.moyenneIsoPerimetre)} / 4${kpis.evolutionIsoPerimetre != null ? ` (${kpis.evolutionIsoPerimetre >= 0 ? '+' : ''}${kpis.evolutionIsoPerimetre} pt)` : ''}`
                      : undefined
                  }
                />
                <StatTile label="Non évalués l'an dernier" value={String(kpis.nonEvaluesAnneePrecedente)} />
                <StatTile label="Jamais évalués avant" value={String(kpis.jamaisEvaluesAvant)} />
                <StatTile label="Une seule évaluation" value={String(kpis.uneEvaluation)} />
              </div>
            </div>
          </div>

          <div className="card">
            <h3 className="font-semibold mb-3">Évolution de la moyenne — {secteur}</h3>
            <TrendChart data={trend} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="card">
              <h3 className="font-semibold mb-2">
                Moyenne par critère — {secteur} {annee}
              </h3>
              {typesCritere.length > 0 ? (
                <>
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {typesCritere.map(([t, n]) => (
                      <button key={t} className={t === typeActif ? 'btn-primary text-xs py-1' : 'btn-secondary text-xs py-1'} onClick={() => setTypeCritere(t)}>
                        {t} ({n})
                      </button>
                    ))}
                  </div>
                  <ul className="space-y-2">
                    {critereData.map((c) => (
                      <li key={c.label}>
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="text-slate-700">{c.label}</span>
                          <span className="font-semibold tabular-nums shrink-0" style={{ color: c.moyenne < 3 ? '#c2410c' : c.moyenne < 3.5 ? '#475569' : '#15803d' }}>
                            {c.moyenne.toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="h-1.5 rounded bg-slate-100 mt-0.5">
                          <div className="h-1.5 rounded" style={{ width: `${(c.moyenne / 4) * 100}%`, backgroundColor: c.moyenne < 3 ? '#ea580c' : c.moyenne < 3.5 ? '#94a3b8' : '#16a34a' }} />
                        </div>
                        <div className="text-[11px] text-slate-400">{c.nbFournisseurs} fournisseur(s) noté(s)</div>
                      </li>
                    ))}
                  </ul>
                  <p className="text-[11px] text-slate-400 mt-3">
                    Critères propres au type « {typeActif} », triés du plus faible au plus fort. Orange : moyenne &lt; 3 · vert : ≥ 3,5.
                  </p>
                </>
              ) : (
                <p className="text-sm text-slate-500">Détail par critère non disponible pour cette section/année.</p>
              )}
            </div>
            <div className="card">
              <h3 className="font-semibold mb-3">
                Moyenne par famille / segment — {secteur} {annee}
              </h3>
              {familleData.length > 0 && familleData.some((f) => f.famille) ? (
                <BarChart
                  data={familleData
                    .filter((f) => f.famille)
                    .map((f) => ({ label: f.famille, value: f.moyenne, sub: `${f.count} fournisseurs` }))}
                  max={4}
                />
              ) : (
                <p className="text-sm text-slate-500">Pas de catégorisation par famille disponible pour cette section/année.</p>
              )}
            </div>
          </div>

          {kpis.top10.length > 0 && (
            <div className="card">
              <h3 className="font-semibold mb-3">
                Top 10 fournisseurs par montant — {secteur} {annee}
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                      <th className="py-2 pr-2">Fournisseur</th>
                      <th className="py-2 pr-2">Montant</th>
                      <th className="py-2 pr-2">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {kpis.top10.map((r) => (
                      <tr key={r.nom} className="border-b border-slate-100">
                        <td className="py-1.5 pr-2 font-medium">
                          <button className="hover:underline" onClick={() => onZoom(r.nom)}>
                            {r.nom}
                          </button>
                          <BlacklistBadge nom={r.nom} blacklist={blacklist} />
                        </td>
                        <td className="py-1.5 pr-2">{formatCurrency(r.ca)}</td>
                        <td className="py-1.5 pr-2" style={{ color: noteColor(r.note!) }}>
                          {fmtNote(r.note!)} / 4
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="card">
            <h3 className="font-semibold mb-3">
              Détail — {secteur} {annee} ({currentRows.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                    <th className="py-2 pr-2">Fournisseur</th>
                    <th className="py-2 pr-2">Type</th>
                    <th className="py-2 pr-2">Montant</th>
                    <th className="py-2 pr-2">Note</th>
                    <th className="py-2 pr-2">Nb évaluateurs</th>
                    <th className="py-2 pr-2">Remarques</th>
                  </tr>
                </thead>
                <tbody>
                  {currentRows.map((r) => (
                    <tr key={r.nom} className="border-b border-slate-100 align-top">
                      <td className="py-1.5 pr-2 font-medium">
                        <button className="hover:underline text-left" onClick={() => onZoom(r.nom)}>
                          {r.nom}
                        </button>
                        <BlacklistBadge nom={r.nom} blacklist={blacklist} />
                      </td>
                      <td className="py-1.5 pr-2 text-slate-500">{r.type}</td>
                      <td className="py-1.5 pr-2">{formatCurrency(r.ca)}</td>
                      <td className="py-1.5 pr-2 font-medium" style={{ color: noteColor(r.note!) }}>
                        {fmtNote(r.note!)} / 4
                      </td>
                      <td className="py-1.5 pr-2">{r.nbEvaluateurs ?? '—'}</td>
                      <td className="py-1.5 pr-2 text-slate-500 max-w-xs truncate" title={r.remarques}>
                        {r.remarques}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </>
  )
}

const SECTION_INTRO: Record<SectionKey, { titre: string; texte: string }> = {
  evaluation: {
    titre: 'Évaluation fournisseurs',
    texte:
      "Historique 2017-2025 consolidé (import statique). La richesse des données (CA, critères, nombre d'évaluateurs) varie selon sections/années : « Non disponible » plutôt qu'une estimation.",
  },
  depense: {
    titre: 'Analyse Dépense',
    texte: "Charges d'achat du plan comptable (journal COFI), montants HT. Parcours : Synthèse → répartition → fournisseurs → chantiers → paiement.",
  },
  formulaire: { titre: "Formulaire d'évaluation", texte: '' },
  envoi: { titre: 'Envoi et suivi des évaluations', texte: '' },
}

/** Page d'accueil d'un « Zoom fournisseur » : la fenêtre de zoom s'ouvre par-dessus ; ce bouton la rouvre. */
function ZoomLanding({ evaluationOnly, onOpen }: { evaluationOnly: boolean; onOpen: () => void }) {
  return (
    <div className="card text-center py-10 space-y-3">
      <p className="text-sm text-slate-600">
        {evaluationOnly
          ? "Zoom sur un fournisseur : historique de ses évaluations par section et par année."
          : 'Zoom sur un fournisseur : évaluations, dépense, chantiers, documents et indicateurs détaillés.'}
      </p>
      <button className="btn-primary" onClick={onOpen}>
        🔍 Choisir un fournisseur
      </button>
    </div>
  )
}

/** Section « Analyse Dépense » : un périmètre commun (entité + année) pour tous ses onglets. */
export default function EvaluationDashboard({ profile, section, entiteInitiale = '' }: { profile: Profile; section: SectionKey; entiteInitiale?: string }) {
  return section === 'depense' ? (
    <FiltresSpendProvider entiteInitiale={entiteInitiale}>
      <EvaluationDashboardInner profile={profile} section={section} />
    </FiltresSpendProvider>
  ) : (
    <EvaluationDashboardInner profile={profile} section={section} />
  )
}

const VUES_AVEC_PERIMETRE: SousSectionView[] = ['synthese', 'depense', 'analyseFournisseurs', 'contrats', 'chantiers', 'paiement']

function EvaluationDashboardInner({ profile, section }: { profile: Profile; section: SectionKey }) {
  const [all, setAll] = useState<EvalRecord[] | null>(null)
  const [allFull, setAllFull] = useState<EvalRecord[] | null>(null)
  const [secteurStats, setSecteurStats] = useState<SecteurStat[]>([])
  const [blacklist, setBlacklist] = useState<BlacklistEntry[]>([])
  const [secteur, setSecteur] = useState<string>('GC')
  const [annee, setAnnee] = useState<number | null>(null)
  // Année par défaut = dernière année évaluée : « Comparaison » n'exige plus de passer d'abord par « Par secteur ».
  useEffect(() => {
    if (annee == null && all && all.length > 0) setAnnee(Math.max(...all.map((r) => r.annee)))
  }, [all, annee])
  const visibleTabs = visibleSubs(profile, section)
  const [view, setView] = useState<SousSectionView>(visibleTabs[0]?.view ?? 'overview')
  const [filters, setFilters] = useState<GlobalFilters | null>(null)
  const [zoomNom, setZoomNom] = useState<string | null>(null)
  // Page « Évolution » d'un fournisseur (clic sur un nom dans les tableaux de l'Analyse Dépense).
  const [evolNom, setEvolNom] = useState<string | null>(null)
  // true seulement quand ouvert via le bouton dédié "Zoom fournisseur évaluation" — tout autre
  // point d'entrée (clic sur un nom de fournisseur ailleurs dans le dashboard) ouvre le zoom
  // complet, voir handleZoom ci-dessous.
  const [zoomEvaluationOnly, setZoomEvaluationOnly] = useState(false)

  // Un clic sur un nom de fournisseur ouvre le zoom complet seulement si le compte a le droit
  // « Zoom fournisseur » ; sinon le zoom est limité à l'évaluation.
  function handleZoom(nom: string) {
    setZoomEvaluationOnly(!can(profile, 'canViewZoomFournisseur'))
    setZoomNom(nom)
  }

  function selectView(v: SousSectionView) {
    setView(v)
    // Les sous-sections « Zoom fournisseur » ouvrent directement le sélecteur de fournisseur.
    if (v === 'zoomEvaluation') {
      setZoomEvaluationOnly(true)
      setZoomNom('')
    } else if (v === 'zoomFournisseur') {
      setZoomEvaluationOnly(false)
      setZoomNom('')
    }
  }

  useEffect(() => {
    // Historique + évaluations saisies via le formulaire (fusionnées par fournisseur / section / année).
    const formulaire = listEvaluationsFormulaire().catch(() => [])
    Promise.all([loadEvaluationsHistorique(), formulaire]).then(([base, f]) => {
      const data = fusionnerFormulaire(base, f)
      setAll(data)
      // Vue d'ensemble : on démarre sur la dernière année évaluée comparée à l'année précédente.
      const d = defaultFilters(data)
      setFilters({ ...d, anneeMin: d.anneeMax })
    })
    Promise.all([loadEvaluationsHistoriqueFull(), formulaire]).then(([base, f]) => setAllFull(fusionnerFormulaire(base, f)))
    loadSecteurStats().then(setSecteurStats)
    loadBlacklist().then(setBlacklist)
  }, [])

  if (!all || !filters) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-8">
        <p className="text-sm text-slate-500">Chargement des données d'évaluation…</p>
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
      <div>
        <h2 className="text-lg font-semibold">{SECTION_INTRO[section].titre}</h2>
        {SECTION_INTRO[section].texte && <p className="text-sm text-slate-500 mt-1 max-w-2xl">{SECTION_INTRO[section].texte}</p>}
      </div>

      <div className="border-b border-slate-200 flex gap-1 flex-wrap">
        {visibleTabs.map((t) => (
          <button key={t.view} className={`tab-button ${view === t.view ? 'active' : ''}`} onClick={() => selectView(t.view)}>
            {t.label}
          </button>
        ))}
      </div>

      {section === 'evaluation' && (view === 'secteur' || view === 'comparaison') && annee != null && (
        <div className="sticky top-0 z-10 bg-white/95 border border-slate-200 rounded-lg px-3 py-2 flex items-center gap-3 text-sm">
          <span className="text-xs uppercase text-slate-500">Année</span>
          <select className="input !w-28 !py-1" value={annee} onChange={(e) => setAnnee(Number(e.target.value))}>
            {avecAnneeCourante(Array.from(new Set(all.map((r) => r.annee))).sort((x, y) => y - x)).map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
          <span className="text-xs text-slate-400">Suivie par « Analyse par section » et « Comparaison des sections »</span>
        </div>
      )}

      {section === 'depense' && VUES_AVEC_PERIMETRE.includes(view) && <BarreFiltresSpend />}

      {view === 'overview' && <OverviewTab all={all} filters={filters} onFiltersChange={setFilters} onZoom={handleZoom} />}

      {view === 'secteur' && (
        <SecteurTab
          all={all}
          secteurStats={secteurStats}
          blacklist={blacklist}
          secteur={secteur}
          setSecteur={setSecteur}
          annee={annee}
          setAnnee={setAnnee}
          onZoom={handleZoom}
        />
      )}

      {view === 'comparaison' && annee != null && <SecteurComparison all={all} secteurStats={secteurStats} annee={annee} />}
      {view === 'comparaison' && annee == null && (
        <p className="text-sm text-slate-500">Aucune année disponible.</p>
      )}

      {view === 'blacklist' && <BlacklistTab all={allFull ?? all} blacklist={blacklist} onZoom={handleZoom} />}

      {view === 'depense' && <DepenseTab onZoom={setEvolNom} />}

      {view === 'synthese' && <SyntheseTab onZoom={setEvolNom} onOuvrirContrats={can(profile, 'canViewContrats') ? () => selectView('contrats') : undefined} />}

      {view === 'analyseFournisseurs' && <AnalyseFournisseursTab onZoom={setEvolNom} />}

      {view === 'chantiers' && <ChantiersTab onZoom={setEvolNom} />}

      {view === 'paiement' && <PaiementTab onZoom={setEvolNom} />}

      {view === 'contrats' && <ContratsTab onZoom={setEvolNom} />}

      {view === 'contratheque' && <ContrathequeTab onZoom={setEvolNom} />}

      {view === 'requete' && <RequeteTab onZoom={setEvolNom} />}


      {view === 'zoomEvaluation' && <ZoomLanding evaluationOnly onOpen={() => { setZoomEvaluationOnly(true); setZoomNom('') }} />}

      {view === 'zoomFournisseur' && <ZoomLanding evaluationOnly={false} onOpen={() => { setZoomEvaluationOnly(false); setZoomNom('') }} />}

      {evolNom !== null && <FicheEvolutionFournisseur nom={evolNom} all={allFull ?? all} onClose={() => setEvolNom(null)} onFiche={handleZoom} />}

      {zoomNom !== null && (
        <SupplierZoom
          all={allFull ?? all}
          initialNom={zoomNom || undefined}
          onClose={() => setZoomNom(null)}
          evaluationOnly={zoomEvaluationOnly}
          peutSupprimer={isAdminProfile(profile)}
        />
      )}
    </div>
  )
}
