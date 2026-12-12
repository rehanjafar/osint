import { test, expect } from '@playwright/test'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

test('the first-launch tour can be completed, reopened and skipped', async ({ page }) => {
  await page.goto('./')
  const next = page.locator('#tour-next')
  for (let step = 0; step < 4; step++) await next.click()
  await expect(next).toBeHidden()
  await page.reload()
  await expect(page.locator('#list button').first()).toBeVisible()
  await expect(next).toBeHidden()
  await page.locator('#tour').click()
  await page.locator('#tour-skip').click()
  await expect(next).toBeHidden()
  expect(await page.pageErrors()).toEqual([])
})

if (existsSync('portable/index.html')) {
  test('the portable edition works offline from a local file', async ({ page, context }, info) => {
    test.skip(!info.project.name.startsWith('static'))
    await context.setOffline(true)
    await page.addInitScript(() => localStorage.setItem('seismicworld.tour.v1', 'done'))
    await page.goto(pathToFileURL('portable/index.html').href)
    await expect(page.locator('#list button').first()).toBeVisible()
    await page.locator('#next').click()
    await expect(page.locator('#list button').nth(1)).toHaveAttribute('aria-pressed', 'true')
    await page.locator('#signals').click()
    await expect(page.locator('#rows button').first()).toBeVisible()
    expect(await page.pageErrors()).toEqual([])
  })
}
