import { FormEvent, useState } from 'react'
import { heeftAlAbonnement } from '../api'
import { MailTip, useMailCheck } from './MailTip'

// Stap vóór "plan-ready": e-mailadres vragen, zoals Fitbod (v3, 21-10-2026).
// Het adres gaat mee naar Stripe (vooraf ingevuld) en wordt als lead bewaard.

const GELDIG_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function isGeldigEmail(waarde: string) {
  return GELDIG_EMAIL.test(waarde.trim())
}

interface EmailStapProps {
  email: string
  herinneringen: boolean
  onVerder: (email: string, herinneringen: boolean) => void
}

export default function EmailStap({ email: startEmail, herinneringen: startVinkje, onVerder }: EmailStapProps) {
  const [email, setEmail] = useState(startEmail)
  // Geen vinkje meer: het scherm zegt dat we plan en tips sturen en dat afmelden altijd kan.
  const vinkje = startVinkje || true
  const [fout, setFout] = useState('')
  const [bezig, setBezig] = useState(false)
  const mailCheck = useMailCheck()

  async function verstuur(event: FormEvent) {
    event.preventDefault()
    if (bezig) return
    const schoon = email.trim().toLowerCase()
    if (!isGeldigEmail(schoon)) {
      mailCheck.bijVerlaten(schoon) // naam@gmail -> "Bedoel je naam@gmail.com?"
      setFout('Vul een geldig e-mailadres in, bijvoorbeeld naam@gmail.com.')
      return
    }
    setFout('')
    setBezig(true)
    // Typfout-tip (één keer stoppen) en bestaat het domein? (opdracht mailadres-controle v1)
    const check = await mailCheck.controleer(schoon)
    if (!check.door) {
      setBezig(false)
      if (check.fout) setFout(check.fout)
      return
    }
    // Al lid? Dan hier al zeggen dat je in de app inlogt (Roel 16-12), niet pas op de paywall.
    const alLid = await heeftAlAbonnement(schoon)
    setBezig(false)
    if (alLid) {
      setFout(`Met ${schoon} heb je al een Gymlads-abonnement. Log in de app in met dit e-mailadres, of gebruik een ander e-mailadres.`)
      return
    }
    onVerder(schoon, vinkje)
  }

  return (
    <form className="email-stap" onSubmit={verstuur} noValidate>
      <div className="email-stap__body">
        {/* EV, basisflow 15-12-2026 (Roel): teksten letterlijk uit de opdracht */}
        <h1 className="onboarding__title">Waar sturen we je plan naartoe?</h1>
        <p className="onboarding__subtitle">Dan staat je plan ook in je mail.</p>
        <input
          id="email-stap-input"
          className={`onboarding__text-input email-stap__input email-stap__input--lime${fout ? ' email-stap__input--fout' : ''}`}
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          placeholder="je e-mailadres"
          aria-label="Je e-mailadres"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            if (fout) setFout('')
            if (mailCheck.tip) mailCheck.setTip(null)
          }}
          onBlur={() => mailCheck.bijVerlaten(email)}
          aria-invalid={fout ? true : undefined}
          aria-describedby={fout ? 'email-stap-fout' : undefined}
        />
        <MailTip
          tip={mailCheck.tip}
          onKies={(adres) => {
            setEmail(adres)
            mailCheck.setTip(null)
            setFout('')
          }}
        />
        {fout && (
          <p id="email-stap-fout" className="email-stap__fout" role="alert">
            {fout}
          </p>
        )}

        <p className="email-stap__klein">We sturen je plan en tips om te beginnen. Afmelden kan altijd.</p>
      </div>

      <div className="email-stap__footer">
        <button type="submit" className="onboarding__btn email-stap__btn" disabled={bezig}>
          {bezig ? 'Even geduld…' : 'Verder'}
        </button>
      </div>
    </form>
  )
}
