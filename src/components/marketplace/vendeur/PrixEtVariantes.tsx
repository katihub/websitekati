'use client'

/* eslint-disable @next/next/no-img-element -- apercus blob locaux avant televersement */

import { Fragment, useRef, useState } from 'react'

import { libelleStatutStock, STATUTS_STOCK } from '@/lib/stock'
import { axeVarianteFacultatif, genererCombinaisonsVariantes, LIGNE_VIDE, MAX_VARIANTES, problemesVariantes, reordonnerImagesVariante, type LigneVariante } from '@/lib/variantes-produit'
import styles from './prix-variantes.module.css'

/**
 * LE PRIX ET LES VARIANTES D'UN NOUVEAU PRODUIT (6 novembre 2026) : une ligne par
 * variante, avec sa reference, son prix, son prix barre, son minimum commandable et
 * son statut de stock. Un produit sans variante garde une seule ligne, sans nom.
 *
 * LA REFERENCE EST FACULTATIVE (13 novembre 2026) : laissee vide, KatiMarket la
 * compose (prefixe boutique, nom du produit, numerotation). Une ligne fautive
 * montre son message en rouge, sous elle, et le champ en cause est entoure.
 */
export {
  erreurVariante,
  erreurVariantes,
  LIGNE_VIDE,
  MAX_VARIANTES,
  problemesVariantes,
  problemeVariante,
  variantesPourApi,
  type LigneVariante,
  type ProblemeVariante,
} from '@/lib/variantes-produit'

/**
 * `afficherErreurs` : apres un envoi refuse, toutes les lignes fautives se montrent ;
 * avant, une ligne ne se signale que des que le vendeur a commence a la remplir.
 */
function GenerateurVariantes({ axes, lignes, maximum, disabled, onGenerer }: { axes: string[]; lignes: LigneVariante[]; maximum: number; disabled: boolean; onGenerer: (lignes: LigneVariante[]) => void }) {
  const [valeurs, setValeurs] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const apercu = genererCombinaisonsVariantes(axes, valeurs, lignes[0] ?? LIGNE_VIDE, maximum)
  const generer = () => {
    if (apercu.erreur) return setMessage(apercu.erreur)
    onGenerer(apercu.lignes)
    setMessage(`${apercu.lignes.length} variante(s) générée(s). Complétez maintenant leurs prix, stocks et images.`)
  }
  return <section className={styles.generateur} aria-label="Générateur de combinaisons">
    <div><strong>Générer toutes les combinaisons</strong><p>Séparez les valeurs par une virgule. Exemple : Noir, Bleu puis 128 Go, 256 Go.</p></div>
    <div className={styles.axesGenerateur}>{axes.map((axe) => <label key={axe}>{axe}{axeVarianteFacultatif(axe) ? <small> (facultatif)</small> : null}<input value={valeurs[axe] ?? ''} disabled={disabled} placeholder={`Ex. ${axe === 'Couleur' ? 'Noir, Bleu' : 'Valeur 1, Valeur 2'}`} onChange={(event) => { setValeurs((actuelles) => ({ ...actuelles, [axe]: event.target.value })); setMessage('') }} /></label>)}</div>
    <div className={styles.actionsGenerateur}><button type="button" disabled={disabled || Boolean(apercu.erreur)} onClick={generer}>Générer {apercu.lignes.length || ''} combinaison(s)</button><span className={apercu.erreur ? styles.erreurGenerateur : ''} role={apercu.erreur ? 'alert' : 'status'}>{message || apercu.erreur || `${apercu.lignes.length} combinaison(s), ${maximum} maximum`}</span></div>
  </section>
}

export function PrixEtVariantes({ lignes, onChange, onAjouterPhotos, axes = [], photos = [], suiviStock = true, disabled = false, afficherErreurs = false, maximum = MAX_VARIANTES }: { lignes: LigneVariante[]; onChange: (lignes: LigneVariante[]) => void; onAjouterPhotos?: (rang: number, fichiers: FileList) => void | Promise<void>; axes?: string[]; photos?: Array<{ url: string }>; suiviStock?: boolean; disabled?: boolean; afficherErreurs?: boolean; maximum?: number }) {
  const [galeriesOuvertes, setGaleriesOuvertes] = useState<Set<number>>(() => new Set())
  const importeursImages = useRef(new Map<number, HTMLInputElement>())
  const changer = (rang: number, champ: keyof LigneVariante, valeur: string | boolean) => onChange(lignes.map((ligne, i) => (i === rang ? { ...ligne, [champ]: valeur } : ligne)))
  const changerAttribut = (rang: number, axe: string, valeur: string) => onChange(lignes.map((ligne, i) => i === rang ? { ...ligne, attributs: { ...ligne.attributs, [axe]: valeur } } : ligne))
  const basculerPhoto = (rang: number, url: string) => onChange(lignes.map((ligne, i) => i === rang ? { ...ligne, imageUrls: ligne.imageUrls.includes(url) ? ligne.imageUrls.filter((image) => image !== url) : [...ligne.imageUrls, url] } : ligne))
  const basculerGalerie = (rang: number) => setGaleriesOuvertes((ouvertes) => {
    const suivantes = new Set(ouvertes)
    if (suivantes.has(rang)) suivantes.delete(rang)
    else suivantes.add(rang)
    return suivantes
  })
  const reordonnerPhoto = (rang: number, source: string, cible: string) => onChange(lignes.map((ligne, i) => i === rang ? { ...ligne, imageUrls: reordonnerImagesVariante(ligne.imageUrls, source, cible) } : ligne))
  const plusieurs = lignes.length > 1
  const afficherConfiguration = plusieurs || axes.length > 0
  const problemes = problemesVariantes(lignes, suiviStock, axes)
  const entamee = (ligne: LigneVariante) => Boolean(ligne.prix.trim() || ligne.reference.trim() || ligne.libelle.trim() || Object.values(ligne.attributs).some(Boolean))
  const nombreColonnes = (afficherConfiguration ? 1 : 0) + (suiviStock ? 10 : 9)
  return <div className={styles.variantes}>
    {axes.length ? <GenerateurVariantes key={axes.join('|')} axes={axes} lignes={lignes} maximum={maximum} disabled={disabled} onGenerer={onChange} /> : null}
    <div className={styles.scroll}>
      <table className={styles.table}>
        <thead><tr>
          {afficherConfiguration ? <th>{axes.length ? 'Configuration' : 'Variante'} {plusieurs ? <b>*</b> : <small>(recommandé)</small>}</th> : null}<th>Référence <small>(automatique si vide)</small></th><th>Prix FCFA <b>*</b></th><th>Prix barré</th><th>Minimum commandable</th><th>Maximum commandable <small>(facultatif)</small></th>{suiviStock ? <th>Quantité initiale <small>(facultatif)</small></th> : null}<th>Statut du stock</th><th>Mode de commande</th><th>Images de la variante</th><th><span className={styles.sr}>Retirer</span></th>
        </tr></thead>
        <tbody>{lignes.map((ligne, rang) => {
          const probleme = afficherErreurs || entamee(ligne) ? problemes[rang] : null
          const fautif = (champ: keyof LigneVariante) => (probleme?.champ === champ ? true : undefined)
          const idErreur = `variante-erreur-${rang}`
          const decrit = (champ: keyof LigneVariante) => (probleme?.champ === champ ? idErreur : undefined)
          return <Fragment key={rang}>
            <tr data-error={probleme ? true : undefined}>
              {afficherConfiguration ? <td>{axes.length ? <div className={styles.axes}>{axes.map((axe) => <label key={axe}>{axe}{axeVarianteFacultatif(axe) ? <small> (facultatif)</small> : null}<input aria-label={`${axe} de la variante ${rang + 1}`} aria-invalid={fautif('attributs')} aria-describedby={decrit('attributs')} value={ligne.attributs[axe] ?? ''} maxLength={60} disabled={disabled} placeholder={`Ex. ${axe === 'Couleur' ? 'Noir' : axe}`} onChange={(e) => changerAttribut(rang, axe, e.target.value)} /></label>)}</div> : <input aria-label={`Nom de la variante ${rang + 1}`} aria-invalid={fautif('libelle')} aria-describedby={decrit('libelle')} value={ligne.libelle} maxLength={120} disabled={disabled} placeholder="Ex. 128 Go / Noir" onChange={(e) => changer(rang, 'libelle', e.target.value)} />}</td> : null}
              <td><input aria-label={`Référence de la variante ${rang + 1}`} aria-invalid={fautif('reference')} aria-describedby={decrit('reference')} value={ligne.reference} maxLength={120} disabled={disabled} placeholder="Automatique" onChange={(e) => changer(rang, 'reference', e.target.value)} /></td>
              <td><input aria-label={`Prix de la variante ${rang + 1}`} aria-invalid={fautif('prix')} aria-describedby={decrit('prix')} value={ligne.prix} inputMode="numeric" disabled={disabled} placeholder="149000" onChange={(e) => changer(rang, 'prix', e.target.value)} /></td>
              <td><input aria-label={`Prix barré de la variante ${rang + 1}`} aria-invalid={fautif('prixBarre')} aria-describedby={decrit('prixBarre')} value={ligne.prixBarre} inputMode="numeric" disabled={disabled} placeholder="Facultatif" onChange={(e) => changer(rang, 'prixBarre', e.target.value)} /></td>
              <td><input aria-label={`Minimum commandable de la variante ${rang + 1}`} aria-invalid={fautif('minimum')} aria-describedby={decrit('minimum')} value={ligne.minimum} inputMode="numeric" disabled={disabled} onChange={(e) => changer(rang, 'minimum', e.target.value)} /></td>
              <td><input aria-label={`Maximum commandable de la variante ${rang + 1}`} aria-invalid={fautif('maximum')} aria-describedby={decrit('maximum')} value={ligne.maximum} inputMode="numeric" disabled={disabled} placeholder="Aucun" onChange={(e) => changer(rang, 'maximum', e.target.value)} /></td>
              {suiviStock ? <td><input aria-label={`Quantité initiale de la variante ${rang + 1}`} aria-invalid={fautif('quantite')} aria-describedby={decrit('quantite')} value={ligne.quantite} inputMode="numeric" disabled={disabled} placeholder="Facultatif" onChange={(e) => changer(rang, 'quantite', e.target.value)} /></td> : null}
              <td><select aria-label={`Statut du stock de la variante ${rang + 1}`} value={ligne.statut} disabled={disabled} onChange={(e) => changer(rang, 'statut', e.target.value)}>{STATUTS_STOCK.map((statut) => <option key={statut} value={statut}>{libelleStatutStock(statut)}</option>)}</select></td>
              <td><select aria-label={`Mode de commande de la variante ${rang + 1}`} value={ligne.devisUniquement ? 'devis' : 'direct'} disabled={disabled} onChange={(e) => changer(rang, 'devisUniquement', e.target.value === 'devis')}><option value="direct">Achat direct</option><option value="devis">Uniquement sur devis</option></select></td>
              <td><div className={styles.importImagesCell}>
                <button type="button" className={styles.importImagesButton} disabled={disabled || !onAjouterPhotos} aria-label={`Importer les images de la variante ${rang + 1}`} onClick={() => importeursImages.current.get(rang)?.click()}>＋ Importer</button>
                <input ref={(element) => { if (element) importeursImages.current.set(rang, element); else importeursImages.current.delete(rang) }} className={styles.importImagesInput} aria-label={`Fichiers image de la variante ${rang + 1}`} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" multiple disabled={disabled || !onAjouterPhotos} onChange={(event) => { const fichiers = event.currentTarget.files; if (fichiers?.length && onAjouterPhotos) void onAjouterPhotos(rang, fichiers); event.currentTarget.value = '' }} />
                <small role="status">{ligne.imageUrls.length ? `${ligne.imageUrls.length} image${ligne.imageUrls.length > 1 ? 's' : ''}` : 'Aucune image'}</small>
              </div></td>
              <td>{plusieurs ? <button type="button" className={styles.retirer} aria-label={`Retirer la variante ${rang + 1}`} disabled={disabled} onClick={() => onChange(lignes.filter((_, i) => i !== rang))}>✕</button> : null}</td>
            </tr>
            {plusieurs ? <tr className={styles.photosVariante}><td colSpan={nombreColonnes}>
              <div className={styles.entetePhotosVariante}>
                <div><strong>Images de cette variante</strong><span role="status">{ligne.imageUrls.length} image{ligne.imageUrls.length > 1 ? 's' : ''} associée{ligne.imageUrls.length > 1 ? 's' : ''}</span></div>
                <button type="button" className={styles.choisirImages} aria-expanded={galeriesOuvertes.has(rang)} aria-controls={`images-variante-${rang}`} disabled={disabled} onClick={() => basculerGalerie(rang)}>
                  {galeriesOuvertes.has(rang) ? 'Masquer les images' : 'Choisir les images de cette variante'}
                </button>
              </div>
              {ligne.imageUrls[0] ? <p className={styles.principaleVariante}>Image principale de la variante : la photo marquée « Principale » ci-dessous.</p> : <p className={styles.aideImagesVariante}>Sans image associée, cette variante utilise la photo principale commune.</p>}
              {galeriesOuvertes.has(rang) ? <div id={`images-variante-${rang}`} className={styles.galerieVariante}>
                <div className={styles.actionsImagesVariante}>
                  <label className={styles.ajouterPhotoVariante}>＋ Ajouter une nouvelle photo
                    <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" multiple disabled={disabled || !onAjouterPhotos} onChange={(event) => { const fichiers = event.currentTarget.files; if (fichiers?.length && onAjouterPhotos) void onAjouterPhotos(rang, fichiers); event.currentTarget.value = '' }} />
                  </label>
                  {ligne.imageUrls.length > 1 ? <small>Glissez les images sélectionnées pour modifier leur ordre.</small> : null}
                </div>
                {photos.length ? <div className={styles.choixPhotos}>{photos.map((photo, index) => {
                  const ordre = ligne.imageUrls.indexOf(photo.url)
                  const active = ordre >= 0
                  return <div key={photo.url} className={styles.choixPhoto} data-selected={active || undefined} draggable={active && !disabled}
                    onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', photo.url) }}
                    onDragOver={(event) => { if (active) { event.preventDefault(); event.dataTransfer.dropEffect = 'move' } }}
                    onDrop={(event) => { event.preventDefault(); const source = event.dataTransfer.getData('text/plain'); if (source) reordonnerPhoto(rang, source, photo.url) }}>
                    <button type="button" aria-label={`Photo ${index + 1}${active ? `, associée en position ${ordre + 1}` : ', non associée'}`} aria-pressed={active} disabled={disabled} onClick={() => basculerPhoto(rang, photo.url)}>
                      <img src={photo.url} alt="" draggable={false}/><span>{active ? ordre + 1 : '＋'}</span>
                    </button>
                    {ordre === 0 ? <b>Principale</b> : active ? <small>Image {ordre + 1}</small> : <small>Cliquer pour associer</small>}
                  </div>
                })}</div> : <p className={styles.aideImagesVariante}>Aucune photo pour le moment. Ajoutez-en une : elle sera automatiquement associée à cette variante.</p>}
              </div> : null}
            </td></tr> : null}
            {probleme ? <tr className={styles.ligneErreur}><td colSpan={nombreColonnes} id={idErreur} role="alert" data-testid={`variante-erreur-${rang}`}>⚠ {plusieurs ? `Variante ${rang + 1} : ` : ''}{probleme.message}</td></tr> : null}
          </Fragment>
        })}</tbody>
      </table>
    </div>
    {lignes.length < maximum ? <button type="button" className={styles.ajouter} disabled={disabled} onClick={() => onChange([...lignes, { ...LIGNE_VIDE }])} data-testid="ajouter-variante">＋ Ajouter une variante</button> : null}
  </div>
}
