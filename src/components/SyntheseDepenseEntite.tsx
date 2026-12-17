import { useEffect, useMemo, useState } from 'react'
import { loadDepensesFournisseurs, loadDepensesGlobal } from '../data/depenses'
import { MOIS_COURTS, dernierMois, lignesSpend, totaux, variation } from '../data/spend'
import type { LigneSpend } from '../data/spend'
import { entiteLabel } from '../data/palette'

// Synthèse de dépense (HT) d'une entité pour la revue mensuelle des évaluations : lien avec l'Analyse de la dépense.
// Année en cours comparée à l'année précédente à PÉRIODE ÉGALE (janv.→dernier mois disponible).
// La dépense sous contrat BFA n'est volontairement PAS reprise ici (demande du propriétaire, 17.12.2026).

const fmt = (v: number) => Math.round(v).toLocaleString('fr-CH')
const pctTxt = (v: number | null) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toLocaleString('fr-CH', { maximumFractionDigits: 1 })} %`)
const coul = (v: number | null) => (v == null ? 'text-slate-400' : v >= 0 ? 'text-orange-600' : 'text-green-700')

function Tuile({ t, v, prev, evo }: { t: string; v: string; prev: string; evo: number | null }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <div className="text-xs uppercase text-slate-500">{t}</div>
      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums">{v}</span>
        <span className={`text-xs font-medium ${coul(evo)}`}>{pctTxt(evo)}</span>
      </div>
      <div className="text-[10px] text-slate-400">{prev}</div>
    </div>
  )
}

function Top5({ titre, lignes }: { titre: string; lignes: { nom: string; cur: number; prev: number }[] }) {
  return (
    <div>
      <div className="text-xs uppercase text-slate-500 mb-1">{titre}</div>
      {lignes.length === 0 ? (
        <p className="text-sm text-slate-400">Aucune dépense.</p>
      ) : (
        <table className="w-full text-sm">
          <tbody>
            {lignes.map((l) => (
              <tr key={l.nom} className="border-b border-slate-100">
                <td className="py-1 pr-2">{l.nom}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{fmt(l.cur)}</td>
                <td className="py-1 pr-2 text-right text-xs text-slate-400 tabular-nums">({fmt(l.prev)})</td>
                <td className={`py-1 text-right text-xs tabular-nums ${coul(variation(l.cur, l.prev))}`}>{pctTxt(variation(l.cur, l.prev))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function topPar(l: LigneSpend[], lp: LigneSpend[], cle: (x: LigneSpend) => string | null, n = 5) {
  const cur = new Map<string, number>()
  const prev = new Map<string, number>()
  for (const x of l) { const k = cle(x); if (k) cur.set(k, (cur.get(k) ?? 0) + x.montant) }
  for (const x of lp) { const k = cle(x); if (k) prev.set(k, (prev.get(k) ?? 0) + x.montant) }
  return [...cur.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, n).map(([nom, c]) => ({ nom, cur: c, prev: prev.get(nom) ?? 0 }))
}

export default function SyntheseDepenseEntite({ entite, annee, onOuvrirDepense }: { entite: string; annee: number; onOuvrirDepense?: (entite: string) => void }) {
  const [toutes, setToutes] = useState<LigneSpend[] | null>(null)
  const [partielles, setPartielles] = useState<string[]>([])
  const [erreur, setErreur] = useState<string | null>(null)
  useEffect(() => {
    loadDepensesFournisseurs().then((f) => setToutes(lignesSpend(f))).catch((e) => setErreur(e.message ?? 'Chargement impossible'))
    loadDepensesGlobal().then((g) => setPartielles(Object.keys(g.anneesPartielles ?? {}))).catch(() => undefined)
  }, [])

  const an = String(annee)
  const an1 = String(annee - 1)
  const calc = useMemo(() => {
    if (!toutes) return null
    const partielle = partielles.includes(an)
    const moisMax = partielle ? dernierMois(toutes, an) : 11
    const base = toutes.filter((l) => l.entite === entite)
    const cur = base.filter((l) => l.annee === an && l.mois <= moisMax)
    const prev = base.filter((l) => l.annee === an1 && l.mois <= moisMax)
    const tc = totaux(cur)
    const tp = totaux(prev)
    const mensuel = MOIS_COURTS.slice(0, moisMax + 1).map((m, i) => ({
      m,
      cur: cur.filter((l) => l.mois === i).reduce((s, l) => s + l.montant, 0),
      prev: prev.filter((l) => l.mois === i).reduce((s, l) => s + l.montant, 0),
    }))
    return {
      libCur: partielle ? `janv.–${MOIS_COURTS[moisMax]} ${an}` : an,
      libPrev: partielle ? `janv.–${MOIS_COURTS[moisMax]} ${an1}` : an1,
      tc, tp, mensuel,
      fournisseurs: topPar(cur, prev, (l) => l.nom),
      chantiers: topPar(cur, prev, (l) => (l.chantierNom ? (l.chantier ? `${l.chantier} — ${l.chantierNom}` : l.chantierNom) : l.chantier)),
    }
  }, [toutes, partielles, entite, an, an1])

  const titre = `Dépense ${entiteLabel(entite)} ${annee}`
  if (erreur) return <div className="card"><h3 className="font-semibold">{titre}</h3><p className="text-sm text-red-600 mt-1">{erreur}</p></div>
  if (!calc) return <div className="card"><h3 className="font-semibold">{titre}</h3><p className="text-sm text-slate-400 mt-1">Chargement de la dépense…</p></div>
  const { tc, tp } = calc
  return (
    <div className="card space-y-4">
      <div className="flex items-center gap-3 flex-wrap">
        <h3 className="font-semibold">{titre}</h3>
        <span className="text-xs text-slate-400">HT · {calc.libCur} vs {calc.libPrev} (période égale)</span>
        {onOuvrirDepense && (
          <button className="ml-auto text-xs border rounded px-2 py-1 hover:bg-slate-50" onClick={() => onOuvrirDepense(entite)}>Analyse de la dépense →</button>
        )}
      </div>
      {tc.total === 0 && tp.total === 0 ? (
        <p className="text-sm text-slate-400">Aucune dépense pour cette entité sur la période.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Tuile t="Dépense totale HT" v={fmt(tc.total)} prev={`${calc.libPrev} : ${fmt(tp.total)}`} evo={variation(tc.total, tp.total)} />
            <Tuile t="Factures" v={fmt(tc.nbFactures)} prev={`${calc.libPrev} : ${fmt(tp.nbFactures)}`} evo={variation(tc.nbFactures, tp.nbFactures)} />
            <Tuile t="Panier moyen" v={tc.factureMoyenne == null ? '—' : fmt(tc.factureMoyenne)} prev={`${calc.libPrev} : ${tp.factureMoyenne == null ? '—' : fmt(tp.factureMoyenne)}`} evo={tc.factureMoyenne != null && tp.factureMoyenne ? variation(tc.factureMoyenne, tp.factureMoyenne) : null} />
            <Tuile t="Fournisseurs actifs" v={fmt(tc.nbFournisseurs)} prev={`${calc.libPrev} : ${fmt(tp.nbFournisseurs)} · ${tc.n80} font 80 %`} evo={variation(tc.nbFournisseurs, tp.nbFournisseurs)} />
          </div>
          <div className="grid md:grid-cols-2 gap-6">
            <Top5 titre="Top 5 fournisseurs (période égale N-1 entre parenthèses)" lignes={calc.fournisseurs} />
            <Top5 titre="Top 5 chantiers" lignes={calc.chantiers} />
          </div>
          <div>
            <div className="text-xs uppercase text-slate-500 mb-1">Dépense mensuelle HT</div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                    <th className="py-2 pr-3">Mois</th>
                    <th className="py-2 pr-3 text-right">{an}</th>
                    <th className="py-2 pr-3 text-right">{an1}</th>
                    <th className="py-2 text-right">Évolution</th>
                  </tr>
                </thead>
                <tbody>
                  {calc.mensuel.map((x) => (
                    <tr key={x.m} className="border-b border-slate-100">
                      <td className="py-1.5 pr-3 capitalize">{x.m}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{fmt(x.cur)}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums text-slate-500">{fmt(x.prev)}</td>
                      <td className={`py-1.5 text-right tabular-nums ${coul(variation(x.cur, x.prev))}`}>{pctTxt(variation(x.cur, x.prev))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
