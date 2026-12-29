import { useRef, useState } from 'react'
import { DOMEIN_FOUT, domeinBestaat, mailTip } from './mailcheck'

// Foute mailadressen voorkomen (opdracht v1, Roel 29-12-2026): tip onder het mailveld.
export function MailTip({ tip, onKies }: { tip: string | null; onKies: (adres: string) => void }) {
  if (!tip) return null
  return (
    <button type="button" className="mail-tip" onClick={() => onKies(tip)}>
      Bedoel je <strong>{tip}</strong>?
    </button>
  )
}

/**
 * Tip bij het verlaten van het veld, en bij "Verder" één keer stoppen om de tip te laten zien
 * (anders ziet de klant hem nooit). Daarna mag hij gewoon door met zijn eigen adres.
 * Daarna de domeincheck: alleen bij een zeker "bestaat niet" niet door.
 */
export function useMailCheck() {
  const [tip, setTip] = useState<string | null>(null)
  const getoond = useRef<string | null>(null)

  function bijVerlaten(email: string) {
    // Niet als "getoond" tellen: op een telefoon verlaat je het veld ook door op Verder te tikken,
    // dan moet Verder nog één keer stoppen zodat de tip echt in beeld komt.
    setTip(mailTip(email))
  }

  /** Mag de klant door? Anders de fouttekst, of '' als alleen de tip net verscheen. */
  async function controleer(email: string): Promise<{ door: true } | { door: false; fout: string }> {
    const schoon = email.trim().toLowerCase()
    const t = mailTip(schoon)
    setTip(t)
    if (t && getoond.current !== schoon) {
      getoond.current = schoon
      return { door: false, fout: '' }
    }
    const bestaat = await domeinBestaat(schoon)
    if (bestaat === false) return { door: false, fout: DOMEIN_FOUT }
    return { door: true }
  }

  return { tip, setTip, bijVerlaten, controleer }
}
