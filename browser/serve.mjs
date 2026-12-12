// Mirror the project subpath and directory indexes on GitHub Pages.
import { createServer } from 'node:http'
import { readFile, realpath } from 'node:fs/promises'
import { extname, join, sep } from 'node:path'

const base = '/SeismicWorld/'
const root = await realpath(new URL('../dist/', import.meta.url))
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css',
  '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.geojson': 'application/geo+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.wasm': 'application/wasm'
}

createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    if (!path.startsWith(base)) return res.writeHead(404).end()
    const name = path.slice(base.length) + (path.endsWith('/') ? 'index.html' : '')
    const file = await realpath(join(root, name))
    if (!file.startsWith(root + sep)) return res.writeHead(404).end()
    const body = await readFile(file)
    const type = mime[extname(file)] || 'application/octet-stream'
    res.writeHead(200, { 'Content-Type': type }).end(body)
  } catch {
    res.writeHead(404).end()
  }
}).listen(4180, '127.0.0.1')
