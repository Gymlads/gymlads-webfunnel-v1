// Creatorcode vanuit de app (/api/app-betalen). Echte Pages Function, Supabase en Mollie nagebootst.
//   node test/creators/app-betalen.mjs
import assert from 'node:assert'
const { onRequest } = await import('../../functions/api/[[path]].js')
let mollieBody = null
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url
  const body = init.body ? JSON.parse(init.body) : null
  if (url.includes('/rpc/creator_check')) return new Response(JSON.stringify(body.p_code === 'SANNE' ? { geldig: true, code: 'SANNE', naam: 'Sanne', korting_procent: 10, link_dagen: 30 } : { geldig: false }))
  if (url.startsWith('http://mollie.test')) { mollieBody = body; return new Response(JSON.stringify({ url: 'https://mollie.test/betaal', start_id: 's1', ...(body.creator_code && !/oud@/.test(body.email) ? { creator: { code: body.creator_code, pct: 10 } } : {}) })) }
  return new Response('null')
}
const vraag = async (stand, body) => {
  mollieBody = null
  const env = { CREATORS_AAN: stand, MOLLIE_FUNCTION_URL: 'http://mollie.test/functions/v1/mollie', MOLLIE_GEHEIM: 'x', MOLLIE_AANDEEL_APP: '100', STRIPE_SECRET_KEY: 'sk_test_dummy' }
  const r = await onRequest({ request: new Request('https://proef.gymlads.nl/api/app-betalen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user_id: 7, plan: 'jaar', ...body }) }), env, waitUntil() {}, params: { path: ['app-betalen'] } })
  return [r.status, await r.json()]
}
let [st, j] = await vraag('ja', { email: 'a@x.nl' })
assert.equal(st, 200); assert.equal(j.provider, 'mollie'); assert.ok(!('creator_code' in mollieBody)); assert.ok(!j.creator)
;[st, j] = await vraag('ja', { email: 'a@x.nl', creator_code: ' sanne ' })
assert.equal(st, 200); assert.equal(mollieBody.creator_code, 'SANNE'); assert.equal(mollieBody.creator_via, 'code'); assert.deepEqual(j.creator, { code: 'SANNE', pct: 10 })
;[st, j] = await vraag('ja', { email: 'a@x.nl', creator_code: 'BESTAATNIET' })
assert.equal(st, 409); assert.equal(j.veld, 'creator'); assert.equal(mollieBody, null, 'geen betaling gestart bij een foute code')
;[st, j] = await vraag('ja', { email: 'oud@x.nl', creator_code: 'SANNE' })
assert.equal(st, 409, 'database weigert (geen nieuwe klant): melden, niet stil de volle prijs')
;[st, j] = await vraag('ja', { email: 'a@x.nl', creator_code: 'SANNE', had_trial: true })
assert.equal(st, 200); assert.ok(!('creator_code' in mollieBody), 'zonder proefweek geen creatorkorting'); assert.equal(mollieBody.plan, 'jaar_zonder_proef')
;[st, j] = await vraag('', { email: 'a@x.nl', creator_code: 'SANNE' })
assert.equal(st, 200); assert.ok(!('creator_code' in mollieBody), 'schakelaar uit: code wordt genegeerd')
;[st, j] = await vraag('test', { email: 'a@x.nl', creator_code: 'SANNE' })
assert.ok(!('creator_code' in mollieBody), 'stand test: niet voor gewone klanten')
;[st, j] = await vraag('test', { email: 'info+app@gymlads.nl', creator_code: 'SANNE' })
assert.equal(mollieBody.creator_code, 'SANNE', 'stand test: wel voor @gymlads.nl')
console.log('ALLE APP-BETALEN TESTS GESLAAGD')
