'use client'

import { useMemo, useState } from 'react'
import { api, telechargerApi } from '@/lib/api'
import { capacitesCommandeVendeur, filtrerCommandesVendeur } from '@/lib/commandes-vendeur'
import { libelleEtatPaiement, libelleModeReglement, type EtatPaiementCommande } from '@/lib/commandes'
import { LIBELLE_MODE, type DeliveryMode } from '@/lib/modes-livraison'
import { useMarketplaceLanguage } from '@/lib/language'
import { ChampTexte, FenetreAction } from '@/components/ui/FenetreAction'
import { ShopIcon } from '../ShopIcon'
import styles from '@/app/espace-vendeur/seller-workspace.module.css'

type LigneCommandeBoutique = {
  id: string
  produitNomCapture: string
  quantite: number
  totalNetFcfa: number
  quantiteRefusee?: number
  refus?: { motif: string; creeLe: string } | null
}

export type CommandeBoutique = {
  id: string
  reference: string
  statut: string
  modeLivraison: string
  noteAgence?: string | null
  totalNetProduits: number
  netVendeurPrevu: number
  creeLe: string
  lignesRefusables?: boolean
  client?: {
    nom: string | null
    telephone: string | null
    adresse: unknown
  }
  paiement: {
    etatGlobal: EtatPaiementCommande
    mode: 'acompte' | 'complet' | 'livraison' | null
    payeLe: string | null
    derniereTentative: {
      statut: string
      raisonCode: string | null
      messagePublic: string | null
      demandeeLe: string
    } | null
  }
  lignes: LigneCommandeBoutique[]
}

type Props = {
  shopId: string
  listing: { total: number; elements: CommandeBoutique[] }
  onRefresh: () => Promise<void>
  onOpenPanel: (panel: 'deliveries' | 'payments') => void
}

const argent = (value: number) => `${new Intl.NumberFormat('fr-FR').format(value)} FCFA`

const STATUTS: Record<string, { fr: string; en: string }> = {
  soumise: { fr: 'Soumise', en: 'Submitted' },
  confirmee: { fr: 'Confirmée', en: 'Confirmed' },
  refusee: { fr: 'Refusée', en: 'Refused' },
  en_preparation: { fr: 'En préparation', en: 'Preparing' },
  prete_au_retrait: { fr: 'Prête au retrait', en: 'Ready for pickup' },
  en_remise: { fr: 'En livraison', en: 'Out for delivery' },
  retour_ouvert: { fr: 'Retour ouvert', en: 'Return opened' },
  annulation_demandee: { fr: 'Annulation demandée', en: 'Cancellation requested' },
  annulee: { fr: 'Annulée', en: 'Cancelled' },
  close: { fr: 'Terminée', en: 'Completed' },
}

function statutCommande(statut: string, en: boolean) {
  return STATUTS[statut]?.[en ? 'en' : 'fr'] ?? statut.replaceAll('_', ' ')
}

function modeLivraisonLibelle(mode: string, en: boolean) {
  if (!en) return LIBELLE_MODE[mode as DeliveryMode] ?? mode.replaceAll('_', ' ')
  const libelles: Partial<Record<DeliveryMode, string>> = {
    katihub: 'Livraison à domicile par Kati Express',
    vendeur: 'Shop delivery',
    retrait: 'Store pickup',
    agence: 'Agency shipping',
  }
  return libelles[mode as DeliveryMode] ?? mode.replaceAll('_', ' ')
}

function adresseCommande(adresse: unknown, mode: string, noteAgence?: string | null) {
  if (!adresse || typeof adresse !== 'object' || Array.isArray(adresse)) return noteAgence ?? ''
  const lire = (cle: string) => {
    const valeur = Reflect.get(adresse, cle)
    return typeof valeur === 'string' && valeur.trim() ? valeur.trim() : ''
  }
  if (mode === 'retrait') return [lire('adresseRetrait'), lire('ville')].filter(Boolean).join(', ')
  if (mode === 'agence') return [lire('agence') || noteAgence, lire('ville')].filter(Boolean).join(', ')
  return [lire('ville'), lire('quartier'), lire('repere')].filter(Boolean).join(', ')
}

export function CommandesBoutique({ shopId, listing, onRefresh, onOpenPanel }: Props) {
  const { locale } = useMarketplaceLanguage()
  const en = locale === 'en'
  const [referenceSelectionnee, setReferenceSelectionnee] = useState(listing.elements[0]?.reference ?? '')
  const [recherche, setRecherche] = useState('')
  const [statut, setStatut] = useState('')
  const [ligne, setLigne] = useState<{ commande: string; ligne: LigneCommandeBoutique } | null>(null)
  const [message, setMessage] = useState('')
  const [telechargementEnCours, setTelechargementEnCours] = useState(false)

  const statutsDisponibles = useMemo(
    () => [...new Set(listing.elements.map(commande => commande.statut))],
    [listing.elements],
  )
  const commandes = useMemo(
    () => filtrerCommandesVendeur(listing.elements, recherche, statut),
    [listing.elements, recherche, statut],
  )

  const referenceActive = commandes.some(element => element.reference === referenceSelectionnee)
    ? referenceSelectionnee
    : commandes[0]?.reference ?? ''
  const commande = listing.elements.find(element => element.reference === referenceActive) ?? null
  const capacites = commande ? capacitesCommandeVendeur(commande) : null

  async function refuser(donnees: FormData) {
    if (!ligne) return
    await api(`/marketplace/boutiques/${shopId}/lignes/${ligne.ligne.id}/refus`, {
      methode: 'POST',
      corps: { motif: String(donnees.get('motif') ?? '').trim() },
    })
    setMessage(en
      ? `${ligne.ligne.produitNomCapture} was removed from order ${ligne.commande}. The customer has been notified.`
      : `${ligne.ligne.produitNomCapture} est retiré de la commande ${ligne.commande}. Le client est prévenu.`)
    setLigne(null)
    await onRefresh()
  }

  async function telechargerFacture(reference: string) {
    if (telechargementEnCours) return
    setTelechargementEnCours(true)
    setMessage('')
    try {
      await telechargerApi(
        `/commandes/boutiques/${shopId}/${encodeURIComponent(reference)}/documents?document=facture&locale=${locale}`,
        `${reference}-facture-${locale}.pdf`,
      )
      setMessage(en ? 'The shop invoice was downloaded.' : 'La facture de la boutique a été téléchargée.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (en ? 'Unable to download the invoice.' : 'Impossible de télécharger la facture.'))
    } finally {
      setTelechargementEnCours(false)
    }
  }

  return <section className={styles.ordersModule}>
    <header className={styles.ordersModuleHeader}>
      <div>
        <span>{en ? 'ORDER MANAGEMENT' : 'GESTION DES COMMANDES'}</span>
        <h2>{en ? 'Shop orders' : 'Commandes reçues'}</h2>
        <p>{en ? 'Review items, payment and fulfilment from one workspace.' : 'Consultez les articles, le paiement et la livraison dans un espace unique.'}</p>
      </div>
      <b>{listing.total} {en ? 'orders' : 'commandes'}</b>
    </header>

    {message ? <p className={styles.feedback} role="status">{message}</p> : null}

    <div className={styles.ordersToolbar}>
      <label>
        <span className={styles.srOnly}>{en ? 'Search orders' : 'Rechercher une commande'}</span>
        <ShopIcon name="search" />
        <input value={recherche} onChange={event => setRecherche(event.target.value)} placeholder={en ? 'Reference or product…' : 'Référence ou produit…'} />
      </label>
      <select value={statut} onChange={event => setStatut(event.target.value)} aria-label={en ? 'Order status' : 'Statut de la commande'}>
        <option value="">{en ? 'All statuses' : 'Tous les statuts'}</option>
        {statutsDisponibles.map(valeur => <option value={valeur} key={valeur}>{statutCommande(valeur, en)}</option>)}
      </select>
    </div>

    {listing.elements.length ? <div className={styles.ordersWorkspace}>
      <div className={styles.ordersTablePane}>
        <div className={styles.ordersTableScroll}>
          <table className={styles.ordersDataTable} data-testid="seller-orders-table">
            <thead><tr>
              <th>{en ? 'Reference' : 'Référence'}</th>
              <th>{en ? 'Items' : 'Articles'}</th>
              <th>{en ? 'Fulfilment' : 'Remise'}</th>
              <th>{en ? 'Payment' : 'Paiement'}</th>
              <th>{en ? 'Amount' : 'Montant'}</th>
              <th>{en ? 'Status' : 'Statut'}</th>
              <th>{en ? 'Date' : 'Date'}</th>
            </tr></thead>
            <tbody>{commandes.map(element => <tr
              key={element.id}
              data-testid="seller-order-row"
              data-selected={element.reference === referenceActive}
              tabIndex={0}
              onClick={() => setReferenceSelectionnee(element.reference)}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  setReferenceSelectionnee(element.reference)
                }
              }}
            >
              <td><strong>{element.reference}</strong></td>
              <td>{element.lignes.length}</td>
              <td>{modeLivraisonLibelle(element.modeLivraison, en)}</td>
              <td>{element.paiement.mode === 'livraison' && element.paiement.etatGlobal === 'non_demande' ? (en ? 'On delivery' : 'À la livraison') : libelleEtatPaiement(element.paiement.etatGlobal)}</td>
              <td><strong>{argent(element.totalNetProduits)}</strong></td>
              <td><span data-status={element.statut}>{statutCommande(element.statut, en)}</span></td>
              <td>{new Intl.DateTimeFormat(en ? 'en-CM' : 'fr-CM', { dateStyle: 'medium' }).format(new Date(element.creeLe))}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {!commandes.length ? <p className={styles.ordersNoResults}>{en ? 'No order matches these filters.' : 'Aucune commande ne correspond à ces filtres.'}</p> : null}
      </div>

      <article className={styles.ordersDetail} data-testid="seller-order-detail">
        {commande ? <>
          <header className={styles.ordersDetailHeader}>
            <div><small>{en ? 'ORDER' : 'COMMANDE'}</small><h3>{commande.reference}</h3><time>{new Intl.DateTimeFormat(en ? 'en-CM' : 'fr-CM', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(commande.creeLe))}</time></div>
            <span data-status={commande.statut}>{statutCommande(commande.statut, en)}</span>
          </header>

          <div className={styles.ordersActions}>
            <button type="button" data-testid="seller-order-print" disabled={telechargementEnCours} onClick={() => void telechargerFacture(commande.reference)}><ShopIcon name="file" />{telechargementEnCours ? (en ? 'Downloading…' : 'Téléchargement…') : (en ? 'Download invoice' : 'Télécharger la facture')}</button>
            {capacites?.peutGererLivraison ? <button type="button" data-testid="seller-order-deliveries" onClick={() => onOpenPanel('deliveries')}><ShopIcon name="truck" />{en ? 'Manage delivery' : 'Gérer la livraison'}</button> : null}
            {capacites?.peutVoirPaiement ? <button type="button" data-testid="seller-order-payments" onClick={() => onOpenPanel('payments')}><ShopIcon name="wallet" />{en ? 'View payments' : 'Voir les paiements'}</button> : null}
          </div>

          <section className={styles.ordersDetailSection}>
            <header><ShopIcon name="wallet" /><h4>{en ? 'Payment' : 'Paiement'}</h4></header>
            <dl>
              <div><dt>{en ? 'Status' : 'Statut'}</dt><dd>{libelleEtatPaiement(commande.paiement.etatGlobal)}</dd></div>
              <div><dt>{en ? 'Method' : 'Modalité'}</dt><dd>{libelleModeReglement(commande.paiement.mode)}</dd></div>
              <div><dt>{en ? 'Paid on' : 'Payé le'}</dt><dd>{commande.paiement.payeLe ? new Intl.DateTimeFormat(en ? 'en-CM' : 'fr-CM', { dateStyle: 'medium' }).format(new Date(commande.paiement.payeLe)) : '—'}</dd></div>
            </dl>
            {commande.paiement.derniereTentative?.messagePublic ? <p>{commande.paiement.derniereTentative.messagePublic}</p> : null}
          </section>

          <section className={styles.ordersDetailSection}>
            <header><ShopIcon name="package" /><h4>{en ? 'Products' : 'Produits'} <span>{commande.lignes.length}</span></h4></header>
            <div className={styles.ordersProducts}>
              {commande.lignes.map(element => <div key={element.id}>
                <span className={styles.ordersProductIcon}><ShopIcon name="package" /></span>
                <div><strong>{element.produitNomCapture}</strong><small>{element.quantite} × {argent(element.totalNetFcfa / Math.max(1, element.quantite))}</small>{element.quantiteRefusee ? <em>{en ? 'Unavailable' : 'Refusé'}{element.refus ? ` : ${element.refus.motif}` : ''}</em> : null}</div>
                <b>{argent(element.totalNetFcfa)}</b>
                {!element.quantiteRefusee && commande.lignesRefusables ? <button type="button" onClick={() => { setMessage(''); setLigne({ commande: commande.reference, ligne: element }) }}>{en ? 'Item unavailable' : 'Article indisponible'}</button> : null}
              </div>)}
            </div>
          </section>

          <section className={styles.ordersDetailSection}>
            <header><ShopIcon name="truck" /><h4>{en ? 'Fulfilment' : 'Livraison et remise'}</h4></header>
            <dl><div><dt>{en ? 'Method' : 'Mode'}</dt><dd>{modeLivraisonLibelle(commande.modeLivraison, en)}</dd></div><div><dt>{en ? 'Order status' : 'État commande'}</dt><dd>{statutCommande(commande.statut, en)}</dd></div></dl>
          </section>

          <section className={styles.ordersDetailSection} data-testid="seller-order-customer">
            <header><ShopIcon name="users" /><h4>{en ? 'Customer' : 'Client'}</h4></header>
            <dl>
              <div><dt>{en ? 'Name' : 'Nom'}</dt><dd>{commande.client?.nom || '—'}</dd></div>
              {commande.client?.telephone ? <div><dt>{en ? 'Phone' : 'Téléphone'}</dt><dd><a href={`tel:${commande.client.telephone}`}>{commande.client.telephone}</a></dd></div> : null}
              {adresseCommande(commande.client?.adresse, commande.modeLivraison, commande.noteAgence) ? (
                <div><dt>{commande.modeLivraison === 'retrait' ? (en ? 'Pickup address' : 'Adresse de retrait') : commande.modeLivraison === 'agence' ? (en ? 'Agency' : 'Agence') : (en ? 'Delivery address' : 'Adresse de livraison')}</dt><dd>{adresseCommande(commande.client?.adresse, commande.modeLivraison, commande.noteAgence)}</dd></div>
              ) : null}
            </dl>
          </section>

          <footer className={styles.ordersTotals}>
            <div><span>{en ? 'Products total' : 'Total produits'}</span><b>{argent(commande.totalNetProduits)}</b></div>
            <div><span>{en ? 'Expected seller net' : 'Net vendeur prévu'}</span><strong>{argent(commande.netVendeurPrevu)}</strong></div>
          </footer>
        </> : <p className={styles.ordersNoResults}>{en ? 'Select an order to view its details.' : 'Sélectionnez une commande pour consulter ses détails.'}</p>}
      </article>
    </div> : <p className={styles.ordersNoResults}>{en ? 'No orders for this shop.' : 'Aucune commande pour cette boutique.'}</p>}

    <FenetreAction
      ouverte={Boolean(ligne)}
      titre={en ? 'Mark item as unavailable' : 'Refuser la ligne'}
      description={ligne ? <>{en ? 'This action permanently removes' : 'Cette action retire définitivement'} <strong>{ligne.ligne.produitNomCapture}</strong> {en ? `from order ${ligne.commande}.` : `de la commande ${ligne.commande}. Le client paiera moins et sera prévenu.`}</> : null}
      libelleValider={en ? 'Confirm unavailability' : 'Refuser la ligne'}
      onValider={refuser}
      onFermer={() => setLigne(null)}
    >
      <ChampTexte nom="motif" libelle={en ? 'Reason shown to the customer' : 'Motif, lu par le client'} required minLength={5} maxLength={500} multiligne placeholder={en ? 'E.g. Item temporarily out of stock.' : 'Ex. Article épuisé chez notre fournisseur.'} />
    </FenetreAction>
  </section>
}
