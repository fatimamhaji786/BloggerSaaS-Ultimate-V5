# Flashcards AI — Development Integration Plan

Status: isolated development Worker deployed and tested. Public production integration has not been performed.

## Repository isolation
- Development branch: `feature/flashcards-ai-dev`.
- The branch is 77 commits ahead of `main` and 0 behind at the time of this review.
- Do not merge this branch into `main` as a shortcut to public integration.
- Keep the production Worker entry point and production deployment separate from this development work.

## Why a separate public endpoint was developed
- The production Worker already has an authenticated `POST /api/ai` flow.
- The public Flashcards Generator has no user login. Calling the authenticated endpoint directly from the public Blogger page would not provide a safe anonymous public flow.
- Never place `GEMINI_API_KEY`, `AI_PROXY_TOKEN`, Firebase service credentials, or any shared secret in Blogger HTML/JavaScript.
- The development endpoint therefore uses a separate Worker, server-side Turnstile verification, request validation, rate limiting, and server-side Gemini calls.

## Development-only files
- `worker/worker/flashcards-ai-dev-draft.js`: isolated request handler.
- `worker/worker/flashcards-ai-dev-worker.js`: separate Worker entry point; it does not import the production Worker.
- `worker/wrangler.flashcards-dev.jsonc`: canonical development deployment configuration.
- `.github/workflows/deploy-flashcards-ai-dev.yml`: development-branch-only deployment workflow.
- `.github/workflows/test-flashcards-ai-timeout.yml`: isolated mocked test workflow.
- `worker/tests/flashcards-ai-timeout.test.js`: automated tests.
- `docs/flashcards-ai-dev-test-page.html`: development test page source.

## Verified development state
- The development Worker name is `bloggersaas-ai-proxy-v514-dev`.
- The development endpoint is `/api/flashcards-ai`.
- The deployment workflow uses `worker/wrangler.flashcards-dev.jsonc` and checks out only `feature/flashcards-ai-dev`.
- The development deployment workflow completed successfully.
- Three live tests returned 4/4, 4/4, and 8/8 requested cards (16 total). The reviewed cards were accurate to the supplied notes and did not show obvious duplication.
- Automated mocked tests cover timeout/fallback behavior, provider failures, response validation, and the 20-card limit.

The live sample tests are limited evidence, not a guarantee of universal accuracy or availability.

## Remaining work before public integration
1. Keep the second Wrangler configuration clearly marked unused until it is reconciled or removed.
2. Keep this documentation aligned with the current implementation and actual test status.
3. Confirm the Blogger development test page is unpublished/draft when not in use.
4. Perform additional varied subject and note-length tests.
5. Review the proposed privacy and safety notice in `docs/FLASHCARDS-AI-PRIVACY-NOTICE.md`, rate limits, abuse protection, and operational cost.
6. Prepare a small, reversible production integration plan and obtain explicit approval before changing the published Blogger page or production Worker.

## Production safety
No production deployment is authorized by this document. The development Worker and its secrets/bindings must remain separate. Do not change production routes, secrets, Worker code, or the published Flashcards Generator without explicit approval.


## Privacy and safety notice
- Proposed visitor-facing wording is maintained in `docs/FLASHCARDS-AI-PRIVACY-NOTICE.md`.
- The unpublished development test-page source includes a concise version of the notice for review.
- The notice is not a legal privacy policy and must be checked against the actual Google Gemini API and Cloudflare terms/settings before any public launch.
- The handler uses the connecting IP address for rate limiting and passes it to Turnstile as `remoteip`.
- The handler does not intentionally persist study notes in an application database; do not promise that third-party providers never retain or process submitted data.
