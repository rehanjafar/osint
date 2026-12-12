import { test, expect } from '@playwright/test'

test('the static server only exposes the project subpath', async ({ request }) => {
  for (const path of ['/', '/report/', './api/events']) {
    expect((await request.get(path)).status(), path).toBe(404)
  }
  const response = await request.get('./snapshot.json')
  expect(response.ok()).toBe(true)
  const { us } = await response.json()
  expect(us.features.length).toBeGreaterThan(0)
})

test('the atlas and report load scripts relative to their deployment directories', async ({ request }) => {
  for (const path of ['./', './report/?id=placeholder']) {
    const response = await request.get(path)
    expect(response.status(), path).toBe(200)
    expect(response.headers()['content-type']).toContain('text/html')
    const html = await response.text()
    const assets = [...html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="([^"]+\.(?:css|js|mjs))"/g)]
    expect(assets.length).toBeGreaterThan(0)
    for (const [, relative] of assets) {
      const url = new URL(relative, response.url())
      expect(url.pathname).toMatch(/^\/SeismicWorld\//)
      const asset = await request.get(url.href)
      expect(asset.status(), url.pathname).toBe(200)
      expect(asset.headers()['content-type']).toContain(relative.endsWith('.css') ? 'text/css' : 'javascript')
    }
  }
})
