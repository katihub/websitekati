import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { MarketplaceText } from '@/lib/language'
import { getBanners } from '@/lib/banners'
import { piecesDuPanel } from '@/lib/carrousel-accueil'
import { lireAccueilMarketplace, lireCategoriesMarketplace, lireOffresMarketplace, lireOffresSponsorisees } from '@/lib/marketplace-data'
import { interleaveCategoryProducts } from '@/lib/mixed-category-products'
import { MarketplaceAvantages } from './MarketplaceAvantages'
import { MarketplaceCategoryMenu } from './MarketplaceCategoryMenu'
import { DerniersArrivages } from './DerniersArrivages'
import { MarketplaceHeroCarousel } from './MarketplaceHeroCarousel'
import { PromosCarrousel } from './PromosCarrousel'
import { AccueilMediaRail } from './AccueilMediaRail'
import { MarquesAccueil } from './MarquesAccueil'
import { ProductCard } from './ProductCardAccueil'
import { ProductCarouselAccueil } from './ProductCarouselAccueil'
import { CategoryProductShowcase, type CategoryProductGroup } from './CategoryProductShowcase'
import { ShopCarouselAccueil } from './ShopCarouselAccueil'
import { NewsletterKatihub, VendreSurKatihub } from './VendreSurKatihub'
import { PubAccueil } from './PubAccueil'
import { RayonsAccueil, type RayonAccueil } from './RayonsAccueil'
import styles from './marketplace-home-v2.module.css'

const POPULAR = [['📱', 'Smartphones'], ['💻', 'Ordinateurs'], ['👗', 'Mode & Vêtements'], ['🛋️', 'Maison & Décoration'], ['🧴', 'Beauté & Soins'], ['🏋️', 'Sports & Fitness'], ['🧸', 'Enfants & Jouets'], ['🍳', 'Électroménager']]
function SectionHead({ title, href, label = <MarketplaceText id="viewAll" /> }: { title: ReactNode; href: string; label?: ReactNode }) {
  return <header className={styles.sectionHead}><h2>{title}</h2><Link href={href}>{label}<span>→</span></Link></header>
}

export async function MarketplaceHome() {
  const [{ boutiques, offres }, bannieres, categories, comptes, sponsorisees] = await Promise.all([
    lireAccueilMarketplace(), getBanners(), lireCategoriesMarketplace(), lireOffresMarketplace({ taille: 1 }), lireOffresSponsorisees(),
  ])
  // Le menu garde strictement l'ordre editorial recu de l'administration.
  // Les rayons marchands restent classes par offre pour alimenter les carrousels.
  const nombres = new Map((comptes.facettes?.categories ?? []).map((c) => [c.nom, c.nombre]))
  const rayonsMenu: RayonAccueil[] = categories
    .map((c) => ({ nom: c.nom, slug: c.slug, nombre: nombres.get(c.nom) ?? 0, sousCategories: c.sousCategories.map((s) => ({ nom: s.nom, slug: s.slug })) }))
  const rayons = [...rayonsMenu]
    .sort((a, b) => b.nombre - a.nombre || a.nom.localeCompare(b.nom, 'fr'))
  const premier = rayons.find((r) => r.nombre > 0) ?? rayons[0]
  const categoriesCarrousel = rayons.filter((rayon) => rayon.nombre > 0).slice(0, 5)
  const groupesCategories: CategoryProductGroup[] = await Promise.all(categoriesCarrousel.map(async (rayon) => ({
    nom: rayon.nom,
    slug: rayon.slug,
    offres: (await lireOffresMarketplace({ categorieSlug: rayon.slug, taille: 12 })).offres,
  })))
  const offresPremier = groupesCategories.find((groupe) => groupe.slug === premier?.slug)?.offres.slice(0, 8)
    ?? (premier ? (await lireOffresMarketplace({ categorieSlug: premier.slug, taille: 8 })).offres : [])
  const best = offres.slice(0, 20)
  const mixedCategoryProducts = interleaveCategoryProducts(groupesCategories, 18)
  const fresh = [...offres].reverse().slice(0, 6)
  const promosAccueil = bannieres.promos
  const mediasAccueil = bannieres.mediasAccueil
  return <div className={styles.page}>
    <div className={`${styles.shell} ${styles.commerceGrid}`}>
      <MarketplaceCategoryMenu rayons={rayonsMenu} />
      <div className={styles.centerStage}>
        <MarketplaceHeroCarousel bannieres={piecesDuPanel(bannieres.principales)} />
        {promosAccueil.length ? <PromosCarrousel promos={promosAccueil} afficherLibelles={!bannieres.promos.length} /> : null}
        <AccueilMediaRail medias={mediasAccueil} />
      </div>
      <aside className={styles.promoRail} aria-label="Publicité et engagements KatiMarket">
        <PubAccueil pubs={bannieres.pubsAccueil} />
        <section className={styles.engagements} aria-label="Nos engagements">
          <article><i aria-hidden="true">🛵</i><div><b>Livraison rapide <em>à domicile</em></b><p>Recevez vos commandes où que vous soyez.</p><Link href="/contact">En savoir plus →</Link></div></article>
          <article><i aria-hidden="true">🔒</i><div><b>Paiement sécurisé</b><p>Mobile Money et partenaires de confiance.</p><span className={styles.moyens}><small>OM</small><small>MoMo</small><small>VISA</small></span></div></article>
          <article><i aria-hidden="true">🎧</i><div><b>Service client 24/7</b><p>Une équipe locale vous répond.</p><Link href="/contact">Nous contacter →</Link></div></article>
        </section>
      </aside>
    </div>

    {sponsorisees.length ? <section className={`${styles.shell} ${styles.section}`} data-testid="sponsored-products"><SectionHead title="Produits sponsorisés" href="/catalogue" /><ProductCarouselAccueil offres={sponsorisees} label="Produits sponsorisés" sponsored /></section> : null}

    <section className={`${styles.shell} ${styles.section}`}><SectionHead title={<MarketplaceText id="bestSellersTitle" />} href="/catalogue" />{best.length ? <ProductCarouselAccueil offres={best} /> : <p className={styles.empty}><MarketplaceText id="offersSoon" /></p>}</section>
    {mixedCategoryProducts.length ? <section className={`${styles.shell} ${styles.section}`} data-testid="mixed-category-products"><SectionHead title={<MarketplaceText id="mixedCategoriesTitle" />} href="/catalogue" label={<MarketplaceText id="viewAllCategories" />} /><p className={styles.sectionIntro}><MarketplaceText id="mixedCategoriesText" /></p><ProductCarouselAccueil offres={mixedCategoryProducts} label="Produits de différentes catégories" showCategory /></section> : null}
    <MarketplaceAvantages />
    {groupesCategories.some((groupe) => groupe.offres.length) ? <CategoryProductShowcase groupes={groupesCategories.filter((groupe) => groupe.offres.length)} /> : null}
    {rayons.length ? <RayonsAccueil rayons={rayons} initial={{ slug: premier!.slug, offres: offresPremier }} /> : null}
    <MarquesAccueil marques={comptes.facettes?.marques ?? []} totalOffres={comptes.pagination.total} />
    <DerniersArrivages />
    <section className={`${styles.shell} ${styles.section}`}><SectionHead title={<MarketplaceText id="popularCategories" />} href="/catalogue" label={<MarketplaceText id="viewAllCategories" />} /><div className={styles.categoryRail}>{POPULAR.map(([icon, name]) => <Link href={`/recherche?q=${encodeURIComponent(name)}`} key={name}><span>{icon}</span><b>{name}</b></Link>)}</div></section>
    <section className={`${styles.shell} ${styles.section}`}><SectionHead title={<MarketplaceText id="recommendedShopsTitle" />} href="/boutiques" label={<MarketplaceText id="viewAllShops" />} />{boutiques.length ? <ShopCarouselAccueil boutiques={boutiques.slice(0, 20)} /> : <p className={styles.empty}><MarketplaceText id="shopsSoon" /></p>}</section>

    <section className={`${styles.shell} ${styles.fashionBanner}`}><Image src="/home-banner-mode-createurs.png" alt="Trois jeunes Camerounais portent des tenues de créateurs locaux" fill sizes="(max-width: 800px) 100vw, 1480px" /><div><h2><MarketplaceText id="fashionBannerTitle" /><br /><strong><MarketplaceText id="daily" /></strong></h2><p><MarketplaceText id="localFashionText" /></p><Link href="/recherche?q=Mode"><MarketplaceText id="discoverFashion" /> <span>→</span></Link></div></section>

    <section className={`${styles.shell} ${styles.section}`}><SectionHead title={<MarketplaceText id="newArrivals" />} href="/catalogue?tri=recent" />{fresh.length ? <div className={styles.productGrid}>{fresh.map((offre) => <ProductCard key={offre.id} offre={offre} />)}</div> : <p className={styles.empty}><MarketplaceText id="newArrivalsEmpty" /></p>}</section>
    <VendreSurKatihub />
    <NewsletterKatihub />
  </div>
}
