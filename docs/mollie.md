# Mollie naast Stripe

Plan: Mollie-overstap (Roel, 14-12-2026). De koppeling met Mollie zit in de Edge Function `mollie` (app-repo, `supabase/functions/mollie`).

## Schakelaar (Cloudflare-variabelen)
- `MOLLIE_FUNCTION_URL` = `https://igcmunshswzaxxtccxij.supabase.co/functions/v1/mollie`
- `MOLLIE_GEHEIM` = zelfde waarde als het secret `MOLLIE_GEHEIM` in Supabase
- `MOLLIE_AANDEEL` = percentage bezoekers via Mollie (0-100). Leeg of 0 = iedereen Stripe.

Zonder de eerste twee betaalt iedereen via Stripe, wat `MOLLIE_AANDEEL` ook zegt.
Check: `/api/health` toont `mollieConfigured` en `mollieAandeel`.

## Testlink
`?test=1&betaal=mollie` dwingt Mollie af (of `betaal=stripe`), en `betaal=auto` zet het terug.
Zonder `test=1` negeert de server `betaal`.

## Wat de bezoeker ziet bij Mollie
- Paywall: "Probeer 7 dagen voor €1", plus een e-mailveld (Mollie vraagt zelf geen e-mail).
- Na betalen: `/checkout/success?provider=mollie&start=<id>`. De pagina vraagt eerst de status op.
  Is er niet betaald, dan volgt `/checkout/cancelled`.

## Nog niet bij Mollie
- Upsell met één klik (Voedingsschema).
- Octanist-lead.

## Let op
Cloudflare leest nieuwe of gewijzigde variabelen pas bij de volgende deploy (Production en Preview hebben elk hun eigen lijst).
Stand 14-12-2026: Preview en Production hebben `MOLLIE_FUNCTION_URL` + `MOLLIE_GEHEIM`, maar geen `MOLLIE_AANDEEL` (dus 0%).
