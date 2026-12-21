import type { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'
import { lireOffresMarketplace } from '@/lib/marketplace-data'
import type { OffreMarketplace } from '@/lib/marketplace-data'
import { buildAccessoryRecommendationQuery } from '@/lib/marketplace-accessories'

import { MarketplaceProductDetail, type MarketplaceProduct } from '@/components/marketplace/MarketplaceProductDetail'

const API = process.env.NEXT_PUBLIC_API_URL ?? ''

async function chargerProduit(slug: string): Promise<MarketplaceProduct> {
  if (!API) throw new Error('NEXT_PUBLIC_API_URL est requis pour afficher le catalogue marketplace réel.')
  const reponse = await fetch(`${API}/v1/marketplace/produits/${encodeURIComponent(slug)}`, {
    next: { revalidate: 60 },
    headers: { Accept: 'application/json' },
  })
  if (reponse.status === 404) notFound()
  if (!reponse.ok) throw new Error(`Le catalogue KatiMarket a répondu ${reponse.status}.`)
  return reponse.json() as Promise<MarketplaceProduct>
}

/**
 * UNE ANCIENNE ADRESSE `?boutique=…` (6 novembre 2026) : chaque boutique a desormais
 * sa propre fiche. Si celle demandee appartient a une autre boutique, l'API rend
 * l'adresse de la fiche de cette boutique, que l'on suit (redirection permanente).
 */
async function adresseDeLaBoutique(slug: string, boutique: string): Promise<string | null> {
  if (!API) return null
  try {
    const reponse = await fetch(`${API}/v1/marketplace/produits/${encodeURIComponent(slug)}?boutique=${encodeURIComponent(boutique)}`, {
      next: { revalidate: 60 },
      headers: { Accept: 'application/json' },
    })
    if (!reponse.ok) return null
    const corps = await reponse.json() as { redirection?: unknown }
    return typeof corps.redirection === 'string' ? corps.redirection : null
  } catch {
    return null
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  try {
    const produit = await chargerProduit(slug)
    const titre = produit.metaTitre || `${produit.nom} — KatiMarket`
    const description = produit.metaDescription || produit.description || `Comparez les vendeurs vérifiés pour ${produit.nom} sur KatiMarket.`
    const image = produit.images?.[0]
    return {
      title: { absolute: titre },
      description,
      alternates: { canonical: `/marketplace/produits/${produit.slug}` },
      openGraph: { title: titre, description, type: 'website', images: image ? [{ url: image.url, alt: image.texteAlternatif ?? produit.nom }] : undefined },
    }
  } catch {
    return { title: { absolute: 'Produit — KatiMarket' } }
  }
}

export default async function ProduitMarketplacePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ boutique?: string }> }) {
  const { slug } = await params
  const { boutique: preferredShop } = await searchParams
  if (preferredShop) {
    const adresse = await adresseDeLaBoutique(slug, preferredShop)
    if (adresse && adresse !== slug) permanentRedirect(`/marketplace/produits/${encodeURIComponent(adresse)}?boutique=${encodeURIComponent(preferredShop)}`)
  }
  const produit = await chargerProduit(slug)
  const offreChoisie = produit.offres.find(offer =>
    offer.boutique.slug === preferredShop
    && offer.disponible > 0
    && offer.prixFcfa !== null,
  ) ?? produit.offres.find(offer => offer.disponible > 0 && offer.prixFcfa !== null) ?? produit.offres[0]
  const urlProduit = new URL(
    `/marketplace/produits/${encodeURIComponent(produit.slug)}`,
    'https://www.katimarket.com',
  ).toString()
  const offreStructuree = produit.offres
    .filter(offer => offer.prixFcfa !== null && offer.prixFcfa > 0 && !offer.devisUniquement)
    .map(offer => ({
      '@type': 'Offer',
      identifier: offer.id,
      url: `${urlProduit}?boutique=${encodeURIComponent(offer.boutique.slug)}`,
      priceCurrency: 'XAF',
      price: offer.prixFcfa,
      availability: offer.disponible > 0
        && offer.statutStock !== 'rupture'
        && offer.statutStock !== 'reapprovisionnement'
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      seller: { '@type': 'Organization', name: offer.boutique.nom },
    }))
  const donneesStructurees = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': urlProduit,
    name: produit.nom,
    description: produit.metaDescription || produit.description || produit.nom,
    sku: offreChoisie?.id ?? produit.id,
    ...(produit.marque ? { brand: { '@type': 'Brand', name: produit.marque } } : {}),
    ...(produit.images?.length ? {
      image: produit.images
        .map(image => image.url)
        .filter(image => image.startsWith('https://')),
    } : {}),
    ...(offreStructuree.length ? { offers: offreStructuree } : {}),
  }
  const jsonLd = JSON.stringify(donneesStructurees).replace(/</g, '\\u003c')
  let accessoires: OffreMarketplace[] = []
  const accessoryQuery = buildAccessoryRecommendationQuery(produit.categorieDetail?.id ? [produit.categorieDetail.id] : [], [slug])
  if (accessoryQuery) {
    try {
      const response = await fetch(`${API}/v1/marketplace/accessoires${accessoryQuery}`, { next: { revalidate: 30 }, headers: { Accept: 'application/json' } })
      if (response.ok) accessoires = await response.json() as OffreMarketplace[]
    } catch {
      accessoires = []
    }
  }
  const shops = [...new Set(produit.offres.map(offer => offer.boutique.slug))]
  const results = await Promise.all(shops.map(async boutique => {
    const data = await lireOffresMarketplace({ boutique, taille: 24 })
    return [boutique, data.offres.filter(offer => offer.produit.slug !== slug)] as const
  }))
  return <>
    {offreChoisie?.prixFcfa !== null && offreChoisie?.prixFcfa !== undefined ? <>
      <meta property="product:retailer_item_id" content={offreChoisie.id} />
      <meta property="product:price:amount" content={String(offreChoisie.prixFcfa)} />
      <meta property="product:price:currency" content="XAF" />
      <meta
        property="product:availability"
        content={offreChoisie.disponible > 0
          && offreChoisie.statutStock !== 'rupture'
          && offreChoisie.statutStock !== 'reapprovisionnement'
          ? 'in stock'
          : 'out of stock'}
      />
    </> : null}
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
    <MarketplaceProductDetail key={`${slug}:${preferredShop ?? ''}`} product={produit} preferredShop={preferredShop} recommendations={Object.fromEntries(results)} accessories={accessoires} />
  </>
}
