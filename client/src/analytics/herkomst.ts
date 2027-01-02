// Herkomst per advertentie (opdracht "meten per doelgroep" v4, Roel 11-12-2026).
//
// Een Meta-advertentie opent proef.gymlads.nl met
//   ?utm_campaign={{adset.name}}&utm_content={{ad.name}}&utm_id={{ad.id}}  (optioneel &dg=M3)
// De doelgroepcode is `dg`, anders het eerste deel van de ad set-naam vóór " | "
// ("M3 | wordt niet breder | NL+BE" -> "M3"). Geen code = leeg (dashboard: "geen code").
//
// We bewaren de laatste klik 30 dagen op drie plekken: localStorage, sessionStorage
// en een first-party cookie die de server zet (POST /api/herkomst). Een nieuwe klik
// met andere waarden overschrijft (laatste klik telt). Zo houdt iemand die later in
// een nieuw tabblad of zonder link terugkomt zijn code.
//
// Fire-and-forget: alles in try/catch, de funnel merkt hier nooit iets van.
// Geen persoonsgegevens: alleen advertentienamen en -id's.
//
// Trybe (creators, opdracht 17-12-2026): een advertentie die via Trybe start heeft
// ?trybe=<trybe_id> in de link. Die id bewaren we hier op precies dezelfde manier als
// `dg` (zelfde opslag, 30 dagen, laatste klik telt). Leeg = niet via Trybe.

export interface Herkomst {
  dg?: string
  utm_campaign?: string
  utm_content?: string
  utm_id?: string
  trybe?: string
  op?: number
}

const SLEUTEL = 'gl_herkomst'
export const HERKOMST_COOKIE = 'gl_herkomst'
const GELDIG_MS = 30 * 24 * 3600 * 1000
const CODE = /^[A-Za-z0-9_-]{1,40}$/
const AD_ID = /^[0-9]{1,30}$/
const TRYBE_ID = /^[A-Za-z0-9_-]{1,80}$/

/** Trybe-id uit de link (alleen letters, cijfers, - en _), anders undefined. */
export function trybeId(waarde?: string | null): string | undefined {
  const t = (waarde ?? '').trim()
  return t && TRYBE_ID.test(t) ? t : undefined
}

/** Doelgroepcode uit `dg` of anders uit de ad set-naam (eerste deel vóór "|"). */
export function doelgroepCode(dg?: string | null, utmCampaign?: string | null): string | undefined {
  const uitDg = (dg ?? '').trim()
  if (uitDg && CODE.test(uitDg)) return uitDg
  const eerste = (utmCampaign ?? '').split('|')[0]?.trim() ?? ''
  return eerste && CODE.test(eerste) ? eerste : undefined
}

function schoon(h: Herkomst): Herkomst {
  const uit: Herkomst = {}
  const tekst = (w: unknown, max: number) => (typeof w === 'string' && w.trim() ? w.trim().slice(0, max) : undefined)
  const dg = doelgroepCode(tekst(h.dg, 40), tekst(h.utm_campaign, 300))
  if (dg) uit.dg = dg
  const campagne = tekst(h.utm_campaign, 300)
  if (campagne) uit.utm_campaign = campagne
  const content = tekst(h.utm_content, 300)
  if (content) uit.utm_content = content
  const id = tekst(h.utm_id, 30)
  if (id && AD_ID.test(id)) uit.utm_id = id
  const trybe = trybeId(tekst(h.trybe, 80))
  if (trybe) uit.trybe = trybe
  uit.op = typeof h.op === 'number' ? h.op : Date.now()
  return uit
}

function geldig(h: Herkomst | null | undefined): h is Herkomst {
  return Boolean(h && h.op && Date.now() - h.op < GELDIG_MS && (h.dg || h.utm_campaign || h.utm_content || h.utm_id || h.trybe))
}

function leesJson(ruw: string | null): Herkomst | null {
  if (!ruw) return null
  try {
    const h = JSON.parse(ruw) as Herkomst
    return h && typeof h === 'object' ? schoon(h) : null
  } catch {
    return null
  }
}

function uitCookie(): Herkomst | null {
  try {
    const deel = document.cookie.split('; ').find((c) => c.startsWith(`${HERKOMST_COOKIE}=`))
    return deel ? leesJson(decodeURIComponent(deel.slice(HERKOMST_COOKIE.length + 1))) : null
  } catch {
    return null
  }
}

function bewaar(h: Herkomst) {
  const tekst = JSON.stringify(h)
  try {
    localStorage.setItem(SLEUTEL, tekst)
  } catch {
    // geen opslag
  }
  try {
    sessionStorage.setItem(SLEUTEL, tekst)
  } catch {
    // geen opslag
  }
  try {
    // Server zet de cookie (first-party, 30 dagen); antwoord interesseert ons niet
    void fetch('/api/herkomst', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: tekst,
      credentials: 'same-origin',
      keepalive: true,
    }).catch(() => undefined)
  } catch {
    // stil
  }
}

function wis() {
  try {
    localStorage.removeItem(SLEUTEL)
  } catch {
    // geen opslag
  }
  try {
    sessionStorage.removeItem(SLEUTEL)
  } catch {
    // geen opslag
  }
  try {
    void fetch('/api/herkomst', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wissen: true }),
      credentials: 'same-origin',
      keepalive: true,
    }).catch(() => undefined)
  } catch {
    // stil
  }
}

/**
 * Bij het laden van de pagina: staat er advertentie-info in de link, dan is dat
 * de nieuwe "laatste klik". Een Meta-klik zonder advertentie-info (alleen fbclid)
 * wist de vorige code. Een bezoek zonder link verandert niets.
 */
export function bewaarHerkomstUitUrl() {
  try {
    const p = new URLSearchParams(window.location.search)
    const ruw: Herkomst = {
      dg: p.get('dg') ?? undefined,
      utm_campaign: p.get('utm_campaign') ?? undefined,
      utm_content: p.get('utm_content') ?? undefined,
      utm_id: p.get('utm_id') ?? undefined,
      trybe: p.get('trybe') ?? undefined,
    }
    const heeftAdInfo = Boolean(ruw.dg || ruw.utm_campaign || ruw.utm_content || ruw.utm_id || ruw.trybe)
    if (!heeftAdInfo) {
      // Klik vanuit Meta zonder advertentie-info (organisch of een oude ad):
      // ook een nieuwe klik, dus de vorige code vervalt ("geen code").
      if (p.get('fbclid')) wis()
      return
    }
    // Nieuwe klik: alles van de vorige klik vervalt (ook velden die nu ontbreken)
    bewaar(schoon({ ...ruw, op: Date.now() }))
  } catch {
    // stil
  }
}

/** Laatste advertentieklik (max. 30 dagen oud), of null. */
export function huidigeHerkomst(): Herkomst | null {
  try {
    const kandidaten = [
      leesJson(sessionStorage.getItem(SLEUTEL)),
      leesJson(localStorage.getItem(SLEUTEL)),
      uitCookie(),
    ].filter(geldig)
    if (!kandidaten.length) return null
    // De nieuwste wint (een cookie kan nieuwer zijn dan localStorage in een ander tabblad)
    return kandidaten.sort((a, b) => (b.op ?? 0) - (a.op ?? 0))[0]
  } catch {
    return null
  }
}
