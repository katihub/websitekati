'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'

import styles from '@/app/espace-vendeur/seller-workspace.module.css'
import { api } from '@/lib/api'
import { erreurActionnable } from '@/lib/erreur-actionnable'

type OffrePublicitaire = { id: string; titre: string | null; prixFcfa: number | null; produit: { nom: string; slug: string; images?: Array<{ url: string }> } }
type Campagne = {
  id: string
  pack: 'standard' | 'premium'
  statut: string
  statutAffiche: string
  dateDebut: string
  dateFin: string
  nombreJours: number
  totalFcfa: number
  offres: Array<{ offre: OffrePublicitaire }>
  remboursement?: { statut: string; montantFcfa: number } | null
}
type Donnees = {
  reglages: {
    actif: boolean
    standardActif: boolean
    premiumActif: boolean
    prixParOffreJourFcfa: number
    prixPremiumParOffreJourFcfa: number
    minimumOffres: number
    maximumOffres: number
  }
  campagnes: Campagne[]
  offres: OffrePublicitaire[]
}

const argent = (valeur: number) => `${new Intl.NumberFormat('fr-FR').format(valeur)} FCFA`
const dateCameroun = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Douala', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date())
const libelleStatut: Record<string, string> = {
  en_attente_paiement: 'En attente de paiement', programmee: 'Programmée', active: 'Active', terminee: 'Terminée',
  suspendue: 'Suspendue', annulee: 'Annulée', remboursee: 'Remboursée',
}

export function PublicitesBoutique({ boutiqueId }: { boutiqueId: string }) {
  const [donnees, setDonnees] = useState<Donnees | null>(null)
  const [selection, setSelection] = useState<string[]>([])
  const [dateDebut, setDateDebut] = useState(dateCameroun)
  const [nombreJours, setNombreJours] = useState(1)
  const [pack, setPack] = useState<'standard' | 'premium'>('standard')
  const [campagneAPayer, setCampagneAPayer] = useState<string | null>(null)
  const [telephone, setTelephone] = useState('')
  const [operateur, setOperateur] = useState<'orange' | 'mtn'>('orange')
  const [chargement, setChargement] = useState(true)
  const [action, setAction] = useState(false)
  const [message, setMessage] = useState('')

  const charger = useCallback(async () => {
    setChargement(true)
    try { setDonnees(await api<Donnees>(`/marketplace/publicites/boutiques/${boutiqueId}`)); setMessage('') }
    catch (cause) { setMessage(erreurActionnable(cause)) }
    finally { setChargement(false) }
  }, [boutiqueId])

  useEffect(() => {
    let actif = true
    api<Donnees>(`/marketplace/publicites/boutiques/${boutiqueId}`)
      .then((resultat) => { if (actif) { setDonnees(resultat); setMessage('') } })
      .catch((cause: unknown) => { if (actif) setMessage(erreurActionnable(cause)) })
      .finally(() => { if (actif) setChargement(false) })
    return () => { actif = false }
  }, [boutiqueId])

  const packSelectionne = pack === 'standard' && donnees && !donnees.reglages.standardActif && donnees.reglages.premiumActif
    ? 'premium'
    : pack === 'premium' && donnees && !donnees.reglages.premiumActif && donnees.reglages.standardActif
      ? 'standard'
      : pack
  const prixJournalier = packSelectionne === 'premium'
    ? donnees?.reglages.prixPremiumParOffreJourFcfa ?? 0
    : donnees?.reglages.prixParOffreJourFcfa ?? 0
  const packActif = packSelectionne === 'premium' ? donnees?.reglages.premiumActif : donnees?.reglages.standardActif
  const total = useMemo(() => prixJournalier * selection.length * nombreJours, [prixJournalier, selection.length, nombreJours])
  const dateFinPrevue = useMemo(() => {
    const debut = new Date(`${dateDebut}T00:00:00.000Z`)
    if (Number.isNaN(debut.getTime()) || nombreJours < 1) return ''
    debut.setUTCDate(debut.getUTCDate() + nombreJours - 1)
    return debut.toLocaleDateString('fr-FR', { timeZone: 'UTC' })
  }, [dateDebut, nombreJours])

  function basculer(id: string) {
    const maximum = donnees?.reglages.maximumOffres ?? 10
    setSelection((actuelle) => actuelle.includes(id) ? actuelle.filter((offreId) => offreId !== id) : actuelle.length < maximum ? [...actuelle, id] : actuelle)
  }

  async function creer(event: FormEvent) {
    event.preventDefault()
    setAction(true); setMessage('')
    try {
      const campagne = await api<Campagne>(`/marketplace/publicites/boutiques/${boutiqueId}`, { methode: 'POST', corps: { pack: packSelectionne, offreIds: selection, dateDebut, nombreJours } })
      setCampagneAPayer(campagne.id); setSelection([]); setMessage('Campagne créée. Confirmez maintenant son paiement.'); await charger()
    } catch (cause) { setMessage(erreurActionnable(cause)) }
    finally { setAction(false) }
  }

  async function payer(event: FormEvent) {
    event.preventDefault()
    if (!campagneAPayer) return
    setAction(true); setMessage('')
    try {
      const resultat = await api<{ statut: string }>(`/paiements/publicites/${campagneAPayer}/direct`, { methode: 'POST', corps: { telephone, operateur } })
      setMessage(resultat.statut === 'paye' ? 'Paiement confirmé : la campagne est programmée.' : 'Demande envoyée sur le téléphone. La campagne sera programmée après confirmation.'); setCampagneAPayer(null); await charger()
    } catch (cause) { setMessage(erreurActionnable(cause)) }
    finally { setAction(false) }
  }

  async function annuler(id: string) {
    if (!window.confirm('Annuler cette campagne ? Avant son début, le montant payé sera remboursé intégralement.')) return
    setAction(true); setMessage('')
    try { await api(`/marketplace/publicites/boutiques/${boutiqueId}/${id}/annulation`, { methode: 'POST' }); setMessage('Campagne annulée.'); await charger() }
    catch (cause) { setMessage(erreurActionnable(cause)) }
    finally { setAction(false) }
  }

  if (chargement) return <p className={styles.dashboardEmpty}>Chargement des campagnes…</p>
  if (!donnees) return <section className={styles.featureList}><p className={styles.feedback} role="alert">{message || 'Publicités indisponibles.'}</p><button onClick={() => void charger()}>Réessayer</button></section>

  return <div className={styles.featureGrid}>
    <section className={styles.featureList}>
      <header><h2>Vos campagnes</h2><span>{donnees.campagnes.length}</span></header>
      {message ? <p className={styles.feedback} role="status">{message}</p> : null}
      {donnees.campagnes.length ? <ul>{donnees.campagnes.map((campagne) => <li key={campagne.id}>
        <div><strong>{campagne.offres.map(({ offre }) => offre.produit.nom).join(', ')}</strong><small>Pack {campagne.pack === 'premium' ? 'Premium · plateforme et réseaux sociaux' : 'Standard · plateforme KatiMarket'}</small><small>{new Date(campagne.dateDebut).toLocaleDateString('fr-FR')} – {new Date(campagne.dateFin).toLocaleDateString('fr-FR')} · {campagne.nombreJours} jour(s)</small>{campagne.remboursement ? <small>Remboursement : {libelleStatut[campagne.remboursement.statut] ?? campagne.remboursement.statut}</small> : null}</div>
        <div className={styles.offerMeta}><span>{argent(campagne.totalFcfa)}</span><b data-status={campagne.statutAffiche}>{libelleStatut[campagne.statutAffiche] ?? campagne.statutAffiche}</b>{campagne.statut === 'en_attente_paiement' ? <button type="button" className={styles.lienAction} onClick={() => setCampagneAPayer(campagne.id)}>Payer</button> : null}{['en_attente_paiement', 'programmee'].includes(campagne.statut) ? <button type="button" className={styles.lienAction} disabled={action} onClick={() => void annuler(campagne.id)}>Annuler</button> : null}</div>
      </li>)}</ul> : <p className={styles.blank}>Aucune campagne publicitaire.</p>}
    </section>
    <section className={styles.actionPanel}>
      {campagneAPayer ? <><h2>Payer la campagne</h2><p>Le montant est relu par le serveur. Une campagne n’est affichée qu’après confirmation de KratosPay.</p><form onSubmit={payer}><label>Numéro Mobile Money<input required inputMode="tel" pattern="(?:\+?237)?6[0-9]{8}" value={telephone} onChange={(event) => setTelephone(event.target.value)} placeholder="6XXXXXXXX" /></label><label>Opérateur<select value={operateur} onChange={(event) => setOperateur(event.target.value as 'orange' | 'mtn')}><option value="orange">Orange Money</option><option value="mtn">MTN MoMo</option></select></label><button disabled={action}>{action ? 'Envoi…' : 'Envoyer la demande de paiement'}</button><button type="button" className={styles.lienAction} onClick={() => setCampagneAPayer(null)}>Revenir</button></form></> : <><h2>Créer une campagne</h2><p>Choisissez entre {donnees.reglages.minimumOffres} et {donnees.reglages.maximumOffres} produits, puis le pack de diffusion.</p>{donnees.reglages.actif ? <form onSubmit={creer}><fieldset><legend>Pack publicitaire</legend><label><input type="radio" name="pack-publicitaire" value="standard" checked={packSelectionne === 'standard'} disabled={!donnees.reglages.standardActif} onChange={() => setPack('standard')} /><span><strong>Pack Standard · {argent(donnees.reglages.prixParOffreJourFcfa)}</strong><small>Par produit et par jour · diffusion sur la plateforme KatiMarket.</small>{!donnees.reglages.standardActif ? <small>Temporairement indisponible</small> : null}</span></label><label><input type="radio" name="pack-publicitaire" value="premium" checked={packSelectionne === 'premium'} disabled={!donnees.reglages.premiumActif} onChange={() => setPack('premium')} /><span><strong>Pack Premium · {argent(donnees.reglages.prixPremiumParOffreJourFcfa)}</strong><small>Par produit et par jour · diffusion sur KatiMarket et sur les réseaux sociaux gérés par l’équipe KatiMarket.</small>{!donnees.reglages.premiumActif ? <small>Temporairement indisponible</small> : null}</span></label></fieldset><fieldset><legend>Produits à sponsoriser</legend>{donnees.offres.map((offre) => <label key={offre.id}><input type="checkbox" checked={selection.includes(offre.id)} onChange={() => basculer(offre.id)} /> {offre.produit.nom}{offre.titre ? ` — ${offre.titre}` : ''}</label>)}</fieldset><label>Date de début<input required type="date" min={dateCameroun()} value={dateDebut} onChange={(event) => setDateDebut(event.target.value)} /></label><label>Nombre de jours<input required type="number" min="1" max="365" value={nombreJours} onChange={(event) => setNombreJours(Number(event.target.value))} /></label>{dateFinPrevue ? <p>Date de fin incluse : <strong>{dateFinPrevue}</strong></p> : null}<p><strong>Total {packSelectionne === 'premium' ? 'Premium' : 'Standard'} : {argent(total)}</strong></p><button disabled={!packActif || action || selection.length < donnees.reglages.minimumOffres || selection.length > donnees.reglages.maximumOffres}>{action ? 'Création…' : 'Créer et payer'}</button></form> : <p className={styles.feedback}>Les nouvelles campagnes sont temporairement désactivées.</p>}</>}
    </section>
  </div>
}
