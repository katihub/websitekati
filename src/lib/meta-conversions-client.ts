'use client'

type FacebookQueue = (...arguments_: unknown[]) => void

declare global {
  interface Window {
    fbq?: FacebookQueue
  }
}

export function envoyerAjoutPanierMeta({
  offerId,
  name,
  value,
}: {
  offerId: string
  name: string
  value: number
}) {
  const eventId = crypto.randomUUID()
  const event = {
    content_ids: [offerId],
    content_type: 'product',
    content_name: name,
    value,
    currency: 'XAF',
  }

  window.fbq?.('track', 'AddToCart', event, { eventID: eventId })

  void fetch('/api/meta/conversions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      event_id: eventId,
      event_source_url: `${window.location.origin}${window.location.pathname}`,
      content_ids: [offerId],
      content_name: name,
      value,
      currency: 'XAF',
    }),
  }).then((response) => {
    if (!response.ok) console.error(`[meta-capi] Envoi AddToCart refusé (HTTP ${response.status}).`)
  }).catch(() => {
    console.error('[meta-capi] Envoi AddToCart impossible.')
  })
}
