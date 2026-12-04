import assert from 'node:assert/strict'
import test from 'node:test'

import { capacitesCommandeVendeur, filtrerCommandesVendeur } from '../src/lib/commandes-vendeur.ts'

const commande = (overrides = {}) => ({
  id: 'sc-1',
  reference: 'KM-001-A',
  statut: 'nouvelle',
  modeLivraison: 'vendeur',
  totalNetProduits: 25_000,
  netVendeurPrevu: 22_500,
  creeLe: '2026-12-03T10:00:00.000Z',
  lignesRefusables: true,
  lignes: [{ id: 'ligne-1', produitNomCapture: 'Souris HP', quantite: 1, totalNetFcfa: 25_000, quantiteRefusee: 0 }],
  paiement: { etatGlobal: 'en_cours', mode: 'acompte', payeLe: null, derniereTentative: null },
  ...overrides,
})

test('la recherche vendeur couvre la reference, le produit et le statut', () => {
  const commandes = [commande(), commande({ id: 'sc-2', reference: 'KM-002-B', statut: 'prete', lignes: [{ id: 'l2', produitNomCapture: 'Clavier Logitech', quantite: 1, totalNetFcfa: 15_000 }] })]

  assert.deepEqual(filtrerCommandesVendeur(commandes, 'souris', ''), [commandes[0]])
  assert.deepEqual(filtrerCommandesVendeur(commandes, 'km-002', ''), [commandes[1]])
  assert.deepEqual(filtrerCommandesVendeur(commandes, '', 'prete'), [commandes[1]])
})

test('les actions vendeur suivent les capacites reelles de la sous-commande', () => {
  assert.deepEqual(capacitesCommandeVendeur(commande()), {
    peutSignalerIndisponible: true,
    peutGererLivraison: true,
    peutVoirPaiement: true,
    peutImprimer: true,
  })

  assert.equal(capacitesCommandeVendeur(commande({ lignesRefusables: false })).peutSignalerIndisponible, false)
  assert.equal(capacitesCommandeVendeur(commande({ lignes: [{ id: 'l1', produitNomCapture: 'Souris', quantite: 1, totalNetFcfa: 25_000, quantiteRefusee: 1 }] })).peutSignalerIndisponible, false)
})
