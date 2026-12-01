import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../', import.meta.url)

test('the home media rail is image-only, responsive and connected to its dedicated placement', async () => {
  const [component, styles, home, banners] = await Promise.all([
    readFile(new URL('src/components/marketplace/AccueilMediaRail.tsx', root), 'utf8'),
    readFile(new URL('src/components/marketplace/AccueilMediaRail.module.css', root), 'utf8'),
    readFile(new URL('src/components/marketplace/MarketplaceHome.tsx', root), 'utf8'),
    readFile(new URL('src/lib/banners.ts', root), 'utf8'),
  ])

  assert.match(component, /<picture>/)
  assert.doesNotMatch(component, /<h[1-6](?:\s|>)|<p(?:\s|>)|<button(?:\s|>)/)
  assert.match(component, /INTERVALLE_DEFILEMENT_MS = 1800/)
  assert.match(component, /setInterval\(avancer, INTERVALLE_DEFILEMENT_MS\)/)
  assert.match(styles, /calc\(\(100% - 36px\) \/ 4\)/)
  assert.match(styles, /calc\(\(100% - 9px\) \/ 2\)/)
  assert.match(home, /<AccueilMediaRail medias=/)
  assert.match(home, /media-accueil-electromenager/)
  assert.match(home, /media-accueil-bricolage/)
  assert.match(banners, /media_accueil/)
})
