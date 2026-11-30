import { useState } from 'react'

/** "75,5" of "75.5" -> 75.5; null als het geen geldig gewicht is (35-250 kg). */
export function leesGewicht(tekst: string): number | null {
  const v = Number(tekst.trim().replace(',', '.'))
  if (!Number.isFinite(v) || v < 35 || v > 250) return null
  return Math.round(v * 10) / 10
}

/**
 * Groot invulvak voor het huidige gewicht (Roel 30-11-2026): typen met het
 * cijfertoetsenbord, geen schuifje of stappen, zodat het één snelle stap blijft.
 */
export function GewichtVak({
  waarde,
  onChange,
  onKlaar,
}: {
  waarde: string
  onChange: (tekst: string) => void
  onKlaar: () => void
}) {
  const [aangeraakt, setAangeraakt] = useState(false)
  const fout = aangeraakt && waarde.trim() !== '' && leesGewicht(waarde) == null
  return (
    <div className="gewicht-vak">
      <div className={`gewicht-vak__rij${fout ? ' gewicht-vak__rij--fout' : ''}`}>
        <input
          className="gewicht-vak__input"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="next"
          maxLength={5}
          placeholder="0"
          aria-label="Je gewicht in kilo"
          autoFocus
          value={waarde}
          onChange={(e) => onChange(e.target.value.replace(/[^0-9.,]/g, ''))}
          onBlur={() => setAangeraakt(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onKlaar()
          }}
        />
        <span className="gewicht-vak__eenheid">kg</span>
      </div>
      {fout ? <p className="gewicht-vak__fout">Vul een gewicht tussen 35 en 250 kg in.</p> : null}
    </div>
  )
}
