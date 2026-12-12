import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const screenshot = async (page, name, fullPage = false) => {
  const path = fileURLToPath(new URL('../test-results/screenshots/' + name + '.png', import.meta.url))
  // Map rendering is scheduled on the next animation frame after navigation.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.screenshot({ path, fullPage, animations: 'disabled' })
}

async function openSite(page, { guide = false, mode = 'offline' } = {}) {
  if (!guide) await page.addInitScript(() => localStorage.setItem('seismicworld.guide.v2', 'done'))
  // Keep the static site reachable when both upstream catalogues are offline.
  if (mode === 'offline') await page.route(url => url.protocol === 'https:', route => route.abort('internetdisconnected'))
  await page.goto('./')
  await expect(page.locator('#status')).toHaveAttribute('data-mode', mode)
  await expect(page.locator('#map .wm-canvas')).toBeVisible()
}

// Pin UTC after the saved capture. CI can run in any time zone or cross midnight.
const now = new Date('2026-12-14T12:00:00Z')
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(now)
})

test.afterEach(async ({ page }) => {
  expect(await page.pageErrors()).toEqual([])
})

test('the guided tour follows the controls and remembers completion', async ({ page }) => {
  await openSite(page, { guide: true })
  const guide = page.locator('#guide')
  await expect(guide).toBeVisible()
  await expect(page.locator('#guide-spotlight')).toBeVisible()
  await page.locator('#tour-next').click()
  await page.locator('#tour-back').click()
  for (const id of ['map', 'results', 'inspector', 'layers', 'scale', 'timeline', 'live']) {
    await expect(page.locator('#tour-practice')).toHaveAttribute('aria-controls', id)
    if (id === 'live') await expect(page.locator('#tour-next')).toHaveText('Explore map')
    if (id==='layers') {
      await page.locator('#tour-practice').click()
      await expect(page.locator('#layers')).toHaveJSProperty('open', true)
    }
    await page.locator('#tour-next').click()
  }
  await expect(guide).toBeHidden()
  await page.reload()
  await expect(page.locator('#status')).toHaveAttribute('data-mode', 'offline')
  await expect(guide).toBeHidden()
  await page.locator('#tour').click()
  await page.locator('#tour-skip').click()
  await expect(guide).toBeHidden()
})

test('offline catalogues render on the flat map and globe', async ({ page }, info) => {
  await openSite(page)
  const map = page.locator('#map')
  const canvas = page.locator('.wm-canvas')
  const mobile = info.project.use.isMobile
  await expect(page.locator('#results button').first()).toBeVisible()
  await expect(map).toHaveAttribute('data-events', /^[1-9]\d*$/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  if (!mobile) {
    const mapBottom=await page.locator('#inspector').evaluate(el=>el.getBoundingClientRect().bottom)
    const listBottom=await page.locator('#results').evaluate(el=>el.getBoundingClientRect().bottom)
    expect(Math.abs(mapBottom-listBottom)).toBeLessThan(3)
    await expect(page.locator('#timeline')).toBeInViewport()
  }
  await screenshot(page, mobile ? 'mobile' : 'dashboard', !!mobile)

  if (await map.getAttribute('data-mode') !== 'map') await page.locator('#mapFlat').click()
  await expect(map).toHaveAttribute('data-mode', 'map')
  await page.locator('#mapReset').click()
  const currentZoom = async () => Number(await map.getAttribute('data-zoom'))
  await expect.poll(currentZoom).toBe(1)
  await page.locator('#mapZoomIn').click()
  await expect.poll(currentZoom).toBeGreaterThan(1)
  const enlarged = await currentZoom()
  await page.locator('#mapZoomOut').click()
  await expect.poll(currentZoom).toBeLessThan(enlarged)
  await canvas.press('=')
  await expect.poll(currentZoom).toBeGreaterThan(1)
  await canvas.press('Home')
  await expect.poll(currentZoom).toBe(1)
  if (mobile) await page.locator('#mapGlobe').tap()
  else await page.locator('#mapGlobe').click()
  await expect(map).toHaveAttribute('data-mode', 'globe')
  const lon = await map.getAttribute('data-lon')
  await canvas.press('ArrowRight')
  await expect(map).not.toHaveAttribute('data-lon', lon)
  await canvas.press('Home')
  if (!mobile) await screenshot(page, 'globe')
})

test('timeline covers 1300, the Lisbon earthquake, and the current catalogue', async ({ page }) => {
  await openSite(page)
  const date = page.locator('#date')
  const scale = page.locator('#scale')
  const timeline = page.locator('#timeline')
  await expect(date).toHaveAttribute('min', '1300-01-01')
  await date.fill('1300-01-01')
  await scale.selectOption('century')
  await expect(date).toHaveValue(/^13\d\d-/)
  await timeline.press('Home')
  await expect(timeline).toHaveValue(await timeline.getAttribute('min'))
  await date.fill('1755-11-01')
  await scale.selectOption('day')
  await expect(page.locator('#results')).toContainText(/Lisbon|Portugal/i)
  await timeline.press('ArrowRight')
  await expect(date).toHaveValue('1755-11-02')
  await page.locator('#play').click()
  await expect(date).not.toHaveValue('1755-11-02')
  await page.getByRole('button', { name: 'Pause timeline' }).click()
  for (const unit of ['month', 'year', 'century']) {
    await scale.selectOption(unit)
    await expect(scale).toHaveValue(unit)
  }
  await page.locator('#live').click()
  await expect(date).toHaveValue(now.toISOString().slice(0, 10))
  await expect(page.locator('#status')).toHaveAttribute('data-mode', 'offline')
})

test('the selected event survives report navigation and reload', async ({ page }) => {
  await openSite(page)
  await page.locator('#date').fill('1755-11-01')
  await page.locator('#scale').selectOption('day')
  const quake = page.locator('#results button').filter({ hasText: /Lisbon|Portugal/i }).first()
  await quake.click()
  await expect(page.locator('#inspector')).toContainText(/Lisbon|Portugal/i)
  await page.locator('#inspector #report').click()
  await expect(page).toHaveURL(url => url.pathname === '/SeismicWorld/report/' && !!url.searchParams.get('id'))
  const id = new URL(page.url()).searchParams.get('id')
  await page.reload()
  await expect(page.locator('#report h1')).toContainText(/Lisbon|Portugal/i)
  await expect(page.locator('#official')).toHaveAttribute('href', /^https:\/\//)
  if (page.viewportSize().width>900) await screenshot(page,'report')
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export').click()])
  const report = JSON.parse(await readFile(await download.path(), 'utf8'))
  expect(report.event.id).toBe(id)
  expect(report.event.source).toBe('NOAA NCEI')
  await page.locator('#mapLink').click()
  await expect(page.locator('#map')).toHaveAttribute('data-selected', id)
  await expect(page.locator('#inspector')).toContainText(/Lisbon|Portugal/i)
})

test('live updates show both feeds and survive a provider outage', async ({ page }) => {
  const time = now.getTime() - 60_000
  const headers = { 'Access-Control-Allow-Origin': '*' }
  const quake = {
    id: 'usdemoevent',
    properties: { type: 'earthquake', time, mag: 6.1, place: 'Test Ridge' },
    geometry: { type: 'Point', coordinates: [147, 38, 13] }
  }
  const fire = {
    id: 'EONET_1111', title: 'Test Valley Fire',
    categories: [{ id: 'wildfires', title: 'Wildfires' }],
    geometry: [{ type: 'Point', date: new Date(time).toISOString(), coordinates: [-120, 37] }]
  }
  let outage = false
  await page.route('https://earthquake.usgs.gov/**', route => route.fulfill({
    headers, json: { type: 'FeatureCollection', features: [quake] }
  }))
  await page.route('https://eonet.gsfc.nasa.gov/**', route => outage
    ? route.fulfill({ status: 503, headers })
    : route.fulfill({ headers, json: { events: [fire] } }))
  await openSite(page, { mode: 'live' })
  const results = page.locator('#results')
  await expect(page.locator('#date')).toHaveValue('2026-12-14')
  await expect(results).toContainText('Test Ridge')
  await expect(results).toContainText('Test Valley Fire')

  await page.locator('#layers summary').click()
  await page.locator('#kinds input[value="wildfire"]').uncheck()
  await expect(results).not.toContainText('Test Valley Fire')
  await expect(page.locator('#map')).toHaveAttribute('data-events', '1')
  await page.locator('#clear').click()
  await page.locator('#layers summary').click()
  await expect(page.locator('#map')).toHaveAttribute('data-events', '2')
  await page.locator('#query').fill('Ridge')
  await expect(results).toContainText('Test Ridge')
  await expect(results).not.toContainText('Test Valley Fire')
  await page.locator('#query').clear()
  await expect(results).toContainText('Test Valley Fire')

  outage = true
  quake.properties.place = 'Revised Ridge'
  await page.locator('#live').click()
  await expect(page.locator('#status')).toHaveAttribute('data-mode', 'partial')
  await expect(results).toContainText('Revised Ridge')
  await expect(results).toContainText('Test Valley Fire')
})

test('comparison pages and data notes work at the public subpath',async ({page},info)=>{
  await page.route(url=>url.protocol==='https:',route=>route.abort())
  for (const [route,selector] of [['sources','h1'],['comparison','#list button'],['signals','#rows button'],['revisions','#results summary']]){
    await page.goto('./'+route+'/')
    await expect(page.locator(selector).first()).toBeVisible()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),route).toBe(true)
    if(route==='comparison')await screenshot(page,info.project.name+'-comparison')
  }
})
