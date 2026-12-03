'use client'

import { erreur, MessageRetour, succes, type Retour } from './vendeur/MessageRetour'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { api, ErreurApi, EVENEMENT_SESSION_INVALIDE, telechargerApi } from '@/lib/api'
import { erreurActionnable } from '@/lib/erreur-actionnable'
import {
  connexionLocaleActive,
  seDeconnecterLocalement,
  surChangementLocal,
} from '@/lib/connexion-locale'
import { supabase } from '@/lib/supabase'
import { ChampTexte, FenetreAction } from '@/components/ui/FenetreAction'
import { ApercuPieces, TYPES_PIECES, taillePiece, verifierPieces, type VerificationPieces } from './ApercuPieces'
import { MerchantLogin } from './MerchantLogin'
import { VILLES_CAMEROUN } from '@/constants/villes'
import { CHOIX_VENDEUR, MODES_LIVRAISON } from '@/lib/modes-livraison'
import { cheminCategorie, libelleMois, useCategoriesMarketplace, type CategorieProduit } from './vendeur/categories'
import { FenetreNouvelleVariante, FenetrePrixVariante, revisionOuverte, type RevisionVariante } from './vendeur/FenetresVariante'
import { ShopIcon, type ShopIconName } from './ShopIcon'
import styles from '@/app/espace-vendeur/seller-workspace.module.css'
import { PlansBoutique } from './vendeur/PlansBoutique'
import { BandeauContrat } from './vendeur/BandeauContrat'
import { VisuelsBoutique } from './vendeur/VisuelsBoutique'
import { useMarketplaceLanguage } from '@/lib/language'
import { raccourcisVendeur, type CibleRaccourci } from '@/lib/raccourcis-vendeur'
import { boiteBoutique, rubriqueDe } from '@/lib/notifications'
import { libelleStatutStock, STATUTS_STOCK, type StatutStock } from '@/lib/stock'
import { ClocheNotifications } from '@/components/notifications/ClocheNotifications'
import { libelleEtatPaiement, libelleModeReglement, type EtatPaiementCommande } from '@/lib/commandes'

const chargementOnglet = () => <p className={styles.dashboardEmpty}>Chargement de cette rubrique…</p>
const EditeurFicheProduit = dynamic(() => import('./vendeur/EditeurFicheProduit').then(module => module.EditeurFicheProduit), { loading: chargementOnglet })
const AdministrationProduits = dynamic(() => import('./vendeur/AdministrationProduits').then(module => module.AdministrationProduits), { loading: chargementOnglet })
const MessagerieKati = dynamic(() => import('./vendeur/MessagerieKati').then(module => module.MessagerieKati), { loading: chargementOnglet })
const DevisBoutique = dynamic(() => import('./vendeur/DevisBoutique').then(module => module.DevisBoutique), { loading: chargementOnglet })
const LivraisonsBoutique = dynamic(() => import('./vendeur/LivraisonsBoutique').then(module => module.LivraisonsBoutique), { loading: chargementOnglet })
const PublicitesBoutique = dynamic(() => import('./vendeur/PublicitesBoutique').then(module => module.PublicitesBoutique), { loading: chargementOnglet })

type Shop = {
  id: string
  vendeurId: string
  nom: string
  slug: string
  description: string | null
  statut: 'inactive' | 'active' | 'suspendue' | 'archivee'
  modesLivraison: string[]
  villesLivraison: string[]
  ville?: string | null
  /** Faux : la boutique ne suit pas son stock et refuse a la commande une ligne qu'elle ne peut pas fournir. */
  suiviStock?: boolean
  /** L'adresse ou les clients retirent leurs commandes (mode `retrait`). */
  adresseRetrait?: string | null
  /** Le numero publie sur la page de la boutique, et ses visuels (publies sans moderation). */
  telephone?: string | null
  logoUrl?: string | null
  banniereUrl?: string | null
}

type ShopSpace = Shop & {
  vendeur: {
    type: string
    nomLegal: string
    statutVerification: 'brouillon' | 'soumis' | 'en_verification' | 'approuve' | 'modification_demandee' | 'refuse'
    statut: 'inactif' | 'actif' | 'sous_surveillance' | 'suspendu' | 'exclu'
  }
  mesRoles: string[]
}

type SellerDocument = {
  id: string
  type: string
  statut: 'soumis' | 'en_verification' | 'valide' | 'refuse' | 'expire'
  expireLe: string | null
  motifDecision: string | null
  creeLe: string
  modifieLe: string
  /** Renseignes quand le fichier a ete depose depuis l'espace vendeur. */
  nomFichier?: string | null
  typeMime?: string | null
  tailleOctets?: number | null
  statutAnalyse?: 'non_analysee' | 'en_quarantaine' | 'saine' | 'infectee'
}

type ProductProposal = {
  id: string
  slug: string
  nom: string
  description: string | null
  marque: string | null
  categorie: string | null
  /** La categorie choisie dans la liste KatiMarket, avec la garantie minimale qu'elle impose. */
  categorieDetail?: CategorieProduit
  statut: 'soumis' | 'en_verification' | 'actif' | 'modification_demandee' | 'refuse' | 'archive'
  /** Vrai tant qu'aucune image n'est publiee : la fiche reste invisible aux clients. */
  sansImage?: boolean
  creeLe: string
}

type Offer = {
  id: string
  accepteEchelonnement?: boolean
  referenceVendeur: string
  statut: string
  prixFcfa: number | null
  libelleVariante: string | null
  attributsVariante: Record<string, string> | null
  ordreVariante: number
  quantiteMinimale?: number
  verifieParKatiLe?: string | null
  produit: { id: string; nom: string; slug: string; statut: string; proposeParBoutiqueId: string | null; attributsVariante?: string[] }
  stock: { quantite: number; quantiteReservee: number; quantiteRenseignee?: boolean } | null
  statutStock?: StatutStock
  revisions: RevisionVariante[]
}

type ShopOrder = {
  id: string; reference: string; statut: string; modeLivraison: string
  totalNetProduits: number; netVendeurPrevu: number; creeLe: string
  /** La boutique, qui ne suit pas son stock, peut encore refuser une ligne : acompte recu, colis pas encore parti. */
  lignesRefusables?: boolean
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
  lignes: Array<{ id: string; produitNomCapture: string; quantite: number; totalNetFcfa: number; quantiteRefusee?: number; refus?: { motif: string; creeLe: string } | null }>
}

type ShopDelivery = {
  id: string; reference: string; statut: string; modeLivraison: string; ville: string
  livraisonPrevueDebut: string | null; livraisonPrevueFin: string | null; creeLe: string
  sousCommande: { reference: string; noteAgence?: string | null }
}

type ShopPayment = { id: string; reference: string; netVendeurPrevu: number; creeLe: string;
  commande: { statutPaiement: string; payeLe: string | null };
  transactionsFinancieres: Array<{ id: string; type: string; libelle: string; creeLe: string;
    ecritures: Array<{ sens: string; montantFcfa: number }> }> }
type SellerFinance = {
  soldes: { disponibleFcfa: number; geleFcfa: number }
  destinations: Array<{ id: string; type: string; stockageCle: string; expireLe: string | null }>
  retraits: Array<{ id: string; reference: string; montantFcfa: number; statut: string; creeLe: string; motifDecision: string | null; referenceExterne: string | null }>
  transactions: Array<{ id: string; type: string; libelle: string; creeLe: string; ecritures: Array<{ sens: string; compte: string; montantFcfa: number }> }>
}
type ShopReview = { id: string; note: number; dimension: string; commentaire: string | null; statut: string; creeLe: string;
  reponse: { contenu: string; creeLe: string } | null;
  ligne: { produitNomCapture: string; sousCommande: { reference: string } } }
type ShopCustomer = { id: string; nom: string | null; sansCompte: boolean; commandes: number; derniereCommandeLe: string | null }
type ShopMember = { id: string; nom: string; courriel: string; roles: string[]; actif: boolean;
  inviteLe: string | null; premiereConnexionLe: string | null; desactiveLe: string | null }
type DisputePiece = { id: string; nomCapture: string; tailleOctets: number }
type ShopDispute = { id: string; reference: string; statut: string; objet: string; modifieLe: string;
  commande: { reference: string }; client?: { courriel: string }; messages: Array<{ id: string; auteurType: string; contenu: string; creeLe: string; pieces: DisputePiece[] }>;
  retour: null | { id: string; statut: string; motifClient: string; motifDecision: string | null; motifContestation: string | null; referenceRetour: string | null };
  capacites: { repondre: boolean; decider: boolean; recevoir: boolean; contester: boolean } }

type Listing<T> = { total: number; elements: T[] }
type Section = 'documents' | 'products' | 'offers' | 'orders' | 'deliveries' | 'payments' | 'finance' | 'reviews' | 'customers' | 'members' | 'disputes'
type Panel = 'overview' | 'verification' | 'products' | 'offers' | 'publicites' | 'quotes' | 'messages' | 'orders' | 'deliveries' | 'payments' | 'reviews' | 'customers' | 'settings' | 'members' | 'disputes'
const PANELS: readonly Panel[] = ['overview', 'verification', 'products', 'offers', 'publicites', 'quotes', 'messages', 'orders', 'deliveries', 'payments', 'reviews', 'customers', 'settings', 'members', 'disputes']
const estPanel = (valeur: string | null): valeur is Panel => PANELS.includes(valeur as Panel)
type Access = 'allowed' | 'denied' | 'error'
const initialAccess: Record<Section, Access> = { documents: 'allowed', products: 'allowed', offers: 'allowed', orders: 'allowed', deliveries: 'allowed', payments: 'allowed', finance: 'allowed', reviews: 'allowed', customers: 'allowed', members: 'allowed', disputes: 'allowed' }
const initialLoaded: Record<Section, boolean> = { documents: false, products: false, offers: false, orders: false, deliveries: false, payments: false, finance: false, reviews: false, customers: false, members: false, disputes: false }
const overviewSections: Section[] = ['documents', 'products', 'orders', 'deliveries']
const SECTIONS_PAR_PANEL: Partial<Record<Panel, Section[]>> = {
  verification: ['documents'], products: ['products', 'offers'], offers: ['products', 'offers'],
  orders: ['orders'], deliveries: ['deliveries'], payments: ['payments', 'finance'], reviews: ['reviews'],
  customers: ['customers'], members: ['members'], disputes: ['disputes'],
}

const DOCUMENT_LABELS: Record<string, string> = {
  identite: 'Pièce d’identité (CNI ou passeport)',
  domicile: 'Justificatif d’adresse',
  rccm: 'Registre du commerce (RCCM)',
  niu: 'Numéro d’identifiant unique (NIU)',
  rib: 'Compte de reversement (RIB)',
  photo_boutique: 'Photo de la boutique',
}

const STATUS_LABELS: Record<string, string> = {
  non_soumis: 'Dossier à compléter',
  soumis: 'Dossier soumis',
  en_verification: 'Vérification en cours',
  approuve: 'Boutique vérifiée',
  modification_demandee: 'Modification demandée',
  refuse: 'Dossier refusé',
  inactive: 'Inactive',
  active: 'Active',
  suspended: 'Suspendue',
  closed: 'Fermée',
  actif: 'Actif',
  inactif: 'Inactif',
  sous_surveillance: 'Sous surveillance',
  suspendu: 'Suspendu',
  exclu: 'Exclu',
  valide: 'Validé',
  expire: 'Expiré',
  modification_demandee_produit: 'À modifier',
  brouillon: 'Brouillon',
  publiee: 'Publiée',
  suspendue: 'Suspendue',
  archivee: 'Archivée',
  nouvelle: 'Nouvelle',
  acceptee: 'Acceptée',
  en_preparation: 'En préparation',
  prete: 'Prête',
  remise_transporteur: 'Remise au transporteur',
  retiree_client: 'Retirée par le client',
  en_livraison: 'En livraison',
  livree: 'Livrée',
  planifiee: 'Planifiée',
  a_affecter: 'À affecter',
  affectee: 'Affectée',
  prise_en_charge: 'Prise en charge',
}

const money = (value: number) => `${new Intl.NumberFormat('fr-FR').format(value)} FCFA`
const offerPrice = (offer: Offer) => offer.prixFcfa ?? offer.revisions[0]?.prixFcfa ?? null
const slugify = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

function errorText(cause: unknown) {
  return erreurActionnable(cause)
}

export function SellerWorkspace() {
  const { locale } = useMarketplaceLanguage()
  const en = locale === 'en'
  const [shops, setShops] = useState<Shop[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [space, setSpace] = useState<ShopSpace | null>(null)
  const [documents, setDocuments] = useState<SellerDocument[]>([])
  const [products, setProducts] = useState<ProductProposal[]>([])
  const [offers, setOffers] = useState<Offer[]>([])
  const [orders, setOrders] = useState<Listing<ShopOrder>>({ total: 0, elements: [] })
  const [deliveries, setDeliveries] = useState<Listing<ShopDelivery>>({ total: 0, elements: [] })
  const [payments, setPayments] = useState<Listing<ShopPayment>>({ total: 0, elements: [] })
  const [finance, setFinance] = useState<SellerFinance | null>(null)
  const [reviews, setReviews] = useState<Listing<ShopReview>>({ total: 0, elements: [] })
  const [customers, setCustomers] = useState<{ elements: ShopCustomer[] }>({ elements: [] })
  const [members, setMembers] = useState<ShopMember[]>([])
  const [disputes, setDisputes] = useState<ShopDispute[]>([])
  const [access, setAccess] = useState<Record<Section, Access>>(initialAccess)
  const [loaded, setLoaded] = useState<Record<Section, boolean>>(initialLoaded)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [authenticated, setAuthenticated] = useState(false)
  const [panel, setPanel] = useState<Panel>('overview')
  const activeShop = useRef('')
  const inFlight = useRef(new Set<string>())

  const resetShopData = useCallback(() => {
    setSpace(null)
    setDocuments([]); setProducts([]); setOffers([])
    setOrders({ total: 0, elements: [] }); setDeliveries({ total: 0, elements: [] }); setPayments({ total: 0, elements: [] })
    setFinance(null); setReviews({ total: 0, elements: [] }); setCustomers({ elements: [] }); setMembers([]); setDisputes([])
    setAccess(initialAccess); setLoaded(initialLoaded)
  }, [])

  const requestSection = useCallback((shopId: string, section: Section): Promise<unknown> => {
    switch (section) {
      case 'documents': return api<SellerDocument[]>(`/vendeurs/mes-boutiques/${shopId}/documents`)
      case 'products': return api<ProductProposal[]>(`/marketplace/boutiques/${shopId}/propositions-produits`)
      case 'offers': return api<Offer[]>(`/marketplace/boutiques/${shopId}/offres`)
      case 'orders': return api<Listing<ShopOrder>>(`/vendeurs/mes-boutiques/${shopId}/commandes`)
      case 'deliveries': return api<Listing<ShopDelivery>>(`/vendeurs/mes-boutiques/${shopId}/livraisons`)
      case 'payments': return api<Listing<ShopPayment>>(`/vendeurs/mes-boutiques/${shopId}/paiements`)
      case 'reviews': return api<Listing<ShopReview>>(`/vendeurs/mes-boutiques/${shopId}/avis`)
      case 'customers': return api<{ elements: ShopCustomer[] }>(`/vendeurs/mes-boutiques/${shopId}/clients`)
      case 'members': return api<ShopMember[]>(`/vendeurs/mes-boutiques/${shopId}/membres`)
      case 'finance': return api<SellerFinance>(`/marketplace/finance/boutiques/${shopId}`)
      case 'disputes': return api<ShopDispute[]>(`/marketplace/demandes-client/boutiques/${shopId}`)
    }
  }, [])

  const loadSections = useCallback(async (shopId: string, requested: Section[]) => {
    const names = requested.filter((name) => {
      const key = `${shopId}:${name}`
      if (inFlight.current.has(key)) return false
      inFlight.current.add(key)
      return true
    })
    if (!names.length) return
    const results = await Promise.allSettled(names.map(name => requestSection(shopId, name)))
    names.forEach(name => inFlight.current.delete(`${shopId}:${name}`))
    if (activeShop.current !== shopId) return

    results.forEach((result, index) => {
      const name = names[index]!
      setLoaded(previous => ({ ...previous, [name]: true }))
      if (result.status === 'rejected') {
        setAccess(previous => ({ ...previous, [name]: result.reason instanceof ErreurApi && result.reason.code === 403 ? 'denied' : 'error' }))
        return
      }
      setAccess(previous => ({ ...previous, [name]: 'allowed' }))
      const value = result.value
      if (name === 'documents') setDocuments(value as SellerDocument[])
      else if (name === 'products') setProducts(value as ProductProposal[])
      else if (name === 'offers') setOffers(value as Offer[])
      else if (name === 'orders') setOrders(value as Listing<ShopOrder>)
      else if (name === 'deliveries') setDeliveries(value as Listing<ShopDelivery>)
      else if (name === 'payments') setPayments(value as Listing<ShopPayment>)
      else if (name === 'reviews') setReviews(value as Listing<ShopReview>)
      else if (name === 'customers') setCustomers(value as { elements: ShopCustomer[] })
      else if (name === 'members') setMembers(value as ShopMember[])
      else if (name === 'finance') setFinance(value as SellerFinance)
      else setDisputes(value as ShopDispute[])
    })
  }, [requestSection])

  const openShop = useCallback(async (shopId: string) => {
    activeShop.current = shopId
    resetShopData()
    if (!shopId) return
    const nextSpace = await api<ShopSpace>(`/vendeurs/mes-boutiques/${shopId}`)
    if (activeShop.current !== shopId) return
    setSpace(nextSpace)
    setLoading(false)
    void loadSections(shopId, overviewSections)
  }, [loadSections, resetShopData])

  const load = useCallback(async (preferredId?: string) => {
    setLoading(true)
    setError('')
    try {
      const nextShops = await api<Shop[]>('/vendeurs/mes-boutiques')
      setAuthenticated(true)
      setShops(nextShops)
      const currentId = preferredId ?? activeShop.current
      const nextId = currentId && nextShops.some((shop) => shop.id === currentId) ? currentId : (nextShops[0]?.id ?? '')
      setSelectedId(nextId)
      await openShop(nextId)
      // Un lien `?rubrique=` (fin d'inscription, notification) ouvre sa rubrique une seule fois.
      const demandee = rubriqueDe(`${window.location.pathname}${window.location.search}`)
      if (nextId && estPanel(demandee)) {
        setPanel(demandee)
        void loadSections(nextId, SECTIONS_PAR_PANEL[demandee] ?? [])
        window.history.replaceState(null, '', window.location.pathname)
      }
    } catch (cause) {
      if (cause instanceof ErreurApi && (cause.code === 401 || cause.code === 403)) setAuthenticated(false)
      else setError(errorText(cause))
    } finally {
      setLoading(false)
    }
  }, [openShop, loadSections])

  useEffect(() => {
    const chargement = window.setTimeout(() => void load(), 0)
    const unsubscribe = connexionLocaleActive ? surChangementLocal(() => void load()) : undefined
    return () => {
      window.clearTimeout(chargement)
      unsubscribe?.()
    }
  }, [load])

  useEffect(() => {
    const invalider = () => {
      setAuthenticated(false)
      setLoading(false)
      activeShop.current = ''
      resetShopData()
    }
    window.addEventListener(EVENEMENT_SESSION_INVALIDE, invalider)
    return () => window.removeEventListener(EVENEMENT_SESSION_INVALIDE, invalider)
  }, [resetShopData])

  async function selectShop(id: string) {
    setSelectedId(id)
    setPanel('overview')
    setLoading(true)
    setError('')
    try { await openShop(id) } catch (cause) { setError(errorText(cause)) } finally { setLoading(false) }
  }

  function openPanel(next: Panel) {
    setPanel(next)
    if (!selectedId) return
    const missing = (SECTIONS_PAR_PANEL[next] ?? []).filter(section => !loaded[section])
    if (missing.length) void loadSections(selectedId, missing)
  }

  const refreshSections = (sections: Section[]) => selectedId ? loadSections(selectedId, sections) : Promise.resolve()

  async function logout() {
    const client = supabase()
    if (client) await client.auth.signOut()
    if (connexionLocaleActive) seDeconnecterLocalement()
    setAuthenticated(false)
    activeShop.current = ''
    setSpace(null)
    setShops([])
  }

  if (loading && !space) return <WorkspaceLoading en={en} />
  if (!authenticated) return <MerchantLogin onSuccess={load} />

  const catalogueRole = space?.mesRoles.some(role => ['proprietaire', 'gestionnaire', 'magasinier'].includes(role)) ?? false
  const canPublish = catalogueRole && space?.statut === 'active' && ['actif', 'sous_surveillance'].includes(space.vendeur.statut)
  const validatedDocuments = documents.filter((document) => document.statut === 'valide').length
  const progress = space?.vendeur.statutVerification === 'approuve' ? 100 : access.documents === 'allowed' ? Math.min(100, Math.round((validatedDocuments / 5) * 100)) : null
  const produitsSansImage = products.filter(product => product.sansImage && !['refuse', 'archive'].includes(product.statut))

  return (
    <main className={styles.workspace} data-seller-workspace>
      <aside className={styles.sidebar}>
        <div className={styles.shopSwitcher}>
          <small>{en ? 'YOUR SHOP' : 'VOTRE BOUTIQUE'}</small>
          <select value={selectedId} onChange={(event) => void selectShop(event.target.value)} aria-label="Boutique active">
            {shops.map((shop) => <option value={shop.id} key={shop.id}>{shop.nom}</option>)}
          </select>
        </div>
        <nav aria-label={en ? 'Seller navigation' : 'Navigation vendeur'}>
          <button className={panel === 'overview' ? styles.activeNav : ''} onClick={() => openPanel('overview')}><ShopIcon name="home" />{en ? 'Overview' : 'Vue d’ensemble'}</button>
          {space?.mesRoles.some(role => ['proprietaire', 'gestionnaire'].includes(role)) ? <button className={panel === 'verification' ? styles.activeNav : ''} onClick={() => openPanel('verification')}><ShopIcon name="shield" />{en ? 'Verification' : 'Vérification'}</button> : null}
          {([
            ['products', 'package', en ? 'Products' : 'Produits'],
            ['quotes', 'clock', en ? 'Quotes' : 'Devis'],
            ['messages', 'headphones', en ? 'KATI messages' : 'Messagerie KATI'],
          ] as const).map(([value, icon, label]) => (
            <button key={value} className={panel === value ? styles.activeNav : ''} onClick={() => openPanel(value)}>
              <ShopIcon name={icon} />{label}
            </button>
          ))}
          {access.orders !== 'denied' ? <button className={panel === 'orders' ? styles.activeNav : ''} onClick={() => openPanel('orders')}><ShopIcon name="cart" />{en ? 'Orders' : 'Commandes'}</button> : null}
          {space?.mesRoles.some(role => ['proprietaire', 'gestionnaire'].includes(role)) ? <button className={panel === 'publicites' ? styles.activeNav : ''} onClick={() => openPanel('publicites')}><ShopIcon name="tag" />{en ? 'Advertising' : 'Publicités'}</button> : null}
          {access.deliveries !== 'denied' ? <button className={panel === 'deliveries' ? styles.activeNav : ''} onClick={() => openPanel('deliveries')}><ShopIcon name="truck" />{en ? 'Deliveries' : 'Livraisons'}</button> : null}
          {access.disputes !== 'denied' ? <button className={panel === 'disputes' ? styles.activeNav : ''} onClick={() => openPanel('disputes')}><ShopIcon name="info" />{en ? 'Disputes & returns' : 'Litiges et retours'}</button> : null}
          {access.finance !== 'denied' ? <button className={panel === 'payments' ? styles.activeNav : ''} onClick={() => openPanel('payments')}><ShopIcon name="wallet" />{en ? 'Finance' : 'Finances'}</button> : null}
          {access.reviews !== 'denied' ? <button className={panel === 'reviews' ? styles.activeNav : ''} onClick={() => openPanel('reviews')}><ShopIcon name="star" />{en ? 'Customer reviews' : 'Avis clients'}</button> : null}
          {access.customers !== 'denied' ? <button className={panel === 'customers' ? styles.activeNav : ''} onClick={() => openPanel('customers')}><ShopIcon name="users" />{en ? 'Customers' : 'Clients'}</button> : null}
          {space?.mesRoles.some(role => ['proprietaire', 'gestionnaire'].includes(role)) ? <button className={panel === 'settings' ? styles.activeNav : ''} onClick={() => openPanel('settings')}><ShopIcon name="settings" />{en ? 'Shop settings' : 'Paramètres boutique'}</button> : null}
          {space?.mesRoles.some(role => ['proprietaire', 'gestionnaire'].includes(role)) ? <button disabled={access.members === 'denied'} className={panel === 'members' ? styles.activeNav : ''} onClick={() => openPanel('members')}><ShopIcon name="users" />{en ? 'Team' : 'Équipe'}</button> : null}
        </nav>
        <div className={styles.sidebarFoot}>
          <div className={styles.sidebarCallout}><strong>{en ? 'Your public storefront' : 'Votre vitrine publique'}</strong><p>{en ? 'See the page your customers see.' : 'Consultez la page que voient vos clients.'}</p><Link href={`/boutiques/${space?.slug ?? ''}`} prefetch={false}>{en ? 'Open shop' : 'Ouvrir la boutique'} <ShopIcon name="arrow" /></Link></div>
          <Link href="/contact"><ShopIcon name="headphones" /> {en ? 'Help center' : 'Centre d’aide'}</Link>
          <button onClick={() => void logout()}><ShopIcon name="arrow" /> {en ? 'Sign out' : 'Se déconnecter'}</button>
        </div>
      </aside>

      <section className={styles.content}>
        {error ? <div className={styles.error} role="alert">{error}<button onClick={() => void load()}>{en ? 'Try again' : 'Réessayer'}</button></div> : null}
        {space ? <>
          <header className={styles.pageHead}>
            <div><h1>{panel === 'overview' ? `${en ? 'Hello' : 'Bonjour'}, ${space.nom}` : en ? ({verification: 'Shop verification', products: 'Seller catalogue', offers: 'Shop offers', publicites: 'Advertising campaigns', quotes: 'Quotes', messages: 'KATI messages', orders: 'Shop orders', deliveries: 'Shop deliveries', disputes: 'Disputes & returns', payments: 'Finance & payouts', reviews: 'Customer reviews', customers: 'Customers', members: 'Shop team', settings: 'Shop settings'}[panel] ?? 'Seller overview') : panel === 'verification' ? 'Vérification de votre boutique' : panel === 'products' ? 'Catalogue vendeur' : panel === 'offers' ? 'Offres de la boutique' : panel === 'publicites' ? 'Campagnes publicitaires' : panel === 'quotes' ? 'Demandes de devis' : panel === 'messages' ? 'Messagerie KATI' : panel === 'orders' ? 'Commandes de la boutique' : panel === 'deliveries' ? 'Livraisons de la boutique' : panel === 'disputes' ? 'Litiges et retours' : panel === 'payments' ? 'Finances et retraits' : panel === 'reviews' ? 'Avis clients' : panel === 'customers' ? 'Clients' : panel === 'members' ? 'Équipe de la boutique' : 'Paramètres de la boutique'}</h1><p>{panel === 'overview' ? (en ? 'Here is what is happening in your shop.' : 'Voici ce qui se passe dans votre boutique.') : `${space.nom} · ${space.vendeur.nomLegal}`}</p></div>
            <div className={styles.headTools}><ClocheNotifications key={space.id} boite={boiteBoutique(space.id)} onOuvrir={(lien) => { const rubrique = rubriqueDe(lien); if (estPanel(rubrique)) openPanel(rubrique) }} /><span className={styles.shopStatus} data-tone={canPublish ? 'good' : 'waiting'}><ShopIcon name={canPublish ? 'check' : 'clock'} />{en ? ({brouillon:'Draft', soumis:'Submitted', en_verification:'Under review', approuve:'Verified shop', modification_demandee:'Changes requested', refuse:'Application rejected'}[space.vendeur.statutVerification] ?? space.vendeur.statutVerification) : STATUS_LABELS[space.vendeur.statutVerification] ?? space.vendeur.statutVerification}</span><Link href={`/boutiques/${space.slug}`} className={styles.viewShop} prefetch={false}><ShopIcon name="bag" /> {en ? 'View my shop' : 'Voir ma boutique'}</Link></div>
          </header>
          <BandeauContrat key={space.id} shopId={space.id} />
          {loaded.products && produitsSansImage.length ? <section className={styles.productImageAlert} role="alert" data-testid="alerte-produits-sans-image">
            <ShopIcon name="info" />
            <div><strong>{produitsSansImage.length} produit{produitsSansImage.length > 1 ? 's' : ''} sans image dans votre boutique</strong><p>Ces produits sont masqués aux clients. Ajoutez au moins une image à chaque fiche pour pouvoir les publier.</p></div>
            <button type="button" onClick={() => openPanel('products')}>Ajouter les images</button>
          </section> : null}

          {panel === 'overview' ? <Overview
            space={space} products={products} offers={offers} orders={orders} deliveries={deliveries} access={access}
            loaded={loaded} progress={progress} validatedDocuments={validatedDocuments} canPublish={canPublish}
            onPanel={openPanel}
          /> : null}
          {panel === 'verification' ? !loaded.documents ? <SectionLoading /> : access.documents === 'allowed' ? <VerificationPanel shopId={space.id} documents={documents} onRefresh={() => refreshSections(['documents'])} /> : <SectionUnavailable access={access.documents} /> : null}
          {panel === 'products' ? !loaded.products || !loaded.offers ? <SectionLoading /> : access.products === 'allowed' ? <AdministrationProduits boutiqueId={space.id} nomBoutique={space.nom} produits={products} offres={offers} canPublish={canPublish} direct={space.vendeur.statut === 'actif'} livraison={space} onRefresh={() => refreshSections(['products', 'offers'])} onVerification={() => openPanel('verification')} /> : <SectionUnavailable access={access.products} /> : null}
          {panel === 'quotes' ? <DevisBoutique shopId={space.id} /> : null}
          {panel === 'messages' ? <MessagerieKati shopId={space.id} /> : null}
          {panel === 'offers' ? !loaded.products || !loaded.offers ? <SectionLoading /> : access.offers === 'allowed' ? <div className={styles.inventoryStack}><InventoryPanel shopId={space.id} offers={offers} onRefresh={() => refreshSections(['offers'])} /><OffersPanel shop={space} products={products} offers={offers} canPublish={canPublish} onRefresh={() => refreshSections(['products', 'offers'])} /></div> : <SectionUnavailable access={access.offers} /> : null}
          {panel === 'publicites' ? space.mesRoles.some(role => ['proprietaire', 'gestionnaire'].includes(role)) ? <PublicitesBoutique boutiqueId={space.id} /> : <SectionUnavailable access="denied" /> : null}
          {panel === 'orders' ? !loaded.orders ? <SectionLoading /> : access.orders === 'allowed' ? <OrdersPanel shopId={space.id} listing={orders} onRefresh={() => refreshSections(['orders'])} /> : <SectionUnavailable access={access.orders} /> : null}
          {panel === 'deliveries' ? !loaded.deliveries ? <SectionLoading /> : access.deliveries === 'allowed' ? <LivraisonsBoutique shopId={space.id} /> : <SectionUnavailable access={access.deliveries} /> : null}
          {panel === 'disputes' ? !loaded.disputes ? <SectionLoading /> : access.disputes === 'allowed' ? <DisputesPanel disputes={disputes} onRefresh={() => refreshSections(['disputes'])} /> : <SectionUnavailable access={access.disputes} /> : null}
          {panel === 'payments' ? !loaded.finance || !loaded.payments ? <SectionLoading /> : access.finance === 'allowed' && finance ? <PaymentsPanel shopId={space.id} finance={finance} listing={payments} canWithdraw={space.mesRoles.includes('proprietaire')} onRefresh={() => refreshSections(['finance', 'payments'])} /> : <SectionUnavailable access={access.finance} /> : null}
          {panel === 'reviews' ? !loaded.reviews ? <SectionLoading /> : access.reviews === 'allowed' ? <ReviewsPanel listing={reviews} onRefresh={() => refreshSections(['reviews'])} /> : <SectionUnavailable access={access.reviews} /> : null}
          {panel === 'customers' ? !loaded.customers ? <SectionLoading /> : access.customers === 'allowed' ? <CustomersPanel customers={customers.elements} /> : <SectionUnavailable access={access.customers} /> : null}
          {panel === 'settings' ? space.mesRoles.some(role => ['proprietaire', 'gestionnaire'].includes(role)) ? <div className={styles.detailStack}><SettingsPanel key={space.id} shop={space} onRefresh={() => load(space.id)} /></div> : <SectionUnavailable access="denied" /> : null}
          {panel === 'members' ? !loaded.members ? <SectionLoading /> : access.members === 'allowed' ? <MembersPanel shopId={space.id} members={members} canManage={space.mesRoles.includes('proprietaire')} onRefresh={() => refreshSections(['members'])} /> : <SectionUnavailable access={access.members} /> : null}
        </> : <EmptyShop />}
      </section>
    </main>
  )
}

function WorkspaceLoading({ en }: { en: boolean }) {
  return <main className={styles.loading}><span /><p>{en ? 'Loading your seller workspace…' : 'Chargement de votre espace vendeur…'}</p></main>
}

function EmptyShop() {
  const { locale } = useMarketplaceLanguage()
  const en = locale === 'en'
  return <section className={styles.empty}><h1>{en ? 'No shop linked to this account' : 'Aucune boutique liée à ce compte'}</h1><p>{en ? 'Use the same email address you used in your application.' : 'Utilisez la même adresse électronique que celle indiquée dans votre candidature.'}</p><Link href="/devenir-vendeur">{en ? 'Open a shop' : 'Créer une boutique'}</Link></section>
}

function Overview({ space, products, offers, orders, deliveries, access, loaded, progress, validatedDocuments, canPublish, onPanel }: {
  space: ShopSpace; products: ProductProposal[]; offers: Offer[]; orders: Listing<ShopOrder>; deliveries: Listing<ShopDelivery>; access: Record<Section, Access>; loaded: Record<Section, boolean>; progress: number | null; validatedDocuments: number; canPublish: boolean; onPanel: (panel: 'verification' | 'products' | 'offers' | 'orders' | 'deliveries' | 'settings') => void
}) {
  const { locale } = useMarketplaceLanguage()
  const en = locale === 'en'
  const raccourcis = raccourcisVendeur({ roles: space.mesRoles, documents: access.documents, en, verifiee: space.vendeur.statutVerification === 'approuve' })
  function ouvrirRaccourci(cible: CibleRaccourci) {
    if ('href' in cible) return
    onPanel(cible.panel)
    // Les parametres s'affichent au rendu suivant : la zone visee n'existe qu'apres.
    if ('ancre' in cible) window.setTimeout(() => document.getElementById(cible.ancre)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
  }
  const activeProducts = products.filter(item => item.statut === 'actif').length
  const publishedOffers = offers.filter(item => item.statut === 'publiee').length
  const leadOffer = offers.find(item => item.statut === 'publiee') ?? offers[0]
  const nextDelivery = deliveries.elements.find(item => !['livree', 'annulee'].includes(item.statut)) ?? deliveries.elements[0]
  const date = new Intl.DateTimeFormat(en ? 'en-CM' : 'fr-CM', { dateStyle: 'full' }).format(new Date())
  const metrics: Array<{ label: string; value: number | string; detail: string; icon: ShopIconName; panel: 'orders' | 'deliveries' | 'products' | 'offers' }> = [
    { label: en ? 'Orders' : 'Commandes', value: !loaded.orders ? '…' : access.orders === 'allowed' ? orders.total : '—', detail: en ? 'received by your shop' : 'reçues par la boutique', icon: 'cart', panel: 'orders' },
    { label: en ? 'Deliveries' : 'Livraisons', value: !loaded.deliveries ? '…' : access.deliveries === 'allowed' ? deliveries.total : '—', detail: en ? 'shipments recorded' : 'expéditions enregistrées', icon: 'truck', panel: 'deliveries' },
    { label: en ? 'Active products' : 'Produits actifs', value: !loaded.products ? '…' : access.products === 'allowed' ? activeProducts : '—', detail: en ? 'in your catalogue' : 'dans votre catalogue', icon: 'package', panel: 'products' },
    { label: en ? 'Published offers' : 'Offres publiées', value: !loaded.offers ? '…' : access.offers === 'allowed' ? publishedOffers : '—', detail: en ? 'visible on KatiMarket' : 'visibles sur KatiMarket', icon: 'tag', panel: 'offers' },
  ]

  return <div className={styles.dashboard}>
    <div className={styles.dashboardIntro}><p>{space.mesRoles.includes('magasinier') && !space.mesRoles.includes('gestionnaire') ? (en ? 'Your products and offers, all in one place.' : 'Vos produits et vos offres, au même endroit.') : (en ? 'Orders, catalogue, and deliveries in one place.' : 'Commandes, catalogue et livraisons au même endroit.')}</p><span><ShopIcon name="clock" /> {date}</span></div>
    {space.vendeur.statutVerification !== 'approuve' && access.documents !== 'denied' ? <section className={styles.activationNotice}>
      <div><strong>{en ? 'Your application progress' : 'Votre dossier avance'}</strong><p>{!loaded.documents ? (en ? 'Loading your application…' : 'Chargement de votre dossier…') : access.documents === 'allowed' ? (en ? `${validatedDocuments} document(s) approved. Complete your application to start selling.` : `${validatedDocuments} justificatif(s) validé(s). Complétez le dossier pour ouvrir la vente.`) : (en ? 'Only the application manager can view document status.' : 'Le suivi des justificatifs est réservé au gestionnaire du dossier.')}</p></div>
      <span>{!loaded.documents || progress === null ? '—' : `${progress}%`}</span>
      <button disabled={access.documents !== 'allowed'} onClick={() => onPanel('verification')}>{en ? 'View verification' : 'Voir la vérification'} <ShopIcon name="arrow" /></button>
    </section> : null}
    <section className={styles.metricStrip} aria-label={en ? 'Shop activity' : 'Activité de la boutique'}>
      {metrics.filter(metric => access[metric.panel] !== 'denied').map(metric => <button key={metric.panel} onClick={() => onPanel(metric.panel)}>
        <span className={styles.metricIcon}><ShopIcon name={metric.icon} /></span><span className={styles.metricCopy}><small>{metric.label}</small><strong>{metric.value}</strong><em>{access[metric.panel] === 'allowed' ? metric.detail : 'Données indisponibles'}</em></span>
      </button>)}
    </section>
    <div className={styles.dashboardColumns}>
      <div className={styles.dashboardMain}>
        {access.orders !== 'denied' ? <section className={styles.dashboardPanel}>
          <header className={styles.dashboardPanelHead}><div><h2>{en ? 'Recent orders' : 'Commandes récentes'}</h2><p>{en ? 'The latest orders assigned to your shop.' : 'Les dernières commandes confiées à votre boutique.'}</p></div><button disabled={access.orders !== 'allowed'} onClick={() => onPanel('orders')}>{en ? 'All orders' : 'Toutes les commandes'} <ShopIcon name="arrow" /></button></header>
          {!loaded.orders ? <p className={styles.dashboardEmpty}>{en ? 'Refreshing orders…' : 'Actualisation des commandes…'}</p> : access.orders !== 'allowed' ? <p className={styles.dashboardEmpty}>{en ? 'Orders are not available to this role yet.' : 'Les commandes ne sont pas accessibles avec ce rôle pour le moment.'}</p> : orders.elements.length ? <div className={styles.orderTableScroll}><table className={styles.orderTable}><thead><tr><th>{en ? 'Order' : 'Commande'}</th><th>{en ? 'Product' : 'Produit'}</th><th>{en ? 'Products total' : 'Montant produits'}</th><th>{en ? 'Status' : 'Statut'}</th><th>{en ? 'Date' : 'Date'}</th></tr></thead><tbody>{orders.elements.slice(0, 5).map(order => <tr key={order.id}><td><button onClick={() => onPanel('orders')}>{order.reference}</button></td><td>{order.lignes.map(line => `${line.quantite} × ${line.produitNomCapture}`).join(', ')}</td><td>{money(order.totalNetProduits)}</td><td><span data-status={order.statut}>{en ? ({nouvelle:'New', acceptee:'Accepted', en_preparation:'Preparing', prete:'Ready', remise_transporteur:'Handed to carrier', retiree_client:'Picked up', en_livraison:'Out for delivery', livree:'Delivered'}[order.statut] ?? order.statut.replaceAll('_', ' ')) : STATUS_LABELS[order.statut] ?? order.statut.replaceAll('_', ' ')}</span></td><td>{new Intl.DateTimeFormat(en ? 'en-CM' : 'fr-CM', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(order.creeLe))}</td></tr>)}</tbody></table></div> : <p className={styles.dashboardEmpty}>{en ? 'No orders yet. New orders will appear here.' : 'Aucune commande reçue pour l’instant. Vos nouvelles commandes apparaîtront ici.'}</p>}
        </section> : null}
        <section className={styles.quickPanel}><div><h2>Avancer aujourd’hui</h2><p>Deux gestes utiles pour garder votre boutique à jour.</p></div><div className={styles.quickActions}><button disabled={!canPublish || access.products !== 'allowed'} onClick={() => onPanel('products')}><ShopIcon name="package" /> Proposer un produit <ShopIcon name="arrow" /></button><button disabled={access.offers !== 'allowed'} onClick={() => onPanel('offers')}><ShopIcon name="grid" /> Gérer le stock <ShopIcon name="arrow" /></button></div></section>
        <section className={styles.shortcutGrid} aria-label={en ? 'Shop essentials' : 'L’essentiel de la boutique'}>
          {raccourcis.map(carte => <article key={carte.id} className={`${styles.quickPanel} ${styles.shortcutCard}`}>
            <div className={styles.shortcutHead}><span className={styles.shortcutIcon}><ShopIcon name={carte.icone} /></span><div><h2>{carte.titre}</h2><p>{carte.description}</p></div></div>
            {'href' in carte.cible
              ? <Link className={styles.shortcutAction} href={carte.cible.href}>{carte.action} <ShopIcon name="arrow" /></Link>
              : <button type="button" className={`${styles.shortcutAction} ${carte.urgent ? styles.shortcutUrgent : ''}`} disabled={!carte.disponible} onClick={() => ouvrirRaccourci(carte.cible)}>{carte.action} <ShopIcon name="arrow" /></button>}
          </article>)}
        </section>
      </div>
      <div className={styles.dashboardRail}>
        <section className={styles.dashboardPanel}><header className={styles.dashboardPanelHead}><h2>Offre à la une</h2><button disabled={access.offers !== 'allowed'} onClick={() => onPanel('offers')}>Mes offres <ShopIcon name="arrow" /></button></header>{!loaded.offers ? <p className={styles.dashboardEmpty}>Actualisation des offres…</p> : access.offers !== 'allowed' ? <p className={styles.dashboardEmpty}>Offres indisponibles.</p> : leadOffer ? <div className={styles.offerSpotlight}><span className={styles.offerMark}><ShopIcon name="bag" /></span><div><strong>{leadOffer.produit.nom}</strong><b>{offerPrice(leadOffer) === null ? 'Prix en attente' : money(offerPrice(leadOffer)!)}</b><small>{leadOffer.referenceVendeur} · {STATUS_LABELS[leadOffer.statut] ?? leadOffer.statut}</small></div><span className={styles.stockCount}><strong>{leadOffer.stock ? Math.max(0, leadOffer.stock.quantite - leadOffer.stock.quantiteReservee) : '—'}</strong><small>disponibles</small></span></div> : <p className={styles.dashboardEmpty}>Votre première offre apparaîtra ici après validation.</p>}</section>
        {access.deliveries !== 'denied' ? <section className={styles.dashboardPanel}><header className={styles.dashboardPanelHead}><h2>Livraison à suivre</h2><button disabled={access.deliveries !== 'allowed'} onClick={() => onPanel('deliveries')}>Toutes <ShopIcon name="arrow" /></button></header>{!loaded.deliveries ? <p className={styles.dashboardEmpty}>Actualisation des livraisons…</p> : access.deliveries !== 'allowed' ? <p className={styles.dashboardEmpty}>Livraisons indisponibles.</p> : nextDelivery ? <div className={styles.deliverySpotlight}><strong>{nextDelivery.reference}</strong><span data-status={nextDelivery.statut}>{STATUS_LABELS[nextDelivery.statut] ?? nextDelivery.statut.replaceAll('_', ' ')}</span><p><ShopIcon name="pin" /> {nextDelivery.ville} · Commande {nextDelivery.sousCommande.reference}</p><small>{nextDelivery.livraisonPrevueDebut ? `Prévue le ${new Intl.DateTimeFormat('fr-CM', { dateStyle: 'medium' }).format(new Date(nextDelivery.livraisonPrevueDebut))}` : 'Date de livraison à préciser'}</small></div> : <p className={styles.dashboardEmpty}>Aucune livraison en cours.</p>}</section> : null}
        <section className={styles.supportPanel}><ShopIcon name="headphones" /><div><h2>Une question sur votre boutique ?</h2><p>L’équipe KatiMarket peut vous accompagner.</p><Link href="/contact">Contacter le support <ShopIcon name="arrow" /></Link></div></section>
      </div>
    </div>
  </div>
}

function SectionLoading() {
  return <section className={styles.featureList}><p className={styles.blank}>Chargement de cette rubrique…</p></section>
}

function SectionUnavailable({ access }: { access: Access }) {
  return <section className={styles.featureList}><p className={styles.blank}>{access === 'denied' ? 'Votre rôle ne donne pas accès à cette rubrique.' : 'Cette rubrique est momentanément indisponible. Réessayez depuis le bouton en haut de page.'}</p></section>
}

type LigneCommande = ShopOrder['lignes'][number]

/* LES COMMANDES RECUES. Une boutique qui ne suit pas son stock confirme chaque
   ligne en la preparant ; si elle n'a pas l'article, elle la refuse, avec un
   motif que lit le client. KatiMarket lui rend l'acompte qui ne couvre plus rien. */
function OrdersPanel({ shopId, listing, onRefresh }: { shopId: string; listing: Listing<ShopOrder>; onRefresh: () => Promise<void> }) {
  const [ligne, setLigne] = useState<{ commande: string; ligne: LigneCommande } | null>(null)
  const [message, setMessage] = useState('')
  async function refuser(donnees: FormData) {
    if (!ligne) return
    await api(`/marketplace/boutiques/${shopId}/lignes/${ligne.ligne.id}/refus`, { methode: 'POST', corps: { motif: String(donnees.get('motif') ?? '').trim() } })
    setMessage(`${ligne.ligne.produitNomCapture} est retiré de la commande ${ligne.commande}. Le client est prévenu.`)
    setLigne(null)
    await onRefresh()
  }
  return <section className={styles.featureList}><header><h2>Commandes reçues</h2><span>{listing.total} au total · {listing.elements.length} affichée{listing.elements.length > 1 ? 's' : ''}</span></header>{message ? <p className={styles.feedback} role="status">{message}</p> : null}{listing.elements.length ? <ul>{listing.elements.map(order => <li key={order.id} data-testid={`commande-${order.reference}`}><div><strong>{order.reference}</strong><small>{new Intl.DateTimeFormat('fr-CM', { dateStyle: 'medium' }).format(new Date(order.creeLe))}</small><ul className={styles.lignesCommande}>{order.lignes.map(line => <li key={line.id}><span>{line.quantite} × {line.produitNomCapture} · {money(line.totalNetFcfa)}</span>{line.quantiteRefusee ? <em>Refusée{line.refus ? ` : ${line.refus.motif}` : ''}</em> : order.lignesRefusables ? <button type="button" className={styles.lienAction} onClick={() => { setMessage(''); setLigne({ commande: order.reference, ligne: line }) }}>Article indisponible</button> : null}</li>)}</ul><small>Produits : {money(order.totalNetProduits)} · Net vendeur prévu : {money(order.netVendeurPrevu)}</small><small>Paiement client : <strong>{order.paiement.mode === 'livraison' && order.paiement.etatGlobal === 'non_demande' ? 'Prévu à la livraison' : libelleEtatPaiement(order.paiement.etatGlobal)}</strong>{order.paiement.mode ? ` · ${libelleModeReglement(order.paiement.mode)}` : ''}</small>{order.paiement.derniereTentative?.messagePublic ? <em>{order.paiement.derniereTentative.messagePublic}</em> : null}</div><b data-status={order.statut}>{STATUS_LABELS[order.statut] ?? order.statut.replaceAll('_', ' ')}</b></li>)}</ul> : <p className={styles.blank}>Aucune commande pour cette boutique.</p>}
    <FenetreAction ouverte={Boolean(ligne)} titre="Refuser la ligne" description={ligne ? <>Vous n’avez pas <strong>{ligne.ligne.produitNomCapture}</strong> ({ligne.ligne.quantite} unité(s), {money(ligne.ligne.totalNetFcfa)}). La ligne sort de la commande {ligne.commande} : le client paie moins à la livraison et KatiMarket lui rembourse l’acompte qui ne couvre plus d’article. Ce refus est définitif.</> : null} libelleValider="Refuser la ligne" onValider={refuser} onFermer={() => setLigne(null)}>
      <ChampTexte nom="motif" libelle="Motif, lu par le client" required minLength={5} maxLength={500} multiligne placeholder="Ex. Article épuisé chez notre fournisseur, retour prévu dans deux semaines." />
    </FenetreAction>
  </section>
}

function PaymentsPanel({ shopId, finance, listing, canWithdraw, onRefresh }: { shopId: string; finance: SellerFinance; listing: Listing<ShopPayment>; canWithdraw: boolean; onRefresh: () => Promise<void> }) {
  const [amount, setAmount] = useState('')
  const [destinationId, setDestinationId] = useState(finance.destinations[0]?.id ?? '')
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const selectedDestinationId = destinationId || finance.destinations[0]?.id || ''
  async function requestWithdrawal(event: FormEvent) {
    event.preventDefault(); setPending(true); setMessage('')
    try {
      await api(`/marketplace/finance/boutiques/${shopId}/retraits`, { methode: 'POST', corps: { montantFcfa: Number(amount), documentDestinationId: selectedDestinationId } })
      setAmount(''); setMessage('Demande enregistrée. Le montant est gelé jusqu’à la décision KatiMarket.'); await onRefresh()
    } catch (cause) { setMessage(errorText(cause)) } finally { setPending(false) }
  }
  async function cancelWithdrawal(id: string) {
    if (!window.confirm('Annuler cette demande et rendre le montant disponible ?')) return
    setPending(true); setMessage('')
    try { await api(`/marketplace/finance/boutiques/${shopId}/retraits/${id}/annulation`, { methode: 'POST' }); await onRefresh(); setMessage('La demande a été annulée et le montant dégelé.') }
    catch (cause) { setMessage(errorText(cause)) } finally { setPending(false) }
  }
  return <div className={styles.detailStack}>
    <section className={styles.detailIntro}><span>COMPTABILITÉ DE LA BOUTIQUE</span><h2>Votre argent, de la vente au reversement</h2><p>Une commission devient acquise après la livraison, la fenêtre de retour et la résolution des litiges. Chaque demande immobilise immédiatement la somme pour empêcher un double retrait.</p></section>
    <section className={styles.financeBalances}><article><small>Disponible</small><strong>{money(finance.soldes.disponibleFcfa)}</strong><span>Retirable maintenant</span></article><article><small>Gelé</small><strong>{money(finance.soldes.geleFcfa)}</strong><span>Demandes en cours</span></article></section>
    <div className={styles.financeColumns}><section className={styles.featureList}><header><h2>Demandes de retrait</h2><span>{finance.retraits.length} récente(s)</span></header>{finance.retraits.length ? <ul>{finance.retraits.map(retrait => <li key={retrait.id}><div><strong>{retrait.reference}</strong><small>{money(retrait.montantFcfa)} · {new Intl.DateTimeFormat('fr-CM', { dateStyle: 'medium' }).format(new Date(retrait.creeLe))}</small>{retrait.referenceExterne ? <small>Référence bancaire : {retrait.referenceExterne}</small> : null}{retrait.motifDecision ? <em>{retrait.motifDecision}</em> : null}</div><div className={styles.withdrawalStatus}><b data-status={retrait.statut}>{retrait.statut.replaceAll('_', ' ')}</b>{retrait.statut === 'demande' && canWithdraw ? <button disabled={pending} onClick={() => void cancelWithdrawal(retrait.id)}>Annuler</button> : null}</div></li>)}</ul> : <p className={styles.blank}>Aucun retrait demandé.</p>}</section>
      <section className={styles.actionPanel}><h2>Demander un retrait</h2><p>Minimum 5 000 FCFA. Seul le propriétaire peut confirmer la demande.</p><form onSubmit={requestWithdrawal}><label>Montant FCFA<input required type="number" min="5000" max={finance.soldes.disponibleFcfa} step="1" disabled={!canWithdraw} value={amount} onChange={event => setAmount(event.target.value)} /></label><label>Destination validée<select required disabled={!canWithdraw || !finance.destinations.length} value={selectedDestinationId} onChange={event => setDestinationId(event.target.value)}><option value="">Sélectionner…</option>{finance.destinations.map(destination => <option value={destination.id} key={destination.id}>{destination.type.toUpperCase()} · {destination.stockageCle.split('/').at(-1)}</option>)}</select></label>{!finance.destinations.length ? <p className={styles.feedback}>Ajoutez puis faites valider un RIB dans la rubrique Vérification.</p> : null}{message ? <p className={styles.feedback} role="status">{message}</p> : null}<button disabled={pending || !canWithdraw || !selectedDestinationId || Number(amount) < 5000 || Number(amount) > finance.soldes.disponibleFcfa}>{pending ? 'Traitement…' : 'Geler et demander le retrait'}</button></form></section></div>
    <section className={styles.featureList}><header><h2>Journal financier</h2><span>{finance.transactions.length} écriture(s)</span></header>{finance.transactions.length ? <ul>{finance.transactions.map(transaction => <li key={transaction.id}><div><strong>{transaction.libelle}</strong><small>{new Intl.DateTimeFormat('fr-CM', { dateStyle: 'medium' }).format(new Date(transaction.creeLe))}</small>{transaction.ecritures.map((entry, index) => <small key={`${transaction.id}-${entry.compte}-${index}`}>{entry.compte.replaceAll('_', ' ')} · {entry.sens === 'credit' ? '+' : '−'}{money(entry.montantFcfa)}</small>)}</div><b>{transaction.type.replaceAll('_', ' ')}</b></li>)}</ul> : <p className={styles.blank}>Aucune écriture vendeur disponible.</p>}</section>
    <section className={styles.featureList}><header><h2>Commandes et paiements</h2><span>{listing.total} commande(s) · {listing.elements.length} affichée(s)</span></header>
      {listing.elements.length ? <ul>{listing.elements.map(item => <li key={item.id}><div><strong>{item.reference}</strong><small>{new Intl.DateTimeFormat('fr-CM', { dateStyle: 'medium' }).format(new Date(item.creeLe))} · Paiement {item.commande.statutPaiement.replaceAll('_', ' ')}</small><small>Net vendeur prévu : {money(item.netVendeurPrevu)}{item.commande.payeLe ? ` · Payé le ${new Intl.DateTimeFormat('fr-CM').format(new Date(item.commande.payeLe))}` : ''}</small>{item.transactionsFinancieres.flatMap(transaction => transaction.ecritures.map(entry => <small key={`${transaction.id}-${entry.sens}`}>{transaction.libelle} · {entry.sens === 'credit' ? '+' : '−'}{money(entry.montantFcfa)}</small>))}</div><b data-status={item.commande.statutPaiement}>{item.commande.statutPaiement.replaceAll('_', ' ')}</b></li>)}</ul> : <p className={styles.blank}>Aucune commande à rapprocher pour le moment.</p>}
    </section>
  </div>
}

const AUTEURS_LITIGE: Record<string, string> = { client: 'Client', vendeur: 'Votre boutique', equipe: 'KatiMarket' }
const RESPONSABLES_RETOUR = [
  ['vendeur', 'La boutique (produit non conforme, erreur de préparation)'],
  ['agent_livraison', 'La livraison (colis abîmé pendant le transport)'],
  ['indetermine', 'À déterminer par KatiMarket'],
] as const

type FenetreLitige =
  | { type: 'reponse'; dispute: ShopDispute }
  | { type: 'autorise' | 'refuse' | 'reception' | 'contestation'; dispute: ShopDispute; retour: NonNullable<ShopDispute['retour']> }
  | { type: 'pieces'; dispute: ShopDispute; messageId: string; verification: VerificationPieces }
  | null

function DisputesPanel({ disputes, onRefresh }: { disputes: ShopDispute[]; onRefresh: () => Promise<void> }) {
  const [fenetre, setFenetre] = useState<FenetreLitige>(null)
  const [message, setMessage] = useState('')

  function ouvrir(prochaine: FenetreLitige) { setMessage(''); setFenetre(prochaine) }

  /** Une erreur remonte a la fenetre, qui l'affiche en gardant la saisie. */
  async function enregistrer(appel: () => Promise<unknown>, succes: string) {
    await appel()
    setFenetre(null)
    setMessage(succes)
    await onRefresh()
  }

  function valider(donnees: FormData): Promise<void> {
    if (!fenetre) return Promise.resolve()
    const motif = String(donnees.get('motif') ?? '').trim()
    switch (fenetre.type) {
      case 'reponse':
        return enregistrer(() => api(`/marketplace/demandes-client/${fenetre.dispute.id}/messages`, { methode: 'POST', corps: { contenu: String(donnees.get('contenu') ?? '').trim() } }), 'Réponse envoyée au client.')
      case 'autorise':
        return enregistrer(() => api(`/marketplace/demandes-client/retours/${fenetre.retour.id}/decision`, { methode: 'POST', corps: { decision: 'autorise', motif, responsable: String(donnees.get('responsable') ?? 'vendeur'), fraisRetourFcfa: 0 } }), 'Retour autorisé. Le client est prévenu et peut expédier le colis.')
      case 'refuse':
        return enregistrer(() => api(`/marketplace/demandes-client/retours/${fenetre.retour.id}/decision`, { methode: 'POST', corps: { decision: 'refuse', motif, responsable: 'client', fraisRetourFcfa: 0 } }), 'Retour refusé. Le client peut contester auprès de KatiMarket.')
      case 'reception':
        return enregistrer(() => api(`/marketplace/demandes-client/retours/${fenetre.retour.id}/reception`, { methode: 'POST' }), 'Réception enregistrée. KatiMarket peut procéder au remboursement.')
      case 'contestation':
        return enregistrer(() => api(`/marketplace/demandes-client/retours/${fenetre.retour.id}/contestation`, { methode: 'POST', corps: { motif } }), 'Contestation transmise à KatiMarket pour arbitrage.')
      case 'pieces':
        return envoyerPieces(fenetre.dispute, fenetre.messageId, fenetre.verification.acceptees)
    }
  }

  async function envoyerPieces(dispute: ShopDispute, messageId: string, fichiers: File[]) {
    if (!fichiers.length) throw new Error('Aucun fichier valide à joindre.')
    let envoyes = 0
    try {
      for (const fichier of fichiers) {
        const corps = new FormData(); corps.append('fichier', fichier)
        await api(`/marketplace/demandes-client/${dispute.id}/messages/${messageId}/pieces`, { methode: 'POST', corps })
        envoyes += 1
      }
    } catch (cause) {
      if (envoyes) await onRefresh()
      const raison = errorText(cause)
      throw new Error(envoyes ? `${envoyes} fichier(s) joint(s), puis échec : ${raison}` : raison)
    }
    setFenetre(null)
    setMessage(`${envoyes} justificatif(s) ajouté(s) au dossier.`)
    await onRefresh()
  }

  function choisirPieces(dispute: ShopDispute, fichiers: FileList | null) {
    if (!fichiers?.length) return
    const propre = dispute.messages.findLast((item) => item.auteurType === 'vendeur')
    if (!propre) { setMessage('Répondez d’abord au client : un justificatif accompagne toujours votre message.'); return }
    ouvrir({ type: 'pieces', dispute, messageId: propre.id, verification: verifierPieces(Array.from(fichiers)) })
  }

  const decision = fenetre?.type === 'autorise' || fenetre?.type === 'refuse' ? fenetre : null

  return <div className={styles.detailStack}><section className={styles.detailIntro}><span>SERVICE APRÈS-VENTE</span><h2>Traiter chaque dossier jusqu’à sa résolution</h2><p>Répondez au client, motivez chaque décision et confirmez seulement les colis physiquement reçus. KatiMarket arbitre les contestations et exécute le remboursement.</p></section>
    <p className={message ? styles.feedback : styles.srOnly} role="status">{message}</p>
    <section className={styles.featureList}><header><h2>Dossiers de la boutique</h2><span>{disputes.length} dossier(s)</span></header>{disputes.length ? <ul>{disputes.map(dispute => <li key={dispute.id} className={styles.disputeRow}><div>
      <strong>{dispute.reference} · {dispute.objet}</strong>
      <small>Commande {dispute.commande.reference} · mis à jour le {new Intl.DateTimeFormat('fr-CM', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(dispute.modifieLe))}</small>
      <p>Statut : {dispute.statut.replaceAll('_', ' ')}{dispute.retour ? ` · retour ${dispute.retour.statut.replaceAll('_', ' ')}` : ''}</p>
      {dispute.retour?.motifClient ? <em>Motif du client : {dispute.retour.motifClient}</em> : null}
      {dispute.retour?.referenceRetour ? <small>Colis retour : {dispute.retour.referenceRetour}</small> : null}
      <ol aria-label={`Échanges du dossier ${dispute.reference}`}>{dispute.messages.map(item => <li key={item.id}><blockquote><b>{AUTEURS_LITIGE[item.auteurType] ?? 'Intervenant'}</b> · <time dateTime={item.creeLe}>{new Intl.DateTimeFormat('fr-CM', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.creeLe))}</time><br />{item.contenu}{item.pieces.map(piece => <button key={piece.id} type="button" onClick={() => void telechargerApi(`/marketplace/demandes-client/${dispute.id}/pieces/${piece.id}`, piece.nomCapture)}>{piece.nomCapture}</button>)}</blockquote></li>)}</ol>
      <div className={styles.disputeActions}>
        {dispute.capacites.repondre ? <button onClick={() => ouvrir({ type: 'reponse', dispute })}>Répondre</button> : null}
        {dispute.capacites.decider && dispute.retour ? <><button onClick={() => ouvrir({ type: 'autorise', dispute, retour: dispute.retour! })}>Autoriser le retour</button><button onClick={() => ouvrir({ type: 'refuse', dispute, retour: dispute.retour! })}>Refuser le retour</button></> : null}
        {dispute.capacites.recevoir && dispute.retour ? <button onClick={() => ouvrir({ type: 'reception', dispute, retour: dispute.retour! })}>Confirmer la réception</button> : null}
        {dispute.capacites.contester && dispute.retour ? <button onClick={() => ouvrir({ type: 'contestation', dispute, retour: dispute.retour! })}>Contester</button> : null}
        <label>Ajouter une preuve<input className={styles.srOnly} type="file" multiple accept={TYPES_PIECES.join(',')} onChange={event => { choisirPieces(dispute, event.currentTarget.files); event.currentTarget.value = '' }} /></label>
      </div></div><b data-status={dispute.statut}>{dispute.statut.replaceAll('_', ' ')}</b></li>)}</ul> : <p className={styles.blank}>Aucun litige ouvert pour cette boutique.</p>}</section>

    <FenetreAction ouverte={fenetre?.type === 'reponse'} titre="Répondre au client" libelleValider="Envoyer la réponse" onFermer={() => setFenetre(null)} onValider={valider}>
      <ChampTexte nom="contenu" libelle="Votre réponse" aide="Le client la reçoit par courriel et la lit dans le suivi de sa commande." multiligne required minLength={2} maxLength={5000} />
    </FenetreAction>

    <FenetreAction
      ouverte={Boolean(decision)}
      titre={decision?.type === 'autorise' ? 'Autoriser le retour' : 'Refuser le retour'}
      description={decision?.type === 'autorise' ? 'Le client pourra expédier le colis. Le remboursement suivra votre confirmation de réception.' : 'Le client sera prévenu et pourra contester votre refus auprès de KatiMarket.'}
      libelleValider={decision?.type === 'autorise' ? 'Autoriser' : 'Refuser'}
      irreversible="Je confirme cette décision : elle ne pourra plus être modifiée depuis cet espace, seulement contestée."
      onFermer={() => setFenetre(null)}
      onValider={valider}
    >
      {decision?.type === 'autorise' ? <fieldset className="grid gap-2"><legend className="text-small font-semibold">Origine du problème</legend>{RESPONSABLES_RETOUR.map(([valeur, texte], index) => <label key={valeur} className="flex min-h-11 items-center gap-3 rounded-control border border-rule px-3 text-small"><input type="radio" name="responsable" value={valeur} defaultChecked={index === 0} required className="size-5" />{texte}</label>)}</fieldset> : null}
      <ChampTexte nom="motif" libelle="Motif communiqué au client" aide="Il figure au dossier et sera lu en cas d’arbitrage." multiligne required minLength={5} maxLength={1000} />
    </FenetreAction>

    <FenetreAction
      ouverte={fenetre?.type === 'reception'}
      titre="Confirmer la réception du colis retour"
      description={fenetre?.type === 'reception' && fenetre.retour.referenceRetour ? `Colis ${fenetre.retour.referenceRetour}.` : undefined}
      libelleValider="Confirmer la réception"
      irreversible="J’ai le colis retour physiquement en main. Cette confirmation déclenche le remboursement du client et ne peut pas être annulée."
      onFermer={() => setFenetre(null)}
      onValider={valider}
    />

    <FenetreAction
      ouverte={fenetre?.type === 'contestation'}
      titre="Contester l’autorisation du retour"
      description="KatiMarket examine les échanges et les preuves, puis rend une décision qui s’impose aux deux parties."
      libelleValider="Envoyer la contestation"
      irreversible="Je comprends qu’une seule contestation est possible sur ce retour."
      onFermer={() => setFenetre(null)}
      onValider={valider}
    >
      <ChampTexte nom="motif" libelle="Pourquoi contestez-vous ?" aide="10 caractères minimum." multiligne required minLength={10} maxLength={1000} />
    </FenetreAction>

    <FenetreAction
      ouverte={fenetre?.type === 'pieces'}
      titre="Ajouter des justificatifs"
      description="Vérifiez les fichiers : une fois ajoutés, ils restent au dossier et ne peuvent pas être retirés."
      libelleValider={fenetre?.type === 'pieces' ? `Ajouter ${fenetre.verification.acceptees.length} fichier(s)` : 'Ajouter'}
      onFermer={() => setFenetre(null)}
      onValider={valider}
    >
      {fenetre?.type === 'pieces' ? <ApercuPieces verification={fenetre.verification} /> : null}
    </FenetreAction>
  </div>
}

function ReviewsPanel({ listing, onRefresh }: { listing: Listing<ShopReview>; onRefresh: () => Promise<void> }) {
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [pending, setPending] = useState('')
  const [message, setMessage] = useState('')
  async function reply(event: FormEvent, id: string) {
    event.preventDefault(); setPending(id); setMessage('')
    try { await api(`/marketplace/reputation/avis/${id}/reponse`, { methode: 'POST', corps: { contenu: drafts[id]?.trim() } }); setDrafts({ ...drafts, [id]: '' }); await onRefresh(); setMessage('Votre réponse est publiée.') }
    catch (cause) { setMessage(errorText(cause)) } finally { setPending('') }
  }
  return <div className={styles.detailStack}><section className={styles.detailIntro}><span>PAROLE DES CLIENTS</span><h2>Chaque retour compte</h2><p>Répondez publiquement aux avis publiés. Les avis signalés ou masqués restent visibles ici pour le suivi, sans réponse publique.</p></section><section className={styles.featureList}><header><h2>Avis reçus</h2><span>{listing.total} au total</span></header>{message ? <p className={styles.feedback} role="status">{message}</p> : null}{listing.elements.length ? <ul>{listing.elements.map(review => <li key={review.id} className={styles.reviewItem}><div><strong><span className={styles.reviewStars} aria-label={`${review.note} étoiles sur 5`}>{'★'.repeat(review.note)}{'☆'.repeat(5 - review.note)}</span> · {review.ligne.produitNomCapture}</strong><small>Commande {review.ligne.sousCommande.reference} · {review.dimension} · {new Intl.DateTimeFormat('fr-CM').format(new Date(review.creeLe))}</small><p>{review.commentaire || 'Note sans commentaire.'}</p>{review.reponse ? <blockquote><b>Votre réponse</b><br />{review.reponse.contenu}</blockquote> : review.statut === 'publie' ? <form className={styles.replyForm} onSubmit={event => void reply(event, review.id)}><label htmlFor={`reply-${review.id}`}>Répondre à cet avis</label><textarea id={`reply-${review.id}`} required minLength={2} maxLength={2000} rows={2} value={drafts[review.id] ?? ''} onChange={event => setDrafts({ ...drafts, [review.id]: event.target.value })} placeholder="Merci pour votre retour…" /><button disabled={pending === review.id}>{pending === review.id ? 'Publication…' : 'Publier la réponse'}</button></form> : null}</div><b data-status={review.statut}>{review.statut}</b></li>)}</ul> : <p className={styles.blank}>Pas encore d’avis sur vos ventes.</p>}</section></div>
}

function CustomersPanel({ customers }: { customers: ShopCustomer[] }) {
  return <div className={styles.detailStack}><section className={styles.detailIntro}><span>RELATION CLIENT</span><h2>Les personnes qui ont commandé chez vous</h2><p>Les 30 clients les plus récents. Seuls le nom renseigné et l’historique de commande agrégé sont affichés ; les coordonnées personnelles restent protégées.</p></section><section className={styles.featureList}><header><h2>Clients récents</h2><span>{customers.length} affiché(s)</span></header>{customers.length ? <ul>{customers.map((customer, index) => <li key={customer.id}><div><strong>{customer.nom || `Client n°${index + 1}`}</strong><small>{customer.sansCompte ? 'Commande sans compte' : 'Compte client'} · {customer.commandes} commande{customer.commandes > 1 ? 's' : ''}</small></div><small>{customer.derniereCommandeLe ? new Intl.DateTimeFormat('fr-CM', { dateStyle: 'medium' }).format(new Date(customer.derniereCommandeLe)) : '—'}</small></li>)}</ul> : <p className={styles.blank}>Vos clients apparaîtront ici après leur première commande.</p>}</section></div>
}

function SettingsPanel({ shop, onRefresh }: { shop: ShopSpace; onRefresh: () => Promise<void> }) {
  const [name, setName] = useState(shop.nom)
  const [description, setDescription] = useState(shop.description ?? '')
  const [cities, setCities] = useState(shop.villesLivraison.join(', '))
  const [city, setCity] = useState(shop.ville ?? shop.villesLivraison[0] ?? '')
  const [modes, setModes] = useState(shop.modesLivraison)
  const [adresseRetrait, setAdresseRetrait] = useState(shop.adresseRetrait ?? '')
  const [telephone, setTelephone] = useState(shop.telephone ?? '')
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  async function save(event: FormEvent) {
    event.preventDefault(); setPending(true); setMessage('')
    try { await api(`/vendeurs/mes-boutiques/${shop.id}`, { methode: 'PATCH', corps: { nom: name.trim(), description: description.trim() || undefined, modesLivraison: MODES_LIVRAISON.filter(mode => modes.includes(mode)), villesLivraison: cities.split(',').map(city => city.trim()).filter(Boolean), ville: city.trim(), telephone: telephone.trim(), ...(modes.includes('retrait') || adresseRetrait.trim() ? { adresseRetrait: adresseRetrait.trim() } : {}) } }); await onRefresh(); setMessage('Modifications enregistrées.') }
    catch (cause) { setMessage(errorText(cause)) } finally { setPending(false) }
  }
  return <div className={styles.detailStack}><section className={styles.detailIntro}><span>VOTRE VITRINE</span><h2>Les informations pratiques de la boutique</h2><p>Ces renseignements aident les clients à vous trouver et à connaître vos zones de livraison. Le statut, le lien public et la commission sont gérés par KatiMarket.</p></section><section className={styles.settingsCard}><form onSubmit={event => void save(event)}><label>Nom affiché<input required minLength={2} maxLength={120} value={name} onChange={event => setName(event.target.value)} /></label><label>Présentation<textarea rows={5} maxLength={1000} value={description} onChange={event => setDescription(event.target.value)} placeholder="Parlez de votre savoir-faire, de vos produits…" /></label><label>Ville de la boutique <small>Affichée aux clients sur vos fiches produit, à la place du nom de la boutique.</small><input required minLength={2} maxLength={60} list="villes-boutique" value={city} onChange={event => setCity(event.target.value)} placeholder="Douala" /><datalist id="villes-boutique">{VILLES_CAMEROUN.map(ville => <option key={ville} value={ville} />)}</datalist></label><label>Téléphone de la boutique <small>Affiché à tous sur la page de votre boutique. Laissez vide pour ne pas en afficher.</small><input type="tel" inputMode="tel" maxLength={20} pattern="\+?[0-9 .\-]{8,20}" value={telephone} onChange={event => setTelephone(event.target.value)} placeholder="Ex. 6 99 00 00 00" /></label><fieldset><legend>Remise des commandes</legend>{(['vendeur', 'retrait', 'katihub', 'agence'] as const).map(mode => <label key={mode}><input type="checkbox" checked={modes.includes(mode)} onChange={event => setModes(event.target.checked ? [...modes, mode] : modes.filter(item => item !== mode))} /> {CHOIX_VENDEUR[mode]}</label>)}</fieldset>{modes.includes('retrait') ? <label>Adresse de retrait <small>Où vos clients viennent chercher leurs commandes ; elle leur est envoyée avec leur code de retrait.</small><input required minLength={5} maxLength={240} value={adresseRetrait} onChange={event => setAdresseRetrait(event.target.value)} placeholder="Ex. Akwa, rue Joss, face à la station Total" /></label> : null}<label>Villes desservies <small>Séparez les villes par une virgule.</small><input required value={cities} onChange={event => setCities(event.target.value)} placeholder="Douala, Yaoundé" /></label><div className={styles.settingsMeta}><span>Adresse publique : /boutiques/{shop.slug}</span><span>Statut : {STATUS_LABELS[shop.statut] ?? shop.statut}</span></div>{message ? <p className={styles.feedback} role="status">{message}</p> : null}<button type="submit" disabled={pending || modes.length === 0}>{pending ? 'Enregistrement…' : 'Enregistrer les modifications'}</button></form></section><VisuelsBoutique shopId={shop.id} visuels={shop} onRefresh={onRefresh} /></div>
}

const MEMBER_ROLES: Record<string, string> = {
  proprietaire: 'Propriétaire', gestionnaire: 'Gestionnaire', magasinier: 'Magasinier',
  catalogue: 'Ancien rôle catalogue', support: 'Ancien rôle support',
  commandes: 'Ancien rôle commandes', finance: 'Ancien rôle finance', livraison: 'Ancien rôle livraison',
}

function MembersPanel({ shopId, members, canManage, onRefresh }: {
  shopId: string; members: ShopMember[]; canManage: boolean; onRefresh: () => Promise<void>
}) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'gestionnaire' | 'magasinier'>('magasinier')
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [showRevoked, setShowRevoked] = useState(false)
  const visibleMembers = members.filter(member => member.actif || showRevoked)
  const revokedCount = members.length - members.filter(member => member.actif).length

  async function invite(event: FormEvent) {
    event.preventDefault()
    setMessage('')
    if (password && password.length < 8) {
      setMessage('Le mot de passe doit contenir au moins 8 caractères.')
      return
    }
    if (password !== passwordConfirmation) {
      setMessage('Les deux mots de passe ne correspondent pas.')
      return
    }
    setPending(true)
    try {
      const result = await api<{ courrielEnvoye: boolean; motDePasseDefini?: boolean }>(`/vendeurs/mes-boutiques/${shopId}/membres`, {
        methode: 'POST',
        corps: {
          nom: name.trim(),
          courriel: email.trim().toLowerCase(),
          role,
          ...(password ? { motDePasse: password } : {}),
        },
      })
      setName('')
      setEmail('')
      setPassword('')
      setPasswordConfirmation('')
      await onRefresh()
      if (password) {
        setMessage(result.motDePasseDefini
          ? 'Compte créé. Cette personne peut se connecter immédiatement avec le mot de passe défini.'
          : 'Le membre a été ajouté, mais son mot de passe n’a pas pu être défini. Utilisez « Mot de passe » dans la liste pour réessayer.')
      } else {
        setMessage(result.courrielEnvoye
          ? 'Invitation enregistrée et envoyée par e-mail.'
          : 'Accès préparé, mais aucun e-mail n’a été envoyé. Définissez son mot de passe depuis la liste des membres.')
      }
    } catch (cause) { setMessage(errorText(cause)) } finally { setPending(false) }
  }

  return <div className={styles.detailStack}><section className={styles.detailIntro}><span>VOTRE ÉQUIPE</span><h2>Chacun sa place dans la boutique</h2><p>Le gestionnaire suit l’activité et consulte les paiements, sans pouvoir demander de retrait. Le magasinier s’occupe du catalogue et des échanges avec les clients. Seul le propriétaire attribue les accès.</p></section>
    {canManage ? <section className={styles.settingsCard}>
      <h3>Ajouter une personne</h3>
      <p className={styles.memberHint}>Définissez directement son mot de passe pour lui donner accès sans e-mail. Si vous laissez les deux champs vides, KatiMarket enverra l’invitation habituelle.</p>
      <form className={styles.memberInvite} onSubmit={event => void invite(event)}>
        <label>Nom complet<input required minLength={2} maxLength={80} autoComplete="name" value={name} onChange={event => setName(event.target.value)} placeholder="Ex. Marie Nguema" /></label>
        <label>Adresse e-mail<input required type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="marie@exemple.cm" /></label>
        <label>Rôle<select value={role} onChange={event => setRole(event.target.value as 'gestionnaire' | 'magasinier')}><option value="magasinier">Magasinier · produits et avis</option><option value="gestionnaire">Gestionnaire · gestion courante</option></select></label>
        <label>Mot de passe <small>Facultatif · 8 caractères minimum</small><input type={showPassword ? 'text' : 'password'} minLength={8} maxLength={200} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} /></label>
        <label>Confirmer le mot de passe<input type={showPassword ? 'text' : 'password'} minLength={8} maxLength={200} required={Boolean(password)} autoComplete="new-password" value={passwordConfirmation} onChange={event => setPasswordConfirmation(event.target.value)} /></label>
        <label className={styles.passwordVisibility}><input type="checkbox" checked={showPassword} onChange={event => setShowPassword(event.target.checked)} /> Afficher les mots de passe</label>
        <button disabled={pending}>{pending ? 'Création en cours…' : password ? 'Créer le compte' : 'Envoyer l’invitation'}</button>
      </form>
      {message ? <p className={styles.feedback} role="status">{message}</p> : null}
    </section> : null}
    <section className={styles.featureList}><header><h2>Membres de la boutique</h2><span>{members.filter(member => member.actif).length} actif(s)</span></header>{visibleMembers.length ? <ul>{visibleMembers.map(member => <MemberRow key={member.id} shopId={shopId} member={member} canManage={canManage} onRefresh={onRefresh} />)}</ul> : <p className={styles.blank}>Aucun membre pour le moment.</p>}{revokedCount ? <button className={styles.revokedToggle} onClick={() => setShowRevoked(value => !value)}>{showRevoked ? 'Masquer les accès révoqués' : `Voir les accès révoqués (${revokedCount})`}</button> : null}</section>
  </div>
}

function MemberRow({ shopId, member, canManage, onRefresh }: {
  shopId: string; member: ShopMember; canManage: boolean; onRefresh: () => Promise<void>
}) {
  const currentRole = member.roles.includes('proprietaire') ? 'proprietaire' : member.roles.includes('gestionnaire') ? 'gestionnaire' : member.roles.includes('magasinier') ? 'magasinier' : member.roles[0] ?? ''
  const [role, setRole] = useState(currentRole === 'gestionnaire' ? 'gestionnaire' : 'magasinier')
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const isOwner = member.roles.includes('proprietaire')
  async function changeRole() {
    setPending(true); setMessage('')
    try { await api(`/vendeurs/mes-boutiques/${shopId}/membres/${member.id}`, { methode: 'PATCH', corps: { role } }); await onRefresh(); setMessage('Rôle mis à jour.') }
    catch (cause) { setMessage(errorText(cause)) } finally { setPending(false) }
  }
  async function toggleAccess() {
    if (member.actif && !window.confirm(`Retirer l’accès de ${member.nom} à cette boutique ?`)) return
    setPending(true); setMessage('')
    try {
      await api(`/vendeurs/mes-boutiques/${shopId}/membres/${member.id}${member.actif ? '' : '/reactivation'}`, { methode: member.actif ? 'DELETE' : 'POST' })
      await onRefresh()
    } catch (cause) { setMessage(errorText(cause)) } finally { setPending(false) }
  }
  async function changePassword(event: FormEvent) {
    event.preventDefault()
    setMessage('')
    if (password.length < 8) {
      setMessage('Le mot de passe doit contenir au moins 8 caractères.')
      return
    }
    if (password !== passwordConfirmation) {
      setMessage('Les deux mots de passe ne correspondent pas.')
      return
    }
    setPending(true)
    try {
      await api(`/vendeurs/mes-boutiques/${shopId}/membres/${member.id}/mot-de-passe`, {
        methode: 'PUT',
        corps: { motDePasse: password },
      })
      setPassword('')
      setPasswordConfirmation('')
      setPasswordOpen(false)
      setMessage('Mot de passe modifié. Le membre peut l’utiliser dès maintenant.')
    } catch (cause) { setMessage(errorText(cause)) } finally { setPending(false) }
  }
  return <li className={styles.memberRow}><div><strong>{member.nom}</strong><small>{member.courriel}</small><small>{member.premiereConnexionLe ? `Première connexion le ${new Intl.DateTimeFormat('fr-CM').format(new Date(member.premiereConnexionLe))}` : 'En attente de première connexion'}</small>{message ? <small role="status">{message}</small> : null}</div><div className={styles.memberControls}><b data-status={member.actif ? 'active' : 'suspendue'}>{member.actif ? MEMBER_ROLES[currentRole] ?? currentRole : 'Accès révoqué'}</b>{canManage && !isOwner ? <><div className={styles.memberActions}>{member.actif ? <><label><span className={styles.srOnly}>Rôle de {member.nom}</span><select aria-label={`Rôle de ${member.nom}`} value={role} onChange={event => setRole(event.target.value)}><option value="magasinier">Magasinier</option><option value="gestionnaire">Gestionnaire</option></select></label><button disabled={pending || role === currentRole} onClick={() => void changeRole()}>Enregistrer</button><button disabled={pending} aria-expanded={passwordOpen} onClick={() => setPasswordOpen(value => !value)}>Mot de passe</button></> : null}<button className={styles.memberRevoke} disabled={pending} onClick={() => void toggleAccess()}>{member.actif ? 'Révoquer' : 'Réactiver'}</button></div>{member.actif && passwordOpen ? <form className={styles.memberPasswordForm} onSubmit={event => void changePassword(event)}><label>Nouveau mot de passe<input required type={showPassword ? 'text' : 'password'} minLength={8} maxLength={200} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} /></label><label>Confirmer<input required type={showPassword ? 'text' : 'password'} minLength={8} maxLength={200} autoComplete="new-password" value={passwordConfirmation} onChange={event => setPasswordConfirmation(event.target.value)} /></label><label className={styles.passwordVisibility}><input type="checkbox" checked={showPassword} onChange={event => setShowPassword(event.target.checked)} /> Afficher</label><button disabled={pending}>{pending ? 'Enregistrement…' : 'Enregistrer le mot de passe'}</button></form> : null}</> : null}</div></li>
}

type EtatPiece = 'valide' | 'en_attente' | 'refuse' | 'expire' | 'manquant'
type ExigencePiece = { type: string; libelle: string; aide: string; obligatoire: boolean; multiple: boolean; etat: EtatPiece; motif: string | null; nombre: number }
type ExigencesDossier = { pieces: ExigencePiece[]; manquantes: number; photosMax: number }

const ALERTE_PIECE: Partial<Record<EtatPiece, string>> = {
  manquant: 'Pièce obligatoire manquante',
  refuse: 'Pièce refusée, à remplacer',
  expire: 'Pièce expirée, à renouveler',
}

/**
 * LA VERIFICATION DE LA BOUTIQUE, AVEC CE QUI MANQUE EN TETE.
 *
 * Le vendeur voyait l'historique de ce qu'il avait envoye, jamais ce qu'il
 * lui restait a fournir : il l'apprenait quand l'equipe lui demandait une
 * modification. Les pieces obligatoires manquantes, refusees ou expirees
 * s'affichent maintenant en alertes, chacune avec son bouton pour la deposer.
 * La regle vient du backend (`pieces-requises.ts`, d'apres la matrice KYC),
 * la meme que lit l'equipe de verification.
 *
 * LES PHOTOS DE LA BOUTIQUE se deposent a plusieurs, images seulement, dans
 * la limite que rend le backend. Elles sont facultatives.
 */
function VerificationPanel({ shopId, documents, onRefresh }: { shopId: string; documents: SellerDocument[]; onRefresh: () => Promise<void> }) {
  const [type, setType] = useState('identite')
  const [fichiers, setFichiers] = useState<File[]>([])
  const [refus, setRefus] = useState('')
  const [expiry, setExpiry] = useState('')
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [exigences, setExigences] = useState<ExigencesDossier | null>(null)
  const [erreurExigences, setErreurExigences] = useState('')
  const [essaiExigences, setEssaiExigences] = useState(0)
  const champ = useRef<HTMLInputElement>(null)
  const formulaire = useRef<HTMLFormElement>(null)
  const verification = useMemo<VerificationPieces>(() => ({ acceptees: fichiers, refus: [] }), [fichiers])
  const piece = exigences?.pieces.find((p) => p.type === type)
  const photos = type === 'photo_boutique'
  const photosRestantes = photos && exigences && piece ? Math.max(0, exigences.photosMax - piece.nombre) : null
  const aFournir = exigences?.pieces.filter((p) => p.obligatoire && ALERTE_PIECE[p.etat]) ?? []
  const photosProposees = exigences?.pieces.find((p) => p.type === 'photo_boutique' && p.nombre === 0)

  // Relue a chaque changement de la liste : un depot ou une decision de l'equipe deplace les alertes.
  useEffect(() => {
    let actif = true
    api<ExigencesDossier>(`/vendeurs/mes-boutiques/${shopId}/documents/exigences`)
      .then((lu) => { if (actif) { setExigences(lu); setErreurExigences('') } })
      .catch((cause) => { if (actif) { setExigences(null); setErreurExigences(erreurActionnable(cause, 'Cliquez sur « Réessayer » pour connaître les documents encore nécessaires.')) } })
    return () => { actif = false }
  }, [shopId, documents, essaiExigences])

  function preparer(prochain: string) {
    setType(prochain); setFichiers([]); setRefus(''); setMessage('')
    if (champ.current) champ.current.value = ''
    formulaire.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    champ.current?.focus({ preventScroll: true })
  }

  function choisir(liste: FileList | null) {
    const tous = Array.from(liste ?? [])
    const candidats = photos ? tous.filter((f) => f.type.startsWith('image/')) : tous.slice(0, 1)
    const controle = verifierPieces(candidats)
    const plafond = photos ? Math.min(controle.acceptees.length, photosRestantes ?? controle.acceptees.length) : 1
    const refuses = [
      ...(photos && candidats.length < tous.length ? [`${tous.length - candidats.length} fichier(s) ignoré(s) : les photos doivent être des images`] : []),
      ...controle.refus.map((r) => `${r.nom} : ${r.raison}`),
      ...(controle.acceptees.length > plafond ? [`${controle.acceptees.length - plafond} photo(s) au-delà de la limite de ${exigences?.photosMax ?? ''} photos`] : []),
    ]
    setRefus(refuses.length ? `${refuses.join('. ')}.` : '')
    setFichiers(controle.acceptees.slice(0, plafond))
    setMessage('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!fichiers.length) return setMessage(photos ? 'Choisissez une ou plusieurs photos de la boutique (JPEG, PNG ou WebP).' : 'Choisissez le fichier du justificatif (PDF ou photo, 10 Mio maximum).')
    setPending(true); setMessage('')
    let envoyes = 0
    try {
      for (const [index, fichier] of fichiers.entries()) {
        const corps = new FormData()
        corps.append('fichier', fichier)
        corps.append('type', type)
        if (expiry && !photos) corps.append('expireLe', expiry)
        try {
          await api(`/vendeurs/mes-boutiques/${shopId}/documents/fichier`, { methode: 'POST', corps })
        } catch (cause) {
          throw new Error(`Le fichier « ${fichier.name} » (${index + 1} sur ${fichiers.length}) n’a pas été transmis. ${erreurActionnable(cause, 'Corrigez le fichier ou votre connexion, puis réessayez.')}`)
        }
        envoyes += 1
      }
      setFichiers([]); setExpiry(''); if (champ.current) champ.current.value = ''
      setMessage(photos ? `${envoyes} photo(s) transmise(s) à KatiMarket.` : 'Justificatif transmis à KatiMarket pour vérification.')
    } catch (cause) {
      setMessage(envoyes ? `${envoyes} fichier(s) transmis, puis : ${errorText(cause)}` : errorText(cause))
    } finally {
      setPending(false)
      await onRefresh()
    }
  }

  async function telecharger(document: SellerDocument) {
    try { await telechargerApi(`/vendeurs/mes-boutiques/${shopId}/documents/${document.id}/fichier`, document.nomFichier ?? `justificatif-${document.id}`) }
    catch (cause) { setMessage(errorText(cause)) }
  }

  const libelle = (cle: string) => exigences?.pieces.find((p) => p.type === cle)?.libelle ?? DOCUMENT_LABELS[cle] ?? cle
  const options = exigences?.pieces.map((p) => ({ value: p.type, label: `${p.libelle} — ${p.obligatoire ? 'obligatoire' : 'facultatif'}` }))
    ?? Object.entries(DOCUMENT_LABELS).map(([value, label]) => ({ value, label }))

  return <>
    {erreurExigences ? <section className={styles.alertesDossier} role="alert"><div className={styles.alertePiece} data-etat="refuse"><span aria-hidden="true">!</span><div><strong>Liste des documents indisponible</strong><small>{erreurExigences}</small></div><button type="button" onClick={() => setEssaiExigences((valeur) => valeur + 1)}>Réessayer</button></div></section> : null}
    {exigences ? <section className={styles.alertesDossier} aria-label="État du dossier" data-testid="alertes-dossier">
      {aFournir.length ? aFournir.map((p) => <div key={p.type} className={styles.alertePiece} data-etat={p.etat} role="alert">
        <span aria-hidden="true">!</span>
        <div><strong>{ALERTE_PIECE[p.etat]} : {p.libelle}</strong><small>{p.etat === 'refuse' && p.motif ? `Motif : ${p.motif}. ` : ''}{p.aide}</small></div>
        <button type="button" onClick={() => preparer(p.type)}>Ajouter cette pièce</button>
      </div>) : <div className={styles.alertePiece} data-etat="complet" role="status">
        <span aria-hidden="true">✓</span>
        <div><strong>Toutes les pièces obligatoires sont transmises</strong><small>L’équipe KatiMarket les vérifie ; vous serez prévenu de sa décision.</small></div>
      </div>}
      {photosProposees ? <div className={styles.alertePiece} data-etat="suggestion">
        <span aria-hidden="true">+</span>
        <div><strong>Facultatif : {photosProposees.libelle}</strong><small>{photosProposees.aide}</small></div>
        <button type="button" onClick={() => preparer('photo_boutique')}>Ajouter des photos</button>
      </div> : null}
    </section> : null}
    <div className={styles.featureGrid}><section className={styles.featureList}><header><h2>Historique des justificatifs</h2><span>{documents.length} document(s)</span></header>{documents.length ? <ul>{documents.map((document) => <li key={document.id}><div><strong>{libelle(document.type)}</strong><small>Soumis le {new Intl.DateTimeFormat('fr-FR').format(new Date(document.creeLe))}{document.expireLe ? ` · expire le ${new Intl.DateTimeFormat('fr-FR').format(new Date(document.expireLe))}` : ''}</small>{document.nomFichier ? <small>{document.nomFichier}{document.tailleOctets ? ` · ${taillePiece(document.tailleOctets)}` : ''} · <button type="button" className={styles.lienAction} onClick={() => void telecharger(document)}>Télécharger</button></small> : null}{document.motifDecision ? <em>{document.motifDecision}</em> : null}</div><b data-status={document.statut}>{STATUS_LABELS[document.statut] ?? document.statut}</b></li>)}</ul> : <p className={styles.blank}>Aucun document n’a encore été transmis.</p>}</section><section className={styles.actionPanel}><h2>{photos ? 'Ajouter des photos de la boutique' : 'Ajouter un justificatif'}</h2><p>{photos ? `Images JPEG, PNG ou WebP, 10 Mio maximum chacune${photosRestantes !== null ? `, ${photosRestantes} photo(s) encore possible(s)` : ''}. Elles sont conservées chiffrées ; seule l’équipe de vérification KatiMarket y a accès.` : 'Déposez un PDF ou une photo lisible (JPEG, PNG, WebP), 10 Mio maximum. Le fichier est analysé par un antivirus puis conservé chiffré ; seule l’équipe de vérification KatiMarket y a accès.'}</p><form ref={formulaire} onSubmit={submit}><label>Type de document<select value={type} onChange={(e) => preparer(e.target.value)} data-testid="type-piece">{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>{piece ? <p className={styles.hint}>{piece.aide}</p> : null}<label>{photos ? 'Photos' : 'Fichier'}<input ref={champ} type="file" required multiple={photos} accept={photos ? 'image/jpeg,image/png,image/webp' : TYPES_PIECES.join(',')} onChange={(e) => choisir(e.currentTarget.files)} disabled={photos && photosRestantes === 0} /></label>{refus ? <p className={styles.feedback} role="alert">{refus}</p> : null}{fichiers.length ? <ApercuPieces verification={verification} /> : null}{photos ? null : <label>Date d’expiration, si applicable<input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></label>}{message ? <p className={styles.feedback} role="status">{message}</p> : null}<button disabled={pending || !fichiers.length}>{pending ? 'Envoi sécurisé…' : photos ? `Transmettre ${fichiers.length > 1 ? `les ${fichiers.length} photos` : 'la photo'}` : 'Transmettre le justificatif'}</button></form></section></div>
  </>
}

/** Une fiche refusee ou archivee ne se modifie plus : elle ne sera pas publiee. */
const FICHE_EDITABLE = ['soumis', 'en_verification', 'actif', 'modification_demandee']

export function ProductsPanel({ shopId, products, canPublish, onRefresh }: { shopId: string; products: ProductProposal[]; canPublish: boolean; onRefresh: () => Promise<void> }) {
  const [values, setValues] = useState({ nom: '', marque: '', categorie: '', sousCategorie: '', description: '', descriptionCourte: '', ficheTechnique: '' })
  const [pdf, setPdf] = useState<File | null>(null)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [fiche, setFiche] = useState<string | null>(null)
  const { categories, erreur: erreurCategories } = useCategoriesMarketplace()
  const racine = categories?.find(categorie => categorie.id === values.categorie)
  const sousCategorie = racine?.sousCategories.find(sous => sous.id === values.sousCategorie)
  const garantie = sousCategorie?.garantie ?? (racine && !racine.sousCategories.length ? racine.garantie : null)
  const categorieId = racine ? (racine.sousCategories.length ? sousCategorie?.id : racine.id) : undefined

  async function submit(event: FormEvent) {
    event.preventDefault(); setMessage('')
    if (!categorieId) return setMessage(racine ? 'Choisissez la sous-catégorie du produit.' : 'Choisissez la catégorie du produit.')
    setPending(true)
    try {
      const produit = await api<{ id: string }>(`/marketplace/boutiques/${shopId}/propositions-produits`, { methode: 'POST', corps: { nom: values.nom, slug: slugify(values.nom), marque: values.marque || undefined, categorieId, description: values.description || undefined, descriptionCourte: values.descriptionCourte.trim() || undefined, ficheTechnique: values.ficheTechnique.trim() || undefined } })
      // Le PDF suit la proposition : il est controle (vrai PDF, antivirus) et modere avec elle.
      let suite = ''
      if (pdf) {
        const corps = new FormData(); corps.append('fichier', pdf)
        try { await api(`/marketplace/boutiques/${shopId}/produits/${produit.id}/fiche-technique`, { methode: 'POST', corps }) }
        catch (cause) { suite = ` Le PDF n’a pas été accepté (${errorText(cause)}) : ajoutez-le depuis « Fiche et photos ».` }
      }
      setValues({ nom: '', marque: '', categorie: '', sousCategorie: '', description: '', descriptionCourte: '', ficheTechnique: '' }); setPdf(null); setMessage(`Produit envoyé à la modération.${suite}`); await onRefresh()
    } catch (cause) { setMessage(errorText(cause)) } finally { setPending(false) }
  }

  if (fiche) return <section className={styles.featureList}><EditeurFicheProduit key={fiche} boutiqueId={shopId} produitId={fiche} onFermer={() => setFiche(null)} /></section>
  return <div className={styles.featureGrid}><section className={styles.featureList}><header><h2>Vos propositions</h2><span>{products.length} produit(s)</span></header>{products.length ? <ul>{products.map((product) => <li key={product.id}><div><strong>{product.nom}</strong><small>{[product.marque, cheminCategorie(product.categorieDetail, product.categorie)].filter(Boolean).join(' · ')}{product.categorieDetail?.garantieMinimaleMois ? ` · garantie minimale ${product.categorieDetail.garantie}` : ''}</small></div><div className={styles.offerMeta}><b data-status={product.statut}>{STATUS_LABELS[product.statut] ?? product.statut}</b>{FICHE_EDITABLE.includes(product.statut) ? <button type="button" className={styles.lienAction} onClick={() => setFiche(product.id)}>Fiche et photos</button> : null}</div></li>)}</ul> : <p className={styles.blank}>Vous n’avez encore proposé aucun produit.</p>}</section><section className={styles.actionPanel}><h2>Proposer un produit</h2><p>{canPublish ? 'La proposition sera examinée avant de pouvoir recevoir une offre.' : 'Cette action sera disponible dès l’activation de votre boutique.'}</p><form onSubmit={submit}><label>Nom du produit<input required minLength={2} disabled={!canPublish} value={values.nom} onChange={(e) => setValues({ ...values, nom: e.target.value })} /></label><label>Marque<input disabled={!canPublish} value={values.marque} onChange={(e) => setValues({ ...values, marque: e.target.value })} /></label><label>Catégorie<select required disabled={!canPublish || !categories} value={values.categorie} onChange={(e) => setValues({ ...values, categorie: e.target.value, sousCategorie: '' })}><option value="">{categories ? 'Sélectionner…' : 'Chargement…'}</option>{categories?.map(categorie => <option key={categorie.id} value={categorie.id}>{categorie.nom}</option>)}</select></label>{racine?.sousCategories.length ? <label>Sous-catégorie<select required disabled={!canPublish} value={values.sousCategorie} onChange={(e) => setValues({ ...values, sousCategorie: e.target.value })}><option value="">Sélectionner…</option>{racine.sousCategories.map(sous => <option key={sous.id} value={sous.id}>{sous.nom}</option>)}</select></label> : null}{garantie ? <p className={styles.feedback} data-testid="garantie-categorie">Garantie minimale de cette catégorie : <b>{garantie.mois ? garantie.libelle : 'aucune'}</b>. Vos offres devront garantir au moins cette durée.</p> : null}{erreurCategories ? <p className={styles.feedback} role="alert">{erreurCategories}</p> : null}<p className={styles.hint}>Les catégories sont définies par KatiMarket. Si aucune ne convient, contactez l’équipe.</p><label>Description courte <small>Affichée sous le titre de la fiche, trois lignes au plus.</small><textarea rows={3} minLength={10} maxLength={300} disabled={!canPublish} value={values.descriptionCourte} onChange={(e) => setValues({ ...values, descriptionCourte: e.target.value })} placeholder="Ex. Smartphone endurant : batterie 5 000 mAh, 128 Go, double SIM." /></label><label>Description<textarea rows={5} disabled={!canPublish} value={values.description} onChange={(e) => setValues({ ...values, description: e.target.value })} /></label><label>Fiche technique <small>Une caractéristique par ligne, sous la forme « Écran : 6,5 pouces ».</small><textarea rows={6} maxLength={20000} disabled={!canPublish} value={values.ficheTechnique} onChange={(e) => setValues({ ...values, ficheTechnique: e.target.value })} placeholder={'Écran : 6,5 pouces\nBatterie : 5 000 mAh\nMémoire : 128 Go'} /></label><label>Fiche technique en PDF <small>Facultatif · PDF, 25 Mio au plus.</small><input type="file" accept="application/pdf" disabled={!canPublish} onChange={(e) => setPdf(e.target.files?.[0] ?? null)} /></label>{message ? <p className={styles.feedback}>{message}</p> : null}<button disabled={!canPublish || pending}>{pending ? 'Envoi…' : 'Envoyer à la modération'}</button></form></section></div>
}

type InventoryAction = 'ajouter' | 'retirer' | 'inventaire'

function InventoryPanel({ shopId, offers, onRefresh }: { shopId: string; offers: Offer[]; onRefresh: () => Promise<void> }) {
  const [actions, setActions] = useState<Record<string, InventoryAction>>({})
  const [quantities, setQuantities] = useState<Record<string, string>>({})
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [pending, setPending] = useState('')
  const [message, setMessage] = useState('')
  const activeOffers = offers.filter(offer => offer.statut !== 'archivee')
  const missing = activeOffers.filter(offer => !offer.stock?.quantiteRenseignee).length

  async function adjust(event: FormEvent, offer: Offer) {
    event.preventDefault()
    const action = actions[offer.id] ?? 'inventaire'
    const amount = Number(quantities[offer.id])
    const reason = reasons[offer.id]?.trim() ?? ''
    if (!Number.isInteger(amount) || amount < 0) return setMessage('Indiquez une quantité entière positive ou nulle.')
    if (reason.length < 5) return setMessage('Précisez un motif d’au moins 5 caractères.')
    const current = offer.stock?.quantite ?? 0
    const quantity = action === 'ajouter' ? current + amount : action === 'retirer' ? current - amount : amount
    if (quantity < (offer.stock?.quantiteReservee ?? 0)) return setMessage(`Impossible : ${offer.stock?.quantiteReservee ?? 0} unité(s) sont déjà réservées.`)
    setPending(offer.id); setMessage('')
    try {
      await api(`/marketplace/boutiques/${shopId}/offres/${offer.id}/stock`, { methode: 'POST', corps: { quantite: quantity, motif: reason } })
      setQuantities(previous => ({ ...previous, [offer.id]: '' }))
      setReasons(previous => ({ ...previous, [offer.id]: '' }))
      await onRefresh()
      setMessage(`${offer.produit.nom} : stock mis à jour.`)
    } catch (cause) {
      setMessage(errorText(cause))
    } finally {
      setPending('')
    }
  }

  return <section className={styles.inventoryPanel}><header><div><span>GESTION DU STOCK</span><h2>Quantités de la boutique</h2></div><b>{missing} offre(s) sans quantité</b></header><p>Le disponible correspond au stock physique moins les unités déjà réservées. « Inventaire » remplace la quantité ; « Ajouter » et « Retirer » appliquent un mouvement.</p>{message ? <p className={styles.feedback} role="status">{message}</p> : null}<div className={styles.inventoryTable}>{activeOffers.map(offer => <form key={offer.id} onSubmit={event => void adjust(event, offer)}><div className={styles.inventoryIdentity}><strong>{offer.produit.nom}{offer.libelleVariante ? ` — ${offer.libelleVariante}` : ''}</strong><small>{offer.referenceVendeur}</small></div><dl><div><dt>Physique</dt><dd>{offer.stock?.quantiteRenseignee ? offer.stock.quantite : 'Non renseigné'}</dd></div><div><dt>Réservé</dt><dd>{offer.stock?.quantiteReservee ?? 0}</dd></div><div><dt>Disponible</dt><dd>{offer.stock?.quantiteRenseignee ? Math.max(0, offer.stock.quantite - offer.stock.quantiteReservee) : '—'}</dd></div></dl><select aria-label={`Type d’ajustement de ${offer.produit.nom}`} value={actions[offer.id] ?? 'inventaire'} onChange={event => setActions(previous => ({ ...previous, [offer.id]: event.target.value as InventoryAction }))}><option value="inventaire">Inventaire</option><option value="ajouter">Ajouter</option><option value="retirer">Retirer</option></select><input aria-label={`Quantité de ${offer.produit.nom}`} required type="number" min="0" max="1000000" step="1" value={quantities[offer.id] ?? ''} onChange={event => setQuantities(previous => ({ ...previous, [offer.id]: event.target.value }))} placeholder="Quantité"/><input aria-label={`Motif pour ${offer.produit.nom}`} required minLength={5} maxLength={300} value={reasons[offer.id] ?? ''} onChange={event => setReasons(previous => ({ ...previous, [offer.id]: event.target.value }))} placeholder="Motif (réception, casse, inventaire…)"/><button disabled={pending === offer.id}>{pending === offer.id ? 'Enregistrement…' : 'Valider'}</button></form>)}</div></section>
}

function OffersPanel({ shop, products, offers, canPublish, onRefresh }: { shop: ShopSpace; products: ProductProposal[]; offers: Offer[]; canPublish: boolean; onRefresh: () => Promise<void> }) {
  const activeProducts = products.filter((product) => product.statut === 'actif')
  const [values, setValues] = useState({ produitId: '', reference: '', titre: '', description: '', prix: '', prixReference: '', quantite: '', etat: 'neuf', garantie: '0', delai: '2', minimum: '1' })
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<Retour>(null)
  const [pendingStock, setPendingStock] = useState('')
  const [stockMessage, setStockMessage] = useState('')
  const [origineVariante, setOrigineVariante] = useState<Offer | null>(null)
  const [offrePrix, setOffrePrix] = useState<Offer | null>(null)
  // La liste des plans n'est lue qu'a l'ouverture de sa section.
  const [plansOuverts, setPlansOuverts] = useState(false)

  const produitChoisi = activeProducts.find(product => product.id === values.produitId)
  const garantieMinimale = produitChoisi?.categorieDetail?.garantieMinimaleMois ?? 0

  function choisirProduit(produitId: string) {
    const minimum = activeProducts.find(product => product.id === produitId)?.categorieDetail?.garantieMinimaleMois ?? 0
    // La garantie part du minimum de la categorie ; le marchand peut promettre plus.
    setValues(actuelles => ({ ...actuelles, produitId, garantie: String(Math.max(minimum, Number(actuelles.garantie) || 0)) }))
  }

  async function submit(event: FormEvent) {
    event.preventDefault(); setMessage(null)
    if (Number(values.garantie) < garantieMinimale) return setMessage(erreur(`La garantie de cette catégorie est d’au moins ${libelleMois(garantieMinimale)}.`))
    const quantiteDemandee = values.quantite.trim()
    const quantiteInitiale = quantiteDemandee ? Number(quantiteDemandee) : undefined
    if (quantiteInitiale !== undefined && (!Number.isInteger(quantiteInitiale) || quantiteInitiale < 0 || quantiteInitiale > 1_000_000)) return setMessage(erreur('La quantité doit être comprise entre 0 et 1 000 000.'))
    setPending(true)
    try {
      await api(`/marketplace/boutiques/${shop.id}/offres`, { methode: 'POST', corps: { produitId: values.produitId, ...(values.reference.trim() ? { referenceVendeur: values.reference.trim() } : {}), titre: values.titre.trim(), description: values.description.trim() || undefined, prixFcfa: Number(values.prix), prixReferenceFcfa: values.prixReference ? Number(values.prixReference) : undefined, ...(quantiteInitiale === undefined ? {} : { quantiteInitiale }), etat: values.etat, garantieMois: Number(values.garantie), modesLivraison: shop.modesLivraison, villesLivraison: shop.villesLivraison, delaiMaxJours: Number(values.delai), quantiteMinimale: Number(values.minimum) || 1 } })
      setValues({ produitId: '', reference: '', titre: '', description: '', prix: '', prixReference: '', quantite: '', etat: 'neuf', garantie: '0', delai: '2', minimum: '1' }); setMessage(succes('Offre envoyée à la modération.')); await onRefresh()
    } catch (cause) { setMessage(erreur(errorText(cause))) } finally { setPending(false) }
  }

  /** Ni prix ni condition de vente : l'accord de la boutique s'applique sans moderation. */
  async function basculerEchelonnement(offer: Offer, accepte: boolean) {
    setPendingStock(offer.id); setStockMessage('')
    try {
      await api(`/marketplace/boutiques/${shop.id}/offres/${offer.id}/echelonnement`, { methode: 'PATCH', corps: { accepte } })
      setStockMessage(accepte ? 'Le paiement en plusieurs fois est proposé sur cette offre (si sa catégorie l’autorise).' : 'Le paiement en plusieurs fois n’est plus proposé sur cette offre. Les paiements déjà ouverts continuent.'); await onRefresh()
    } catch (cause) { setStockMessage(errorText(cause)) } finally { setPendingStock('') }
  }

  /** Le statut remplace les quantites (6 novembre 2026) : applique tout de suite, sans validation. */
  async function changerStatut(offer: Offer, statutStock: StatutStock) {
    setPendingStock(offer.id); setStockMessage('')
    try {
      await api(`/marketplace/boutiques/${shop.id}/offres/${offer.id}/statut-stock`, { methode: 'POST', corps: { statutStock } })
      setStockMessage(`${offer.produit.nom} : ${libelleStatutStock(statutStock)}.`); await onRefresh()
    } catch (cause) { setStockMessage(errorText(cause)) } finally { setPendingStock('') }
  }

  return <div className={styles.featureGrid}><section className={styles.featureList}><header><h2>Catalogue de la boutique</h2><span>{offers.length} offre(s)</span></header>{stockMessage ? <p className={styles.feedback}>{stockMessage}</p> : null}{offers.length ? <ul>{offers.map((offer) => <li key={offer.id}><div><strong>{offer.produit.nom}{offer.libelleVariante ? <span className={styles.variante}> — {offer.libelleVariante}</span> : null}</strong><small>{offer.referenceVendeur} · {libelleStatutStock(offer.statutStock)} · Minimum commandable : {Math.max(1, offer.quantiteMinimale ?? 1)}</small>{offer.verifieParKatiLe ? <small className={styles.verifie}>Vérifié par KatiMarket</small> : null}{offer.statut !== 'archivee' ? <label className={styles.optionEchelonnement}><input type="checkbox" checked={Boolean(offer.accepteEchelonnement)} disabled={pendingStock === offer.id} onChange={(event) => void basculerEchelonnement(offer, event.target.checked)} data-testid={`echelonnement-${offer.id}`}/>Accepte le paiement en plusieurs fois</label> : null}{offer.statut !== 'archivee' ? <div className={styles.stockEditor}><label>Statut du stock<select aria-label={`Statut du stock de ${offer.produit.nom}`} value={offer.statutStock ?? 'en_stock'} disabled={pendingStock === offer.id} onChange={(event) => void changerStatut(offer, event.target.value as StatutStock)} data-testid={`statut-stock-${offer.id}`}>{STATUTS_STOCK.map((statut) => <option key={statut} value={statut}>{libelleStatutStock(statut)}</option>)}</select></label></div> : null}</div><div className={styles.offerMeta}><span>{offer.revisions[0] ? money(offer.revisions[0].prixFcfa) : '—'}</span><b data-status={offer.statut}>{STATUS_LABELS[offer.statut] ?? offer.statut}</b>{revisionOuverte(offer) ? <small>Modification en validation</small> : null}{canPublish && offer.statut !== 'archivee' ? <span className={styles.variantActions}><button type="button" className={styles.lienAction} disabled={Boolean(revisionOuverte(offer)) || !offer.revisions.length} onClick={() => setOffrePrix(offer)}>Prix et minimum</button><button type="button" className={styles.lienAction} onClick={() => setOrigineVariante(offer)}>Ajouter une variante</button></span> : null}</div></li>)}</ul> : <p className={styles.blank}>Aucune offre dans cette boutique.</p>}<details className={styles.plansEchelonnement} onToggle={(event) => setPlansOuverts(event.currentTarget.open)}><summary>Paiements en plusieurs fois sur vos offres</summary>{plansOuverts ? <PlansBoutique shopId={shop.id}/> : null}</details>{origineVariante ? <FenetreNouvelleVariante key={origineVariante.id} boutiqueId={shop.id} origine={origineVariante} onFermer={() => setOrigineVariante(null)} onCreee={async () => { setStockMessage('Variante envoyée à la modération.'); await onRefresh() }} /> : null}{offrePrix ? <FenetrePrixVariante key={offrePrix.id} boutiqueId={shop.id} offre={offrePrix} onFermer={() => setOffrePrix(null)} onSoumis={async () => { setStockMessage('Nouveau prix envoyé à la modération. Le prix actuel reste affiché jusqu’à la validation.'); await onRefresh() }} /> : null}</section><section className={styles.actionPanel}><h2>Créer une offre</h2><p>{!canPublish ? 'La boutique doit être active.' : !activeProducts.length ? 'Un produit approuvé par KatiMarket est requis.' : 'Les prix, le stock et les conditions seront examinés avant publication.'}</p><form onSubmit={submit}><label>Produit<select required disabled={!canPublish || !activeProducts.length} value={values.produitId} onChange={(e) => choisirProduit(e.target.value)}><option value="">Sélectionner…</option>{activeProducts.map((product) => <option key={product.id} value={product.id}>{product.nom}</option>)}</select></label><label>Référence vendeur <small>(facultatif)</small><input placeholder="Automatique si vide" disabled={!canPublish} value={values.reference} onChange={(e) => setValues({ ...values, reference: e.target.value })} /></label><label>Titre de l’offre<input required minLength={2} disabled={!canPublish} value={values.titre} onChange={(e) => setValues({ ...values, titre: e.target.value })} /></label><div className={styles.twoFields}><label>Prix FCFA<input required type="number" min="1" disabled={!canPublish} value={values.prix} onChange={(e) => setValues({ ...values, prix: e.target.value })} /></label><label>Prix de référence<input type="number" min="1" disabled={!canPublish} value={values.prixReference} onChange={(e) => setValues({ ...values, prixReference: e.target.value })} /></label></div><div className={styles.twoFields}><label>État<select disabled={!canPublish} value={values.etat} onChange={(e) => setValues({ ...values, etat: e.target.value })}><option value="neuf">Neuf</option><option value="reconditionne">Reconditionné</option><option value="occasion">Occasion</option></select></label></div><label>Minimum de commande <small>MOQ : la plus petite quantité qu’un client peut commander ou demander en devis.</small><input type="number" min="1" max="9999" required disabled={!canPublish} value={values.minimum} onChange={(e) => setValues({ ...values, minimum: e.target.value })} /></label><div className={styles.twoFields}><label>Délai maximal (3 jours)<input type="number" min="0" max="3" disabled={!canPublish} value={values.delai} onChange={(e) => setValues({ ...values, delai: e.target.value })} /></label><label>Garantie en mois<input type="number" min={garantieMinimale} max="120" disabled={!canPublish} value={values.garantie} onChange={(e) => setValues({ ...values, garantie: e.target.value })} aria-describedby="garantie-minimale-offre" /><small id="garantie-minimale-offre">{garantieMinimale ? `Minimum de la catégorie : ${libelleMois(garantieMinimale)}` : 'Aucune garantie minimale imposée'}</small></label></div><label>Description<textarea rows={4} disabled={!canPublish} value={values.description} onChange={(e) => setValues({ ...values, description: e.target.value })} /></label><MessageRetour retour={message} className={styles.feedback} /><button disabled={!canPublish || !activeProducts.length || pending}>{pending ? 'Envoi…' : 'Créer et soumettre l’offre'}</button></form></section></div>
}
