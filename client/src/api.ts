import type { OnboardingData } from './types'
import { sportschoolAntwoorden, toStripeMetadata } from './types'
import { webDoel } from './onboarding/doel'
import { meetKoppeling } from './analytics/meten'
import { octanistSessie } from './analytics/octanist'
import { huidigeRef } from './trainSamen'
import { creatorAfgewezen, creatorVoorCheckout } from './creator'

export type BetaalProvider = 'stripe' | 'mollie'

/**
 * Testlink-keuze ?betaal=mollie of ?betaal=stripe (alleen samen met ?test=1, de server
 * controleert dat). Blijft bewaard tot ?betaal=auto.
 */
export function betaalWens(): BetaalProvider | undefined {
  try {
    const uitLink = new URLSearchParams(window.location.search).get('betaal')
    if (uitLink === 'auto') localStorage.removeItem('gl_betaal')
    else if (uitLink === 'mollie' || uitLink === 'stripe') localStorage.setItem('gl_betaal', uitLink)
    const w = localStorage.getItem('gl_betaal')
    return w === 'mollie' || w === 'stripe' ? w : undefined
  } catch {
    return undefined
  }
}

/** Via welke betaalpartij gaat deze bezoeker (vast per funnel-sessie)? Bij twijfel: Stripe. */
export async function haalBetaalProvider(): Promise<BetaalProvider> {
  try {
    const m = meetKoppeling()
    const q = new URLSearchParams()
    if (m?.sessie) q.set('sessie', m.sessie)
    if (m?.test) q.set('test', '1')
    const wens = betaalWens()
    if (wens) q.set('betaal', wens)
    const response = await fetch(`/api/betaalprovider?${q}`)
    const result = (await response.json()) as { provider?: string }
    return result.provider === 'mollie' ? 'mollie' : 'stripe'
  } catch {
    return 'stripe'
  }
}

export interface CheckoutResponse {
  url?: string
  demo?: boolean
  submissionId?: string
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const text = await response.text()
  if (!text) {
    throw new Error(
      response.ok
        ? 'Server returned an empty response. Is the API running on port 3001?'
        : `Request failed (${response.status}). The server returned an empty response.`,
    )
  }

  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error('Server returned an invalid response. Please try again.')
  }
}

export async function createCheckoutSession(
  data: OnboardingData,
  email?: string,
  plan: 'jaar' | 'kwartaal' | 'maand' = 'jaar',
): Promise<CheckoutResponse> {
  const body = JSON.stringify({
    metadata: toStripeMetadata(data),
    // Kleine sportschool + toestellen: apart, op het abonnement (zie types.ts)
    sportschool: sportschoolAntwoorden(data),
    // Doel (12 nov): de server bewaart het in Supabase, de app neemt het over
    doel: webDoel(data) ?? undefined,
    // Jaar (met proef) of maand (zonder proef); de server kiest de Stripe-prijs
    plan,
    // Alleen voor customer_email in Stripe (vooraf ingevuld), niet in de metadata
    email: email || undefined,
    clientOrigin: window.location.origin,
    meting: meetKoppeling(),
    octanist: octanistSessie(),
    // Train samen: code uit de persoonlijke link (de server controleert hem)
    ts_code: huidigeRef() ?? undefined,
    // Eigen creatorprogramma: link of ingetypte code (de server controleert hem; staat het uit, dan gebeurt er niets)
    creator: creatorVoorCheckout(),
    // Testlink: betaalpartij afdwingen (server negeert dit zonder ?test=1)
    betaal: betaalWens(),
  })
  const maxAttempts = 2

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const response = await fetch('/api/create-checkout-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    })

    const text = await response.text()

    if (!text && attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, 500))
      continue
    }

    if (!text) {
      throw new Error(
        response.ok
          ? 'Server returned an empty response. Is the API running on port 3001?'
          : `Request failed (${response.status}). The server returned an empty response.`,
      )
    }

    let result: CheckoutResponse & { error?: string }
    try {
      result = JSON.parse(text) as CheckoutResponse & { error?: string }
    } catch {
      throw new Error('Server returned an invalid response. Please try again.')
    }

    if (!response.ok) {
      const fout = new Error(result.error ?? `Checkout failed (${response.status})`) as Error & { veld?: string }
      // Fout bij het e-mailveld (Mollie, bv. al lid): de paywall toont de tekst onder het veld
      fout.veld = (result as { veld?: string }).veld
      // Creatorkorting afgewezen voor dit e-mailadres: de volgende tik gaat zonder korting
      if (fout.veld === 'creator') creatorAfgewezen()
      throw fout
    }

    return result
  }

  throw new Error('Checkout failed. Please try again.')
}

export interface CheckoutRedeemResponse {
  redeemUrl: string
  qrDataUrl: string
  email: string | null
  demo: boolean
  /** Staat er een upsell klaar in Stripe (STRIPE_PRICE_ID_UPSELL)? */
  upsell?: boolean
  /** Alleen bij Mollie: open / betaald / mislukt / verlopen / geannuleerd */
  status?: string
  provider?: BetaalProvider
}

/** Upsell met één klik: rekent af met de betaalmethode van de net gestarte proef. */
export async function koopUpsell(sessionId: string, mollieStart?: string | null): Promise<void | 'doorgestuurd'> {
  const response = await fetch('/api/upsell', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // De knop zegt "start direct" en de regel eronder noemt het herroepingsrecht
    body: JSON.stringify(mollieStart ? { start: mollieStart, direct_start: true } : { session_id: sessionId, direct_start: true }),
  })
  const result = await parseJsonResponse<{ ok?: boolean; error?: string; betaalpagina?: string | null }>(response)
  // Kaart/Apple Pay wil soms 3D Secure: dan de Mollie-betaalpagina voor de €4,99 openen (16 dec 2026).
  if (!response.ok && typeof result.betaalpagina === 'string' && result.betaalpagina.startsWith('https://')) {
    window.location.href = result.betaalpagina
    return 'doorgestuurd'
  }
  if (!response.ok || !result.ok) throw new Error(result.error ?? 'Betaling niet gelukt')
}

export async function fetchCheckoutRedeem(
  sessionId: string | null,
  mollieStart?: string | null,
): Promise<CheckoutRedeemResponse> {
  const query = mollieStart
    ? `?start=${encodeURIComponent(mollieStart)}`
    : sessionId
      ? `?session_id=${encodeURIComponent(sessionId)}`
      : ''
  const response = await fetch(`/api/checkout-redeem${query}`)
  const result = await parseJsonResponse<CheckoutRedeemResponse & { error?: string }>(response)

  if (!response.ok) {
    throw new Error(result.error ?? `Redeem lookup failed (${response.status})`)
  }

  return result
}

export async function confirmDemoCheckout(
  email: string,
  metadata: Record<string, string>,
): Promise<{ success: boolean; submissionId: string }> {
  const response = await fetch('/api/confirm-demo-checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, metadata }),
  })

  const result = await parseJsonResponse<{
    success?: boolean
    submissionId?: string
    error?: string
  }>(response)

  if (!response.ok) {
    throw new Error(result.error ?? `Demo checkout failed (${response.status})`)
  }

  return { success: true, submissionId: result.submissionId ?? '' }
}

/**
 * E-mailadres + antwoorden bewaren als lead (ook als iemand daarna geen proef
 * start). Fire-and-forget: een fout merkt de bezoeker niet.
 */
export function saveLead(data: OnboardingData, email: string, herinneringen: boolean) {
  try {
    void fetch('/api/lead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        herinneringen,
        antwoorden: { ...toStripeMetadata(data), ...sportschoolAntwoorden(data) },
        meting: meetKoppeling(),
      }),
      keepalive: true,
    }).catch(() => undefined)
  } catch {
    // stil
  }
}

/** Heeft dit e-mailadres al een Gymlads-abonnement? Bij twijfel (fout, traag) false: nooit iemand tegenhouden. */
export async function heeftAlAbonnement(email: string): Promise<boolean> {
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 4000)
    const response = await fetch('/api/al-lid', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
      signal: ctrl.signal,
    })
    clearTimeout(timer)
    if (!response.ok) return false
    const data = (await response.json().catch(() => null)) as { alLid?: boolean } | null
    return data?.alLid === true
  } catch {
    return false
  }
}

/** Bedankpagina: mailadres van deze betaling wijzigen (opdracht mailadres-controle v1, 29-12-2026). */
export async function wijzigMailadres(start: string, email: string): Promise<{ ok: true; email: string } | { ok: false; fout: string }> {
  try {
    const response = await fetch('/api/mailadres', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ start, email }),
    })
    const data = (await response.json().catch(() => null)) as { ok?: boolean; email?: string; fout?: string } | null
    if (response.ok && data?.ok) return { ok: true, email: data.email ?? email }
    return { ok: false, fout: data?.fout ?? 'Opslaan lukt nu even niet. Probeer het nog een keer.' }
  } catch {
    return { ok: false, fout: 'Geen verbinding. Probeer het nog een keer.' }
  }
}
