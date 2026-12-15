import 'server-only'

import { createSign } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SCOPE = 'https://www.googleapis.com/auth/content'

type JsonObject = Record<string, unknown>

function isJsonObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

async function lireCompteService(): Promise<{ email: string; privateKey: string }> {
  const path = process.env.GOOGLE_SERVICE_ACCOUNT_JSON_PATH?.trim() ?? ''
  if (path) {
    try {
      const account: unknown = JSON.parse(await readFile(path, 'utf8'))
      if (
        !isJsonObject(account)
        || account.type !== 'service_account'
        || typeof account.client_email !== 'string'
        || typeof account.private_key !== 'string'
      ) {
        throw new Error('invalid_service_account')
      }
      return { email: account.client_email, privateKey: account.private_key }
    } catch {
      throw new Error('Le fichier JSON du compte de service est absent ou invalide.')
    }
  }

  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() ?? ''
  const privateKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, '\n').trim() ?? ''
  if (!email || !privateKey) {
    throw new Error('Les identifiants Google Merchant API ne sont pas configurés.')
  }
  return { email, privateKey }
}

function assertionJwt(email: string, privateKey: string): string {
  const now = Math.floor(Date.now() / 1000)
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url')
  const claims = Buffer.from(JSON.stringify({
    iss: email,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  })).toString('base64url')
  const unsigned = `${header}.${claims}`
  const signer = createSign('RSA-SHA256')
  signer.update(unsigned)
  signer.end()
  return `${unsigned}.${signer.sign(privateKey).toString('base64url')}`
}

async function lireJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

export async function googleMerchantAccessToken(): Promise<string> {
  const compte = await lireCompteService()
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: assertionJwt(compte.email, compte.privateKey),
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  })
  const body: unknown = await lireJson(response)
  if (!response.ok || !isJsonObject(body) || typeof body.access_token !== 'string') {
    const detail = isJsonObject(body) && isJsonObject(body.error) && typeof body.error.message === 'string'
      ? body.error.message
      : 'Google a refusé la demande de jeton OAuth.'
    throw new Error(detail)
  }
  return body.access_token
}
