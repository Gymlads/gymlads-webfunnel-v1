import { useMemo } from 'react'
import type { OnboardingData } from '../types'

export type StepId =
  | 'goal'
  | 'gender'
  | 'age'
  | 'info-personalization'
  | 'info-consistency'
  | 'challenge'
  | 'experience'
  | 'doel-kiezen'
  | 'doel-oefening'
  | 'doel-getal'
  | 'gewicht'
  | 'lengte'
  | 'info-experience'
  | 'info-goals'
  | 'info-schedule'
  | 'frequency'
  | 'duration'
  | 'muscle-focus'
  | 'location'
  | 'gym-equipment'
  | 'gym-days'
  | 'home-days'
  | 'equipment'
  | 'info-feedback'
  | 'laadscherm'
  | 'plan-ready'
  | 'email'
  | 'doelscherm'
  | 'paywall'

// Geslacht, leeftijd, dan doel (Roel 21-10-2026: volgorde niet omdraaien).
// Lengte en gewicht vragen we niet meer in de webfunnel (v3). Vanaf 27-10
// dezelfde vragen als de app (2.2.6): geen algemene trainingsdagen en geen
// dagelijkse activiteit meer; dagen per locatie, kleine sportschool met toestellen.
const BASE_STEPS: StepId[] = [
  'gender',
  'age',
  'goal',
  'info-personalization',
  'info-consistency',
  'challenge',
  'experience',
  'info-experience',
  'info-goals',
  'frequency',
  'duration',
  'muscle-focus',
  'location',
]

// E-mailstap (sinds 21-10) staat uit sinds 20-11-2026 (Roel): 20% haakte daar
// af. Stripe vraagt het e-mailadres nu zelf, net als in oktober. Weer aanzetten:
// EMAILSTAP_AAN op true. Op die plek staat nu het scherm "Zo haal jij je doel".
export const EMAILSTAP_AAN = true // EV terug in de basisflow (Roel 15-12-2026)

// Laadscherm "We maken jouw plan" vóór "Jouw persoonlijk plan staat klaar"
// (briefing activatie na betaling, hoofdstuk 6). Gaat live als losse test na
// de gratis proef: dan WEB_LAADSCHERM_AAN op true. Tot die tijd alleen te zien
// met ?laadscherm=1 in de link (voor de testlink), dat geldt dan voor dit tabblad.
export const WEB_LAADSCHERM_AAN = true  // live 26-11-2026 (Roel)

const LAADSCHERM_KEY = 'gl_laadscherm'

export function laadschermAan(): boolean {
  if (WEB_LAADSCHERM_AAN) return true
  try {
    if (new URLSearchParams(window.location.search).get('laadscherm') === '1') {
      sessionStorage.setItem(LAADSCHERM_KEY, '1')
      return true
    }
    return sessionStorage.getItem(LAADSCHERM_KEY) === '1'
  } catch {
    return false
  }
}

function tailSteps(): StepId[] {
  return [
    'info-schedule',
    'info-feedback',
    'doelscherm',
    ...(laadschermAan() ? (['laadscherm'] as StepId[]) : []),
    // EV (basisflow 15-12): e-mailvraag na het laadscherm, vóór "Jouw plan staat klaar"
    ...(EMAILSTAP_AAN ? (['email'] as StepId[]) : []),
    'plan-ready',
    'paywall',
  ]
}

// Zelfde vertakking als de app (locatie.tsx): grote sportschool -> dagen;
// kleine -> toestellen, dagen; thuis -> dagen, apparatuur; beide -> thuisdagen,
// sportschooldagen, apparatuur.
function getConditionalSteps(data: OnboardingData): StepId[] {
  switch (data.locatie_training) {
    case 'Sportschool':
      return data.soort_sportschool === 'klein' ? ['gym-equipment', 'gym-days'] : ['gym-days']
    case 'Thuis':
      return ['home-days', 'equipment']
    case 'Beide':
      return ['home-days', 'gym-days', 'equipment']
    default:
      return []
  }
}

// Doel meteen na het hoofddoel, zonder dubbele vraag (Roel, 12 nov): het
// hoofddoel bepaalt het soort doel, we vragen alleen nog het getal.
export const DOEL_STAPPEN: StepId[] = ['doel-kiezen', 'doel-oefening', 'doel-getal']

// Doel automatisch (Roel 28-11-2026, plan "doel in de funnel" v2): de quiz
// vraagt geen kilo's of oefening meer. De coach in de app zet het standaard-
// doel klaar op basis van het hoofddoel (onboarding.doel + geslacht + focus).
// Gaat live tegelijk met de app-versie die dat doet: dan DOEL_AUTOMATISCH op
// true. Tot die tijd alleen te zien met ?doel=auto (geldt voor dit tabblad).
export const DOEL_AUTOMATISCH = true

const DOEL_AUTO_KEY = 'gl_doel_auto'

export function doelAutomatisch(): boolean {
  if (DOEL_AUTOMATISCH) return true
  try {
    if (new URLSearchParams(window.location.search).get('doel') === 'auto') {
      sessionStorage.setItem(DOEL_AUTO_KEY, '1')
      return true
    }
    return sessionStorage.getItem(DOEL_AUTO_KEY) === '1'
  } catch {
    return false
  }
}

// Gewicht terug in de quiz (Roel 30-11-2026): bij doel automatisch één snelle
// vraag "Hoeveel weeg je nu?" direct na het hoofddoel, voor elk doel. Gaat als
// onboarding.gewicht mee (Stripe-metadata -> n8n); de app zet daarmee meteen
// het kilo-doel en het caloriedoel klaar.
function getDoelSteps(data: OnboardingData): StepId[] {
  if (doelAutomatisch()) return ['gewicht', 'lengte'] // lengte terug (Roel 15-12): kcal-doel klopt meteen
  switch (data.doel) {
    case 'Afvallen':
      return ['doel-getal']
    // Spieropbouw / Beter figuur: geen getal-scherm meer (Roel, 24-11).
    case 'Kracht opbouwen':
      return ['doel-oefening', 'doel-getal']
    default:
      return []
  }
}

export function buildStepList(data: OnboardingData): StepId[] {
  const i = BASE_STEPS.indexOf('goal') + 1
  // Doel automatisch: ook geen focusvraag (Roel 28-11). Beter figuur krijgt
  // vanzelf billen/benen, de rest een gebalanceerd schema (kiesHoofddoel).
  const basis = doelAutomatisch() ? BASE_STEPS.filter((s) => s !== 'muscle-focus') : BASE_STEPS
  return [
    ...basis.slice(0, i),
    ...getDoelSteps(data),
    ...basis.slice(i),
    ...getConditionalSteps(data),
    ...tailSteps(),
  ]
}

export function shouldShowProgress(stepId: StepId): boolean {
  if (stepId === 'plan-ready' || stepId === 'email' || stepId === 'paywall' || stepId === 'laadscherm') {
    return false
  }

  return !stepId.startsWith('info-')
}

export function useOnboardingSteps(data: OnboardingData, currentStepId: StepId) {
  const steps = useMemo(
    () => buildStepList(data),
    [data.locatie_training, data.soort_sportschool, data.doel, data.geslacht],
  )

  const currentIndex = steps.indexOf(currentStepId)
  const progressSteps = steps.filter(
    (s) => !s.startsWith('info-') && s !== 'plan-ready' && s !== 'email' && s !== 'paywall',
  )
  const progressIndex = progressSteps.indexOf(currentStepId)

  return {
    steps,
    currentIndex,
    progress: {
      current: progressIndex >= 0 ? progressIndex + 1 : 0,
      total: progressSteps.length,
    },
    goNext: (stepId: StepId) => {
      const idx = steps.indexOf(stepId)
      return idx < steps.length - 1 ? steps[idx + 1] : stepId
    },
    goBack: (stepId: StepId) => {
      const idx = steps.indexOf(stepId)
      return idx > 0 ? steps[idx - 1] : stepId
    },
  }
}
