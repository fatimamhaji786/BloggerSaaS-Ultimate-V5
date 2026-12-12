# Flashcards AI Development Worker — Setup and Safety Checklist

Status: deployed to the isolated development Worker and tested with live Turnstile/Gemini requests. This is not production integration.

## Canonical development files
- `worker/worker/flashcards-ai-dev-draft.js`: request validation, Turnstile verification, rate-limit enforcement, Gemini generation/fallback, and response validation.
- `worker/worker/flashcards-ai-dev-worker.js`: isolated development Worker entry point.
- `worker/wrangler.flashcards-dev.jsonc`: **canonical deployment configuration used by the development deployment workflow**.
- `.github/workflows/deploy-flashcards-ai-dev.yml`: deploys only from `feature/flashcards-ai-dev` and uses the canonical configuration.
- `worker/tests/flashcards-ai-timeout.test.js`: mocked automated tests for validation and provider fallback behavior.
- `docs/flashcards-ai-dev-test-page.html`: private test page source; it must be used only as an unpublished Blogger draft when not actively testing.

## Safety boundary
- Development Worker name: `bloggersaas-ai-proxy-v514-dev`.
- Development endpoint: `/api/flashcards-ai`.
- Health endpoint: `/api/health`; version endpoint: `/api/version`.
- Allowed Blogger origin: `https://freeunlimitedmultitools.blogspot.com`.
- The development Worker uses its own encrypted secrets and rate-limit binding.
- Never deploy this configuration to the production Worker or change the production Worker entry point as part of development-only testing.
- The public Flashcards Generator remains separate. Do not expose Gemini or Turnstile secret values in Blogger HTML, GitHub, chat, or logs.

## Canonical configuration
The deployment workflow uses `worker/wrangler.flashcards-dev.jsonc`. It specifies the isolated Worker, development entry point, allowed origin, Gemini model variable, and a rate limit of 5 requests per 60 seconds.


## Development secrets and bindings
The deployed development Worker requires:
1. `GEMINI_API_KEY` — encrypted development Worker secret.
2. `TURNSTILE_SECRET_KEY` — encrypted development Worker secret.
3. `FLASHCARDS_LIMITER` — configured rate-limiting binding.

Do not paste secret values into chat or commit them to GitHub.

## Implemented request limits and behavior
- Source text: maximum 8,000 characters.
- Requested cards: 1–20.
- Request body: maximum 12,000 bytes.
- Rate limit: 5 requests per 60 seconds per configured key.
- Turnstile is verified server-side, including hostname matching.
- Gemini calls are server-side; primary and fallback timeout handling is implemented.
- Provider errors and malformed/incomplete generated JSON return safe error responses.
- The service returns only validated question/answer cards.

## Validation already completed
- The development deployment workflow completed successfully for the development Worker.
- The development test page successfully generated 4 photosynthesis cards, 4 digestive-system cards, and 8 digestive-system cards from the same source notes.
- These three live tests produced 16 cards from 16 requested; all were reviewed as source-grounded and non-duplicative for those examples.
- Automated mocked tests cover timeout fallback, 503 fallback, safe provider failures, JSON normalization, malformed/truncated output, and the 20-card request limit.

These results are encouraging but do not prove that every subject, input length, or provider condition will behave perfectly.

## Before any public Blogger integration
- Review the final public-page design and privacy notice.
- Confirm the existing local flashcard generator remains usable when AI is unavailable.
- Test additional subjects and varied note lengths through the development page.
- Review costs, abuse protections, and rate limits.
- Obtain explicit approval for any production Worker or published Blogger page change.
- Do not merge this development branch into `main` or deploy production as part of this checklist.

## Privacy and safety notice
- Proposed visitor-facing wording: `docs/FLASHCARDS-AI-PRIVACY-NOTICE.md`.
- The unpublished Blogger development test-page source includes a concise privacy and safety notice.
- The request handler uses the connecting IP for rate limiting and sends it to Turnstile for verification.
- The handler does not intentionally save study notes to an application database. Third-party processing/retention is governed by provider terms; do not promise zero retention.
- The notice requires review against current Google Gemini API and Cloudflare terms/settings before public launch.
