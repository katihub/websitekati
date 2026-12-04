export type CommandeVendeurFiltrable = {
  reference: string
  statut: string
  lignesRefusables?: boolean
  lignes: Array<{
    produitNomCapture: string
    quantiteRefusee?: number
  }>
}

export function filtrerCommandesVendeur<T extends CommandeVendeurFiltrable>(
  commandes: T[],
  recherche: string,
  statut: string,
): T[] {
  const terme = recherche.trim().toLocaleLowerCase('fr')
  return commandes.filter(commande => {
    if (statut && commande.statut !== statut) return false
    if (!terme) return true
    return commande.reference.toLocaleLowerCase('fr').includes(terme)
      || commande.statut.toLocaleLowerCase('fr').includes(terme)
      || commande.lignes.some(ligne => ligne.produitNomCapture.toLocaleLowerCase('fr').includes(terme))
  })
}

export function capacitesCommandeVendeur(commande: CommandeVendeurFiltrable) {
  return {
    peutSignalerIndisponible: Boolean(
      commande.lignesRefusables
      && commande.lignes.some(ligne => (ligne.quantiteRefusee ?? 0) === 0),
    ),
    peutGererLivraison: true,
    peutVoirPaiement: true,
    peutImprimer: true,
  }
}
