import type { OnboardingData } from '../types'
import { browserSoort } from './browser'
import { doelgroepCode, huidigeHerkomst } from './herkomst'

// Eigen meting voor de trechter op gymlads.nl/trechter (zie docs/meten.md).
//
// - Anoniem: een willekeurige sessie-id per tabblad (sessionStorage, geen
//   cookie). Geen naam, e-mail, telefoon, lengte of gewicht; de leeftijd
//   wordt in Supabase meteen een leeftijdsgroep.
// - Fire-and-forget: alles zit in try/catch en wacht nergens op. Een mislukte
//   meting merkt de bezoeker niet.

export type MeetStap =
  | 'goal' | 'gender' | 'age' | 'stats' | 'info-personalization' | 'info-consistency'
  | 'challenge' | 'experience' | 'info-experience' | 'info-goals' | 'info-schedule'
  | 'frequency' | 'duration' | 'muscle-focus' | 'location' | 'training-days'
  | 'gym-days' | 'home-days' | 'activity' | 'equipment' | 'gym-equipment' | 'info-feedback'
  | 'plan-ready' | 'email' | 'doelscherm' | 'doelscherm-knop' | 'paywall' | 'betaalknop' | 'betaald'
  | 'doel-kiezen' | 'doel-oefening' | 'doel-getal' | 'doel-getal-onbekend'
  | 'laadscherm' | 'laadscherm-klaar'

const SESSIE_KEY = 'gl_meet_sessie'
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const

interface Sessie {
  id: string
  info: Record<string, string>
}

let geheugen: Sessie | null = null

function maakId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  // Oudere browsers: zelfde vorm (UUID v4)
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

function leesOpgeslagen(): Sessie | null {
  if (geheugen) return geheugen
  try {
    const ruw = sessionStorage.getItem(SESSIE_KEY)
    if (ruw) geheugen = JSON.parse(ruw) as Sessie
  } catch {
    // sessionStorage geblokkeerd: dan alleen in het geheugen
  }
  return geheugen
}

function nieuweSessie(): Sessie {
  const info: Record<string, string> = {}
  try {
    const params = new URLSearchParams(window.location.search)
    for (const key of UTM_KEYS) {
      const waarde = params.get(key)
      if (waarde) info[key] = waarde.slice(0, 300)
    }
    // Advertentie (laatste klik, 30 dagen; zie herkomst.ts). Staat het niet in
    // de link, dan uit de bewaarde klik, zodat een nieuw tabblad de code houdt.
    const herkomst = huidigeHerkomst()
    for (const key of ['utm_campaign', 'utm_content', 'utm_id'] as const) {
      if (!info[key] && herkomst?.[key]) info[key] = herkomst[key]!.slice(0, 300)
    }
    const urlId = params.get('utm_id')
    if (urlId && /^[0-9]{1,30}$/.test(urlId)) info.utm_id = urlId
    const dg = doelgroepCode(params.get('dg'), params.get('utm_campaign')) ?? herkomst?.dg
    if (dg) info.dg = dg
    if (params.get('test') === '1' || (window as { __gymladsTest?: boolean }).__gymladsTest === true) info.test = '1'
    info.host = window.location.hostname
    info.apparaat = window.matchMedia?.('(pointer: coarse)').matches ? 'mobiel' : 'desktop'
    info.browser = browserSoort()
  } catch {
    // niets: de meting is nooit belangrijker dan de funnel
  }
  const sessie = { id: maakId(), info }
  geheugen = sessie
  try {
    sessionStorage.setItem(SESSIE_KEY, JSON.stringify(sessie))
  } catch {
    // zie boven
  }
  return sessie
}

/** Sessie van dit tabblad; maakt er een als die er nog niet is. */
export function meetSessie(): Sessie {
  return leesOpgeslagen() ?? nieuweSessie()
}

function verstuur(body: unknown) {
  try {
    const tekst = JSON.stringify(body)
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const ok = navigator.sendBeacon('/api/meet', new Blob([tekst], { type: 'application/json' }))
      if (ok) return
    }
    void fetch('/api/meet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: tekst,
      keepalive: true,
    }).catch(() => undefined)
  } catch {
    // stil
  }
}

/**
 * Meld dat deze bezoeker een stap ziet. Elke stap telt één keer per sessie
 * (Supabase negeert herhalingen). Met alleenBestaand=true wordt er geen nieuwe
 * sessie gemaakt (bv. op de bedankpagina in een nieuw tabblad).
 */
export function meetStap(
  stap: MeetStap,
  volgnummer?: number,
  data?: Partial<OnboardingData>,
  opties?: { alleenBestaand?: boolean },
) {
  try {
    const sessie = opties?.alleenBestaand ? leesOpgeslagen() : meetSessie()
    if (!sessie) return
    const info: Record<string, string | number> = { ...sessie.info }
    if (data?.geslacht) info.geslacht = data.geslacht
    if (typeof data?.leeftijd === 'number') info.leeftijd = data.leeftijd
    if (data?.ervaring_krachttraining) info.ervaring = data.ervaring_krachttraining
    verstuur({ sessie: sessie.id, stap, volgnummer: volgnummer ?? null, info })
  } catch {
    // stil
  }
}

export interface MeetKoppeling {
  sessie: string
  utm_content?: string
  utm_campaign?: string
  utm_id?: string
  dg?: string
  trybe?: string
  test?: boolean
}

/**
 * Wat er bij de betaalknop mee naar de server gaat (koppeling met Stripe):
 * sessie-id plus de advertentie (doelgroepcode, ad set, ad, ad-ID). De laatste klik wint (ook
 * als dit tabblad eerder via een andere advertentie begon); anders uit de sessie.
 */
export function meetKoppeling(): MeetKoppeling | undefined {
  try {
    const sessie = meetSessie()
    // Eén bron tegelijk, zodat velden van twee verschillende klikken nooit mengen
    const bron = (huidigeHerkomst() as Record<string, unknown> | null) ?? sessie.info
    const uit: MeetKoppeling = { sessie: sessie.id }
    const tekst = (w: unknown) => (typeof w === 'string' && w ? w : undefined)
    const content = tekst(bron.utm_content)
    const campagne = tekst(bron.utm_campaign)
    const id = tekst(bron.utm_id)
    const dg = tekst(bron.dg)
    if (content) uit.utm_content = content
    if (campagne) uit.utm_campaign = campagne
    if (id) uit.utm_id = id
    if (dg) uit.dg = dg
    const trybe = tekst(bron.trybe)
    if (trybe) uit.trybe = trybe
    if (sessie.info.test === '1') uit.test = true
    return uit
  } catch {
    return undefined
  }
}
