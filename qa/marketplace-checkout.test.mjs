import assert from 'node:assert/strict'
import { acompteProduitsDepuisAvanceGlobale, avanceGlobaleFcfa, checkLines, fraisBoutiqueParClassification, groupDeliveries, livrableDans, estimatedDeposit, checkedTotal, fraisAgencePourTrajet, modesLivraisonDisponibles, trajetAgenceDisponible } from '../src/lib/marketplace-checkout.ts'

const line = { slug: 'telephone', name: 'Téléphone', price: 10000, qty: 2, offerId: 'offre-a', boutiqueId: 'boutique-a' }
const offer = { id: 'offre-a', titre: 'Téléphone', prixFcfa: 12000, disponible: 3, modesLivraison: ['vendeur', 'katihub'], villesLivraison: ['Douala', 'Yaoundé'], boutique: { id: 'boutique-a', nom: 'Boutique A', slug: 'boutique-a' } }
const product = { slug: 'telephone', nom: 'Téléphone', offres: [offer] }
const checked = checkLines([line], [product])
assert.equal(checked[0].issue, null)
assert.equal(checkedTotal(checked), 24000)
assert.equal(checkLines([{ ...line, qty: 4 }], [product])[0].issue.includes('Stock'), true)
assert.equal(checkLines([{ ...line, boutiqueId: 'autre' }], [product])[0].issue.includes('boutique'), true)
assert.equal(checkLines([line], [])[0].issue.includes('disponible'), true)
const tousModes = ['katihub', 'vendeur', 'retrait', 'agence']
assert.deepEqual(groupDeliveries(checkLines([line], [{ ...product, offres: [{ ...offer, modesLivraison: tousModes }] }]))[0].modes, tousModes)
assert.deepEqual(modesLivraisonDisponibles(tousModes, false), ['katihub', 'retrait', 'agence'])
assert.deepEqual(modesLivraisonDisponibles(tousModes, true), tousModes)
assert.deepEqual(modesLivraisonDisponibles(['vendeur'], false), ['katihub', 'retrait', 'agence'])
assert.equal(fraisBoutiqueParClassification([
  { quartierId: 'akwa', mode: 'katihub', montantFcfa: 0, classification: 'lourd', natureTarif: 'pourcentage', pourcentageBps: 500, gratuitDesFcfa: null },
], 'akwa', 'katihub', [
  { classificationLivraison: 'lourd', line: { price: 100000, qty: 1 } },
]), 5000)
assert.equal(fraisBoutiqueParClassification([
  { quartierId: 'akwa', mode: 'katihub', montantFcfa: 0, classification: 'sensible', natureTarif: 'pourcentage', pourcentageBps: 250, gratuitDesFcfa: null },
], 'akwa', 'katihub', [
  { classificationLivraison: 'sensible', line: { price: 100000, qty: 1 } },
]), 2500)
const second = { ...offer, id: 'offre-b', modesLivraison: ['katihub'], villesLivraison: ['douala'] }
const both = checkLines([line, { ...line, offerId: 'offre-b' }], [{ ...product, offres: [offer, second] }])
const groupe = groupDeliveries(both)[0]
assert.deepEqual(groupe.modes, ['katihub'])
assert.equal(livrableDans(groupe, 'Douala'), true)
const sansVille = groupDeliveries(checkLines([line], [{ ...product, offres: [{ ...offer, villesLivraison: [] }] }]))[0]
assert.equal(livrableDans(sansVille, 'Douala'), false)
assert.equal(estimatedDeposit(149001), 14901)
assert.equal(estimatedDeposit(500), 500)
assert.equal(estimatedDeposit(1001), 1000)
assert.equal(estimatedDeposit(0), 0)
assert.equal(avanceGlobaleFcfa(1000, 2075), 3075)
assert.equal(acompteProduitsDepuisAvanceGlobale(3075, 2075), 1000)
const tarifsAgence = [
  { villeDepartId: 'douala', villeArriveeId: 'kribi', villeDepart: 'Douala', villeArrivee: 'Kribi', classification: 'leger', tauxBps: 500, minimumFcfa: 0 },
  { villeDepartId: 'douala', villeArriveeId: 'kribi', villeDepart: 'Douala', villeArrivee: 'Kribi', classification: 'lourd', tauxBps: 1000, minimumFcfa: 7000 },
  { villeDepartId: 'douala', villeArriveeId: 'kribi', villeDepart: 'Douala', villeArrivee: 'Kribi', classification: 'sensible', tauxBps: 250, minimumFcfa: 1500 },
  { villeDepartId: 'maroua', villeArriveeId: 'kribi', villeDepart: 'Maroua', villeArrivee: 'Kribi', classification: 'leger', tauxBps: 1000, minimumFcfa: 0 },
]
assert.deepEqual(fraisAgencePourTrajet(tarifsAgence, 'Douala', 'Kribi', [
  { classificationLivraison: 'leger', produitsFcfa: 100000 },
  { classificationLivraison: 'lourd', produitsFcfa: 50000 },
]), {
  fraisFcfa: 12000,
  villeDepartId: 'douala',
  villeArriveeId: 'kribi',
  tarifsParClassification: [
    { classification: 'leger', produitsFcfa: 100000, fraisFcfa: 5000, tauxBps: 500, minimumFcfa: 0 },
    { classification: 'lourd', produitsFcfa: 50000, fraisFcfa: 7000, tauxBps: 1000, minimumFcfa: 7000 },
  ],
})
assert.deepEqual(fraisAgencePourTrajet(tarifsAgence, 'Maroua', 'Kribi', [
  { classificationLivraison: 'leger', produitsFcfa: 50000 },
]), {
  fraisFcfa: 5000,
  villeDepartId: 'maroua',
  villeArriveeId: 'kribi',
  tarifsParClassification: [
    { classification: 'leger', produitsFcfa: 50000, fraisFcfa: 5000, tauxBps: 1000, minimumFcfa: 0 },
  ],
})
assert.equal(fraisAgencePourTrajet([{ ...tarifsAgence[0], minimumFcfa: 8000 }], 'Douala', 'Kribi', [
  { classificationLivraison: 'leger', produitsFcfa: 100000 },
]).fraisFcfa, 8000)
assert.equal(fraisAgencePourTrajet(tarifsAgence, 'Douala', 'Garoua', [
  { classificationLivraison: 'leger', produitsFcfa: 100000 },
]), null)
assert.equal(fraisAgencePourTrajet([tarifsAgence[0]], 'Douala', 'Kribi', [
  { classificationLivraison: 'volumineux', produitsFcfa: 100000 },
]), null)
assert.deepEqual(fraisAgencePourTrajet(tarifsAgence, 'Douala', 'Kribi', [
  { classificationLivraison: 'sensible', produitsFcfa: 10000 },
]), {
  fraisFcfa: 1500,
  villeDepartId: 'douala',
  villeArriveeId: 'kribi',
  tarifsParClassification: [
    { classification: 'sensible', produitsFcfa: 10000, fraisFcfa: 1500, tauxBps: 250, minimumFcfa: 1500 },
  ],
})
assert.deepEqual(trajetAgenceDisponible(tarifsAgence, 'Douala', 'Kribi'), {
  villeDepartId: 'douala',
  villeArriveeId: 'kribi',
})
console.log('Marketplace checkout: prix réels, stock, boutique, modes communs, villes et acompte OK')
