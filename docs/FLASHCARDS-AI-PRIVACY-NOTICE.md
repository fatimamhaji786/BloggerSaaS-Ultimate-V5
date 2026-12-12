# Flashcards AI — Privacy and Safety Notice

Status: proposed public-facing notice for review; not a legal privacy policy.

This notice describes the development implementation currently under review. Confirm the deployed provider settings, applicable Google and Cloudflare terms, and the site's complete privacy policy before public launch.

## What happens when you use AI flashcard generation

When you submit study notes, the text and requested card count are sent from your browser to the Flashcards AI service hosted on Cloudflare. The service sends the study text to Google's Gemini API to generate flashcards and returns the generated questions and answers to your browser.

The Gemini API credential is held as a server-side Cloudflare secret. It is not included in the Blogger page's browser code.

## Security and technical information

- Cloudflare Turnstile is used to help distinguish people from automated traffic. Its verification is performed by the server.
- The service reads the connecting IP address for its rate-limit key and supplies that IP address to Turnstile as the `remoteip` value during verification.
- The development rate limit is five requests per 60 seconds per IP-based key. This is an abuse-control limit, not a promise of unlimited or uninterrupted availability.
- Cloudflare and Google may process technical information as part of providing their respective services. Their handling and retention are governed by their applicable terms and privacy policies.

## Storage and logging

The reviewed development request handler does not intentionally save submitted study notes or generated flashcards to an application database, and its diagnostic messages are designed not to log the notes, full prompt, API key, or Turnstile token.

This is not a guarantee that Cloudflare, Google, or other service providers do not process or retain information under their own policies. Do not submit information that must remain confidential.

## What you should not submit

Do not enter:
- Passwords, authentication codes, or account credentials.
- Bank, payment-card, or other financial information.
- Government identification numbers or private identity documents.
- Medical records or other sensitive personal information.
- Confidential business, legal, educational, or third-party information that you are not authorized to share.

Use ordinary, non-sensitive study material only.

## AI-generated content

Flashcards are generated automatically and may contain omissions or errors. Check the cards against your original study material before relying on them.

## Availability and limits

The AI feature is provided without charge during the development evaluation, subject to technical limits, security checks, provider availability, and reasonable usage controls. The service may be unavailable or temporarily disabled. The existing non-AI flashcard functionality should remain available independently.

## Third-party information

Before public launch, link to and review the current applicable Google Gemini API and Cloudflare Turnstile privacy and service terms. This notice supplements, and does not replace, the website's full privacy policy.

## Contact and updates

The website owner should provide a working contact method and keep this notice aligned with the actual service configuration. Update the notice whenever the providers, data flow, limits, or processing practices materially change.

---

Internal release checklist (not visitor-facing):
- Confirm the exact Google service terms and data-use settings for the Gemini API account.
- Confirm applicable Cloudflare privacy and Turnstile documentation.
- Confirm Blogger's site-wide privacy policy covers third-party AI processing.
- Confirm the live implementation and limits match this notice.
- Add a daily usage/cost alert and emergency disable procedure before public launch.
- Obtain explicit approval before any production page or Worker change.
