import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/flashcards-ai-dev-worker.js";

const ORIGIN = "https://freeunlimitedmultitools.blogspot.com";

test("health endpoint reports development AI enabled state without secrets", async () => {
  const response = await worker.fetch(
    new Request("https://dev-worker.example/api/health", {
      headers: { Origin: ORIGIN }
    }),
    { FLASHCARDS_AI_ENABLED: "true" }
  );
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.service, "flashcards-ai-dev");
  assert.equal(data.aiEnabled, true);
  assert.equal(JSON.stringify(data).includes("GEMINI_API_KEY"), false);
});

test("emergency disable blocks AI requests before any provider or limiter call", async () => {
  let limiterCalls = 0;
  const response = await worker.fetch(
    new Request("https://dev-worker.example/api/flashcards-ai", {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        sourceText: "Test notes",
        cardCount: 1,
        turnstileToken: "not-used"
      })
    }),
    {
      FLASHCARDS_AI_ENABLED: "false",
      FLASHCARDS_LIMITER: {
        limit: async () => {
          limiterCalls += 1;
          return { success: true };
        }
      }
    }
  );
  const data = await response.json();
  assert.equal(response.status, 503);
  assert.equal(data.success, false);
  assert.equal(data.error, "AI_TEMPORARILY_DISABLED");
  assert.equal(limiterCalls, 0);
});

test("AI endpoint fails closed when emergency switch is missing", async () => {
  const response = await worker.fetch(
    new Request("https://dev-worker.example/api/flashcards-ai", {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        sourceText: "Test notes",
        cardCount: 1,
        turnstileToken: "not-used"
      })
    }),
    {}
  );
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "AI_TEMPORARILY_DISABLED");
});
