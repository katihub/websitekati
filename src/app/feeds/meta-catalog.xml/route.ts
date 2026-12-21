import { lireOffresMarketplace, type OffreMarketplace } from '@/lib/marketplace-data'

export const dynamic = 'force-dynamic'

const TAILLE_PAGE = 60
const LIMITE_OFFRES = 10_000
const ORIGINE = 'https://www.katimarket.com'

function xml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function condition(etat: string | null): 'new' | 'used' | 'refurbished' | null {
  const normalise = etat?.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('fr')
  if (normalise === 'neuf' || normalise === 'new') return 'new'
  if (normalise === 'occasion' || normalise === 'used') return 'used'
  if (normalise === 'reconditionne' || normalise === 'refurbished') return 'refurbished'
  return null
}

function imageHttps(offre: OffreMarketplace): string | null {
  const value = offre.produit.images?.[0]?.url
  if (!value) return null
  try {
    const image = new URL(value)
    return image.protocol === 'https:' ? image.toString() : null
  } catch {
    return null
  }
}

function item(offre: OffreMarketplace): string | null {
  const prix = offre.prixFcfa
  const image = imageHttps(offre)
  const etat = condition(offre.etat)
  if (
    !offre.id
    || !offre.produit.slug
    || !offre.boutique.slug
    || !Number.isSafeInteger(prix)
    || prix === null
    || prix < 1
    || offre.devisUniquement
    || !image
    || !etat
  ) return null

  const variante = Object.entries(offre.attributsVariante ?? {})
    .map(([nom, valeur]) => `${nom.trim()}: ${valeur.trim()}`)
    .filter((valeur) => !valeur.endsWith(': '))
    .join(' · ')
  const titre = [offre.titre?.trim() || offre.produit.nom.trim(), variante].filter(Boolean).join(' — ')
  const description = (offre.produit.ficheTechnique?.trim() || offre.produit.nom.trim())
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const lien = new URL(
    `/marketplace/produits/${encodeURIComponent(offre.produit.slug)}?boutique=${encodeURIComponent(offre.boutique.slug)}`,
    ORIGINE,
  ).toString()
  const disponibilite = offre.disponible > 0
    && offre.statutStock !== 'rupture'
    && offre.statutStock !== 'reapprovisionnement'
    ? 'in stock'
    : 'out of stock'

  return [
    '  <item>',
    `    <g:id>${xml(offre.id)}</g:id>`,
    `    <g:title>${xml(titre.slice(0, 200))}</g:title>`,
    `    <g:description>${xml(description.slice(0, 5000))}</g:description>`,
    `    <g:availability>${disponibilite}</g:availability>`,
    `    <g:condition>${etat}</g:condition>`,
    `    <g:price>${prix} XAF</g:price>`,
    `    <g:link>${xml(lien)}</g:link>`,
    `    <g:image_link>${xml(image)}</g:image_link>`,
    ...(offre.produit.marque?.trim() ? [`    <g:brand>${xml(offre.produit.marque.trim().slice(0, 70))}</g:brand>`] : []),
    '  </item>',
  ].join('\n')
}

async function lireToutesLesOffres(): Promise<OffreMarketplace[]> {
  const premiere = await lireOffresMarketplace({ page: 1, taille: TAILLE_PAGE })
  if (premiere.indisponible) throw new Error('Le catalogue marketplace est indisponible.')

  const pages = premiere.pagination.pages
  const total = premiere.pagination.total
  if (
    !Number.isSafeInteger(pages)
    || pages < 1
    || !Number.isSafeInteger(total)
    || total < 0
    || total > LIMITE_OFFRES
    || pages > Math.ceil(LIMITE_OFFRES / TAILLE_PAGE)
  ) {
    throw new Error('La pagination du catalogue marketplace est invalide ou dépasse la limite du flux.')
  }

  const offres = [...premiere.offres]
  for (let debut = 2; debut <= pages; debut += 4) {
    const numeros = Array.from({ length: Math.min(4, pages - debut + 1) }, (_, index) => debut + index)
    const lot = await Promise.all(numeros.map((page) => lireOffresMarketplace({ page, taille: TAILLE_PAGE })))
    if (lot.some((resultat) => resultat.indisponible)) {
      throw new Error('Impossible de lire toutes les pages du catalogue marketplace.')
    }
    offres.push(...lot.flatMap((resultat) => resultat.offres))
  }
  return offres
}

export async function GET() {
  try {
    const offres = await lireToutesLesOffres()
    const items = offres.map(item).filter((value): value is string => value !== null)
    const flux = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
      '<channel>',
      '  <title>KatiMarket - Catalogue produits</title>',
      `  <link>${ORIGINE}</link>`,
      '  <description>Offres publiques disponibles sur KatiMarket</description>',
      ...items,
      '</channel>',
      '</rss>',
    ].join('\n')

    return new Response(flux, {
      headers: {
        'Content-Type': 'application/rss+xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=300',
      },
    })
  } catch (error) {
    console.error('[meta-catalog-feed] Impossible de generer le flux catalogue.', error)
    return new Response('Flux catalogue temporairement indisponible.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }
}
