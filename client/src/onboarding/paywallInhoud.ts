// Alle teksten en keuzes van de paywall op één plek (v3, 21-10-2026).
// Punten met ⚠️ beslist Roel voordat dit live gaat (zie docs/paywall-v3.md).

/**
 * Prijsmodel jaar + maand (opdracht Roel 26-10-2026, docs/prijsmodel-jaar-maand.md).
 * Moet precies kloppen met wat Stripe afschrijft: jaar = Cloudflare-variabele
 * STRIPE_PRICE_ID (€99,99/jaar, 7 dagen proef), maand = STRIPE_PRICE_ID_MAAND
 * (€17,99/maand, geen proef). Geen kortingsbon meer.
 * Rekensom: 12 × €17,99 = €215,88, jaar is 53,7% goedkoper, dus "Bespaar 50%" klopt.
 */
/** Kwartaal alleen via Mollie (basisflow 15-12-2026). */
export type Plan = 'jaar' | 'kwartaal' | 'maand'

/**
 * Betaalde proefweek (Roel 29-10, advies Max): wie het jaar kiest, betaalt bij de
 * start eenmalig dit bedrag. Moet gelijk zijn aan PROEF_BEDRAG_CENT in
 * functions/api/[[path]].js (dat is wat Stripe echt afschrijft).
 */
export const PROEF_BEDRAG = '€1'

/**
 * Gratis of betaalde proefweek (Roel 23-11-2026: terug naar gratis).
 * false = 7 dagen gratis (€0 vandaag), true = proefweek voor PROEF_BEDRAG.
 * Moet gelijk staan aan BETAALDE_PROEF in functions/api/[[path]].js.
 * Terugzetten naar €1 = op beide plekken weer true.
 */
export const BETAALDE_PROEF: boolean = false

/** Standaard gekozen plan. Geen kop boven de paywall, net als de app (27-10). */
export const STANDAARD_PLAN: Plan = 'jaar'

export const PLANNEN: Record<
  Plan,
  {
    naam: string
    label: string | null
    prijs: string
    prijsEenheid: string
    onderPrijs: string
    /** Lime balk in de kaart als er een proef is (zoals de app, 28-10). */
    proef: string | null
    knop: string
    kleineTekst: string
  }
> = {
  jaar: {
    naam: 'Jaarabonnement',
    label: 'Bespaar 50%',
    // Prijs per dag, gelijk aan de app (Roel 28-10): €99,99 / 365 = €0,27
    prijs: '€0,27',
    prijsEenheid: '/ dag',
    onderPrijs: 'Daarna automatisch €99,99 per jaar',
    proef: BETAALDE_PROEF ? `7 dagen uitproberen voor ${PROEF_BEDRAG}!` : '7 dagen gratis uitproberen!',
    knop: 'GA VERDER',
    // ⚠️ Laten checken door een jurist (opdracht deel 4c)
    kleineTekst:
      `Vandaag betaal je ${BETAALDE_PROEF ? `${PROEF_BEDRAG} voor je proefweek` : '€0'}. Na 7 dagen betaal je €99,99 voor een jaar. Opzeggen kan altijd tijdens je proef. Na het eerste jaar is je abonnement maandelijks opzegbaar.`,
  },
  // Alleen voor de volledigheid van het type: de Stripe-paywall toont kwartaal niet.
  kwartaal: {
    naam: 'Kwartaalabonnement',
    label: null,
    prijs: '€0,44',
    prijsEenheid: '/ dag',
    onderPrijs: '€39,99 per 3 maanden',
    proef: null,
    knop: 'GA VERDER',
    kleineTekst: '',
  },
  maand: {
    naam: 'Maandabonnement',
    label: null,
    // 12 × €17,99 / 365 = €0,59
    prijs: '€0,59',
    prijsEenheid: '/ dag',
    onderPrijs: '€17,99 per maand · geen proefperiode',
    proef: null,
    knop: 'GA VERDER',
    kleineTekst: 'Je betaalt vandaag €17,99, daarna elke maand. Elke maand opzegbaar.',
  },
}

/**
 * Welke opbouw het koopblok bovenaan (en halverwege) heeft.
 * - 'een-plan' (Roel 10-11-2026): terug naar de oude opbouw van vóór 29-10. Eén kop,
 *   één jaarplan, één grote knop. Geen jaar/maand-keuze in beeld.
 * - 'plankeuze' (26-10 t/m 10-11): "Kies jouw plan" met jaar én maand.
 * Terugzetten = deze ene regel weer op 'plankeuze' zetten. De werking eronder is in
 * beide versies gelijk: zelfde Stripe-prijs, checkout en tracking.
 */
export const PAYWALL_VERSIE: 'een-plan' | 'plankeuze' = 'een-plan'

/** Teksten van het koopblok in de versie 'een-plan' (letterlijk uit de opdracht van Roel, 10-11). */
export const EEN_PLAN = {
  // Gratis proef duidelijker (Roel 7-12, opdracht v2, mockup v15)
  kop: BETAALDE_PROEF ? `Start vandaag voor ${PROEF_BEDRAG},-` : 'Probeer vandaag voor €0',
  sub: BETAALDE_PROEF
    ? `Probeer Gymlads 7 dagen voor ${PROEF_BEDRAG}. Niet overtuigd dat dit je progressie versnelt? Annuleer en je betaalt niets meer.`
    : 'De eerste 7 dagen zijn gratis. Opzeggen kan altijd.',
  // Echte App Store-score NL (15-12: 5,0), zelfde tekst als de app (laadscherm). Was '4.8/5.0' zonder bron.
  score: '5,0 in de App Store',
  workouts: '10.000+ workouts',
  badge: 'EINDEJAARSACTIE: BESPAAR 50%',
  // €99,99 / 365 = €0,27
  prijs: '€ 0,27',
  prijsEenheid: '/ dag',
  planNaam: 'Jaarabonnement:',
  // Echte maandprijs × 12: 12 × €17,99 = €215,88 (Roel 11-11)
  oudePrijs: '€ 215,88',
  nieuwePrijs: '€ 99,99 / jaar',
  knop: BETAALDE_PROEF ? `CLAIM JOUW 7 DAGEN VOOR ${PROEF_BEDRAG}` : 'PROBEER 7 DAGEN GRATIS',
  kleineTekst: `Vandaag betaal je ${BETAALDE_PROEF ? PROEF_BEDRAG : '€0'}. Na 7 dagen betaal je €99,99 voor een jaar. Opzeggen kan altijd tijdens de proef, in je account. Eindejaarsactie geldt t/m 31 december.`,
}

/**
 * ⚠️ Upsell op de bedankpagina (Roel 29-10, advies Max, ontwerp A uit
 * ideeen/voedingsschema/upsell-varianten.png): het Voedingsschema,
 * €4,99 per maand (thread "Maaltijdplan als maandelijkse upsell"). Staat uit tot
 * STRIPE_PRICE_ID_UPSELL in Cloudflare staat; dat gebeurt pas als het
 * voedingsschema in de app zit. Prijs moet gelijk zijn aan die Stripe-prijs.
 */
export const UPSELL = {
  bovenregel: 'Je proefweek is gestart',
  kop: 'Haal meer uit je training met het juiste eten',
  label: 'NIEUW',
  icoon: '🥗',
  titel: 'Voedingsschema',
  ondertitel: 'Elke week een menu op maat',
  voorbeeldKop: 'Voorbeeld: jouw dinsdag',
  voorbeeld: [
    { icoon: '🥣', naam: 'Kwark met havermout en bessen', kcal: 410 },
    { icoon: '🌯', naam: 'Wraps met kip en hummus', kcal: 560 },
    { icoon: '🍗', naam: 'Kip teriyaki met rijst', kcal: 595 },
  ],
  voordelen: [
    'Precies jouw calorieën en eiwit, uitgerekend',
    'Recepten en boodschappenlijst per week',
    'Afvinken en je ziet het in je dagboek',
  ],
  prijs: '€4,99',
  prijsEenheid: '/maand',
  opzegbaar: 'Maandelijks opzegbaar',
  // Geen vinkje (Roel 29-10): de knop zelf zegt "direct", en één regel eronder
  // over het herroepingsrecht. Klik = direct_start in de Stripe-metadata.
  knop: 'START DIRECT VOOR €4,99',
  kleineTekst: 'Je voedingsschema start meteen. Daardoor vervalt je recht om binnen 14 dagen te herroepen.',
  nee: 'Nee, ik eet zonder plan',
  gelukt: 'Je voedingsschema is toegevoegd!',
}

/** Sterker-garantie (Roel 28-10), zelfde tekst als de app; voorwaarden op gymlads.nl. */
export const GARANTIE = {
  titel: 'Sterker in 8 weken, gegarandeerd',
  /** Eén regel direct onder de knop; bovenaan stond hij niet mooi (Roel 28-10). */
  kort: 'Garantie: volg je plan en word sterker binnen 8 weken, of je geld terug.',
  tekst: 'Volg je plan met je AI-coach. Word je niet sterker? Dan krijg je al je geld terug.',
}

export const FAQ_GARANTIE =
  'Volg je 8 weken je schema (minstens 90% van je workouts helemaal af), log je eten op 5 dagen per week en weeg je minstens 4 keer per week? Dan word je sterker: meer gewicht, meer herhalingen of meer sets dan in week 1. Lukt dat niet, mail dan binnen 14 dagen na week 8 naar info@gymlads.nl en je krijgt terug wat je hebt betaald. De volledige voorwaarden staan in artikel 18 van onze algemene voorwaarden.'

export const FAQ_PROEF = BETAALDE_PROEF
  ? `Kies je het jaarabonnement, dan probeer je Gymlads 7 dagen voor ${PROEF_BEDRAG}. Die ${PROEF_BEDRAG} betaal je vandaag. Zeg je op tijdens je proef, dan betaal je verder niks. Zeg je niet op, dan betaal je na 7 dagen €99,99 voor een jaar.`
  : 'Kies je het jaarabonnement, dan probeer je Gymlads 7 dagen gratis. Vandaag betaal je €0. Zeg je op tijdens je proef, dan betaal je niks. Zeg je niet op, dan betaal je na 7 dagen €99,99 voor een jaar. Betaal je met iDEAL, dan vraagt je bank eenmalig €0,01 om je rekening te koppelen.'

export const FAQ_VERSCHIL =
  `Met het jaarabonnement probeer je Gymlads eerst 7 dagen ${BETAALDE_PROEF ? `voor ${PROEF_BEDRAG}` : 'gratis'}, en betaal je daarna €99,99 per jaar. Dat is €8,33 per maand. Met het maandabonnement betaal je €17,99 per maand, zonder proefperiode, en zeg je elke maand op.`

/**
 * Teksten voor bezoekers die via Mollie betalen (MOLLIE_AANDEEL in Cloudflare, Roel 14-12-2026).
 * Bij Mollie start de proef met €1 (Roel 14-12): Mollie toont pas vanaf €0,02 alle
 * betaalmethodes (ook Bancontact), en dan is €1 eerlijker uit te leggen dan €0,02.
 * Mollie vraagt zelf geen e-mailadres. Is het al bekend (e-mailstap in de quiz), dan staat er
 * geen e-mailveld op de paywall (Roel 15-12); anders nog wel, als vangnet.
 */
export const MOLLIE = {
  // Zelfde teksten als de live Stripe-paywall, met €1 (Roel 15-12: "zoals die werkte, met de huidige teksten").
  kop: `Probeer vandaag voor ${PROEF_BEDRAG}`,
  // Basisflow 15-12 (betaalscherm 22, variant B2)
  sub: 'Train 7 dagen met jouw persoonlijke plan. Opzeggen kan altijd.',
  // Gewone schrijfwijze, zoals alle knoppen in de funnel (Roel 15-12: consistent)
  knop: `Probeer 7 dagen voor ${PROEF_BEDRAG}`,
  emailLabel: 'Je e-mailadres (hiermee log je in de app in)',
  emailFout: 'Vul een geldig e-mailadres in, bijvoorbeeld naam@gmail.com.',
  // Basisflow 15-12: drie plannen, elk met een proefweek van €1 (feitelijk gelijk aan de Mollie-plannen).
  faqProef: `Je probeert Gymlads 7 dagen voor ${PROEF_BEDRAG}, bij elk abonnement. Die ${PROEF_BEDRAG} betaal je vandaag. Zeg je op tijdens je proefweek, dan betaal je verder niks. Zeg je niet op, dan loopt na 7 dagen het abonnement dat je kiest: €99,99 per jaar, €39,99 per 3 maanden of €17,99 per maand.`,
  faqVerschilVraag: 'Wat is het verschil tussen de abonnementen?',
  // Paywall v14 (Roel 15-12): tweede blok onderaan
  onderKop: 'Kies jouw plan',
  onderSub: `Train 7 dagen voor ${PROEF_BEDRAG} met jouw persoonlijke plan. Opzeggen kan altijd.`,
  // Regel onder de knop (Mac-advies 15-12): bedrag volgt het gekozen plan
  naKnop: (daarna: string) => `Vandaag ${PROEF_BEDRAG}. Na 7 dagen ${daarna}. Gratis opzeggen kan tijdens de eerste 7 dagen.`,
  faqVerschil: `Bij alle drie probeer je Gymlads eerst 7 dagen voor ${PROEF_BEDRAG}. Daarna betaal je €99,99 per jaar (€8,33 per maand), €39,99 per 3 maanden (€13,33 per maand) of €17,99 per maand. Hoe langer je kiest, hoe minder je per maand betaalt.`,
  faqOpzeggen: 'Dat doe je zelf in de app: Profiel > tandwiel (Instellingen) > Abonnement opzeggen. Mailen naar info@gymlads.nl kan ook. Zeg je op tijdens je proefweek, dan betaal je verder niks. Daarna loopt je abonnement tot het einde van de periode die je al betaald hebt.',
}

/**
 * ⚠️ Logo's onder de knop: alleen methodes die echt aanstaan in Stripe.
 * Volgorde = volgorde van tonen.
 */
/** Mollie bij de €1-start (API 15-12, sequenceType first): iDEAL, Bancontact, Apple Pay, kaart. Google Pay loopt bij Mollie via 'creditcard' en staat aan (Roel 15-12: Bancontact erbij voor België). */
export const BETAALMETHODES_MOLLIE: Array<'ideal' | 'bancontact' | 'applepay' | 'googlepay' | 'visa' | 'mastercard'> = ['ideal', 'bancontact', 'applepay', 'googlepay', 'visa', 'mastercard']

export const BETAALMETHODES: Array<'ideal' | 'applepay' | 'googlepay' | 'visa' | 'mastercard'> = [
  'ideal',
  'applepay',
  'googlepay',
  'visa',
  'mastercard',
]

// Letterlijk van Roel (21-10-2026)
export const VOORDELEN = [
  'Je eigen AI-coach, die je helpt bij elke training en al je vragen',
  'Een schema op maat voor jouw doel en niveau',
  'Elke week wordt je plan bijgestuurd op basis van jouw voortgang',
  'Alles in één app: training, voeding en voortgang',
]

/** Letterlijk uit de App Store; geen woorden veranderen. */
// Avatars: foto's aangeleverd door Roel (assets/lid-*.jpg).
export const REVIEWS = [
  {
    avatar: 'gijs',
    titel: 'Flinke progressie',
    tekst:
      'Het zorgt ervoor dat ik consistent blijf en ik mezelf accountable voel om het beste uit de gym te halen. Gebruik het nu iets langer dan 3 maanden, en al mijn lifts zijn beter geworden qua kracht.',
    naam: 'Gijs',
  },
  {
    avatar: 'bjarne',
    titel: 'Precies wat ik zocht',
    tekst:
      'De app is een personal trainer maar dan betaalbaar. Instructies en uitleg is duidelijk en helpt me goed om af te vallen en sterker te worden',
    naam: 'Bjarne',
  },
  {
    avatar: 'luuk',
    titel: 'Prima app',
    tekst: 'Duidelijk en overzichtelijk, geeft ook goede feedback.',
    naam: 'Luuk',
  },
]

/**
 * ⚠️ App Store-score. Nu 5,0 uit 5 beoordelingen. null = niet tonen.
 * Nooit de score zonder het aantal.
 */
export const APP_STORE_SCORE: { score: string; aantal: number } | null = null

/** ⚠️ Moet overal hetzelfde zijn (gymlads.nl zegt "1.000+ gebruikers"). */
export const AANTAL_SPORTERS = '1.000+'

export const VOORWAARDEN_URL = 'https://gymlads.nl/algemene-voorwaarden'
export const PRIVACY_URL = 'https://gymlads.nl/privacy-policy'
export const APP_STORE_URL = 'https://apps.apple.com/nl/app/gymlads/id6763741678'
export const GOOGLE_PLAY_URL = 'https://play.google.com/store/apps/details?id=com.gymlads.app'

/**
 * Betaalscherm 22 met 3 plannen (basisflow 15-12-2026, variant B2). Alleen bij Mollie.
 * Alle plannen: 7 dagen voor €1, daarna het bedrag. Bedragen moeten gelijk zijn aan de
 * Edge Function mollie (PLANNEN: jaar 9999, kwartaal 3999, maand 1799).
 */
export const MOLLIE_PLANNEN: ReadonlyArray<{
  id: Plan
  naam: string
  oud?: string
  regel: string
  perMaand: string
  perDag: string
  /** Voor de regel onder de knop: 'Vandaag €1. Na 7 dagen <daarna>, tot je opzegt.' */
  daarna: string
}> = [
  { id: 'jaar', naam: 'Jaar', oud: '€ 215,88', regel: '€ 99,99 per jaar', perMaand: '€ 8,33', perDag: '€ 0,27 per dag', daarna: '€99,99 per jaar' },
  { id: 'kwartaal', naam: 'Kwartaal', regel: '€ 39,99 per 3 maanden', perMaand: '€ 13,33', perDag: '€ 0,44 per dag', daarna: '€39,99 per 3 maanden' },
  { id: 'maand', naam: 'Maand', regel: '€ 17,99 per maand', perMaand: '€ 17,99', perDag: '€ 0,59 per dag', daarna: '€17,99 per maand' },
]

/** Eindejaarsactie-badge + doorgestreept bedrag op de jaarkaart t/m 31-12-2026 (Nederlandse tijd). */
export function eindejaarsactieLoopt(nu = new Date()): boolean {
  return nu.getTime() < Date.parse('2027-01-01T00:00:00+01:00')
}
