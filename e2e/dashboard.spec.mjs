import { test, expect } from '@playwright/test'
import data from '../snapshot.json' with { type: 'json' }
import { compare } from '../match.mjs'

const reports = data.us.features.map(f => f.properties).sort((a, b) => b.time - a.time)
const total = reports.length
const rows = '#list button'
const markers = '#points .marker'

test.beforeEach(async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('seismicworld.tour.v1', 'done'))
  const requests = []
  page.on('response', response => {
    if (new URL(response.url()).pathname.endsWith('/api/events')) requests.push(response.status())
  })
  await page.goto('./')
  await expect(page.locator(rows)).toHaveCount(total)
  await expect(page.locator('#notice')).toBeHidden()
  expect(requests).toEqual(info.project.name.startsWith('rust') ? [200] : [])
})

test.afterEach(async ({ page }) => {
  expect(await page.pageErrors()).toEqual([])
})

test('renders the snapshot, map, evidence and methodology', async ({ page }, info) => {
  await expect(page.locator(markers)).toHaveCount(total)
  await expect(page.locator('#detail h3')).toHaveText(reports[0].place)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  if (info.project.name.startsWith('rust')) {
    const mobile = info.project.use.isMobile
    const file = mobile ? 'mobile.png' : 'dashboard.png'
    await page.screenshot({ path: 'test-results/screenshots/' + file, fullPage: !!mobile })
  }
  await page.locator('#learn').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.locator('#inventory')).toContainText(String(total))
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
})

test('map, evidence and event log follow the same selection', async ({ page }, info) => {
  const second = page.locator(rows).nth(1)
  if (info.project.use.hasTouch) await second.tap()
  else await second.click()
  await expect(page.locator('#detail h3')).toHaveText(reports[1].place)
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#prev').click()
  await expect(page.locator('#detail h3')).toHaveText(reports[0].place)
  await page.locator('#zoomIn').click()
  await expect(page.locator('#zoomOut')).toBeEnabled()
  await page.locator('#fit').click()
  await expect(page.locator('#zoomOut')).toBeDisabled()

  await page.locator('#sort').selectOption('mag')
  const highest = Math.max(...reports.map(p => p.mag))
  await expect(page.locator(rows).first()).toContainText(highest.toFixed(1))
  await page.locator('#magnitude').selectOption('5')
  const count = reports.filter(p => p.mag >= 5).length
  await expect(page.locator(rows)).toHaveCount(count)
  await expect(page.locator(markers)).toHaveCount(count)
  await page.locator('#query').fill('nonexistent-report-id')
  await expect(page.locator(rows)).toHaveCount(0)
  await expect(page.locator(markers)).toHaveCount(0)
  await expect(page.locator('#next')).toBeDisabled()
  await page.locator('#query').clear()
  await expect(page.locator(rows)).toHaveCount(count)
})

test('radius and time controls recompute the filtered snapshot', async ({ page }) => {
  await page.locator('#radius').press('Home')
  await expect(page.locator('#radiusText')).toHaveText('5 km')
  const unpaired = compare(data, 5).filter(r => r.status === 'Unpaired').length
  await page.locator('#filters button').filter({ hasText: 'Unpaired' }).click()
  await expect(page.locator(rows)).toHaveCount(unpaired)
  await expect(page.locator(markers)).toHaveCount(unpaired)
  await page.locator('#filters button').filter({ hasText: 'All events' }).click()

  const scrub = page.locator('#scrub')
  await scrub.press('Home')
  const start = Number(await scrub.getAttribute('min'))
  await expect(page.locator(rows)).toHaveCount(reports.filter(p => p.time <= start).length)
  await page.locator('#toggle').click()
  await expect.poll(async () => Number(await scrub.inputValue())).toBeGreaterThan(start)
  await page.locator('#toggle').click()
  await expect(page.locator('#toggle')).toHaveAccessibleName('Play event replay')
  await page.locator('#end').click()
  await expect(page.locator(rows)).toHaveCount(total)
  await expect(page.locator('#end')).toBeDisabled()
})

test('a shared investigation restores its event, time and filters', async ({ page }) => {
  const event = data.us.features.find(f => f.properties === reports[1])
  await page.locator('#radius').press('ArrowRight')
  await page.locator('#sort').selectOption('old')
  await page.locator('#query').fill(event.id)
  await expect(page.locator(rows)).toHaveCount(1)
  await page.locator('#copyLink').click()
  await expect(page).toHaveURL(url => url.searchParams.get('event') === event.id)
  const link = new URL(page.url())
  expect(link.searchParams.get('captured')).toBe(data.captured)
  await page.reload()
  await expect(page.locator('#detail h3')).toHaveText(event.properties.place)
  await expect(page.locator('#query')).toHaveValue(event.id)
  await expect(page.locator('#sort')).toHaveValue('old')
  await expect(page.locator('#radius')).toHaveValue('85')
  await expect(page.locator('#scrub')).toHaveValue(link.searchParams.get('cutoff'))
  await expect(page.locator('#changed')).toBeHidden()
  link.searchParams.set('captured', '2000-01-01T00:00:00Z')
  await page.goto(link.href)
  await expect(page.locator('#warning')).toContainText('snapshot has changed')
})

test('hazard observations and revisions are available from the dashboard', async ({ page }) => {
  await page.locator('#signals').click()
  await expect(page.locator('#rows button').first()).toBeVisible()
  await page.locator('#query').fill('no-such-observation')
  await expect(page.locator('#none')).toBeVisible()
  await page.locator('#clear').click()
  await expect(page.locator('#rows button').first()).toBeVisible()

  await page.goto('./')
  await page.locator('#revisions').click()
  await expect(page.locator('#dates')).toBeVisible()
  await expect(page.locator('#to')).toHaveAttribute('datetime', data.captured)
  if (await page.locator('#results summary').count()) {
    await page.locator('#results summary').first().click()
    await expect(page.locator('#results table').first()).toBeVisible()
    await page.locator('#search').fill('no-such-report')
    await expect(page.locator('#none')).toBeVisible()
  }
})
