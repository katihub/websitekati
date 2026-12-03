import assert from 'node:assert/strict'
import test from 'node:test'

import { trierLocalites, trierNomsLocalites } from '../src/lib/tri-localites.ts'

test('les villes et quartiers sont tries en francais, sans doublons dans les listes fusionnees', () => {
  assert.deepEqual(trierNomsLocalites(['Yaoundé', 'Douala', 'Kribi', 'Douala']), ['Douala', 'Kribi', 'Yaoundé'])
  const resultat = trierLocalites([
    { id: 'y', ville: 'Yaoundé', quartiers: [{ id: 'b', nom: 'Bastos' }] },
    { id: 'd', ville: 'Douala', quartiers: [{ id: 'b', nom: 'Bonanjo' }, { id: 'a', nom: 'Akwa' }] },
  ])
  assert.deepEqual(resultat.map((item) => item.ville), ['Douala', 'Yaoundé'])
  assert.deepEqual(resultat[0].quartiers.map((item) => item.nom), ['Akwa', 'Bonanjo'])
})
