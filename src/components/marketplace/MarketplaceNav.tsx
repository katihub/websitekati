'use client'

import Link from 'next/link'
import { useMarketplaceLanguage } from '@/lib/language'
import type { CategorieArbre } from '@/lib/marketplace-data'
import { MobileCategoriesMenu } from './MobileCategoriesMenu'
import { ShopIcon } from './ShopIcon'
import styles from './marketplace-shell-v2.module.css'
import orderStyles from './marketplace-nav-order.module.css'
import { UNIVERS_CATEGORIES } from '@/lib/univers-categories'

function trouverSlugSoldes(categories: readonly CategorieArbre[]): string | null {
  for (const categorie of categories) {
    if (categorie.nom.trim().toLocaleLowerCase('fr') === 'soldes') return categorie.slug
    const slugEnfant = trouverSlugSoldes(categorie.sousCategories)
    if (slugEnfant) return slugEnfant
  }
  return null
}

export function MarketplaceNav({ categories }: { categories: readonly CategorieArbre[] }) {
  const { text } = useMarketplaceLanguage()
  const slugSoldes = trouverSlugSoldes(categories) ?? 'tombola-et-cadeaux'
  return <nav className={`${styles.nav} ${orderStyles.navOrder}`} aria-label={text('allCategories')} data-marketplace-nav>
    <div className={`${styles.shell} ${styles.navInner}`}>
      <Link href="/categories" className={`${styles.allCategories} ${styles.navLink} ${orderStyles.allCategories}`}>
        <ShopIcon name="grid" className={styles.navIcon} />{text('allCategories')}
      </Link>
      <MobileCategoriesMenu categories={categories} className={orderStyles.mobileCategories} />
      {/* TOUT CE QUI SUIT DEFILE AU DOIGT (13 novembre 2026). Boutiques et Mon Budget
          etaient hors de la zone defilante : sur un telephone, ils ne laissaient aux
          rayons que quelques pixels, et la barre semblait figee. Seul le menu des
          categories reste fixe, pour que son panneau s'ouvre sans etre coupe. */}
      <div className={styles.navScroll}>
        <Link href="/boutiques" className={styles.navLink}><ShopIcon name="bag" className={styles.navIcon} />{text('shops')}</Link>
        <Link href="/mon-budget" className={styles.navLink}><ShopIcon name="wallet" className={styles.navIcon} />Mon Budget</Link>
        {UNIVERS_CATEGORIES.map((univers) => (
          <Link key={univers.slug} href={`/univers/${univers.slug}`} className={styles.navLink}>
            <ShopIcon name={univers.icone} className={styles.navIcon} />{univers.nom}
          </Link>
        ))}
        <Link href="/categories/black-friday" className={styles.navLink}><ShopIcon name="tag" className={styles.navIcon} />Black Friday</Link>
        <Link href={`/categories/${encodeURIComponent(slugSoldes)}`} className={styles.navLink}><ShopIcon name="tag" className={styles.navIcon} />{text('salesMenu')}</Link>
        <Link href="/devenir-vendeur" className={styles.navLink}><ShopIcon name="tag" className={styles.navIcon} />{text('sell')}</Link>
      </div>
    </div>
  </nav>
}
