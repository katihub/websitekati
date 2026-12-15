import 'server-only'

import { createHash } from 'node:crypto'

import { googleMerchantAccessToken } from '@/lib/google-merchant-auth'
import type { ListeOffresMarketplace, OffreMarketplace } from '@/lib/marketplace-data'

const API = 'https://merchantapi.googleapis.com'
const DELAI_CATALOGUE_MS = 15_000
const LANGUE = 'fr'
const PAYS = 'CM'
const DEVISE = 'XAF'
const LABEL_FLUX = 'CM'
const TAILLE_PAGE = 100
const LIMITE_OFFRES = 10_000
const CONCURRENCE = 4
const PREFIXE_OFFRE = 'km-'
const DELAI_MS = 15_000

type JsonObject = Record<string, unknown>
type ProductInput = {
  offerId: string
  contentLanguage: string
  feedLabel: string
  productAttributes: JsonObject
}

type ProductRecord = {
  offerId?: string
  dataSource?: string
  contentLanguage?: string
  feedLabel?: string
}

export class GoogleMerchantSyncError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message)
    this.name = 'GoogleMerchantSyncError'
  }
}

function isJsonObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function identifier(offerId: string): string {
  return `${PREFIXE_OFFRE}${createHash('sha256').update(offerId).digest('hex').slice(0, 32)}`
}

function urlHttps(value: string | null | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

function etatGoogle(etat: string | null): 'NEW' | 'USED' | 'REFURBISHED' | null {
  const normalise = etat?.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('fr')
  if (normalise === 'neuf' || normalise === 'new') return 'NEW'
  if (normalise === 'occasion' || normalise === 'used') return 'USED'
  if (normalise === 'reconditionne' || normalise === 'refurbished') return 'REFURBISHED'
  return null
}

function productInput(offre: OffreMarketplace): ProductInput | null {
  const prix = offre.prixFcfa
  const image = urlHttps(offre.produit.images?.[0]?.url)
  const condition = etatGoogle(offre.etat)
  if (
    !offre.id
    || !offre.produit.slug
    || !offre.produit.nom.trim()
    || !offre.boutique.slug
    || !Number.isSafeInteger(prix)
    || prix === null
    || prix < 1
    || offre.devisUniquement
    || !image
    || !condition
  ) return null

  const variant = Object.entries(offre.attributsVariante ?? {})
    .map(([name, value]) => `${name.trim()}: ${value.trim()}`)
    .filter((value) => !value.endsWith(': '))
    .join(' · ')
  const title = [offre.titre?.trim() || offre.produit.nom.trim(), variant]
    .filter(Boolean)
    .join(' — ')
    .slice(0, 150)
  const description = (offre.produit.ficheTechnique?.trim() || offre.produit.nom.trim())
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 5000)
  const link = new URL(
    `/marketplace/produits/${encodeURIComponent(offre.produit.slug)}?boutique=${encodeURIComponent(offre.boutique.slug)}`,
    'https://www.katimarket.com',
  ).toString()
  const additionalImages = [...new Set(
    (offre.produit.images ?? []).slice(1).map((photo) => urlHttps(photo.url)).filter((url): url is string => url !== null),
  )].slice(0, 10)
  const availability = offre.disponible > 0 && offre.statutStock !== 'rupture' && offre.statutStock !== 'reapprovisionnement'
    ? 'IN_STOCK'
    : 'OUT_OF_STOCK'

  return {
    offerId: identifier(offre.id),
    contentLanguage: LANGUE,
    feedLabel: LABEL_FLUX,
    productAttributes: {
      title,
      description,
      link,
      imageLink: image,
      ...(additionalImages.length ? { additionalImageLinks: additionalImages } : {}),
      availability,
      price: { amountMicros: (prix * 1_000_000).toString(), currencyCode: DEVISE },
      condition,
      ...(offre.produit.marque?.trim() ? { brand: offre.produit.marque.trim().slice(0, 70) } : {}),
      shipping: [{ country: PAYS }],
    },
  }
}

async function lireToutesLesOffres(): Promise<OffreMarketplace[]> {
  const base = (
    process.env.GOOGLE_MERCHANT_CATALOG_API_URL
    || process.env.NEXT_PUBLIC_API_URL
    || ''
  ).trim().replace(/\/+$/, '')
  let baseUrl: URL
  try {
    baseUrl = new URL(base)
    if (!['http:', 'https:'].includes(baseUrl.protocol) || baseUrl.username || baseUrl.password) {
      throw new Error('invalid_url')
    }
  } catch {
    throw new GoogleMerchantSyncError(
      'URL du catalogue invalide. Configurez GOOGLE_MERCHANT_CATALOG_API_URL avec l’URL interne du backend Coolify.',
      503,
    )
  }

  const sharedSecret = process.env.REVALIDATION_SECRET?.trim()
  if (!sharedSecret) {
    throw new GoogleMerchantSyncError('REVALIDATION_SECRET est absent de la configuration du service de synchronisation.', 503)
  }
  const headers: Record<string, string> = { Accept: 'application/json' }
  headers['x-secret-service'] = sharedSecret

  async function lirePage(page: number): Promise<ListeOffresMarketplace> {
    const url = new URL('/v1/marketplace/offres', baseUrl)
    url.searchParams.set('page', String(page))
    url.searchParams.set('taille', String(TAILLE_PAGE))
    let response: Response
    try {
      response = await fetch(url, {
        headers,
        cache: 'no-store',
        signal: AbortSignal.timeout(DELAI_CATALOGUE_MS),
      })
    } catch (error) {
      throw new GoogleMerchantSyncError(
        `Connexion au backend catalogue impossible : ${error instanceof Error ? error.message : String(error)}.`,
        503,
      )
    }
    if (!response.ok) {
      const detail = response.headers.get('cf-mitigated') === 'challenge'
        ? 'Cloudflare bloque la requête serveur; configurez GOOGLE_MERCHANT_CATALOG_API_URL sur le réseau interne Coolify.'
        : `le backend a répondu HTTP ${response.status}.`
      throw new GoogleMerchantSyncError(`Lecture du catalogue impossible : ${detail}`, 503)
    }
    let body: unknown
    try {
      body = await response.json()
    } catch {
      throw new GoogleMerchantSyncError('Le backend a renvoyé un JSON de catalogue invalide.', 502)
    }
    if (
      body === null
      || typeof body !== 'object'
      || !('offres' in body)
      || !Array.isArray(body.offres)
      || !('pagination' in body)
      || body.pagination === null
      || typeof body.pagination !== 'object'
    ) {
      throw new GoogleMerchantSyncError('La réponse du catalogue ne respecte pas le format attendu.', 502)
    }
    return body as ListeOffresMarketplace
  }

  const premiere = await lirePage(1)
  if (premiere.indisponible) throw new GoogleMerchantSyncError('Le catalogue KatiMarket est indisponible.', 503)
  const pages = premiere.pagination.pages
  const total = premiere.pagination.total
  if (!Number.isSafeInteger(pages) || pages < 1 || !Number.isSafeInteger(total) || total < 0) {
    throw new GoogleMerchantSyncError('La pagination du catalogue KatiMarket est invalide.', 502)
  }
  if (total > LIMITE_OFFRES || pages > Math.ceil(LIMITE_OFFRES / TAILLE_PAGE)) {
    throw new GoogleMerchantSyncError(`Le catalogue dépasse la limite de sécurité de ${LIMITE_OFFRES} offres par synchronisation.`, 413)
  }

  const offres = [...premiere.offres]
  for (let debut = 2; debut <= pages; debut += 4) {
    const lot = await Promise.all(
      Array.from({ length: Math.min(4, pages - debut + 1) }, (_, index) =>
        lirePage(debut + index),
      ),
    )
    if (lot.some((page) => page.indisponible)) {
      throw new GoogleMerchantSyncError('Une page du catalogue KatiMarket n’a pas pu être lue; aucune suppression ne sera effectuée.', 503)
    }
    offres.push(...lot.flatMap((page) => page.offres))
  }
  if (offres.length !== total) {
    throw new GoogleMerchantSyncError('La lecture du catalogue KatiMarket est incomplète; aucune synchronisation ne sera appliquée.', 503)
  }
  return offres
}

async function lireJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

function messageErreur(body: unknown): string {
  if (isJsonObject(body) && isJsonObject(body.error) && typeof body.error.message === 'string') {
    return body.error.message
  }
  return 'Google Merchant API a refusé la requête.'
}

async function googleRequest(path: string, token: string, init: RequestInit = {}): Promise<unknown> {
  let lastStatus = 0
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(DELAI_MS),
    })
    const body = await lireJson(response)
    if (response.ok) return body
    lastStatus = response.status
    if (response.status !== 429 && response.status < 500) {
      throw new GoogleMerchantSyncError(messageErreur(body), response.status)
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)))
  }
  throw new GoogleMerchantSyncError(`Google Merchant API reste indisponible (HTTP ${lastStatus}).`, 502)
}

async function enLots<T>(
  elements: readonly T[],
  operation: (element: T) => Promise<void>,
): Promise<{ reussis: number; echecs: number }> {
  let cursor = 0
  let reussis = 0
  let echecs = 0
  await Promise.all(Array.from({ length: Math.min(CONCURRENCE, elements.length) }, async () => {
    while (cursor < elements.length) {
      const index = cursor
      cursor += 1
      try {
        await operation(elements[index])
        reussis += 1
      } catch (error) {
        echecs += 1
        console.error(`[google-merchant-sync] opération ${index + 1} échouée: ${error instanceof Error ? error.message : 'erreur inconnue'}`)
      }
    }
  }))
  return { reussis, echecs }
}

async function lireProduitsDeLaSource(accountId: string, sourceId: string, token: string): Promise<ProductRecord[]> {
  const parent = `accounts/${accountId}`
  const sourceName = `${parent}/dataSources/${sourceId}`
  const products: ProductRecord[] = []
  let pageToken = ''
  do {
    const query = new URLSearchParams({ pageSize: '1000' })
    if (pageToken) query.set('pageToken', pageToken)
    const body = await googleRequest(`/products/v1/${parent}/products?${query}`, token)
    if (!isJsonObject(body)) throw new GoogleMerchantSyncError('Réponse produits Merchant API invalide.')
    const page = Array.isArray(body.products) ? body.products : []
    for (const product of page) {
      if (isJsonObject(product) && product.dataSource === sourceName) {
        products.push(product as ProductRecord)
      }
    }
    pageToken = typeof body.nextPageToken === 'string' ? body.nextPageToken : ''
    if (products.length > LIMITE_OFFRES) {
      throw new GoogleMerchantSyncError('La source Merchant contient trop de produits pour une synchronisation sûre.', 413)
    }
  } while (pageToken)
  return products
}

export async function synchroniserCatalogueMerchant(): Promise<{
  lues: number
  eligibles: number
  ignorees: number
  publiees: number
  supprimees: number
}> {
  const accountId = process.env.GOOGLE_MERCHANT_ACCOUNT_ID?.trim() ?? ''
  const sourceId = process.env.GOOGLE_MERCHANT_DATA_SOURCE_ID?.trim() ?? ''
  if (!/^\d+$/.test(accountId) || !/^\d+$/.test(sourceId)) {
    throw new GoogleMerchantSyncError('GOOGLE_MERCHANT_ACCOUNT_ID ou GOOGLE_MERCHANT_DATA_SOURCE_ID est absent ou invalide.', 503)
  }

  const offers = await lireToutesLesOffres()
  if (!offers.length) {
    console.error('[google-merchant-sync] catalogue vide; aucune modification Merchant Center appliquée')
    return { lues: 0, eligibles: 0, ignorees: 0, publiees: 0, supprimees: 0 }
  }
  const byId = new Map<string, ProductInput>()
  for (const offre of offers) {
    const input = productInput(offre)
    if (input) byId.set(input.offerId, input)
  }
  const eligible = [...byId.values()]
  if (!eligible.length) {
    console.error('[google-merchant-sync] aucune offre éligible; aucune modification Merchant Center appliquée')
    return { lues: offers.length, eligibles: 0, ignorees: offers.length, publiees: 0, supprimees: 0 }
  }
  const token = await googleMerchantAccessToken()
  const currentProducts = await lireProduitsDeLaSource(accountId, sourceId, token)
  const currentIds = new Set(eligible.map((product) => product.offerId))
  const stale = currentProducts.filter((product) =>
    typeof product.offerId === 'string'
    && product.offerId.startsWith(PREFIXE_OFFRE)
    && !currentIds.has(product.offerId),
  )

  const inserted = await enLots(eligible, async (product) => {
    const query = new URLSearchParams({ dataSource: `accounts/${accountId}/dataSources/${sourceId}` })
    await googleRequest(`/products/v1/accounts/${accountId}/productInputs:insert?${query}`, token, {
      method: 'POST',
      body: JSON.stringify(product),
    })
  })
  if (inserted.echecs) {
    throw new GoogleMerchantSyncError(`Synchronisation partielle : ${inserted.reussis} offres envoyées, ${inserted.echecs} en échec; les anciennes offres sont conservées.`, 502)
  }

  const deleted = await enLots(stale, async (product) => {
    if (!product.offerId || !product.contentLanguage || !product.feedLabel) {
      throw new Error('Identifiant de produit incomplet.')
    }
    const key = Buffer.from(`${product.contentLanguage}~${product.feedLabel}~${product.offerId}`).toString('base64url')
    const query = new URLSearchParams({ dataSource: `accounts/${accountId}/dataSources/${sourceId}` })
    await googleRequest(`/products/v1/accounts/${accountId}/productInputs/${key}?${query}`, token, { method: 'DELETE' })
  })
  if (deleted.echecs) {
    throw new GoogleMerchantSyncError(`Produits actifs synchronisés, mais ${deleted.echecs} anciennes offres n’ont pas pu être retirées.`, 502)
  }

  return {
    lues: offers.length,
    eligibles: eligible.length,
    ignorees: offers.length - eligible.length,
    publiees: inserted.reussis,
    supprimees: deleted.reussis,
  }
}
