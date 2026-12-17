import 'server-only'

import { lireListe } from '@/lib/catalogue-en-direct'
export const TAILLE_PAGE_CATALOGUE_PROMOTIONS = 24

export async function lireProduitsCatalogueEnPromotion(page: number) {
  try {
    const liste = await lireListe(
      { remise: true, tri: 'remise', page, parPage: TAILLE_PAGE_CATALOGUE_PROMOTIONS },
      'vitrine',
    )
    if (!liste) throw new Error('La liste des produits en promotion est introuvable.')

    return {
      produits: [...liste.produits],
      pageSuivante: liste.page < liste.pages ? liste.page + 1 : null,
      indisponible: false,
    }
  } catch (error) {
    console.error('[promotions] Impossible de lire les remises du catalogue historique.', error)
    return { produits: [], pageSuivante: page, indisponible: true }
  }
}
