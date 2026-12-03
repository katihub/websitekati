export interface QuartierATrier { id: string; nom: string }
export interface LocaliteATrier { id: string; ville: string; quartiers: QuartierATrier[] }

const comparer = new Intl.Collator('fr', { sensitivity: 'base', numeric: true }).compare

export function trierNomsLocalites(noms: readonly string[]) {
  return [...new Set(noms.filter(Boolean))].sort(comparer)
}

export function trierLocalites<T extends LocaliteATrier>(localites: readonly T[]): T[] {
  return localites
    .map((localite) => ({ ...localite, quartiers: [...localite.quartiers].sort((a, b) => comparer(a.nom, b.nom)) }))
    .sort((a, b) => comparer(a.ville, b.ville)) as T[]
}

export function comparerNomsLocalites(a: string, b: string) {
  return comparer(a, b)
}
