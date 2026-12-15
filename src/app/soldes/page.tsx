import type { Metadata } from 'next'

import { lireProduitsCatalogueEnPromotion } from '@/lib/catalogue-promotions'
import { lireOffresMarketplace } from '@/lib/marketplace-data'
import { hasShopDiscount } from '@/lib/shop-catalogue'
import { PromotionsMarketplace } from '@/components/marketplace/PromotionsMarketplace'

const TAILLE_LOT_SOLDES = 100

export const metadata: Metadata = {
  title: 'Soldes KatiMarket',
  description: 'Découvrez les produits et les offres des boutiques actuellement en solde sur KatiMarket.',
}

export default async function SoldesPage() {
  const [liste, catalogue] = await Promise.all([
    lireOffresMarketplace({ page: 1, taille: TAILLE_LOT_SOLDES, tri: 'recent' }),
    lireProduitsCatalogueEnPromotion(1),
  ])
  const soldes = liste.offres.filter((offre) => offre.disponible > 0 && hasShopDiscount(offre))
  const pageSuivante = liste.indisponible
    ? 1
    : liste.pagination.page < liste.pagination.pages ? liste.pagination.page + 1 : null

  return (
    <PromotionsMarketplace
      offresInitiales={soldes}
      pageInitiale={pageSuivante}
      indisponible={Boolean(liste.indisponible)}
      produitsInitiaux={catalogue.produits}
      pageCatalogueInitiale={catalogue.pageSuivante}
      catalogueIndisponibleInitial={catalogue.indisponible}
      rubrique="soldes"
    />
  )
}
