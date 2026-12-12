import { defineConfig } from '@playwright/test'

const rust = 'http://127.0.0.1:4177/'
const subpath = 'http://127.0.0.1:4178/demo/'
const sizes = {
  desktop: { viewport: { width: 1440, height: 1080 } },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
}

export default defineConfig({
  testDir: './e2e',
  use: { browserName: 'chromium', screenshot: 'only-on-failure' },
  webServer: [
    { command: 'cargo run --locked --quiet -- serve 4177', url: rust, timeout: 120_000 },
    { command: 'cargo run --locked --quiet --example export && node e2e/static.mjs', url: subpath, timeout: 120_000 }
  ],
  projects: Object.entries(sizes).flatMap(([size, options]) => [
    { name: 'rust-' + size, use: { ...options, baseURL: rust } },
    { name: 'static-' + size, use: { ...options, baseURL: subpath } }
  ])
})
