import { NextResponse } from 'next/server'

import { lireProduitsCatalogueEnPromotion } from '@/lib/catalogue-promotions'
import { lireOffresMarketplace } from '@/lib/marketplace-data'
import { hasShopDiscount } from '@/lib/shop-catalogue'

const TAILLE_LOT_PROMOTIONS = 100

export async function GET(requete: Request) {
  const params = new URL(requete.url).searchParams
  const page = Number(params.get('page') ?? 1)
  const pageCatalogue = Number(params.get('pageCatalogue') ?? 1)
  if (
    !Number.isInteger(page) || page < 0 || page > 10_000 ||
    !Number.isInteger(pageCatalogue) || pageCatalogue < 0 || pageCatalogue > 10_000
  ) {
    return NextResponse.json({ erreur: 'page invalide' }, { status: 400 })
  }

  const [liste, catalogue] = await Promise.all([
    page ? lireOffresMarketplace({ page, taille: TAILLE_LOT_PROMOTIONS, tri: 'recent' }) : null,
    pageCatalogue ? lireProduitsCatalogueEnPromotion(pageCatalogue) : null,
  ])
  const offresIndisponibles = Boolean(liste?.indisponible)
  const catalogueIndisponible = Boolean(catalogue?.indisponible)
  if ((!liste || offresIndisponibles) && (!catalogue || catalogueIndisponible)) {
    return NextResponse.json(
      { erreur: 'Les promotions sont momentanément indisponibles.' },
      { status: 502, headers: { 'cache-control': 'no-store' } },
    )
  }

  return NextResponse.json(
    {
      offres: liste && !offresIndisponibles
        ? liste.offres.filter((offre) => offre.disponible > 0 && hasShopDiscount(offre))
        : [],
      pageSuivante: liste && !offresIndisponibles && liste.pagination.page < liste.pagination.pages
        ? liste.pagination.page + 1
        : page && offresIndisponibles ? page : null,
      offresIndisponibles: liste ? offresIndisponibles : null,
      produits: catalogue && !catalogueIndisponible ? catalogue.produits : [],
      pageCatalogueSuivante: catalogue && !catalogueIndisponible
        ? catalogue.pageSuivante
        : pageCatalogue && catalogueIndisponible ? pageCatalogue : null,
      catalogueIndisponible: catalogue ? catalogueIndisponible : null,
    },
    { headers: { 'cache-control': 'public, max-age=30, s-maxage=30, stale-while-revalidate=120' } },
  )
}
