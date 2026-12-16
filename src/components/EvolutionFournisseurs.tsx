import { useMemo } from 'react'
import { MOIS_COURTS, dernierMois } from '../data/spend'
import { renouvellementParAnnee } from '../data/renouvellement'
import { usePeriodeSpend } from '../data/usePeriodeSpend'

// Deux graphiques d'évolution (année après année) : nombre de fournisseurs actifs et taux de renouvellement du panel.
// Année partielle : valeur de la période (ex. janv.–sept.) ; le repère creux = même période de l'année précédente.

interface Point { annee: string; libelle: string; valeur: number; partielle: boolean; ref: number | null }

function Courbe({ titre, points, format, enPoints = false, couleur }: { titre: string; points: Point[]; format: (v: number) => string; enPoints?: boolean; couleur: string }) {
  if (points.length === 0) return null
  const W = 520, H = 250, P = { t: 40, r: 24, b: 40, l: 50 }
  const iw = W - P.l - P.r, ih = H - P.t - P.b
  const tous = points.flatMap((p) => [p.valeur, p.ref ?? p.valeur])
  const max = Math.max(1, ...tous) * 1.15
  const min = 0
  const gw = iw / points.length
  const cx = (i: number) => P.l + gw * i + gw / 2
  const y = (v: number) => P.t + ih - ((v - min) / (max - min)) * ih
  const ligne = points.map((p, i) => `${cx(i)},${y(p.valeur)}`).join(' ')
  return (
    <div className="card">
      <h3 className="font-semibold mb-1">{titre}</h3>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={titre}>
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={P.l} x2={W - P.r} y1={y(max * t)} y2={y(max * t)} stroke="#e2e8f0" />
            <text x={P.l - 6} y={y(max * t)} textAnchor="end" dominantBaseline="middle" fontSize={10} fill="#94a3b8">
              {format(max * t)}
            </text>
          </g>
        ))}
        <polyline points={ligne} fill="none" stroke={couleur} strokeWidth={2.5} />
        {points.map((p, i) => {
          const prev = i > 0 ? points[i - 1] : null
          // Évolution : année complète vs N-1 ; année partielle vs même période N-1 (repère creux).
          const base = p.partielle ? p.ref : prev?.valeur ?? null
          const delta = base != null && base > 0 ? p.valeur - base : null
          const rel = base != null && base > 0 ? (p.valeur / base - 1) * 100 : null
          const txt = enPoints ? (delta == null ? '' : `${delta >= 0 ? '+' : '−'}${Math.abs(delta).toLocaleString('fr-CH', { maximumFractionDigits: 1 })} pt`) : rel == null ? '' : `${rel >= 0 ? '+' : '−'}${Math.abs(rel).toLocaleString('fr-CH', { maximumFractionDigits: 1 })} %`
          const baisse = (delta ?? 0) < 0
          return (
            <g key={p.annee}>
              {p.partielle && p.ref != null && (
                <circle cx={cx(i)} cy={y(p.ref)} r={5} fill="white" stroke="#94a3b8" strokeWidth={2}>
                  <title>{`${p.libelle} — même période ${Number(p.annee) - 1} : ${format(p.ref)}`}</title>
                </circle>
              )}
              <circle cx={cx(i)} cy={y(p.valeur)} r={4.5} fill={couleur}>
                <title>{`${p.libelle} : ${format(p.valeur)}`}</title>
              </circle>
              <text x={cx(i)} y={y(p.valeur) - 22} textAnchor="middle" fontSize={12} fontWeight={700} fill="#1e293b">{format(p.valeur)}</text>
              <text x={cx(i)} y={y(p.valeur) - 9} textAnchor="middle" fontSize={10} fontWeight={600} fill={txt ? (baisse ? '#dc2626' : '#ea580c') : '#94a3b8'}>{txt}</text>
              <text x={cx(i)} y={H - 20} textAnchor="middle" fontSize={11} fill="#475569">{p.annee}</text>
              {p.partielle && <text x={cx(i)} y={H - 7} textAnchor="middle" fontSize={9} fill="#94a3b8">{p.libelle.replace(`${p.annee} `, '').replace(/[()]/g, '')}</text>}
            </g>
          )
        })}
      </svg>
      <p className="text-[11px] text-slate-400">
        Variation vs année précédente (année partielle : vs même période, repère creux).
      </p>
    </div>
  )
}

export default function EvolutionFournisseurs() {
  const P = usePeriodeSpend()
  const { base, toutes, annees, partielles, charge } = P
  const data = useMemo(() => {
    if (!charge) return null
    const ren = renouvellementParAnnee(base, toutes, annees, partielles)
    const actifsDe = (an: string, moisMax: number) => {
      const m = new Map<number, number>()
      for (const l of base) if (l.annee === an && l.mois <= moisMax) m.set(l.nfr, (m.get(l.nfr) ?? 0) + l.montant)
      return [...m.values()].filter((v) => v > 0).length
    }
    const actifs: Point[] = annees.map((an) => {
      const partielle = partielles.includes(an)
      const moisMax = partielle ? dernierMois(toutes, an) : 11
      const an1 = String(Number(an) - 1)
      return {
        annee: an,
        libelle: partielle ? `${an} (janv.–${MOIS_COURTS[moisMax]})` : an,
        valeur: actifsDe(an, moisMax),
        partielle,
        ref: partielle && annees.includes(an1) ? actifsDe(an1, moisMax) : null,
      }
    })
    const taux: Point[] = ren.filter((r) => r.taux != null).map((r) => {
      const prev = ren.find((x) => x.annee === String(Number(r.annee) - 1))
      return {
        annee: r.annee,
        libelle: r.partielle ? `${r.annee} (janv.–${MOIS_COURTS[r.moisMax]})` : r.annee,
        valeur: Math.round((r.taux ?? 0) * 10) / 10,
        partielle: r.partielle,
        ref: r.partielle && prev?.taux != null ? Math.round(prev.taux * 10) / 10 : null,
      }
    })
    return { actifs, taux }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, toutes, annees.join(','), partielles.join(','), charge])
  if (!data) return null
  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <Courbe titre="Évolution du nombre de fournisseurs actifs" points={data.actifs} format={(v) => Math.round(v).toLocaleString('fr-CH')} couleur="#0039A6" />
      <Courbe titre="Évolution du taux de renouvellement" points={data.taux} format={(v) => `${v.toLocaleString('fr-CH', { maximumFractionDigits: 1 })} %`} enPoints couleur="#0d9488" />
    </div>
  )
}
