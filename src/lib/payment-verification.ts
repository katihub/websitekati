import { api } from '@/lib/api'

export interface VerificationPaiement {
  transId: string | null
  statut: 'paye' | 'en_attente' | 'echec' | 'introuvable'
  isTerminal: boolean
  retryAfterMs: number
}

export function verifierPaiementCommande(reference: string, jetonSuivi?: string, signal?: AbortSignal) {
  const chemin = jetonSuivi
    ? `/paiements/sans-compte/commandes/${encodeURIComponent(reference)}/verification`
    : `/paiements/commandes/${encodeURIComponent(reference)}/verification`

  return api<VerificationPaiement>(chemin, {
    methode: 'POST',
    jetonSuivi,
    signal,
  })
}

export function verifierPaiementVersement(reference: string, signal?: AbortSignal) {
  return api<VerificationPaiement>(
    `/paiements/echelonnement/${encodeURIComponent(reference)}/verification`,
    { methode: 'POST', signal },
  )
}
