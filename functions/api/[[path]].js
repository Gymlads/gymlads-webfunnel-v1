// API van de webfunnel voor Cloudflare Pages Functions.
// Doet hetzelfde als server/app.js (Express, voor Vercel/lokaal):
// Stripe-betaalpagina maken, e-mailadres na betaling opzoeken, en na een
// geslaagde checkout de onboarding-antwoorden via de Stripe-webhook naar n8n sturen.
// Instellingen komen uit de omgevingsvariabelen van het Cloudflare-project.
import Stripe from 'stripe'
import { buildN8nPayloadFromMetadata } from '../../server/submission.js'

const FUNNEL_HOST = 'cloudflare'

// Meting voor de trechter (docs/meten.md). Publieke Supabase-gegevens (dezelfde
// die de app en gymlads.nl/cijfers gebruiken); de functies log_web_stap en
// log_web_checkout accepteren alleen bekende waarden.
const SUPABASE_URL = 'https://igcmunshswzaxxtccxij.supabase.co'
const SUPABASE_PUBLIEKE_SLEUTEL = 'sb_publishable_KDytEfGmM-_frKy-ykQB4g_PS5huk7r'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const OCTANIST_SESSIE = /^[A-Za-z0-9_.:-]{1,100}$/
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/

// Eigen tekst bij de betaalknop van Stripe (custom_text.submit, max. 1200 tekens),
// per plan (opdracht Roel 26-10-2026). Jaar zonder proef (shouldSkipTrial) krijgt
// geen tekst: "vandaag €1 voor je proefweek" klopt dan niet.
// Betaalde proefweek (Roel 29-10, advies Max): eenmalig bedrag bij de start van
// de jaarproef. Moet gelijk zijn aan PROEF_BEDRAG in client/src/onboarding/paywallInhoud.ts.
const PROEF_BEDRAG_CENT = 100

// Gratis of betaalde proefweek (Roel 23-11-2026: terug naar gratis).
// false = 7 dagen gratis: alleen het jaarabonnement met proef, geen eenmalige €1.
// Moet gelijk staan aan BETAALDE_PROEF in client/src/onboarding/paywallInhoud.ts.
const BETAALDE_PROEF = false

// Vaste Stripe-prijs voor de €1-proefweek (product "Gymlads proefweek", zelfde als
// de app). Tracklution blokkeert dat product als Purchase; een losse price_data
// maakt elke keer een nieuw product en glipt daar langs (10-11-2026).
// Alleen gebruiken als Stripe bevestigt: actief, eenmalig, €1 in euro. Anders
// (of bij een fout) het oude losse bedrag, zodat de checkout altijd blijft werken.
const STANDAARD_PROEF_PRIJS = 'price_1UVvloClVZcfiz3MxDpbRGkO'
let proefPrijsCache = null
async function vasteProefPrijs(stripe, env) {
  const id = env.STRIPE_PRICE_ID_PROEF || STANDAARD_PROEF_PRIJS
  if (proefPrijsCache && proefPrijsCache.id === id && Date.now() - proefPrijsCache.tijd < 10 * 60 * 1000) {
    return proefPrijsCache.ok ? id : null
  }
  let ok = false
  try {
    const p = await stripe.prices.retrieve(id)
    ok = p.active && p.type === 'one_time' && p.currency === 'eur' && p.unit_amount === PROEF_BEDRAG_CENT
    if (!ok) console.error('[checkout] proefprijs klopt niet, los bedrag gebruikt', id)
  } catch (err) {
    console.error('[checkout] proefprijs niet gevonden, los bedrag gebruikt', id, err?.message)
  }
  proefPrijsCache = { id, ok, tijd: Date.now() }
  return ok ? id : null
}

const STRIPE_KNOP_TEKST = {
  jaar: BETAALDE_PROEF
    ? 'Je betaalt vandaag €1 voor je proefweek. Na 7 dagen betaal je €99,99 per jaar. Opzeggen kan altijd tijdens je proef. Je abonnement start direct na betaling. Daarmee vervalt je herroepingsrecht van 14 dagen.'
    : 'Vandaag betaal je €0. Je betaalmethode is nodig zodat je na 7 dagen verder kunt. Zeg je op vóór de datum hierboven? Dan betaal je niks. Kies je iDEAL, dan vraagt je bank eenmalig €0,01 om je rekening te koppelen.', // Roel 7-12 (opdracht v2)
  maand:
    'Je betaalt vandaag €17,99. Daarna elke maand €17,99. Elke maand opzegbaar. Je abonnement start direct na betaling. Daarmee vervalt je herroepingsrecht van 14 dagen.',
}

// Herkomst per advertentie (opdracht "meten per doelgroep" v4, 11-12-2026): zie
// client/src/analytics/herkomst.ts. Doelgroepcode = `dg`, anders het eerste deel
// van utm_campaign (ad set-naam) vóór "|". Alleen toevoegen, nooit iets bestaands wijzigen.
const HERKOMST_COOKIE = 'gl_herkomst'
const HERKOMST_MAX_AGE_S = 30 * 24 * 3600
const DG_CODE = /^[A-Za-z0-9_-]{1,40}$/
const AD_ID = /^[0-9]{1,30}$/
// Trybe (creators, 17-12-2026): ?trybe=<trybe_id> uit een Trybe-advertentie, zelfde opslag als dg.
const TRYBE_ID = /^[A-Za-z0-9_-]{1,80}$/

function herkomstTekst(waarde, max) {
  return typeof waarde === 'string' && waarde.trim() ? waarde.trim().slice(0, max) : null
}

function doelgroepCode(dg, utmCampaign) {
  const uitDg = herkomstTekst(dg, 40)
  if (uitDg && DG_CODE.test(uitDg)) return uitDg
  const eerste = (herkomstTekst(utmCampaign, 300) ?? '').split('|')[0].trim()
  return eerste && DG_CODE.test(eerste) ? eerste : null
}

// Schone herkomst (of null als er geen advertentie-info in zit)
function schoneHerkomst(ruw) {
  if (!ruw || typeof ruw !== 'object') return null
  const utm_campaign = herkomstTekst(ruw.utm_campaign, 300)
  const utm_content = herkomstTekst(ruw.utm_content, 300)
  const id = herkomstTekst(ruw.utm_id, 30)
  const utm_id = id && AD_ID.test(id) ? id : null
  const dg = doelgroepCode(ruw.dg, utm_campaign)
  const t = herkomstTekst(ruw.trybe, 80)
  const trybe = t && TRYBE_ID.test(t) ? t : null
  if (!dg && !utm_campaign && !utm_content && !utm_id && !trybe) return null
  return { dg, utm_campaign, utm_content, utm_id, trybe }
}

function herkomstUitCookie(request) {
  try {
    const deel = (request.headers.get('cookie') ?? '')
      .split(/;\s*/)
      .find((c) => c.startsWith(`${HERKOMST_COOKIE}=`))
    if (!deel) return null
    const h = JSON.parse(decodeURIComponent(deel.slice(HERKOMST_COOKIE.length + 1)))
    if (typeof h?.op === 'number' && Date.now() - h.op > HERKOMST_MAX_AGE_S * 1000) return null
    return schoneHerkomst(h)
  } catch {
    return null
  }
}

// POST /api/herkomst: zet de first-party cookie (30 dagen) met de laatste advertentieklik.
// Antwoordt altijd 204; zonder geldige advertentie-info verandert er niets.
async function herkomstOpslaan(request) {
  try {
    const tekst = await request.text()
    if (tekst.length > 2000) return new Response(null, { status: 204 })
    const body = JSON.parse(tekst)
    const h = schoneHerkomst(body)
    if (!h) {
      // Nieuwe klik zonder advertentie-info: oude code wissen
      if (body?.wissen === true) {
        return new Response(null, {
          status: 204,
          headers: { 'Set-Cookie': `${HERKOMST_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax; Secure` },
        })
      }
      return new Response(null, { status: 204 })
    }
    const waarde = encodeURIComponent(JSON.stringify({ ...h, op: Date.now() }))
    return new Response(null, {
      status: 204,
      headers: {
        'Set-Cookie': `${HERKOMST_COOKIE}=${waarde}; Max-Age=${HERKOMST_MAX_AGE_S}; Path=/; SameSite=Lax; Secure`,
      },
    })
  } catch {
    return new Response(null, { status: 204 })
  }
}

// Trybe-id per betaalpagina in Supabase (log_trybe_herkomst), alleen als er een is.
// Zolang die functie nog niet bestaat gebeurt er niets; de klant merkt nooit iets.
function logTrybe(waitUntil, checkoutId, trybe, meting) {
  if (!trybe || !checkoutId) return
  waitUntil(
    supabaseRpc('log_trybe_herkomst', { p_checkout: checkoutId, p_trybe_id: trybe, p_test: meting?.test === true })
      .catch((error) => console.error('[trybe] herkomst:', error)),
  )
}

// Herkomst uit het abonnement in de klant-metadata van Stripe zetten (alleen
// toevoegen; bestaande klant-metadata blijft staan). Fouten raken de klant nooit.
async function herkomstNaarKlant(stripe, abonnement) {
  const meta = abonnement?.metadata ?? {}
  const klant = typeof abonnement?.customer === 'string' ? abonnement.customer : abonnement?.customer?.id
  const velden = {}
  for (const key of ['doelgroep', 'utm_campaign', 'utm_content', 'utm_id', 'trybe_id']) {
    if (typeof meta[key] === 'string' && meta[key]) velden[key] = meta[key]
  }
  if (!klant || !Object.keys(velden).length) return
  await stripe.customers.update(klant, { metadata: velden })
}

function geldigEmail(waarde) {
  if (typeof waarde !== 'string') return null
  const schoon = waarde.trim().toLowerCase()
  return schoon.length <= 254 && EMAIL.test(schoon) ? schoon : null
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

function getStripe(env) {
  if (!env.STRIPE_SECRET_KEY) return null
  return new Stripe(env.STRIPE_SECRET_KEY, { httpClient: Stripe.createFetchHttpClient() })
}

function normalizeOrigin(value) {
  if (!value || typeof value !== 'string') return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.origin
  } catch {
    return null
  }
}

// Alleen eigen adressen als terugkeer-URL na betalen (geen open redirect).
function resolveClientUrl(request, env, bodyOrigin) {
  const own = new URL(request.url).origin
  const allowed = new Set([own, normalizeOrigin(env.CLIENT_URL)].filter(Boolean))
  for (const candidate of [normalizeOrigin(bodyOrigin), normalizeOrigin(request.headers.get('origin'))]) {
    if (candidate && allowed.has(candidate)) return candidate
  }
  return normalizeOrigin(env.CLIENT_URL) || own
}

function sanitizeStripeMetadata(metadata) {
  const sanitized = {}
  for (const [key, value] of Object.entries(metadata)) {
    if (Object.keys(sanitized).length >= 50) break
    sanitized[String(key).slice(0, 40)] = String(value ?? '').slice(0, 500)
  }
  return sanitized
}

function shouldSkipTrial(metadata, skipTrial) {
  if (skipTrial === true) return true
  const value = metadata?.skipTrial ?? metadata?.skip_trial
  return value === true || value === 'true' || value === '1'
}

async function forwardToN8n(env, payload) {
  if (!env.N8N_WEBHOOK_URL) {
    console.log('[n8n] N8N_WEBHOOK_URL not set — skipping forward')
    return { forwarded: false }
  }
  const response = await fetch(env.N8N_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    throw new Error(`n8n webhook failed (${response.status}): ${await response.text()}`)
  }
  return { forwarded: true }
}

const DOEL_SOORTEN = ['afvallen', 'aankomen', 'taille', 'billen', 'armen', 'kracht', 'workouts']

// Doel uit de webfunnel controleren (zelfde regels als web_doel_bewaren).
function geldigDoel(doel) {
  if (!doel || typeof doel !== 'object' || !DOEL_SOORTEN.includes(doel.soort)) return null
  if (doel.soort === 'workouts') return { soort: 'workouts', oefening: null, start: null, doel: null }
  const getal = (x) => (typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= 400 ? x : null)
  const start = getal(doel.start)
  const waarde = getal(doel.doel)
  const oefening = typeof doel.oefening === 'string' ? doel.oefening.trim().slice(0, 80) : ''
  if (start == null || waarde == null) return null
  if (doel.soort === 'kracht' && !oefening) return null
  return { soort: doel.soort, oefening: doel.soort === 'kracht' ? oefening : null, start, doel: waarde }
}

// Doel terug uit de abonnement-metadata ("soort|oefening|start|doel", zie
// createCheckoutSession). Zelfde controle als bij de betaalknop.
function doelUitAbonnement(abonnement) {
  const tekst = typeof abonnement === 'object' ? abonnement?.metadata?.doel : null
  if (typeof tekst !== 'string' || !tekst) return null
  const [soort, oefening, start, doel] = tekst.split('|')
  const getal = (x) => (x === '' || x == null ? null : Number(x))
  return geldigDoel({ soort, oefening, start: getal(start), doel: getal(doel) })
}

async function supabaseRpc(functie, args) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${functie}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_PUBLIEKE_SLEUTEL,
      Authorization: `Bearer ${SUPABASE_PUBLIEKE_SLEUTEL}`,
    },
    body: JSON.stringify(args),
  })
  if (!response.ok) {
    console.error(`[meten] ${functie} mislukt (${response.status}): ${await response.text()}`)
  }
}

// Supabase-functie die iets teruggeeft (null bij een fout).
async function supabaseRpcData(functie, args) {
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${functie}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_PUBLIEKE_SLEUTEL,
        Authorization: `Bearer ${SUPABASE_PUBLIEKE_SLEUTEL}`,
      },
      body: JSON.stringify(args),
    })
    if (!response.ok) {
      console.error(`[train-samen] ${functie} mislukt (${response.status}): ${await response.text()}`)
      return null
    }
    return await response.json()
  } catch (error) {
    console.error(`[train-samen] ${functie}:`, error)
    return null
  }
}

// Train samen (referral, Roel 23-11): code uit de persoonlijke link.
const TS_CODE = /^[A-Z0-9]{4,12}$/
function tsCode(waarde) {
  const code = typeof waarde === 'string' ? waarde.trim().toUpperCase() : ''
  return TS_CODE.test(code) ? code : null
}

// GET /api/train-samen?code=X: voor de tekst "Uitgenodigd door ..." op de
// paywall. Geeft nooit het id van de kortingsbon of een e-mailadres terug.
async function trainSamenCheck(request) {
  const code = tsCode(new URL(request.url).searchParams.get('code'))
  if (!code) return json({ geldig: false })
  const uitkomst = await supabaseRpcData('ts_code_check', { p_code: code, p_email: null })
  if (!uitkomst?.geldig) return json({ geldig: false })
  return json({
    geldig: true,
    voornaam: uitkomst.voornaam ?? null,
    korting_procent: uitkomst.korting_procent ?? null,
  })
}

// ---------- Eigen creatorprogramma (opdracht v1, Roel 22-12-2026) ----------
// Een volger komt via gymlads.nl/c/<naam> (-> /?cr=CODE) of typt de code op de paywall.
// Schakelaar: CREATORS_AAN=ja (Cloudflare Pages, per omgeving). Staat hij uit, dan is alles
// exact zoals voorheen: geen linkje op de paywall, geen korting, niets extra naar Mollie.
// De korting zelf (10% op de eerste betaling na de proef) zet de Edge Function mollie, nadat
// de database de code heeft gecontroleerd. Alleen bij Mollie; Stripe kent deze korting niet.
const CREATOR_COOKIE = 'gl_cr'
const CREATOR_BEWAAR_S = 90 * 24 * 3600 // bewaren; hoe lang een link telt bepaalt de instelling (30 dagen)
const CREATOR_CODE = /^[A-Z0-9]{3,20}$/
const CREATOR_GEWEIGERD = 'De korting kan niet worden toegepast op dit e-mailadres. Tik nog een keer om zonder korting verder te gaan.'

// CREATORS_AAN=ja: aan voor iedereen. CREATORS_AAN=test: alleen voor testlinks (?test=1), zodat we op de
// echte site kunnen testen zonder dat een bezoeker iets ziet. Al het andere: uit.
function creatorsStand(env) {
  const w = String(env?.CREATORS_AAN ?? '').trim().toLowerCase()
  return w === 'ja' || w === 'test' ? w : 'uit'
}
function creatorsAan(env, test = false) {
  const stand = creatorsStand(env)
  return stand === 'ja' || (stand === 'test' && test === true)
}
function creatorCode(waarde) {
  const code = typeof waarde === 'string' ? waarde.trim().toUpperCase() : ''
  return CREATOR_CODE.test(code) ? code : null
}
// Cookie "CODE.tijdstip": de laatste creatorlink (een nieuwe link overschrijft de oude).
function creatorUitCookie(request) {
  try {
    const deel = (request.headers.get('cookie') ?? '').split(/;\s*/).find((c) => c.startsWith(`${CREATOR_COOKIE}=`))
    if (!deel) return null
    const [ruw, opTekst] = decodeURIComponent(deel.slice(CREATOR_COOKIE.length + 1)).split('.')
    const code = creatorCode(ruw)
    const op = Number(opTekst)
    return code && Number.isFinite(op) && op > 0 ? { code, op } : null
  } catch {
    return null
  }
}
// Telt deze link nog? (laatste klik niet ouder dan de instelling, standaard 30 dagen)
function creatorLinkGeldig(op, linkDagen) {
  const dagen = Number(linkDagen) > 0 ? Number(linkDagen) : 30
  return typeof op === 'number' && Number.isFinite(op) && op <= Date.now() + 60000 && Date.now() - op <= dagen * 24 * 3600 * 1000
}

// POST /api/creator { code }: onthoudt de creatorlink in een first-party cookie. Altijd 204.
async function creatorOpslaan(request, env) {
  const leeg = new Response(null, { status: 204 })
  // De cookie zelf doet niets; ook bij 'test' bewaren zodat een testlink zonder ?test=1 op de volgende pagina werkt
  if (creatorsStand(env) === 'uit') return leeg
  try {
    const tekst = await request.text()
    if (tekst.length > 200) return leeg
    const code = creatorCode(JSON.parse(tekst)?.code)
    if (!code) return leeg
    return new Response(null, {
      status: 204,
      headers: {
        'Set-Cookie': `${CREATOR_COOKIE}=${code}.${Date.now()}; Max-Age=${CREATOR_BEWAAR_S}; Path=/; SameSite=Lax; Secure`,
      },
    })
  } catch {
    return leeg
  }
}

// GET /api/creator?code=X&via=code|link&op=<ms>: voor de paywall. Zonder code: de link uit de cookie.
// Geeft alleen naam, code en korting terug (nooit een e-mailadres of id).
async function creatorCheck(request, env) {
  const url = new URL(request.url)
  if (!creatorsAan(env, url.searchParams.get('test') === '1')) return json({ aan: false })
  const getypt = url.searchParams.get('via') === 'code'
  let code = creatorCode(url.searchParams.get('code'))
  let op = Number(url.searchParams.get('op'))
  if (!code && !getypt) {
    const cookie = creatorUitCookie(request)
    code = cookie?.code ?? null
    op = cookie?.op ?? NaN
  }
  if (!code) return json({ aan: true, geldig: false })
  const uitkomst = await supabaseRpcData('creator_check', { p_code: code })
  if (!uitkomst?.geldig) return json({ aan: true, geldig: false })
  if (!getypt && !creatorLinkGeldig(op, uitkomst.link_dagen)) return json({ aan: true, geldig: false })
  return json({
    aan: true,
    geldig: true,
    code: uitkomst.code,
    naam: uitkomst.naam ?? null,
    korting_procent: Number(uitkomst.korting_procent) || null,
    via: getypt ? 'code' : 'link',
    op: getypt ? null : op,
  })
}

// Welke creator gaat mee naar Mollie? Een ingetypte code wint, anders de laatste link (browser of cookie).
// null = geen (uit, geen code, link verlopen). De Edge Function controleert daarna e-mail en nieuwe klant.
async function creatorVoorCheckout(request, env, body, test) {
  if (!creatorsAan(env, test === true)) return null
  const mee = body?.creator && typeof body.creator === 'object' ? body.creator : null
  // De korting is net afgewezen voor dit e-mailadres: de klant gaat bewust verder zonder
  if (mee?.geen === true) return null
  const getypt = mee?.via === 'code' ? creatorCode(mee.code) : null
  if (getypt) return { code: getypt, via: 'code', gevraagd: true }
  const link = creatorCode(mee?.code) ? { code: creatorCode(mee.code), op: Number(mee.op) } : creatorUitCookie(request)
  if (!link) return null
  const uitkomst = await supabaseRpcData('creator_check', { p_code: link.code })
  if (!uitkomst?.geldig || !creatorLinkGeldig(link.op, uitkomst.link_dagen)) return null
  // gevraagd = de paywall liet de korting zien (de browser stuurde de creator zelf mee)
  return { code: link.code, via: 'link', gevraagd: Boolean(mee) }
}

// Stap uit de vragenlijst doorgeven aan Supabase. Antwoordt altijd meteen met
// 204; het doorgeven gebeurt op de achtergrond en een fout blijft hier.
async function meet(request, waitUntil) {
  try {
    const tekst = await request.text()
    if (tekst.length > 4000) return new Response(null, { status: 204 })
    const body = JSON.parse(tekst)
    if (typeof body?.sessie === 'string' && UUID.test(body.sessie) && typeof body?.stap === 'string') {
      const info = body.info && typeof body.info === 'object' && !Array.isArray(body.info) ? body.info : {}
      const volgnummer = Number.isInteger(body.volgnummer) ? body.volgnummer : null
      waitUntil(
        supabaseRpc('log_web_stap', {
          p_sessie: body.sessie,
          p_stap: body.stap.slice(0, 40),
          p_volgnummer: volgnummer,
          p_info: info,
        }).catch((error) => console.error('[meten] stap:', error)),
      )
    }
  } catch {
    // ongeldige meting: negeren
  }
  return new Response(null, { status: 204 })
}


// ---------- Mollie naast Stripe (plan van aanpak Mollie, Roel 14-12-2026) ----------
// MOLLIE_AANDEEL = percentage bezoekers dat via Mollie betaalt (0 = iedereen Stripe).
// De keuze hangt aan de funnel-sessie, dus één bezoeker ziet steeds hetzelfde.
// Testlink: ?test=1&betaal=mollie (of betaal=stripe) dwingt de keuze af.
// MOLLIE_FUNCTION_URL = https://<project>.supabase.co/functions/v1/mollie, MOLLIE_GEHEIM = zelfde
// geheim als in de Edge Function. Zonder die twee: altijd Stripe.
function mollieKlaar(env) {
  return Boolean(env.MOLLIE_FUNCTION_URL && env.MOLLIE_GEHEIM)
}
function mollieAandeel(env) {
  const n = Number(env.MOLLIE_AANDEEL ?? 0)
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 0
}
function emmer(tekst) {
  let h = 2166136261
  for (let i = 0; i < tekst.length; i++) {
    h ^= tekst.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) % 100
}
export function kiesProvider(env, { sessie, test, wens }) {
  if (!mollieKlaar(env)) return 'stripe'
  if (test && (wens === 'mollie' || wens === 'stripe')) return wens
  const aandeel = mollieAandeel(env)
  if (aandeel <= 0) return 'stripe'
  if (aandeel >= 100) return 'mollie'
  return typeof sessie === 'string' && UUID.test(sessie) && emmer(sessie) < aandeel ? 'mollie' : 'stripe'
}
function betaalProvider(request, env) {
  const url = new URL(request.url)
  return json({
    provider: kiesProvider(env, {
      sessie: url.searchParams.get('sessie'),
      test: url.searchParams.get('test') === '1',
      wens: url.searchParams.get('betaal'),
    }),
  })
}
// App (Gymlads-app vanaf de versie met Mollie): de server kiest de betaalprovider,
// zodat we zonder app-update kunnen schuiven. Eigen percentage MOLLIE_AANDEEL_APP
// (los van de website). Testaccounts "naam+mollie...@gymlads.nl" gaan altijd naar Mollie.
const MOLLIE_APP_TEST = /\+mollie[^@]*@gymlads\.nl$/i
function mollieAandeelApp(env) {
  const n = Number(env.MOLLIE_AANDEEL_APP ?? 0)
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 0
}
export function kiesAppProvider(env, { userId, email }) {
  if (!mollieKlaar(env)) return 'stripe'
  const id = Number(userId)
  if (!Number.isInteger(id) || id <= 0) return 'stripe'
  if (MOLLIE_APP_TEST.test(String(email ?? '').trim())) return 'mollie'
  const aandeel = mollieAandeelApp(env)
  if (aandeel <= 0) return 'stripe'
  if (aandeel >= 100) return 'mollie'
  return emmer(`app:${id}`) < aandeel ? 'mollie' : 'stripe'
}
async function appBetaalprovider(request, env) {
  const body = await request.json().catch(() => null)
  return json({ provider: kiesAppProvider(env, { userId: body?.user_id, email: body?.email }) })
}
// Start een Mollie-betaling voor de app. Antwoordt { provider: 'stripe' } als de
// app (toch) via de Stripe-betaallink moet; dan valt de app daarop terug.
async function appBetalen(request, env) {
  const body = await request.json().catch(() => null)
  const email = geldigEmail(body?.email)
  const userId = Number(body?.user_id)
  if (!email || !Number.isInteger(userId) || userId <= 0) return json({ error: 'ongeldige aanvraag' }, 400)
  if (kiesAppProvider(env, { userId, email }) !== 'mollie') return json({ provider: 'stripe' })
  // Basisflow 15-12: jaar, kwartaal en maand, elk met €1-proef; proef gehad = '<plan>_zonder_proef'
  const basis = body?.plan === 'maand' || body?.plan === 'kwartaal' ? body.plan : 'jaar'
  const plan = body?.had_trial ? `${basis}_zonder_proef` : basis
  const origin = new URL(request.url).origin
  // Creatorcode uit de app (ronde 5): alleen een ingetypte code, alleen met proefweek, alleen als de
  // schakelaar aan staat (bij CREATORS_AAN=test alleen voor onze eigen @gymlads.nl-adressen).
  // Een code die niet (meer) klopt: melden, nooit stil de volle prijs rekenen.
  const getypt = creatorCode(body?.creator_code)
  let creator = null
  if (getypt && !body?.had_trial && creatorsAan(env, email.endsWith('@gymlads.nl'))) {
    const uitkomst = await supabaseRpcData('creator_check', { p_code: getypt })
    if (!uitkomst?.geldig) return json({ error: CREATOR_GEWEIGERD, veld: 'creator' }, 409)
    creator = { code: uitkomst.code, via: 'code' }
  }
  const start = await mollieFunctie(env, 'start', {
    plan,
    bron: 'app',
    email,
    app_user_id: userId,
    locale: body?.locale === 'en' ? 'en' : 'nl',
    ...(creator ? { creator_code: creator.code, creator_via: creator.via } : {}),
    // app-terug.html stuurt door naar gymlads://checkout-succes?start=...
    terug_url: `${origin}/app-terug?provider=mollie`,
  })
  if (creator && !start.creator) return json({ error: CREATOR_GEWEIGERD, veld: 'creator' }, 409)
  return json({ provider: 'mollie', url: start.url, start_id: start.start_id, ...(start.creator ? { creator: start.creator } : {}) })
}

async function mollieFunctie(env, pad, body, metGeheim = true) {
  const response = await fetch(`${env.MOLLIE_FUNCTION_URL.replace(/\/$/, '')}/${pad}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(metGeheim ? { 'x-mollie-geheim': env.MOLLIE_GEHEIM } : {}) },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const fout = new Error(`mollie/${pad} ${response.status}: ${data?.error ?? ''}`)
    fout.status = response.status
    fout.code = data?.error
    fout.data = data
    throw fout
  }
  return data
}

async function createCheckoutSession(request, env, waitUntil) {
  const body = await request.json().catch(() => null)
  const metadata = body?.metadata
  if (!metadata || typeof metadata !== 'object') {
    return json({ error: 'metadata is required' }, 400)
  }

  const stripe = getStripe(env)
  // Jaar (€99,99), kwartaal (€39,99, alleen Mollie) of maand (€17,99). Onbekend = jaar.
  // Stripe: maand zonder proef. Mollie (basisflow 15-12): alle drie met de €1-proef.
  const plan = body?.plan === 'maand' || body?.plan === 'kwartaal' ? body.plan : 'jaar'
  const eerderProef = shouldSkipTrial(metadata, body?.skipTrial)
  let skipTrial = plan === 'maand' || eerderProef
  const submissionId = crypto.randomUUID()
  const enrichedMetadata = sanitizeStripeMetadata({
    ...metadata,
    submissionId,
    submittedAt: new Date().toISOString(),
    subscribed_int: '0',
    skip_trial: skipTrial ? 'true' : 'false',
    funnel_host: FUNNEL_HOST,
  })

  const meting0 = body?.meting && typeof body.meting === 'object' ? body.meting : null
  const provider = kiesProvider(env, { sessie: meting0?.sessie, test: meting0?.test === true, wens: body?.betaal })
  if (provider === 'mollie') {
    skipTrial = eerderProef
    enrichedMetadata.skip_trial = skipTrial ? 'true' : 'false'
  }
  // Kwartaal bestaat niet in Stripe: nooit stil een ander plan rekenen.
  if (provider === 'stripe' && plan === 'kwartaal') {
    return json({ error: 'Dit plan kan nu niet. Kies jaar of maand.' }, 400)
  }

  if (provider === 'stripe' && (!stripe || !env.STRIPE_PRICE_ID)) {
    return json({ demo: true, submissionId, skipTrial, plan })
  }
  // Nooit stil de jaarprijs rekenen als iemand maand koos
  const priceId = plan === 'maand' ? env.STRIPE_PRICE_ID_MAAND : env.STRIPE_PRICE_ID
  if (provider === 'stripe' && !priceId) {
    console.error('[checkout] STRIPE_PRICE_ID_MAAND ontbreekt')
    return json({ error: 'Dit abonnement is nu niet beschikbaar' }, 503)
  }

  // Koppeling met de meting: sessie-id en advertentie op het abonnement in
  // Stripe (niet in de checkout-metadata, die gaat in zijn geheel naar n8n).
  const meting = body?.meting && typeof body.meting === 'object' ? body.meting : null
  const sessieId = typeof meting?.sessie === 'string' && UUID.test(meting.sessie) ? meting.sessie : null
  const abonnementMetadata = { plan }
  // Kleine sportschool + toestellen (2.2.6): op het abonnement, niet in de
  // checkout-metadata (die gaat in zijn geheel naar funnel_staging).
  const sportschool = body?.sportschool && typeof body.sportschool === 'object' ? body.sportschool : null
  for (const key of ['soort_sportschool', 'sportschool_toestellen']) {
    if (typeof sportschool?.[key] === 'string' && sportschool[key]) {
      abonnementMetadata[key] = sportschool[key].slice(0, 200)
    }
  }
  if (sessieId) abonnementMetadata.funnel_sessie_id = sessieId
  // Doel uit de vragenlijst (12 nov): compact op het abonnement (alleen ter
  // controle) en apart naar Supabase (web_doel_bewaren), niet naar n8n.
  const doel = geldigDoel(body?.doel)
  if (doel) {
    abonnementMetadata.doel = [doel.soort, doel.oefening ?? '', doel.start ?? '', doel.doel ?? ''].join('|').slice(0, 200)
  }
  // Octanist-sessie: daarmee koppelt Octanist de lead aan het advertentiebezoek
  if (typeof body?.octanist === 'string' && OCTANIST_SESSIE.test(body.octanist)) {
    abonnementMetadata.octanist_sessie = body.octanist
  }
  if (typeof meting?.utm_content === 'string' && meting.utm_content) {
    abonnementMetadata.utm_content = meting.utm_content.slice(0, 500)
  }
  // Doelgroep + advertentie (laatste klik): uit de betaalknop, anders uit de cookie.
  // Alleen op het abonnement (de checkout-metadata gaat naar n8n en blijft gelijk).
  const herkomst = schoneHerkomst(meting) ?? herkomstUitCookie(request)
  if (herkomst) {
    if (herkomst.dg) abonnementMetadata.doelgroep = herkomst.dg
    if (herkomst.utm_campaign) abonnementMetadata.utm_campaign = herkomst.utm_campaign
    if (herkomst.utm_content && !abonnementMetadata.utm_content) abonnementMetadata.utm_content = herkomst.utm_content
    if (herkomst.utm_id) abonnementMetadata.utm_id = herkomst.utm_id
    // Trybe: op het abonnement (Stripe) of in de betaalstart (Mollie bewaart abonnement_meta), net als doelgroep
    if (herkomst.trybe) abonnementMetadata.trybe_id = herkomst.trybe
  }

  // Train samen: alleen op het jaar. De korting (Stripe-kortingsbon, alleen op
  // het jaarproduct, 12 maanden) zet de server zelf; er is geen code die
  // iemand kan intypen. De Edge Function train-samen controleert na de start
  // nog e-mailadres en betaalmethode en haalt de korting er vóór dag 7 af als
  // het niet klopt.
  let tsKorting = null
  const tsAanvraag = plan === 'jaar' && !skipTrial ? tsCode(body?.ts_code) : null
  if (tsAanvraag) {
    const check = await supabaseRpcData('ts_code_check', {
      p_code: tsAanvraag,
      p_email: geldigEmail(body?.email) ?? null,
    })
    if (provider === 'mollie' && check?.geldig) {
      // Mollie kent geen kortingsbonnen: de Edge Function rekent het eerste jaar €49,99
      abonnementMetadata.ts_code = tsAanvraag
    } else if (check?.geldig && typeof check.stripe_coupon_id === 'string' && check.stripe_coupon_id) {
      tsKorting = check.stripe_coupon_id
      abonnementMetadata.ts_code = tsAanvraag
    } else {
      console.log('[train-samen] geen korting:', tsAanvraag, check?.reden ?? 'geen antwoord')
    }
  }

  const clientUrl = resolveClientUrl(request, env, body?.clientOrigin)

  if (provider === 'mollie') {
    // Creator: alleen met proef en nooit samen met Train samen (de eerste korting telt).
    const creator = !skipTrial && !abonnementMetadata.ts_code ? await creatorVoorCheckout(request, env, body, meting?.test === true) : null
    return await mollieCheckout({ env, waitUntil, body, plan, skipTrial, submissionId, enrichedMetadata, abonnementMetadata, doel, sessieId, herkomst, meting, clientUrl, creator })
  }

  // E-mail uit de e-mailstap: op de betaalpagina al ingevuld. Bewust GEEN
  // client_reference_id: n8n en Tracklution zien een web-checkout dan als app-checkout.
  const customerEmail = geldigEmail(body?.email)
  const metEenmaligeProef = BETAALDE_PROEF && !skipTrial
  const proefPrijsId = metEenmaligeProef ? await vasteProefPrijs(stripe, env) : null
  const knopTekst = plan === 'maand' ? STRIPE_KNOP_TEKST.maand : skipTrial ? null : STRIPE_KNOP_TEKST.jaar
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    // Jaarproef: abonnement (€0 tijdens de proef) plus de eenmalige proefweek,
    // die Stripe meteen bij de start afschrijft.
    line_items: [
      { price: priceId, quantity: 1 },
      ...(!metEenmaligeProef
        ? []
        : [
            // Liefst het Stripe-product "Gymlads proefweek" (zelfde als de app),
            // anders hetzelfde bedrag los meegegeven
            proefPrijsId
              ? { price: proefPrijsId, quantity: 1 }
              : {
                  price_data: {
                    currency: 'eur',
                    unit_amount: PROEF_BEDRAG_CENT,
                    product_data: { name: 'Gymlads proefweek (7 dagen)' },
                  },
                  quantity: 1,
                },
          ]),
    ],
    // plan in de terug-URL: de bedankpagina toont de juiste tekst en meldt een
    // maandaankoop aan Tracklution (ook als de bank-app een andere browser opent)
    success_url: `${clientUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}&plan=${plan}`,
    cancel_url: `${clientUrl}/checkout/cancelled`,
    phone_number_collection: { enabled: false },
    // Altijd Nederlands (anders toont Stripe bij een Engelse browser 'per year')
    locale: 'nl',
    ...(customerEmail ? { customer_email: customerEmail } : {}),
    ...(knopTekst ? { custom_text: { submit: { message: knopTekst } } } : {}),
    // Geen kortingsbon meer (prijsmodel 26-10: €99,99 is de echte jaarprijs).
    ...(tsKorting ? { discounts: [{ coupon: tsKorting }] } : {}),
    subscription_data: {
      ...(skipTrial ? {} : { trial_period_days: 7 }),
      metadata: abonnementMetadata,
    },
    metadata: enrichedMetadata,
  })

  // Doel bewaren op e-mailadres; een fout hier merkt de klant niet.
  if (doel && customerEmail) {
    waitUntil(
      supabaseRpc('web_doel_bewaren', {
        p_email: customerEmail,
        p_soort: doel.soort,
        p_exercise_naam: doel.oefening,
        p_startwaarde: doel.start,
        p_doelwaarde: doel.doel,
        p_checkout: session.id,
      }).catch((error) => console.error('[doel]', error)),
    )
  }

  if (sessieId) {
    waitUntil(
      supabaseRpc('log_web_checkout', { p_sessie: sessieId, p_checkout: session.id })
        .catch((error) => console.error('[meten] checkout:', error)),
    )
  }
  // Doelgroep per betaalpagina in Supabase (ook zonder code: telt als "geen code")
  waitUntil(
    supabaseRpc('log_web_checkout_herkomst', {
      p_checkout: session.id,
      p_sessie: sessieId,
      p_doelgroep: herkomst?.dg ?? null,
      p_utm_campaign: abonnementMetadata.utm_campaign ?? null,
      p_utm_content: abonnementMetadata.utm_content ?? null,
      p_utm_id: abonnementMetadata.utm_id ?? null,
      p_test: meting?.test === true,
    }).catch((error) => console.error('[meten] herkomst:', error)),
  )
  logTrybe(waitUntil, session.id, abonnementMetadata.trybe_id, meting)

  return json({ url: session.url, submissionId, skipTrial, plan, trainSamen: Boolean(tsKorting) })
}

// Mollie: de betaalpagina komt van de Edge Function "mollie". Mollie vraagt zelf geen
// e-mailadres, dus dat komt van de paywall (verplicht). De quiz-antwoorden gaan in
// dezelfde vorm als bij Stripe naar n8n, maar pas na betalen (door de Edge Function).
const AL_LID_TEKST = 'Met dit e-mailadres heb je al een Gymlads-abonnement. Log in de app in met dit e-mailadres.'

async function mollieCheckout({ env, waitUntil, body, plan, skipTrial, submissionId, enrichedMetadata, abonnementMetadata, doel, sessieId, herkomst, meting, clientUrl, creator = null }) {
  const email = geldigEmail(body?.email)
  if (!email) return json({ error: 'Vul je e-mailadres in', veld: 'email' }, 400)
  // Proef gehad: '<plan>_zonder_proef' (Edge Function mollie kent jaar/kwartaal/maand, basisflow 15-12)
  const molliePlan = skipTrial ? `${plan}_zonder_proef` : plan
  const quiz = buildN8nPayloadFromMetadata(enrichedMetadata, { email, subscribedInt: 1 })
  let start
  try {
    start = await mollieFunctie(env, 'start', {
      plan: molliePlan,
      bron: 'web',
      email,
      quiz,
      // Precies wat anders op de Stripe-checkout staat: n8n verwerkt Mollie zo als een Stripe-checkout
      stripe_metadata: enrichedMetadata,
      abonnement_meta: abonnementMetadata,
      ts_code: abonnementMetadata.ts_code ?? null,
      // Eigen creatorprogramma: alleen als de schakelaar aan staat en er een geldige link of code is
      ...(creator ? { creator_code: creator.code, creator_via: creator.via } : {}),
      locale: 'nl',
      // Testlink op een Cloudflare-preview (*.pages.dev): Mollie (live) weigert dat adres als terugkeer-adres,
      // dus na betalen terug naar de echte site. De bedankpagina daar is dezelfde.
      terug_url: `${/\.pages\.dev$/.test(new URL(clientUrl).hostname) ? 'https://proef.gymlads.nl' : clientUrl}/checkout/success?provider=mollie&plan=${plan}`,
      // Testlink (?test=1): echte betaling, maar niet naar Tracklution/Meta en niet in het dashboard
      testlink: meting?.test === true,
    })
  } catch (fout) {
    // Al lid (via Stripe of Mollie): niet nog een keer laten betalen.
    if (fout?.status === 409) return json({ error: AL_LID_TEKST, veld: 'email' }, 409)
    throw fout
  }
  // De paywall liet een creatorkorting zien, maar de database wees hem af (geen nieuwe klant, of het adres
  // van de creator zelf). Dan niet stil de volle prijs rekenen: eerst melden, de klant tikt nog een keer.
  if (creator?.gevraagd && !start.creator) {
    return json({ error: CREATOR_GEWEIGERD, veld: 'creator' }, 409)
  }
  const checkoutId = `mollie:${start.start_id}`
  if (doel) {
    waitUntil(
      supabaseRpc('web_doel_bewaren', {
        p_email: email,
        p_soort: doel.soort,
        p_exercise_naam: doel.oefening,
        p_startwaarde: doel.start,
        p_doelwaarde: doel.doel,
        p_checkout: checkoutId,
      }).catch((error) => console.error('[doel]', error)),
    )
  }
  if (sessieId) {
    waitUntil(
      supabaseRpc('log_web_checkout', { p_sessie: sessieId, p_checkout: checkoutId })
        .catch((error) => console.error('[meten] checkout:', error)),
    )
  }
  waitUntil(
    supabaseRpc('log_web_checkout_herkomst', {
      p_checkout: checkoutId,
      p_sessie: sessieId,
      p_doelgroep: herkomst?.dg ?? null,
      p_utm_campaign: abonnementMetadata.utm_campaign ?? null,
      p_utm_content: abonnementMetadata.utm_content ?? null,
      p_utm_id: abonnementMetadata.utm_id ?? null,
      p_test: meting?.test === true,
    }).catch((error) => console.error('[meten] herkomst:', error)),
  )
  logTrybe(waitUntil, checkoutId, abonnementMetadata.trybe_id, meting)
  return json({ url: start.url, submissionId, skipTrial, plan, provider: 'mollie', trainSamen: Boolean(abonnementMetadata.ts_code), ...(start.creator ? { creator: start.creator } : {}) })
}

// E-mailadres + antwoorden uit de e-mailstap bewaren als lead (Supabase-functie
// log_web_lead), ook als er geen proef volgt. Antwoordt altijd meteen met 204;
// zolang log_web_lead nog niet bestaat, gebeurt er niets.
// E-mailstap: heeft dit adres al een abonnement? Dan daar al zeggen dat je in de app inlogt
// (Roel 16-12), niet pas op de paywall. Bij twijfel (fout, geen Mollie) gewoon door: false.
// Rem op /api/al-lid: per IP max AL_LID_MAX checks per AL_LID_VENSTER_S.
// Daarboven antwoorden we gewoon { alLid: false } (fail open): een echte
// bezoeker loopt nooit vast, de paywall (/start) weigert een dubbel abonnement
// toch al, en wie e-mails wil aftasten krijgt na de limiet niets bruikbaars.
// Best effort: geheugen per isolate + Cloudflare-cache per locatie; elke fout
// in de rem laat de check gewoon door.
const AL_LID_MAX = 8
const AL_LID_VENSTER_S = 600
const alLidTeller = new Map()

async function alLidTeVeel(request) {
  try {
    const ip = request.headers.get('cf-connecting-ip') || ''
    if (!ip) return false
    const venster = Math.floor(Date.now() / 1000 / AL_LID_VENSTER_S)
    const sleutel = `${ip}|${venster}`
    if (alLidTeller.size > 5000) alLidTeller.clear()
    const lokaal = (alLidTeller.get(sleutel) || 0) + 1
    alLidTeller.set(sleutel, lokaal)
    let aantal = lokaal
    const cache = typeof caches !== 'undefined' ? caches.default : null
    if (cache) {
      const url = `https://al-lid-rem.intern/${encodeURIComponent(sleutel)}`
      const oud = await cache.match(url)
      const gedeeld = (oud ? Number(await oud.text()) || 0 : 0) + 1
      await cache.put(url, new Response(String(gedeeld), { headers: { 'cache-control': `max-age=${AL_LID_VENSTER_S}` } }))
      aantal = Math.max(aantal, gedeeld)
    }
    return aantal > AL_LID_MAX
  } catch {
    return false
  }
}

async function alLidCheck(request, env) {
  const body = await request.json().catch(() => null)
  const email = geldigEmail(body?.email)
  if (!email || !mollieKlaar(env)) return json({ alLid: false })
  if (await alLidTeVeel(request)) {
    console.warn('[al-lid] limiet per IP bereikt')
    return json({ alLid: false })
  }
  try {
    const r = await mollieFunctie(env, 'al-lid', { email })
    return json({ alLid: r.alLid === true })
  } catch (error) {
    console.error('[al-lid]', error.message)
    return json({ alLid: false })
  }
}

async function lead(request, waitUntil) {
  try {
    const tekst = await request.text()
    if (tekst.length > 8000) return new Response(null, { status: 204 })
    const body = JSON.parse(tekst)
    const email = geldigEmail(body?.email)
    if (email) {
      const antwoorden =
        body.antwoorden && typeof body.antwoorden === 'object' && !Array.isArray(body.antwoorden)
          ? body.antwoorden
          : {}
      const sessie =
        typeof body?.meting?.sessie === 'string' && UUID.test(body.meting.sessie) ? body.meting.sessie : null
      waitUntil(
        supabaseRpc('log_web_lead', {
          p_email: email,
          p_herinneringen: body.herinneringen === true,
          p_sessie: sessie,
          p_antwoorden: antwoorden,
        }).catch((error) => console.error('[lead]', error)),
      )
    }
  } catch {
    // ongeldig: negeren
  }
  return new Response(null, { status: 204 })
}

// Alleen het e-mailadres van de sessie (voor Tracklution ContactInfo); de QR-code
// van de Express-versie gebruikt de webfunnel niet.
// Proef of maand gestart: lead in Octanist aanmaken (alleen als OCTANIST_API_KEY
// bestaat). externalId = Stripe-abonnement, dus herladen maakt geen tweede lead;
// n8n zet de lead later op Won met het bedrag. Fouten raken de klant nooit.
async function octanistLead(env, session, email) {
  const abonnement = typeof session.subscription === 'object' ? session.subscription : null
  if (!abonnement?.id) return
  const meta = abonnement.metadata ?? {}
  const lead = {
    externalId: abonnement.id,
    email,
    custom: { plan: meta.plan ?? 'jaar', bron: 'webfunnel', stripe_klant: abonnement.customer ?? null },
    ...(meta.utm_content ? { utm_content: meta.utm_content } : {}),
  }
  const stuur = (body) => octanist(env, 'POST', body)
  let response = await stuur(meta.octanist_sessie ? { ...lead, sessionId: meta.octanist_sessie } : lead)
  // Verlopen of onbekende sessie: lead toch aanmaken, dan zonder koppeling
  if (response.status === 400 && meta.octanist_sessie) response = await stuur(lead)
  if (!response.ok) console.error('[octanist] lead:', response.status, await response.text())
}

const OCTANIST_LEADS = 'https://octanist.com/api/leads'

// Namen in Cloudflare: OCTANIST_API_KEY / OCTANIST_STRIPE_WEBHOOK_SECRET, of met een 2
// erachter (zo staan ze sinds 30-10 in Preview)
const octanistSleutel = (env) => env.OCTANIST_API_KEY || env.OCTANIST_API_KEY2
const octanistWebhookGeheim = (env) => env.OCTANIST_STRIPE_WEBHOOK_SECRET || env.OCTANIST_STRIPE_WEBHOOK_SECRET2

function octanist(env, method, body) {
  return fetch(OCTANIST_LEADS, {
    method,
    headers: { 'X-API-KEY': octanistSleutel(env), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

// Stripe-webhook (alleen invoice.paid) -> Octanist, zonder n8n. De proef van €1 wordt
// Qualified (Meta: StartTrial); elke echte betaling (jaar na de proef, maand, upsell,
// verlenging) wordt Won met het bedrag (Meta: Purchase).
// externalId = Stripe-abonnement, voor de upsell het hoofdabonnement. De lead wordt
// eerst (idempotent) aangemaakt met de Octanist-sessie van het abonnement, dus ook
// app-klanten en betalingen zonder bedankpagina komen erin.
async function octanistStripe(request, env) {
  const signature = request.headers.get('stripe-signature')
  if (!signature) return json({ error: 'Missing stripe-signature header' }, 400)
  const stripe = getStripe(env)
  if (!stripe || !octanistWebhookGeheim(env) || !octanistSleutel(env)) {
    return json({ error: 'Octanist webhook is not configured' }, 400)
  }
  const rawBody = await request.text()
  let event
  try {
    event = await stripe.webhooks.constructEventAsync(
      rawBody,
      signature,
      octanistWebhookGeheim(env),
      undefined,
      Stripe.createSubtleCryptoProvider(),
    )
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Invalid signature' }, 400)
  }
  if (event.type !== 'invoice.paid') return json({ received: true, handled: false, type: event.type })

  const betaling = octanistBetaling(event.data.object)
  if (!betaling) return json({ received: true, handled: false, reason: 'geen bedrag of abonnement' })
  const { lead, status } = betaling
  let response = await octanist(env, 'POST', lead)
  // Onbekende/verlopen sessie: lead zonder koppeling aanmaken
  if (response.status === 400 && lead.sessionId) {
    const { sessionId, ...zonder } = lead
    response = await octanist(env, 'POST', zonder)
  }
  if (!response.ok && response.status !== 409) {
    console.error('[octanist] lead:', response.status, await response.text())
    return json({ error: 'Octanist lead failed' }, 500) // Stripe probeert het later opnieuw
  }
  response = await octanist(env, 'PATCH', status)
  if (!response.ok) {
    console.error(`[octanist] ${status.status}:`, response.status, await response.text())
    return json({ error: `Octanist ${status.status} failed` }, 500)
  }
  return json({ received: true, handled: true, externalId: status.externalId, status: status.status, value: status.value })
}

function octanistBetaling(factuur) {
  if (!factuur || factuur.object !== 'invoice' || !(factuur.amount_paid > 0)) return null
  const details = factuur.parent?.subscription_details ?? factuur.subscription_details ?? {}
  const meta = details.metadata ?? {}
  const abonnement =
    (typeof factuur.subscription === 'string' ? factuur.subscription : factuur.subscription?.id) ??
    details.subscription ??
    null
  const email = (factuur.customer_email ?? '').trim().toLowerCase()
  if (!abonnement || !email) return null
  const isUpsell = meta.plan === 'upsell'
  const externalId = isUpsell && meta.hoofd_abonnement ? meta.hoofd_abonnement : abonnement
  const soort = isUpsell
    ? 'upsell'
    : factuur.billing_reason === 'subscription_create'
      ? meta.plan === 'maand' ? 'maand' : factuur.amount_paid <= 100 ? 'proef' : 'start'
      : factuur.billing_reason === 'subscription_cycle' ? 'abonnement' : factuur.billing_reason ?? 'betaling'
  const value = Math.round(factuur.amount_paid) / 100
  const valuta = (factuur.currency ?? 'eur').toUpperCase()
  const sessie = !isUpsell && typeof meta.octanist_sessie === 'string' ? meta.octanist_sessie : null
  return {
    lead: {
      externalId,
      email,
      custom: { bron: 'stripe', plan: isUpsell ? 'jaar/maand + upsell' : meta.plan ?? 'onbekend' },
      ...(sessie ? { sessionId: sessie } : {}),
    },
    status:
      soort === 'proef'
        ? { externalId, status: 'qualified', note: `proef ${value} ${valuta} (${factuur.id})` }
        : { externalId, status: 'won', value, note: `${soort} ${value} ${valuta} (${factuur.id})` },
  }
}

async function checkoutRedeem(request, env, waitUntil) {
  const url = new URL(request.url)
  const sessionId = url.searchParams.get('session_id') || ''
  const stripe = getStripe(env)
  const redeemBase = (env.REDEEM_URL || `${url.origin}/redeem`).replace(/\/$/, '')

  // Mollie: terug met ?start=<uuid>. Status en e-mail komen van de Edge Function.
  const startId = url.searchParams.get('start') || ''
  if (UUID.test(startId) && mollieKlaar(env)) {
    const st = await mollieFunctie(env, 'status', { start: startId }, false)
    const params = new URLSearchParams({ start: startId })
    if (st.email) params.set('email', st.email)
    return json({
      redeemUrl: `${redeemBase}?${params}`,
      qrDataUrl: '',
      email: st.email ?? null,
      demo: false,
      provider: 'mollie',
      status: st.status,
      // Voedingsschema met één klik: alleen als de Edge Function het aanbiedt (nieuwe versie, binnen 2 uur)
      upsell: st.upsell === true,
    })
  }

  if (!stripe || !sessionId) {
    return json({ redeemUrl: `${redeemBase}?demo=1`, qrDataUrl: '', email: null, demo: true })
  }
  // Abonnement altijd mee ophalen: daar staat het doel op (en de Octanist-sessie)
  const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ['subscription'] })
  const email = session.customer_details?.email ?? session.customer_email ?? null
  // Doel na betaling bewaren met het e-mailadres dat iemand bij Stripe invulde
  // (sinds 20-11 is er geen e-mailstap meer vóór de betaalpagina).
  if (email && session.status === 'complete') {
    const doel = doelUitAbonnement(session.subscription)
    if (doel) {
      waitUntil(
        supabaseRpc('web_doel_bewaren', {
          p_email: email.trim().toLowerCase(),
          p_soort: doel.soort,
          p_exercise_naam: doel.oefening,
          p_startwaarde: doel.start,
          p_doelwaarde: doel.doel,
          p_checkout: session.id,
        }).catch((error) => console.error('[doel]', error)),
      )
    }
  }
  if (octanistSleutel(env) && email && session.status === 'complete') {
    waitUntil(octanistLead(env, session, email).catch((error) => console.error('[octanist]', error)))
  }
  if (session.status === 'complete' && typeof session.subscription === 'object') {
    waitUntil(herkomstNaarKlant(stripe, session.subscription).catch((error) => console.error('[herkomst] klant:', error)))
  }
  const params = new URLSearchParams({ session_id: sessionId })
  if (email) params.set('email', email)
  return json({
    redeemUrl: `${redeemBase}?${params}`,
    qrDataUrl: '',
    email,
    demo: false,
    upsell: Boolean(env.STRIPE_PRICE_ID_UPSELL) && session.status === 'complete',
  })
}

// Upsell met één klik op de bedankpagina (Roel 29-10, advies Max). Rekent het
// product uit STRIPE_PRICE_ID_UPSELL meteen af met de betaalmethode van de net
// gestarte proef. Eenmalige prijs = losse betaling; terugkerende prijs = apart
// abonnement met metadata plan=upsell. Zonder die variabele toont de pagina niets.
const UPSELL_MAX_LEEFTIJD_S = 2 * 60 * 60

async function betaalmethodeVanSessie(stripe, session) {
  const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id
  const sub = subId ? await stripe.subscriptions.retrieve(subId) : null
  const pm = sub?.default_payment_method
  if (pm) return { sub, pm: typeof pm === 'string' ? pm : pm.id }
  const klant = await stripe.customers.retrieve(session.customer)
  const klantPm = klant?.invoice_settings?.default_payment_method
  if (klantPm) return { sub, pm: typeof klantPm === 'string' ? klantPm : klantPm.id }
  const lijst = await stripe.paymentMethods.list({ customer: session.customer, limit: 1 })
  return { sub, pm: lijst.data[0]?.id ?? null }
}

async function upsell(request, env) {
  const body = await request.json().catch(() => null)
  // Mollie: start-id van de bedankpagina. De Edge Function rekent af op de machtiging van de proef.
  const startId = typeof body?.start === 'string' ? body.start : ''
  if (UUID.test(startId) && mollieKlaar(env)) {
    if (body?.direct_start !== true) return json({ error: 'Niet beschikbaar' }, 400)
    try {
      // terug_url: lukt het niet zonder de klant (kaart wil 3D Secure), dan een Mollie-betaalpagina
      // die na betalen terugkomt op de bedankpagina (vs=1: geen tweede checkout_success).
      const origin = new URL(request.url).origin
      const r = await mollieFunctie(env, 'upsell', { start: startId, direct_start: true, terug_url: body?.app === true ? `${origin}/app-terug?provider=mollie` : `${origin}/checkout/success?provider=mollie&vs=1` })
      return json({ ok: true, alGekocht: r.alGekocht === true })
    } catch (error) {
      console.error('[upsell] mollie:', error.message)
      const status = error.status === 410 ? 410 : 402
      const betaalpagina = typeof error.data?.betaalpagina === 'string' && error.data.betaalpagina.startsWith('https://') ? error.data.betaalpagina : null
      return json({ error: status === 410 ? 'Deze aanbieding is verlopen' : 'Betaling niet gelukt', betaalpagina }, status)
    }
  }
  const sessionId = typeof body?.session_id === 'string' ? body.session_id : ''
  const stripe = getStripe(env)
  const priceId = env.STRIPE_PRICE_ID_UPSELL
  if (!stripe || !priceId || !sessionId.startsWith('cs_')) {
    return json({ error: 'Niet beschikbaar' }, 400)
  }

  // Knop "start direct" met de regel over het herroepingsrecht (Roel 29-10)
  if (body?.direct_start !== true) return json({ error: 'Niet beschikbaar' }, 400)

  const session = await stripe.checkout.sessions.retrieve(sessionId)
  // Alleen direct na een geslaagde aankoop, en alleen voor deze klant
  const teOud = Date.now() / 1000 - session.created > UPSELL_MAX_LEEFTIJD_S
  if (session.status !== 'complete' || !session.customer || teOud) {
    return json({ error: 'Deze aanbieding is verlopen' }, 410)
  }
  const customer = typeof session.customer === 'string' ? session.customer : session.customer.id

  const { sub, pm } = await betaalmethodeVanSessie(stripe, { ...session, customer })
  if (sub?.metadata?.upsell_gekocht) return json({ ok: true, alGekocht: true })
  if (!pm) return json({ error: 'Geen betaalmethode gevonden' }, 402)

  const price = await stripe.prices.retrieve(priceId, { expand: ['product'] })
  const metadata = {
    plan: 'upsell',
    checkout_sessie: sessionId,
    hoofd_abonnement: sub?.id ?? '',
    direct_start: 'true',
    direct_start_at: new Date().toISOString(),
  }
  // Zelfde sessie = zelfde sleutel: dubbel tikken rekent nooit twee keer af
  const idempotencyKey = `upsell-${sessionId}`
  let gekocht

  if (price.type === 'recurring') {
    const upsellSub = await stripe.subscriptions.create(
      {
        customer,
        items: [{ price: priceId }],
        default_payment_method: pm,
        off_session: true,
        payment_behavior: 'allow_incomplete',
        metadata,
      },
      { idempotencyKey },
    )
    // SEPA (iDEAL) wordt pas na een paar dagen bevestigd: dan is "incomplete" normaal
    const methode = await stripe.paymentMethods.retrieve(pm)
    const gelukt = upsellSub.status === 'active' || (upsellSub.status === 'incomplete' && methode.type === 'sepa_debit')
    if (!gelukt) {
      await stripe.subscriptions.cancel(upsellSub.id).catch(() => {})
      return json({ error: 'Betaling niet gelukt' }, 402)
    }
    gekocht = upsellSub.id
  } else {
    const productNaam = typeof price.product === 'object' ? price.product.name : 'Gymlads upsell'
    const betaling = await stripe.paymentIntents
      .create(
        {
          amount: price.unit_amount,
          currency: price.currency,
          customer,
          payment_method: pm,
          off_session: true,
          confirm: true,
          description: productNaam,
          metadata,
        },
        { idempotencyKey },
      )
      .catch((error) => ({ status: 'mislukt', error }))
    if (betaling.status !== 'succeeded' && betaling.status !== 'processing') {
      console.error('[upsell] betaling:', betaling.error?.message ?? betaling.status)
      return json({ error: 'Betaling niet gelukt' }, 402)
    }
    gekocht = betaling.id
  }

  if (sub) {
    await stripe.subscriptions
      .update(sub.id, { metadata: { upsell_gekocht: gekocht } })
      .catch((error) => console.error('[upsell] markeren:', error))
  }
  return json({ ok: true })
}

async function stripeWebhook(request, env) {
  const signature = request.headers.get('stripe-signature')
  if (!signature) return json({ error: 'Missing stripe-signature header' }, 400)

  const stripe = getStripe(env)
  if (!stripe || !env.STRIPE_WEBHOOK_SECRET) {
    return json({ error: 'Stripe webhook is not configured' }, 400)
  }

  const rawBody = await request.text()
  let event
  try {
    event = await stripe.webhooks.constructEventAsync(
      rawBody,
      signature,
      env.STRIPE_WEBHOOK_SECRET,
      undefined,
      Stripe.createSubtleCryptoProvider(),
    )
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Invalid signature' }, 400)
  }

  if (event.type !== 'checkout.session.completed' || event.data.object.mode !== 'subscription') {
    return json({ received: true, handled: false, type: event.type })
  }

  const session = event.data.object
  const metadata = session.metadata ?? {}

  // Tijdens het testen ontvangt dit endpoint ook de checkouts van de oude
  // webfunnel en de app. Met ALLEEN_EIGEN_CHECKOUTS=true sturen we alleen
  // checkouts door die deze Cloudflare-versie zelf heeft gemaakt.
  if (env.ALLEEN_EIGEN_CHECKOUTS === 'true' && metadata.funnel_host !== FUNNEL_HOST) {
    return json({ received: true, handled: false, reason: 'not created by this funnel' })
  }
  const email = session.customer_details?.email ?? session.customer_email ?? metadata.email ?? ''
  if (!email) return json({ error: 'Checkout session completed without customer email' }, 400)

  const payload = buildN8nPayloadFromMetadata(metadata, {
    email,
    phone: session.customer_details?.phone ?? metadata.phone ?? null,
    subscribedInt: 1,
    stripeCustomerId: typeof session.customer === 'string' ? session.customer : session.customer?.id ?? null,
    stripeSubscriptionId:
      typeof session.subscription === 'string' ? session.subscription : session.subscription?.id ?? null,
    stripeSessionId: session.id,
  })
  try {
    await forwardToN8n(env, payload)
  } catch (error) {
    // 500 zodat Stripe het later opnieuw probeert
    console.error('[stripe] Forward to n8n failed:', error)
    return json({ error: 'Forward to n8n failed' }, 500)
  }
  // Doelgroep ook op de klant in Stripe (na n8n, een fout hier telt niet)
  try {
    const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id
    if (subId) await herkomstNaarKlant(stripe, await stripe.subscriptions.retrieve(subId))
  } catch (error) {
    console.error('[herkomst] klant:', error)
  }
  return json({ received: true, handled: true, type: event.type, submissionId: payload.submissionId })
}

function health(env) {
  return json({
    status: 'ok',
    n8nConfigured: Boolean(env.N8N_WEBHOOK_URL),
    stripeConfigured: Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_ID),
    maandConfigured: Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_ID_MAAND),
    proefPrijsConfigured: Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_ID_PROEF),
    proefPrijsGebruikt: proefPrijsCache ? proefPrijsCache.ok : null,
    octanistConfigured: Boolean(octanistSleutel(env)),
    octanistStripeConfigured: Boolean(octanistSleutel(env) && octanistWebhookGeheim(env)),
    upsellConfigured: Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_ID_UPSELL),
    // Staat de oude kortingsbon nog in Cloudflare? Wordt niet meer gebruikt; mag weg.
    oudeCouponIngesteld: Boolean(env.STRIPE_COUPON_ID),
    stripeWebhookConfigured: Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET),
    mollieConfigured: mollieKlaar(env),
    mollieAandeel: mollieKlaar(env) ? mollieAandeel(env) : 0,
    mollieAandeelApp: mollieKlaar(env) ? mollieAandeelApp(env) : 0,
    // Eigen creatorprogramma (link + code + korting): alleen aan met CREATORS_AAN=ja
    creatorsAan: creatorsStand(env),
  })
}

// Foute mailadressen voorkomen (opdracht v1, Roel 29-12-2026): heeft het domein een mailserver?
// MX-record, met A/AAAA als terugval. Antwoord { bestaat: true | false | null }; null = weten we niet
// (storing of te traag), dan laat de website de klant gewoon door. Via DNS-over-HTTPS (Cloudflare,
// Google als terugval), uitkomst 6 uur in de cache per locatie. Er gaat alleen het domein heen.
const DOMEIN = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const DOH = ['https://cloudflare-dns.com/dns-query', 'https://dns.google/resolve']

async function dnsVraag(domein, type) {
  for (const basis of DOH) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 1200)
    try {
      const r = await fetch(`${basis}?name=${encodeURIComponent(domein)}&type=${type}`, {
        headers: { accept: 'application/dns-json' },
        signal: ctrl.signal,
      })
      if (!r.ok) continue
      const data = await r.json()
      if (typeof data?.Status === 'number') return data
    } catch {
      // volgende proberen
    } finally {
      clearTimeout(timer)
    }
  }
  return null
}

export async function domeinHeeftMail(domein, vraag = dnsVraag) {
  const mx = await vraag(domein, 'MX')
  if (!mx) return null
  if (mx.Status === 3) return false // NXDOMAIN: domein bestaat niet
  if (mx.Status !== 0) return null // SERVFAIL e.d.: niet zeker
  const mxs = (mx.Answer ?? []).filter((a) => a.type === 15)
  if (mxs.length > 0) {
    // "Null MX" (RFC 7505): dit domein ontvangt bewust geen mail
    return !mxs.every((a) => /^0\s+\.?$/.test(String(a.data ?? '').trim()))
  }
  // Geen MX: dan mag mail naar het A/AAAA-record
  for (const type of ['A', 'AAAA']) {
    const r = await vraag(domein, type)
    if (!r) return null
    if (r.Status === 0 && (r.Answer ?? []).some((a) => a.type === 1 || a.type === 28)) return true
  }
  return false
}

async function mailDomein(request) {
  const d = String(new URL(request.url).searchParams.get('d') ?? '').trim().toLowerCase().replace(/\.+$/, '')
  if (!DOMEIN.test(d)) return json({ bestaat: false })
  const cache = typeof caches !== 'undefined' ? caches.default : null
  const sleutel = `https://mail-domein.intern/${encodeURIComponent(d)}`
  try {
    const oud = cache ? await cache.match(sleutel) : null
    if (oud) return json({ bestaat: (await oud.text()) === '1' })
  } catch {
    // cache is alleen een versneller
  }
  const bestaat = await domeinHeeftMail(d)
  if (bestaat !== null && cache) {
    try {
      await cache.put(sleutel, new Response(bestaat ? '1' : '0', { headers: { 'cache-control': 'max-age=21600' } }))
    } catch {
      // geen cache, geen probleem
    }
  }
  return json({ bestaat })
}

// Bedankpagina: "Klopt dit niet? Wijzig" (opdracht mailadres-controle v1, deel 3). Alleen Mollie:
// het start-id uit de terug-URL bewijst dat dit de koper is. De Edge Function mollie zet het adres
// om in Supabase en bij Mollie en stuurt de welkomstmail opnieuw (alleen binnen 24 uur en zolang
// er met het oude adres nog niet is ingelogd).
const MAILADRES_FOUT = {
  ongeldig: 'Vul een geldig e-mailadres in, bijvoorbeeld naam@gmail.com.',
  al_ingelogd: 'Je bent met dit adres al ingelogd in de app, dus het werkt. Wil je toch een ander adres? Mail ons op info@gymlads.nl.',
  nieuw_bestaat: 'Met dit e-mailadres bestaat al een account. Mail ons op info@gymlads.nl, dan helpen we je.',
  nog_bezig: 'We zetten je account nog klaar. Probeer het over een minuutje nog eens.',
  niet_mogelijk: 'Wijzigen lukt hier niet meer. Mail ons op info@gymlads.nl, dan passen we het aan.',
}

async function mailadresWijzigen(request, env) {
  const body = await request.json().catch(() => null)
  const startId = String(body?.start ?? '')
  const email = geldigEmail(body?.email)
  if (!UUID.test(startId) || !mollieKlaar(env)) return json({ ok: false, fout: MAILADRES_FOUT.niet_mogelijk }, 400)
  if (!email) return json({ ok: false, fout: MAILADRES_FOUT.ongeldig }, 400)
  // Zelfde check als op het mailveld: bestaat het domein niet zeker, dan niet opslaan
  if ((await domeinHeeftMail(email.slice(email.lastIndexOf('@') + 1))) === false) {
    return json({ ok: false, fout: 'Dit mailadres lijkt niet te bestaan. Controleer het even.' }, 400)
  }
  try {
    await mollieFunctie(env, 'mailadres', { start: startId, email })
    return json({ ok: true, email })
  } catch (error) {
    const code = error?.data?.fout
    if (error?.status === 409 && MAILADRES_FOUT[code]) return json({ ok: false, fout: MAILADRES_FOUT[code] }, 409)
    console.error('[mailadres]', error?.message)
    return json({ ok: false, fout: 'Opslaan lukt nu even niet. Probeer het nog een keer.' }, 502)
  }
}

export async function onRequest({ request, env, waitUntil }) {
  const opAchtergrond = typeof waitUntil === 'function' ? waitUntil : (promise) => promise
  const { pathname } = new URL(request.url)
  const route = `${request.method} ${pathname.replace(/\/$/, '')}`

  try {
    switch (route) {
      case 'GET /api/health':
        return health(env)
      case 'GET /api/betaalprovider':
        return betaalProvider(request, env)
      case 'POST /api/app-betaalprovider':
        return await appBetaalprovider(request, env)
      case 'POST /api/app-betalen':
        return await appBetalen(request, env)
      case 'POST /api/create-checkout-session':
        return await createCheckoutSession(request, env, opAchtergrond)
      case 'GET /api/train-samen':
        return await trainSamenCheck(request)
      case 'GET /api/creator':
        return await creatorCheck(request, env)
      case 'POST /api/creator':
        return await creatorOpslaan(request, env)
      case 'POST /api/meet':
        return await meet(request, opAchtergrond)
      case 'POST /api/herkomst':
        return await herkomstOpslaan(request)
      case 'POST /api/lead':
        return await lead(request, opAchtergrond)
      case 'POST /api/mailadres':
        return await mailadresWijzigen(request, env)
      case 'GET /api/mail-domein':
        return await mailDomein(request)
      case 'POST /api/al-lid':
        return await alLidCheck(request, env)
      case 'GET /api/checkout-redeem':
        return await checkoutRedeem(request, env, waitUntil)
      case 'POST /api/upsell':
        return await upsell(request, env)
      case 'POST /api/octanist-stripe':
        return await octanistStripe(request, env)
      case 'POST /api/stripe-webhook':
        return await stripeWebhook(request, env)
      default:
        // De demo-checkout van de Express-versie zit hier bewust niet in: die
        // stuurt zonder betaling een abonnee naar n8n.
        return json({ error: 'Not found' }, 404)
    }
  } catch (error) {
    console.error('[api] Failed:', route, error)
    return json({ error: error instanceof Error ? error.message : 'Internal server error' }, 502)
  }
}
