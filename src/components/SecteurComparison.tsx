import { useEffect, useMemo, useState } from 'react'
import type { EvalRecord, SecteurStat } from '../data/evaluationsHistorique'
import { SECTEURS, anneesDisponibles, avecAnneeCourante, compareCells, computeKpis, findSecteurStat } from '../data/evaluationsHistorique'

// Les 5 vraies entités du groupe — "Général" est une moyenne transversale calculée,
// pas une entité à comparer au même titre que les autres.
const ENTITES = SECTEURS.filter((s) => s !== 'Général')

function fmtCurrency(v: number | null): string {
  return v == null ? 'Non disponible' : v.toLocaleString('fr-CH', { maximumFractionDigits: 0 }) + ' CHF'
}

function fmtPct(v: number | null): string {
  return v == null ? 'Non disponible' : `${v}%`
}

/** Moyenne des valeurs connues d'un indicateur pour les entités comparées — ignore les
 * "Non disponible" plutôt que de rendre toute la moyenne indisponible à cause d'un seul trou. */
function avgOf(values: (number | null | undefined)[]): number | null {
  const nums = values.filter((v): v is number => v != null)
  if (nums.length === 0) return null
  return nums.reduce((s, v) => s + v, 0) / nums.length
}

function fmtCurrencyMoy(values: (number | null)[]): string {
  return fmtCurrency(avgOf(values) != null ? Math.round(avgOf(values)!) : null)
}

function fmtPctMoy(values: (number | null)[]): string {
  const v = avgOf(values)
  return v == null ? 'Non disponible' : `${Math.round(v * 10) / 10}%`
}

function fmtNoteMoy(values: (number | null)[]): string {
  const v = avgOf(values)
  return v == null ? '—' : `${Math.round(v * 100) / 100} / 4`
}

function fmtPtMoy(values: (number | null)[]): string {
  const v = avgOf(values)
  if (v == null) return 'Non disponible'
  const r = Math.round(v * 100) / 100
  return `${r >= 0 ? '+' : ''}${r} pt`
}

function fmtCountMoy(values: (number | null)[]): string {
  const v = avgOf(values)
  return v == null ? '—' : String(Math.round(v * 10) / 10)
}

/** Somme des valeurs connues — pour le total (entre parenthèses) à côté de la moyenne,
 * sur les indicateurs où un cumul a du sens (montants, effectifs). */
function sumOf(values: (number | null | undefined)[]): number | null {
  const nums = values.filter((v): v is number => v != null)
  if (nums.length === 0) return null
  return nums.reduce((s, v) => s + v, 0)
}

function fmtCurrencyTotal(values: (number | null)[]): string | null {
  const s = sumOf(values)
  return s == null ? null : s.toLocaleString('fr-CH', { maximumFractionDigits: 0 }) + ' CHF'
}

function fmtCountTotal(values: (number | null)[]): string | null {
  const s = sumOf(values)
  return s == null ? null : String(s)
}

function MoyTd({ moy, total }: { moy: string; total?: string | null }) {
  return (
    <td className="py-1.5 font-medium text-indigo-600">
      {moy}
      {total != null && <span className="text-[11px] text-slate-400 font-normal ml-1">(total : {total})</span>}
    </td>
  )
}

function Row({ label, a, b, moy, total }: { label: string; a: string; b: string; moy: string; total?: string | null }) {
  return (
    <tr className="border-b border-slate-100">
      <td className="py-1.5 pr-3 text-slate-600">{label}</td>
      <td className="py-1.5 pr-3 font-medium">{a}</td>
      <td className="py-1.5 pr-3 font-medium">{b}</td>
      <td className="py-1.5 font-medium text-indigo-600">
        {moy}
        {total != null && <span className="text-[11px] text-slate-400 font-normal ml-1">(total : {total})</span>}
      </td>
    </tr>
  )
}

const f2 = (v: number) => v.toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export default function SecteurComparison({ all, secteurStats, annee }: { all: EvalRecord[]; secteurStats: SecteurStat[]; annee: number }) {
  const [mode, setMode] = useState<'secteurs' | 'annees' | 'toutes'>('secteurs')

  const [secteurA, setSecteurA] = useState('GC')
  const [secteurB, setSecteurB] = useState('BAT GE')

  const anneesToutes = useMemo(
    () => Array.from(new Set(ENTITES.flatMap((s) => anneesDisponibles(all, s)))).sort((a, b) => b - a),
    [all],
  )
  const [anneeToutes, setAnneeToutes] = useState(annee)

  const [secteurUnique, setSecteurUnique] = useState('GC')
  const anneesSecteurUnique = useMemo(() => anneesDisponibles(all, secteurUnique), [all, secteurUnique])
  const [anneeA, setAnneeA] = useState(annee)
  const [anneeB, setAnneeB] = useState(annee - 1)

  // Quand on change de section en mode "2 années", recale les deux années sélectionnées
  // sur les deux plus récentes réellement disponibles pour cette section.
  useEffect(() => {
    if (anneesSecteurUnique.length === 0) return
    setAnneeA(anneesSecteurUnique[0])
    setAnneeB(anneesSecteurUnique[1] ?? anneesSecteurUnique[0])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secteurUnique])

  const cellA = mode === 'secteurs' ? { secteur: secteurA, annee } : { secteur: secteurUnique, annee: anneeA }
  const cellB = mode === 'secteurs' ? { secteur: secteurB, annee } : { secteur: secteurUnique, annee: anneeB }
  const labelA = mode === 'secteurs' ? secteurA : `${secteurUnique} ${anneeA}`
  const labelB = mode === 'secteurs' ? secteurB : `${secteurUnique} ${anneeB}`

  const cmp = useMemo(() => compareCells(all, cellA, cellB), [all, cellA.secteur, cellA.annee, cellB.secteur, cellB.annee])
  const statA = findSecteurStat(secteurStats, cellA.secteur, cellA.annee)
  const statB = findSecteurStat(secteurStats, cellB.secteur, cellB.annee)

  const panelTotalA = new Set(all.filter((r) => r.secteur === cellA.secteur).map((r) => r.nom)).size
  const panelTotalB = new Set(all.filter((r) => r.secteur === cellB.secteur).map((r) => r.nom)).size

  const kpisToutes = useMemo(
    () => ENTITES.map((s) => ({ secteur: s, kpis: computeKpis(all, s, anneeToutes) })),
    [all, anneeToutes],
  )
  const panelToutes = useMemo(
    () => ENTITES.map((s) => new Set(all.filter((r) => r.secteur === s).map((r) => r.nom)).size),
    [all],
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          className={mode === 'secteurs' ? 'btn-primary text-xs py-1' : 'btn-secondary text-xs py-1'}
          onClick={() => setMode('secteurs')}
        >
          2 sections, même année
        </button>
        <button
          className={mode === 'annees' ? 'btn-primary text-xs py-1' : 'btn-secondary text-xs py-1'}
          onClick={() => setMode('annees')}
        >
          Même section, 2 années
        </button>
        <button
          className={mode === 'toutes' ? 'btn-primary text-xs py-1' : 'btn-secondary text-xs py-1'}
          onClick={() => setMode('toutes')}
        >
          Les 5 entités
        </button>
      </div>

      {mode === 'secteurs' ? (
        <div className="flex flex-wrap items-center gap-3">
          <select className="input !w-40" value={secteurA} onChange={(e) => setSecteurA(e.target.value)}>
            {SECTEURS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <span className="text-slate-400">vs</span>
          <select className="input !w-40" value={secteurB} onChange={(e) => setSecteurB(e.target.value)}>
            {SECTEURS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <span className="text-sm text-slate-500">Année {annee}</span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <select
            className="input !w-40"
            value={secteurUnique}
            onChange={(e) => setSecteurUnique(e.target.value)}
          >
            {SECTEURS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select className="input !w-28" value={anneeA} onChange={(e) => setAnneeA(Number(e.target.value))}>
            {avecAnneeCourante(anneesSecteurUnique).map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <span className="text-slate-400">vs</span>
          <select className="input !w-28" value={anneeB} onChange={(e) => setAnneeB(Number(e.target.value))}>
            {avecAnneeCourante(anneesSecteurUnique).map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
      )}

      {mode === 'toutes' && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-slate-500">Année</span>
          <select className="input !w-28" value={anneeToutes} onChange={(e) => setAnneeToutes(Number(e.target.value))}>
            {avecAnneeCourante(anneesToutes).map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
      )}

      {mode === 'toutes' ? (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-3">Indicateur</th>
                {ENTITES.map((s) => (
                  <th key={s} className="py-2 pr-3">
                    {s}
                  </th>
                ))}
                <th className="py-2">Moyenne général</th>
              </tr>
            </thead>
            <tbody>
              <tr className="bg-slate-50">
                <td colSpan={ENTITES.length + 2} className="py-1 px-2 font-semibold text-xs uppercase text-slate-500">
                  Périmètre
                </td>
              </tr>
              <tr className="border-b border-slate-100">
                <td className="py-1.5 pr-3 text-slate-600">Périmètre évalué</td>
                {kpisToutes.map(({ secteur, kpis }) => (
                  <td key={secteur} className="py-1.5 pr-3 font-medium">
                    {fmtCurrency(kpis.perimetreEvalue)}
                  </td>
                ))}
                <MoyTd
                  moy={fmtCurrencyMoy(kpisToutes.map(({ kpis }) => kpis.perimetreEvalue))}
                  total={fmtCurrencyTotal(kpisToutes.map(({ kpis }) => kpis.perimetreEvalue))}
                />
              </tr>
              <tr className="border-b border-slate-100">
                <td className="py-1.5 pr-3 text-slate-600">Top 10 (montant)</td>
                {kpisToutes.map(({ secteur, kpis }) => (
                  <td key={secteur} className="py-1.5 pr-3 font-medium">
                    {fmtCurrency(kpis.top10Montant)}
                  </td>
                ))}
                <td className="py-1.5 font-medium text-indigo-600">
                  {fmtCurrencyMoy(kpisToutes.map(({ kpis }) => kpis.top10Montant))}
                </td>
              </tr>
              <tr className="border-b border-slate-100">
                <td className="py-1.5 pr-3 text-slate-600">Top 10 (% du périmètre)</td>
                {kpisToutes.map(({ secteur, kpis }) => (
                  <td key={secteur} className="py-1.5 pr-3 font-medium">
                    {fmtPct(kpis.top10PctPerimetre)}
                  </td>
                ))}
                <td className="py-1.5 font-medium text-indigo-600">
                  {fmtPctMoy(kpisToutes.map(({ kpis }) => kpis.top10PctPerimetre))}
                </td>
              </tr>
              <tr className="border-b border-slate-100">
                <td className="py-1.5 pr-3 text-slate-600">Fournisseurs évalués</td>
                {kpisToutes.map(({ secteur, kpis }) => (
                  <td key={secteur} className="py-1.5 pr-3 font-medium">
                    {kpis.fournisseursEvalues}
                  </td>
                ))}
                <MoyTd
                  moy={fmtCountMoy(kpisToutes.map(({ kpis }) => kpis.fournisseursEvalues))}
                  total={fmtCountTotal(kpisToutes.map(({ kpis }) => kpis.fournisseursEvalues))}
                />
              </tr>
              <tr className="border-b border-slate-100">
                <td className="py-1.5 pr-3 text-slate-600">% du panel fournisseur (secteur)</td>
                {kpisToutes.map(({ kpis }, i) => (
                  <td key={ENTITES[i]} className="py-1.5 pr-3 font-medium">
                    {panelToutes[i] ? `${Math.round((kpis.fournisseursEvalues / panelToutes[i]) * 100)}%` : 'Non disponible'}
                  </td>
                ))}
                <td className="py-1.5 font-medium text-indigo-600">
                  {fmtPctMoy(
                    kpisToutes.map(({ kpis }, i) =>
                      panelToutes[i] ? (kpis.fournisseursEvalues / panelToutes[i]) * 100 : null,
                    ),
                  )}
                </td>
              </tr>
              <tr className="border-b border-slate-100">
                <td className="py-1.5 pr-3 text-slate-600">Nombre d'évaluateurs</td>
                {ENTITES.map((s) => {
                  const stat = findSecteurStat(secteurStats, s, anneeToutes)
                  return (
                    <td key={s} className="py-1.5 pr-3 font-medium">
                      {stat?.nbEvaluateurs != null ? String(stat.nbEvaluateurs) : 'Non disponible'}
                    </td>
                  )
                })}
                <MoyTd
                  moy={fmtCountMoy(ENTITES.map((s) => findSecteurStat(secteurStats, s, anneeToutes)?.nbEvaluateurs ?? null))}
                  total={fmtCountTotal(ENTITES.map((s) => findSecteurStat(secteurStats, s, anneeToutes)?.nbEvaluateurs ?? null))}
                />
              </tr>

              <tr className="bg-slate-50">
                <td colSpan={ENTITES.length + 2} className="py-1 px-2 font-semibold text-xs uppercase text-slate-500">
                  Évaluation
                </td>
              </tr>
              <tr className="border-b border-slate-100">
                <td className="py-1.5 pr-3 text-slate-600">Moyenne globale</td>
                {kpisToutes.map(({ secteur, kpis }) => (
                  <td key={secteur} className="py-1.5 pr-3 font-medium">
                    {kpis.moyenneGlobale != null ? `${f2(kpis.moyenneGlobale)} / 4` : '—'}
                  </td>
                ))}
                <td className="py-1.5 font-medium text-indigo-600">
                  {fmtNoteMoy(kpisToutes.map(({ kpis }) => kpis.moyenneGlobale))}
                </td>
              </tr>
              <tr className="border-b border-slate-100">
                <td className="py-1.5 pr-3 text-slate-600">Évolution vs année-1</td>
                {kpisToutes.map(({ secteur, kpis }) => (
                  <td key={secteur} className="py-1.5 pr-3 font-medium">
                    {kpis.evolution != null ? `${kpis.evolution >= 0 ? '+' : ''}${kpis.evolution} pt` : 'Non disponible'}
                  </td>
                ))}
                <td className="py-1.5 font-medium text-indigo-600">{fmtPtMoy(kpisToutes.map(({ kpis }) => kpis.evolution))}</td>
              </tr>
              <tr className="border-b border-slate-100">
                <td className="py-1.5 pr-3 text-slate-600">Fournisseurs ≥ 3,5</td>
                {kpisToutes.map(({ secteur, kpis }) => (
                  <td key={secteur} className="py-1.5 pr-3 font-medium">
                    {kpis.excellents}
                  </td>
                ))}
                <MoyTd
                  moy={fmtCountMoy(kpisToutes.map(({ kpis }) => kpis.excellents))}
                  total={fmtCountTotal(kpisToutes.map(({ kpis }) => kpis.excellents))}
                />
              </tr>
              <tr className="border-b border-slate-100">
                <td className="py-1.5 pr-3 text-slate-600">Fournisseurs &lt; 3</td>
                {kpisToutes.map(({ secteur, kpis }) => (
                  <td key={secteur} className="py-1.5 pr-3 font-medium">
                    {kpis.faibles}
                  </td>
                ))}
                <MoyTd
                  moy={fmtCountMoy(kpisToutes.map(({ kpis }) => kpis.faibles))}
                  total={fmtCountTotal(kpisToutes.map(({ kpis }) => kpis.faibles))}
                />
              </tr>
              <tr className="border-b border-slate-100">
                <td className="py-1.5 pr-3 text-slate-600">dont &lt; 2</td>
                {kpisToutes.map(({ secteur, kpis }) => (
                  <td key={secteur} className="py-1.5 pr-3 font-medium">
                    {kpis.tresFaibles}
                  </td>
                ))}
                <MoyTd
                  moy={fmtCountMoy(kpisToutes.map(({ kpis }) => kpis.tresFaibles))}
                  total={fmtCountTotal(kpisToutes.map(({ kpis }) => kpis.tresFaibles))}
                />
              </tr>

              <tr className="bg-slate-50">
                <td colSpan={ENTITES.length + 2} className="py-1 px-2 font-semibold text-xs uppercase text-slate-500">
                  Analyse détaillée
                </td>
              </tr>
              <tr className="border-b border-slate-100">
                <td className="py-1.5 pr-3 text-slate-600">À une seule évaluation</td>
                {kpisToutes.map(({ secteur, kpis }) => (
                  <td key={secteur} className="py-1.5 pr-3 font-medium">
                    {kpis.uneEvaluation}
                  </td>
                ))}
                <MoyTd
                  moy={fmtCountMoy(kpisToutes.map(({ kpis }) => kpis.uneEvaluation))}
                  total={fmtCountTotal(kpisToutes.map(({ kpis }) => kpis.uneEvaluation))}
                />
              </tr>
              <tr className="border-b border-slate-100">
                <td className="py-1.5 pr-3 text-slate-600">Non évalués l'année précédente</td>
                {kpisToutes.map(({ secteur, kpis }) => (
                  <td key={secteur} className="py-1.5 pr-3 font-medium">
                    {kpis.nonEvaluesAnneePrecedente}
                  </td>
                ))}
                <MoyTd
                  moy={fmtCountMoy(kpisToutes.map(({ kpis }) => kpis.nonEvaluesAnneePrecedente))}
                  total={fmtCountTotal(kpisToutes.map(({ kpis }) => kpis.nonEvaluesAnneePrecedente))}
                />
              </tr>
              <tr>
                <td className="py-1.5 pr-3 text-slate-600">Jamais évalués avant</td>
                {kpisToutes.map(({ secteur, kpis }) => (
                  <td key={secteur} className="py-1.5 pr-3 font-medium">
                    {kpis.jamaisEvaluesAvant}
                  </td>
                ))}
                <MoyTd
                  moy={fmtCountMoy(kpisToutes.map(({ kpis }) => kpis.jamaisEvaluesAvant))}
                  total={fmtCountTotal(kpisToutes.map(({ kpis }) => kpis.jamaisEvaluesAvant))}
                />
              </tr>
            </tbody>
          </table>
          <p className="text-xs text-slate-400 mt-3">
            Vue synthétique des 5 entités pour l'année {anneeToutes}. Pour le détail des fournisseurs communs et des
            plus grands écarts de notation entre deux entités précises, utilise le mode « 2 sections, même année ».
          </p>
        </div>
      ) : (
      <>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
              <th className="py-2 pr-3">Indicateur</th>
              <th className="py-2 pr-3">{labelA}</th>
              <th className="py-2 pr-3">{labelB}</th>
              <th className="py-2">Moyenne général</th>
            </tr>
          </thead>
          <tbody>
            <tr className="bg-slate-50">
              <td colSpan={4} className="py-1 px-2 font-semibold text-xs uppercase text-slate-500">
                Périmètre
              </td>
            </tr>
            <Row
              label="Périmètre évalué"
              a={fmtCurrency(cmp.a.perimetreEvalue)}
              b={fmtCurrency(cmp.b.perimetreEvalue)}
              moy={fmtCurrencyMoy([cmp.a.perimetreEvalue, cmp.b.perimetreEvalue])}
              total={fmtCurrencyTotal([cmp.a.perimetreEvalue, cmp.b.perimetreEvalue])}
            />
            <Row
              label="Top 10 (montant)"
              a={fmtCurrency(cmp.a.top10Montant)}
              b={fmtCurrency(cmp.b.top10Montant)}
              moy={fmtCurrencyMoy([cmp.a.top10Montant, cmp.b.top10Montant])}
            />
            <Row
              label="Top 10 (% du périmètre)"
              a={fmtPct(cmp.a.top10PctPerimetre)}
              b={fmtPct(cmp.b.top10PctPerimetre)}
              moy={fmtPctMoy([cmp.a.top10PctPerimetre, cmp.b.top10PctPerimetre])}
            />
            <Row
              label="Fournisseurs évalués"
              a={String(cmp.a.fournisseursEvalues)}
              b={String(cmp.b.fournisseursEvalues)}
              moy={fmtCountMoy([cmp.a.fournisseursEvalues, cmp.b.fournisseursEvalues])}
              total={fmtCountTotal([cmp.a.fournisseursEvalues, cmp.b.fournisseursEvalues])}
            />
            <Row
              label="% du panel fournisseur (secteur)"
              a={panelTotalA ? `${Math.round((cmp.a.fournisseursEvalues / panelTotalA) * 100)}%` : 'Non disponible'}
              b={panelTotalB ? `${Math.round((cmp.b.fournisseursEvalues / panelTotalB) * 100)}%` : 'Non disponible'}
              moy={fmtPctMoy([
                panelTotalA ? (cmp.a.fournisseursEvalues / panelTotalA) * 100 : null,
                panelTotalB ? (cmp.b.fournisseursEvalues / panelTotalB) * 100 : null,
              ])}
            />
            <Row
              label="Nombre d'évaluateurs"
              a={statA?.nbEvaluateurs != null ? String(statA.nbEvaluateurs) : 'Non disponible'}
              b={statB?.nbEvaluateurs != null ? String(statB.nbEvaluateurs) : 'Non disponible'}
              moy={fmtCountMoy([statA?.nbEvaluateurs ?? null, statB?.nbEvaluateurs ?? null])}
              total={fmtCountTotal([statA?.nbEvaluateurs ?? null, statB?.nbEvaluateurs ?? null])}
            />

            <tr className="bg-slate-50">
              <td colSpan={4} className="py-1 px-2 font-semibold text-xs uppercase text-slate-500">
                Évaluation
              </td>
            </tr>
            <Row
              label="Moyenne globale"
              a={cmp.a.moyenneGlobale != null ? `${f2(cmp.a.moyenneGlobale)} / 4 (${cellA.annee})` : '—'}
              b={cmp.b.moyenneGlobale != null ? `${f2(cmp.b.moyenneGlobale)} / 4 (${cellB.annee})` : '—'}
              moy={fmtNoteMoy([cmp.a.moyenneGlobale, cmp.b.moyenneGlobale])}
            />
            <Row
              label="Évolution vs année-1"
              a={cmp.a.evolution != null ? `${cmp.a.evolution >= 0 ? '+' : ''}${cmp.a.evolution} pt` : 'Non disponible'}
              b={cmp.b.evolution != null ? `${cmp.b.evolution >= 0 ? '+' : ''}${cmp.b.evolution} pt` : 'Non disponible'}
              moy={fmtPtMoy([cmp.a.evolution, cmp.b.evolution])}
            />
            <Row
              label="Fournisseurs communs (iso-périmètre, vs année-1)"
              a={String(cmp.a.fournisseursCommuns)}
              b={String(cmp.b.fournisseursCommuns)}
              moy={fmtCountMoy([cmp.a.fournisseursCommuns, cmp.b.fournisseursCommuns])}
            />
            <Row
              label="Moyenne iso-périmètre"
              a={cmp.a.moyenneIsoPerimetre != null ? `${f2(cmp.a.moyenneIsoPerimetre)} / 4` : 'Non disponible'}
              b={cmp.b.moyenneIsoPerimetre != null ? `${f2(cmp.b.moyenneIsoPerimetre)} / 4` : 'Non disponible'}
              moy={fmtNoteMoy([cmp.a.moyenneIsoPerimetre, cmp.b.moyenneIsoPerimetre])}
            />
            <Row
              label="Évolution iso-périmètre"
              a={cmp.a.evolutionIsoPerimetre != null ? `${cmp.a.evolutionIsoPerimetre >= 0 ? '+' : ''}${cmp.a.evolutionIsoPerimetre} pt` : 'Non disponible'}
              b={cmp.b.evolutionIsoPerimetre != null ? `${cmp.b.evolutionIsoPerimetre >= 0 ? '+' : ''}${cmp.b.evolutionIsoPerimetre} pt` : 'Non disponible'}
              moy={fmtPtMoy([cmp.a.evolutionIsoPerimetre, cmp.b.evolutionIsoPerimetre])}
            />
            <Row
              label="Fournisseurs ≥ 3,5"
              a={String(cmp.a.excellents)}
              b={String(cmp.b.excellents)}
              moy={fmtCountMoy([cmp.a.excellents, cmp.b.excellents])}
              total={fmtCountTotal([cmp.a.excellents, cmp.b.excellents])}
            />
            <Row
              label="Fournisseurs < 3"
              a={String(cmp.a.faibles)}
              b={String(cmp.b.faibles)}
              moy={fmtCountMoy([cmp.a.faibles, cmp.b.faibles])}
              total={fmtCountTotal([cmp.a.faibles, cmp.b.faibles])}
            />
            <Row
              label="dont < 2"
              a={String(cmp.a.tresFaibles)}
              b={String(cmp.b.tresFaibles)}
              moy={fmtCountMoy([cmp.a.tresFaibles, cmp.b.tresFaibles])}
              total={fmtCountTotal([cmp.a.tresFaibles, cmp.b.tresFaibles])}
            />

            <tr className="bg-slate-50">
              <td colSpan={4} className="py-1 px-2 font-semibold text-xs uppercase text-slate-500">
                Analyse détaillée
              </td>
            </tr>
            <Row
              label="À une seule évaluation"
              a={String(cmp.a.uneEvaluation)}
              b={String(cmp.b.uneEvaluation)}
              moy={fmtCountMoy([cmp.a.uneEvaluation, cmp.b.uneEvaluation])}
              total={fmtCountTotal([cmp.a.uneEvaluation, cmp.b.uneEvaluation])}
            />
            <Row
              label="Non évalués l'année précédente"
              a={String(cmp.a.nonEvaluesAnneePrecedente)}
              b={String(cmp.b.nonEvaluesAnneePrecedente)}
              moy={fmtCountMoy([cmp.a.nonEvaluesAnneePrecedente, cmp.b.nonEvaluesAnneePrecedente])}
              total={fmtCountTotal([cmp.a.nonEvaluesAnneePrecedente, cmp.b.nonEvaluesAnneePrecedente])}
            />
            <Row
              label="Jamais évalués avant"
              a={String(cmp.a.jamaisEvaluesAvant)}
              b={String(cmp.b.jamaisEvaluesAvant)}
              moy={fmtCountMoy([cmp.a.jamaisEvaluesAvant, cmp.b.jamaisEvaluesAvant])}
              total={fmtCountTotal([cmp.a.jamaisEvaluesAvant, cmp.b.jamaisEvaluesAvant])}
            />
          </tbody>
        </table>
        <p className="text-xs text-slate-400 mt-3">
          « Couverture de la dépense totale du département » n'est pas calculable : la dépense totale par département
          (hors fournisseurs évalués) n'est présente dans aucun fichier fourni. Le "panel fournisseur" utilisé pour le %
          est le nombre de fournisseurs distincts déjà vus dans l'historique de cette section, pas le panel ABACUS complet.
        </p>
      </div>

      <div className="card">
        <h3 className="font-semibold mb-3">
          Fournisseurs communs à {labelA} et {labelB} ({cmp.fournisseursCommuns.length})
        </h3>
        {cmp.fournisseursCommuns.length === 0 ? (
          <p className="text-sm text-slate-500">Aucun fournisseur commun.</p>
        ) : (
          <>
            <p className="text-sm text-slate-600 mb-3">
              Moyenne {labelA} : {cmp.moyenneCommuneA != null ? f2(cmp.moyenneCommuneA) : '—'} / 4 · Moyenne {labelB} : {cmp.moyenneCommuneB != null ? f2(cmp.moyenneCommuneB) : '—'} / 4
            </p>
            <h4 className="text-xs uppercase text-slate-500 mb-2">Plus grands écarts de notation</h4>
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                  <th className="py-1.5 pr-3">Fournisseur</th>
                  <th className="py-1.5 pr-3">{labelA}</th>
                  <th className="py-1.5 pr-3">{labelB}</th>
                  <th className="py-1.5">Écart</th>
                </tr>
              </thead>
              <tbody>
                {cmp.ecartsMax.map((e) => (
                  <tr key={e.nom} className="border-b border-slate-100">
                    <td className="py-1.5 pr-3 font-medium">{e.nom}</td>
                    <td className="py-1.5 pr-3">{f2(e.noteA)} / 4</td>
                    <td className="py-1.5 pr-3">{f2(e.noteB)} / 4</td>
                    <td className="py-1.5 font-medium">{Math.round(e.ecart * 100) / 100}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
      </>
      )}
    </div>
  )
}
