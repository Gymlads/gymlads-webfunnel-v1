import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
import assert from 'node:assert/strict'
const AAN = 'http://localhost:4321', UIT = 'http://localhost:4322'
import { mkdirSync } from 'node:fs'
const SHOTS = process.env.SHOTS || '/tmp/creators-shots'
mkdirSync(SHOTS, { recursive: true })
const browser = await chromium.launch()
const antwoorden = (email) => JSON.stringify({ data: { geslacht: 'man', leeftijd: 30, lengte: '180', gewicht: '80', doel: 'Spiermassa opbouwen', sessies_per_week: 3, train_maandag: true, train_woensdag: true, train_vrijdag: true }, email, herinneringen: false, opgeslagen: Date.now() })
async function nieuw({ email = 'info+crtest@gymlads.nl', extra } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => { throw e })
  await ctx.addInitScript(([a, extra]) => { if (!localStorage.getItem('gl_funnel_antwoorden')) localStorage.setItem('gl_funnel_antwoorden', a); if (extra) for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v) }, [antwoorden(email), extra ?? null])
  return { ctx, page }
}
const log = async (basis) => (await fetch(`${basis}/__log`)).json()
const paywall = async (page, basis, q = '') => { await page.goto(`${basis}/?terug=paywall&test=1${q}`); await page.waitForSelector('.mplan__kaart'); await page.waitForTimeout(600) }
const tekst = (page) => page.locator('.paywall__een--boven').innerText()
const betaal = async (page) => { await page.locator('.paywall__een--boven .paywall__een-knop').click(); await page.waitForTimeout(900) }
const start = (l) => l.find((r) => r.mollie === 'start')?.body
let n = 0
const ok = (naam) => console.log(`ok ${++n} ${naam}`)

// 1. Schakelaar UIT: precies zoals nu, ook met link, cookie en code in de browser
{
  const { ctx, page } = await nieuw()
  await page.goto(`${UIT}/?cr=SANNE&test=1`); await page.waitForTimeout(400)
  await paywall(page, UIT)
  const t = await tekst(page)
  assert(!/korting op je eerste betaling|Heb je een code/i.test(t), t)
  assert(/€ 99,99 per jaar/.test(t) && /€ 39,99 per 3 maanden/.test(t) && /€ 17,99 per maand/.test(t))
  await page.locator('.paywall__een--boven').screenshot({ path: `${SHOTS}/uit.png` })
  await log(UIT); await betaal(page)
  const s = start(await log(UIT)); assert(s, 'geen start'); assert(!('creator_code' in s)); assert.match(page.url(), /betaalpagina/)
  await ctx.close(); ok('uit: paywall en checkout ongewijzigd')
}
// 2. AAN + link: korting zichtbaar, juiste bedragen, creator mee naar Mollie
{
  const { ctx, page } = await nieuw()
  await page.goto(`${AAN}/?cr=sanne&test=1&utm_source=ig`); await page.waitForTimeout(400)
  assert((await ctx.cookies()).some((c) => c.name === 'gl_cr' && c.value.startsWith('SANNE.')), 'cookie')
  await paywall(page, AAN)
  const t = await tekst(page)
  assert(/SANNE/.test(t) && /10% korting van Sanne toegepast/.test(t) && !/Heb je een code/.test(t), t)
  for (const b of ['€ 89,99', '€ 35,99', '€ 16,19', 'eerste jaar', 'eerste 3 maanden', 'eerste maand', 'Daarna €99,99 per jaar']) assert(t.includes(b), `${b} ontbreekt in: ${t}`)
  await page.locator('.paywall__een--boven').screenshot({ path: `${SHOTS}/aan-link.png` })
  await page.locator('.paywall__een--boven [data-plan="maand"]').click()
  assert((await tekst(page)).includes('Daarna €17,99 per maand'))
  await page.screenshot({ path: `${SHOTS}/aan-link-heel.png`, fullPage: true })
  // onderste blok toont hetzelfde
  assert(/van Sanne/.test(await page.locator('.paywall__een--onder').innerText()))
  await log(AAN); await betaal(page)
  const s = start(await log(AAN)); assert.equal(s.creator_code, 'SANNE'); assert.equal(s.creator_via, 'link'); assert.equal(s.plan, 'maand'); assert.match(page.url(), /betaalpagina/)
  await ctx.close(); ok('aan + link: korting getoond en doorgegeven')
}
// 3. AAN zonder link: linkje, onbekende code, goede code; code wint van latere link
{
  const { ctx, page } = await nieuw()
  await paywall(page, AAN)
  let t = await tekst(page)
  assert(/Heb je een code\?/.test(t) && !/korting op je eerste/.test(t) && /€ 99,99 per jaar/.test(t), t)
  await page.locator('.paywall__een--boven').screenshot({ path: `${SHOTS}/aan-geen.png` })
  await page.locator('.paywall__een--boven .mplan__code-link').click()
  await page.waitForTimeout(200); await page.locator('.paywall__een--boven').screenshot({ path: `${SHOTS}/aan-code-leeg.png` })
  await page.locator('#paywall-code-boven').fill('bestaatniet'); await page.locator('.paywall__een--boven .mplan__bon-knop').click(); await page.waitForTimeout(500)
  assert(/Deze code kennen we niet\./.test(await tekst(page)))
  await page.locator('.paywall__een--boven').screenshot({ path: `${SHOTS}/aan-code-fout.png` })
  await page.locator('#paywall-code-boven').fill('weg'); await page.keyboard.press('Enter'); await page.waitForTimeout(500)
  assert(/Deze code kennen we niet\./.test(await tekst(page)), 'geblokkeerde creator')
  await page.locator('#paywall-code-boven').fill(' tom '); await page.keyboard.press('Enter'); await page.waitForTimeout(500)
  t = await tekst(page)
  assert(/van Tom toegepast/.test(t) && t.includes('€ 89,99'), t)
  await page.locator('.paywall__een--boven').screenshot({ path: `${SHOTS}/aan-code.png` })
  // kruisje: code weg, weer het linkje en de normale prijzen
  await page.locator('.paywall__een--boven .mplan__bon-weg').click(); await page.waitForTimeout(500)
  t = await tekst(page); assert(/Heb je een code/.test(t) && /€ 99,99 per jaar/.test(t), t)
  await page.locator('.paywall__een--boven .mplan__code-link').click()
  await page.locator('#paywall-code-boven').fill('tom'); await page.keyboard.press('Enter'); await page.waitForTimeout(500)
  // daarna nog op een link van Sanne klikken: de ingetypte code blijft winnen
  await page.goto(`${AAN}/?cr=SANNE&test=1`); await page.waitForTimeout(300)
  await paywall(page, AAN)
  assert(/van Tom/.test(await tekst(page)))
  await log(AAN); await betaal(page)
  const s = start(await log(AAN)); assert.equal(s.creator_code, 'TOM'); assert.equal(s.creator_via, 'code')
  await ctx.close(); ok('aan: code intypen, fout, geblokkeerd, code wint van link')
}
// 4. Link van geblokkeerde of onbekende creator: niets
for (const cr of ['WEG', 'NIEMAND', 'x', '<script>']) {
  const { ctx, page } = await nieuw()
  await page.goto(`${AAN}/?cr=${encodeURIComponent(cr)}&test=1`); await page.waitForTimeout(300)
  await paywall(page, AAN)
  assert(!/korting op je eerste/.test(await tekst(page)))
  await log(AAN); await betaal(page)
  assert(!('creator_code' in start(await log(AAN))))
  await ctx.close()
}
ok('link van geblokkeerde/onbekende/rare code: geen korting')
// 5. Verlopen link (31 dagen) niets; 29 dagen wel; alleen cookie (browseropslag gewist) wel
{
  const oud = (d) => ({ 'gymlads.cr_link': JSON.stringify({ code: 'SANNE', op: Date.now() - d * 86400000 }) })
  let { ctx, page } = await nieuw({ extra: oud(31) })
  await paywall(page, AAN); assert(!/korting op je eerste/.test(await tekst(page)))
  await log(AAN); await betaal(page); assert(!('creator_code' in start(await log(AAN)))); await ctx.close()
  ;({ ctx, page } = await nieuw({ extra: oud(29) }))
  await paywall(page, AAN); assert(/van Sanne/.test(await tekst(page))); await ctx.close()
  ;({ ctx, page } = await nieuw())
  await ctx.addCookies([{ name: 'gl_cr', value: `TOM.${Date.now() - 5 * 86400000}`, url: AAN }])
  await paywall(page, AAN); assert(/van Tom/.test(await tekst(page)))
  await log(AAN); await betaal(page); const s = start(await log(AAN)); assert.equal(s.creator_code, 'TOM'); assert.equal(s.creator_via, 'link'); await ctx.close()
  ;({ ctx, page } = await nieuw())
  await ctx.addCookies([{ name: 'gl_cr', value: `TOM.${Date.now() - 31 * 86400000}`, url: AAN }])
  await paywall(page, AAN); assert(!/korting op je eerste/.test(await tekst(page)))
  await log(AAN); await betaal(page); assert(!('creator_code' in start(await log(AAN)))); await ctx.close()
  ok('30 dagen: 31 niet, 29 wel, alleen cookie wel, oude cookie niet')
}
// 6. Database wijst de korting af (geen nieuwe klant): melding, prijzen normaal, tweede tik zonder korting
{
  const { ctx, page } = await nieuw({ email: 'oud@gymlads.nl' })
  await page.goto(`${AAN}/?cr=SANNE&test=1`); await page.waitForTimeout(300)
  await paywall(page, AAN)
  await log(AAN); await betaal(page)
  assert(!/betaalpagina/.test(page.url()), 'mag niet stil doorgaan')
  const t = await tekst(page)
  assert(/De korting kan niet worden toegepast op dit e-mailadres/.test(t) && !/van Sanne/.test(t) && /€ 99,99 per jaar/.test(t), t)
  await page.screenshot({ path: `${SHOTS}/aan-geweigerd.png`, fullPage: true })
  await log(AAN); await betaal(page)
  const s = start(await log(AAN)); assert(!('creator_code' in s)); assert.match(page.url(), /betaalpagina/)
  await ctx.close(); ok('afgewezen korting: melding, daarna zonder korting verder')
}
// 7. Bestaande melding "al lid" blijft werken met creator
{
  const { ctx, page } = await nieuw({ email: 'lid@gymlads.nl' })
  await page.goto(`${AAN}/?cr=SANNE&test=1`); await page.waitForTimeout(300)
  await paywall(page, AAN); await betaal(page)
  assert(!/betaalpagina/.test(page.url())); assert(/van Sanne/.test(await tekst(page)))
  await page.locator('.paywall__een--boven').screenshot({ path: `${SHOTS}/aan-al-lid.png` })
  await ctx.close(); ok('al lid: bestaande melding, korting blijft staan')
}
// 8. Advertentiebezoeker (utm_campaign) zonder creator: geen linkje, paywall zoals altijd
{
  const { ctx, page } = await nieuw()
  await page.goto(`${AAN}/?utm_campaign=test&utm_content=ad1&test=1`); await page.waitForTimeout(300)
  await paywall(page, AAN)
  assert(!/Heb je een code|korting op je eerste/.test(await tekst(page)))
  await ctx.close(); ok('advertentiebezoeker: geen linkje')
}
// 9. CREATORS_AAN=test: alleen met ?test=1 zichtbaar en meegestuurd; zonder test precies zoals uit
if (process.env.TESTSTAND) {
  const T = process.env.TESTSTAND
  let { ctx, page } = await nieuw()
  await page.goto(`${T}/?cr=SANNE&test=1`); await page.waitForTimeout(300)
  await page.goto(`${T}/?terug=paywall&test=1`); await page.waitForSelector('.mplan__kaart'); await page.waitForTimeout(600)
  assert(/van Sanne toegepast/.test(await tekst(page)))
  await log(T); await betaal(page); assert.equal(start(await log(T)).creator_code, 'SANNE'); await ctx.close()
  ;({ ctx, page } = await nieuw())
  await page.goto(`${T}/?cr=SANNE`); await page.waitForTimeout(300)
  await page.goto(`${T}/?terug=paywall`); await page.waitForSelector('.mplan__kaart'); await page.waitForTimeout(600)
  assert(!/toegepast|Heb je een code/.test(await tekst(page)))
  await log(T); await betaal(page); assert(!('creator_code' in start(await log(T)))); await ctx.close()
  ok('stand test: alleen testlinks')
}
await browser.close()
console.log('ALLE WEBFUNNEL-TESTS GESLAAGD')
