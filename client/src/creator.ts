// Eigen creatorprogramma (opdracht v1, Roel 22-12-2026). Een volger komt binnen via
// gymlads.nl/c/<naam> (doorgestuurd naar /?cr=CODE) of typt de code op de paywall.
// We onthouden de link op dezelfde drie plekken als de doelgroepcode (?dg=): localStorage,
// sessionStorage en een first-party cookie die de server zet (POST /api/creator). Een nieuwe
// creatorlink overschrijft de oude. Hoe lang een link telt (30 dagen) bepaalt de server.
//
// De server beslist alles: staat het programma uit (CREATORS_AAN), dan antwoordt /api/creator
// { aan: false } en toont de paywall niets. De korting zelf zet de Edge Function mollie.
//
// Alles in try/catch: de funnel merkt hier nooit iets van.
import { useEffect, useSyncExternalStore } from 'react'
import { meetKoppeling } from './analytics/meten'

const SLEUTEL = 'gymlads.cr_link'
const SLEUTEL_CODE = 'gymlads.cr_code'
const BEWAAR_MS = 90 * 24 * 3600 * 1000
const CODE = /^[A-Z0-9]{3,20}$/

export interface Creator {
  code: string
  naam: string | null
  kortingProcent: number
  via: 'link' | 'code'
  /** Tijdstip van de laatste klik op de link (alleen via link). */
  op: number | null
}

interface Stand {
  /** null = nog niet bekend (of de server antwoordde niet): niets tonen. */
  aan: boolean | null
  creator: Creator | null
}

function schoneCode(waarde: unknown): string | null {
  const code = typeof waarde === 'string' ? waarde.trim().toUpperCase() : ''
  return CODE.test(code) ? code : null
}

function leesLink(opslag: Storage): { code: string; op: number } | null {
  try {
    const ruw = opslag.getItem(SLEUTEL)
    if (!ruw) return null
    const { code, op } = JSON.parse(ruw) as { code?: string; op?: number }
    const schoon = schoneCode(code)
    if (!schoon || typeof op !== 'number' || Date.now() - op > BEWAAR_MS) return null
    return { code: schoon, op }
  } catch {
    return null
  }
}

/** Laatste creatorlink in deze browser (null = geen; de cookie kent de server zelf). */
export function huidigeCreatorLink(): { code: string; op: number } | null {
  try {
    return leesLink(localStorage) ?? leesLink(sessionStorage)
  } catch {
    return null
  }
}

/** ?cr=CODE uit de link bewaren (aanroepen bij het laden van de pagina). */
export function bewaarCreatorUitUrl() {
  try {
    const code = schoneCode(new URLSearchParams(window.location.search).get('cr'))
    if (!code) return
    const tekst = JSON.stringify({ code, op: Date.now() })
    try {
      localStorage.setItem(SLEUTEL, tekst)
    } catch {
      // geen localStorage: dan alleen sessie en cookie
    }
    try {
      sessionStorage.setItem(SLEUTEL, tekst)
      // Een nieuwe link vervangt een eerder ingetypte code niet: die wint tot het tabblad sluit
    } catch {
      // geen sessionStorage
    }
    void fetch('/api/creator', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
      keepalive: true,
    }).catch(() => {})
  } catch {
    // geen opslag: dan alleen zonder korting
  }
}

// ---------- gedeelde stand (boven- en onderblok van de paywall + de checkout) ----------

let stand: Stand = { aan: null, creator: null }
let opgehaald = false
const luisteraars = new Set<() => void>()

function zet(nieuw: Stand) {
  stand = nieuw
  luisteraars.forEach((l) => l())
}

function ingetypteCode(): string | null {
  try {
    return schoneCode(sessionStorage.getItem(SLEUTEL_CODE))
  } catch {
    return null
  }
}

interface Antwoord {
  aan?: boolean
  geldig?: boolean
  code?: string
  naam?: string | null
  korting_procent?: number | null
  via?: string
  op?: number | null
}

async function vraag(params: Record<string, string>): Promise<Antwoord | null> {
  try {
    // Testlink (?test=1): meesturen, want de server kan het programma alleen voor testlinks aan hebben staan
    const q = new URLSearchParams(params)
    if (meetKoppeling()?.test) q.set('test', '1')
    const r = await fetch(`/api/creator?${q}`)
    return r.ok ? ((await r.json()) as Antwoord) : null
  } catch {
    return null
  }
}

function alsCreator(a: Antwoord | null): Creator | null {
  const pct = Number(a?.korting_procent)
  const code = schoneCode(a?.code)
  if (!a?.geldig || !code || !(pct > 0 && pct < 100)) return null
  return {
    code,
    naam: typeof a.naam === 'string' && a.naam.trim() ? a.naam.trim().slice(0, 60) : null,
    kortingProcent: pct,
    via: a.via === 'code' ? 'code' : 'link',
    op: typeof a.op === 'number' ? a.op : null,
  }
}

/** Eén keer per paginabezoek: staat het programma aan en hoort er een creator bij deze bezoeker? */
async function haalOp() {
  if (opgehaald) return
  opgehaald = true
  // Een eerder ingetypte code wint van de link
  const getypt = ingetypteCode()
  if (getypt) {
    const a = await vraag({ code: getypt, via: 'code' })
    if (a?.aan && alsCreator(a)) return zet({ aan: true, creator: alsCreator(a) })
  }
  const link = huidigeCreatorLink()
  const a = await vraag(link ? { code: link.code, op: String(link.op) } : {})
  if (!a) return zet({ aan: null, creator: null })
  zet({ aan: a.aan === true, creator: a.aan === true ? alsCreator(a) : null })
}

/**
 * Stand voor de paywall. `aan` is alleen true als de server dat zegt; `creator` is de geldige
 * creator van deze bezoeker (ingetypte code wint van de link), of null.
 */
export function useCreator(actief: boolean): Stand {
  const s = useSyncExternalStore(
    (l) => {
      luisteraars.add(l)
      return () => luisteraars.delete(l)
    },
    () => stand,
  )
  useEffect(() => {
    if (actief) void haalOp()
  }, [actief])
  return actief ? s : { aan: false, creator: null }
}

/** Code van het invulveld toepassen. Geeft false bij een onbekende code. */
export async function pasCreatorCodeToe(invoer: string): Promise<boolean> {
  const code = schoneCode(invoer)
  if (!code) return false
  const a = await vraag({ code, via: 'code' })
  const creator = a?.aan ? alsCreator(a) : null
  if (!creator) return false
  try {
    sessionStorage.setItem(SLEUTEL_CODE, creator.code)
  } catch {
    // geen opslag: de code geldt dan tot de pagina herlaadt
  }
  zet({ aan: true, creator })
  return true
}

/** Ingetypte code weer weghalen: terug naar de link (als die er is) of naar geen korting. */
export async function verwijderCreatorCode() {
  try {
    sessionStorage.removeItem(SLEUTEL_CODE)
  } catch {
    // niets te wissen
  }
  opgehaald = false
  await haalOp()
}

/** De server wees de korting af voor dit e-mailadres: verder zonder creator (tot de pagina herlaadt). */
export function creatorAfgewezen() {
  try {
    sessionStorage.removeItem(SLEUTEL_CODE)
  } catch {
    // niets te wissen
  }
  geweigerd = true
  zet({ aan: stand.aan, creator: null })
}
let geweigerd = false

/** Wat er meegaat naar de checkout (undefined = niets; de server kijkt dan zelf nog naar de cookie). */
export function creatorVoorCheckout(): { code: string; via: 'link' | 'code'; op?: number } | { geen: true } | undefined {
  if (geweigerd) return { geen: true }
  const c = stand.creator
  if (!c) return undefined
  return c.via === 'code' ? { code: c.code, via: 'code' } : { code: c.code, via: 'link', op: c.op ?? undefined }
}

// ---------- prijzen met korting (zelfde afronding als de Edge Function mollie) ----------

const PLAN_CENT = { jaar: 9999, kwartaal: 3999, maand: 1799 } as const
const MAANDEN = { jaar: 12, kwartaal: 3, maand: 1 } as const
const DAGEN = { jaar: 365, kwartaal: 91.25, maand: 30.4 } as const
const EERSTE = { jaar: 'eerste jaar', kwartaal: 'eerste 3 maanden', maand: 'eerste maand' } as const
const euro = (cent: number) => `€ ${(cent / 100).toFixed(2).replace('.', ',')}`

export function creatorPrijzen(plan: 'jaar' | 'kwartaal' | 'maand', kortingProcent: number) {
  const cent = Math.round((PLAN_CENT[plan] * (100 - kortingProcent)) / 100)
  return {
    cent,
    /** "€ 89,99" */
    prijs: euro(cent),
    /** "€ 99,99" */
    normaal: euro(PLAN_CENT[plan]),
    /** "eerste jaar" */
    periode: EERSTE[plan],
    perMaand: euro(Math.round(cent / MAANDEN[plan])),
    perDag: `${euro(Math.round(cent / DAGEN[plan]))} per dag`,
  }
}
