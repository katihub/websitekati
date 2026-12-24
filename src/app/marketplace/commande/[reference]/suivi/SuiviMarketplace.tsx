'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { FormEvent } from 'react'
import { useCallback, useEffect, useState } from 'react'

import { ApercuPieces, PIECES_MAX_PAR_MESSAGE, TYPES_PIECES, taillePiece, verifierPieces, type VerificationPieces } from '@/components/marketplace/ApercuPieces'
import { ChampTexte, FenetreAction } from '@/components/ui/FenetreAction'
import { ErreurApi, api, telechargerApi } from '@/lib/api'
import { formatPrice } from '@/lib/format'
import { formatKati, type KatiCommande } from '@/lib/kati'
import { LIBELLE_MODE, type DeliveryMode } from '@/lib/modes-livraison'
import { oublierSuivi, useJetonSuivi } from '@/lib/suivi'
import { avecRetour } from '@/lib/retour'
import { useMarketplaceLanguage } from '@/lib/language'
import { libelleEtatPaiement, type ResumePaiementCommande } from '@/lib/commandes'
import { useAccount } from '@/lib/account'
import { useSession } from '@/lib/session'

type Evenement = { id: string; type: string; versStatut: string | null; motif: string | null; creeLe: string }
type Ligne = { id: string; offreTitreCapture: string; quantite: number; quantiteLivree: number; quantiteRetournee: number; quantiteRemboursee: number; totalNetFcfa: number; quantiteRefusee?: number; refus?: { motif: string; remboursementDuFcfa: number; rembourseLe: string | null } | null }
type Expedition = { id: string; reference: string; statut: string; ville: string; montantACollecterFcfa: number; livreeLe: string | null; evenements: Evenement[] }
type SousCommande = { id: string; reference: string; statut: string; modeLivraison?: DeliveryMode; noteAgence?: string | null; boutique: { nom: string; slug: string }; lignes: Ligne[]; expeditions: Expedition[] }
type Commande = { id: string; reference: string; statut: string; totalFermeTtc: number; acompteDu: number; acompteRecu: number; resteAPayer: number; paiement: ResumePaiementCommande; sousCommandes: SousCommande[]; confirmeParClient: boolean; recuLe: string | null; kati?: KatiCommande }

/**
 * La commande : celle du compte connecte, ou, avec le jeton de son lien, une
 * commande passee sans compte. Les reclamations demandent un compte.
 */
async function lireCommande(reference: string, jeton: string | null, sessionConnectee: boolean, signal?: AbortSignal) {
  if (jeton) {
    try {
      return { commande: await lireCommandeSeule(reference, jeton, signal), demandes: [], rattachee: false }
    } catch (cause) {
      if (!(sessionConnectee && cause instanceof ErreurApi && cause.code === 404)) throw cause
    }
  }
  const commande = await lireCommandeSeule(reference, null, signal)
  const demandes = await api<Demande[]>(`/marketplace/demandes-client?commandeId=${encodeURIComponent(commande.id)}`, { signal })
  return { commande, demandes, rattachee: Boolean(jeton) }
}

async function lireCommandeSeule(reference: string, jeton: string | null, signal?: AbortSignal) {
  return jeton
    ? await api<Commande>(`/marketplace/commandes/sans-compte/${encodeURIComponent(reference)}`, { signal, jetonSuivi: jeton })
    : await api<Commande>(`/marketplace/commandes/${encodeURIComponent(reference)}`, { signal })
}
type Retour = { id: string; statut: string; quantite: number; montantRembourseFcfa: number; referenceRetour: string | null; motifDecision?: string | null; motifArbitrage?: string | null; motifContestation?: string | null }
type Piece = { id: string; nomCapture: string; typeMime: string; tailleOctets: number; empreinteSha256: string }
type Message = { id: string; auteurType: string; contenu: string; creeLe: string; pieces: Piece[] }
type Demande = { id: string; reference: string; statut: string; objet: string; modifieLe: string; boutique: { nom: string }; ligne: Ligne | null; messages: Message[]; retour: Retour | null; capacites: { repondre: boolean; expedier: boolean; contester: boolean } }

const CATEGORIES = [
  ['produit_non_conforme', 'Produit non conforme'],
  ['produit_endommage', 'Produit endommagé'],
  ['produit_manquant', 'Produit manquant'],
  ['livraison', 'Problème de livraison'],
  ['remboursement', 'Remboursement'],
  ['autre', 'Autre demande'],
] as const
const CATEGORY_EN: Record<(typeof CATEGORIES)[number][0], string> = {
  produit_non_conforme: 'Product not as described', produit_endommage: 'Damaged product', produit_manquant: 'Missing item',
  livraison: 'Delivery issue', remboursement: 'Refund', autre: 'Other request',
}
const PAYMENT_LABEL_EN: Record<ResumePaiementCommande['etatGlobal'], string> = {
  non_demande: 'Payment not started', en_cours: 'Payment pending', acompte_paye: 'Deposit paid',
  partiellement_paye: 'Partially paid', paye: 'Paid', echoue: 'Payment declined', rembourse: 'Refunded',
}
const ATTEMPT_LABEL_EN: Record<NonNullable<ResumePaiementCommande['derniereTentative']>['statut'], string> = {
  cree: 'Payment request created', en_attente: 'Waiting for Mobile Money confirmation', reussi: 'Payment confirmed',
  refuse: 'Payment declined. You can try again.', annule: 'Payment cancelled. You can try again.',
  expire: 'Payment request expired. You can try again.', echoue: 'Payment failed. You can try again.',
}

const AUTEURS: Record<string, string> = { client: 'Vous', vendeur: 'La boutique', equipe: 'KatiMarket' }

type Fenetre =
  | { type: 'ouverture'; sousCommande: SousCommande; ligne: Ligne; expedition?: Expedition }
  | { type: 'message' | 'retour'; demande: Demande }
  | { type: 'expedition' | 'contestation'; demande: Demande; retour: Retour }
  | { type: 'pieces'; demande: Demande; message: Message; verification: VerificationPieces }
  | null

export function SuiviMarketplace({ reference, jetonUrl }: { reference: string; jetonUrl?: string }) {
  const { locale } = useMarketplaceLanguage()
  const en = locale === 'en'
  const { open: ouvrirCompte } = useAccount()
  const { session } = useSession()
  const router = useRouter()
  // Le jeton du lien, ou celui garde par ce navigateur ; `undefined` tant qu'il n'est pas resolu.
  const jeton = useJetonSuivi(reference, jetonUrl)
  const [commandeRattachee, setCommandeRattachee] = useState(false)
  const [rattachementEnCours, setRattachementEnCours] = useState(false)
  const jetonActif = commandeRattachee ? null : jeton
  const [commande, setCommande] = useState<Commande | null>(null)
  const [demandes, setDemandes] = useState<Demande[]>([])
  const [erreur, setErreur] = useState('')
  const [connexionRequise, setConnexionRequise] = useState(false)
  const [succes, setSucces] = useState('')
  const [chargement, setChargement] = useState(true)
  const [fenetre, setFenetre] = useState<Fenetre>(null)
  const [factureEnCours, setFactureEnCours] = useState(false)
  const [confirmationEnCours, setConfirmationEnCours] = useState(false)
  const [expeditionEnConfirmation, setExpeditionEnConfirmation] = useState<string | null>(null)

  const charger = useCallback(async (signal?: AbortSignal) => {
    setErreur('')
    try {
      const lu = await lireCommande(reference, jetonActif ?? null, Boolean(session), signal)
      setCommande(lu.commande)
      setDemandes(lu.demandes)
      setConnexionRequise(false)
      if (lu.rattachee) {
        oublierSuivi(reference)
        setCommandeRattachee(true)
        router.replace(`/marketplace/commande/${encodeURIComponent(reference)}/suivi`)
      }
    } catch (cause) {
      if (!signal?.aborted) {
        setConnexionRequise(cause instanceof ErreurApi && cause.code === 401)
        setErreur(cause instanceof ErreurApi ? cause.message : (en ? 'Order tracking is temporarily unavailable.' : 'Le suivi est momentanément indisponible.'))
      }
    } finally {
      if (!signal?.aborted) setChargement(false)
    }
  }, [reference, jetonActif, session, en, router])

  useEffect(() => {
    if (jetonActif === undefined) return
    const controleur = new AbortController()
    lireCommande(reference, jetonActif, Boolean(session), controleur.signal)
      .then((lu) => {
        if (!controleur.signal.aborted) {
          setCommande(lu.commande)
          setDemandes(lu.demandes)
          setErreur('')
          setConnexionRequise(false)
          if (lu.rattachee) {
            oublierSuivi(reference)
            setCommandeRattachee(true)
            router.replace(`/marketplace/commande/${encodeURIComponent(reference)}/suivi`)
          }
        }
      })
      .catch((cause: unknown) => {
        if (!controleur.signal.aborted) {
          setConnexionRequise(cause instanceof ErreurApi && cause.code === 401)
          setErreur(cause instanceof ErreurApi ? cause.message : (en ? 'Order tracking is temporarily unavailable.' : 'Le suivi est momentanément indisponible.'))
        }
      })
      .finally(() => {
        if (!controleur.signal.aborted) setChargement(false)
      })
    return () => controleur.abort()
  }, [reference, jetonActif, en, session, router])

  const paiementEnCours = commande?.paiement.etatGlobal === 'en_cours'
  useEffect(() => {
    if (jetonActif === undefined || !paiementEnCours) return
    const controleur = new AbortController()
    let minuteur: ReturnType<typeof setTimeout>
    let verificationEnCours = false
    const verifier = async () => {
      if (controleur.signal.aborted || verificationEnCours) return
      verificationEnCours = true
      try {
        const fraiche = await lireCommandeSeule(reference, jetonActif, controleur.signal)
        if (!controleur.signal.aborted) setCommande(fraiche)
      } catch {
        // Une lecture temporairement impossible ne change pas le statut connu.
      } finally {
        verificationEnCours = false
      }
      if (!controleur.signal.aborted) minuteur = setTimeout(verifier, 10_000)
    }
    const verifierAuRetour = () => {
      if (document.visibilityState === 'visible') {
        clearTimeout(minuteur)
        void verifier()
      }
    }
    minuteur = setTimeout(verifier, 10_000)
    window.addEventListener('focus', verifierAuRetour)
    document.addEventListener('visibilitychange', verifierAuRetour)
    return () => {
      clearTimeout(minuteur)
      controleur.abort()
      window.removeEventListener('focus', verifierAuRetour)
      document.removeEventListener('visibilitychange', verifierAuRetour)
    }
  }, [reference, jetonActif, paiementEnCours])

  async function rattacherCommande() {
    if (!commande || typeof jetonActif !== 'string' || !session || rattachementEnCours) return
    setRattachementEnCours(true)
    setErreur('')
    try {
      await api(`/marketplace/kati/commandes-sans-compte/${encodeURIComponent(reference)}/rattachement`, {
        methode: 'POST',
        jetonSuivi: jetonActif,
        anonyme: false,
      })
      oublierSuivi(reference)
      setCommandeRattachee(true)
      setSucces(en
        ? 'Order linked to your account. Eligible KATI are credited to your wallet once payment and delivery conditions are met.'
        : 'Commande rattachée à votre compte. Les KATI éligibles sont crédités dans votre portefeuille lorsque les conditions de paiement et de livraison sont remplies.')
      router.replace(`/marketplace/commande/${encodeURIComponent(reference)}/suivi`)
    } catch (cause) {
      setErreur(cause instanceof ErreurApi ? cause.message : (en ? 'The order could not be linked to your account.' : 'La commande n’a pas pu être rattachée à votre compte.'))
    } finally {
      setRattachementEnCours(false)
    }
  }

  async function confirmerReception() {
    if (!commande || confirmationEnCours) return
    setConfirmationEnCours(true)
    setErreur('')
    try {
      const chemin = jetonActif
        ? `/commandes/sans-compte/${encodeURIComponent(reference)}/recu`
        : `/commandes/${encodeURIComponent(reference)}/recu`
      await api(chemin, { methode: 'POST', ...(jetonActif ? { jetonSuivi: jetonActif } : {}) })
      await charger()
      setSucces(en ? 'You confirmed receipt of all parcels.' : 'Vous avez confirmé la réception de tous les colis.')
    } catch (cause) {
      setErreur(cause instanceof ErreurApi ? cause.message : (en ? 'Receipt could not be confirmed.' : 'La réception n’a pas pu être confirmée.'))
    } finally {
      setConfirmationEnCours(false)
    }
  }

  async function confirmerLivraison(event: FormEvent<HTMLFormElement>, expedition: Expedition) {
    event.preventDefault()
    if (expeditionEnConfirmation) return
    const form = new FormData(event.currentTarget)
    const code = String(form.get('code') ?? '').trim()
    if (!/^\d{6}$/.test(code)) {
      setErreur(en ? 'Enter the 6-digit code sent by email.' : 'Saisissez le code à 6 chiffres reçu par e-mail.')
      return
    }

    setExpeditionEnConfirmation(expedition.id)
    setErreur('')
    try {
      const base = jetonActif
        ? `/marketplace/commandes/sans-compte/${encodeURIComponent(reference)}`
        : `/marketplace/commandes/${encodeURIComponent(reference)}`
      await api(`${base}/expeditions/${encodeURIComponent(expedition.id)}/confirmation-client`, {
        methode: 'POST',
        corps: { code },
        ...(jetonActif ? { jetonSuivi: jetonActif } : {}),
      })
      setSucces(en ? `Delivery ${expedition.reference} confirmed.` : `Livraison ${expedition.reference} confirmée.`)
      await charger()
    } catch (cause) {
      setErreur(cause instanceof ErreurApi ? cause.message : (en ? 'Delivery could not be confirmed.' : 'La livraison n’a pas pu être confirmée.'))
    } finally {
      setExpeditionEnConfirmation(null)
    }
  }

  function ouvrir(prochaine: Fenetre) {
    setErreur('')
    setSucces('')
    setFenetre(prochaine)
  }

  /** Enregistre, recharge et dit ce qui a ete fait. Une erreur remonte a la fenetre, qui l'affiche. */
  async function enregistrer(appel: () => Promise<unknown>, messageSucces: string) {
    await appel()
    setFenetre(null)
    setSucces(messageSucces)
    await charger()
  }

  function ouvrirDemande(donnees: FormData) {
    if (!commande || fenetre?.type !== 'ouverture') return Promise.resolve()
    const { sousCommande, ligne, expedition } = fenetre
    return enregistrer(() => api('/marketplace/demandes-client', {
      methode: 'POST',
      corps: {
        commandeId: commande.id,
        sousCommandeId: sousCommande.id,
        ligneId: ligne.id,
        ...(expedition ? { expeditionId: expedition.id } : {}),
        categorie: donnees.get('categorie'),
        objet: String(donnees.get('objet') ?? '').trim(),
        description: String(donnees.get('description') ?? '').trim(),
      },
    }), en ? 'Your request is open. The shop has been notified.' : 'Votre demande est ouverte. La boutique a été prévenue.')
  }

  function demanderRetour(demande: Demande, donnees: FormData) {
    const ligne = demande.ligne
    if (!ligne) return Promise.resolve()
    return enregistrer(() => api(`/marketplace/demandes-client/${demande.id}/retour`, {
      methode: 'POST',
      corps: { ligneId: ligne.id, quantite: Number(donnees.get('quantite') ?? 1), motif: String(donnees.get('motif') ?? '').trim() },
    }), en ? 'Your return request has been sent to the shop for review.' : 'Votre demande de retour est envoyée. La boutique va l’examiner.')
  }

  function repondre(demande: Demande, donnees: FormData) {
    return enregistrer(() => api(`/marketplace/demandes-client/${demande.id}/messages`, {
      methode: 'POST', corps: { contenu: String(donnees.get('contenu') ?? '').trim() },
    }), en ? 'Message sent.' : 'Message envoyé.')
  }

  function expedierRetour(retour: Retour, donnees: FormData) {
    return enregistrer(() => api(`/marketplace/demandes-client/retours/${retour.id}/expedition`, {
      methode: 'POST', corps: { referenceRetour: String(donnees.get('referenceRetour') ?? '').trim() },
    }), en ? 'Return shipment saved. The shop will confirm receipt.' : 'Expédition du retour enregistrée. La boutique confirmera sa réception.')
  }

  function contesterRetour(retour: Retour, donnees: FormData) {
    return enregistrer(() => api(`/marketplace/demandes-client/retours/${retour.id}/contestation`, {
      methode: 'POST', corps: { motif: String(donnees.get('motif') ?? '').trim() },
    }), en ? 'Your appeal has been sent to KatiMarket for review.' : 'Votre contestation est transmise à KatiMarket pour arbitrage.')
  }

  function choisirPieces(demande: Demande, fichiers: FileList | null) {
    const message = demande.messages.findLast((element) => element.auteurType === 'client')
    if (!message || !fichiers?.length) return
    ouvrir({ type: 'pieces', demande, message, verification: verifierPieces(Array.from(fichiers)) })
  }

  async function envoyerPieces(demande: Demande, message: Message, fichiers: File[]) {
    let envoyes = 0
    try {
      for (const fichier of fichiers) {
        const corps = new FormData()
        corps.append('fichier', fichier)
        await api(`/marketplace/demandes-client/${demande.id}/messages/${message.id}/pieces`, { methode: 'POST', corps })
        envoyes += 1
      }
    } catch (cause) {
      // Les pieces deja deposees le restent : on le dit, pour qu'aucune ne soit renvoyee en double.
      if (envoyes) await charger()
      const raison = cause instanceof Error ? cause.message : 'La pièce n’a pas pu être jointe.'
      throw new Error(envoyes ? `${envoyes} fichier(s) joint(s), puis échec : ${raison}` : raison)
    }
    setFenetre(null)
    setSucces(`${envoyes} pièce(s) jointe(s) au dossier.`)
    await charger()
  }

  async function telechargerPiece(demandeId: string, piece: Piece) {
    setErreur('')
    try {
      await telechargerApi(`/marketplace/demandes-client/${demandeId}/pieces/${piece.id}`, piece.nomCapture)
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : 'La pièce n’a pas pu être téléchargée.')
    }
  }

  async function telechargerFacture() {
    if (!commande || factureEnCours) return
    setFactureEnCours(true)
    setErreur('')
    try {
      const chemin = jetonActif
        ? `/commandes/sans-compte/${encodeURIComponent(commande.reference)}/documents?document=facture&locale=${en ? 'en' : 'fr'}`
        : `/commandes/${encodeURIComponent(commande.reference)}/documents?document=facture&locale=${en ? 'en' : 'fr'}`
      await telechargerApi(chemin, `${commande.reference}-facture.pdf`, { jetonSuivi: jetonActif ?? undefined })
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : (en ? 'The invoice could not be downloaded.' : 'La facture n’a pas pu être téléchargée.'))
    } finally {
      setFactureEnCours(false)
    }
  }

  if (chargement) return <main className="mx-auto max-w-5xl px-5 py-14"><p role="status">{en ? 'Loading order tracking…' : 'Chargement du suivi…'}</p></main>
  if (!commande) return <main className="mx-auto max-w-3xl px-5 py-14">
    {connexionRequise ? (
      <section className="rounded-well border border-rule bg-space p-5">
        <p className="text-small text-ink">{en ? 'Sign in to view and confirm this order.' : 'Connectez-vous pour consulter cette commande et en confirmer la réception.'}</p>
        <button type="button" onClick={ouvrirCompte} className="press mt-4 inline-flex min-h-11 items-center rounded-control bg-secondary px-5 text-small font-bold text-on-surface">{en ? 'Sign in' : 'Se connecter'}</button>
      </section>
    ) : <p role="alert">{erreur || (en ? 'Order not found.' : 'Commande introuvable.')}</p>}
  </main>
  const lienPaiement = `/marketplace/commande/${encodeURIComponent(commande.reference)}/paiement${jetonActif ? `?suivi=${encodeURIComponent(jetonActif)}` : ''}`
  const retourSuivi = `/marketplace/commande/${encodeURIComponent(reference)}/suivi`
  const tentative = commande.paiement.derniereTentative

  return (
    <main className="mx-auto max-w-6xl px-5 py-10 md:py-16">
      <header className="flex flex-col gap-5 border-b border-rule pb-8 md:flex-row md:items-end md:justify-between">
        <div><p className="t-label text-ink-3">{en ? 'Marketplace order tracking' : 'Suivi marketplace'}</p><h1 className="mt-2 text-h2 font-semibold text-ink">{en ? 'Order' : 'Commande'} {commande.reference}</h1><p className="mt-2 text-small text-ink-2">{en ? 'Status:' : 'Statut :'} {libelleSuivi(commande.statut, en)}</p></div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
          <button type="button" onClick={() => void telechargerFacture()} disabled={factureEnCours} className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule px-5 text-small font-semibold text-ink hover:border-secondary disabled:opacity-60">
            {factureEnCours ? (en ? 'Preparing PDF…' : 'Préparation du PDF…') : (en ? 'Download invoice (PDF)' : 'Télécharger la facture (PDF)')}
          </button>
          <div className="rounded-well bg-ink px-5 py-4 text-white"><span className="block text-micro opacity-70">{en ? 'Balance due on delivery' : 'Solde à la livraison'}</span><strong className="t-num text-h4">{formatPrice(commande.resteAPayer)}</strong></div>
        </div>
      </header>
      <section className="mt-6 rounded-well border border-rule bg-space p-5" data-testid="statut-paiement-commande">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="t-label text-ink-3">{en ? 'Payment' : 'Paiement'}</p>
            <h2 className="mt-1 text-h4 font-semibold text-ink">
              {en ? PAYMENT_LABEL_EN[commande.paiement.etatGlobal] : libelleEtatPaiement(commande.paiement.etatGlobal)}
            </h2>
            <p className="mt-2 text-small text-ink-2">
              {en ? 'Received' : 'Reçu'} : <strong>{formatPrice(commande.paiement.recu)}</strong>
              {' · '}{en ? 'Remaining' : 'Reste'} : <strong>{formatPrice(commande.paiement.resteAPayer)}</strong>
            </p>
            {tentative ? (
              <p className="mt-2 text-micro text-ink-3">
                {en ? ATTEMPT_LABEL_EN[tentative.statut] : tentative.messagePublic ?? `Tentative ${tentative.statut.replaceAll('_', ' ')}`}
                {tentative.telephoneMasque ? ` · ${tentative.telephoneMasque}` : ''}
              </p>
            ) : null}
          </div>
          {commande.paiement.peutReessayer ? (
            <Link href={lienPaiement} className="inline-flex min-h-11 items-center rounded-control bg-secondary px-5 text-small font-bold text-on-surface">
              {en ? 'Resume payment' : 'Reprendre le paiement'}
            </Link>
          ) : null}
        </div>
      </section>
      {commande.confirmeParClient ? (
        <p className="mt-6 rounded-well border border-primary bg-space p-4 text-small text-primary" role="status" data-testid="reception-confirmee">
          ✓ {en ? 'You confirmed receipt of all parcels.' : 'Vous avez confirmé la réception de tous les colis.'}
        </p>
      ) : commande.sousCommandes.length > 0 && commande.sousCommandes.every(groupe =>
        groupe.expeditions.length > 0 && groupe.expeditions.every(expedition => expedition.statut === 'livree'),
      ) ? (
        <section className="mt-6 rounded-well border border-secondary bg-secondary p-4" data-testid="confirmer-reception-marketplace">
          <p className="text-small font-semibold text-ink">{en ? 'Have you received all parcels?' : 'Avez-vous reçu tous les colis ?'}</p>
          <p className="mt-1 text-micro text-ink-2">{en ? 'Confirm only after all items are in your hands.' : 'Confirmez seulement lorsque tous les articles sont en votre possession.'}</p>
          <button type="button" onClick={() => void confirmerReception()} disabled={confirmationEnCours} className="press mt-3 inline-flex min-h-11 items-center rounded-control bg-secondary px-5 text-small font-bold text-on-surface disabled:opacity-60">
            {confirmationEnCours ? (en ? 'Confirming…' : 'Confirmation…') : (en ? 'I received all parcels' : 'J’ai reçu tous les colis')}
          </button>
        </section>
      ) : null}
      {commande.kati && commande.kati.points > 0 ? (
          <p className="mt-6 rounded-well border border-rule bg-space px-4 py-3 text-small text-ink" data-testid="kati-commande">
            {en ? 'This order earned you ' : 'Cette commande vous a rapporté '}<strong>{formatKati(commande.kati.points)}</strong>{commande.kati.liberes ? (en ? ', now available' : ', déjà disponibles') : commande.kati.disponibleLe ? `${en ? ', available on ' : ', disponibles le '}${new Intl.DateTimeFormat(en ? 'en-GB' : 'fr-CM', { dateStyle: 'medium' }).format(new Date(commande.kati.disponibleLe))}` : ''}. <Link href="/compte/kati" className="text-secondary underline underline-offset-2">{en ? 'My KATI' : 'Mes KATI'}</Link>
          </p>
        ) : null}

      {jetonActif ? (
        <div className="mt-6 rounded-well border border-rule bg-space px-4 py-3 text-small text-ink" data-testid="arguments-compte">
          <p>{en ? 'This order was placed as a guest. To receive any eligible KATI, use an account with the same verified email address and link this order. KATI are earned from eligible purchases, not as a sign-up bonus.' : 'Cette commande a été passée sans compte. Pour recevoir les KATI auxquels elle donne droit, utilisez un compte avec la même adresse e-mail vérifiée et rattachez cette commande. Les KATI récompensent les achats éligibles ; ce n’est pas un bonus d’inscription.'}</p>
          {session ? (
            <button type="button" onClick={() => void rattacherCommande()} disabled={rattachementEnCours} className="mt-3 inline-flex min-h-11 items-center rounded-control bg-secondary px-5 text-small font-bold text-on-surface disabled:opacity-60">
              {rattachementEnCours ? (en ? 'Linking…' : 'Rattachement…') : (en ? 'Link this order to my account' : 'Rattacher cette commande à mon compte')}
            </button>
          ) : (
            <div className="mt-3 flex flex-wrap gap-4">
              <Link href={avecRetour('/inscription', retourSuivi)} className="text-secondary underline underline-offset-2">{en ? 'Create an account' : 'Créer un compte'}</Link>
              <Link href={avecRetour('/connexion', retourSuivi)} className="text-secondary underline underline-offset-2">{en ? 'Sign in' : 'Se connecter'}</Link>
            </div>
          )}
        </div>
      ) : null}
      {erreur ? <p className="mt-5 rounded-well border border-warn p-3 text-small text-warn" role="alert">{erreur}</p> : null}
      <p role="status" className={succes ? 'mt-5 rounded-well border border-primary p-3 text-small text-primary' : 'sr-only'}>{succes}</p>

      <section className="mt-8 grid gap-5">
        {commande.sousCommandes.map((groupe) => (
          <article key={groupe.id} className="rounded-well border border-rule bg-space p-5">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-h4 font-semibold">{groupe.boutique.nom}</h2><p className="text-micro text-ink-3">{groupe.reference} · {libelleSuivi(groupe.statut, en)}{groupe.modeLivraison ? ` · ${en ? ({ domicile: 'Home delivery', retrait: 'Store pickup', agence: 'Agency shipping', katihub: 'Home delivery by Kati Express', vendeur: 'Shop delivery' } as const)[groupe.modeLivraison] : LIBELLE_MODE[groupe.modeLivraison]}` : ''}{groupe.noteAgence ? ` · ${groupe.noteAgence}` : ''}</p></div></div>
            <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1.1fr]">
              <ul className="divide-y divide-rule">
                {groupe.lignes.map((ligne) => (
                  <li key={ligne.id} className="py-3">
                    <div className="flex justify-between gap-4"><span className={ligne.quantiteRefusee ? 'line-through text-ink-3' : undefined}>{ligne.offreTitreCapture} × {ligne.quantite}</span><strong className="t-num">{formatPrice(ligne.totalNetFcfa)}</strong></div>
                    {ligne.quantiteRefusee ? (
                      // La boutique n'avait pas l'article : la ligne est sortie de la commande.
                      <p className="mt-1 text-micro text-warn" data-testid="ligne-refusee">{en ? 'Unavailable item, removed from the order' : 'Article indisponible, retiré de la commande'}{ligne.refus ? ` : ${ligne.refus.motif}` : ''}.{ligne.refus?.remboursementDuFcfa ? (ligne.refus.rembourseLe ? ` ${formatPrice(ligne.refus.remboursementDuFcfa)} ${en ? 'deposit has been refunded.' : 'd’acompte vous ont été remboursés.'}` : ` ${formatPrice(ligne.refus.remboursementDuFcfa)} ${en ? 'deposit will be refunded by Mobile Money.' : 'd’acompte vous seront remboursés par Mobile Money.'}`) : (en ? ' The balance due on delivery has been reduced accordingly.' : ' Le montant à régler à la livraison est réduit d’autant.')}</p>
                    ) : <>
                      <p className="mt-1 text-micro text-ink-3">{en ? 'Delivered:' : 'Livré :'} {ligne.quantiteLivree} · {en ? 'Returned:' : 'Retourné :'} {ligne.quantiteRetournee} · {en ? 'Refunded:' : 'Remboursé :'} {ligne.quantiteRemboursee}</p>
                      {jetonActif ? null : <button type="button" className="mt-1 min-h-11 text-small font-semibold text-secondary underline" onClick={() => ouvrir({ type: 'ouverture', sousCommande: groupe, ligne, expedition: groupe.expeditions[0] })}>{en ? 'Report an issue' : 'Signaler un problème'}</button>}
                    </>}
                  </li>
                ))}
              </ul>
              <div className="grid gap-3">
                {groupe.expeditions.map((expedition) => (
                  <div key={expedition.id} className="rounded-control border border-rule p-4"><div className="flex justify-between gap-3"><strong>{expedition.reference}</strong><span className="text-micro font-semibold text-primary">{libelleSuivi(expedition.statut, en)}</span></div><p className="mt-1 text-micro text-ink-3">{expedition.ville} · {en ? 'To collect:' : 'À encaisser :'} {formatPrice(expedition.montantACollecterFcfa)}</p>
                    {expedition.statut === 'en_livraison' && groupe.modeLivraison !== 'agence' && groupe.modeLivraison !== 'retrait' ? (
                      expedition.montantACollecterFcfa > 0 ? (
                        <p className="mt-3 rounded-control bg-space p-3 text-micro text-ink-2">{en ? 'The courier must record the amount due before you can confirm delivery here.' : 'Le livreur doit enregistrer le règlement du solde avant que vous puissiez confirmer la livraison ici.'}</p>
                      ) : (
                        <form onSubmit={(event) => void confirmerLivraison(event, expedition)} className="mt-3 flex flex-col gap-2 rounded-control bg-space p-3 sm:flex-row sm:items-end">
                          <label className="flex-1 text-micro font-semibold">{en ? 'Email delivery code' : 'Code de livraison reçu par e-mail'}
                            <input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code" aria-label={en ? '6-digit delivery code' : 'Code de livraison à 6 chiffres'} className="mt-1 w-full rounded-control border border-rule bg-surface p-2 text-small font-normal" />
                            <span className="mt-1 block font-normal text-ink-3">{en ? 'If you have not received it or it has expired, ask the courier to resend it.' : 'Si vous ne l’avez pas reçu ou s’il a expiré, demandez au livreur de le renvoyer.'}</span>
                          </label>
                          <button type="submit" disabled={expeditionEnConfirmation !== null} className="min-h-11 rounded-control bg-secondary px-4 text-small font-bold text-on-surface disabled:opacity-60">
                            {expeditionEnConfirmation === expedition.id ? (en ? 'Confirming…' : 'Confirmation…') : (en ? 'Confirm delivery' : 'Confirmer la livraison')}
                          </button>
                        </form>
                      )
                    ) : null}
                    <ol className="mt-3 border-l border-rule pl-4">{expedition.evenements.slice(-4).reverse().map((evt) => <li key={evt.id} className="mb-2 text-micro"><b>{libelleSuivi(evt.type, en)}</b><span className="block text-ink-3">{date(evt.creeLe, en)}{evt.motif ? ` · ${evt.motif}` : ''}</span></li>)}</ol>
                  </div>
                ))}
              </div>
            </div>
          </article>
        ))}
      </section>

      <section className="mt-10">
        <h2 className="text-h3 font-semibold">{en ? 'Support requests and returns' : 'Mes demandes et retours'}</h2>
        {demandes.length === 0 ? <p className="mt-3 text-small text-ink-3">{en ? 'No open cases for this order.' : 'Aucun dossier ouvert sur cette commande.'}</p> : (
          <div className="mt-4 grid gap-4">{demandes.map((demande) => (
            <article key={demande.id} className="rounded-well border border-rule p-4">
              <div className="flex flex-wrap justify-between gap-2"><strong>{demande.objet}</strong><span className="text-micro font-semibold text-primary">{libelleSuivi(demande.statut, en)}</span></div>
              <p className="mt-1 text-micro text-ink-3">{demande.reference} · {demande.boutique.nom}</p>

              <ol className="mt-4 grid gap-3" aria-label={en ? `Messages in case ${demande.reference}` : `Échanges du dossier ${demande.reference}`}>
                {demande.messages.map((message) => (
                  <li key={message.id} className={`rounded-control p-3 text-small ${message.auteurType === 'client' ? 'bg-space' : 'border border-rule'}`}>
                    <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><b>{en ? ({ client: 'You', vendeur: 'The shop', equipe: 'KatiMarket' } as Record<string, string>)[message.auteurType] ?? 'Team member' : AUTEURS[message.auteurType] ?? 'Intervenant'}</b><time dateTime={message.creeLe} className="text-micro text-ink-3">{date(message.creeLe, en)}</time></p>
                    <p className="mt-1 whitespace-pre-line break-words">{message.contenu}</p>
                    {message.pieces.length ? <ul className="mt-2 flex flex-wrap gap-2">{message.pieces.map((piece) => (
                      <li key={piece.id}><button type="button" className="min-h-11 text-small font-semibold text-secondary underline" onClick={() => void telechargerPiece(demande.id, piece)}>{piece.nomCapture} · {taillePiece(piece.tailleOctets)}</button></li>
                    ))}</ul> : null}
                  </li>
                ))}
              </ol>

                {demande.retour ? <RetourResume retour={demande.retour} en={en} /> : null}

              <div className="mt-4 flex flex-wrap gap-2">
                {demande.capacites.repondre ? <button type="button" onClick={() => ouvrir({ type: 'message', demande })} className="min-h-11 rounded-control bg-ink px-4 text-small font-semibold text-white">{en ? 'Reply' : 'Répondre'}</button> : null}
                <label className="inline-flex min-h-11 cursor-pointer items-center rounded-control border border-rule px-4 text-small font-semibold focus-within:outline focus-within:outline-2">
                  {en ? 'Attach evidence' : 'Joindre des preuves'}
                  <input type="file" multiple accept={TYPES_PIECES.join(',')} className="sr-only" onChange={(event) => { choisirPieces(demande, event.currentTarget.files); event.currentTarget.value = '' }} />
                </label>
                {demande.retour && demande.capacites.expedier ? <button type="button" onClick={() => ouvrir({ type: 'expedition', demande, retour: demande.retour! })} className="min-h-11 rounded-control bg-secondary px-4 text-small font-semibold">{en ? 'Mark return parcel as shipped' : 'Déclarer le colis expédié'}</button> : null}
                {demande.retour && demande.capacites.contester ? <button type="button" onClick={() => ouvrir({ type: 'contestation', demande, retour: demande.retour! })} className="min-h-11 rounded-control border border-warn px-4 text-small font-semibold text-warn">{en ? 'Appeal the decision' : 'Contester la décision'}</button> : null}
                {!demande.retour && demande.ligne && demande.ligne.quantiteLivree > demande.ligne.quantiteRetournee ? <button type="button" onClick={() => ouvrir({ type: 'retour', demande })} className="min-h-11 rounded-control border border-rule px-4 text-small font-semibold">{en ? 'Request a return' : 'Demander un retour'}</button> : null}
              </div>
              <p className="mt-2 text-micro text-ink-3">{en ? `PDF, JPEG, PNG or WebP · 10 MB maximum · ${PIECES_MAX_PAR_MESSAGE} files per message.` : `PDF, JPEG, PNG ou WebP · 10 Mio maximum · ${PIECES_MAX_PAR_MESSAGE} fichiers par envoi.`}</p>
            </article>
          ))}</div>
        )}
      </section>

      <FenetreAction
        ouverte={fenetre?.type === 'ouverture'}
        titre={fenetre?.type === 'ouverture' ? `${en ? 'Report an issue' : 'Signaler un problème'} : ${fenetre.ligne.offreTitreCapture}` : ''}
        description={en ? 'The shop will be notified and given time to respond. You can attach photos later.' : 'La boutique est prévenue et dispose d’un délai pour répondre. Vous pourrez ensuite joindre des photos.'}
        libelleValider={en ? 'Open request' : 'Ouvrir la demande'}
        onFermer={() => setFenetre(null)}
        onValider={ouvrirDemande}
      >
        <label className="block text-small font-semibold">{en ? 'Category' : 'Catégorie'}<select name="categorie" required className="mt-1 w-full rounded-control border border-rule bg-surface p-3 text-small font-normal">{CATEGORIES.map(([valeur, texte]) => <option key={valeur} value={valeur}>{en ? CATEGORY_EN[valeur] : texte}</option>)}</select></label>
        <ChampTexte nom="objet" libelle={en ? 'Subject' : 'Objet'} aide={en ? '5 to 180 characters.' : '5 à 180 caractères.'} required minLength={5} maxLength={180} />
        <ChampTexte nom="description" libelle={en ? 'Description' : 'Description'} aide={en ? 'What happened and when. At least 10 characters.' : 'Ce que vous avez constaté, et quand. 10 caractères minimum.'} multiligne required minLength={10} maxLength={5000} />
      </FenetreAction>

      <FenetreAction
        ouverte={fenetre?.type === 'message'}
        titre={en ? 'Reply' : 'Répondre'}
        libelleValider={en ? 'Send message' : 'Envoyer le message'}
        onFermer={() => setFenetre(null)}
        onValider={(donnees) => (fenetre?.type === 'message' ? repondre(fenetre.demande, donnees) : Promise.resolve())}
      >
        <ChampTexte nom="contenu" libelle={en ? 'Your message' : 'Votre message'} multiligne required minLength={2} maxLength={5000} />
      </FenetreAction>

      <FenetreAction
        ouverte={fenetre?.type === 'retour'}
        titre={en ? 'Request a return' : 'Demander un retour'}
        description={en ? 'The shop will approve or decline the return. If approved, you can then provide the parcel tracking reference.' : 'La boutique accepte ou refuse le retour. S’il est accepté, vous indiquerez ensuite la référence d’expédition du colis.'}
        libelleValider={en ? 'Request return' : 'Demander le retour'}
        onFermer={() => setFenetre(null)}
        onValider={(donnees) => (fenetre?.type === 'retour' ? demanderRetour(fenetre.demande, donnees) : Promise.resolve())}
      >
        {fenetre?.type === 'retour' && fenetre.demande.ligne ? (
          <ChampTexte nom="quantite" libelle={en ? 'Quantity to return' : 'Quantité à retourner'} inputMode="numeric" required pattern="[1-9][0-9]*" defaultValue="1"
            aide={en ? `Up to ${fenetre.demande.ligne.quantiteLivree - fenetre.demande.ligne.quantiteRetournee} for ${fenetre.demande.ligne.offreTitreCapture}.` : `Au plus ${fenetre.demande.ligne.quantiteLivree - fenetre.demande.ligne.quantiteRetournee} pour ${fenetre.demande.ligne.offreTitreCapture}.`} />
        ) : null}
        <ChampTexte nom="motif" libelle={en ? 'Reason for return' : 'Motif du retour'} aide={en ? 'At least 10 characters.' : '10 caractères minimum.'} multiligne required minLength={10} maxLength={1000} />
      </FenetreAction>

      <FenetreAction
        ouverte={fenetre?.type === 'expedition'}
        titre={en ? 'Mark return parcel as shipped' : 'Déclarer le colis expédié'}
        description={en ? 'The reference lets the shop track the parcel and cannot be changed later.' : 'La référence permet à la boutique de suivre le colis. Elle ne pourra plus être modifiée.'}
        libelleValider={en ? 'Save shipment' : 'Enregistrer l’expédition'}
        onFermer={() => setFenetre(null)}
        onValider={(donnees) => (fenetre?.type === 'expedition' ? expedierRetour(fenetre.retour, donnees) : Promise.resolve())}
      >
        <ChampTexte nom="referenceRetour" libelle={en ? 'Return parcel tracking reference' : 'Référence de suivi du colis retour'} required minLength={3} maxLength={120} />
      </FenetreAction>

      <FenetreAction
        ouverte={fenetre?.type === 'contestation'}
        titre={en ? 'Appeal the decision' : 'Contester la décision'}
        description={en ? 'KatiMarket reviews the case messages and evidence, then issues a decision binding on both parties.' : 'KatiMarket examine les échanges et les preuves du dossier, puis rend une décision qui s’impose aux deux parties.'}
        libelleValider={en ? 'Submit appeal' : 'Envoyer la contestation'}
        irreversible={en ? 'I understand an appeal can only be submitted once for this return and KatiMarket’s decision will be final.' : 'Je comprends qu’une contestation ne peut être ouverte qu’une seule fois sur ce retour, et que la décision de KatiMarket sera définitive.'}
        onFermer={() => setFenetre(null)}
        onValider={(donnees) => (fenetre?.type === 'contestation' ? contesterRetour(fenetre.retour, donnees) : Promise.resolve())}
      >
        <ChampTexte nom="motif" libelle={en ? 'Why are you appealing?' : 'Pourquoi contestez-vous ?'} aide={en ? 'At least 10 characters.' : '10 caractères minimum.'} multiligne required minLength={10} maxLength={1000} />
      </FenetreAction>

      <FenetreAction
        ouverte={fenetre?.type === 'pieces'}
        titre={en ? 'Attach evidence' : 'Joindre des preuves'}
        description={en ? 'Review the files: once attached, they remain in the case and cannot be removed.' : 'Vérifiez les fichiers : une fois jointes, les pièces restent au dossier et ne peuvent pas être retirées.'}
        libelleValider={fenetre?.type === 'pieces' ? (en ? `Attach ${fenetre.verification.acceptees.length} file(s)` : `Joindre ${fenetre.verification.acceptees.length} fichier(s)`) : (en ? 'Attach' : 'Joindre')}
        onFermer={() => setFenetre(null)}
        onValider={() => (fenetre?.type === 'pieces' && fenetre.verification.acceptees.length
          ? envoyerPieces(fenetre.demande, fenetre.message, fenetre.verification.acceptees)
          : Promise.reject(new Error('Aucun fichier valide à joindre.')))}
      >
        {fenetre?.type === 'pieces' ? <ApercuPieces verification={fenetre.verification} /> : null}
      </FenetreAction>

      <Link href="/compte/commandes" className="mt-10 inline-flex text-small text-secondary underline">{en ? '← All orders' : '← Toutes mes commandes'}</Link>
    </main>
  )
}

function RetourResume({ retour, en }: { retour: Retour; en: boolean }) {
  const motif = retour.motifArbitrage ?? retour.motifDecision
  return (
    <div className="mt-4 rounded-control bg-space p-3 text-small">
      <p><b>{en ? 'Return:' : 'Retour :'}</b> {libelleSuivi(retour.statut, en)}{retour.montantRembourseFcfa ? ` · ${formatPrice(retour.montantRembourseFcfa)} ${en ? 'refunded' : 'remboursés'}` : ''}</p>
      {retour.referenceRetour ? <p className="mt-1 text-micro text-ink-3">{en ? 'Return parcel:' : 'Colis retour :'} {retour.referenceRetour}</p> : null}
      {motif ? <p className="mt-1 text-micro text-ink-2">{retour.motifArbitrage ? (en ? 'KatiMarket decision' : 'Décision de KatiMarket') : (en ? 'Shop reason' : 'Motif de la boutique')} : {motif}</p> : null}
      {retour.motifContestation ? <p className="mt-1 text-micro text-ink-2">{en ? 'Your appeal:' : 'Votre contestation :'} {retour.motifContestation}</p> : null}
    </div>
  )
}

function libelleSuivi(value: string, en: boolean) {
  const statusEn: Record<string, string> = {
    soumise: 'Submitted', confirmee: 'Confirmed', refusee: 'Declined', en_preparation: 'Preparing', prete_au_retrait: 'Ready for pickup',
    en_remise: 'In transit', close: 'Completed', annulee: 'Cancelled', en_attente: 'Awaiting response', ouverte: 'Open', resolue: 'Resolved',
    expediee: 'Shipped', livree: 'Delivered', remise: 'Handed over', retour_ouvert: 'Return opened', annulation_demandee: 'Cancellation requested',
  }
  const normalized = value.replaceAll('_', ' ')
  return en ? (statusEn[value] ?? normalized) : normalized
}
function date(value: string, en = false) { return new Intl.DateTimeFormat(en ? 'en-GB' : 'fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) }
