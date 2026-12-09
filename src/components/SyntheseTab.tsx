import { useEffect, useMemo, useState } from 'react'
import type { DepenseFournisseur } from '../data/depenses'
import { loadDepensesFournisseurs, loadDepensesGlobal } from '../data/depenses'
import type { LigneSpend } from '../data/spend'
import { MOIS_COURTS, SEUIL_QUEUE_CHF, dernierMois, groupeAchat, lignesSpend, sommeParCle, totaux, variation } from '../data/spend'
import type { GroupeAchat } from '../data/spend'
import { calculContrats } from '../data/analyseContrat'
import { entiteLabel } from '../data/palette'
import { dateFichier, exportXlsx } from '../lib/exportExcel'
import { BarresH, Camembert, CumulChart } from './DepenseCharts'
import { useFiltresSpend } from './FiltresSpend'

// Synthèse : « où en est-on ? » — la dépense de l'année choisie comparée à la même période de l'année précédente
// (cumul à fin septembre 2026 vs cumul à fin septembre 2025), puis d'où elle vient, avec qui, et ce qu'il faut traiter.

const fmt = (v: number) => Math.round(v).toLocaleString('fr-CH')
const fmt1 = (v: number) => v.toLocaleString('fr-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function Delta({ cur, prev }: { cur: number; prev: number }) {
  const v = variation(cur, prev)
  if (v == null) return <span className="text-slate-300">—</span>
  const hausse = v >= 0
  return (
    <span className={`text-xs font-semibold whitespace-nowrap ${hausse ? 'text-green-600' : 'text-red-600'}`}>
      {hausse ? '▲' : '▼'} {fmt1(Math.abs(v))} %
    </span>
  )
}

function Tuile({ label, valeur, prec, delta, sous }: { label: string; valeur: string; prec?: string; delta?: React.ReactNode; sous?: string }) {
  return (
    <div className="card text-center py-4">
      <div className="text-2xl font-bold text-indigo-600 whitespace-nowrap">
        {valeur}
        {delta && <span className="ml-2 align-middle">{delta}</span>}
      </div>
      <div className="text-xs text-slate-500 mt-1">{label}</div>
      {prec && <div className="text-[11px] text-slate-400 mt-0.5">{prec}</div>}
      {sous && <div className="text-[11px] text-slate-400">{sous}</div>}
    </div>
  )
}

function Top5({ titre, aide, data, libPrev, onZoom }: { titre: string; aide: string; data: { total: number; top: { nom: string; cur: number; prev: number }[] }; libPrev: string; onZoom?: (nom: string) => void }) {
  return (
    <div className="card py-3">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="font-semibold text-sm">{titre}</h4>
        <span className="text-[11px] text-slate-400">{libPrev} entre parenthèses</span>
      </div>
      <p className="text-[11px] text-slate-400 mb-1">{aide}</p>
      {data.top.length === 0 ? (
        <p className="text-xs text-slate-500">Aucune dépense.</p>
      ) : (
        <table className="w-full text-xs">
          <tbody>
            {data.top.map((x, i) => (
              <tr key={x.nom} className="border-b border-slate-100">
                <td className="py-1 pr-1 text-slate-400 w-4">{i + 1}</td>
                <td className="py-1 pr-2">
                  {onZoom ? <button className="hover:underline text-left" onClick={() => onZoom(x.nom)}>{x.nom}</button> : x.nom}
                </td>
                <td className="py-1 text-right tabular-nums font-medium">{fmt(x.cur)}</td>
                <td className="py-1 pl-1 text-right tabular-nums text-slate-400">({x.prev ? fmt(x.prev) : '—'})</td>
                <td className="py-1 pl-2 text-right w-16"><Delta cur={x.cur} prev={x.prev} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="text-[11px] text-slate-400 mt-1">Les 5 = {data.total ? fmt1((data.top.reduce((a, x) => a + x.cur, 0) / data.total) * 100) : '—'} % de ce groupe ({fmt(data.total)} CHF)</p>
    </div>
  )
}

function Section({ titre, children, aide, onExcel }: { titre: string; children: React.ReactNode; aide?: string; onExcel?: () => void }) {
  return (
    <div className="card overflow-x-auto space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h4 className="font-semibold">{titre}</h4>
        {onExcel && (
          <button className="px-2 py-0.5 rounded-full text-xs font-medium border border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100" onClick={onExcel}>
            ⬇ Excel
          </button>
        )}
      </div>
      {aide && <p className="text-xs text-slate-500">{aide}</p>}
      {children}
    </div>
  )
}

export default function SyntheseTab({ onZoom, onOuvrirContrats }: { onZoom?: (nom: string) => void; onOuvrirContrats?: () => void }) {
  const f = useFiltresSpend()
  const [fournisseurs, setFournisseurs] = useState<DepenseFournisseur[] | null>(null)
  const [partielles, setPartielles] = useState<string[]>([])

  useEffect(() => {
    loadDepensesFournisseurs().then(setFournisseurs)
    loadDepensesGlobal().then((g) => setPartielles(Object.keys(g.anneesPartielles ?? {})))
  }, [])

  const toutes = useMemo(() => (fournisseurs ? lignesSpend(fournisseurs) : []), [fournisseurs])
  const entite = f?.entite ?? ''
  const base = useMemo(() => (entite ? toutes.filter((l) => l.entite === entite) : toutes), [toutes, entite])
  const annees = useMemo(() => [...new Set(toutes.map((l) => l.annee))].sort(), [toutes])
  const an = f && f.annee !== 'toutes' ? f.annee : annees[annees.length - 1] ?? ''
  const toutesAnnees = f?.annee === 'toutes'
  const an1 = String(Number(an) - 1)
  const an2 = String(Number(an) - 2)
  const partielle = partielles.includes(an)
  // Cumul comparable : si l'année est partielle, toutes les années sont coupées au même mois.
  const moisMax = partielle ? dernierMois(toutes, an) : 11
  const sel = (a: string) => base.filter((l) => l.annee === a && l.mois <= moisMax)

  const cur = useMemo(() => sel(an), [base, an, moisMax]) // eslint-disable-line react-hooks/exhaustive-deps
  const prev = useMemo(() => sel(an1), [base, an1, moisMax]) // eslint-disable-line react-hooks/exhaustive-deps
  const tCur = useMemo(() => totaux(cur), [cur])
  const tPrev = useMemo(() => totaux(prev), [prev])
  const libPeriode = partielle ? `janv.–${MOIS_COURTS[moisMax]} ${an}` : an
  const libPrev = partielle ? `janv.–${MOIS_COURTS[moisMax]} ${an1}` : an1

  // Cumul mensuel
  const cumul = useMemo(() => {
    const serie = (a: string, limite: number) => {
      const par = Array(12).fill(0)
      for (const l of base) if (l.annee === a) par[l.mois] += l.montant
      let c = 0
      return par.map((v, i) => (i <= limite ? (c += v) : null))
    }
    return [
      { label: `${an}${partielle ? ' (en cours)' : ''}`, valeurs: serie(an, moisMax), couleur: '#4f46e5' },
      { label: an1, valeurs: serie(an1, 11), couleur: '#f59e0b' },
      { label: an2, valeurs: serie(an2, 11), couleur: '#94a3b8' },
    ].filter((s) => s.valeurs.some((v) => v != null && v !== 0))
  }, [base, an, an1, an2, moisMax, partielle])

  const tableau = (cle: (l: LigneSpend) => string | null) => {
    const a = sommeParCle(cur, cle)
    const b = sommeParCle(prev, cle)
    return [...new Set([...a.keys(), ...b.keys()])]
      .map((k) => ({ k, cur: a.get(k) ?? 0, prev: b.get(k) ?? 0 }))
      .sort((x, y) => y.cur - x.cur)
  }
  const parFamille = useMemo(() => tableau((l) => l.famille), [cur, prev]) // eslint-disable-line react-hooks/exhaustive-deps
  const parEntite = useMemo(() => tableau((l) => l.entite ?? 'AUTRES'), [cur, prev]) // eslint-disable-line react-hooks/exhaustive-deps

  // Top 20 fournisseurs + mouvements
  const fourn = useMemo(() => {
    const a = new Map<number, { nom: string; cur: number; prev: number }>()
    for (const l of cur) {
      const e = a.get(l.nfr) ?? { nom: l.nom, cur: 0, prev: 0 }
      e.cur += l.montant
      a.set(l.nfr, e)
    }
    for (const l of prev) {
      const e = a.get(l.nfr) ?? { nom: l.nom, cur: 0, prev: 0 }
      e.prev += l.montant
      a.set(l.nfr, e)
    }
    // « nouveau » = aucune dépense avant la période étudiée
    const avant = new Set<number>()
    for (const l of base) if (l.annee < an && l.montant !== 0) avant.add(l.nfr)
    const lignes = [...a.entries()].map(([nfr, v]) => ({ nfr, ...v, nouveau: v.cur > 0 && !avant.has(nfr) && v.prev <= 0 }))
    return lignes
  }, [cur, prev, base, an])
  const top20 = useMemo(() => [...fourn].sort((x, y) => y.cur - x.cur).slice(0, 20), [fourn])

  // Top 5 par groupe d'achat (fournitures / sous-traitance et lots EG), avec N-1 à période égale.
  const top5 = useMemo(() => {
    const parGroupe = (g: GroupeAchat) => {
      const m = new Map<number, { nom: string; cur: number; prev: number }>()
      const ajoute = (l: LigneSpend, cle: 'cur' | 'prev') => {
        const e = m.get(l.nfr) ?? { nom: l.nom, cur: 0, prev: 0 }
        e[cle] += l.montant
        m.set(l.nfr, e)
      }
      for (const l of cur) if (groupeAchat(l.famille) === g) ajoute(l, 'cur')
      for (const l of prev) if (groupeAchat(l.famille) === g) ajoute(l, 'prev')
      const liste = [...m.values()]
      return { total: liste.reduce((a, x) => a + x.cur, 0), top: liste.sort((x, y) => y.cur - x.cur).slice(0, 5) }
    }
    return { fournitures: parGroupe('fournitures'), soustraitance: parGroupe('soustraitance') }
  }, [cur, prev])

  // Contrats (BFA) : dépense, nombre de fournisseurs sous contrat, N-1 à période égale et à périmètre constant.
  const contrats = useMemo(
    () => (toutesAnnees ? null : calculContrats({ base, comparer: true, an, dansCur: (l) => l.annee === an && l.mois <= moisMax, dansPrev: (l) => l.annee === an1 && l.mois <= moisMax })),
    [base, an, an1, moisMax, toutesAnnees],
  )

  if (!fournisseurs || !f) return <p className="text-sm text-slate-500">Chargement de la synthèse…</p>
  if (toutesAnnees) {
    return (
      <div className="card text-sm text-slate-600">
        La synthèse compare une année à la précédente : choisissez une année dans la barre du haut (la dernière est sélectionnée par défaut).
        <button className="ml-2 text-indigo-600 hover:underline" onClick={() => f.setAnnee(f.anneeEnCours)}>
          Revenir à {f.anneeEnCours}
        </button>
      </div>
    )
  }

  const contexte = `${entite ? entiteLabel(entite) : 'Toutes entités'} · ${libPeriode} vs ${libPrev}`
  const exportTout = () =>
    exportXlsx(`synthese_depense_${dateFichier()}`, [
      { nom: 'Indicateurs', lignes: [[contexte], ['Indicateur', libPeriode, libPrev], ['Dépense HT', Math.round(tCur.total), Math.round(tPrev.total)], ['Fournisseurs actifs', tCur.nbFournisseurs, tPrev.nbFournisseurs], ['Factures', tCur.nbFactures, tPrev.nbFactures], ['Facture moyenne HT', Math.round(tCur.factureMoyenne ?? 0), Math.round(tPrev.factureMoyenne ?? 0)], ['Part du top 20 %', tCur.top20Pct != null ? Math.round(tCur.top20Pct * 10) / 10 : null, tPrev.top20Pct != null ? Math.round(tPrev.top20Pct * 10) / 10 : null], ['Fournisseurs pour 80 % de la dépense', tCur.n80, tPrev.n80], [`Fournisseurs < ${SEUIL_QUEUE_CHF} CHF`, tCur.queueNb, tPrev.queueNb]] },
      { nom: 'Familles', lignes: [[contexte], ["Famille d'achat", `${libPeriode} CHF HT`, `${libPrev} CHF HT`], ...parFamille.map((r) => [r.k, Math.round(r.cur), Math.round(r.prev)] as (string | number)[])] },
      { nom: 'Top 20 fournisseurs', lignes: [[contexte], ['Fournisseur', `${libPeriode} CHF HT`, `${libPrev} CHF HT`], ...top20.map((r) => [r.nom, Math.round(r.cur), Math.round(r.prev)] as (string | number)[])] },
    ])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-xs text-slate-500">
          <strong>{libPeriode}</strong> comparé à <strong>{libPrev}</strong> (même période) — {entite ? entiteLabel(entite) : 'toutes entités'} — montants HT.
        </p>
        <button className="px-2 py-0.5 rounded-full text-xs font-medium border border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100" onClick={exportTout}>
          ⬇ Excel (synthèse)
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Tuile label="Dépense totale HT" valeur={fmt(tCur.total)} delta={<Delta cur={tCur.total} prev={tPrev.total} />} prec={`${libPrev} : ${fmt(tPrev.total)} CHF`} />
        <Tuile label="Panier moyen" valeur={tCur.factureMoyenne != null ? fmt(tCur.factureMoyenne) : '—'} delta={<Delta cur={tCur.factureMoyenne ?? 0} prev={tPrev.factureMoyenne ?? 0} />} prec={`${libPrev} : ${fmt(tPrev.factureMoyenne ?? 0)} CHF par facture`} />
        <Tuile label="Nombre de factures" valeur={fmt(tCur.nbFactures)} delta={<Delta cur={tCur.nbFactures} prev={tPrev.nbFactures} />} prec={`${libPrev} : ${fmt(tPrev.nbFactures)}`} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <Tuile label="Fournisseurs actifs" valeur={fmt(tCur.nbFournisseurs)} delta={<Delta cur={tCur.nbFournisseurs} prev={tPrev.nbFournisseurs} />} prec={`${libPrev} : ${fmt(tPrev.nbFournisseurs)}`} sous={`${tCur.n80} fournisseurs font 80 % de la dépense`} />
        <Top5 titre="Top 5 fournitures" aide="Fournisseurs de matériaux et marchands" data={top5.fournitures} libPrev={libPrev} onZoom={onZoom} />
        <Top5 titre="Top 5 sous-traitance et EG" aide="Sous-traitants et lots CFC des entreprises générales" data={top5.soustraitance} libPrev={libPrev} onZoom={onZoom} />
      </div>

      {contrats && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Tuile
            label="Dépense sous contrat BFA"
            valeur={fmt(contrats.cCur)}
            delta={<Delta cur={contrats.cCur} prev={contrats.cPrev} />}
            prec={`${libPrev} : ${fmt(contrats.cPrev)} CHF`}
            sous={`${contrats.totCur ? fmt1((contrats.cCur / contrats.totCur) * 100) : '—'} % de la dépense · à périmètre constant (contrats déjà en vigueur) : ${variation(contrats.cCur, contrats.cPrevConstant) != null ? `${variation(contrats.cCur, contrats.cPrevConstant)! > 0 ? '+' : ''}${fmt1(variation(contrats.cCur, contrats.cPrevConstant)!)} %` : '—'}`}
          />
          <Tuile
            label="Fournisseurs sous contrat BFA"
            valeur={`${contrats.nbActifs}`}
            delta={<Delta cur={contrats.nbActifs} prev={contrats.nbActifsPrev} />}
            prec={`${libPrev} : ${contrats.nbActifsPrev}`}
            sous={`sur ${contrats.nbContrats} contrats en vigueur`}
          />
        </div>
      )}
      {contrats && onOuvrirContrats && (
        <div className="-mt-2 text-right">
          <button className="text-xs text-indigo-600 hover:underline" onClick={onOuvrirContrats}>Analyse contrat →</button>
        </div>
      )}

      <Section titre="Dépense cumulée mois par mois" aide="Cumul de la dépense HT depuis janvier. L'année en cours (trait plein) est comparée aux années précédentes au même mois.">
        {cumul.length ? <CumulChart mois={MOIS_COURTS} series={cumul} /> : <p className="text-sm text-slate-500">Aucune donnée.</p>}
      </Section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Section titre="Par famille d'achat">
          <Camembert lignes={parFamille.map((r) => ({ label: r.k, valeur: r.cur }))} />
          <table className="text-xs w-full">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-200">
                <th className="py-1 px-1">Famille</th>
                <th className="py-1 px-1 text-right">{libPeriode}</th>
                <th className="py-1 px-1 text-right">Évolution</th>
              </tr>
            </thead>
            <tbody>
              {parFamille.slice(0, 10).map((r) => (
                <tr key={r.k} className="border-b border-slate-100">
                  <td className="py-1 px-1">{r.k}</td>
                  <td className="py-1 px-1 text-right tabular-nums">{fmt(r.cur)}</td>
                  <td className="py-1 px-1 text-right">
                    <Delta cur={r.cur} prev={r.prev} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
        {!entite ? (
          <Section titre="Par entité">
            <Camembert lignes={parEntite.map((r) => ({ label: entiteLabel(r.k), valeur: r.cur }))} />
            <table className="text-xs w-full">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200">
                  <th className="py-1 px-1">Entité</th>
                  <th className="py-1 px-1 text-right">{libPeriode}</th>
                  <th className="py-1 px-1 text-right">Évolution</th>
                </tr>
              </thead>
              <tbody>
                {parEntite.map((r) => (
                  <tr key={r.k} className="border-b border-slate-100">
                    <td className="py-1 px-1">{entiteLabel(r.k)}</td>
                    <td className="py-1 px-1 text-right tabular-nums">{fmt(r.cur)}</td>
                    <td className="py-1 px-1 text-right">
                      <Delta cur={r.cur} prev={r.prev} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        ) : (
          <Section titre="Par famille d'achat — répartition">
            <BarresH lignes={parFamille.slice(0, 10).map((r) => ({ label: r.k, valeur: r.cur, pct: tCur.total > 0 ? (r.cur / tCur.total) * 100 : null }))} />
          </Section>
        )}
      </div>

      <Section titre="Les 20 plus gros fournisseurs" aide={`Ils représentent ${tCur.top20Pct != null ? fmt1(tCur.top20Pct) : '—'} % de la dépense. Cliquez un nom pour ouvrir sa fiche.`}>
        <table className="text-xs w-full">
          <thead>
            <tr className="text-left text-slate-500 border-b border-slate-200">
              <th className="py-1 px-1">#</th>
              <th className="py-1 px-1">Fournisseur</th>
              <th className="py-1 px-1 text-right">{libPeriode}</th>
              <th className="py-1 px-1 text-right">Part</th>
              <th className="py-1 px-1 text-right">{libPrev}</th>
              <th className="py-1 px-1 text-right">Évolution</th>
            </tr>
          </thead>
          <tbody>
            {top20.map((r, i) => (
              <tr key={r.nfr} className="border-b border-slate-100">
                <td className="py-1 px-1 text-slate-400">{i + 1}</td>
                <td className="py-1 px-1 font-medium">
                  {onZoom ? (
                    <button className="hover:underline text-left" onClick={() => onZoom(r.nom)}>
                      {r.nom}
                    </button>
                  ) : (
                    r.nom
                  )}
                </td>
                <td className="py-1 px-1 text-right tabular-nums">{fmt(r.cur)}</td>
                <td className="py-1 px-1 text-right tabular-nums">{tCur.total > 0 ? fmt1((r.cur / tCur.total) * 100) : '—'} %</td>
                <td className="py-1 px-1 text-right tabular-nums text-slate-500">{fmt(r.prev)}</td>
                <td className="py-1 px-1 text-right">
                  <Delta cur={r.cur} prev={r.prev} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </div>
  )
}
