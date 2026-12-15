'use client'

import Image from 'next/image'
import { useState } from 'react'

import { api } from '@/lib/api'
import { MAX_QUANTITE_MAXIMALE } from '@/lib/variantes-produit'
import { ChampTexte, FenetreAction } from '@/components/ui/FenetreAction'

/**
 * LES VARIANTES D'UNE OFFRE ET LEUR PRIX, VUS DU MARCHAND.
 *
 * Une variante est une offre soeur sur le meme produit : son libelle (« 128 Go /
 * Noir »), ses attributs, sa reference, son prix et son stock. Elle reprend les
 * conditions (etat, garantie, livraison) de l'offre d'origine et passe en
 * moderation comme toute offre. Changer un prix, c'est soumettre une revision :
 * le prix publie ne bouge qu'apres validation par KatiMarket.
 */

export type RevisionVariante = {
  id: string
  statut: string
  numero: number
  titre: string
  description: string | null
  prixFcfa: number
  prixReferenceFcfa: number | null
  etat: string
  garantieMois: number
  modesLivraison: string[]
  villesLivraison: string[]
  delaiMaxJours: number
  quantiteMinimale?: number
  quantiteMaximale?: number | null
  libelleVariante: string | null
  attributsVariante: Record<string, string> | null
}

export type OffreVariante = {
  id: string
  statut: string
  prixFcfa: number | null
  libelleVariante: string | null
  attributsVariante: Record<string, string> | null
  quantiteMinimale?: number
  quantiteMaximale?: number | null
  imageIdsVariante?: string[]
  /** `attributsVariante` : ceux que la categorie du produit propose (« Capacite », « Couleur »). */
  produit: { id: string; nom: string; attributsVariante?: string[]; images?: Array<{ id: string; url: string; texteAlternatif: string | null }> }
  revisions: RevisionVariante[]
}

/** Le backend accepte six attributs ; la fenetre en montre trois et en ajoute a la demande. */
const LIGNES_ATTRIBUTS = 6
const LIGNES_VISIBLES = 3
const REVISION_OUVERTE = ['soumise', 'en_verification']

/** Les paires nom/valeur saisies, sans les lignes vides ; null si aucune. */
export function attributsDepuisFormulaire(donnees: FormData): Record<string, string> | null {
  const attributs: Record<string, string> = {}
  const noms = new Set<string>()
  for (let i = 0; i < LIGNES_ATTRIBUTS; i++) {
    const nom = String(donnees.get(`attribut-nom-${i}`) ?? '').trim()
    const valeur = String(donnees.get(`attribut-valeur-${i}`) ?? '').trim()
    if (!nom && !valeur) continue
    if (!nom || !valeur) throw new Error('Chaque attribut a besoin d’un nom et d’une valeur (ex. Couleur : Noir).')
    const cle = nom.toLocaleLowerCase('fr')
    if (noms.has(cle)) throw new Error(`L’attribut « ${nom} » est présent deux fois.`)
    noms.add(cle)
    attributs[nom] = valeur
  }
  return Object.keys(attributs).length ? attributs : null
}

function entier(donnees: FormData, nom: string, requis = true): number | undefined {
  const brut = String(donnees.get(nom) ?? '').trim()
  if (!brut) {
    if (requis) throw new Error('Un montant est requis.')
    return undefined
  }
  const valeur = Number(brut)
  if (!Number.isInteger(valeur) || valeur < 0) throw new Error('Les montants et quantités sont des nombres entiers positifs.')
  return valeur
}

export function revisionOuverte(offre: OffreVariante) {
  const derniere = offre.revisions[0]
  return derniere && REVISION_OUVERTE.includes(derniere.statut) ? derniere : null
}

type FenetreNouvelleVarianteProps = {
  boutiqueId: string
  origine: OffreVariante | null
  onFermer: () => void
  onCreee: () => Promise<void>
}

export function FenetreNouvelleVariante(props: FenetreNouvelleVarianteProps) {
  return <FenetreNouvelleVarianteContenu key={props.origine?.id ?? 'fermee'} {...props} />
}

function FenetreNouvelleVarianteContenu({ boutiqueId, origine, onFermer, onCreee }: FenetreNouvelleVarianteProps) {
  // Les attributs de la categorie sont proposes d'office ; le marchand peut en ajouter.
  const proposes = (origine?.produit.attributsVariante ?? []).slice(0, LIGNES_ATTRIBUTS)
  const [lignes, setLignes] = useState(Math.max(LIGNES_VISIBLES, proposes.length))
  const [imageIds, setImageIds] = useState<string[]>([])
  const [imagePrincipaleId, setImagePrincipaleId] = useState<string | null>(null)
  function basculerImage(imageId: string) {
    setImageIds((actuelles) => {
      if (actuelles.includes(imageId)) {
        const suivantes = actuelles.filter((id) => id !== imageId)
        if (imagePrincipaleId === imageId) setImagePrincipaleId(suivantes[0] ?? null)
        return suivantes
      }
      const suivantes = [...actuelles, imageId]
      if (!imagePrincipaleId) setImagePrincipaleId(imageId)
      return suivantes
    })
  }
  async function valider(donnees: FormData) {
    if (!origine) return
    const attributs = attributsDepuisFormulaire(donnees)
    const libelle = String(donnees.get('libelle') ?? '').trim() || (attributs ? Object.values(attributs).join(' / ') : '')
    if (!libelle) throw new Error('Donnez un nom à la variante, ou au moins un attribut.')
    const prixFcfa = entier(donnees, 'prix')!
    const quantiteInitiale = entier(donnees, 'quantite', false)
    const prixReferenceFcfa = entier(donnees, 'prix-reference', false)
    const quantiteMaximale = entier(donnees, 'maximum', false)
    if (quantiteMaximale !== undefined && (quantiteMaximale < 1 || quantiteMaximale > MAX_QUANTITE_MAXIMALE)) throw new Error(`Le maximum commandable doit être compris entre 1 et ${MAX_QUANTITE_MAXIMALE.toLocaleString('fr-FR')}.`)
    if (prixReferenceFcfa !== undefined && prixReferenceFcfa <= prixFcfa) throw new Error('Le prix barré doit être supérieur au prix de vente.')
    await api(`/marketplace/boutiques/${boutiqueId}/offres/${origine.id}/variantes`, {
      methode: 'POST',
      corps: {
        libelleVariante: libelle,
        attributsVariante: attributs ?? undefined,
        // Vide : KatiMarket compose la reference (prefixe boutique, nom du produit, numerotation).
        ...(String(donnees.get('reference') ?? '').trim() ? { referenceVendeur: String(donnees.get('reference')).trim() } : {}),
        prixFcfa,
        quantiteMaximale: quantiteMaximale ?? null,
        ...(quantiteInitiale === undefined ? {} : { quantiteInitiale }),
        prixReferenceFcfa,
        ...(imageIds.length ? { imageIds, imagePrincipaleId: imagePrincipaleId ?? imageIds[0] } : {}),
      },
    })
    await onCreee()
    onFermer()
  }

  return (
    <FenetreAction
      ouverte={Boolean(origine)}
      titre="Ajouter une variante"
      description={origine ? <>Variante de <strong>{origine.produit.nom}</strong>. Elle reprend l’état, la garantie et la livraison de l’offre d’origine, avec son propre prix et son propre stock. KatiMarket la valide avant publication.</> : null}
      libelleValider="Soumettre la variante"
      onValider={valider}
      onFermer={onFermer}
    >
      <fieldset className="grid gap-2">
        <legend className="text-small font-semibold">Attributs <span className="font-normal text-ink-3">(facultatif, jusqu’à {LIGNES_ATTRIBUTS})</span></legend>
        {Array.from({ length: lignes }, (_, i) => (
          <div key={i} className="grid grid-cols-2 gap-2">
            <input name={`attribut-nom-${i}`} maxLength={40} aria-label={`Nom de l’attribut ${i + 1}`} defaultValue={proposes[i]} placeholder={['Capacité', 'Couleur', 'Taille', 'Matière', 'Garantie fabricant', 'Connectivité'][i]} className="rounded-control border border-rule bg-surface p-3 text-small" />
            <input name={`attribut-valeur-${i}`} maxLength={60} aria-label={`Valeur de l’attribut ${i + 1}`} placeholder={['128 Go', 'Noir', 'XL', 'Coton', '2 ans', '5G'][i]} className="rounded-control border border-rule bg-surface p-3 text-small" />
          </div>
        ))}
        {lignes < LIGNES_ATTRIBUTS ? <button type="button" onClick={() => setLignes((n) => Math.min(LIGNES_ATTRIBUTS, n + 1))} className="justify-self-start min-h-11 rounded-control border border-dashed border-rule px-3 text-small font-semibold">+ Ajouter un attribut</button> : null}
      </fieldset>
      <ChampTexte nom="libelle" libelle="Nom affiché au client" aide="Vide : composé à partir des attributs (ex. 128 Go / Noir)." maxLength={120} />
      <ChampTexte nom="reference" libelle="Référence vendeur (facultatif)" aide="Vide : KatiMarket la crée pour vous." maxLength={80} placeholder="Automatique" />
      <div className="grid grid-cols-2 gap-3">
        <ChampTexte nom="prix" libelle="Prix FCFA" required inputMode="numeric" pattern="[0-9]+" />
        <ChampTexte nom="prix-reference" libelle="Prix barré" inputMode="numeric" pattern="[0-9]*" />
      </div>
      <p className="text-micro text-ink-3">Pour apparaître dans Promotions et Soldes, indiquez un prix barré supérieur au prix de vente. La remise apparaîtra après validation de la variante.</p>
      <ChampTexte nom="quantite" libelle="Quantité initiale (facultatif)" aide="Si elle reste vide, le statut du stock décide de la disponibilité." inputMode="numeric" pattern="[0-9]*" />
      <ChampTexte nom="maximum" libelle="Maximum commandable (facultatif)" aide="Laissez vide pour ne pas fixer de plafond." inputMode="numeric" pattern="[0-9]*" defaultValue={String(origine?.revisions[0]?.quantiteMaximale ?? origine?.quantiteMaximale ?? '')} />
      {origine?.produit.images?.length ? <fieldset className="grid gap-2">
        <legend className="text-small font-semibold">Images de la variante <span className="font-normal text-ink-3">(facultatif)</span></legend>
        <p className="text-micro text-ink-3">Sélectionnez les photos correspondantes, puis choisissez celle qui deviendra principale.</p>
        <div className="flex flex-wrap gap-2">{origine.produit.images.map((image) => {
          const selectionnee = imageIds.includes(image.id)
          const principale = imagePrincipaleId === image.id
          return <div key={image.id} className={`grid gap-1 rounded-control border p-1 ${principale ? 'border-secondary' : selectionnee ? 'border-primary' : 'border-rule'}`}>
            <button type="button" aria-pressed={selectionnee} onClick={() => basculerImage(image.id)} className="relative h-20 w-20 overflow-hidden rounded-control bg-space">
              <Image src={image.url} alt={image.texteAlternatif || `Photo de ${origine.produit.nom}`} fill sizes="80px" className="object-cover" />
              <span className="absolute bottom-1 right-1 rounded-full bg-primary px-1.5 py-0.5 text-micro font-bold text-white">{selectionnee ? imageIds.indexOf(image.id) + 1 : '+'}</span>
            </button>
            {selectionnee ? <button type="button" onClick={() => setImagePrincipaleId(image.id)} className="text-micro font-semibold text-primary">{principale ? 'Principale' : 'Définir principale'}</button> : null}
          </div>
        })}</div>
      </fieldset> : null}
    </FenetreAction>
  )
}

export function FenetrePrixVariante({ boutiqueId, offre, onFermer, onSoumis }: {
  boutiqueId: string
  offre: OffreVariante | null
  onFermer: () => void
  onSoumis: () => Promise<void>
}) {
  const base = offre?.revisions[0]

  async function valider(donnees: FormData) {
    if (!offre || !base) return
    const prixFcfa = entier(donnees, 'prix')!
    const prixReferenceFcfa = entier(donnees, 'prix-reference', false)
    if (prixReferenceFcfa !== undefined && prixReferenceFcfa <= prixFcfa) throw new Error('Le prix barré doit être supérieur au prix de vente.')
    // Seul un nouveau minimum passe encore en validation : la revision reprend le reste de la derniere version.
    const minimumActuel = base.quantiteMinimale || offre.quantiteMinimale || 1
    const minimum = entier(donnees, 'minimum', false) || minimumActuel
    const maximumActuel = base.quantiteMaximale ?? offre.quantiteMaximale ?? null
    const maximumSaisi = entier(donnees, 'maximum', false)
    const maximum = maximumSaisi ?? null
    if (maximumSaisi !== undefined && (maximumSaisi < 1 || maximumSaisi > MAX_QUANTITE_MAXIMALE)) throw new Error(`Le maximum commandable doit être compris entre 1 et ${MAX_QUANTITE_MAXIMALE.toLocaleString('fr-FR')}.`)
    if (maximum !== null && maximum < minimum) throw new Error('Le maximum commandable doit être supérieur ou égal au minimum.')
    // Le prix et le prix barre sont publies tout de suite (6 novembre 2026).
    await api(`/marketplace/boutiques/${boutiqueId}/offres/${offre.id}/prix`, { methode: 'POST', corps: { prixFcfa, prixReferenceFcfa: prixReferenceFcfa ?? null } })
    if (minimum !== minimumActuel || maximum !== maximumActuel) await api(`/marketplace/boutiques/${boutiqueId}/offres/${offre.id}/revisions`, {
      methode: 'POST',
      corps: {
        titre: base.titre,
        description: base.description ?? undefined,
        prixFcfa,
        prixReferenceFcfa,
        quantiteMaximale: maximum,
        etat: base.etat,
        garantieMois: base.garantieMois,
        modesLivraison: base.modesLivraison,
        villesLivraison: base.villesLivraison,
        delaiMaxJours: base.delaiMaxJours,
        quantiteMinimale: minimum,
        libelleVariante: base.libelleVariante ?? offre.libelleVariante ?? undefined,
        attributsVariante: base.attributsVariante ?? offre.attributsVariante ?? undefined,
      },
    })
    await onSoumis()
    onFermer()
  }

  return (
    <FenetreAction
      ouverte={Boolean(offre)}
      titre="Prix et limites de commande"
      description={offre ? <>{offre.produit.nom}{offre.libelleVariante ? <> — <strong>{offre.libelleVariante}</strong></> : null}. Le prix et le prix barré sont publiés tout de suite. Les limites de commande s’appliquent après validation par KatiMarket.</> : null}
      libelleValider="Enregistrer"
      onValider={valider}
      onFermer={onFermer}
    >
      <div className="grid grid-cols-2 gap-3">
        <ChampTexte nom="prix" libelle="Prix FCFA" required inputMode="numeric" pattern="[0-9]+" defaultValue={String(base?.prixFcfa ?? offre?.prixFcfa ?? '')} />
        <ChampTexte nom="prix-reference" libelle="Prix barré" inputMode="numeric" pattern="[0-9]*" defaultValue={base?.prixReferenceFcfa ? String(base.prixReferenceFcfa) : ''} />
      </div>
      <p className="text-micro text-ink-3">Pour apparaître dans Promotions et Soldes, indiquez un prix barré supérieur au prix de vente. Le prix est publié immédiatement si l’offre est déjà publiée et disponible.</p>
      <ChampTexte nom="minimum" libelle="Minimum de commande" aide="La plus petite quantité qu’un client peut commander ou demander en devis." required inputMode="numeric" pattern="[1-9][0-9]{0,3}" defaultValue={String(base?.quantiteMinimale ?? offre?.quantiteMinimale ?? 1)} />
      <ChampTexte nom="maximum" libelle="Maximum commandable (facultatif)" aide="Laissez vide pour ne pas fixer de plafond." inputMode="numeric" pattern="[0-9]*" defaultValue={String(base?.quantiteMaximale ?? offre?.quantiteMaximale ?? '')} />
    </FenetreAction>
  )
}
