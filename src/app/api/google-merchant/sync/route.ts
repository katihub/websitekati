import { readFile } from 'node:fs/promises'
import { timingSafeEqual } from 'node:crypto'

import { GoogleMerchantSyncError, synchroniserCatalogueMerchant } from '@/lib/google-merchant-sync'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

function sameSecret(received: string, expected: string): boolean {
  const receivedBytes = Buffer.from(received)
  const expectedBytes = Buffer.from(expected)
  return receivedBytes.length === expectedBytes.length && timingSafeEqual(receivedBytes, expectedBytes)
}

async function syncSecret(): Promise<string> {
  const path = process.env.GOOGLE_MERCHANT_SYNC_SECRET_PATH?.trim() ?? ''
  if (path) return (await readFile(path, 'utf8')).trim()
  return process.env.GOOGLE_MERCHANT_SYNC_SECRET?.trim()
    || process.env.CRON_SECRET?.trim()
    || ''
}

async function traiter(requete: Request) {
  let secret: string
  try {
    secret = await syncSecret()
  } catch {
    console.error('[google-merchant-sync] fichier du secret de synchronisation absent ou illisible')
    return Response.json({ message: 'Secret de synchronisation introuvable.' }, { status: 503 })
  }
  if (!secret) {
    console.error('[google-merchant-sync] aucun secret de synchronisation configuré')
    return Response.json({ message: 'Synchronisation Merchant API non configurée.' }, { status: 503 })
  }

  const authorization = requete.headers.get('authorization') ?? ''
  const bearer = authorization.match(/^Bearer\s+(.+)$/i)?.[1] ?? ''
  const customSecret = requete.headers.get('x-merchant-sync-secret') ?? ''
  if (!sameSecret(bearer || customSecret, secret)) {
    return Response.json({ message: 'Authentification requise.' }, { status: 401 })
  }

  try {
    const resultat = await synchroniserCatalogueMerchant()
    return Response.json({ message: 'Synchronisation Merchant API terminée.', ...resultat })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'La synchronisation Merchant API a échoué.'
    const status = error instanceof GoogleMerchantSyncError ? error.status : 502
    console.error(`[google-merchant-sync] ${message}`)
    return Response.json({ message }, { status })
  }
}

export async function GET(request: Request) {
  return traiter(request)
}

export async function POST(request: Request) {
  return traiter(request)
}
