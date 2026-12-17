'use client'

/* eslint-disable @next/next/no-img-element -- les aperçus utilisent des URL blob locales avant tout téléversement */

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import Image from 'next/image'

import { api, enteteAutorisation, televerserApi, type ProgressionEnvoi } from '@/lib/api'
import { lireSuggestionProduit, type MerchantProductDraft, type MerchantProductSuggestion } from '@/lib/merchant-product-ai'
import { cheminCategorie, libelleMois, useCategoriesMarketplace, type CategorieProduit } from './categories'
import { erreurVariantes, LIGNE_VIDE, PrixEtVariantes, variantesPourApi, type LigneVariante } from './PrixEtVariantes'
import { EditeurFicheProduit, type ImageFiche } from './EditeurFicheProduit'
import { libelleStatutStock, STATUTS_STOCK } from '@/lib/stock'
import { FenetreCategories } from './FenetreCategories'
import { VenteDuProduit, type OffreDuProduit } from './VenteDuProduit'
import { avertissementPhoto, CONSEIL_PHOTOS, MESSAGE_PHOTO_OBLIGATOIRE, lirePrix, offreDuPrix, produitSansPrix, type Livraison } from '@/lib/publication-produit'
import { erreur, MessageRetour, succes, type Retour } from './MessageRetour'
import { erreurActionnable } from '@/lib/erreur-actionnable'
import { cleVerrouBrouillon, lireBrouillonProduit, listerBrouillonsProduits, sauverBrouillonProduit, supprimerBrouillonProduit, type BrouillonProduit } from '@/lib/brouillons-produits'
import { preparerImage } from '@/lib/reduire-image'
import { useReglesProduit } from '@/lib/regles-produit'
import styles from './administration-produits.module.css'

type Produit = {
  id: string
  slug: string
  nom: string
  description: string | null
  marque: string | null
  categorie: string | null
  categorieId?: string | null
  categoriesSupplementaires?: string[]
  categorieDetail?: CategorieProduit
  statut: string
  creeLe: string
  motifDecision?: string | null
  sansImage?: boolean
  images?: ImageFiche[]
}

type Revision = {
  statut: string
  titre: string
  description: string | null
  prixFcfa: number
  prixReferenceFcfa: number | null
  etat: string
  garantieMois: number
  modesLivraison: string[]
  villesLivraison: string[]
  delaiMaxJours: number
  quantiteMinimale?: number
  libelleVariante: string | null
  attributsVariante: Record<string, string> | null
}

type Offre = {
  id: string
  referenceVendeur: string
  statut: string
  prixFcfa: number | null
  prixReferenceFcfa?: number | null
  titre?: string | null
  description?: string | null
  etat?: string | null
  garantieMois?: number | null
  modesLivraison?: string[]
  villesLivraison?: string[]
  delaiMaxJours?: number | null
  quantiteMinimale?: number
  libelleVariante: string | null
  attributsVariante: Record<string, string> | null
  imageIdsVariante?: string[]
  produit: { id: string; nom: string; slug: string; statut: string; attributsVariante?: string[]; images?: Array<{ id: string; url: string; texteAlternatif: string | null }> }
  stock: { quantite: number; quantiteReservee: number; quantiteRenseignee?: boolean } | null
  statutStock?: 'en_stock' | 'reapprovisionnement' | 'rupture'
  revisions: Revision[]
}

type BrouillonLot = { prix: string; prixReference: string; stock: string; minimum: string; delai: string }
type PhotoLocale = { fichier: File; url: string; avertissement?: string | null; erreurLecture?: string | null; imageServeur?: ImageFiche }
type EtatEnvoiPhoto = 'preparation' | 'attente' | 'envoi' | 'envoyee' | 'erreur'
type Mode = 'liste' | 'ajout' | 'lot'

const STATUTS: Record<string, string> = {
  soumis: 'En validation', en_verification: 'En vérification', actif: 'En ligne', publiee: 'Publiée', suspendu: 'Masqué par KatiMarket',
  modification_demandee: 'À corriger', refuse: 'Refusé', brouillon: 'Brouillon', archive: 'Archivé', archivee: 'Archivée',
}
const EDITABLE = ['soumis', 'en_verification', 'actif', 'modification_demandee']
const REVISIONS_OUVERTES = ['soumise', 'en_verification']
const money = (valeur: number) => `${new Intl.NumberFormat('fr-FR').format(valeur)} FCFA`
const slugify = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const messageErreur = (cause: unknown) => erreurActionnable(cause)
const megaoctets = (octets: number) => `${(octets / 1024 / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`
const delaiEnvoiAdapte = (octets: number) => Math.min(10 * 60_000, Math.max(120_000, 60_000 + Math.ceil(octets / 20_000) * 1_000))

async function traiterAvecConcurrence<T>(elements: readonly T[], maximum: number, traiter: (element: T, index: number) => Promise<void>) {
  let prochain = 0
  const ouvrier = async () => {
    while (prochain < elements.length) {
      const index = prochain++
      await traiter(elements[index]!, index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(maximum, elements.length) }, () => ouvrier()))
}

function valeursOffre(offre: Offre): BrouillonLot {
  const revision = offre.revisions[0]
  return {
    prix: String(offre.prixFcfa ?? revision?.prixFcfa ?? ''),
    prixReference: String(offre.prixReferenceFcfa ?? revision?.prixReferenceFcfa ?? ''),
    stock: offre.statutStock ?? 'en_stock',
    minimum: String(offre.quantiteMinimale ?? revision?.quantiteMinimale ?? 1),
    delai: String(offre.delaiMaxJours ?? revision?.delaiMaxJours ?? 0),
  }
}

function identique(a: BrouillonLot, b: BrouillonLot) {
  return a.prix === b.prix && a.prixReference === b.prixReference && a.stock === b.stock && a.minimum === b.minimum && a.delai === b.delai
}

export function AdministrationProduits({ boutiqueId, nomBoutique, produits, offres, canPublish, direct = true, suiviStock = true, livraison, onRefresh, onVerification }: {
  boutiqueId: string
  nomBoutique: string
  produits: Produit[]
  offres: Offre[]
  canPublish: boolean
  /** PUBLIE TOUT DE SUITE (7 novembre 2026) : faux pour un vendeur sous surveillance, qui passe encore par la validation. */
  direct?: boolean
  suiviStock?: boolean
  livraison?: Livraison
  onRefresh: () => Promise<void>
  onVerification?: () => void
}) {
  const [mode, setMode] = useState<Mode>('liste')
  const [fiche, setFiche] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [rangement, setRangement] = useState<Produit | null>(null)
  const [cleBrouillon, setCleBrouillon] = useState<string | null>(null)
  const ouvrirAjout = () => { setCleBrouillon(null); setMode('ajout') }

  // La fiche complete (6 novembre 2026) : le contenu valide, et entre deux, ce qui se publie tout de suite.
  const produitOuvert = fiche ? produits.find((produit) => produit.id === fiche) : undefined
  const offresOuvertes = fiche ? offres.filter((offre) => offre.produit.id === fiche) : []
  if (fiche) return <EditeurFicheProduit key={fiche} boutiqueId={boutiqueId} produitId={fiche} direct={direct} onFermer={() => setFiche(null)}
    vente={produitOuvert ? <VenteDuProduit boutiqueId={boutiqueId} direct={direct} produit={produitOuvert} offres={offresOuvertes as unknown as OffreDuProduit[]} onRefresh={onRefresh} /> : null} />

  return <section className={styles.shell} aria-label="Administration des produits">
    <header className={styles.header}>
      <div><p className={styles.eyebrow}>CATALOGUE VENDEUR</p><h2>Produits</h2><p>{produits.length} fiche(s) · {offres.length} offre(s) dans votre boutique</p></div>
      <div className={styles.headerActions}>
        {offres.length ? <button type="button" className={mode === 'lot' ? styles.activeSecondary : styles.secondary} onClick={() => setMode(mode === 'lot' ? 'liste' : 'lot')}>✎ Modification en lot</button> : null}
        <button type="button" className={styles.primary} disabled={!canPublish} onClick={ouvrirAjout}>＋ Nouveau produit</button>
      </div>
    </header>
    {!canPublish ? <div className={styles.publicationBloquee} role="alert"><div><strong>Création momentanément indisponible</strong><span>La boutique et le compte vendeur doivent être actifs. La rubrique Vérification indique précisément l’action attendue.</span></div>{onVerification ? <button type="button" onClick={onVerification}>Voir la vérification</button> : null}</div> : null}
    {produits.some(produit => produit.sansImage && !['refuse', 'archive'].includes(produit.statut)) ? <div className={styles.missingImages} role="alert">
      <strong>Images obligatoires</strong><span>Les produits signalés ci-dessous restent invisibles sur votre boutique tant qu’ils n’ont pas au moins une image publiée.</span>
    </div> : null}
    {notice ? <p role="status" className={styles.feedback}>{notice}</p> : null}
    {mode === 'ajout' ? cleBrouillon
      ? <AjoutProduit key={cleBrouillon} cleBrouillon={cleBrouillon} boutiqueId={boutiqueId} nomBoutique={nomBoutique} canPublish={canPublish} suiviStock={suiviStock} onAnnuler={() => { setCleBrouillon(null); setMode('liste') }} direct={direct} onCree={async (enLigne) => { await onRefresh(); setNotice(enLigne ? 'Produit en ligne : il est visible sur votre boutique.' : 'Produit envoyé à la validation de KatiMarket. Vous pouvez suivre son statut dans la liste.'); setCleBrouillon(null); setMode('liste') }} />
      : <ChoixBrouillon boutiqueId={boutiqueId} onChoisir={setCleBrouillon} onRetour={() => setMode('liste')} />
      : null}
    {mode === 'lot' ? <ModificationLot boutiqueId={boutiqueId} offres={offres} onRetour={() => setMode('liste')} onRefresh={onRefresh} /> : null}
    {mode === 'liste' ? <ListeProduits boutiqueId={boutiqueId} produits={produits} offres={offres} canPublish={canPublish} livraison={livraison} onRefresh={onRefresh} onPrix={(nom) => setNotice(`Prix enregistré : « ${nom} » est en ligne.`)} onSupprime={(nom) => setNotice(`« ${nom} » a été supprimé de votre catalogue.`)} onFiche={setFiche} onCategories={setRangement} onAjouter={ouvrirAjout} onLot={() => setMode('lot')} /> : null}
    {rangement ? <FenetreCategories key={rangement.id} boutiqueId={boutiqueId} produit={rangement} onFermer={() => setRangement(null)}
      onEnregistre={async () => { await onRefresh(); setRangement(null); setNotice('Catégories enregistrées et publiées.') }} /> : null}
  </section>
}

const TAILLE_PAGE_PRODUITS = 25
const apercusEnCache = new Map<string, Promise<string | null>>()

function chargerApercu(boutiqueId: string, produitId: string, signal: AbortSignal): Promise<string | null> {
  const cle = `${boutiqueId}:${produitId}`
  const cache = apercusEnCache.get(cle)
  if (cache) return cache
  const chargement = api<{ images?: ImageFiche[] }>(`/marketplace/boutiques/${boutiqueId}/produits/${produitId}/contenu`, { signal })
    .then(({ images }) => (images ?? [])
      .filter((image) => image.statut === 'publiee')
      .sort((a, b) => a.ordre - b.ordre)[0]?.url ?? null)
    .catch((cause: unknown) => {
      apercusEnCache.delete(cle)
      throw cause
    })
  apercusEnCache.set(cle, chargement)
  signal.addEventListener('abort', () => {
    if (apercusEnCache.get(cle) === chargement) apercusEnCache.delete(cle)
  }, { once: true })
  return chargement
}

function ApercuProduit({ boutiqueId, produit }: { boutiqueId: string; produit: Produit }) {
  const element = useRef<HTMLSpanElement>(null)
  const demande = useRef(false)
  const [url, setUrl] = useState<string | null>(null)
  const [erreur, setErreur] = useState(false)

  useEffect(() => {
    if (produit.sansImage) return
    let actif = true
    const controleur = new AbortController()
    const charger = () => {
      if (demande.current) return
      demande.current = true
      void chargerApercu(boutiqueId, produit.id, controleur.signal)
        .then((image) => { if (actif) setUrl(image) })
        .catch(() => { if (actif && !controleur.signal.aborted) setErreur(true) })
    }
    const cible = element.current
    if (!cible || !('IntersectionObserver' in window)) {
      charger()
      return () => { actif = false; controleur.abort() }
    }
    const observateur = new IntersectionObserver(([entree]) => {
      if (entree?.isIntersecting) {
        observateur.disconnect()
        charger()
      }
    }, { rootMargin: '180px' })
    observateur.observe(cible)
    return () => { actif = false; observateur.disconnect(); controleur.abort() }
  }, [boutiqueId, produit.id, produit.sansImage])

  return <span ref={element} className={styles.productThumb} aria-label={produit.sansImage ? `Aucune image pour ${produit.nom}` : url ? `Photo de ${produit.nom}` : erreur ? `Aperçu indisponible pour ${produit.nom}` : `Chargement de l’aperçu de ${produit.nom}`} title={produit.sansImage ? 'Image obligatoire' : erreur ? 'Aperçu momentanément indisponible' : undefined}>
    {url ? <Image src={url} alt="" width={56} height={56} sizes="56px" /> : <span aria-hidden="true">{produit.sansImage || erreur ? '!' : '□'}</span>}
  </span>
}

function ListeProduits({ boutiqueId, produits, offres, canPublish, livraison, onRefresh, onPrix, onSupprime, onFiche, onCategories, onAjouter, onLot }: { boutiqueId: string; produits: Produit[]; offres: Offre[]; canPublish: boolean; livraison?: Livraison; onRefresh: () => Promise<void>; onPrix: (nom: string) => void; onSupprime: (nom: string) => void; onFiche: (id: string) => void; onCategories: (produit: Produit) => void; onAjouter: () => void; onLot: () => void }) {
  const [recherche, setRecherche] = useState('')
  const [statut, setStatut] = useState('tous')
  const [categorie, setCategorie] = useState('toutes')
  const [page, setPage] = useState(1)
  const [suppression, setSuppression] = useState<string | null>(null)
  const [erreurSuppression, setErreurSuppression] = useState('')
  const offresParProduit = useMemo(() => {
    const index = new Map<string, Offre[]>()
    offres.forEach((offre) => index.set(offre.produit.id, [...(index.get(offre.produit.id) ?? []), offre]))
    return index
  }, [offres])
  const categories = useMemo(() => [...new Set(produits.map((produit) => cheminCategorie(produit.categorieDetail, produit.categorie) || 'À classer'))]
    .sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base', numeric: true })), [produits])
  const filtres = useMemo(() => {
    const query = recherche.trim().toLocaleLowerCase('fr')
    return produits.filter((produit) =>
      (statut === 'tous' || produit.statut === statut)
      && (categorie === 'toutes' || (cheminCategorie(produit.categorieDetail, produit.categorie) || 'À classer') === categorie)
      && (!query || `${produit.nom} ${produit.marque ?? ''} ${produit.categorie ?? ''}`.toLocaleLowerCase('fr').includes(query)),
    )
  }, [produits, recherche, statut, categorie])
  const totalPages = Math.max(1, Math.ceil(filtres.length / TAILLE_PAGE_PRODUITS))
  const visibles = filtres.slice((page - 1) * TAILLE_PAGE_PRODUITS, page * TAILLE_PAGE_PRODUITS)

  async function supprimer(produit: Produit) {
    const confirme = window.confirm(`Supprimer « ${produit.nom} » de votre catalogue ?\n\nLa suppression sera impossible si ce produit figure déjà dans une commande.`)
    if (!confirme) return
    setErreurSuppression('')
    setSuppression(produit.id)
    try {
      await api(`/marketplace/boutiques/${boutiqueId}/produits/${produit.id}`, { methode: 'DELETE' })
      onSupprime(produit.nom)
      await onRefresh()
    } catch (cause) {
      setErreurSuppression(messageErreur(cause))
    } finally {
      setSuppression(null)
    }
  }

  return <>
    <div className={styles.toolbar}><label className={styles.search}><span aria-hidden>⌕</span><input aria-label="Rechercher un produit" value={recherche} onChange={(event) => { setRecherche(event.target.value); setPage(1) }} placeholder="Rechercher un produit, une marque…" /></label><label className={styles.statusFilter}>Statut<select aria-label="Filtrer par statut" value={statut} onChange={(event) => { setStatut(event.target.value); setPage(1) }}><option value="tous">Tous les statuts</option>{[...new Set(produits.map((produit) => produit.statut))].map((value) => <option key={value} value={value}>{STATUTS[value] ?? value}</option>)}</select></label><label className={styles.statusFilter}>Catégorie<select aria-label="Filtrer par catégorie" value={categorie} onChange={(event) => { setCategorie(event.target.value); setPage(1) }}><option value="toutes">Toutes les catégories</option>{categories.map((value) => <option key={value} value={value}>{value}</option>)}</select></label><button type="button" onClick={onLot} disabled={!offres.length}>Modifier prix, disponibilité et stock</button></div>
    {erreurSuppression ? <p role="alert" className={styles.errorText}>{erreurSuppression}</p> : null}
    {filtres.length ? <>
      <p className={styles.listSummary}>{filtres.length} produit(s) · page {page} sur {totalPages}</p>
      <div className={styles.listWrap}><table className={styles.productTable}><thead><tr><th>Produit</th><th>Catégorie</th><th>Statut</th><th>Offres / stock</th><th>Action</th></tr></thead><tbody>{visibles.map((produit) => {
      const liees = offresParProduit.get(produit.id) ?? []
      const prix = liees.map((offre) => offre.prixFcfa ?? offre.revisions[0]?.prixFcfa).filter((value): value is number => typeof value === 'number').sort((a, b) => a - b)[0]
      const disponibles = liees.reduce((total, offre) => total + Math.max(0, (offre.stock?.quantite ?? 0) - (offre.stock?.quantiteReservee ?? 0)), 0)
      const stockLabel = liees.length ? liees.some((offre) => !offre.stock?.quantiteRenseignee) ? 'Stock non renseigné' : `${disponibles} disponible(s)` : null
      return <tr key={produit.id} data-sans-image={produit.sansImage || undefined}><td><div className={styles.productIdentity}><ApercuProduit key={`${produit.id}:${Boolean(produit.sansImage)}`} boutiqueId={boutiqueId} produit={produit} /><div><strong>{produit.nom}</strong><small>{produit.marque || 'Marque non renseignée'}</small>{produit.sansImage ? <small className={styles.imageRequired}>Image obligatoire · invisible aux clients</small> : null}</div></div></td><td>{cheminCategorie(produit.categorieDetail, produit.categorie) || 'À classer'}</td><td><span className={styles.status} data-status={produit.statut}>{STATUTS[produit.statut] ?? produit.statut}</span>{produit.statut === 'suspendu' && produit.motifDecision ? <small className={styles.motif}>Motif : {produit.motifDecision}</small> : null}</td><td>{produitSansPrix(produit, liees) ? <AjouterPrix boutiqueId={boutiqueId} produit={produit} livraison={livraison} disabled={!canPublish || Boolean(produit.sansImage)} onEnregistre={async () => { await onRefresh(); onPrix(produit.nom) }} /> : <><b>{liees.length}</b>{prix ? <small>dès {money(prix)}</small> : <small>Aucun prix publié</small>}{stockLabel ? <small>{stockLabel}</small> : null}</>}</td><td><div className={styles.rowActions}>{EDITABLE.includes(produit.statut) ? <><button type="button" className={styles.linkButton} onClick={() => onFiche(produit.id)} disabled={Boolean(suppression)}>{produit.sansImage ? 'Ajouter une image' : 'Modifier la fiche'}</button><button type="button" className={styles.linkButton} onClick={() => onCategories(produit)} disabled={Boolean(suppression)} data-testid={`categories-${produit.slug}`}>Catégories{produit.categoriesSupplementaires?.length ? ` (${produit.categoriesSupplementaires.length + 1})` : ''}</button></> : null}<button type="button" className={styles.deleteButton} onClick={() => void supprimer(produit)} disabled={Boolean(suppression)} aria-label={`Supprimer ${produit.nom}`}>{suppression === produit.id ? 'Suppression…' : 'Supprimer'}</button></div></td></tr>
    })}</tbody></table></div>
      <div className={styles.pagination}><span>Page {page} sur {totalPages}</span><div><button type="button" aria-label="Page précédente" disabled={page === 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>←</button><button type="button" aria-label="Page suivante" disabled={page === totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))}>→</button></div></div>
    </> : <div className={styles.empty}><span aria-hidden>□</span><h3>{recherche || statut !== 'tous' || categorie !== 'toutes' ? 'Aucun résultat' : 'Votre catalogue est vide'}</h3><p>{recherche || statut !== 'tous' || categorie !== 'toutes' ? 'Modifiez la recherche, le statut ou la catégorie sélectionnée.' : 'Créez votre première fiche avec un aperçu client en direct.'}</p>{!recherche && statut === 'tous' && categorie === 'toutes' ? <button type="button" className={styles.primary} onClick={onAjouter}>Ajouter un produit</button> : null}</div>}
  </>
}

/** SANS PRIX, PAS EN VITRINE (7 novembre 2026) : le vendeur ajoute son prix sur la ligne du produit. */
function AjouterPrix({ boutiqueId, produit, livraison, disabled, onEnregistre }: { boutiqueId: string; produit: Produit; livraison?: Livraison; disabled: boolean; onEnregistre: () => Promise<void> }) {
  const [saisie, setSaisie] = useState('')
  const [quantite, setQuantite] = useState('')
  const [pending, setPending] = useState(false)
  const [erreur, setErreur] = useState('')
  async function enregistrer(event: FormEvent) {
    event.preventDefault(); setErreur('')
    const prix = lirePrix(saisie)
    if (prix === null) return setErreur('Indiquez un prix en FCFA.')
    const stock = quantite.trim() ? Number(quantite) : undefined
    if (stock !== undefined && (!Number.isInteger(stock) || stock < 0 || stock > 1_000_000)) return setErreur('La quantité doit être comprise entre 0 et 1 000 000.')
    if (!livraison?.modesLivraison.length || !livraison.villesLivraison.length) return setErreur('Renseignez d’abord vos modes et villes de livraison dans Paramètres.')
    setPending(true)
    try {
      await api(`/marketplace/boutiques/${boutiqueId}/offres`, { methode: 'POST', corps: offreDuPrix({ ...produit, garantieMinimaleMois: produit.categorieDetail?.garantieMinimaleMois }, prix, stock, livraison) })
      setSaisie(''); setQuantite(''); await onEnregistre()
    } catch (cause) { setErreur(messageErreur(cause)) } finally { setPending(false) }
  }
  return <form className={styles.ajoutPrix} onSubmit={enregistrer} data-testid={`ajouter-prix-${produit.slug}`}>
    <strong className={styles.sansPrix}>Sans prix : ajoutez un prix</strong>
    <small>Sans prix, ce produit ne s’affiche pas sur votre boutique.</small>
    <span><input inputMode="numeric" aria-label={`Prix de ${produit.nom} en FCFA`} placeholder="Prix FCFA" value={saisie} disabled={disabled || pending} onChange={(event) => setSaisie(event.target.value)} /><input type="number" min="0" max="1000000" step="1" aria-label={`Quantité initiale de ${produit.nom}`} placeholder="Quantité facultative" value={quantite} disabled={disabled || pending} onChange={(event) => setQuantite(event.target.value)} /><button type="submit" disabled={disabled || pending || !saisie.trim()}>{pending ? '…' : 'Mettre en vente'}</button></span>
    {erreur ? <small role="alert" className={styles.erreurPrix}>{erreur}</small> : null}
  </form>
}

function ChoixBrouillon({ boutiqueId, onChoisir, onRetour }: { boutiqueId: string; onChoisir: (cle: string) => void; onRetour: () => void }) {
  const [brouillons, setBrouillons] = useState<BrouillonProduit[]>([])
  const [erreurStockage, setErreurStockage] = useState('')
  const relire = () => {
    try { setBrouillons(listerBrouillonsProduits(window.localStorage, boutiqueId)); setErreurStockage('') }
    catch { setErreurStockage('Les brouillons de ce navigateur ne peuvent pas être lus. Vous pouvez néanmoins commencer un nouveau produit.') }
  }
  useEffect(() => {
    const minuterie = window.setTimeout(() => {
      try {
        const trouves = listerBrouillonsProduits(window.localStorage, boutiqueId)
        if (!trouves.length) onChoisir(window.crypto.randomUUID())
        else setBrouillons(trouves)
      } catch { setErreurStockage('Les brouillons de ce navigateur ne peuvent pas être lus. Vous pouvez néanmoins commencer un nouveau produit.') }
    }, 0)
    return () => window.clearTimeout(minuterie)
  }, [boutiqueId, onChoisir])
  const nouveau = () => onChoisir(window.crypto.randomUUID())
  const supprimer = (cleCreation: string) => {
    try { supprimerBrouillonProduit(window.localStorage, boutiqueId, cleCreation); relire() }
    catch { setErreurStockage('Ce brouillon n’a pas pu être supprimé du navigateur.') }
  }
  return <div className={styles.draftChooser}>
    <button type="button" className={styles.back} onClick={onRetour}>← Retour au catalogue</button>
    <div className={styles.draftChooserHeading}><div><p className={styles.eyebrow}>BROUILLONS PRODUITS</p><h3>Que voulez-vous préparer ?</h3><p>Chaque produit possède son propre brouillon. Vous pouvez en conserver plusieurs et les reprendre séparément.</p></div><button type="button" className={styles.primary} onClick={nouveau}>＋ Nouveau brouillon</button></div>
    {erreurStockage ? <p className={styles.errorText} role="alert">{erreurStockage}</p> : null}
    {brouillons.length ? <ul className={styles.draftList}>{brouillons.map((brouillon) => <li key={brouillon.cleCreation}><div><strong>{brouillon.values.nom.trim() || 'Produit sans nom'}</strong><span>Enregistré le {new Date(brouillon.enregistreLe).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</span><small>{brouillon.variantes.length} variante(s){brouillon.avaitPhotos ? ' · photos à sélectionner de nouveau après une reprise' : ''}</small></div><div><button type="button" className={styles.secondary} onClick={() => onChoisir(brouillon.cleCreation)}>Continuer</button><button type="button" className={styles.dangerLink} onClick={() => supprimer(brouillon.cleCreation)}>Abandonner</button></div></li>)}</ul>
      : <div className={styles.emptyDrafts}><strong>Aucun brouillon enregistré</strong><p>Commencez un nouveau produit ; il sera sauvegardé indépendamment des suivants.</p><button type="button" className={styles.primary} onClick={nouveau}>Créer mon premier brouillon</button></div>}
    <p className={styles.draftRetention}>Une préparation déjà envoyée au serveur mais jamais finalisée est automatiquement nettoyée après 7 jours d’inactivité.</p>
  </div>
}

function useVerrouBrouillon(boutiqueId: string, cleCreation: string) {
  const ongletId = useRef('')
  const [pret, setPret] = useState(false)
  const [bloque, setBloque] = useState(false)
  const cle = cleVerrouBrouillon(boutiqueId, cleCreation)
  const duree = 15_000

  const identifierOnglet = () => {
    if (ongletId.current) return ongletId.current
    const prefixe = 'katimarket-onglet:'
    // `window.name` appartient au contexte de navigation : il survit a un
    // rechargement, mais un nouvel onglet recoit sa propre identite.
    ongletId.current = window.name.startsWith(prefixe) ? window.name.slice(prefixe.length) : window.crypto.randomUUID()
    try { window.name = `${prefixe}${ongletId.current}` } catch { /* Le bail expirera si le navigateur refuse. */ }
    return ongletId.current
  }

  const prendre = () => {
    identifierOnglet()
    try {
      window.localStorage.setItem(cle, JSON.stringify({ ongletId: ongletId.current, expireLe: Date.now() + duree }))
    } catch {
      // Certains navigateurs bloquent tout stockage local. Le formulaire reste utilisable ;
      // l'alerte d'autosauvegarde expliquera alors que la protection inter-onglets est indisponible.
    }
    setBloque(false); setPret(true)
  }

  useEffect(() => {
    identifierOnglet()
    const verifier = () => {
      try {
        const verrou = JSON.parse(window.localStorage.getItem(cle) ?? 'null') as { ongletId?: string; expireLe?: number } | null
        if (verrou?.ongletId && verrou.ongletId !== ongletId.current && Number(verrou.expireLe) > Date.now()) {
          setBloque(true); setPret(true); return
        }
        prendre()
      } catch { prendre() }
    }
    verifier()
    const minuterie = window.setInterval(verifier, 5_000)
    const stockage = (event: StorageEvent) => { if (event.key === cle) verifier() }
    window.addEventListener('storage', stockage)
    return () => {
      window.clearInterval(minuterie); window.removeEventListener('storage', stockage)
      try {
        const verrou = JSON.parse(window.localStorage.getItem(cle) ?? 'null') as { ongletId?: string } | null
        if (verrou?.ongletId === ongletId.current) window.localStorage.removeItem(cle)
      } catch { /* Le bail expirera seul. */ }
    }
  // `prendre` et `identifierOnglet` utilisent uniquement la cle et les refs de cet effet.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cle])

  return { pret, bloque, reprendreIci: prendre }
}

function AjoutProduit({ cleBrouillon, boutiqueId, nomBoutique, canPublish, direct, suiviStock, onAnnuler, onCree }: { cleBrouillon: string; boutiqueId: string; nomBoutique: string; canPublish: boolean; direct: boolean; suiviStock: boolean; onAnnuler: () => void; onCree: (enLigne: boolean) => Promise<void> }) {
  const [values, setValues] = useState<MerchantProductDraft>({ nom: '', marque: '', categorie: '', sousCategorie: '', accessoireCategorie: '', description: '', descriptionCourte: '', ficheTechnique: '', metaTitre: '', metaDescription: '' })
  const [photos, setPhotos] = useState<PhotoLocale[]>([])
  const photosRef = useRef<PhotoLocale[]>([])
  const [pdf, setPdf] = useState<File | null>(null)
  const [mobile, setMobile] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<Retour>(null)
  const [afficherErreurs, setAfficherErreurs] = useState(false)
  const [contexteIa, setContexteIa] = useState('')
  const [generationIa, setGenerationIa] = useState(false)
  const [messageIa, setMessageIa] = useState('')
  const [suggestionIa, setSuggestionIa] = useState<MerchantProductSuggestion | null>(null)
  const [avantIa, setAvantIa] = useState<MerchantProductDraft | null>(null)
  const [autres, setAutres] = useState<string[]>([])
  const [cleCreation] = useState(cleBrouillon)
  const [brouillonPret, setBrouillonPret] = useState(false)
  const [brouillonEnregistreLe, setBrouillonEnregistreLe] = useState('')
  const [avertissementsFichiers, setAvertissementsFichiers] = useState<string[]>([])
  const [progression, setProgression] = useState('')
  const [pourcentageEnvoi, setPourcentageEnvoi] = useState(0)
  const [etatPhotos, setEtatPhotos] = useState<Record<string, EtatEnvoiPhoto>>({})
  const [erreurBrouillon, setErreurBrouillon] = useState('')
  const [erreurPdf, setErreurPdf] = useState('')
  const [clePdfEnvoyee, setClePdfEnvoyee] = useState('')
  const controleurEnvoi = useRef<AbortController | null>(null)
  // Le prix, les variantes et la vente partent avec la fiche (6 novembre 2026).
  const [variantes, setVariantes] = useState<LigneVariante[]>([{ ...LIGNE_VIDE }])
  const [vente, setVente] = useState({ etat: 'neuf', garantie: '', delai: '2' })
  const verrou = useVerrouBrouillon(boutiqueId, cleCreation)
  const regles = useReglesProduit()
  const { categories, erreur: erreurCategories, reessayer: reessayerCategories } = useCategoriesMarketplace()
  const racine = categories?.find((categorie) => categorie.id === values.categorie)
  const sousCategorie = racine?.sousCategories.find((sous) => sous.id === values.sousCategorie)
  const accessoireCategorie = sousCategorie?.sousCategories?.find((accessoire) => accessoire.id === values.accessoireCategorie)
  const categorieId = accessoireCategorie?.id ?? (racine ? (racine.sousCategories.length ? sousCategorie?.id : racine.id) : undefined)
  const garantie = accessoireCategorie?.garantie ?? sousCategorie?.garantie ?? (racine && !racine.sousCategories.length ? racine.garantie : null)
  const axesVariantes = accessoireCategorie?.attributsVariante ?? sousCategorie?.attributsVariante ?? (racine && !racine.sousCategories.length ? racine.attributsVariante : [])
  const libelleCategorie = accessoireCategorie?.nom ?? sousCategorie?.nom ?? racine?.nom ?? 'Catégorie à choisir'
  const garantieMinimale = garantie?.mois ?? 0
  const garantieSaisie = vente.garantie === '' ? garantieMinimale : Number(vente.garantie)
  const prixApercu = Number(variantes[0]?.prix) >= 1 ? Number(variantes[0]!.prix) : null
  const image = variantes[0]?.imageUrls[0] ?? photos[0]?.url
  const lignes = useMemo(() => values.ficheTechnique.split('\n').map((ligne) => ligne.trim()).filter(Boolean).slice(0, 5), [values.ficheTechnique])
  const checklist = [
    { id: 'produit-informations', libelle: 'Nom et catégorie', ok: values.nom.trim().length >= regles.produit.nomMin && values.nom.trim().length <= regles.produit.nomMax && Boolean(categorieId) },
    { id: 'produit-medias', libelle: 'Au moins une photo', ok: photos.length > 0 },
    { id: 'produit-prix', libelle: variantes.length > 1 ? `${variantes.length} variantes complètes` : 'Prix du produit', ok: !erreurVariantes(variantes, suiviStock, axesVariantes) },
    { id: 'produit-vente', libelle: 'Conditions de vente', ok: Number.isInteger(garantieSaisie) && garantieSaisie >= garantieMinimale && garantieSaisie <= regles.vente.garantieMaxMois },
  ]
  const variantesSansImage = variantes.length > 1 ? variantes.filter((variante) => variante.imageUrls.length === 0).length : 0

  useEffect(() => { photosRef.current = photos }, [photos])
  useEffect(() => () => photosRef.current.forEach((photo) => URL.revokeObjectURL(photo.url)), [])
  useEffect(() => {
    const restauration = window.setTimeout(() => {
      try {
        const brouillon = lireBrouillonProduit(window.localStorage, boutiqueId, cleCreation)
        if (brouillon) {
          setValues(brouillon.values)
          setVariantes(brouillon.variantes.map((variante) => ({ ...variante, maximum: variante.maximum ?? '', imageUrls: [] })))
          setVente(brouillon.vente)
          setAutres(brouillon.autres)
          setBrouillonEnregistreLe(brouillon.enregistreLe)
          if (brouillon.avaitPhotos || brouillon.avaitPdf) setAvertissementsFichiers([`Le brouillon a été restauré. Pour votre sécurité, sélectionnez de nouveau ${brouillon.avaitPhotos && brouillon.avaitPdf ? 'ses photos et son PDF' : brouillon.avaitPhotos ? 'ses photos' : 'son PDF'} avant la publication.`])
        }
      } catch {
        try { supprimerBrouillonProduit(window.localStorage, boutiqueId, cleCreation) } catch { /* Le message ci-dessous suffit. */ }
        setErreurBrouillon('Le brouillon enregistré sur cet appareil est illisible. Le formulaire a été réinitialisé : vérifiez les informations avant de continuer.')
      }
      setBrouillonPret(true)
    }, 0)
    return () => window.clearTimeout(restauration)
  }, [boutiqueId, cleCreation])

  useEffect(() => {
    if (!brouillonPret || !cleCreation || verrou.bloque) return
    const minuterie = window.setTimeout(() => {
      const enregistreLe = new Date().toISOString()
      const brouillon: BrouillonProduit = { version: 2, cleCreation, values, variantes: variantes.map((variante) => ({ ...variante, imageUrls: [] })), vente, autres, avaitPhotos: photos.length > 0, avaitPdf: Boolean(pdf), enregistreLe }
      try {
        sauverBrouillonProduit(window.localStorage, boutiqueId, brouillon)
        setBrouillonEnregistreLe(enregistreLe)
        setErreurBrouillon('')
      } catch {
        setErreurBrouillon('Le navigateur empêche l’enregistrement automatique du brouillon. Gardez cette page ouverte et vérifiez que le stockage du site est autorisé avant de continuer.')
      }
    }, 600)
    return () => window.clearTimeout(minuterie)
  }, [autres, boutiqueId, brouillonPret, cleCreation, pdf, photos.length, values, variantes, vente, verrou.bloque])

  async function choisirPhotos(fichiers: FileList | null): Promise<string[]> {
    if (!fichiers) return []
    const places = Math.max(0, regles.images.maximum - photos.length)
    const erreursFichiers: string[] = []
    const candidates = Array.from(fichiers).filter((fichier) => {
      const heic = /\.(heic|heif)$/i.test(fichier.name) || ['image/heic', 'image/heif'].includes(fichier.type.toLowerCase())
      if (!regles.images.typesMime.includes(fichier.type) && !heic) { erreursFichiers.push(`${fichier.name} : format non accepté (JPG, PNG, WebP ou HEIC uniquement).`); return false }
      if (fichier.size > 30 * 1024 * 1024) { erreursFichiers.push(`${fichier.name} : fichier trop lourd pour être préparé sur ce téléphone (30 Mo maximum).`); return false }
      return true
    })
    if (candidates.length > places) erreursFichiers.push(`${candidates.length - places} photo(s) ignorée(s) : la galerie est limitée à ${regles.images.maximum} images.`)
    const preparees: PhotoLocale[] = []
    setProgression(`Préparation de ${Math.min(candidates.length, places)} photo(s)…`)
    await traiterAvecConcurrence(candidates.slice(0, places), regles.images.envoisSimultanesMax, async (fichier, index) => {
      try {
        const resultat = await preparerImage(fichier)
        if (resultat.fichier.size > regles.images.tailleMaxOctets) {
          erreursFichiers.push(`${fichier.name} reste trop lourd après compression (${megaoctets(resultat.fichier.size)} ; ${megaoctets(regles.images.tailleMaxOctets)} maximum).`)
          return
        }
        const detail = resultat.convertieHeic
          ? `Photo iPhone convertie en JPEG (${megaoctets(resultat.octetsApres)}).`
          : resultat.compressee ? `Photo optimisée de ${megaoctets(resultat.octetsAvant)} à ${megaoctets(resultat.octetsApres)}, sans réduction visible de qualité.` : null
        preparees[index] = { fichier: resultat.fichier, url: URL.createObjectURL(resultat.fichier), avertissement: detail }
      } catch {
        erreursFichiers.push(`${fichier.name} : cette photo est illisible ou endommagée et ne peut pas être convertie. Sur iPhone, choisissez « Le plus compatible » puis réessayez.`)
      }
    })
    const ajoutees = preparees.filter(Boolean)
    setProgression('')
    setAvertissementsFichiers(erreursFichiers)
    setPhotos((actuelles) => [...actuelles, ...ajoutees].slice(0, regles.images.maximum))
    setEtatPhotos((actuels) => Object.fromEntries([...Object.entries(actuels), ...ajoutees.map((photo) => [photo.url, 'attente' as const])]))
    // Chaque photo est mesuree : trop petite ou trop allongee, le vendeur est prevenu, sans blocage.
    for (const photo of ajoutees) {
      const mesure = new window.Image()
      mesure.onload = () => {
        const avertissement = avertissementPhoto(mesure.naturalWidth, mesure.naturalHeight)
        if (avertissement) setPhotos((actuelles) => actuelles.map((p) => p.url === photo.url ? { ...p, avertissement } : p))
      }
      mesure.onerror = () => setPhotos((actuelles) => actuelles.map((p) => p.url === photo.url ? { ...p, erreurLecture: 'Cette image est illisible ou endommagée. Retirez-la et choisissez un autre fichier.' } : p))
      mesure.src = photo.url
    }
    return ajoutees.map((photo) => photo.url)
  }

  async function ajouterPhotosVariante(rang: number, fichiers: FileList) {
    const urls = await choisirPhotos(fichiers)
    if (!urls.length) return
    setVariantes((actuelles) => actuelles.map((variante, index) => index === rang
      ? { ...variante, imageUrls: [...new Set([...variante.imageUrls, ...urls])] }
      : variante))
  }

  function choisirPdf(fichier: File | undefined) {
    setErreurPdf('')
    setClePdfEnvoyee('')
    if (!fichier) { setPdf(null); return }
    if (fichier.type !== 'application/pdf') { setPdf(null); setErreurPdf(`${fichier.name} : ce fichier n’est pas un PDF. Choisissez un fichier dont le nom se termine par .pdf.`); return }
    if (fichier.size === 0) { setPdf(null); setErreurPdf(`${fichier.name} est vide. Choisissez un PDF contenant la fiche technique.`); return }
    if (fichier.size > 25 * 1024 * 1024) { setPdf(null); setErreurPdf(`${fichier.name} dépasse 25 Mo. Compressez le PDF, puis sélectionnez-le de nouveau.`); return }
    setPdf(fichier)
  }

  function retirerPhoto(index: number) {
    const url = photos[index]?.url
    setPhotos((actuelles) => { URL.revokeObjectURL(actuelles[index]!.url); return actuelles.filter((_, position) => position !== index) })
    setEtatPhotos((actuels) => Object.fromEntries(Object.entries(actuels).filter(([cle]) => cle !== url)))
    if (url) setVariantes((actuelles) => actuelles.map((variante) => ({ ...variante, imageUrls: variante.imageUrls.filter((imageUrl) => imageUrl !== url) })))
  }

  function effacerBrouillon() {
    try { supprimerBrouillonProduit(window.localStorage, boutiqueId, cleCreation) } catch {
      // La publication a reussi : un stockage local bloque ne doit jamais la transformer en echec.
    }
  }

  async function genererFiche() {
    setMessageIa('')
    if (values.nom.trim().length < 2 && contexteIa.trim().length < 10) {
      setMessageIa('Indiquez au moins le nom ou la référence exacte du produit et quelques faits vérifiables.')
      return
    }
    setGenerationIa(true)
    try {
      const reponse = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...await enteteAutorisation() },
        body: JSON.stringify({ type: 'fiche_produit', boutiqueId, contexte: contexteIa, draft: values }),
      })
      const texte = await reponse.text()
      let donnees: { suggestion?: unknown; message?: unknown } = {}
      try { donnees = JSON.parse(texte) as { suggestion?: unknown; message?: unknown } } catch {
        throw new Error('Le service de génération a renvoyé une réponse illisible. Réessayez dans un instant.')
      }
      if (!reponse.ok) throw new Error(typeof donnees.message === 'string' ? donnees.message : 'La génération n’a pas abouti.')
      const suggestion = lireSuggestionProduit(donnees.suggestion)
      if (!suggestion) throw new Error('La proposition reçue est incomplète. Relancez la génération.')
      const categorieProposee = suggestion.categorieId
        ? categories?.flatMap((categorie) => [
            ...(categorie.id === suggestion.categorieId && !categorie.sousCategories.length ? [{ categorie: categorie.id, sousCategorie: '', accessoireCategorie: '' }] : []),
            ...categorie.sousCategories.flatMap((sous) => [
              ...(sous.id === suggestion.categorieId ? [{ categorie: categorie.id, sousCategorie: sous.id, accessoireCategorie: '' }] : []),
              ...(sous.sousCategories ?? []).filter((accessoire) => accessoire.id === suggestion.categorieId).map((accessoire) => ({ categorie: categorie.id, sousCategorie: sous.id, accessoireCategorie: accessoire.id })),
            ]),
          ])[0]
        : undefined
      setAvantIa(values)
      setSuggestionIa(suggestion)
      setValues((actuelles) => ({
        ...actuelles,
        nom: suggestion.nom || actuelles.nom,
        marque: suggestion.marque || actuelles.marque,
        categorie: categorieProposee?.categorie ?? actuelles.categorie,
        sousCategorie: categorieProposee?.sousCategorie ?? actuelles.sousCategorie,
        accessoireCategorie: categorieProposee?.accessoireCategorie ?? actuelles.accessoireCategorie,
        descriptionCourte: suggestion.descriptionCourte || actuelles.descriptionCourte,
        description: suggestion.description || actuelles.description,
        ficheTechnique: suggestion.ficheTechnique || actuelles.ficheTechnique,
        metaTitre: suggestion.metaTitre || actuelles.metaTitre,
        metaDescription: suggestion.metaDescription || actuelles.metaDescription,
      }))
      setMessageIa('La proposition a rempli la fiche et l’aperçu. Relisez les points signalés avant de soumettre.')
    } catch (cause) {
      setMessageIa(messageErreur(cause))
    } finally {
      setGenerationIa(false)
    }
  }

  function annulerApplicationIa() {
    if (!avantIa) return
    setValues(avantIa)
    setAvantIa(null)
    setSuggestionIa(null)
    setMessageIa('La fiche précédente a été restaurée.')
  }

  async function submit(event: FormEvent) {
    event.preventDefault(); setMessage(null); setProgression(''); setPourcentageEnvoi(0)
    if (verrou.bloque) return setMessage(erreur('Ce brouillon est maintenant utilisé dans un autre onglet. Reprenez-le ici avant de publier.'))
    // Au moins une photo (9 novembre 2026) : un produit sans image ne se met plus en ligne.
    if (!photos.length) return setMessage(erreur(MESSAGE_PHOTO_OBLIGATOIRE))
    const photoIllisible = photos.find((photo) => photo.erreurLecture)
    if (photoIllisible) return setMessage(erreur(`${photoIllisible.fichier.name} est illisible ou endommagée. Retirez cette photo et choisissez un autre fichier avant de publier.`))
    if (!categorieId) return setMessage(erreur(racine ? 'Choisissez la sous-catégorie du produit.' : 'Choisissez la catégorie du produit.'))
    const erreurPrix = erreurVariantes(variantes, suiviStock, axesVariantes)
    // Les lignes fautives se montrent toutes, en rouge, sous le tableau des variantes.
    if (erreurPrix) { setAfficherErreurs(true); return setMessage(erreur(erreurPrix)) }
    if (!Number.isInteger(garantieSaisie) || garantieSaisie < garantieMinimale || garantieSaisie > regles.vente.garantieMaxMois) return setMessage(erreur(`La garantie de cette catégorie est d’au moins ${libelleMois(garantieMinimale)}.`))
    setPending(true)
    const controleur = new AbortController()
    controleurEnvoi.current = controleur
    let etape = 'création de la fiche et des prix'
    try {
      setProgression('Création sécurisée de la fiche et des prix…')
      const { produit, offres, reprise } = await api<{ produit: { id: string; statut?: string; finaliseLe?: string | null }; offres: Array<{ id: string }>; reprise?: boolean }>(`/marketplace/boutiques/${boutiqueId}/produits-complets`, { methode: 'POST', corps: {
        cleCreation,
        produit: {
          nom: values.nom.trim(), slug: slugify(values.nom), marque: values.marque.trim() || undefined, categorieId,
          ...(autres.filter((id) => id !== categorieId).length ? { categoriesSupplementaires: autres.filter((id) => id !== categorieId) } : {}),
          description: values.description.trim() || undefined, descriptionCourte: values.descriptionCourte.trim() || undefined, ficheTechnique: values.ficheTechnique.trim() || undefined,
        },
        vente: { etat: vente.etat, garantieMois: garantieSaisie, delaiMaxJours: Number(vente.delai) },
        variantes: variantesPourApi(variantes, suiviStock, axesVariantes),
      }, signal: controleur.signal })
      etape = 'vérification de la reprise après coupure'
      const contenuExistant = reprise ? await api<{ revisionOuverte?: { id: string } | null }>(`/marketplace/boutiques/${boutiqueId}/produits/${produit.id}/contenu`, { signal: controleur.signal }) : null
      if (reprise && (produit.finaliseLe || produit.statut === 'actif' || contenuExistant?.revisionOuverte)) {
        effacerBrouillon()
        setProgression('')
        setMessage(succes(produit.statut === 'actif' ? 'Ce produit était déjà en ligne : aucun doublon n’a été créé.' : 'Ce produit était déjà envoyé à la validation : aucun doublon n’a été créé.'))
        await onCree(produit.statut === 'actif')
        return
      }
      const images: Array<ImageFiche | undefined> = photos.map((photo) => photo.imageServeur)
      const progressionPhotos = new Map(photos.map((photo) => [photo.url, photo.imageServeur ? photo.fichier.size : 0]))
      const totalPhotos = photos.reduce((total, photo) => total + photo.fichier.size, 0)
      const afficherProgression = () => {
        const charges = [...progressionPhotos.values()].reduce((total, octets) => total + octets, 0)
        const pourcentage = totalPhotos ? Math.min(100, Math.round(charges / totalPhotos * 100)) : 100
        setPourcentageEnvoi(pourcentage)
        setProgression(`Photos : ${megaoctets(charges)} sur ${megaoctets(totalPhotos)} · ${pourcentage} %`)
      }
      let premiereErreur: { cause: unknown; photo: PhotoLocale; index: number } | null = null
      await traiterAvecConcurrence(photos, regles.images.envoisSimultanesMax, async (photo, index) => {
        if (photo.imageServeur || premiereErreur || controleur.signal.aborted) return
        etape = `envoi de la photo « ${photo.fichier.name} » (${index + 1}/${photos.length})`
        setEtatPhotos((actuels) => ({ ...actuels, [photo.url]: 'envoi' }))
        try {
          const corps = new FormData(); corps.append('fichier', photo.fichier)
          const imageServeur = await televerserApi<ImageFiche>(`/marketplace/boutiques/${boutiqueId}/produits/${produit.id}/images`, corps, {
            signal: controleur.signal,
            delaiMs: delaiEnvoiAdapte(photo.fichier.size),
            onProgression: (progressionPhoto: ProgressionEnvoi) => {
              const proportion = progressionPhoto.total ? progressionPhoto.charges / progressionPhoto.total : progressionPhoto.pourcentage / 100
              progressionPhotos.set(photo.url, Math.min(photo.fichier.size, Math.round(photo.fichier.size * proportion)))
              afficherProgression()
            },
          })
          images[index] = imageServeur
          progressionPhotos.set(photo.url, photo.fichier.size)
          afficherProgression()
          setPhotos((actuelles) => actuelles.map((actuelle) => actuelle.url === photo.url ? { ...actuelle, imageServeur } : actuelle))
          setEtatPhotos((actuels) => ({ ...actuels, [photo.url]: 'envoyee' }))
        } catch (cause) {
          if (!premiereErreur && !(cause instanceof DOMException && cause.name === 'AbortError')) premiereErreur = { cause, photo, index }
          setEtatPhotos((actuels) => ({ ...actuels, [photo.url]: cause instanceof DOMException && cause.name === 'AbortError' ? 'attente' : 'erreur' }))
          controleur.abort()
        }
      })
      if (premiereErreur) {
        const echec = premiereErreur as { cause: unknown; photo: PhotoLocale; index: number }
        const dejaEnvoyees = images.filter(Boolean).length
        const reprise = dejaEnvoyees === 1 ? 'La première photo est déjà conservée et ne sera pas renvoyée. ' : dejaEnvoyees > 1 ? `${dejaEnvoyees} photos sont déjà conservées et ne seront pas renvoyées. ` : ''
        throw new Error(`La photo « ${echec.photo.fichier.name} » (${echec.index + 1} sur ${photos.length}) n’a pas été envoyée. ${erreurActionnable(echec.cause, 'Le brouillon est conservé.')} ${reprise}Corrigez ce fichier ou votre connexion, puis reprenez l’envoi.`)
      }
      if (controleur.signal.aborted) throw new DOMException('Envoi annulé', 'AbortError')

      let clePdf: string | undefined = clePdfEnvoyee || undefined
      if (pdf && !clePdf) {
        etape = `envoi du PDF « ${pdf.name} »`
        setPourcentageEnvoi(0); setProgression(`PDF : 0 Mo sur ${megaoctets(pdf.size)} · 0 %`)
        try {
          const corps = new FormData(); corps.append('fichier', pdf)
          const depot = await televerserApi<{ cle: string }>(`/marketplace/boutiques/${boutiqueId}/produits/${produit.id}/fiche-technique`, corps, {
            signal: controleur.signal,
            delaiMs: delaiEnvoiAdapte(pdf.size),
            onProgression: ({ charges, total, pourcentage }) => { setPourcentageEnvoi(pourcentage); setProgression(`PDF : ${megaoctets(charges)} sur ${megaoctets(total || pdf.size)} · ${pourcentage} %`) },
          })
          clePdf = depot.cle
          setClePdfEnvoyee(depot.cle)
        } catch (cause) {
          if (cause instanceof DOMException && cause.name === 'AbortError') throw cause
          throw new Error(`Le PDF « ${pdf.name} » n’a pas été envoyé. ${erreurActionnable(cause, 'Les photos déjà envoyées sont conservées. Corrigez le PDF ou votre connexion, puis réessayez.')}`)
        }
      }
      if (images.length || values.metaTitre.trim() || values.metaDescription.trim()) {
        etape = 'finalisation de la galerie et des variantes'
        setProgression('Finalisation de la galerie et des variantes…')
        const associationsImages = variantes.some((variante) => variante.imageUrls.length > 0)
        const finalisation = await api<{ produit: { statut: string }; reprise?: boolean }>(`/marketplace/boutiques/${boutiqueId}/produits/${produit.id}/finaliser`, { methode: 'POST', corps: {
          metaTitre: values.metaTitre.trim() || undefined, metaDescription: values.metaDescription.trim() || undefined,
          descriptionCourte: values.descriptionCourte.trim() || undefined, ficheTechnique: values.ficheTechnique.trim() || undefined,
          ficheTechniquePdfCle: clePdf, images: images.map((photo, index) => ({
            imageId: photo!.id,
            texteAlternatif: `${values.nom.trim()}, photo ${index + 1}`,
            ...(associationsImages ? {
              offreIds: variantes.flatMap((variante, rang) => variante.imageUrls.includes(photos[index]!.url) && offres[rang] ? [offres[rang]!.id] : []),
              principalePourOffreIds: variantes.flatMap((variante, rang) => variante.imageUrls[0] === photos[index]!.url && offres[rang] ? [offres[rang]!.id] : []),
            } : {}),
          })),
        }, signal: controleur.signal })
        produit.statut = finalisation.produit.statut
      }
      // La revision de contenu active atomiquement le produit seulement apres
      // la publication de sa premiere image pour un vendeur autorise en direct.
      const enLigne = produit.statut === 'actif'
      effacerBrouillon()
      setProgression('')
      setMessage(succes(enLigne ? 'Produit, prix et médias en ligne.' : 'Produit, prix et médias envoyés à la validation de KatiMarket.')); await onCree(enLigne)
    } catch (cause) {
      setProgression('')
      if (cause instanceof DOMException && cause.name === 'AbortError') {
        setMessage(erreur('Envoi annulé. Le brouillon et les fichiers déjà reçus sont conservés ; cliquez sur « Reprendre l’envoi » lorsque vous êtes prêt.'))
        return
      }
      const detail = messageErreur(cause)
      setMessage(erreur(detail.startsWith('La photo') || detail.startsWith('Le PDF')
        ? detail
        : `Le problème se situe pendant la ${etape}. ${detail} Votre brouillon est conservé : vous pouvez réessayer sans recréer le produit.`))
    } finally {
      if (controleurEnvoi.current === controleur) controleurEnvoi.current = null
      setPending(false)
    }
  }

  function annulerEnvoi() {
    controleurEnvoi.current?.abort()
  }

  if (!verrou.pret) return <div className={styles.draftLock} role="status">Vérification de ce brouillon…</div>
  if (verrou.bloque) return <div className={styles.draftLock} role="alert"><div><strong>Ce brouillon est ouvert dans un autre onglet</strong><p>Pour éviter de mélanger deux versions, la modification est momentanément bloquée ici. Vous pouvez revenir au catalogue ou reprendre le brouillon dans cet onglet ; l’autre onglet passera alors en lecture seule.</p></div><div><button type="button" className={styles.primary} onClick={verrou.reprendreIci}>Reprendre dans cet onglet</button><button type="button" className={styles.secondary} onClick={onAnnuler}>Retour au catalogue</button></div></div>

  return <form className={styles.create} onSubmit={submit}>
    <div className={styles.createTop}><div><button type="button" className={styles.back} onClick={onAnnuler}>← Retour au catalogue</button><h3>Ajouter un produit</h3><p>Les informations saisies apparaissent immédiatement dans l’aperçu client.</p></div><small className={styles.draftStatus}>{brouillonEnregistreLe ? `Brouillon enregistré à ${new Date(brouillonEnregistreLe).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : 'Enregistrement automatique du brouillon'}</small></div>
    {erreurBrouillon ? <p className={styles.errorText} role="alert">{erreurBrouillon}</p> : null}
    <div className={styles.createGrid}>
      <div className={styles.formColumn}>
        <nav className={styles.checklist} aria-label="Éléments requis avant publication"><strong>Prêt à publier : {checklist.filter((item) => item.ok).length}/{checklist.length}</strong><div>{checklist.map((item) => <span key={item.id} data-complete={item.ok || undefined}><b aria-hidden>{item.ok ? '✓' : '○'}</b>{item.libelle}</span>)}</div></nav>
        {erreurCategories ? <div className={styles.retryPanel} role="alert"><span>{erreurCategories}</span><button type="button" onClick={reessayerCategories}>Réessayer le chargement</button></div> : null}
        <section className={styles.aiPanel} aria-labelledby="assistant-produit-titre">
          <div className={styles.aiHeading}>
            <span className={styles.aiMark} aria-hidden>✦</span>
            <div><p className={styles.aiEyebrow}>COPILOTE KATIMARKET</p><h4 id="assistant-produit-titre">Générer une fiche produit fiable</h4><p>Donnez la référence exacte et les faits connus. L’IA complète le titre, la catégorie, les descriptions, la fiche technique et le référencement.</p></div>
          </div>
          <label className={styles.aiContext}>Informations source à respecter
            <textarea rows={4} maxLength={6000} value={contexteIa} onChange={(event) => setContexteIa(event.target.value)} placeholder={'Ex. HP 16-an0008tx, Core Ultra 7, RAM 16 Go, SSD 1 To, écran 16 pouces. Copiez ici les caractéristiques du fournisseur ou de l’emballage.'} />
            <small>{contexteIa.length}/6000 · N’ajoutez que des informations que vous pouvez vérifier.</small>
          </label>
          <div className={styles.aiActions}>
            <button type="button" className={styles.aiGenerate} disabled={generationIa} aria-busy={generationIa || undefined} onClick={() => void genererFiche()}>{generationIa ? 'Génération de la fiche…' : '✦ Générer toute la fiche'}</button>
            {avantIa ? <button type="button" className={styles.aiUndo} onClick={annulerApplicationIa}>Annuler l’application</button> : null}
            <span>La fiche n’est jamais publiée automatiquement.</span>
          </div>
          {messageIa ? <p className={styles.aiStatus} role="status">{messageIa}</p> : null}
          {suggestionIa ? <div className={styles.aiReview} data-testid="assistant-produit-resultat"><div><strong>8 champs proposés et appliqués</strong><small>Photos, PDF, prix et stock restent sous votre contrôle.</small></div>{suggestionIa.pointsAValider.length ? <div className={styles.aiWarnings}><strong>À vérifier avant validation</strong><ul>{suggestionIa.pointsAValider.map((point) => <li key={point}>{point}</li>)}</ul></div> : <p className={styles.aiClean}>Aucun fait manquant signalé. Une relecture humaine reste requise.</p>}</div> : null}
        </section>
        <fieldset><legend><span>1</span>Informations produit</legend><div className={styles.fieldGrid}><label className={styles.full}>Nom du produit <em>{values.nom.length}/{regles.produit.nomMax}</em><input required minLength={regles.produit.nomMin} maxLength={regles.produit.nomMax} value={values.nom} onChange={(e) => setValues({ ...values, nom: e.target.value })} placeholder="Ex. Ordinateur portable HP Omen 16" /></label><label>Marque<input maxLength={regles.produit.marqueMax} value={values.marque} onChange={(e) => setValues({ ...values, marque: e.target.value })} placeholder="Ex. HP" /></label><label>Catégorie<select required value={values.categorie} onChange={(e) => setValues({ ...values, categorie: e.target.value, sousCategorie: '', accessoireCategorie: '' })}><option value="">Sélectionner…</option>{categories?.map((categorie) => <option key={categorie.id} value={categorie.id}>{categorie.nom}</option>)}</select></label>{racine?.sousCategories.length ? <label className={styles.full}>Sous-catégorie<select required value={values.sousCategorie} onChange={(e) => setValues({ ...values, sousCategorie: e.target.value, accessoireCategorie: '' })}><option value="">Sélectionner…</option>{racine.sousCategories.map((sous) => <option key={sous.id} value={sous.id}>{sous.nom}</option>)}</select></label> : null}{sousCategorie?.sousCategories?.length ? <label className={styles.full}>Catégorie d’accessoires <span>(facultatif)</span><select value={values.accessoireCategorie} onChange={(e) => setValues({ ...values, accessoireCategorie: e.target.value })}><option value="">Garder la sous-catégorie parente</option>{(sousCategorie.sousCategories ?? []).map((accessoire) => <option key={accessoire.id} value={accessoire.id}>{accessoire.nom}</option>)}</select></label> : null}</div>{garantie ? <p className={styles.categoryRule} data-testid="garantie-categorie">Garantie minimale de cette catégorie : <strong>{garantie.mois ? garantie.libelle : 'aucune'}</strong>.</p> : null}{erreurCategories ? <p className={styles.errorText}>{erreurCategories}</p> : null}</fieldset>
        <fieldset id="produit-medias"><legend><span>2</span>Médias <small>obligatoire</small></legend><p className={styles.help}>La première image devient le visuel principal · JPG, PNG, WebP ou HEIC · compression automatique · {megaoctets(regles.images.tailleMaxOctets)} maximum après préparation · {regles.images.maximum} images.</p><p className={styles.conseilPhotos} data-testid="conseil-photos">{CONSEIL_PHOTOS}</p><label className={styles.dropzone}>＋ Ajouter des photos (au moins une)<input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" multiple onChange={(e) => void choisirPhotos(e.currentTarget.files)} /></label>{avertissementsFichiers.map((avertissement) => <p key={avertissement} className={styles.errorText} role="alert">{avertissement}</p>)}{photos.length ? <div className={styles.thumbnails}>{photos.map((photo, index) => <figure key={photo.url} data-upload={etatPhotos[photo.url] ?? 'attente'} data-error={photo.erreurLecture || undefined}><img src={photo.url} alt="" onError={() => setPhotos((actuelles) => actuelles.map((element) => element.url === photo.url ? { ...element, erreurLecture: 'Cette image est illisible ou endommagée. Retirez-la et choisissez un autre fichier.' } : element))}/><button type="button" disabled={pending} onClick={() => retirerPhoto(index)} aria-label={`Retirer la photo ${index + 1}`}>×</button><figcaption>{photo.erreurLecture ? 'Illisible' : etatPhotos[photo.url] === 'preparation' ? 'Préparation…' : etatPhotos[photo.url] === 'envoi' ? 'Envoi…' : etatPhotos[photo.url] === 'envoyee' ? 'Envoyée ✓' : etatPhotos[photo.url] === 'erreur' ? 'À reprendre' : index === 0 ? 'Principale' : index + 1}</figcaption></figure>)}</div> : null}{photos.filter((photo) => photo.erreurLecture || photo.avertissement).map((photo) => <p key={photo.url} className={photo.erreurLecture ? styles.errorText : styles.avertissementPhoto} role={photo.erreurLecture ? 'alert' : 'status'}>{photo.fichier.name} : {photo.erreurLecture ?? photo.avertissement}</p>)}</fieldset>
        <fieldset><legend><span>3</span>Contenu</legend><label>Description courte <em>{values.descriptionCourte.length}/{regles.produit.descriptionCourteMax}</em><textarea minLength={regles.produit.descriptionCourteMin} maxLength={regles.produit.descriptionCourteMax} rows={3} value={values.descriptionCourte} onChange={(e) => setValues({ ...values, descriptionCourte: e.target.value })} placeholder="La promesse essentielle du produit en trois lignes." /></label><label>Description détaillée<textarea rows={5} maxLength={regles.produit.descriptionMax} value={values.description} onChange={(e) => setValues({ ...values, description: e.target.value })} placeholder="Usage, bénéfices et éléments de différenciation…" /></label><label>Fiche technique<textarea rows={6} maxLength={regles.produit.ficheTechniqueMax} value={values.ficheTechnique} onChange={(e) => setValues({ ...values, ficheTechnique: e.target.value })} placeholder={'Écran : 16 pouces\nMémoire : 16 Go\nStockage : SSD 1 To'} /></label><label>Fiche technique PDF <small>facultatif · PDF lisible · 25 Mo maximum</small><input type="file" accept="application/pdf" onChange={(e) => choisirPdf(e.currentTarget.files?.[0])} /></label>{pdf ? <p className={styles.fileReady} role="status">PDF prêt : {pdf.name}</p> : null}{erreurPdf ? <p className={styles.errorText} role="alert">{erreurPdf}</p> : null}</fieldset>
        <fieldset id="produit-prix" className={styles.fieldsetLarge}><legend><span>4</span>Prix et stock <small>obligatoire</small></legend><p className={styles.help}>{variantes.length === 1 ? 'Produit simple : complétez cette ligne. Si la catégorie propose une configuration, vous pouvez la renseigner pour générer automatiquement les variantes.' : `Produit à variantes : chaque version doit avoir un prix et peut recevoir sa configuration et ses propres images.`}{suiviStock ? ' La quantité initiale est facultative : si elle reste vide, le statut du stock décide de la disponibilité.' : ''}</p>{variantesSansImage ? <p className={styles.variantImageNotice} role="status">{variantesSansImage} variante(s) n’ont pas d’image spécifique. Elles utiliseront la photo principale commune. Pour afficher une autre photo lorsqu’un client choisit la variante, sélectionnez ses images sous sa ligne de prix.</p> : null}<PrixEtVariantes lignes={variantes} onChange={setVariantes} onAjouterPhotos={ajouterPhotosVariante} axes={axesVariantes} photos={photos} suiviStock={suiviStock} disabled={!canPublish || pending} afficherErreurs={afficherErreurs} maximum={regles.variantes.maximum} /></fieldset>
        <fieldset id="produit-vente"><legend><span>5</span>Vente <small>obligatoire</small></legend><div className={styles.fieldGrid}><label>État<select value={vente.etat} disabled={!canPublish} onChange={(e) => setVente({ ...vente, etat: e.target.value })}><option value="neuf">Neuf</option><option value="reconditionne">Reconditionné</option><option value="occasion">Occasion</option></select></label><label>Garantie (mois)<input inputMode="numeric" value={vente.garantie === '' ? String(garantieMinimale) : vente.garantie} disabled={!canPublish} onChange={(e) => setVente({ ...vente, garantie: e.target.value })} /></label><label>Délai de préparation<select value={vente.delai} disabled={!canPublish} onChange={(e) => setVente({ ...vente, delai: e.target.value })}>{Array.from({ length: regles.vente.delaiMaxJours + 1 }, (_, jours) => String(jours)).map((jours) => <option key={jours} value={jours}>{jours === '0' ? 'Le jour même' : `${jours} jour(s)`}</option>)}</select></label></div><p className={styles.help}>La livraison reprend les modes et les villes de votre boutique.{garantieMinimale ? ` Cette catégorie impose au moins ${libelleMois(garantieMinimale)} de garantie.` : ''}</p></fieldset>
        <fieldset><legend><span>6</span>Référencement</legend><label>Meta title <em>{values.metaTitre.length}/70</em><input maxLength={70} value={values.metaTitre} onChange={(e) => setValues({ ...values, metaTitre: e.target.value })} placeholder={values.nom || 'Titre visible sur Google'} /></label><label>Meta description <em>{values.metaDescription.length}/170</em><textarea rows={3} maxLength={170} value={values.metaDescription} onChange={(e) => setValues({ ...values, metaDescription: e.target.value })} /></label></fieldset>
        {/* Le bouton sous le formulaire (9 novembre 2026) : on envoie une fois tout rempli, le resultat s'affiche juste au-dessus. */}
        <div className={styles.envoiFiche}>
          <MessageRetour retour={message} className={styles.feedback} />
          {progression ? <div className={styles.uploadProgress} role="status"><progress max="100" value={pourcentageEnvoi} /><span>{progression}</span></div> : null}
          <div className={styles.uploadActions}>{pending ? <button type="button" className={styles.cancelUpload} onClick={annulerEnvoi}>Annuler l’envoi</button> : null}<button className={styles.primary} disabled={!canPublish || !cleCreation || pending}>{pending ? 'Envoi en cours…' : photos.some((photo) => photo.imageServeur) || clePdfEnvoyee ? 'Reprendre l’envoi' : direct ? 'Mettre en ligne' : 'Soumettre à la validation'}</button></div>
        </div>
      </div>
      <aside className={`${styles.preview} ${mobile ? styles.previewMobile : ''}`}>
        <header><div><strong>Aperçu client en direct</strong><small><i /> Non publié · mise à jour instantanée</small></div><div className={styles.device}><button type="button" aria-pressed={!mobile} onClick={() => setMobile(false)}>Ordinateur</button><button type="button" aria-pressed={mobile} onClick={() => setMobile(true)}>Mobile</button></div></header>
        <div className={styles.storePreview}>
          <div className={styles.previewImage}>{image ? <img src={image} alt="Aperçu principal du produit" /> : <span>Ajoutez une photo<br/><small>pour visualiser le produit</small></span>}</div>
          <div className={styles.previewCopy}><small className={styles.shopName}>▣ {nomBoutique}</small><h4>{values.nom || 'Nom de votre produit'}</h4><p className={styles.previewBrand}>{values.marque || 'Marque'} · {libelleCategorie}</p>{prixApercu ? <div className={styles.previewPrice}>{money(prixApercu)}{variantes.length > 1 ? <small> · {variantes.length} variantes</small> : null}</div> : <div className={styles.pricePlaceholder}>Indiquez un prix</div>}<p>{values.descriptionCourte || 'Votre description courte apparaîtra ici pour aider le client à comprendre le produit en quelques secondes.'}</p><button type="button" disabled>{variantes[0]?.devisUniquement ? 'Demander un devis' : 'Ajouter au panier'}</button></div>
          {lignes.length ? <dl className={styles.specs}>{lignes.map((ligne) => { const [nom, ...reste] = ligne.split(':'); return <div key={ligne}><dt>{nom}</dt><dd>{reste.join(':').trim() || '—'}</dd></div> })}</dl> : null}
        </div>
        <div className={styles.previewNote}><strong>{direct ? 'Publication immédiate' : 'Ce qui sera contrôlé'}</strong><p>{direct ? 'Fiche, photos, prix et variantes sont en ligne dès l’envoi. KatiMarket les contrôle ensuite et peut vous demander une correction.' : 'Fiche, photos, prix et variantes sont vérifiés ensemble par KatiMarket : tout est publié dès la validation.'}</p></div>
      </aside>
    </div>
  </form>
}

function ModificationLot({ boutiqueId, offres, onRetour, onRefresh }: { boutiqueId: string; offres: Offre[]; onRetour: () => void; onRefresh: () => Promise<void> }) {
  const [taille, setTaille] = useState<10 | 20>(10)
  const [page, setPage] = useState(1)
  const [recherche, setRecherche] = useState('')
  const [brouillons, setBrouillons] = useState<Record<string, BrouillonLot>>({})
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<Retour>(null)
  const filtrees = offres.filter((offre) => `${offre.produit.nom} ${offre.referenceVendeur} ${offre.libelleVariante ?? ''}`.toLowerCase().includes(recherche.toLowerCase()))
  const totalPages = Math.max(1, Math.ceil(filtrees.length / taille))
  const visibles = filtrees.slice((page - 1) * taille, page * taille)
  const modifiees = offres.filter((offre) => brouillons[offre.id] && !identique(brouillons[offre.id]!, valeursOffre(offre)))
  const nombreChangements = modifiees.reduce((total, offre) => {
    const avant = valeursOffre(offre); const apres = brouillons[offre.id]!
    return total + (Object.keys(avant) as Array<keyof BrouillonLot>).filter((champ) => avant[champ] !== apres[champ]).length
  }, 0)

  function changer(offre: Offre, champ: keyof BrouillonLot, valeur: string) {
    setBrouillons((actuels) => ({ ...actuels, [offre.id]: { ...(actuels[offre.id] ?? valeursOffre(offre)), [champ]: valeur } }))
  }

  function erreurLigne(offre: Offre) {
    const valeur = brouillons[offre.id] ?? valeursOffre(offre)
    const prix = Number(valeur.prix); const reference = valeur.prixReference ? Number(valeur.prixReference) : 0
    if (!Number.isInteger(prix) || prix < 1) return 'Prix invalide'
    if (reference && reference <= prix) return 'Le prix barré doit être supérieur'
    if (Number(valeur.minimum) < 1) return 'Minimum invalide'
    if (Number(valeur.delai) < 0 || Number(valeur.delai) > 3) return 'Le délai doit être de 3 jours maximum'
    return ''
  }

  async function enregistrer() {
    setMessage(null)
    const invalide = modifiees.find(erreurLigne)
    if (invalide) return setMessage(erreur(`${invalide.produit.nom} : ${erreurLigne(invalide)}.`))
    setPending(true)
    const echecs: string[] = []
    await Promise.all(modifiees.map(async (offre) => {
      const avant = valeursOffre(offre); const apres = brouillons[offre.id]!
      try {
        // Le statut remplace les quantites (6 novembre 2026) : applique tout de suite.
        if (avant.stock !== apres.stock) await api(`/marketplace/boutiques/${boutiqueId}/offres/${offre.id}/statut-stock`, { methode: 'POST', corps: { statutStock: apres.stock } })
        // Le prix et le prix barre sont publies tout de suite ; seuls le minimum et le delai passent en validation.
        if (avant.prix !== apres.prix || avant.prixReference !== apres.prixReference) {
          await api(`/marketplace/boutiques/${boutiqueId}/offres/${offre.id}/prix`, { methode: 'POST', corps: { prixFcfa: Number(apres.prix), prixReferenceFcfa: apres.prixReference ? Number(apres.prixReference) : null } })
        }
        const moderation = avant.minimum !== apres.minimum || avant.delai !== apres.delai
        if (moderation) {
          const base = offre.revisions[0]
          if (!base) throw new Error('Aucune version de référence disponible')
          if (REVISIONS_OUVERTES.includes(base.statut)) throw new Error('une modification est déjà en validation')
          await api(`/marketplace/boutiques/${boutiqueId}/offres/${offre.id}/revisions`, { methode: 'POST', corps: {
            titre: base.titre, description: base.description ?? undefined, prixFcfa: Number(apres.prix), prixReferenceFcfa: apres.prixReference ? Number(apres.prixReference) : undefined,
            etat: base.etat, garantieMois: base.garantieMois, modesLivraison: base.modesLivraison, villesLivraison: base.villesLivraison,
            delaiMaxJours: Number(apres.delai), quantiteMinimale: Number(apres.minimum), libelleVariante: base.libelleVariante ?? offre.libelleVariante ?? undefined,
            attributsVariante: base.attributsVariante ?? offre.attributsVariante ?? undefined,
          } })
        }
      } catch (cause) { echecs.push(`${offre.produit.nom} (${messageErreur(cause)})`) }
    }))
    await onRefresh()
    setBrouillons({}); setPending(false)
    setMessage(echecs.length ? erreur(`${modifiees.length - echecs.length} offre(s) enregistrée(s). Échecs : ${echecs.join(', ')}.`) : succes(`${modifiees.length} offre(s) enregistrée(s). Les prix et les statuts de stock sont publiés ; un minimum ou un délai modifié passe en validation.`))
  }

  return <div className={styles.bulk}>
    <div className={styles.bulkToolbar}><button type="button" className={styles.back} onClick={onRetour}>← Revenir à la liste</button><label className={styles.search}><span>⌕</span><input aria-label="Rechercher dans les offres" value={recherche} onChange={(e) => { setRecherche(e.target.value); setPage(1) }} placeholder="Produit, référence, variante…" /></label><div className={styles.pageSize}><span>Lignes :</span><button type="button" aria-pressed={taille === 10} onClick={() => { setTaille(10); setPage(1) }}>10</button><button type="button" aria-pressed={taille === 20} onClick={() => { setTaille(20); setPage(1) }}>20</button></div></div>
    <div className={styles.bulkInfo}><div><strong>Modification en lot</strong><p>Le statut du stock, le prix et le prix barré sont publiés immédiatement. Le minimum et le délai restent en validation jusqu’à la décision KatiMarket.</p></div><span>{filtrees.length} offre(s)</span></div>
    <div className={styles.bulkScroll}><table className={styles.bulkTable}><thead><tr><th>Produit / offre</th><th>Prix FCFA</th><th>Prix barré</th><th>Statut du stock</th><th>Minimum</th><th>Délai (3 j max.)</th><th>État</th></tr></thead><tbody>{visibles.map((offre) => {
      const valeur = brouillons[offre.id] ?? valeursOffre(offre); const modifiee = !identique(valeur, valeursOffre(offre)); const erreur = erreurLigne(offre)
      return <tr key={offre.id} data-modified={modifiee || undefined} data-error={Boolean(erreur) || undefined}><td><strong>{offre.produit.nom}</strong><small>{offre.referenceVendeur}{offre.libelleVariante ? ` · ${offre.libelleVariante}` : ''}</small></td><td><input aria-label={`Prix de ${offre.produit.nom}`} inputMode="numeric" value={valeur.prix} onChange={(e) => changer(offre, 'prix', e.target.value)} /></td><td><input aria-label={`Prix de référence de ${offre.produit.nom}`} inputMode="numeric" value={valeur.prixReference} onChange={(e) => changer(offre, 'prixReference', e.target.value)} /></td><td><select aria-label={`Statut du stock de ${offre.produit.nom}`} value={valeur.stock} onChange={(e) => changer(offre, 'stock', e.target.value)}>{STATUTS_STOCK.map((statut) => <option key={statut} value={statut}>{libelleStatutStock(statut)}</option>)}</select></td><td><input aria-label={`Minimum de ${offre.produit.nom}`} inputMode="numeric" value={valeur.minimum} onChange={(e) => changer(offre, 'minimum', e.target.value)} /></td><td><input aria-label={`Délai de ${offre.produit.nom}`} type="number" min="0" max="3" inputMode="numeric" value={valeur.delai} onChange={(e) => changer(offre, 'delai', e.target.value)} /></td><td>{erreur ? <span className={styles.rowError} title={erreur}>À corriger</span> : REVISIONS_OUVERTES.includes(offre.revisions[0]?.statut ?? '') ? <span className={styles.pending}>En validation</span> : <span className={styles.ready}>{modifiee ? 'Modifié' : 'Prêt'}</span>}</td></tr>
    })}</tbody></table></div>
    <div className={styles.pagination}><span>Page {page} sur {totalPages}</span><div><button type="button" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>←</button><button type="button" disabled={page === totalPages} onClick={() => setPage((p) => p + 1)}>→</button></div></div>
    <MessageRetour retour={message} className={styles.feedback} />
    <div className={styles.saveBar}><div><strong>{nombreChangements} modification(s) non enregistrée(s)</strong><small>Vous pouvez naviguer entre les pages sans perdre vos changements.</small></div><button type="button" className={styles.secondary} disabled={!modifiees.length || pending} onClick={() => setBrouillons({})}>Annuler les changements</button><button type="button" className={styles.primary} disabled={!modifiees.length || pending} onClick={() => void enregistrer()}>{pending ? 'Enregistrement…' : `Enregistrer ${nombreChangements} modification(s)`}</button></div>
  </div>
}
