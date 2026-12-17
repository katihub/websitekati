'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'

import { ErreurApi, api, apiDisponible } from '@/lib/api'
import { useAccount } from '@/lib/account'
import {
  type CommandeResume,
  libelleEtatPaiement,
  libelleRemise,
  libelleStatut,
  tonStatut,
  totalAffiche,
} from '@/lib/commandes'
import { formatPrice } from '@/lib/format'
import { useSession } from '@/lib/session'
import { useMarketplaceLanguage } from '@/lib/language'

type Etat =
  | { phase: 'chargement' }
  | { phase: 'refus'; message: string }
  | { phase: 'prete'; commandes: CommandeResume[] }

export function MesCommandes() {
  const { locale } = useMarketplaceLanguage()
  const en = locale === 'en'
  const { session, chargement } = useSession()
  const { open: ouvrirCompte } = useAccount()
  const [etat, setEtat] = useState<Etat>({ phase: 'chargement' })
  const [saisieRecherche, setSaisieRecherche] = useState('')
  const [recherche, setRecherche] = useState('')

  useEffect(() => {
    // Sans session, rien à charger : le cas « non connecté » est décidé au
    // rendu, pas écrit ici — un setState synchrone dans l'effet est interdit.
    if (!apiDisponible || chargement || !session) return
    const controleur = new AbortController()
    const chemin = recherche ? `/commandes?q=${encodeURIComponent(recherche)}` : '/commandes'
    api<CommandeResume[]>(chemin, { signal: controleur.signal })
      .then((commandes) => {
        if (!controleur.signal.aborted) setEtat({ phase: 'prete', commandes })
      })
      .catch((e: unknown) => {
        if (controleur.signal.aborted) return
        setEtat({
          phase: 'refus',
          message: e instanceof ErreurApi ? e.message : 'Vos commandes n’ont pas pu être chargées.',
        })
      })
    return () => controleur.abort()
  }, [session, chargement, en, recherche])

  if (chargement) {
    return (
      <p className="text-small text-ink-3" role="status">
        {en ? 'Loading…' : 'Chargement…'}
      </p>
    )
  }

  if (!session) {
    return (
      <div className="rounded-well border border-rule bg-space p-4">
        <p className="text-small text-ink">{en ? 'Sign in to view your orders.' : 'Connectez-vous pour retrouver vos commandes.'}</p>
        <button
          type="button"
          onClick={ouvrirCompte}
          className="press fill mt-4 inline-flex min-h-11 items-center rounded-control bg-secondary px-5 text-small font-bold text-on-surface [--fill-to:var(--secondary)]"
        >
          {en ? 'Sign in' : 'Se connecter'}
        </button>
      </div>
    )
  }

  if (etat.phase === 'chargement') {
    return (
      <p className="text-small text-ink-3" role="status">
        Chargement…
      </p>
    )
  }

  if (etat.phase === 'refus') {
    return (
      <div className="rounded-well border border-rule bg-space p-4">
        <p className="text-small text-ink">{etat.message}</p>
      </div>
    )
  }

  function barreRecherche() {
    return (
      <form
        role="search"
        aria-label={en ? 'Search your orders' : 'Rechercher dans mes commandes'}
        onSubmit={(event) => {
          event.preventDefault()
          const terme = saisieRecherche.trim()
          if (terme === recherche) return
          setEtat({ phase: 'chargement' })
          setRecherche(terme)
        }}
        className="mb-4 flex gap-2"
      >
        <label className="sr-only" htmlFor="recherche-commandes-client">
          {en ? 'Order reference or product' : 'Référence de commande ou produit'}
        </label>
        <input
          id="recherche-commandes-client"
          type="search"
          value={saisieRecherche}
          onChange={(event) => setSaisieRecherche(event.target.value)}
          placeholder={en ? 'Search an order or product…' : 'Rechercher une commande ou un produit…'}
          className="min-h-11 min-w-0 flex-1 rounded-control border border-rule bg-paper px-3 text-small text-ink placeholder:text-ink-3"
        />
        <button
          type="submit"
          aria-label={en ? 'Search orders' : 'Rechercher les commandes'}
          className="press inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-control bg-primary px-4 text-small font-bold text-on-surface"
        >
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="10.8" cy="10.8" r="6.8" />
            <path d="m16 16 5 5" />
          </svg>
          <span className="hidden sm:inline">{en ? 'Search' : 'Rechercher'}</span>
        </button>
        {recherche ? (
          <button type="button" onClick={() => { setSaisieRecherche(''); setEtat({ phase: 'chargement' }); setRecherche('') }} className="min-h-11 rounded-control border border-rule px-3 text-small text-ink-2">
            {en ? 'Clear' : 'Effacer'}
          </button>
        ) : null}
      </form>
    )
  }

  if (etat.commandes.length === 0) {
    return (
      <>
        {barreRecherche()}
        <div className="rounded-well border border-rule bg-space p-4">
          {recherche ? (
            <p className="text-small text-ink">{en ? `No orders match “${recherche}”.` : `Aucune commande ne correspond à « ${recherche} ».`}</p>
          ) : (
            <>
              <p className="text-small text-ink">{en ? 'You have no orders yet.' : 'Vous n’avez pas encore de commande.'}</p>
              <Link href="/" className="mt-3 inline-flex text-micro text-secondary underline underline-offset-2">
                {en ? 'Browse the catalogue' : 'Parcourir le catalogue'}
              </Link>
            </>
          )}
        </div>
      </>
    )
  }

  return (
    <>
      {barreRecherche()}
      <ul className="flex flex-col gap-2">
      {etat.commandes.map((c) => (
        <li key={c.id}>
          <Link
            href={c.origine === 'marketplace'
              ? `/marketplace/commande/${encodeURIComponent(c.reference)}/suivi`
              : `/commande/${encodeURIComponent(c.reference)}`}
            className="press flex items-center justify-between gap-3 rounded-well border border-rule px-4 py-3 transition-colors hover:border-ink"
          >
            <span className="min-w-0">
              <span className="t-num block font-semibold text-ink">{c.reference}</span>
              <span className="block text-micro text-ink-3">
                {en ? DELIVERY_EN[c.modeRemise] : libelleRemise(c.modeRemise)}
                {c._count ? ` · ${c._count.lignes} ${en ? (c._count.lignes === 1 ? 'item' : 'items') : `article${c._count.lignes > 1 ? 's' : ''}`}` : ''}
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1">
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-micro font-semibold ${pastille(
                  tonStatut(c.statut),
                )}`}
              >
                {en ? STATUS_EN[c.statut] : libelleStatut(c.statut)}
              </span>
              <span className={`text-micro font-semibold ${c.paiement.etatGlobal === 'echoue' ? 'text-warn' : 'text-ink-3'}`}>
                {en ? PAYMENT_EN[c.paiement.etatGlobal] : libelleEtatPaiement(c.paiement.etatGlobal)}
              </span>
              <span className="t-num text-small text-ink-2">{formatPrice(totalAffiche(c))}</span>
            </span>
          </Link>
        </li>
      ))}
      </ul>
    </>
  )
}

const STATUS_EN: Record<CommandeResume['statut'], string> = {
  soumise: 'Awaiting confirmation', confirmee: 'Confirmed', refusee: 'Declined', en_preparation: 'Preparing',
  prete_au_retrait: 'Ready for pickup', en_remise: 'Out for delivery', retour_ouvert: 'Return opened',
  annulation_demandee: 'Cancellation requested', annulee: 'Cancelled', close: 'Completed',
}
const DELIVERY_EN: Record<CommandeResume['modeRemise'], string> = {
  retrait: 'Store pickup', domicile: 'Home delivery', agence: 'Agency shipping',
}
const PAYMENT_EN: Record<CommandeResume['paiement']['etatGlobal'], string> = {
  non_demande: 'Payment not started', en_cours: 'Payment pending', acompte_paye: 'Deposit paid',
  partiellement_paye: 'Partially paid', paye: 'Paid', echoue: 'Payment declined', rembourse: 'Refunded',
}

function pastille(ton: 'neutre' | 'progres' | 'succes' | 'alerte'): string {
  return {
    neutre: 'border-rule text-ink-2',
    progres: 'border-secondary text-ink',
    succes: 'border-primary text-primary',
    alerte: 'border-warn bg-warn text-on-surface',
  }[ton]
}
