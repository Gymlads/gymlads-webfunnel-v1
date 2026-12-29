// Foute mailadressen voorkomen (opdracht v1, Roel 29-12-2026).
// 1. Tip bij een typfout in het domein: "Bedoel je naam@gmail.com?" (blokkeert niets).
// 2. Check of het domein een mailserver heeft (via /api/mail-domein, blokkeert alleen bij een zeker "nee").
// Dezelfde regels staan in de app: gymlads-app src/lib/mailcheck.ts. Pas ze samen aan.

// Bekende domeinen (lijst van Roel + de Belgische varianten van dezelfde diensten).
const BEKEND = [
  'gmail.com', 'hotmail.com', 'hotmail.nl', 'hotmail.be', 'outlook.com', 'outlook.nl', 'outlook.be',
  'live.nl', 'live.com', 'live.be', 'icloud.com', 'me.com', 'yahoo.com', 'msn.com', 'ziggo.nl', 'kpnmail.nl',
  'hetnet.nl', 'home.nl', 'planet.nl', 'xs4all.nl', 'telenet.be', 'skynet.be',
]

// Per dienst de extensies die echt bestaan. Een andere extensie bij deze naam is bijna altijd een typfout
// (Mandy 13-12: @gmail.nl in plaats van @gmail.com).
const DIENSTEN: Record<string, string[]> = {}
for (const d of BEKEND) {
  const [naam, ext] = splitsDomein(d)
  ;(DIENSTEN[naam] ??= []).push(ext)
}

// Echte domeinen die op een bekend domein lijken: nooit een tip.
const ECHT = [
  'hotmail.fr', 'hotmail.de', 'hotmail.it', 'hotmail.es', 'outlook.de', 'outlook.fr', 'outlook.es', 'live.de', 'live.fr',
  'live.co.uk', 'gmx.com', 'gmx.net', 'gmx.de', 'upcmail.nl', 'chello.nl', 'casema.nl', 'kpnplanet.nl', 'tele2.nl',
  'online.nl', 'zeelandnet.nl', 'quicknet.nl', 'solcon.nl', 'caiway.nl', 'hotmail.co.uk', 'yahoo.co.uk', 'yahoo.fr',
  'ymail.com', 'mac.com', 'googlemail.com', 'proton.me', 'protonmail.com', 'pandora.be', 'scarlet.be', 'proximus.be',
]

const STRIKT = ['gmail', 'hotmail', 'outlook', 'icloud']

// Extensies met een typfout (.con, .coma, .cm, .om ...). Alleen deze, zodat echte extensies blijven staan.
const EXTENSIE_FOUT: Record<string, string> = {
  con: 'com', coma: 'com', cm: 'com', om: 'com', cmo: 'com', comm: 'com', vom: 'com', xom: 'com', cpm: 'com',
  ocm: 'com', coom: 'com', comn: 'com', cim: 'com', clm: 'com', 'com.': 'com', c0m: 'com',
  nll: 'nl', nk: 'nl', ml: 'nl', nlm: 'nl', bl: 'nl', 'nl.': 'nl', ln: 'nl',
  bee: 'be', ne: 'be',
}

function splitsDomein(domein: string): [string, string] {
  const punt = domein.lastIndexOf('.')
  return punt < 0 ? [domein, ''] : [domein.slice(0, punt), domein.slice(punt + 1)]
}

/** Afstand tussen twee woorden (toetsen erbij, eraf, anders of omgedraaid). */
function afstand(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const kost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + kost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length]
}

function dichtstbij(woord: string, opties: string[], max: number): string | null {
  let beste: string | null = null
  let besteAfstand = max + 1
  for (const o of opties) {
    const x = afstand(woord, o)
    if (x < besteAfstand) {
      beste = o
      besteAfstand = x
    }
  }
  return besteAfstand <= max ? beste : null
}

/** Beter domein, of null als het domein goed lijkt. */
export function verbeterDomein(domeinRuw: string): string | null {
  const domein = domeinRuw.trim().toLowerCase().replace(/\.+$/, '')
  if (!domein) return null
  if (BEKEND.includes(domein) || ECHT.includes(domein)) return null
  const [naam, ext] = splitsDomein(domein)

  // Bekende dienst met een niet-bestaande extensie, of zonder extensie (naam@gmail).
  // Korte namen (me, msn, live, home) alleen exact: lime.nl of love.nl zijn echte domeinen.
  const dienst = DIENSTEN[naam] ? naam : naam.length >= 5 ? dichtstbij(naam, Object.keys(DIENSTEN), 1) : null
  if (dienst) {
    const exts = DIENSTEN[dienst]
    const extGoed = exts.includes(ext) ? ext : exts.includes(EXTENSIE_FOUT[ext] ?? '') ? EXTENSIE_FOUT[ext] : null
    if (extGoed) return `${dienst}.${extGoed}`
    if (ext === '') return `${dienst}.${exts[0]}`
    // gmail.nl, gmail.co: bij de grote gratis diensten is elke andere extensie een typfout.
    // Bij de andere (planet.com, live.de) kan het een echt ander domein zijn: dan alleen bij een naam-typfout.
    if (STRIKT.includes(dienst) || dienst !== naam) {
      return `${dienst}.${exts.length === 1 ? exts[0] : dichtstbij(ext, exts, 2) ?? exts[0]}`
    }
  }

  // Hele domein lijkt op een bekend domein (hormail.com, gmial.com, outlok.nl).
  // Eén toets verschil, en alleen bij langere namen (lime.nl is een echt domein, geen live.nl).
  const lijkt = naam.length >= 5 ? dichtstbij(domein, BEKEND, 1) : null
  if (lijkt) return lijkt

  // Onbekend domein met een typfout in de extensie (bedrijf.con -> bedrijf.com).
  if (EXTENSIE_FOUT[ext] && naam) return `${naam}.${EXTENSIE_FOUT[ext]}`
  return null
}

/** "Bedoel je ...?": het hele verbeterde adres, of null. */
export function mailTip(email: string): string | null {
  const schoon = email.trim().toLowerCase()
  const at = schoon.lastIndexOf('@')
  if (at < 1 || at === schoon.length - 1) return null
  const beter = verbeterDomein(schoon.slice(at + 1))
  return beter ? `${schoon.slice(0, at)}@${beter}` : null
}

export const DOMEIN_FOUT = 'Dit mailadres lijkt niet te bestaan. Controleer het even.'

/**
 * Heeft het domein een mailserver? true/false, of null als we het niet zeker weten
 * (te traag of storing): dan altijd doorlaten.
 */
export async function domeinBestaat(email: string, maxMs = 2000): Promise<boolean | null> {
  const schoon = email.trim().toLowerCase()
  const domein = schoon.slice(schoon.lastIndexOf('@') + 1)
  if (!domein || BEKEND.includes(domein)) return true
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), maxMs)
  try {
    const r = await fetch(`/api/mail-domein?d=${encodeURIComponent(domein)}`, { signal: ctrl.signal })
    if (!r.ok) return null
    const data = (await r.json().catch(() => null)) as { bestaat?: boolean | null } | null
    return typeof data?.bestaat === 'boolean' ? data.bestaat : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
