import { expect, test } from '@playwright/test'

import { IDS } from './support/donnees'
import { espaceVendeur } from './support/espace-vendeur'

test('le vendeur choisit entre les packs Standard et Premium et voit le bon total', async ({ page }) => {
  const api = (await espaceVendeur(page, []))
    .quand('GET', new RegExp(`^/marketplace/publicites/boutiques/${IDS.boutique}$`), {
      reglages: { actif: true, standardActif: true, premiumActif: true, prixParOffreJourFcfa: 1000, prixPremiumParOffreJourFcfa: 2500, minimumOffres: 1, maximumOffres: 10 },
      campagnes: [],
      offres: [{ id: '00000000-0000-4000-8000-000000000099', titre: 'Galaxy A15', prixFcfa: 149000, produit: { nom: 'Samsung Galaxy A15', slug: 'galaxy-a15', images: [] } }],
    })

  await page.goto('/espace-vendeur')
  await page.getByRole('button', { name: 'Publicités', exact: true }).click()
  await expect(page.getByText('Pack Standard', { exact: false })).toBeVisible()
  await expect(page.getByText('Pack Premium', { exact: false })).toBeVisible()
  await page.getByLabel(/Samsung Galaxy A15/).check()
  await page.getByLabel('Nombre de jours').fill('3')
  await page.getByLabel(/Pack Premium/).check()
  await expect(page.getByText('Total Premium : 7 500 FCFA')).toBeVisible()

  expect(api.nonPrevues).toEqual([])
  expect(api.erreursNavigateur).toEqual([])
})

test('le vendeur arrive sur le pack encore disponible quand Standard est désactivé', async ({ page }) => {
  const api = (await espaceVendeur(page, []))
    .quand('GET', new RegExp(`^/marketplace/publicites/boutiques/${IDS.boutique}$`), {
      reglages: { actif: true, standardActif: false, premiumActif: true, prixParOffreJourFcfa: 1000, prixPremiumParOffreJourFcfa: 2500, minimumOffres: 1, maximumOffres: 10 },
      campagnes: [],
      offres: [{ id: '00000000-0000-4000-8000-000000000099', titre: 'Galaxy A15', prixFcfa: 149000, produit: { nom: 'Samsung Galaxy A15', slug: 'galaxy-a15', images: [] } }],
    })

  await page.goto('/espace-vendeur')
  await page.getByRole('button', { name: 'Publicités', exact: true }).click()
  await expect(page.getByLabel(/Pack Standard/)).toBeDisabled()
  await expect(page.getByLabel(/Pack Premium/)).toBeChecked()

  expect(api.nonPrevues).toEqual([])
  expect(api.erreursNavigateur).toEqual([])
})
