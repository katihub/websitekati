'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import type { PublishedBanner } from '@/lib/banners'
import { texteBanniere } from '@/lib/carrousel-accueil'
import styles from './AccueilMediaRail.module.css'

const INTERVALLE_DEFILEMENT_MS = 1800

export function AccueilMediaRail({ medias }: { medias: readonly PublishedBanner[] }) {
  const viewport = useRef<HTMLDivElement>(null)
  const suspendu = useRef(false)

  useEffect(() => {
    const element = viewport.current
    if (!element || medias.length < 2) return

    const mouvementReduit = window.matchMedia('(prefers-reduced-motion: reduce)')
    let minuterie: number | undefined

    const avancer = () => {
      if (suspendu.current || element.scrollWidth <= element.clientWidth + 1) return
      const fin = element.scrollWidth - element.clientWidth
      if (element.scrollLeft >= fin - 2) {
        element.scrollTo({ left: 0, behavior: 'smooth' })
        return
      }
      const cartes = Array.from(element.querySelectorAll<HTMLElement>(`:scope .${styles.card}`))
      const origine = cartes[0]?.offsetLeft ?? 0
      const suivante = cartes
        .map((carte) => carte.offsetLeft - origine)
        .find((position) => position > element.scrollLeft + 2)
      element.scrollTo({ left: Math.min(suivante ?? fin, fin), behavior: 'smooth' })
    }

    const reglerMinuterie = () => {
      if (minuterie) window.clearInterval(minuterie)
      minuterie = mouvementReduit.matches ? undefined : window.setInterval(avancer, INTERVALLE_DEFILEMENT_MS)
    }

    reglerMinuterie()
    mouvementReduit.addEventListener('change', reglerMinuterie)
    return () => {
      if (minuterie) window.clearInterval(minuterie)
      mouvementReduit.removeEventListener('change', reglerMinuterie)
    }
  }, [medias.length])

  if (!medias.length) return null

  return <div
    ref={viewport}
    className={styles.viewport}
    data-testid="home-media-rail"
    onMouseEnter={() => { suspendu.current = true }}
    onMouseLeave={() => { suspendu.current = false }}
    onFocus={() => { suspendu.current = true }}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) suspendu.current = false }}
    onTouchStart={() => { suspendu.current = true }}
    onTouchEnd={() => { suspendu.current = false }}
    onTouchCancel={() => { suspendu.current = false }}
  >
    <div className={styles.track}>
      {medias.map((media) => {
        const texte = texteBanniere(media)
        return <Link
          key={media.id}
          href={media.href}
          className={styles.card}
          aria-label={texte.titre || media.alt}
          data-tonalite={media.tonalite}
        >
          <picture>
            <source media="(max-width: 640px)" srcSet={media.mobile.url} />
            <img
              src={media.large.url}
              alt=""
              width={media.large.largeur}
              height={media.large.hauteur}
              loading="lazy"
              style={{ objectPosition: `${media.focus}% center` }}
            />
          </picture>
          <span className={styles.copy}>
            <b>{texte.titre}</b>
            <small>{texte.action}<span aria-hidden="true"> →</span></small>
          </span>
        </Link>
      })}
    </div>
  </div>
}
