import { isGeldigEmail } from './EmailStap'
import { MailTip } from './MailTip'
import { useState } from 'react'
import { ArrowRight, Check, ChevronDown, Gift, Star, X } from 'lucide-react'
import PaymentLogos from './components/PaymentLogos'
import { eersteJaarPrijs, useUitnodiging } from '../trainSamen'
import { creatorPrijzen, pasCreatorCodeToe, useCreator, verwijderCreatorCode } from '../creator'
import { huidigeHerkomst } from '../analytics/herkomst'
import {
  AANTAL_SPORTERS,
  EEN_PLAN,
  PAYWALL_VERSIE,
  APP_STORE_SCORE,
  APP_STORE_URL,
  GOOGLE_PLAY_URL,
  FAQ_PROEF,
  FAQ_VERSCHIL,
  MOLLIE,
  PLANNEN,
  MOLLIE_PLANNEN,
  eindejaarsactieLoopt,
  PRIVACY_URL,
  type Plan,
  REVIEWS,
  VOORDELEN,
  VOORWAARDEN_URL,
} from './paywallInhoud'
import vlagImage from './assets/gymlads-vlag.png'
import lid1 from './assets/lid-1.jpg'
import lid2 from './assets/lid-2.jpg'
import lid3 from './assets/lid-3.jpg'
import lid4 from './assets/lid-4.jpg'
import lid5 from './assets/lid-5.jpg'
import lid6 from './assets/lid-6.jpg'

// Foto's aangeleverd door Roel (21-10-2026)
const AVATARS: Record<string, string> = { gijs: lid1, bjarne: lid2, luuk: lid4 }
const LEDEN = [lid1, lid3, lid5, lid2, lid6]

export type CtaPositie = 'boven' | 'onder'

interface PaywallProps {
  onCheckout: (positie: CtaPositie) => void
  /** Welke knop bezig is (null = geen). Beide knoppen staan dan uit. */
  bezig: CtaPositie | null
  /** Foutmelding, getoond bij de knop waarop getikt werd. */
  fout: { positie: CtaPositie; tekst: string } | null
  /** Gekozen plan; boven en onder delen dezelfde keuze. */
  plan: Plan
  onKiesPlan: (plan: Plan, positie: CtaPositie) => void
  /** Betaalpartij van deze bezoeker. Mollie: €1-teksten en een e-mailveld. */
  provider?: 'stripe' | 'mollie'
  email?: string
  onEmail?: (email: string) => void
  /** Foutmelding bij het e-mailveld (alleen Mollie). */
  emailFout?: string | null
  /** Bij welke knop de e-mailfout hoort (als er geen e-mailveld is). */
  emailFoutPositie?: CtaPositie | null
  /** Was het e-mailadres al bekend toen de paywall openging? Dan geen e-mailveld. */
  emailVooraf?: boolean
  /** "Bedoel je ...?" onder het mailveld (opdracht mailadres-controle v1). */
  mailTip?: string | null
  onMailTip?: (adres: string) => void
  onEmailVerlaten?: () => void
}

/** E-mailveld op de paywall: alleen bij Mollie (die vraagt het zelf niet). */
function MollieEmail({ positie, email, onEmail, emailFout, mailTip, onMailTip, onEmailVerlaten }: BlokProps) {
  const id = `paywall-email-${positie}`
  return (
    <div className="paywall__email">
      <label className="email-stap__label" htmlFor={id}>
        {MOLLIE.emailLabel}
      </label>
      <input
        id={id}
        className={`onboarding__text-input email-stap__input${emailFout ? ' email-stap__input--fout' : ''}`}
        type="email"
        inputMode="email"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder="jij@voorbeeld.nl"
        value={email ?? ''}
        onChange={(e) => onEmail?.(e.target.value)}
        onBlur={() => onEmailVerlaten?.()}
        aria-invalid={emailFout ? true : undefined}
      />
      <MailTip tip={mailTip ?? null} onKies={(adres) => onMailTip?.(adres)} />
      {emailFout && (
        <p className="email-stap__fout" role="alert">
          {emailFout}
        </p>
      )}
    </div>
  )
}

const PLAN_VOLGORDE: Plan[] = ['jaar', 'maand']

// Plankeuze (Roel 26-10): twee kaarten onder elkaar, jaar bovenaan en standaard
// gekozen. Knop en kleine tekst wisselen mee met de keuze.
function BetaalblokKeuze(props: PaywallProps & { positie: CtaPositie }) {
  const { positie, onCheckout, bezig, fout, plan, onKiesPlan } = props
  const ditBlokBezig = bezig === positie
  const gekozen = PLANNEN[plan]
  return (
    <section className="paywall__plan" aria-label="Kies jouw plan">
      <h2 className="paywall__plan-title">Kies jouw plan</h2>

      <div className="paywall__offers" role="radiogroup" aria-label="Abonnement">
        {PLAN_VOLGORDE.map((id) => {
          const p = PLANNEN[id]
          const aan = plan === id
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={aan}
              className={`paywall__offer paywall__offer--${id}${aan ? ' paywall__offer--aan' : ''}`}
              onClick={() => onKiesPlan(id, positie)}
              disabled={bezig !== null}
              data-plan={id}
            >
              {p.label && <span className="paywall__offer-badge paywall__offer-badge--hoek">{p.label}</span>}
              <span className="paywall__offer-top">
                <span className="paywall__offer-name">{p.naam}</span>
                <span className="paywall__radio" aria-hidden="true">
                  {aan && <Check size={14} strokeWidth={3.5} />}
                </span>
              </span>
              <span className="paywall__offer-daily">
                {p.prijs}
                <span> {p.prijsEenheid}</span>
              </span>
              {p.proef && (
                <span className="paywall__offer-proef">
                  <Gift size={15} strokeWidth={2.5} aria-hidden="true" />
                  {p.proef}
                </span>
              )}
              <span className="paywall__offer-trial">{p.onderPrijs}</span>
            </button>
          )
        })}
      </div>

      <p className="paywall__smallprint">{gekozen.kleineTekst}</p>

      {props.provider === 'mollie' && !props.emailVooraf && <MollieEmail {...props} />}
      {fout?.positie === positie && <div className="onboarding__error">{fout.tekst}</div>}
      {/* E-mail al bekend (geen veld): melding zoals "al een abonnement" dan hier, anders zie je niets (Roel 16-12) */}
      {props.provider === 'mollie' && props.emailVooraf && props.emailFout && props.emailFoutPositie === positie && <div className="onboarding__error" role="alert">{props.emailFout}</div>}
      <button
        type="button"
        className={`onboarding__btn paywall__cta${ditBlokBezig ? ' paywall__cta--bezig' : ''}`}
        onClick={() => onCheckout(positie)}
        disabled={bezig !== null}
        aria-busy={ditBlokBezig}
        data-cta-positie={positie}
        data-plan={plan}
      >
        {ditBlokBezig ? (
          <>
            <span className="paywall__spinner" aria-hidden="true" />
            Even geduld…
          </>
        ) : (
          gekozen.knop
        )}
      </button>
      <PaymentLogos />
    </section>
  )
}

type BlokProps = PaywallProps & { positie: CtaPositie }

/** Koopblok volgens PAYWALL_VERSIE (zie paywallInhoud.ts). Boven en halverwege gelijk. */
function Betaalblok(props: BlokProps) {
  return PAYWALL_VERSIE === 'een-plan' ? <BetaalblokEenPlan {...props} /> : <BetaalblokKeuze {...props} />
}

// Betaalscherm 22, basisflow 15-12-2026 (variant B2): drie plannen onder elkaar, jaar vooraf
// gekozen. Hele kaart is klikbaar. Badge + doorgestreept bedrag alleen op jaar, t/m 31-12.
function MolliePlannen({ plan, positie, onKiesPlan }: BlokProps) {
  const actie = eindejaarsactieLoopt()
  // Eigen creatorprogramma: alleen iets te zien als de server zegt dat het aan staat
  const { creator } = useCreator(true)
  const pct = creator?.kortingProcent ?? 0
  return (
    <div className="mplan">
      {positie === 'boven' && <span className="mplan__kopje">Kies je plan</span>}
      <div className="mplan__lijst" role="radiogroup" aria-label="Kies je plan">
        {MOLLIE_PLANNEN.map((p) => {
          const aan = plan === p.id
          const korting = creator ? creatorPrijzen(p.id as 'jaar' | 'kwartaal' | 'maand', pct) : null
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={aan}
              data-plan={p.id}
              className={`mplan__kaart${aan ? ' mplan__kaart--aan' : ''}`}
              onClick={() => onKiesPlan(p.id, positie)}
            >
              {p.id === 'jaar' && actie && <span className="mplan__badge">{EEN_PLAN.badge}</span>}
              <span className={`mplan__bol${aan ? ' mplan__bol--aan' : ''}`} aria-hidden="true" />
              <span className="mplan__links">
                <span className="mplan__naam">{p.naam}</span>
                {korting ? (
                  <span className="mplan__regel mplan__regel--korting">
                    <s>{korting.normaal}</s> <strong>{korting.prijs}</strong>
                  </span>
                ) : (
                  <span className="mplan__regel">
                    {p.oud && actie && <s>{p.oud}</s>} {p.regel}
                  </span>
                )}
              </span>
              <span className="mplan__rechts">
                <span className="mplan__maand">
                  {korting ? korting.perMaand : p.perMaand}
                  <small> /mnd</small>
                </span>
                {/* Met korting hier de periode waarvoor hij geldt; de kaart blijft even hoog */}
                <span className="mplan__dag">{korting ? korting.periode : p.perDag}</span>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * Onder de knop (zodat de knop op zijn plek blijft), één plek met drie standen:
 * linkje "Heb je een code?" -> invulveld -> "SANNE · 10% korting toegepast".
 */
function CreatorOnderKnop({ plan, positie }: BlokProps) {
  const { aan, creator } = useCreator(true)
  const [open, setOpen] = useState(false)
  const [waarde, setWaarde] = useState('')
  const [bezig, setBezig] = useState(false)
  const [fout, setFout] = useState(false)
  if (!aan) return null
  const gekozen = MOLLIE_PLANNEN.find((p) => p.id === plan) ?? MOLLIE_PLANNEN[0]

  if (creator) {
    return (
      <div className="mplan__onder">
        <div className="mplan__bon mplan__bon--aan" data-creator={creator.code}>
          <span className="mplan__bon-vink" aria-hidden="true">
            <Check size={14} strokeWidth={3.5} />
          </span>
          <span className="mplan__bon-tekst">
            <strong>{creator.code}</strong>
            <span>
              {creator.kortingProcent}% korting{creator.naam ? ` van ${creator.naam}` : ''} toegepast
            </span>
          </span>
          {creator.via === 'code' && (
            <button
              type="button"
              className="mplan__bon-weg"
              aria-label="Code verwijderen"
              onClick={() => {
                setOpen(false)
                void verwijderCreatorCode()
              }}
            >
              <X size={16} strokeWidth={2.5} />
            </button>
          )}
        </div>
        <p className="mplan__creator-na">
          De korting geldt voor je eerste betaling na de proefweek. Daarna {gekozen.daarna}.
        </p>
      </div>
    )
  }

  // Advertentiebezoekers zien de paywall zoals altijd
  if (huidigeHerkomst()) return null

  if (!open) {
    return (
      <div className="mplan__onder">
        <button type="button" className="mplan__code-link" onClick={() => setOpen(true)} data-creator-code="open">
          Heb je een code?
        </button>
      </div>
    )
  }

  const id = `paywall-code-${positie}`
  const toepassen = async () => {
    if (bezig || !waarde.trim()) return
    setBezig(true)
    setFout(false)
    const gelukt = await pasCreatorCodeToe(waarde)
    setBezig(false)
    if (gelukt) {
      setOpen(false)
      setWaarde('')
    } else setFout(true)
  }
  return (
    <div className="mplan__onder">
      <div className={`mplan__bon${fout ? ' mplan__bon--fout' : ''}`}>
        <input
          id={id}
          className="mplan__bon-veld"
          aria-label="Kortingscode"
          value={waarde}
          onChange={(e) => {
            setWaarde(e.target.value.toUpperCase())
            setFout(false)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void toepassen()
          }}
          autoFocus
          autoCapitalize="characters"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          maxLength={20}
          placeholder="Kortingscode"
        />
        <button type="button" className="mplan__bon-knop" aria-label="Code toepassen" onClick={() => void toepassen()} disabled={bezig || !waarde.trim()}>
          {bezig ? <span className="paywall__spinner" aria-hidden="true" /> : <ArrowRight size={18} strokeWidth={2.75} />}
        </button>
      </div>
      {fout && (
        <p className="mplan__code-fout" role="alert">
          Deze code kennen we niet.
        </p>
      )}
    </div>
  )
}

// Oude opbouw terug (Roel 10-11, voorbeeld VOORSTEL-v7): één kop, één jaarplan, één knop.
// Alleen tekst en opmaak: de knop roept dezelfde onCheckout aan als "GA VERDER" met
// het jaar gekozen (plan staat standaard op 'jaar' en is hier niet te wisselen).
function BetaalblokEenPlan(props: BlokProps) {
  const { positie, onCheckout, bezig, fout, plan, provider } = props
  const mollie = provider === 'mollie'
  const ditBlokBezig = bezig === positie
  // Train samen: via de link van een maat korting op het eerste jaar
  const uitnodiging = useUitnodiging()
  const metKorting = uitnodiging ? eersteJaarPrijs(uitnodiging.kortingProcent) : null
  return (
    <section className={`paywall__een paywall__een--${positie}`} aria-label="Start je proefweek">
      {positie === 'boven' ? (
        <>
          {/* Paywall v14 (Roel 15-12): klein logo bovenaan */}
          <img src={vlagImage} alt="Gymlads" className="paywall__logo" width={40} height={40} />
          <h2 className="paywall__een-kop">{mollie ? MOLLIE.kop : EEN_PLAN.kop}</h2>
          <p className="paywall__een-sub">{mollie ? MOLLIE.sub : EEN_PLAN.sub}</p>
          <ScoreRegel />
        </>
      ) : (
        <>
          <h2 className="paywall__h2 paywall__h2--groot">{MOLLIE.onderKop}</h2>
          <p className="paywall__een-sub">{mollie ? MOLLIE.onderSub : EEN_PLAN.sub}</p>
        </>
      )}

      {mollie && !uitnodiging ? (
        <MolliePlannen {...props} />
      ) : (
      <div className="paywall__een-plan" data-plan="jaar">
        {/* Eindejaarsactie-badge alleen t/m 31-12 (zelfde als Mollie-kaart); uitnodiging altijd */}
        {(uitnodiging || eindejaarsactieLoopt()) && (
        <span className="paywall__een-badge">
          {uitnodiging
            ? `${uitnodiging.voornaam ? `Uitgenodigd door ${uitnodiging.voornaam}` : 'Je bent uitgenodigd'}: -${uitnodiging.kortingProcent}% op je eerste jaar`
            : EEN_PLAN.badge}
        </span>
        )}
        <p className="paywall__een-prijs">
          {metKorting ? metKorting.perDag : EEN_PLAN.prijs}
          <span> {EEN_PLAN.prijsEenheid}</span>
        </p>
        <p className="paywall__een-regel">
          {metKorting ? (
            <>
              {EEN_PLAN.planNaam} <s>€ 99,99</s> <strong>{metKorting.jaar} eerste jaar</strong>
            </>
          ) : (
            <>
              {EEN_PLAN.planNaam} {eindejaarsactieLoopt() && <s>{EEN_PLAN.oudePrijs}</s>} <strong>{EEN_PLAN.nieuwePrijs}</strong>
            </>
          )}
        </p>
      </div>
      )}

      {mollie && !props.emailVooraf && <MollieEmail {...props} />}
      {fout?.positie === positie && <div className="onboarding__error">{fout.tekst}</div>}
      {mollie && props.emailVooraf && props.emailFout && props.emailFoutPositie === positie && <div className="onboarding__error" role="alert">{props.emailFout}</div>}
      <button
        type="button"
        className={`onboarding__btn paywall__cta paywall__een-knop${ditBlokBezig ? ' paywall__cta--bezig' : ''}`}
        onClick={() => onCheckout(positie)}
        disabled={bezig !== null}
        aria-busy={ditBlokBezig}
        data-cta-positie={positie}
        data-plan={plan}
      >
        {ditBlokBezig ? (
          <>
            <span className="paywall__spinner" aria-hidden="true" />
            Even geduld…
          </>
        ) : mollie ? (
          MOLLIE.knop
        ) : (
          EEN_PLAN.knop
        )}
      </button>
      {/* Drie stappen onder de knop i.p.v. de kleine tekst (Roel 7-12, mockup v15).
          Bij de €1-proef (Mollie) niet: Roel 14-12 "de stappen mogen eraf". */}
      {!mollie && (
        <div className="paywall__stappen">
          <div className="paywall__stap">
            <span className="paywall__stap-bol paywall__stap-bol--vol" aria-hidden="true" />
            <span>
              {/* Eerste regel nooit afbreken (Roel 7-12: op iPhone stond "Vul je" alleen) */}
              <span className="paywall__stap-heel">Vul je betaalgegevens in,</span>
              <br />
              vandaag betaal je €0
            </span>
          </div>
          <div className="paywall__stap">
            <span className="paywall__stap-bol" aria-hidden="true" />
            <span>Ontvang volledige toegang tot jouw persoonlijke{'\u00a0'}plan</span>
          </div>
          <div className="paywall__stap">
            <span className="paywall__stap-bol" aria-hidden="true" />
            <span>Niet tevreden? Zeg op vóór dag 7 en je betaalt{'\u00a0'}niets</span>
          </div>
        </div>
      )}
      <PaymentLogos kaal mollie={mollie} />
      {/* Onder de betaallogo's, zodat knop en logo's precies op hun plek blijven */}
      {mollie && !uitnodiging && <CreatorOnderKnop {...props} />}
    </section>
  )
}

// Vier vragen (Roel 21-10: er waren er te veel), plus maand/jaar (Roel 26-10).
// Garantie van de betaalpagina af (Roel 12-11); de voorwaarden zelf blijven. Overige vragen: mail, zie onder de FAQ.
const FAQ: Array<{ vraag: string; antwoord: React.ReactNode }> = [
  { vraag: 'Hoe werkt de proefweek?', antwoord: FAQ_PROEF },
  { vraag: 'Wat is het verschil tussen maand en jaar?', antwoord: FAQ_VERSCHIL },
  {
    vraag: 'Hoe zeg ik mijn abonnement op?',
    antwoord: (
      <>
        Stuur een mail naar <a href="mailto:info@gymlads.nl">info@gymlads.nl</a> met je
        e-mailadres. Doe dit uiterlijk 24 uur voor het einde van je proef, dan betaal je niks. Een
        maandabonnement zeg je op dezelfde manier op, elke maand.
      </>
    ),
  },
  {
    vraag: 'Hoe krijg ik toegang tot de app?',
    antwoord: (
      <>
        Na het starten van je proef download je de Gymlads-app (
        <a href={APP_STORE_URL} target="_blank" rel="noreferrer">
          App Store
        </a>{' '}
        /{' '}
        <a href={GOOGLE_PLAY_URL} target="_blank" rel="noreferrer">
          Google Play
        </a>
        ) en maak je een account aan met hetzelfde e-mailadres. Je plan staat dan voor je klaar.
      </>
    ),
  },
  {
    vraag: 'Werkt Gymlads ook als ik net begin?',
    antwoord:
      'Ja. Je schema wordt gemaakt op jouw niveau. Bij elke oefening staat uitleg, en twijfel je ergens over, dan vraag je het gewoon aan je coach in de app.',
  },
]

function ScoreRegel() {
  return (
    <p className="paywall__een-score">
      <Sterren />
      <span>
        {EEN_PLAN.score} • {EEN_PLAN.workouts}
      </span>
    </p>
  )
}

function Sterren() {
  return (
    <span className="paywall__stars" aria-label="5 van 5 sterren">
      {Array.from({ length: 5 }, (_, i) => (
        <Star key={i} size={18} strokeWidth={0} fill="currentColor" aria-hidden="true" />
      ))}
    </span>
  )
}

export default function Paywall(paywallProps: PaywallProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(null)
  // Vastgelegd bij openen: anders verdwijnt het veld al tijdens het typen.
  const [emailVooraf] = useState(() => isGeldigEmail(paywallProps.email ?? ''))
  const props = { ...paywallProps, emailVooraf }

  return (
    <div className="paywall">

      <Betaalblok {...props} positie="boven" />

      {/* 3. Wat krijg je (v14: zonder kader) */}
      <section className="paywall__blok">
        <h2 className="paywall__h2 paywall__h2--groot">Wat krijg je met Gymlads?</h2>
        <ul className="paywall__checks">
          {VOORDELEN.map((v) => (
            <li key={v}>
              <span className="paywall__check" aria-hidden="true">
                <Check size={14} strokeWidth={3.5} />
              </span>
              <span>{v}</span>
            </li>
          ))}
        </ul>
      </section>

      <hr className="paywall__lijn" />

      {/* 4. Reviews, met 1.000+ sporters erboven (v14: los blok halverwege weg) */}
      <section className="paywall__blok">
        <h2 className="paywall__h2 paywall__h2--groot">Wat zeggen sporters?</h2>
        <div className="paywall__leden-rij">
          <div className="paywall__leden" aria-hidden="true">
            {LEDEN.map((src) => (
              <img key={src} src={src} alt="" width={32} height={32} />
            ))}
          </div>
          <p className="paywall__leden-tekst">
            <strong>{AANTAL_SPORTERS}</strong> sporters gingen je voor
          </p>
        </div>
        <p className="paywall__leden-sub">Word lid en zet de eerste stap naar jouw doel! 🚀</p>
        {APP_STORE_SCORE && (
          <p className="paywall__score">
            ★ {APP_STORE_SCORE.score} in de App Store ({APP_STORE_SCORE.aantal} beoordelingen)
          </p>
        )}
        <div className="paywall__reviews">
          {REVIEWS.map((r) => (
            <figure key={r.naam} className="paywall__review">
              <p className="paywall__review-title">{r.titel}</p>
              <Sterren />
              <blockquote className="paywall__review-text">“{r.tekst}”</blockquote>
              <figcaption className="paywall__review-who">
                <img className="paywall__avatar" src={AVATARS[r.avatar]} alt="" width={36} height={36} />
                <span>{r.naam}</span>
              </figcaption>
            </figure>
          ))}
        </div>
        <ScoreRegel />
      </section>

      <hr className="paywall__lijn" />

      {/* 5. Betaalblok herhaald, met kop 'Kies jouw plan' */}
      <Betaalblok {...props} positie="onder" />

      {/* 6. FAQ */}
      <section>
        <h2 className="paywall__h2 paywall__h2--groot">Veelgestelde vragen</h2>
        <div className="paywall__faq">
          {FAQ.map((item, i) => {
            const open = openFaq === i
            return (
              <div key={item.vraag} className={`paywall__faq-item${open ? ' paywall__faq-item--open' : ''}`}>
                <button
                  type="button"
                  className="paywall__faq-q"
                  aria-expanded={open}
                  aria-controls={`faq-${i}`}
                  onClick={() => setOpenFaq(open ? null : i)}
                >
                  <span>{props.provider === 'mollie' && item.antwoord === FAQ_VERSCHIL ? MOLLIE.faqVerschilVraag : item.vraag}</span>
                  <ChevronDown size={20} className="paywall__faq-arrow" aria-hidden="true" />
                </button>
                {open && (
                  <div id={`faq-${i}`} className="paywall__faq-a">
                    {props.provider === 'mollie' && item.antwoord === FAQ_PROEF
                      ? MOLLIE.faqProef
                      : props.provider === 'mollie' && item.antwoord === FAQ_VERSCHIL
                        ? MOLLIE.faqVerschil
                        : props.provider === 'mollie' && item.vraag === 'Hoe zeg ik mijn abonnement op?'
                          ? MOLLIE.faqOpzeggen
                          : item.antwoord}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <p className="paywall__faq-meer">
          Meer vragen? Mail ons op <a href="mailto:info@gymlads.nl">info@gymlads.nl</a>.
        </p>
      </section>

      {/* 7. Onderaan */}
      <p className="paywall__legal">
        Door verder te gaan ga je akkoord met onze{' '}
        <a href={VOORWAARDEN_URL} target="_blank" rel="noreferrer">
          Algemene Voorwaarden
        </a>{' '}
        en het{' '}
        <a href={PRIVACY_URL} target="_blank" rel="noreferrer">
          Privacybeleid
        </a>
        .
      </p>
    </div>
  )
}
