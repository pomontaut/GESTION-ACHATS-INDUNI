import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { Dossier, Profile } from './types'
import { isSupabaseConfigured } from './lib/supabase'
import { getSession, onAuthStateChange, signOut } from './lib/auth'
import { getMyProfile } from './data/db'
import { canViewSection, isAdminProfile } from './data/permissions'
import DossiersList from './components/DossiersList'
import Workspace from './components/Workspace'
import FournisseursAnnuaire from './components/FournisseursAnnuaire'
import EvaluationDashboard from './components/EvaluationDashboard'
import FormulaireEvaluationTab from './components/FormulaireEvaluationTab'
import AdminUsersTab from './components/AdminUsersTab'
import LoginScreen from './components/LoginScreen'
import ChangePasswordScreen from './components/ChangePasswordScreen'
import EvaluationLienPage from './components/EvaluationLienPage'
import EnvoiEvaluationsTab from './components/EnvoiEvaluationsTab'

type View = 'formulaire' | 'envoi' | 'dossiers' | 'fournisseurs' | 'evaluation' | 'depense' | 'admin'

// Fonctionnalités mises en pause indépendamment des droits par compte (voir historique de
// l'app) — repasser à true pour les rendre à nouveau accessibles aux comptes qui y ont droit.
const FEATURE_SEANCE_LANCEMENT_ENABLED = false
const FEATURE_FOURNISSEURS_ENABLED = false

// Masquage TEMPORAIRE de l'onglet « Analyse Dépense » à partir de cette date (14h55, heure de Zurich). Mettre null pour le rétablir.
const MASQUER_DEPENSE_DEPUIS: Date | null = null

function visibleViews(profile: Profile): View[] {
  const views: View[] = []
  if (canViewSection(profile, 'formulaire')) views.push('formulaire')
  if (canViewSection(profile, 'envoi')) views.push('envoi')
  if (canViewSection(profile, 'evaluation')) views.push('evaluation')
  if (canViewSection(profile, 'depense') && !(MASQUER_DEPENSE_DEPUIS && Date.now() >= MASQUER_DEPENSE_DEPUIS.getTime())) views.push('depense')
  if (FEATURE_SEANCE_LANCEMENT_ENABLED && profile.canViewSeanceLancement) views.push('dossiers')
  if (FEATURE_FOURNISSEURS_ENABLED && profile.canViewFournisseurs) views.push('fournisseurs')
  if (isAdminProfile(profile)) views.push('admin')
  return views
}

const VIEW_LABELS: Record<View, string> = {
  evaluation: 'Évaluation',
  depense: 'Analyse Dépense',
  formulaire: "Formulaire d'évaluation",
  envoi: 'Envoi et suivi des évaluations',
  dossiers: 'Séance de lancement achats',
  fournisseurs: 'Fournisseurs',
  admin: 'Administration',
}

/** Accès libre (sans compte) : seulement la section « Évaluation » en lecture seule (vue d'ensemble, secteurs,
 * comparaison, zoom évaluation, blacklist). Tout le reste (dépense, formulaire, envoi, administration) demande un compte. */
const PROFIL_PUBLIC: Profile = {
  id: 'public', email: '', fullName: '', isAdmin: false,
  canViewOverview: true, canViewSecteur: true, canViewComparaison: true, canViewBlacklist: true, canViewZoomEvaluation: true,
  canViewDepense: false, canViewConsortium: false, canViewFormulaire: false, canViewChantiers: false, canViewSynthese: false,
  canViewAnalyseFournisseurs: false, canViewPaiement: false, canViewRequete: false, canViewContrats: false, canViewContratheque: false,
  canViewZoomFournisseur: false, canViewBfa: false, canViewEnvoiEvaluations: false, canViewSeanceLancement: false,
  canViewFournisseurs: false, createdAt: '',
}

/** Lien d'évaluation envoyé à un conducteur de travaux (?eval=<jeton>) : page publique, sans compte ni connexion. */
export default function App() {
  const token = new URLSearchParams(window.location.search).get('eval')
  if (token && isSupabaseConfigured) return <EvaluationLienPage token={token} />
  return <AppConnectee />
}

function AppConnectee() {
  const [sessionLoading, setSessionLoading] = useState(true)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileLoading, setProfileLoading] = useState(false)
  const [profileError, setProfileError] = useState<string | null>(null)
  const [view, setView] = useState<View | null>(null)
  // Entité préréglée à l'ouverture de « Analyse Dépense » depuis la revue mensuelle (lien « Analyse de la dépense → »).
  const [entiteDepense, setEntiteDepense] = useState('')
  const [openDossierId, setOpenDossierId] = useState<string | null>(null)
  const [showLogin, setShowLogin] = useState(false)

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setSessionLoading(false)
      return
    }
    getSession()
      .then(setSession)
      .finally(() => setSessionLoading(false))
    return onAuthStateChange((s) => {
      setSession(s)
      if (!s) {
        setProfile(null)
        setView(null)
      }
    })
  }, [])

  useEffect(() => {
    if (!session) return
    setProfileLoading(true)
    setProfileError(null)
    getMyProfile(session.user.id)
      .then((p) => {
        // Compte créé avant l'existence de la table `profiles` (ou trigger non déclenché) :
        // repli sur un profil vide plutôt que de rester bloqué sur "Chargement…" — isAdminProfile()
        // garde quand même l'accès total pour l'admin permanent même sans ligne en base.
        const resolved: Profile = p ?? {
          id: session.user.id,
          email: session.user.email ?? '',
          fullName: '',
          isAdmin: false,
          canViewOverview: false,
          canViewSecteur: false,
          canViewComparaison: false,
          canViewDepense: false,
          canViewConsortium: false,
          canViewBlacklist: false,
          canViewFormulaire: false,
          canViewZoomEvaluation: false,
          canViewChantiers: false,
          canViewSynthese: false,
          canViewAnalyseFournisseurs: false,
          canViewPaiement: false,
          canViewRequete: false,
          canViewContratheque: false,
          canViewContrats: false,
          canViewZoomFournisseur: false,
          canViewBfa: false,
          canViewEnvoiEvaluations: false,
          canViewSeanceLancement: false,
          canViewFournisseurs: false,
          createdAt: '',
        }
        setProfile(resolved)
        setView(visibleViews(resolved)[0] ?? null)
      })
      .catch((e) => setProfileError((e as Error).message))
      .finally(() => setProfileLoading(false))
  }, [session])

  async function handleSignOut() {
    await signOut()
    setSession(null)
    setProfile(null)
    setView(null)
    setOpenDossierId(null)
  }

  const allowed = profile ? visibleViews(profile) : []

  return (
    <div className="min-h-screen">
      <header className="bg-gradient-to-r from-brand-from to-brand-to text-white px-6 py-5">
        {/* Titre temporairement renommé (bascule prévue plus tard vers "SLA — Séance de lancement achats") */}
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-4">
            <img src="/logo-induni-blanc.svg" alt="INDUNI" className="h-10 w-auto" />
            <h1 className="text-2xl font-bold">Dashboard Achat</h1>
          </div>
          {!session && !sessionLoading && isSupabaseConfigured && (
            <button className="text-sm text-white/90 hover:text-white underline" onClick={() => setShowLogin(!showLogin)}>
              {showLogin ? "← Retour à l'évaluation" : 'Se connecter'}
            </button>
          )}
          {session && (
            <div className="flex items-center gap-3 text-sm text-white/90">
              <span>{profile?.fullName || session.user.email}</span>
              <button className="text-white/80 hover:text-white underline" onClick={handleSignOut}>
                Se déconnecter
              </button>
            </div>
          )}
        </div>
        {!openDossierId && profile && (
          <nav className="flex gap-4 mt-4">
            {allowed.map((v) => (
              <button
                key={v}
                className={`text-sm font-medium pb-1 border-b-2 ${view === v ? 'border-white' : 'border-transparent text-white/70'}`}
                onClick={() => setView(v)}
              >
                {VIEW_LABELS[v]}
              </button>
            ))}
          </nav>
        )}
      </header>

      {!isSupabaseConfigured ? (
        <div className="max-w-2xl mx-auto mt-10 px-4">
          <div className="card border-amber-300 bg-amber-50">
            <h2 className="text-lg font-semibold mb-2">Configuration requise</h2>
            <p className="text-sm text-slate-700">
              Les variables d'environnement <code className="font-mono">VITE_SUPABASE_URL</code> et{' '}
              <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> ne sont pas définies. Copiez{' '}
              <code className="font-mono">.env.example</code> vers <code className="font-mono">.env</code> et
              renseignez les valeurs de votre projet Supabase (voir README).
            </p>
          </div>
        </div>
      ) : sessionLoading ? (
        <p className="text-sm text-slate-500 text-center mt-10">Chargement…</p>
      ) : !session ? (
        showLogin ? <LoginScreen /> : <EvaluationDashboard key="public" profile={PROFIL_PUBLIC} section="evaluation" />
      ) : session.user.user_metadata?.must_change_password ? (
        <ChangePasswordScreen email={session.user.email ?? ''} onDone={() => getSession().then(setSession)} />
      ) : profileError ? (
        <div className="max-w-2xl mx-auto mt-10 px-4">
          <div className="card border-red-300 bg-red-50">
            <p className="text-sm text-red-700">Erreur lors du chargement de votre profil : {profileError}</p>
          </div>
        </div>
      ) : profileLoading || !profile ? (
        <p className="text-sm text-slate-500 text-center mt-10">Chargement de votre profil…</p>
      ) : allowed.length === 0 ? (
        <div className="max-w-md mx-auto mt-16 px-4">
          <div className="card text-center">
            <h2 className="text-lg font-semibold mb-2">Aucun accès pour l'instant</h2>
            <p className="text-sm text-slate-600">
              Votre compte ({profile.email}) n'a pas encore de droit d'accès. Demandez à un administrateur de vous en
              attribuer.
            </p>
          </div>
        </div>
      ) : openDossierId ? (
        <Workspace dossierId={openDossierId} onBack={() => setOpenDossierId(null)} />
      ) : view === 'fournisseurs' ? (
        <FournisseursAnnuaire />
      ) : view === 'evaluation' || view === 'depense' ? (
        <EvaluationDashboard key={`${view}-${entiteDepense}`} profile={profile} section={view} entiteInitiale={view === 'depense' ? entiteDepense : ''} />
      ) : view === 'envoi' ? (
        <EnvoiEvaluationsTab
          profile={profile}
          onOuvrirDepense={
            allowed.includes('depense')
              ? (e) => {
                  setEntiteDepense(e)
                  setView('depense')
                }
              : undefined
          }
        />
      ) : view === 'formulaire' ? (
        <FormulaireEvaluationTab peutSupprimer={isAdminProfile(profile)} />
      ) : view === 'admin' ? (
        <AdminUsersTab />
      ) : view === 'dossiers' ? (
        <DossiersList onOpen={setOpenDossierId} />
      ) : null}
    </div>
  )
}
