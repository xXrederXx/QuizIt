import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const isProduction = process.argv.includes('--production') || process.env.NODE_ENV === 'production'
const host = process.env.HOST || '0.0.0.0'
const port = Number(process.env.PORT || 3000)

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

let vite
let render

if (isProduction) {
  render = (await import('./dist/server/entry-server.js')).render
} else {
  const { createServer } = await import('vite')
  vite = await createServer({
    root,
    server: { middlewareMode: true },
    appType: 'custom',
  })
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`)

    if (!isProduction && vite) {
      await new Promise((resolve, reject) => {
        vite.middlewares(request, response, (error) => {
          if (error) reject(error)
          else resolve()
        })
      })
      if (response.writableEnded) return
    }

    if (isProduction) {
      const isAssetRequest = url.pathname === '/favicon.svg' ||
        url.pathname === '/icons.svg' ||
        url.pathname.startsWith('/assets/')
      const filePath = path.resolve(root, 'dist/client', `.${url.pathname}`)

      if (isAssetRequest && filePath.startsWith(path.resolve(root, 'dist/client')) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        response.writeHead(200, {
          'Content-Type': mimeTypes[path.extname(filePath)] || 'application/octet-stream',
          'Cache-Control': url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        })
        fs.createReadStream(filePath).pipe(response)
        return
      }
    }

    let template
    if (isProduction) {
      template = fs.readFileSync(path.resolve(root, 'dist/client/index.html'), 'utf-8')
    } else {
      template = fs.readFileSync(path.resolve(root, 'index.html'), 'utf-8')
      template = await vite.transformIndexHtml(url.pathname, template)
      render = (await vite.ssrLoadModule('/src/entry-server.jsx')).render
    }

    const appHtml = render(url.pathname)
    const html = template
      .replace('<!--app-html-->', appHtml)
      .replace(/<div id="root"><\/div>/, `<div id="root">${appHtml}</div>`)

    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    response.end(html)
  } catch (error) {
    vite?.ssrFixStacktrace(error)
    console.error(error)
    response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end(isProduction ? 'Server error' : error.stack)
  }
})

server.listen(port, host, () => {
  console.log(`QuizIt SSR server listening at http://${host}:${port}`)
})
