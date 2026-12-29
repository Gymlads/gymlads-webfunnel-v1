import { FormEvent, useState } from 'react'
import { wijzigMailadres } from '../api'
import { isGeldigEmail } from './EmailStap'
import { MailTip, useMailCheck } from './MailTip'

// Bedankpagina (opdracht mailadres-controle v1, deel 3, Roel 29-12-2026):
// "We sturen je inloggegevens naar naam@gmail.com. Klopt dit niet? Wijzig"
// Wijzig = veld met dezelfde tip en domeincheck. Opslaan zet het adres om in Supabase en bij Mollie
// en stuurt de welkomstmail opnieuw (functions/api /api/mailadres -> Edge Function mollie /mailadres).
export default function MailadresWijzigen({ email, startId, onGewijzigd }: { email: string; startId: string; onGewijzigd: (nieuw: string) => void }) {
  const [open, setOpen] = useState(false)
  const [waarde, setWaarde] = useState(email)
  const [fout, setFout] = useState('')
  const [bezig, setBezig] = useState(false)
  const [opgeslagen, setOpgeslagen] = useState(false)
  const mailCheck = useMailCheck()

  async function opslaan(event: FormEvent) {
    event.preventDefault()
    if (bezig) return
    const schoon = waarde.trim().toLowerCase()
    if (!isGeldigEmail(schoon)) {
      mailCheck.bijVerlaten(schoon)
      setFout('Vul een geldig e-mailadres in, bijvoorbeeld naam@gmail.com.')
      return
    }
    if (schoon === email.toLowerCase()) {
      setOpen(false)
      return
    }
    setFout('')
    setBezig(true)
    const check = await mailCheck.controleer(schoon)
    if (!check.door) {
      setBezig(false)
      if (check.fout) setFout(check.fout)
      return
    }
    const r = await wijzigMailadres(startId, schoon)
    setBezig(false)
    if (!r.ok) {
      setFout(r.fout)
      return
    }
    onGewijzigd(r.email)
    setOpgeslagen(true)
    setOpen(false)
  }

  if (!open) {
    return (
      <div className="mailadres">
        <p className="mailadres__regel">
          We sturen je inloggegevens naar <strong>{email}</strong>.{' '}
          {opgeslagen ? (
            <span className="mailadres__klaar">Aangepast, je welkomstmail is onderweg.</span>
          ) : (
            <>
              Klopt dit niet?{' '}
              <button
                type="button"
                className="mailadres__wijzig"
                onClick={() => {
                  setWaarde(email)
                  setFout('')
                  mailCheck.setTip(null)
                  setOpen(true)
                }}
              >
                Wijzig
              </button>
            </>
          )}
        </p>
      </div>
    )
  }

  return (
    <form className="mailadres mailadres--open" onSubmit={opslaan} noValidate>
      <label className="email-stap__label" htmlFor="mailadres-veld">
        Je juiste e-mailadres
      </label>
      <input
        id="mailadres-veld"
        className={`onboarding__text-input email-stap__input${fout ? ' email-stap__input--fout' : ''}`}
        type="email"
        inputMode="email"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        autoFocus
        value={waarde}
        onChange={(e) => {
          setWaarde(e.target.value)
          if (fout) setFout('')
          if (mailCheck.tip) mailCheck.setTip(null)
        }}
        onBlur={() => mailCheck.bijVerlaten(waarde)}
        aria-invalid={fout ? true : undefined}
      />
      <MailTip
        tip={mailCheck.tip}
        onKies={(adres) => {
          setWaarde(adres)
          mailCheck.setTip(null)
          setFout('')
        }}
      />
      {fout && (
        <p className="email-stap__fout" role="alert">
          {fout}
        </p>
      )}
      <div className="mailadres__knoppen">
        <button type="submit" className="onboarding__btn mailadres__opslaan" disabled={bezig}>
          {bezig ? 'Even geduld…' : 'Opslaan'}
        </button>
        <button type="button" className="mailadres__annuleer" onClick={() => setOpen(false)} disabled={bezig}>
          Annuleren
        </button>
      </div>
    </form>
  )
}
