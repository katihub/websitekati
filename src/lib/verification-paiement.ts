'use client'

import { useEffect, useRef } from 'react'

import { api, ErreurApi } from './api'

/**
 * LE POLLING COURT DE L'ECRAN DE PAIEMENT.
 *
 * Le navigateur ne parle jamais a KratosPay : il demande a KatiMarket de
 * verifier la tentative en cours (`POST /paiements/.../verification`). Ce
 * endpoint applique le statut par la meme fonction idempotente que le webhook
 * et impose son propre cooldown par transaction. Le hook ne fait donc que
 * déclencher ce contrôle et respecter les délais demandés.
 *
 * REGLES :
 *  - un seul appel en vol ;
 *  - jitter de ±20 % pour ne pas synchroniser tous les onglets ;
 *  - `retryAfterMs` du backend (429 KratosPay, cooldown) prioritaire ;
 *  - backoff exponentiel sur 5xx/reseau, plafonne ;
 *  - arret sur `paye` ou `isTerminal`, et sur 401/403 ;
 *  - au retour sur l'onglet, un controle immediat.
 */

export interface VerificationPaiement {
  transId: string | null
  statut: 'paye' | 'en_attente' | 'echec' | 'introuvable'
  isTerminal: boolean
  retryAfterMs: number
}

const BASE_MS = 8_000
const PREMIER_CONTROLE_MS = 2_000
const MIN_MS = 2_000
const MAX_MS = 60_000
const JITTER = 0.2

export function useVerificationPaiement(options: {
  actif: boolean
  chemin: string | null
  jetonSuivi?: string | null
  onPaye: () => void
  onEchec?: () => void
}) {
  const { actif, chemin, jetonSuivi, onPaye, onEchec } = options
  const onPayeRef = useRef(onPaye)
  const onEchecRef = useRef(onEchec)

  // Le callback peut etre recree a chaque rendu ; on ne redemarre pas le
  // polling pour autant. La ref est mise a jour dans un effet, jamais pendant
  // le rendu (regle react-hooks/refs).
  useEffect(() => {
    onPayeRef.current = onPaye
  }, [onPaye])

  useEffect(() => {
    onEchecRef.current = onEchec
  }, [onEchec])

  useEffect(() => {
    if (!actif || !chemin) return
    const url = chemin
    const controleur = new AbortController()
    let minuteur: ReturnType<typeof setTimeout> | undefined
    let enCours = false
    let echecs = 0
    let fini = false
    let pauseJusqua = 0

    function planifier(delai?: number) {
      if (controleur.signal.aborted || fini) return
      const base = Math.max(MIN_MS, delai ?? BASE_MS)
      const jitter = base * JITTER * (Math.random() * 2 - 1)
      minuteur = setTimeout(verifier, Math.max(MIN_MS, Math.round(base + jitter)))
    }

    async function verifier() {
      if (controleur.signal.aborted || enCours || fini) return
      if (Date.now() < pauseJusqua) {
        planifier(pauseJusqua - Date.now())
        return
      }

      enCours = true
      let continuer = true
      try {
        const resultat = await api<VerificationPaiement>(url, {
          methode: 'POST',
          signal: controleur.signal,
          ...(jetonSuivi ? { jetonSuivi } : {}),
        })
        if (controleur.signal.aborted) return

        echecs = 0
        if (resultat.statut === 'paye') {
          fini = true
          continuer = false
          onPayeRef.current()
        } else if (resultat.isTerminal) {
          fini = true
          continuer = false
          if (resultat.statut === 'echec') onEchecRef.current?.()
        } else if (resultat.retryAfterMs > 0) {
          pauseJusqua = Date.now() + resultat.retryAfterMs
        }
      } catch (cause) {
        if (controleur.signal.aborted) return

        if (cause instanceof ErreurApi) {
          if (cause.code === 401 || cause.code === 403) {
            // Session ou droits : insister ne réparera rien. L'écran garde son
            // polling de commande, qui affichera l'erreur utile.
            fini = true
            continuer = false
          } else if (cause.code === 404) {
            pauseJusqua = Date.now() + 60_000
          } else {
            echecs += 1
            pauseJusqua = Date.now() + (cause.retryAfterMs ?? Math.min(MAX_MS, BASE_MS * 2 ** Math.min(echecs, 4)))
          }
        } else {
          echecs += 1
          pauseJusqua = Date.now() + Math.min(MAX_MS, BASE_MS * 2 ** Math.min(echecs, 4))
        }
      } finally {
        enCours = false
        if (continuer && !controleur.signal.aborted && !fini) {
          planifier(pauseJusqua > Date.now() ? pauseJusqua - Date.now() : undefined)
        }
      }
    }

    const reveiller = () => {
      if (document.visibilityState !== 'visible' || controleur.signal.aborted || fini) return
      if (minuteur) clearTimeout(minuteur)
      pauseJusqua = 0
      void verifier()
    }

    minuteur = setTimeout(verifier, PREMIER_CONTROLE_MS)
    window.addEventListener('focus', reveiller)
    document.addEventListener('visibilitychange', reveiller)

    return () => {
      if (minuteur) clearTimeout(minuteur)
      controleur.abort()
      window.removeEventListener('focus', reveiller)
      document.removeEventListener('visibilitychange', reveiller)
    }
  }, [actif, chemin, jetonSuivi])
}
