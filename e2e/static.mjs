// Serve the real static export at a project subpath, with no API.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

const types = new Map([
  ['.html', 'text/html'], ['.css', 'text/css'],
  ['.js', 'text/javascript'], ['.mjs', 'text/javascript'], ['.json', 'application/json']
])
createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  const file = path === '/demo/' ? 'index.html' : path.match(/^\/demo\/([\w.-]+)$/)?.[1]
  const type = file && types.get(extname(file))
  if (!type) return res.writeHead(404).end()
  try {
    const body = await readFile('dist/' + file)
    res.writeHead(200, {'Content-Type': type + '; charset=utf-8'}).end(body)
  } catch {
    res.writeHead(404).end()
  }
}).listen(4178, '127.0.0.1')
