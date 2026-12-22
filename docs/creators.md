# Eigen creatorprogramma (ronde 1)

Opdracht v1 (Roel, 22-12-2026). Naast Trybe. Een volger komt binnen via `gymlads.nl/c/<naam>`
(die stuurt door naar `proef.gymlads.nl/?cr=CODE`) of typt de code op de paywall. Hij krijgt 10% korting
op de eerste betaling na de proefweek van €1; de creator krijgt een vast bedrag per geslaagde betaling.

## Schakelaar
- `CREATORS_AAN=test`: alleen aan voor testlinks (`?test=1`), om op de echte site te testen zonder dat bezoekers iets zien.
- Cloudflare-variabele `CREATORS_AAN=ja` (Preview en Production elk apart, pas actief na een nieuwe deploy).
- Leeg of iets anders: alles precies zoals nu. `/api/creator` antwoordt `{ aan: false }`, de paywall toont
  niets en er gaat geen creator mee naar Mollie. Gecontroleerd: paywall is pixel voor pixel gelijk aan main.
- Check: `/api/health` toont `creatorsAan`.

## Wat er gebeurt
1. `?cr=CODE` wordt bewaard zoals `dg`: localStorage + sessionStorage (`gymlads.cr_link`) en een cookie
   van de server (`gl_cr`, via `POST /api/creator`). Een nieuwe link vervangt de oude.
2. Paywall (alleen Mollie, niet bij een Train samen-uitnodiging): `GET /api/creator` zegt of er een geldige
   creator is. Dan staat er "Via <naam>: 10% korting op je eerste betaling", de prijs met korting per plan
   en onder de knop "Daarna €99,99 per jaar". Onder de knop staat het linkje "Heb je een code?".
3. Een ingetypte code wint van de link (tot het tabblad sluit). Onbekend of geblokkeerd: "Deze code kennen we niet."
4. Checkout: de server controleert de creator opnieuw (`creator_check`, link maximaal `link_dagen` oud) en
   geeft `creator_code` + `creator_via` door aan de Edge Function `mollie`. Die bepaalt de korting
   (alleen nieuwe klanten, niet het adres van de creator zelf, nooit samen met Train samen).
5. Wijst de database de korting af terwijl de paywall hem liet zien, dan volgt een melding en gaat de
   volgende tik zonder korting. Er wordt nooit stil een ander bedrag gerekend dan getoond.

## Waar de rest staat
- Database + link `/c/<naam>`: app-repo, `supabase/migrations/20261222130000_creators.sql` en `functions/c/[naam].js`.
- Korting in Mollie: Edge Function `mollie` (serverlijn van de app-repo), zie `docs/creators/ronde1/` daar.
- De Express-server (`server/app.js`, alleen lokaal) kent het programma niet.

## Testen
`test/creators/` start de echte Pages Function met de gebouwde client; Supabase en Mollie zijn nagebootst.
Dekt: uit = ongewijzigd, link, code, onbekend, geblokkeerd, 29/31 dagen, alleen cookie, afgewezen korting, al lid.

## Stand
- 22-12-2026: tabellen en testcreator `TESTROEL` staan in Supabase (Roel). `CREATORS_AAN=ja` staat alleen bij Preview; Production is leeg.
- Testlink (preview van deze branch): `/?cr=TESTROEL&test=1`.
