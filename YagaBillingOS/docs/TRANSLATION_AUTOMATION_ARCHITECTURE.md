# Translation automation architecture

## Behaviour

- English product input is saved immediately and billing remains available offline.
- If Tamil is missing, the POS writes a local `translation_requested` sync event.
- When online, the sync worker sends the event to `POST /v1/translations/suggest`.
- The response is stored as a Tamil `suggested` translation. An owner can approve or correct it.
- An approved source/target pair becomes translation memory and is reused before calling the provider again.

## Rules

1. Stock, price, GST, barcode and SKU never duplicate per language.
2. Translation never blocks a sale or product save.
3. The POS never contains Google credentials.
4. Brand and retailer-specific corrections belong in a tenant glossary/translation-memory layer.
5. Only approved translations print automatically on final customer documents when strict review is enabled.

## Deployment prerequisites

- A Google Cloud project with billing and Cloud Translation Advanced enabled.
- A Cloud Run service account granted the least-privilege Translation role.
- Tenant authentication in front of the translation endpoint.
- A Cloud Run URL configured in the future sync service, not the GitHub Pages static demo.

