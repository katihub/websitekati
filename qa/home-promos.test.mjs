import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../', import.meta.url)

test('the homepage only displays promotions managed by the banner panel', async () => {
  const home = await readFile(new URL('src/components/marketplace/MarketplaceHome.tsx', root), 'utf8')

  assert.match(home, /const promosAccueil = bannieres\.promos/)
  assert.match(home, /\{promosAccueil\.length \? <PromosCarrousel/)
  assert.doesNotMatch(home, /\/promo-[\w-]+\.jpeg/)
})
