import { readFile } from 'node:fs/promises'

const types = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8',
  png: 'image/png',
  webp: 'image/webp',
  woff: 'font/woff',
  woff2: 'font/woff2',
  svg: 'image/svg+xml',
}

/** Mirrors the Vercel static output when running the friends server locally. */
export async function companionAsset(request, directory) {
  const pathname = new URL(request.url).pathname
  const path = pathname === '/' ? '/index.html' : pathname
  if (!['GET', 'HEAD'].includes(request.method) ||
      !/^\/(index\.html|catalogue\.json|manifest\.webmanifest|apple-touch-icon\.png|assets\/[\w-]+\.(?:css|js|png|webp|svg|woff2?))$/.test(path)) return null
  let body
  try {
    body = await readFile(new URL('.' + path, directory))
  } catch (e) {
    if (e.code === 'ENOENT') return null
    throw e
  }
  return new Response(request.method === 'HEAD' ? null : body, {
    headers: {
      'Content-Type': types[path.split('.').at(-1)],
      'Content-Security-Policy': "default-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  })
}
