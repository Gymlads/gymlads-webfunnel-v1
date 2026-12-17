import { FormEvent, useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { bewaarTelefoon, confirmDemoCheckout, fetchCheckoutRedeem, koopUpsell } from '../api'
import type { OnboardingData } from '../types'
import { toStripeMetadata } from '../types'
import { pushGtmEvent } from '../analytics/gtm'
import { setTracklutionContactInfo, trackTracklutionSubscribe } from '../analytics/tracklution'
import { meetStap } from '../analytics/meten'
import OnboardingLayout from './components/OnboardingLayout'
import NextButton from './components/NextButton'
import StoreDownloadButtons from './components/StoreDownloadButtons'
import { leesAntwoorden, wisAntwoorden } from './bewaren'
import { APP_STORE_URL, GOOGLE_PLAY_URL, UPSELL } from './paywallInhoud'
import GymladsLogo from './components/GymladsLogo'
import './onboarding.css'

const PENDING_CHECKOUT_KEY = 'onboarding_checkout'

// Nieuwe bedankpagina (25-11-2026; app 2.3.1: Inloggen > e-mail > voornaam + wachtwoord). Pas op true
// zetten als de app met inloggen via code (2.3.1) in de App Store EN de Play
// Store staat; de huidige app kent die code nog niet. Op de testlink te zien
// met ?code=1 in de link.
export const BEDANKPAGINA_CODE_LOGIN = true  // aan 28-11-2026: 2.3.1 in beide stores (Roel)

function nieuweBedankpagina(): boolean {
  if (BEDANKPAGINA_CODE_LOGIN) return true
  try {
    return new URLSearchParams(window.location.search).get('code') === '1'
  } catch {
    return false
  }
}

interface PendingCheckout {
  metadata: Record<string, string>
  data?: OnboardingData
}

function readPendingCheckout(): PendingCheckout | null {
  try {
    const raw = sessionStorage.getItem(PENDING_CHECKOUT_KEY)
    if (!raw) return null
    return JSON.parse(raw) as PendingCheckout
  } catch {
    return null
  }
}

type UpsellStand = 'verborgen' | 'aanbod' | 'bezig' | 'gekocht' | 'fout'

/**
 * Upsell met één klik (ontwerp A, Roel 29-10): eigen scherm direct na de start
 * van de proef, alleen als Stripe hem klaar heeft staan. Ja of nee brengt je
 * daarna naar de gewone bedankpagina.
 */
function UpsellScherm({ sessionId, mollieStart, stand, setStand }: { sessionId: string; mollieStart?: string | null; stand: UpsellStand; setStand: (s: UpsellStand) => void }) {
  async function koop() {
    setStand('bezig')
    pushGtmEvent('upsell_klik', { page_path: '/checkout/success' })
    try {
      if ((await koopUpsell(sessionId, mollieStart)) === 'doorgestuurd') return // naar de Mollie-betaalpagina
      setStand('gekocht')
      pushGtmEvent('upsell_gekocht', { page_path: '/checkout/success' })
    } catch {
      setStand('fout')
    }
  }

  return (
    <OnboardingLayout centered checkoutSuccess>
      <div className="checkout-upsell">
        <p className="checkout-upsell__boven">✓ {UPSELL.bovenregel}</p>
        <h1 className="checkout-upsell__kop">{UPSELL.kop}</h1>

        <div className="checkout-upsell__kaart">
          <span className="checkout-upsell__label">{UPSELL.label}</span>
          <div className="checkout-upsell__product">
            <span className="checkout-upsell__icoon" aria-hidden>
              {UPSELL.icoon}
            </span>
            <div>
              <p className="checkout-upsell__titel">{UPSELL.titel}</p>
              <p className="checkout-upsell__ondertitel">{UPSELL.ondertitel}</p>
            </div>
          </div>

          <div className="checkout-upsell__voorbeeld">
            <p className="checkout-upsell__voorbeeld-kop">{UPSELL.voorbeeldKop}</p>
            {UPSELL.voorbeeld.map((maaltijd) => (
              <div key={maaltijd.naam} className="checkout-upsell__maaltijd">
                <span className="checkout-upsell__maaltijd-icoon" aria-hidden>
                  {maaltijd.icoon}
                </span>
                <span className="checkout-upsell__maaltijd-naam">{maaltijd.naam}</span>
                <span className="checkout-upsell__maaltijd-kcal">{maaltijd.kcal} kcal</span>
              </div>
            ))}
          </div>

          <ul className="checkout-upsell__voordelen">
            {UPSELL.voordelen.map((voordeel) => (
              <li key={voordeel}>{voordeel}</li>
            ))}
          </ul>

          <div className="checkout-upsell__prijsregel">
            <p className="checkout-upsell__prijs">
              {UPSELL.prijs} <span>{UPSELL.prijsEenheid}</span>
            </p>
            <p className="checkout-upsell__opzegbaar">{UPSELL.opzegbaar}</p>
          </div>

          <button
            type="button"
            className="onboarding__btn checkout-upsell__knop"
            disabled={stand === 'bezig'}
            onClick={koop}
          >
            {stand === 'bezig' ? 'Even geduld…' : UPSELL.knop}
          </button>
          {stand === 'fout' && (
            <p className="checkout-upsell__fout">Dat lukte niet. Er is niets extra afgeschreven.</p>
          )}
          <p className="checkout-upsell__klein">{UPSELL.kleineTekst}</p>
        </div>

        <button
          type="button"
          className="checkout-upsell__nee"
          onClick={() => {
            pushGtmEvent('upsell_nee', { page_path: '/checkout/success' })
            setStand('verborgen')
          }}
        >
          {UPSELL.nee}
        </button>
      </div>
    </OnboardingLayout>
  )
}

export function CheckoutSuccess() {
  const [email, setEmail] = useState<string | null>(null)
  const [sessionId] = useState(() => new URLSearchParams(window.location.search).get('session_id'))
  const [upsell, setUpsell] = useState<UpsellStand>('verborgen')
  // plan staat in de terug-URL van Stripe (functions/api: success_url)
  const [planUitLink] = useState(() => new URLSearchParams(window.location.search).get('plan'))
  const [viaMollie] = useState(() => new URLSearchParams(window.location.search).get('provider') === 'mollie')
  // Stripe-maand start zonder proef; bij Mollie starten alle plannen met de €1-proef (basisflow 15-12).
  const maand = planUitLink === 'maand' && !viaMollie

  // Mollie: terug met ?provider=mollie&start=<id>. Mollie stuurt ook na een mislukte of
  // afgebroken betaling hierheen, dus eerst de status vragen (zie functions/api checkoutRedeem).
  const [mollieStart] = useState(() => {
    const q = new URLSearchParams(window.location.search)
    return q.get('provider') === 'mollie' ? q.get('start') : null
  })
  const [mollieBevestigd, setMollieBevestigd] = useState(!mollieStart)
  // Terug van de Mollie-betaalpagina voor het voedingsschema (kaart met 3D Secure): de proef
  // was al gemeld, dus geen tweede checkout_success; wel "toegevoegd" tonen.
  const [vsTerug] = useState(() => new URLSearchParams(window.location.search).get('vs') === '1')

  useEffect(() => {
    if (!mollieStart) return
    let poging = 0
    let gestopt = false
    const kijk = () => {
      fetchCheckoutRedeem(null, mollieStart)
        .then((result) => {
          if (gestopt) return
          if (result.status === 'betaald') {
            if (result.email) {
              setEmail(result.email)
              setTracklutionContactInfo(result.email)
            }
            // Voedingsschema met één klik (Mollie, alleen als de Edge Function het aanbiedt)
            if (vsTerug) setUpsell('gekocht')
            else if (result.upsell) setUpsell('aanbod')
            setMollieBevestigd(true)
            return
          }
          // Open = bank nog bezig: even wachten (max. ~20 s), daarna als niet betaald behandelen
          if (result.status === 'open' && poging++ < 10) {
            setTimeout(kijk, 2000)
            return
          }
          // Voedingsschema niet betaald: de proef loopt wel, dus gewoon de bedankpagina.
          if (vsTerug) {
            setMollieBevestigd(true)
            return
          }
          window.location.replace('/checkout/cancelled')
        })
        .catch(() => {
          if (!gestopt && poging++ < 10) setTimeout(kijk, 2000)
        })
    }
    kijk()
    return () => {
      gestopt = true
    }
  }, [mollieStart])

  useEffect(() => {
    if (!mollieBevestigd) return
    sessionStorage.removeItem(PENDING_CHECKOUT_KEY)
    wisAntwoorden()

    const sessionId = new URLSearchParams(window.location.search).get('session_id')
    if (vsTerug) return
    meetStap('betaald', undefined, undefined, { alleenBestaand: true })
    pushGtmEvent('checkout_success', {
      page_path: '/checkout/success',
      stripe_session_id: sessionId ?? undefined,
      plan: planUitLink === 'maand' ? 'month' : planUitLink === 'kwartaal' ? 'quarter' : 'year',
      ...(mollieStart ? { provider: 'mollie' } : {}),
    })

    // E-mailadres uit de Stripe-sessie: tonen in stap 2 en doorgeven aan
    // Tracklution (ContactInfo)
    if (sessionId) {
      fetchCheckoutRedeem(sessionId)
        .then((result) => {
          if (result.email) {
            setEmail(result.email)
            setTracklutionContactInfo(result.email)
          }
          // Na ContactInfo, zodat Tracklution de aankoop aan dit bezoek koppelt
          if (maand && !result.demo) trackTracklutionSubscribe(sessionId)
          if (result.upsell && !result.demo) setUpsell('aanbod')
        })
        .catch(() => {})
    }
  }, [mollieBevestigd])

  if (!mollieBevestigd) {
    return (
      <OnboardingLayout centered checkoutSuccess>
        <div className="bedankt">
          <span className="paywall__spinner" aria-hidden="true" />
          <h1 className="bedankt__titel">Even je betaling controleren…</h1>
        </div>
      </OnboardingLayout>
    )
  }

  if ((sessionId || mollieStart) && (upsell === 'aanbod' || upsell === 'bezig' || upsell === 'fout')) {
    return <UpsellScherm sessionId={sessionId ?? ''} mollieStart={mollieStart} stand={upsell} setStand={setUpsell} />
  }

  if (!nieuweBedankpagina()) {
    // Oude bedankpagina (account aanmaken), tot de app met inloggen via code in beide stores staat
    return (
      <OnboardingLayout centered checkoutSuccess>
        <div className="checkout-success">
          <GymladsLogo className="checkout-success__logo" />
          <span className="checkout-success__vink" aria-hidden="true">
            <Check size={24} strokeWidth={3} />
          </span>
          <h1 className="checkout-success__title">
            {maand ? 'Je abonnement is gestart!' : 'Je proefweek is gestart!'}
          </h1>
          <p className="checkout-success__subtitle">
            Je coach zet je persoonlijke schema voor je klaar. Nog 3 stappen en je doet vandaag je
            eerste workout.
          </p>

          {upsell === 'gekocht' && <p className="checkout-upsell__gelukt">{UPSELL.gelukt}</p>}

          <ol className="checkout-success__steps">
            <li className="checkout-success__step">
              <span className="checkout-success__step-nr">1</span>
              <div className="checkout-success__step-body">
                <p className="checkout-success__step-title">Download de Gymlads-app</p>
                <StoreDownloadButtons />
              </div>
            </li>
            <li className="checkout-success__step">
              <span className="checkout-success__step-nr">2</span>
              <div className="checkout-success__step-body">
                <p className="checkout-success__step-title">Tik op "Nieuw account aanmaken"</p>
                <p className="checkout-success__step-text">
                  Gebruik hetzelfde e-mailadres als bij je aanmelding
                  {email ? (
                    <>
                      : <strong className="checkout-success__email">{email}</strong>
                    </>
                  ) : (
                    '.'
                  )}{' '}
                  Dan staan je antwoorden en {maand ? 'je abonnement' : 'je proefweek'} meteen klaar.
                </p>
              </div>
            </li>
            <li className="checkout-success__step">
              <span className="checkout-success__step-nr">3</span>
              <div className="checkout-success__step-body">
                <p className="checkout-success__step-title">Kies je eerste workout-dag</p>
                <p className="checkout-success__step-text">
                  Je antwoorden van hier staan al in de app. Je kiest alleen nog wanneer je je eerste
                  workout doet, daarna zet je coach je schema klaar. Doe hem vandaag of morgen, dan
                  haal je {maand ? 'er meteen het meeste uit.' : 'het meeste uit je proefweek.'}
                </p>
              </div>
            </li>
          </ol>
        </div>
      </OnboardingLayout>
    )
  }

  const winkel = winkelVoorToestel()

  return (
    <OnboardingLayout centered checkoutSuccess>
      <div className="bedankt">
        <span className="bedankt__vink" aria-hidden="true">
          <Check size={30} strokeWidth={3} />
        </span>
        <h1 className="bedankt__titel">{maand ? 'Je abonnement is gestart' : 'Je proef is gestart'}</h1>
        <p className="bedankt__sub">
          {viaMollie && !maand ? 'Je proefweek van €1 loopt. Je plan staat klaar in de app.' : 'Je antwoorden staan klaar in de app.'} Log in met het e-mailadres waarmee je net betaalde.
        </p>

        {upsell === 'gekocht' && <p className="checkout-upsell__gelukt">{UPSELL.gelukt}</p>}

        <ol className="bedankt__stappen">
          <li className="bedankt__stap">
            <span className="bedankt__nr bedankt__nr--actief">1</span>
            <p className="bedankt__stap-titel">Download de app</p>
          </li>
          <li className="bedankt__stap">
            <span className="bedankt__nr">2</span>
            <div>
              <p className="bedankt__stap-titel">
                Tik op Inloggen{email ? ' met' : ''}
              </p>
              {email && <p className="bedankt__email">{email}</p>}
              <p className="bedankt__stap-tekst">
                {email ? 'Gebruik precies dit e-mailadres' : 'Gebruik precies hetzelfde e-mailadres'}, vul je
                voornaam in en kies een wachtwoord. Dan staan je antwoorden en je proef meteen klaar.
              </p>
            </div>
          </li>
          <li className="bedankt__stap">
            <span className="bedankt__nr">3</span>
            <p className="bedankt__stap-titel">Start je eerste workout</p>
          </li>
        </ol>

        {winkel ? (
          <a
            className="onboarding__btn bedankt__knop"
            href={winkel.url}
            onClick={() => pushGtmEvent('bedankt_download', { page_path: '/checkout/success', winkel: winkel.naam })}
          >
            Download de app
          </a>
        ) : (
          <StoreDownloadButtons />
        )}

        {mollieStart && <TelefoonBlok start={mollieStart} />}
      </div>
    </OnboardingLayout>
  )
}

/** Zelfde regels als Supabase telefoon_normaal: alleen om de knop aan te zetten, de server beslist. */
export function telefoonNormaal(land: string, nummer: string): string | null {
  let v = nummer.replace(/[\s\-.()/]/g, '')
  if (!v) return null
  if (v.startsWith('00')) v = '+' + v.slice(2)
  if (!v.startsWith('+')) v = land + v.replace(/^0/, '')
  if (/^\+(31|32)0/.test(v)) v = v.slice(0, 3) + v.slice(4)
  if (!/^\+[1-9][0-9]{7,14}$/.test(v)) return null
  if (v.startsWith('+31') && !/^\+316[0-9]{8}$/.test(v)) return null
  if (v.startsWith('+32') && !/^\+324[0-9]{8}$/.test(v)) return null
  return v
}

/**
 * Hulp bij je start (Roel 17-12-2026): vrijwillig mobiel nummer, dan appt Roel je via WhatsApp
 * als je vastloopt. Alleen na een Mollie-betaling (het start-id bewijst de betaling). Wie het
 * hier invult, krijgt de vraag in de app niet nog eens.
 */
function TelefoonBlok({ start }: { start: string }) {
  const [land, setLand] = useState('+31')
  const [nummer, setNummer] = useState('')
  const [stand, setStand] = useState<'invoer' | 'bezig' | 'klaar'>('invoer')
  const [fout, setFout] = useState('')
  const geldig = telefoonNormaal(land, nummer) != null

  async function opslaan(event: FormEvent) {
    event.preventDefault()
    if (!geldig || stand !== 'invoer') {
      if (!geldig) setFout('Dit lijkt geen mobiel nummer. Controleer het even.')
      return
    }
    setStand('bezig')
    setFout('')
    const r = await bewaarTelefoon(start, land, nummer)
    if (r.ok) {
      setStand('klaar')
      pushGtmEvent('telefoon_ingevuld', { page_path: '/checkout/success' })
      return
    }
    setStand('invoer')
    setFout(r.fout === 'nummer' ? 'Dit lijkt geen mobiel nummer. Controleer het even.' : 'Opslaan lukte niet. Je kunt je nummer straks ook in de app invullen.')
  }

  if (stand === 'klaar') {
    return (
      <div className="bedankt-tel bedankt-tel--klaar" role="status">
        <span className="bedankt-tel__vink" aria-hidden="true">
          <Check size={16} strokeWidth={3} />
        </span>
        <p className="bedankt-tel__klaar">Opgeslagen. Loop je vast of ben je nog niet begonnen, dan app ik je.</p>
      </div>
    )
  }

  return (
    <form className="bedankt-tel" onSubmit={opslaan} noValidate>
      <span className="bedankt-tel__label">Vrijwillig</span>
      <h2 className="bedankt-tel__kop">Wil je hulp van Roel bij je start?</h2>
      <p className="bedankt-tel__tekst">
        Vul je mobiele nummer in, dan app ik je als je vastloopt of nog niet bent begonnen. Geen reclame, alleen hulp bij je start.
      </p>
      <div className="bedankt-tel__rij">
        <select className="bedankt-tel__land" value={land} onChange={(e) => setLand(e.target.value)} aria-label="Landcode">
          <option value="+31">🇳🇱 +31</option>
          <option value="+32">🇧🇪 +32</option>
        </select>
        <input
          className="bedankt-tel__invoer"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          maxLength={20}
          placeholder={land === '+32' ? '470 12 34 56' : '6 12345678'}
          value={nummer}
          onChange={(e) => {
            setNummer(e.target.value)
            setFout('')
          }}
          aria-label="Je mobiele nummer"
        />
      </div>
      {fout && <p className="bedankt-tel__fout">{fout}</p>}
      <button type="submit" className="bedankt-tel__knop" disabled={!geldig || stand === 'bezig'}>
        {stand === 'bezig' ? 'Even geduld…' : 'Ja, help me op weg'}
      </button>
      <p className="bedankt-tel__klein">
        Door op de knop te tikken mag Gymlads je via WhatsApp berichten sturen over je start. Uitzetten kan altijd in de app (Instellingen).
      </p>
    </form>
  )
}

/** iPhone/iPad -> App Store, Android -> Play Store, anders (computer) null: dan beide knoppen. */
function winkelVoorToestel(): { url: string; naam: string } | null {
  try {
    const ua = navigator.userAgent || ''
    const ipadAlsMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1
    if (/iPhone|iPad|iPod/.test(ua) || ipadAlsMac) return { url: APP_STORE_URL, naam: 'app-store' }
    if (/Android/.test(ua)) return { url: GOOGLE_PLAY_URL, naam: 'google-play' }
  } catch {
    // geen navigator: beide knoppen
  }
  return null
}

export function CheckoutCancelled() {
  // Antwoorden nog op dit toestel? Dan brengt "Probeer opnieuw" je terug naar
  // je plan (paywall), anders begin je opnieuw bij de eerste vraag.
  const [heeftAntwoorden] = useState(() => leesAntwoorden() !== null)

  useEffect(() => {
    pushGtmEvent('checkout_cancelled', { page_path: '/checkout/cancelled', heeft_antwoorden: heeftAntwoorden })
  }, [heeftAntwoorden])

  return (
    <OnboardingLayout
      centered
      footer={
        <NextButton
          label="Probeer opnieuw"
          onClick={() => (window.location.href = heeftAntwoorden ? '/?terug=paywall' : '/')}
        />
      }
    >
      <h1 className="onboarding__title">Geen zorgen, er is niets betaald</h1>
      <p className="onboarding__body-text">
        Je hebt de betaalpagina gesloten voordat je proef startte.{' '}
        {heeftAntwoorden
          ? 'Je plan staat nog voor je klaar. Tik op "Probeer opnieuw" om verder te gaan waar je was.'
          : 'Tik op "Probeer opnieuw" om je plan opnieuw te maken. Het duurt maar een paar minuten.'}
      </p>
      <p className="onboarding__body-text checkout-cancelled__help">
        Lukt het betalen niet? Mail ons op <a href="mailto:info@gymlads.nl">info@gymlads.nl</a>, dan
        helpen we je.
      </p>
    </OnboardingLayout>
  )
}

export function DemoCheckout() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [pending, setPending] = useState<PendingCheckout | null>(null)

  useEffect(() => {
    const stored = readPendingCheckout()
    if (!stored) {
      window.location.href = '/'
      return
    }
    setPending(stored)
  }, [])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!pending) return

    setError('')
    setLoading(true)

    try {
      const result = await confirmDemoCheckout(email, pending.metadata)
      sessionStorage.removeItem(PENDING_CHECKOUT_KEY)
      window.location.href = `/checkout/success?session_id=demo-${result.submissionId}`
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout mislukt')
      setLoading(false)
    }
  }

  if (!pending) return null

  return (
    <OnboardingLayout>
      <h1 className="onboarding__title">Demo checkout</h1>
      <p className="onboarding__subtitle">
        Stripe is niet geconfigureerd. Voer je e-mail in om de n8n-workflow lokaal te testen.
      </p>
      <form className="onboarding__checkout-form" onSubmit={handleSubmit}>
        <label className="onboarding__field-label" htmlFor="demo-email">
          E-mailadres
        </label>
        <input
          id="demo-email"
          className="onboarding__text-input"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="jij@voorbeeld.nl"
          required
          autoComplete="email"
        />
        {error && <div className="onboarding__error">{error}</div>}
        <button type="submit" className="onboarding__btn" disabled={loading}>
          {loading ? 'Laden...' : 'Activeer abonnement (demo)'}
        </button>
      </form>
    </OnboardingLayout>
  )
}

export function storePendingCheckout(data: OnboardingData, submissionId: string) {
  sessionStorage.setItem(
    PENDING_CHECKOUT_KEY,
    JSON.stringify({
      metadata: {
        ...toStripeMetadata(data),
        submissionId,
        submittedAt: new Date().toISOString(),
        subscribed_int: '0',
      },
    }),
  )
}
