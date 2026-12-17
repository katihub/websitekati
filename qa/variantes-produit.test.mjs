import assert from 'node:assert/strict'
import test from 'node:test'

import { erreurVariantes, genererCombinaisonsVariantes, LIGNE_VIDE, photosPourVariante, problemesVariantes, reordonnerImagesVariante, variantesPourApi } from '../src/lib/variantes-produit.ts'

const ligne = (champs) => ({ ...LIGNE_VIDE, ...champs })

test('la reference est facultative : une ligne sans reference est valide', () => {
  assert.equal(erreurVariantes([ligne({ prix: '5000', quantite: '0' })]), '')
})

test('une reference vide n est pas envoyee, KatiMarket la compose', () => {
  const [sans, avec] = variantesPourApi([ligne({ libelle: 'T18', prix: '5000', quantite: '0' }), ligne({ libelle: 'T20', reference: ' HK-20 ', prix: '6000', quantite: '2' })])
  assert.equal('referenceVendeur' in sans, false)
  assert.equal(avec.referenceVendeur, 'HK-20')
})

test('deux references vides ne sont pas un doublon, deux references saisies identiques oui', () => {
  assert.deepEqual(problemesVariantes([ligne({ libelle: 'A', prix: '1', quantite: '0' }), ligne({ libelle: 'B', prix: '1', quantite: '0' })]), [null, null])
  const problemes = problemesVariantes([ligne({ libelle: 'A', reference: 'x', prix: '1', quantite: '0' }), ligne({ libelle: 'B', reference: 'X', prix: '1', quantite: '0' })])
  assert.equal(problemes[1]?.champ, 'reference')
})

test('une quantite initiale vide reste facultative et laisse le statut decider', () => {
  assert.equal(erreurVariantes([ligne({ prix: '5000' })], true), '')
  assert.equal('quantiteInitiale' in variantesPourApi([ligne({ prix: '5000' })], true)[0], false)
  assert.equal(erreurVariantes([ligne({ prix: '5000', quantite: '0' })], true), '')
  assert.equal(erreurVariantes([ligne({ prix: '5000', quantite: '12' })], true), '')
})

test('le maximum commandable est facultatif et valide par rapport au minimum', () => {
  const sansMaximum = variantesPourApi([ligne({ prix: '5000' })])[0]
  assert.equal('quantiteMaximale' in sansMaximum, false)
  const avecMaximum = variantesPourApi([ligne({ prix: '5000', minimum: '3', maximum: '8' })])[0]
  assert.equal(avecMaximum.quantiteMaximale, 8)
  assert.equal(variantesPourApi([ligne({ prix: '5000', maximum: '10000' })])[0].quantiteMaximale, 10000)
  assert.equal(problemesVariantes([ligne({ prix: '5000', minimum: '3', maximum: '2' })])[0]?.champ, 'maximum')
  assert.equal(problemesVariantes([ligne({ prix: '5000', maximum: '1000001' })])[0]?.champ, 'maximum')
})

test('une quantite renseignee est envoyee, y compris pour un produit sur devis', () => {
  const saisie = ligne({ prix: '5000', quantite: '12', devisUniquement: true })
  assert.equal(variantesPourApi([saisie])[0].quantiteInitiale, 12)
  assert.equal(variantesPourApi([saisie])[0].devisUniquement, true)
})

test('le message dit quelle variante et quel champ sont en cause', () => {
  const lignes = [ligne({ libelle: 'A', prix: '1', quantite: '0' }), ligne({ libelle: 'B', prix: 'abc', quantite: '0' })]
  assert.equal(problemesVariantes(lignes)[1]?.champ, 'prix')
  assert.match(erreurVariantes(lignes), /^Variante 2 : Indiquez un prix valide/)
})

test('un prix barre doit depasser le prix de vente', () => {
  assert.equal(problemesVariantes([ligne({ prix: '5000', prixBarre: '4000', quantite: '0' })])[0]?.champ, 'prixBarre')
})

test('les axes de categorie produisent des attributs structures et un libelle stable', () => {
  const axes = ['Capacité', 'Couleur']
  const saisie = ligne({ attributs: { Capacité: ' 128 Go ', Couleur: ' Noir ' }, prix: '149000', quantite: '2' })
  const [api] = variantesPourApi([saisie, ligne({ attributs: { Capacité: '256 Go', Couleur: 'Bleu' }, prix: '169000', quantite: '1' })], true, axes)
  assert.equal(api.libelleVariante, '128 Go / Noir')
  assert.deepEqual(api.attributsVariante, { Capacité: '128 Go', Couleur: 'Noir' })
})

test('deux variantes structurees identiques sont refusees', () => {
  const axes = ['Couleur']
  const lignes = [ligne({ attributs: { Couleur: 'Noir' }, prix: '1' }), ligne({ attributs: { Couleur: ' noir ' }, prix: '2' })]
  assert.match(erreurVariantes(lignes, true, axes), /même combinaison/)
})

test('les photos de la variante deviennent principales sans dupliquer la galerie commune', () => {
  const commune = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.deepEqual(photosPourVariante(commune, [{ id: 'c' }, { id: 'b' }]).map((image) => image.id), ['c', 'b', 'a'])
  assert.deepEqual(photosPourVariante(commune, []).map((image) => image.id), ['a', 'b', 'c'])
})

test('les images associées se réordonnent sans perdre une photo', () => {
  assert.deepEqual(reordonnerImagesVariante(['face', 'dos', 'profil'], 'profil', 'face'), ['profil', 'face', 'dos'])
  assert.deepEqual(reordonnerImagesVariante(['face', 'dos'], 'inconnue', 'face'), ['face', 'dos'])
})

test('le generateur produit toutes les combinaisons sans doublonner les valeurs', () => {
  const resultat = genererCombinaisonsVariantes(['Couleur', 'Capacité'], { Couleur: 'Noir, Bleu, noir', Capacité: '128 Go; 256 Go' }, ligne({ prix: '150000' }))
  assert.equal(resultat.erreur, '')
  assert.equal(resultat.lignes.length, 4)
  assert.deepEqual(resultat.lignes.map((variante) => variante.attributs), [
    { Couleur: 'Noir', Capacité: '128 Go' },
    { Couleur: 'Noir', Capacité: '256 Go' },
    { Couleur: 'Bleu', Capacité: '128 Go' },
    { Couleur: 'Bleu', Capacité: '256 Go' },
  ])
  assert.ok(resultat.lignes.every((variante) => variante.prix === '150000' && variante.reference === ''))
})

test('tous les axes de variante sont facultatifs quelle que soit la catégorie', () => {
  const resultat = genererCombinaisonsVariantes(
    ['Couleur', 'Taille', 'Volume', 'Puissance', 'Poids'],
    { Couleur: 'Noir, Bleu', Volume: '20 L' },
  )
  assert.equal(resultat.erreur, '')
  assert.equal(resultat.lignes.length, 2)
  assert.deepEqual(resultat.lignes.map(variante => variante.attributs), [
    { Couleur: 'Noir', Volume: '20 L' },
    { Couleur: 'Bleu', Volume: '20 L' },
  ])
  assert.equal(erreurVariantes([
    ligne({ attributs: { Couleur: 'Noir' }, prix: '1000' }),
    ligne({ attributs: { Couleur: 'Bleu' }, prix: '1200' }),
  ], true, ['Couleur', 'Taille', 'Poids', 'Capacité']), '')

  const sansAttribut = genererCombinaisonsVariantes(['Capacité', 'Matière'], {})
  assert.equal(sansAttribut.erreur, '')
  assert.equal(sansAttribut.lignes.length, 1)
  assert.deepEqual(sansAttribut.lignes[0].attributs, {})
})

test('le generateur accepte les axes omis et refuse plus de vingt combinaisons', () => {
  assert.equal(genererCombinaisonsVariantes(['Couleur', 'Capacité'], { Couleur: 'Noir' }).erreur, '')
  const trop = genererCombinaisonsVariantes(['A', 'B'], { A: '1,2,3,4,5', B: '1,2,3,4,5' })
  assert.match(trop.erreur, /25 combinaisons/)
})
