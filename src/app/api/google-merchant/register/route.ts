import { timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'

import { googleMerchantAccessToken } from '@/lib/google-merchant-auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const REGISTER_URL = 'https://merchantapi.googleapis.com/accounts/v1/accounts'
const REQUEST_TIMEOUT_MS = 15_000

type JsonObject = Record<string, unknown>

function isJsonObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function sameSecret(received: string, expected: string): boolean {
  const receivedBytes = Buffer.from(received)
  const expectedBytes = Buffer.from(expected)
  return receivedBytes.length === expectedBytes.length && timingSafeEqual(receivedBytes, expectedBytes)
}

async function responseJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

function googleError(value: unknown, fallback: string): string {
  if (!isJsonObject(value)) return fallback
  const error = value.error
  if (typeof error === 'string') return error
  if (isJsonObject(error) && typeof error.message === 'string') return error.message
  return fallback
}

export async function POST(request: Request) {
  let registrationSecret = process.env.GOOGLE_MERCHANT_REGISTRATION_SECRET?.trim() ?? ''
  const registrationSecretPath = process.env.GOOGLE_MERCHANT_REGISTRATION_SECRET_PATH?.trim() ?? ''
  if (registrationSecretPath) {
    try {
      registrationSecret = (await readFile(registrationSecretPath, 'utf8')).trim()
    } catch {
      console.error('[google-merchant] fichier du secret d’enregistrement absent ou illisible')
      return Response.json({ message: 'Secret d’enregistrement introuvable.' }, { status: 503 })
    }
  }
  if (!registrationSecret) {
    console.error('[google-merchant] GOOGLE_MERCHANT_REGISTRATION_SECRET absent')
    return Response.json({ message: 'Enregistrement Merchant API non configuré.' }, { status: 503 })
  }

  if (!sameSecret(request.headers.get('x-merchant-registration-secret') ?? '', registrationSecret)) {
    return Response.json({ message: 'Authentification requise.' }, { status: 401 })
  }

  const accountId = process.env.GOOGLE_MERCHANT_ACCOUNT_ID?.trim() ?? ''
  const developerEmail = process.env.GOOGLE_MERCHANT_DEVELOPER_EMAIL?.trim() ?? ''
  const serviceAccountPath = process.env.GOOGLE_SERVICE_ACCOUNT_JSON_PATH?.trim() ?? ''
  if (!accountId || !/^\d+$/.test(accountId) || !developerEmail || (!serviceAccountPath && (!process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || !process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY))) {
    console.error('[google-merchant] configuration Merchant API incomplète ou invalide')
    return Response.json({ message: 'Configuration Merchant API incomplète.' }, { status: 503 })
  }

  try {
    const accessToken = await googleMerchantAccessToken()
    const registrationResponse = await fetch(
      `${REGISTER_URL}/${encodeURIComponent(accountId)}/developerRegistration:registerGcp`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ developerEmail }),
        cache: 'no-store',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    )
    const registrationBody = await responseJson(registrationResponse)
    if (!registrationResponse.ok) {
      console.error(`[google-merchant] enregistrement refusé (${registrationResponse.status})`)
      return Response.json(
        { message: googleError(registrationBody, 'Google a refusé l’enregistrement.'), googleStatus: registrationResponse.status },
        { status: registrationResponse.status >= 400 && registrationResponse.status < 500 ? registrationResponse.status : 502 },
      )
    }

    return Response.json({ message: 'Projet Google Cloud enregistré auprès de Merchant Center.', registration: registrationBody })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    const timeout = error instanceof Error && error.name === 'TimeoutError'
    console.error(`[google-merchant] appel Merchant API échoué${message ? `: ${message}` : ''}`)
    return Response.json(
      { message: timeout ? 'Google n’a pas répondu dans le délai prévu.' : 'Impossible de contacter Google Merchant API.' },
      { status: 502 },
    )
  }
}
