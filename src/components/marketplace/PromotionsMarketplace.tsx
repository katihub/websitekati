'use client'

import { useState } from 'react'
import Link from 'next/link'

import type { OffreMarketplace } from '@/lib/marketplace-data'
import type { CarteProduit } from '@/types/catalogue'
import { ProductGrid } from '@/components/product/ProductGrid'
import { CatalogueProductCard } from './CatalogueProductCard'
import { ShopIcon } from './ShopIcon'
import styles from './promotions.module.css'

type LotPromotions = {
  offres: OffreMarketplace[]
  pageSuivante: number | null
  offresIndisponibles: boolean | null
  produits: CarteProduit[]
  pageCatalogueSuivante: number | null
  catalogueIndisponible: boolean | null
}

export function PromotionsMarketplace({
  offresInitiales,
  pageInitiale,
  indisponible,
  produitsInitiaux,
  pageCatalogueInitiale,
  catalogueIndisponibleInitial,
  rubrique = 'promotions',
}: {
  offresInitiales: OffreMarketplace[]
  pageInitiale: number | null
  indisponible: boolean
  produitsInitiaux: CarteProduit[]
  pageCatalogueInitiale: number | null
  catalogueIndisponibleInitial: boolean
  rubrique?: 'promotions' | 'soldes'
}) {
  const titre = rubrique === 'soldes' ? 'Soldes' : 'Promotions'
  const offreLabel = rubrique === 'soldes' ? 'en solde' : 'en promotion'
  const titreAction = rubrique === 'soldes' ? 'soldes' : 'promotions'
  const [offres, setOffres] = useState(offresInitiales)
  const [pageSuivante, setPageSuivante] = useState(pageInitiale)
  const [produits, setProduits] = useState(produitsInitiaux)
  const [pageCatalogueSuivante, setPageCatalogueSuivante] = useState(pageCatalogueInitiale)
  const [chargement, setChargement] = useState(false)
  const [erreur, setErreur] = useState('')
  const [offresIndisponibles, setOffresIndisponibles] = useState(indisponible)
  const [catalogueIndisponible, setCatalogueIndisponible] = useState(catalogueIndisponibleInitial)

  async function chargerSuite() {
    if ((pageSuivante === null && pageCatalogueSuivante === null) || chargement) return
    setChargement(true)
    setErreur('')
    try {
      const params = new URLSearchParams({
        page: String(pageSuivante ?? 0),
        pageCatalogue: String(pageCatalogueSuivante ?? 0),
      })
      const reponse = await fetch(`/api/promotions?${params}`, { headers: { Accept: 'application/json' } })
      if (!reponse.ok) {
        const resultat = await reponse.json() as { erreur?: string }
        throw new Error(resultat.erreur ?? `Les ${titreAction} suivants sont momentanément indisponibles.`)
      }
      const lot = await reponse.json() as LotPromotions
      setOffres((actuelles) => [...actuelles, ...lot.offres])
      setPageSuivante(lot.pageSuivante)
      if (lot.offresIndisponibles !== null) setOffresIndisponibles(lot.offresIndisponibles)
      setProduits((actuels) => [...actuels, ...lot.produits])
      setPageCatalogueSuivante(lot.pageCatalogueSuivante)
      if (lot.catalogueIndisponible !== null) setCatalogueIndisponible(lot.catalogueIndisponible)
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : `Les ${titreAction} suivantes n’ont pas pu être chargées.`)
    } finally {
      setChargement(false)
    }
  }

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <nav className={styles.breadcrumb} aria-label="Fil d’Ariane">
          <Link href="/">Accueil</Link><span>›</span><span aria-current="page">{titre}</span>
        </nav>
        <header className={styles.hero}>
          <ShopIcon name="tag" />
          <div>
            <p className={styles.eyebrow}>Catalogue et boutiques</p>
            <h1>{titre}</h1>
            <p>Retrouvez les produits du catalogue et les offres des boutiques avec une remise active.</p>
          </div>
        </header>

        {catalogueIndisponible ? (
          <p className={styles.error} role="status">Les produits du catalogue sont momentanément indisponibles.</p>
        ) : produits.length ? (
          <>
            <h2 className={styles.sectionTitle}>Produits du catalogue {offreLabel}</h2>
            <p className={styles.count}>{produits.length} produit{produits.length > 1 ? 's' : ''} {offreLabel}</p>
            <ProductGrid products={produits} columns={5} />
          </>
        ) : null}
        {!offresIndisponibles && offres.length ? (
          <>
            <h2 className={styles.sectionTitle}>Offres des boutiques {offreLabel}</h2>
            <p className={styles.count}>{offres.length} offre{offres.length > 1 ? 's' : ''} {offreLabel}</p>
            <section className={styles.grid} aria-label={`Offres ${offreLabel}`}>
              {offres.map((offre) => <CatalogueProductCard key={offre.id} offer={offre} />)}
            </section>
          </>
        ) : null}
        {offresIndisponibles ? (
          <p className={styles.error} role="status">Les offres des boutiques sont momentanément indisponibles.</p>
        ) : null}
        {!produits.length && !offres.length && !catalogueIndisponible && !offresIndisponibles ? (
          <section className={styles.empty}>
            <ShopIcon name="tag" />
            <h2>Aucune remise trouvée pour le moment</h2>
            <p>Les produits et offres apparaîtront ici lorsqu’une remise sera active.</p>
          </section>
        ) : null}

        {erreur ? <p className={styles.error} role="alert">{erreur}</p> : null}
        {pageSuivante !== null || pageCatalogueSuivante !== null ? (
          <button className={styles.more} type="button" onClick={() => void chargerSuite()} disabled={chargement}>
            {chargement ? `Recherche des ${titreAction}…` : catalogueIndisponible || offresIndisponibles ? 'Réessayer' : (offres.length || produits.length) ? `Voir plus de ${titreAction}` : `Chercher les ${titreAction} suivantes`}
          </button>
        ) : !catalogueIndisponible && !offresIndisponibles && (produits.length || offres.length) ? (
          <p className={styles.end}>Vous avez vu toutes les remises disponibles.</p>
        ) : null}
      </div>
    </main>
  )
}
