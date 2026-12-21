import { isIP } from 'node:net'
import { META_PIXEL_ID } from '@/constants/meta-pixel'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const META_GRAPH_API_VERSION = 'v24.0'
const MAX_BODY_LENGTH = 8_192
const ALLOWED_HOSTS = new Set(['katimarket.com', 'www.katimarket.com'])
const MAX_VALUE = 1_000_000_000

type AddToCartPayload = {
  event_id: string
  event_source_url: string
  content_ids: string[]
  content_name: string
  value: number
  currency: 'XAF'
}

function isAllowedUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2_048) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && ALLOWED_HOSTS.has(url.hostname)
  } catch {
    return false
  }
}

function validPayload(value: unknown): value is AddToCartPayload {
  if (typeof value !== 'object' || value === null) return false
  const payload = value as Record<string, unknown>
  return typeof payload.event_id === 'string'
    && /^[\w-]{16,128}$/.test(payload.event_id)
    && isAllowedUrl(payload.event_source_url)
    && Array.isArray(payload.content_ids)
    && payload.content_ids.length === 1
    && payload.content_ids.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 100)
    && typeof payload.content_name === 'string'
    && payload.content_name.trim().length > 0
    && payload.content_name.length <= 200
    && typeof payload.value === 'number'
    && Number.isFinite(payload.value)
    && payload.value >= 0
    && payload.value <= MAX_VALUE
    && payload.currency === 'XAF'
}

function lireCookie(request: Request, nom: string): string | undefined {
  const entree = request.headers.get('cookie')?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${nom}=`))
  const valeur = entree?.slice(nom.length + 1)
  return valeur && valeur.length <= 500 ? valeur : undefined
}

function lireIpVisiteur(request: Request): string | undefined {
  const cloudflareIp = request.headers.get('cf-connecting-ip')?.trim()
  if (cloudflareIp && isIP(cloudflareIp)) return cloudflareIp

  return request.headers.get('x-forwarded-for')
    ?.split(',')
    .map((candidate) => candidate.trim())
    .find((candidate) => isIP(candidate))
}

export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if (!origin || !isAllowedUrl(origin)) {
    return Response.json({ message: 'Origine non autorisée.' }, { status: 403 })
  }

  const body = await request.text()
  if (body.length > MAX_BODY_LENGTH) {
    return Response.json({ message: 'Requête trop volumineuse.' }, { status: 413 })
  }

  let payload: unknown
  try {
    payload = JSON.parse(body)
  } catch {
    return Response.json({ message: 'Corps JSON invalide.' }, { status: 400 })
  }
  if (!validPayload(payload)) {
    return Response.json({ message: 'Événement AddToCart invalide.' }, { status: 400 })
  }

  const accessToken = process.env.META_CONVERSIONS_API_ACCESS_TOKEN?.trim()
  if (!accessToken) {
    console.error('[meta-capi] META_CONVERSIONS_API_ACCESS_TOKEN absent.')
    return Response.json({ message: 'API Conversions Meta non configurée.' }, { status: 503 })
  }

  const clientIp = lireIpVisiteur(request)
  const userAgent = request.headers.get('user-agent')?.slice(0, 1_000)
  const userData: Record<string, string> = {}
  if (clientIp) userData.client_ip_address = clientIp
  if (userAgent) userData.client_user_agent = userAgent
  const fbp = lireCookie(request, '_fbp')
  const fbc = lireCookie(request, '_fbc')
  if (fbp) userData.fbp = fbp
  if (fbc) userData.fbc = fbc

  const event = {
    event_name: 'AddToCart',
    event_time: Math.floor(Date.now() / 1_000),
    event_id: payload.event_id,
    action_source: 'website',
    event_source_url: payload.event_source_url,
    user_data: userData,
    custom_data: {
      content_ids: payload.content_ids,
      content_type: 'product',
      content_name: payload.content_name,
      value: payload.value,
      currency: payload.currency,
    },
  }
  const form = new URLSearchParams({
    access_token: accessToken,
    data: JSON.stringify([event]),
  })

  let response: Response
  try {
    response = await fetch(`https://graph.facebook.com/${META_GRAPH_API_VERSION}/${META_PIXEL_ID}/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form,
      signal: AbortSignal.timeout(8_000),
      cache: 'no-store',
    })
  } catch {
    console.error('[meta-capi] Connexion à Meta impossible.')
    return Response.json({ message: 'Connexion à Meta impossible.' }, { status: 502 })
  }

  let result: { error?: unknown }
  try {
    result = await response.json() as { error?: unknown }
  } catch {
    console.error(`[meta-capi] Réponse Meta illisible (HTTP ${response.status}).`)
    return Response.json({ message: 'Réponse Meta invalide.' }, { status: 502 })
  }
  if (!response.ok || result.error) {
    console.error(`[meta-capi] Meta a refusé AddToCart (HTTP ${response.status}).`)
    return Response.json({ message: 'Meta a refusé l’événement AddToCart.' }, { status: 502 })
  }

  return new Response(null, { status: 204 })
}
