// Nieuwe basisflow (opdracht developer basisflow web + app v1, akkoord Roel 15-12-2026).
// Schermen 8, 12, 18 (info + review), 21 "Jouw plan staat klaar". Teksten letterlijk uit de opdracht.
// Fase 2 (flows per ad-invalshoek) kan later per scherm eigen teksten meegeven via deze props.

import type { ReactNode } from 'react'
import type { OnboardingData } from '../types'
import { WEEKDAYS } from '../types'
import { doelKeuze } from './doel'
import { planChips, splitsing } from './Doelscherm'

// ---------- Reviews (stijl Fitbod: geen kaart, gecentreerd, kernzin lime) ----------

export interface ReviewTekst {
  /** Stukken tekst; `lime: true` = kernzin in lime (niet vet). Letterlijk uit de App Store. */
  delen: Array<{ tekst: string; lime?: boolean }>
  naam: string
}

export const REVIEW_IMGISSA: ReviewTekst = {
  naam: 'imgissa',
  delen: [
    { tekst: 'Het zorgt ervoor dat ik ' },
    { tekst: 'consistent blijf', lime: true },
    { tekst: '. Gebruik het nu iets langer dan 3 maanden, en ' },
    { tekst: 'al mijn lifts zijn beter geworden', lime: true },
    { tekst: ' qua kracht.' },
  ],
}

export const REVIEW_BO: ReviewTekst = {
  naam: 'Bo',
  delen: [
    { tekst: 'App werkt uitstekend en ' },
    { tekst: 'de coach in de app kan je veel uitleggen', lime: true },
    { tekst: '. Ook de klantenservice via de mail is uitstekend. Erg tevreden met Gymlads!' },
  ],
}

export function Review({ review }: { review: ReviewTekst }) {
  return (
    <figure className="bf-review">
      <div className="bf-review__sterren" aria-label="5 van 5 sterren">
        ★★★★★
      </div>
      <blockquote>
        “
        {review.delen.map((d, i) =>
          d.lime ? (
            <span key={i} className="bf-review__lime">
              {d.tekst}
            </span>
          ) : (
            <span key={i}>{d.tekst}</span>
          ),
        )}
        ”
      </blockquote>
      <figcaption>- {review.naam} · App Store</figcaption>
    </figure>
  )
}

// ---------- Info-scherm met kop, subtekst en beeld/review ----------

export function InfoScherm({ kop, sub, children }: { kop: string; sub: string; children?: ReactNode }) {
  return (
    <div className="bf-info">
      <h1 className="onboarding__title">{kop}</h1>
      <p className="bf-info__sub">{sub}</p>
      {children}
    </div>
  )
}

/** Scherm 8: 8 staven, week 1 tot week 8, laatste lime. Geen getallen. */
export function StaafGrafiek() {
  const hoogtes = [14, 24, 34, 45, 56, 68, 80, 100]
  return (
    <div className="bf-staven" aria-hidden="true">
      <div className="bf-staven__rij">
        {hoogtes.map((h, i) => (
          <span
            key={i}
            className={`bf-staven__staaf${i === hoogtes.length - 1 ? ' bf-staven__staaf--lime' : ''}`}
            style={{ height: `${h}%` }}
          />
        ))}
      </div>
      <div className="bf-staven__as">
        <span>week 1</span>
        <span>week 8</span>
      </div>
    </div>
  )
}

// ---------- Scherm 21: Jouw plan staat klaar ----------

/** Trainingsdagen uit vraag 16 (sportschool en/of thuis), ma t/m zo. */
export function trainingsDagen(data: OnboardingData): boolean[] {
  return WEEKDAYS.map((d) => Boolean(data[d.train] || data[d.gym] || data[d.home]))
}

/** Zelfde aantallen als de schemamaker (n8n "Schema maken") en de app (schema-uitleg.ts). */
export function oefeningenVoorDuur(duur: string): number | null {
  const minuten = parseInt(duur, 10)
  if (!(minuten > 0)) return null
  return minuten <= 30 ? 4 : minuten <= 45 ? 6 : 8
}

/** Naam van de eerste workout, volgens de splitsing van de schemamaker. */
export function eersteWorkoutNaam(data: OnboardingData): string {
  if (doelKeuze(data) === 'Beter figuur') return 'Lower Dag 1'
  const s = splitsing(data.sessies_per_week ?? 3, data.ervaring_krachttraining)
  if (s === 'Full body') return 'Full Body Dag 1'
  if (s.startsWith('PPL') || s.startsWith('Push')) return 'Push Dag 1'
  return 'Upper Dag 1'
}

type Icoon = 'omhoog' | 'doel' | 'grafiek' | 'records' | 'weegschaal' | 'agenda' | 'verplaats' | 'vink' | 'coach' | 'figuur'

interface Regel {
  icoon: Icoon
  titel: string
  tekst: string
}

/** Regels 1-3 per doel (tabel opdracht), regel 4 altijd de coach. */
export function zoHalenWeJeDoel(data: OnboardingData): Regel[] {
  const zwaarder: Regel = { icoon: 'omhoog', titel: 'Elke week iets zwaarder', tekst: 'na elke workout past je coach je gewichten aan' }
  const kracht: Regel = { icoon: 'grafiek', titel: 'Krachtgrafiek', tekst: 'zo zie je dat je vooruitgaat' }
  let regels: Regel[]
  switch (doelKeuze(data)) {
    case 'Beter figuur':
      regels = [
        { icoon: 'figuur', titel: 'Oefeningen voor je figuur', tekst: 'je schema kiest de oefeningen die je figuur strakker maken' },
        zwaarder,
        { icoon: 'doel', titel: 'Calorie- en eiwitdoel', tekst: 'afgestemd op jouw doel' },
      ]
      break
    case 'Sterker worden':
      regels = [zwaarder, { icoon: 'records', titel: 'Records per oefening', tekst: 'zo zie je wanneer je je record breekt' }, kracht]
      break
    case 'Afvallen':
      regels = [
        { icoon: 'doel', titel: 'Dagdoel calorieën', tekst: 'afgestemd op afvallen, zonder crashdieet' },
        { icoon: 'weegschaal', titel: 'Gewichtsgrafiek', tekst: 'zo zie je je gewicht dalen' },
        { icoon: 'agenda', titel: 'Trainingen die klaarstaan', tekst: 'op jouw dagen, met uitleg per oefening' },
      ]
      break
    case 'Fit voelen':
      regels = [
        { icoon: 'agenda', titel: 'Vast ritme', tekst: 'je trainingen staan klaar op jouw dagen' },
        { icoon: 'verplaats', titel: 'Lukt het niet?', tekst: 'verplaats je workout naar een andere dag' },
        { icoon: 'vink', titel: 'Weekdoel', tekst: 'zo zie je dat je het volhoudt' },
      ]
      break
    default: // Breder en gespierder / Spieren opbouwen
      regels = [zwaarder, { icoon: 'doel', titel: 'Calorie- en eiwitdoel', tekst: 'om spieren op te bouwen' }, kracht]
  }
  return [...regels, { icoon: 'coach', titel: 'Coach in de app', tekst: 'voor al je vragen' }]
}

function RegelIcoon({ soort }: { soort: Icoon }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  const paden: Record<Icoon, ReactNode> = {
    omhoog: <path {...p} d="M12 19V5M6 11l6-6 6 6" />,
    doel: (
      <>
        <circle {...p} cx="12" cy="12" r="8" />
        <circle {...p} cx="12" cy="12" r="3" />
      </>
    ),
    grafiek: <path {...p} d="M4 18l5-6 4 3 7-9M14 6h6v6" />,
    records: <path {...p} d="M8 4h8v5a4 4 0 0 1-8 0zM12 13v4M8 20h8M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4" />,
    weegschaal: (
      <>
        <rect {...p} x="4" y="4" width="16" height="16" rx="3" />
        <path {...p} d="M9 9a3 3 0 0 1 6 0M12 9l1-2" />
      </>
    ),
    agenda: (
      <>
        <rect {...p} x="4" y="5" width="16" height="15" rx="2" />
        <path {...p} d="M4 10h16M9 3v4M15 3v4" />
      </>
    ),
    verplaats: <path {...p} d="M4 9h13l-3-3M20 15H7l3 3" />,
    vink: <path {...p} d="M5 12l4 4 10-10" />,
    coach: <path {...p} d="M5 5h14v10H9l-4 4z" />,
    figuur: <path {...p} d="M12 4v16M7 8c0 4 2 5 5 5s5-1 5-5" />,
  }
  return (
    <svg className="bf-plan__icoon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      {paden[soort]}
    </svg>
  )
}

const DAG_KORT = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo']

export function PlanKlaar({ data }: { data: OnboardingData }) {
  const chips = planChips(data)
  const dagen = trainingsDagen(data)
  const oefeningen = oefeningenVoorDuur(data.gewenste_trainingsduur)
  const duur = parseInt(data.gewenste_trainingsduur, 10)
  const details = [
    oefeningen ? `${oefeningen} oefeningen` : null,
    duur > 0 ? `±${duur} min` : null,
    'gewichten staan klaar',
  ].filter(Boolean)
  return (
    <div className="bf-plan">
      <h1 className="bf-plan__kop">Jouw plan staat klaar</h1>
      <div className="bf-plan__labels">
        {chips.map((c) => (
          <span key={c} className="bf-plan__label">
            {c}
          </span>
        ))}
      </div>
      <div className="bf-plan__week" aria-label="Jouw trainingsdagen">
        {DAG_KORT.map((d, i) => (
          <div key={d} className="bf-plan__dag">
            <span className={`bf-plan__blok${dagen[i] ? ' bf-plan__blok--aan' : ''}`} />
            <span className="bf-plan__dagnaam">{d}</span>
          </div>
        ))}
      </div>
      <div className="bf-plan__eerste">
        <span className="bf-plan__eerste-label">Je eerste training</span>
        <span className="bf-plan__eerste-naam">{eersteWorkoutNaam(data)}</span>
        <span className="bf-plan__eerste-details">{details.join(' · ')}</span>
      </div>
      <span className="bf-plan__kopje">Zo halen we je doel</span>
      <ul className="bf-plan__regels">
        {zoHalenWeJeDoel(data).map((r) => (
          <li key={r.titel} className="bf-plan__regel">
            <RegelIcoon soort={r.icoon} />
            <span>
              <strong>{r.titel}</strong>
              <span className="bf-plan__regel-tekst">{r.tekst}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
