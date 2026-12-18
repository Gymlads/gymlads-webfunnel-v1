import { FormEvent, useState } from 'react'
import { heeftAlAbonnement } from '../api'

// Stap vóór "plan-ready": voornaam, e-mailadres en mobiel nummer (design D1, Roel 17-12-2026).
// Het adres gaat mee naar de betaalpagina en wordt als lead bewaard. Voornaam en mobiel gaan
// mee met de betaling: wie een proef start krijgt hulp via WhatsApp (opdracht WhatsApp v6).

const GELDIG_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function isGeldigEmail(waarde: string) {
  return GELDIG_EMAIL.test(waarde.trim())
}

export const LANDEN = [
  { code: '+31', vlag: '🇳🇱' },
  { code: '+32', vlag: '🇧🇪' },
]

// Zelfde regels als de database (telefoon_normaal): alleen NL (06) en BE (04) mobiel.
// "06 12 34 56 78", "6-12345678", "+31 6 1234 5678" en "0031612345678" worden +31612345678.
export function telefoonNormaal(land: string, nummer: string): string | null {
  let v = nummer.replace(/[\s\-.()/]/g, '')
  if (!v) return null
  if (v.startsWith('00')) v = '+' + v.slice(2)
  if (!v.startsWith('+')) v = land + v.replace(/^0/, '')
  if (/^\+(31|32)0/.test(v)) v = v.slice(0, 3) + v.slice(4)
  if (/^\+316[0-9]{8}$/.test(v) || /^\+324[0-9]{8}$/.test(v)) return v
  return null
}

/** +31612345678 -> land +31 en "0612345678" om terug in het veld te zetten. */
function splits(telefoon: string) {
  const land = LANDEN.find((l) => telefoon.startsWith(l.code))
  return land ? { land: land.code, nummer: '0' + telefoon.slice(land.code.length) } : { land: '+31', nummer: '' }
}

interface EmailStapProps {
  email: string
  herinneringen: boolean
  voornaam: string
  telefoon: string
  onVerder: (email: string, herinneringen: boolean, voornaam: string, telefoon: string) => void
}

type Fout = { veld: 'voornaam' | 'email' | 'mobiel'; tekst: string }

export default function EmailStap({ email: startEmail, herinneringen: startVinkje, voornaam: startNaam, telefoon: startTel, onVerder }: EmailStapProps) {
  const [voornaam, setVoornaam] = useState(startNaam)
  const [email, setEmail] = useState(startEmail)
  const [land, setLand] = useState(() => splits(startTel).land)
  const [mobiel, setMobiel] = useState(() => splits(startTel).nummer)
  // Geen vinkje: het scherm zegt dat we plan en tips sturen en dat afmelden altijd kan.
  const vinkje = startVinkje || true
  const [fout, setFout] = useState<Fout | null>(null)
  const [bezig, setBezig] = useState(false)

  async function verstuur(event: FormEvent) {
    event.preventDefault()
    if (bezig) return
    const naam = voornaam.trim().replace(/\s+/g, ' ').slice(0, 40)
    if (naam.length < 2) {
      setFout({ veld: 'voornaam', tekst: 'Vul je voornaam in.' })
      return
    }
    const schoon = email.trim().toLowerCase()
    if (!isGeldigEmail(schoon)) {
      setFout({ veld: 'email', tekst: 'Vul een geldig e-mailadres in, bijvoorbeeld naam@gmail.com.' })
      return
    }
    // Mobiel is voor nu optioneel (Roel 18-12): leeg mag, maar wat is ingevuld moet een echt nummer zijn.
    const telefoon = mobiel.trim() ? telefoonNormaal(land, mobiel) : ''
    if (telefoon === null) {
      setFout({ veld: 'mobiel', tekst: 'Dit nummer klopt niet. Vul een mobiel nummer in, bv. 06 12345678, of laat het leeg.' })
      return
    }
    setFout(null)
    // Al lid? Dan hier al zeggen dat je in de app inlogt (Roel 16-12), niet pas op de paywall.
    setBezig(true)
    const alLid = await heeftAlAbonnement(schoon)
    setBezig(false)
    if (alLid) {
      setFout({ veld: 'email', tekst: `Met ${schoon} heb je al een Gymlads-abonnement. Log in de app in met dit e-mailadres, of gebruik een ander e-mailadres.` })
      return
    }
    onVerder(schoon, vinkje, naam, telefoon)
  }

  const klasse = (veld: Fout['veld']) =>
    `onboarding__text-input email-stap__input email-stap__input--lime${fout?.veld === veld ? ' email-stap__input--fout' : ''}`
  const melding = (veld: Fout['veld']) =>
    fout?.veld === veld ? (
      <p id={`email-stap-fout-${veld}`} className="email-stap__fout" role="alert">
        {fout.tekst}
      </p>
    ) : null
  const wis = (veld: Fout['veld']) => {
    if (fout?.veld === veld) setFout(null)
  }

  return (
    <form className="email-stap email-stap--d1" onSubmit={verstuur} noValidate>
      <div className="email-stap__body">
        {/* EV, design D1 (Roel 17-12-2026): teksten letterlijk uit de opdracht */}
        <h1 className="onboarding__title">Waar sturen we je plan naartoe?</h1>

        <label className="email-stap__label" htmlFor="email-stap-voornaam">Voornaam</label>
        <input
          id="email-stap-voornaam"
          className={klasse('voornaam')}
          type="text"
          autoComplete="given-name"
          autoCapitalize="words"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          maxLength={40}
          value={voornaam}
          onChange={(e) => {
            setVoornaam(e.target.value)
            wis('voornaam')
          }}
          aria-invalid={fout?.veld === 'voornaam' ? true : undefined}
          aria-describedby={fout?.veld === 'voornaam' ? 'email-stap-fout-voornaam' : undefined}
        />
        {melding('voornaam')}

        <label className="email-stap__label" htmlFor="email-stap-input">E-mail</label>
        <input
          id="email-stap-input"
          className={klasse('email')}
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            wis('email')
          }}
          aria-invalid={fout?.veld === 'email' ? true : undefined}
          aria-describedby={fout?.veld === 'email' ? 'email-stap-fout-email' : undefined}
        />
        {melding('email')}

        <label className="email-stap__label" htmlFor="email-stap-mobiel">Mobiel <span className="email-stap__optioneel">(optioneel)</span></label>
        <div className="email-stap__mobiel">
          <select
            className="email-stap__land"
            aria-label="Landcode"
            value={land}
            onChange={(e) => {
              setLand(e.target.value)
              wis('mobiel')
            }}
          >
            {LANDEN.map((l) => (
              <option key={l.code} value={l.code}>
                {l.vlag} {l.code}
              </option>
            ))}
          </select>
          <input
            id="email-stap-mobiel"
            className={klasse('mobiel')}
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            enterKeyHint="go"
            maxLength={17}
            placeholder="06 12345678"
            value={mobiel}
            onChange={(e) => {
              setMobiel(e.target.value)
              wis('mobiel')
            }}
            aria-invalid={fout?.veld === 'mobiel' ? true : undefined}
            aria-describedby={fout?.veld === 'mobiel' ? 'email-stap-fout-mobiel' : 'email-stap-wa'}
          />
        </div>
        {melding('mobiel')}
        <p id="email-stap-wa" className="email-stap__wa">
          <span className="email-stap__wa-bol" aria-hidden="true" />
          Vragen over je plan of de app? Vraag het via WhatsApp aan een ervaren trainer bij Gymlads.
        </p>
      </div>

      <div className="email-stap__footer">
        <button type="submit" className="onboarding__btn email-stap__btn" disabled={bezig}>
          {bezig ? 'Even geduld…' : 'Bekijk mijn plan'}
        </button>
        <p className="email-stap__klein">We sturen je plan en tips om te beginnen. Afmelden kan altijd.</p>
      </div>
    </form>
  )
}
