import { test, expect } from '@playwright/test'

test('dashboard assets resolve beneath the deployment URL', async ({ request }, info) => {
  const rust = info.project.name.startsWith('rust')
  const snapshot = await request.get('./snapshot.json')
  expect(snapshot.ok()).toBe(true)
  expect(snapshot.headers()['x-seismicworld-api']).toBe(rust ? '1' : undefined)
  const { captured } = await snapshot.json()
  for (const file of ['app.js', 'match.mjs', 'tour.js']) {
    const script = await request.get('./' + file)
    expect(script.ok()).toBe(true)
    expect(script.headers()['content-type']).toContain('javascript')
  }
  const revisions = await request.get('./revisions.json')
  expect((await revisions.json()).to).toBe(captured)
  const api = await request.get('./api/events?cutoff=0')
  expect(api.status()).toBe(rust ? 200 : 404)
  if (rust) expect(await api.json()).toEqual([])
})
