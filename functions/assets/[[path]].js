// Ontbrekend bestand onder /assets/ (bijv. een oude index-<hash>.js vlak na een deploy):
// Cloudflare Pages geeft dan standaard index.html terug (SPA-terugval), als text/html met
// cache. De browser laadt dat als script, faalt, en de bezoeker ziet een leeg scherm tot de
// cache verloopt (Mac, 16-12: max-age=14400). Daarom hier een echte 404 die niet gecachet wordt.
export async function onRequest({ request, env }) {
  const res = await env.ASSETS.fetch(request)
  const type = res.headers.get('content-type') || ''
  if (res.status === 200 && type.includes('text/html')) {
    return new Response('Not found', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    })
  }
  return res
}
