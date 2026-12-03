'use client'

import { useEffect, useState } from 'react'

import { api } from './api'
import { comparerNomsLocalites, trierLocalites } from './tri-localites'

export { trierLocalites, trierNomsLocalites } from './tri-localites'

/**
 * LES VILLES ET QUARTIERS DES LISTES DEROULANTES, TENUS PAR KATIMARKET.
 *
 * Des suggestions : un quartier absent de la liste se saisit librement
 * (« Autre quartier »). Sans reseau, les listes sont vides et les champs
 * restent des champs texte.
 */
export interface QuartierLocalite { id: string; nom: string }
export interface Localite { id: string; ville: string; quartiers: QuartierLocalite[] }

export function useLocalites(): Localite[] {
  const [localites, setLocalites] = useState<Localite[]>([])
  useEffect(() => {
    const controleur = new AbortController()
    void api<Localite[]>('/marketplace/localites', { anonyme: true, signal: controleur.signal })
      .then((valeur) => { if (!controleur.signal.aborted && Array.isArray(valeur)) setLocalites(trierLocalites(valeur)) })
      .catch(() => { /* Les champs restent libres. */ })
    return () => controleur.abort()
  }, [])
  return localites
}

/** Les quartiers proposes pour une ville ; vide si la ville n'a pas de liste. */
export function quartiersDe(localites: readonly Localite[], ville: string): QuartierLocalite[] {
  const cle = ville.trim().toLocaleLowerCase('fr')
  return [...(localites.find((l) => l.ville.toLocaleLowerCase('fr') === cle)?.quartiers ?? [])]
    .sort((a, b) => comparerNomsLocalites(a.nom, b.nom))
}
