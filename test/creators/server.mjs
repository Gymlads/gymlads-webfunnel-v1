// Testopstelling creatorprogramma (zie docs/creators.md). Starten:
//   CREATORS_AAN=ja PORT=4321 node test/creators/server.mjs &   PORT=4322 node test/creators/server.mjs &
//   node test/creators/e2e.mjs   (eerst: npm run build)
// echte Pages Function + gebouwde client, met Supabase (creator_check) en de Mollie Edge Function nagebootst. Niets gaat naar buiten.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
const ROOT = process.env.ROOT || path.resolve(import.meta.dirname, '../..')
const { onRequest } = await import(`${ROOT}/functions/api/[[path]].js`)
const PORT = Number(process.env.PORT || 4321)
const env = {
  CREATORS_AAN: process.env.CREATORS_AAN ?? '',
  MOLLIE_FUNCTION_URL: 'http://mollie.test/functions/v1/mollie',
  MOLLIE_GEHEIM: 'x', MOLLIE_AANDEEL: '100', STRIPE_SECRET_KEY: 'sk_test_dummy', CLIENT_URL: `http://localhost:${PORT}`,
}
export const logboek = []
const echt = globalThis.fetch
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url
  const body = init.body ? JSON.parse(init.body) : null
  if (url.includes('/rest/v1/rpc/creator_check')) {
    // Zelfde antwoord als de databasefunctie creator_check (die is apart getest tegen Postgres)
    const c = { SANNE: 'Sanne', TOM: 'Tom' }[body.p_code]
    const uit = JSON.stringify(c ? { geldig: true, code: body.p_code, naam: c, korting_procent: 10, link_dagen: 30 } : { geldig: false })
    return new Response(uit, { status: 200 })
  }
  if (url.includes('/rest/v1/rpc/')) { logboek.push({ rpc: url.split('/rpc/')[1], body }); return new Response('null', { status: 200 }) }
  if (url.startsWith('http://mollie.test')) {
    logboek.push({ mollie: url.split('/mollie/')[1], body })
    if (/lid@/.test(body.email)) return new Response(JSON.stringify({ error: 'al lid' }), { status: 409 })
    // zoals de Edge Function: creator alleen terug als de database hem koppelt (hier: niet bij "oud@")
    const creator = body.creator_code && !/oud@/.test(body.email) ? { code: body.creator_code, pct: 10 } : undefined
    return new Response(JSON.stringify({ url: `http://localhost:${PORT}/betaalpagina.html`, start_id: 'start-1', ...(creator ? { creator } : {}) }), { status: 200 })
  }
  logboek.push({ buiten: url })
  return new Response('{}', { status: 200 })
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' }
http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)
  if (url.pathname === '/__log') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(logboek.splice(0))) }
  if (url.pathname === '/betaalpagina.html') { res.setHeader('content-type', 'text/html'); return res.end('<h1>MOLLIE BETAALPAGINA</h1>') }
  if (url.pathname.startsWith('/api/')) {
    const chunks = []; for await (const c of req) chunks.push(c)
    const request = new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) })
    const wachten = []
    const r = await onRequest({ request, env, waitUntil: (p) => wachten.push(Promise.resolve(p).catch(() => {})) })
    res.statusCode = r.status
    r.headers.forEach((v, k) => { if (k !== 'set-cookie') res.setHeader(k, v) })
    const cookies = r.headers.getSetCookie?.() ?? []
    if (cookies.length) res.setHeader('set-cookie', cookies)
    res.end(Buffer.from(await r.arrayBuffer()))
    await Promise.all(wachten)
    return
  }
  let f = path.join(ROOT, 'client/dist', url.pathname)
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(ROOT, 'client/dist/index.html')
  res.setHeader('content-type', MIME[path.extname(f)] ?? 'application/octet-stream')
  res.end(fs.readFileSync(f))
}).listen(PORT, () => console.log('klaar', PORT, 'creators', env.CREATORS_AAN || 'uit'))
