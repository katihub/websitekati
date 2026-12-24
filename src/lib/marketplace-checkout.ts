import type { CartLine } from './cart'
import { MODES_LIVRAISON, type DeliveryMode } from './modes-livraison.ts'

export type { DeliveryMode } from './modes-livraison'
export type ClassificationProduitLivraison = 'leger' | 'lourd' | 'volumineux' | 'sensible'
export interface LiveOffer {
  id: string
  titre: string | null
  prixFcfa: number | null
  disponible: number
  modesLivraison: DeliveryMode[]
  villesLivraison: string[]
  delaiMaxJours: number | null
  quantiteMinimale?: number
  quantiteMaximale?: number | null
  /** `adresseRetrait` : ou le client retire sa commande, si la boutique propose le retrait. */
  boutique: { id: string; nom: string; slug: string; ville?: string | null; adresseRetrait?: string | null }
}
export interface LiveProduct { nom: string; slug: string; categorieId?: string | null; classificationLivraison?: ClassificationProduitLivraison; offres: LiveOffer[] }
export interface CheckedLine { line: CartLine; offer: LiveOffer | null; issue: string | null; categorieId: string | null; classificationLivraison: ClassificationProduitLivraison }
export interface DeliveryGroup { id: string; name: string; lines: CheckedLine[]; modes: DeliveryMode[]; ville: string | null; adresseRetrait: string | null }
export interface TarifLivraisonCalcul {
  quartierId: string
  mode: DeliveryMode
  montantFcfa: number
  classification?: ClassificationProduitLivraison
  natureTarif?: 'fixe' | 'pourcentage'
  pourcentageBps?: number
  gratuitDesFcfa: number | null
}
export interface TarifAgenceTrajet {
  villeDepartId: string
  villeArriveeId: string
  villeDepart: string
  villeArrivee: string
  classification?: ClassificationProduitLivraison
  tauxBps: number
  minimumFcfa: number
}
export interface FraisAgenceClassification {
  classification: ClassificationProduitLivraison
  produitsFcfa: number
  fraisFcfa: number
  tauxBps: number
  minimumFcfa: number
}
export interface FraisAgenceTrajet {
  fraisFcfa: number
  villeDepartId: string
  villeArriveeId: string
  tarifsParClassification: readonly FraisAgenceClassification[]
}
export interface MarketplaceOrder {
  reference: string; statut: string; totalFermeTtc: number; fraisLivraison: number
  acompteDu: number; acompteRecu: number; resteAPayer: number
  modePaiementMarketplace?: 'acompte' | 'complet' | 'livraison'; assuranceFcfa?: number; installationFcfa?: number; katiUtilises?: number; remiseKatiFcfa?: number
  sousCommandes: Array<{ reference: string; boutiqueId: string; boutique?: { nom: string; slug: string }; totalNetProduits: number; modeLivraison: DeliveryMode; noteAgence?: string | null; lignes: Array<{ offreTitreCapture: string; quantite: number; totalNetFcfa: number; quantiteRefusee?: number; refus?: { motif: string; remboursementDuFcfa: number; rembourseLe: string | null } | null }> }>
}
export function checkLines(lines: readonly CartLine[], products: LiveProduct[]): CheckedLine[] {
  const bySlug = new Map(products.map(p => [p.slug, p]))
  return lines.map(line => {
    const offer = bySlug.get(line.slug)?.offres.find(o => o.id === line.offerId) ?? null
    const issue = !line.offerId ? 'Cet article appartient au catalogue historique. Commandez-le séparément.'
      : !offer || offer.prixFcfa === null ? 'Cette offre n’est plus disponible.'
      : offer.boutique.id !== line.boutiqueId ? 'La boutique de cette offre a changé. Retirez puis ajoutez cet article.'
      : line.qty < (offer.quantiteMinimale ?? 1) ? `Minimum de commande : ${offer.quantiteMinimale} unités. Ajustez la quantité.`
      : offer.quantiteMaximale != null && line.qty > offer.quantiteMaximale ? `Maximum de commande : ${offer.quantiteMaximale} unités. Ajustez la quantité.`
      : offer.disponible < line.qty ? `Stock disponible : ${offer.disponible} unité(s). Ajustez la quantité.`
      : null
    return {
      line,
      offer,
      issue,
      categorieId: bySlug.get(line.slug)?.categorieId ?? null,
      classificationLivraison: bySlug.get(line.slug)?.classificationLivraison ?? 'leger',
    }
  })
}
export function groupDeliveries(checked: CheckedLine[]): DeliveryGroup[] {
  const groups = new Map<string, DeliveryGroup>()
  for (const item of checked) {
    if (!item.offer) continue
    const { boutique } = item.offer
    const group = groups.get(boutique.id) ?? { id: boutique.id, name: boutique.nom, lines: [], modes: [...item.offer.modesLivraison], ville: boutique.ville ?? null, adresseRetrait: boutique.adresseRetrait ?? null }
    group.lines.push(item)
    group.modes = group.modes.filter(mode => item.offer!.modesLivraison.includes(mode))
    groups.set(boutique.id, group)
  }
  return [...groups.values()]
}
export function modesLivraisonDisponibles(modes: readonly DeliveryMode[], livraisonBoutiqueActive: boolean): DeliveryMode[] {
  const disponibles = new Set([...modes, ...MODES_LIVRAISON])
  if (!livraisonBoutiqueActive) disponibles.delete('vendeur')
  return [...disponibles]
}

export function fraisBoutiqueParClassification(
  tarifs: readonly TarifLivraisonCalcul[],
  quartierId: string,
  mode: DeliveryMode,
  lignes: readonly { classificationLivraison: ClassificationProduitLivraison; line: { price: number; qty: number } }[],
): number | null {
  if (mode === 'retrait') return 0
  if (!['katihub', 'vendeur'].includes(mode)) return null
  const totaux = new Map<ClassificationProduitLivraison, number>()
  for (const ligne of lignes) {
    totaux.set(ligne.classificationLivraison, (totaux.get(ligne.classificationLivraison) ?? 0) + ligne.line.price * ligne.line.qty)
  }
  let total = 0
  for (const [classification, produitsFcfa] of totaux) {
    const tarif = tarifs.find((candidate) =>
      candidate.mode === mode && candidate.quartierId === quartierId && (candidate.classification ?? 'leger') === classification)
    if (!tarif) return null
    if (tarif.gratuitDesFcfa !== null && produitsFcfa >= tarif.gratuitDesFcfa) continue
    total += tarif.natureTarif === 'pourcentage'
      ? Math.ceil((produitsFcfa * (tarif.pourcentageBps ?? 0)) / 10_000)
      : tarif.montantFcfa
  }
  return total
}
/** Les lignes d'une boutique sont toutes livrables a domicile dans cette ville. */
export function livrableDans(group: DeliveryGroup, ville: string): boolean {
  const cle = ville.trim().toLocaleLowerCase('fr')
  return Boolean(cle) && group.lines.every(item => item.offer?.villesLivraison.some(value => value.toLocaleLowerCase('fr') === cle))
}
// Indicative UI estimate. The created order supplies the authoritative amount.
export function estimatedDeposit(total: number): number {
  if (!Number.isSafeInteger(total) || total <= 0) return 0
  return Math.min(total, Math.max(1000, Math.ceil(total / 10)))
}

/**
 * Le serveur persiste l'acompte comme une part des produits. L'interface
 * affiche au client le montant global avance : produits + services choisis.
 */
export function avanceGlobaleFcfa(acompteProduitsFcfa: number, servicesFcfa: number): number {
  return acompteProduitsFcfa + servicesFcfa
}

/** Convertit le montant global saisi par le client vers le contrat serveur. */
export function acompteProduitsDepuisAvanceGlobale(avanceFcfa: number, servicesFcfa: number): number {
  return avanceFcfa - servicesFcfa
}

export function checkedTotal(checked: CheckedLine[]): number {
  return checked.reduce((sum, item) => sum + (item.offer?.prixFcfa ?? item.line.price) * item.line.qty, 0)
}

export function fraisAgencePourTrajet(
  tarifs: readonly TarifAgenceTrajet[],
  villeDepart: string | null,
  villeArrivee: string,
  lignes: readonly { classificationLivraison: ClassificationProduitLivraison; produitsFcfa: number }[],
): FraisAgenceTrajet | null {
  const depart = villeDepart?.trim().toLocaleLowerCase('fr')
  const arrivee = villeArrivee.trim().toLocaleLowerCase('fr')
  if (!depart || !arrivee || !lignes.length) return null
  const totaux = new Map<ClassificationProduitLivraison, number>()
  for (const ligne of lignes) {
    if (!Number.isSafeInteger(ligne.produitsFcfa) || ligne.produitsFcfa <= 0) return null
    const total = (totaux.get(ligne.classificationLivraison) ?? 0) + ligne.produitsFcfa
    if (!Number.isSafeInteger(total)) return null
    totaux.set(ligne.classificationLivraison, total)
  }
  const route = tarifs.find(candidate =>
    candidate.villeDepart.toLocaleLowerCase('fr') === depart
    && candidate.villeArrivee.toLocaleLowerCase('fr') === arrivee)
  if (!route) return null
  const tarifsParClassification: FraisAgenceClassification[] = []
  for (const [classification, produitsFcfa] of totaux) {
    const tarif = tarifs.find(candidate =>
      candidate.villeDepartId === route.villeDepartId
      && candidate.villeArriveeId === route.villeArriveeId
      && (candidate.classification ?? 'leger') === classification)
    if (!tarif) return null
    tarifsParClassification.push({
      classification,
      produitsFcfa,
      tauxBps: tarif.tauxBps,
      minimumFcfa: tarif.minimumFcfa,
      fraisFcfa: Math.max(Math.ceil((produitsFcfa * tarif.tauxBps) / 10_000), tarif.minimumFcfa),
    })
  }
  const fraisFcfa = tarifsParClassification.reduce((sum, tarif) => sum + tarif.fraisFcfa, 0)
  if (!Number.isSafeInteger(fraisFcfa)) return null
  return { fraisFcfa, villeDepartId: route.villeDepartId, villeArriveeId: route.villeArriveeId, tarifsParClassification }
}

export function trajetAgenceDisponible(
  tarifs: readonly TarifAgenceTrajet[],
  villeDepart: string | null,
  villeArrivee: string,
): Pick<TarifAgenceTrajet, 'villeDepartId' | 'villeArriveeId'> | null {
  const depart = villeDepart?.trim().toLocaleLowerCase('fr')
  const arrivee = villeArrivee.trim().toLocaleLowerCase('fr')
  if (!depart || !arrivee) return null
  const tarif = tarifs.find(candidate =>
    candidate.villeDepart.toLocaleLowerCase('fr') === depart
    && candidate.villeArrivee.toLocaleLowerCase('fr') === arrivee)
  return tarif ? { villeDepartId: tarif.villeDepartId, villeArriveeId: tarif.villeArriveeId } : null
}
