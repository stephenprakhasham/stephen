# YAGA Translation Service

Cloud Run backend for secure English-to-Tamil product-name suggestions.

1. Enable Google Cloud Translation Advanced and billing.
2. Deploy this folder to Cloud Run with a dedicated service account that has minimum Translation permissions.
3. Set `GOOGLE_CLOUD_PROJECT`, `YAGA_ALLOWED_ORIGIN`, and optionally `GOOGLE_TRANSLATION_GLOSSARY`.
4. Never store Google credentials in the POS app or GitHub Pages.

`POST /v1/translations/suggest` accepts English source text and returns a Tamil suggestion. Production deployment must add tenant authentication before exposing the endpoint. Offline POS devices queue work and never block billing.

