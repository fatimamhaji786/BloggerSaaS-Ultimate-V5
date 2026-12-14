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


// The following tests use mocked Turnstile and Gemini responses only.
// They never contact Google or Cloudflare and never consume real API quota.
function devEnv(overrides = {}) {
  return {
    FLASHCARDS_AI_ENABLED: "true",
    FLASHCARDS_ALLOWED_ORIGIN: ORIGIN,
    TURNSTILE_SECRET_KEY: "test-turnstile-secret-sentinel",
    GEMINI_API_KEY: "test-gemini-key-sentinel",
    GEMINI_MODEL: "gemini-test-model",
    GEMINI_FALLBACK_MODEL: "gemini-test-fallback",
    FLASHCARDS_LIMITER: { limit: async () => ({ success: true }) },
    ...overrides
  };
}

function devRequest(body, options = {}) {
  return new Request("https://dev-worker.example/api/flashcards-ai", {
    method: options.method || "POST",
    headers: {
      Origin: options.origin || ORIGIN,
      "Content-Type": options.contentType || "application/json",
      ...(options.headers || {})
    },
    body: typeof body === "string" ? body : JSON.stringify(body)
  });
}

function validBody(overrides = {}) {
  return {
    sourceText: "Plants use sunlight to make food.",
    cardCount: 1,
    turnstileToken: "test-turnstile-token-sentinel",
    ...overrides
  };
}

function geminiSuccess(cards = [
  { question: "What do plants use to make food?", answer: "Sunlight." }
]) {
  return Response.json({
    candidates: [{
      content: { parts: [{ text: JSON.stringify({ cards }) }] },
      finishReason: "STOP"
    }]
  });
}

async function installProviderMocks(t, behavior = {}) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const target = String(url);
    calls.push({ target, init });
    if (target.includes("siteverify")) {
      if (behavior.turnstileThrows) throw new Error("simulated Turnstile outage");
      if (behavior.turnstileResponse) return behavior.turnstileResponse;
      return Response.json({
        success: true,
        hostname: "freeunlimitedmultitools.blogspot.com"
      });
    }
    if (target.includes(":generateContent")) {
      if (behavior.geminiThrows) throw behavior.geminiThrows;
      if (behavior.geminiResponse) return behavior.geminiResponse;
      return geminiSuccess();
    }
    throw new Error("Unexpected network request in isolated test");
  });
  return calls;
}

test("rejects malformed JSON before contacting external providers", async t => {
  const calls = await installProviderMocks(t);
  const response = await worker.fetch(
    devRequest("{not-json"),
    devEnv()
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "INVALID_JSON");
  assert.equal(calls.length, 0);
});

test("rejects invalid card count and empty source text before provider calls", async t => {
  const calls = await installProviderMocks(t);
  for (const body of [
    validBody({ cardCount: 0 }),
    validBody({ cardCount: 21 }),
    validBody({ cardCount: 1.5 }),
    validBody({ sourceText: "   " })
  ]) {
    const response = await worker.fetch(devRequest(body), devEnv());
    assert.equal(response.status, 400);
  }
  assert.equal(calls.length, 0);
});

test("rejects oversized request bodies before provider calls", async t => {
  const calls = await installProviderMocks(t);
  const oversized = JSON.stringify(validBody({ sourceText: "x".repeat(13000) }));
  const response = await worker.fetch(devRequest(oversized), devEnv());
  assert.equal(response.status, 413);
  assert.equal((await response.json()).error, "PAYLOAD_TOO_LARGE");
  assert.equal(calls.length, 0);
});

test("rejects a disallowed origin without contacting providers", async t => {
  const calls = await installProviderMocks(t);
  const response = await worker.fetch(
    devRequest(validBody(), { origin: "https://attacker.example" }),
    devEnv()
  );
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "ORIGIN_NOT_ALLOWED");
  assert.equal(calls.length, 0);
});

test("fails closed when rate limiting rejects a request", async t => {
  const calls = await installProviderMocks(t);
  let limiterCalls = 0;
  const response = await worker.fetch(
    devRequest(validBody()),
    devEnv({
      FLASHCARDS_LIMITER: {
        limit: async () => {
          limiterCalls += 1;
          return { success: false };
        }
      }
    })
  );
  assert.equal(response.status, 429);
  assert.equal((await response.json()).error, "RATE_LIMITED");
  assert.equal(limiterCalls, 1);
  assert.equal(calls.length, 0);
});

test("fails safely when Turnstile rejects the token", async t => {
  const calls = await installProviderMocks(t, {
    turnstileResponse: Response.json({
      success: false,
      hostname: "freeunlimitedmultitools.blogspot.com"
    })
  });
  const response = await worker.fetch(devRequest(validBody()), devEnv());
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "CHALLENGE_FAILED");
  assert.equal(calls.length, 1);
  assert.match(calls[0].target, /siteverify/);
});

test("fails safely when Turnstile is unavailable", async t => {
  const calls = await installProviderMocks(t, { turnstileThrows: true });
  const response = await worker.fetch(devRequest(validBody()), devEnv());
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "CHALLENGE_UNAVAILABLE");
  assert.equal(calls.length, 1);
});

test("maps Gemini quota/rate response to a safe HTTP 429", async t => {
  const calls = await installProviderMocks(t, {
    geminiResponse: Response.json(
      { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "mock quota" } },
      { status: 429 }
    )
  });
  const response = await worker.fetch(devRequest(validBody()), devEnv());
  const data = await response.json();
  assert.equal(response.status, 429);
  assert.equal(data.error, "AI_PROVIDER_BUSY");
  assert.equal(data.message, "The AI service is busy. Please try later.");
  assert.equal(calls.length, 2);
});

test("maps Gemini server failures to a safe HTTP 502", async t => {
  const calls = await installProviderMocks(t, {
    geminiResponse: Response.json(
      { error: { code: 500, status: "INTERNAL", message: "mock provider failure" } },
      { status: 500 }
    )
  });
  const response = await worker.fetch(devRequest(validBody()), devEnv());
  const data = await response.json();
  assert.equal(response.status, 502);
  assert.equal(data.error, "AI_PROVIDER_ERROR");
  assert.equal(data.message, "AI generation failed. Please try again.");
  assert.equal(calls.length, 2);
});

test("rejects malformed generated card structures", async t => {
  const calls = await installProviderMocks(t, {
    geminiResponse: Response.json({
      candidates: [{
        content: { parts: [{ text: JSON.stringify({ cards: [{ question: "Only a question" }] }) }] }
      }]
    })
  });
  const response = await worker.fetch(devRequest(validBody()), devEnv());
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error, "AI_INVALID_RESPONSE");
  assert.equal(calls.length, 2);
});

test("diagnostic logs do not contain source text, tokens, or API keys", async t => {
  const calls = await installProviderMocks(t, {
    geminiResponse: Response.json(
      { error: { code: 500, status: "INTERNAL", message: "simulated provider issue" } },
      { status: 500 }
    )
  });
  const captured = [];
  for (const method of ["info", "warn", "error"]) {
    t.mock.method(console, method, (...args) => captured.push(args.map(String).join(" ")));
  }
  const secretSource = "PRIVATE_SOURCE_SENTINEL_91";
  const secretToken = "PRIVATE_TOKEN_SENTINEL_92";
  const secretKey = "PRIVATE_API_KEY_SENTINEL_93";
  const response = await worker.fetch(
    devRequest(validBody({ sourceText: secretSource, turnstileToken: secretToken })),
    devEnv({ GEMINI_API_KEY: secretKey, TURNSTILE_SECRET_KEY: "PRIVATE_TURNSTILE_SECRET_94" })
  );
  assert.equal(response.status, 502);
  const logText = captured.join("\n");
  for (const sentinel of [secretSource, secretToken, secretKey, "PRIVATE_TURNSTILE_SECRET_94"]) {
    assert.equal(logText.includes(sentinel), false, `diagnostic log leaked ${sentinel}`);
  }
  assert.equal(calls.length, 2);
});


test("primary Gemini timeout succeeds through the explicitly configured fallback model", async t => {
  const orderedCalls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const target = String(url);
    orderedCalls.push(target);
    if (target.includes("siteverify")) {
      return Response.json({ success: true, hostname: "freeunlimitedmultitools.blogspot.com" });
    }
    if (target.includes("/models/gemini-test-model:generateContent")) {
      throw Object.assign(new Error("simulated primary timeout"), { name: "TimeoutError" });
    }
    if (target.includes("/models/gemini-test-fallback:generateContent")) {
      return geminiSuccess();
    }
    throw new Error("Unexpected network request in isolated test");
  });
  const response = await worker.fetch(devRequest(validBody()), devEnv());
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.success, true);
  assert.equal(data.cards.length, 1);
  assert.equal(orderedCalls.length, 3);
  assert.match(orderedCalls[2], /gemini-test-fallback/);
});

test("primary and fallback Gemini timeouts return a safe unavailable response", async t => {
  const orderedCalls = [];
  t.mock.method(globalThis, "fetch", async url => {
    const target = String(url);
    orderedCalls.push(target);
    if (target.includes("siteverify")) {
      return Response.json({ success: true, hostname: "freeunlimitedmultitools.blogspot.com" });
    }
    throw Object.assign(new Error("simulated timeout"), { name: "TimeoutError" });
  });
  const response = await worker.fetch(devRequest(validBody()), devEnv());
  const data = await response.json();
  assert.equal(response.status, 502);
  assert.equal(data.error, "AI_PROVIDER_UNAVAILABLE");
  assert.equal(data.message, "AI generation is temporarily unavailable.");
  assert.equal(orderedCalls.length, 3);
});

test("fallback HTTP failure returns a safe provider error", async t => {
  const orderedCalls = [];
  t.mock.method(globalThis, "fetch", async url => {
    const target = String(url);
    orderedCalls.push(target);
    if (target.includes("siteverify")) {
      return Response.json({ success: true, hostname: "freeunlimitedmultitools.blogspot.com" });
    }
    if (target.includes("/models/gemini-test-model:generateContent")) {
      throw Object.assign(new Error("simulated primary timeout"), { name: "TimeoutError" });
    }
    return Response.json({ error: { code: 500, status: "INTERNAL", message: "mock fallback failure" } }, { status: 500 });
  });
  const response = await worker.fetch(devRequest(validBody()), devEnv());
  const data = await response.json();
  assert.equal(response.status, 502);
  assert.equal(data.error, "AI_PROVIDER_ERROR");
  assert.equal(orderedCalls.length, 3);
});

test("fallback malformed flashcards are rejected by the same output validation", async t => {
  const orderedCalls = [];
  t.mock.method(globalThis, "fetch", async url => {
    const target = String(url);
    orderedCalls.push(target);
    if (target.includes("siteverify")) {
      return Response.json({ success: true, hostname: "freeunlimitedmultitools.blogspot.com" });
    }
    if (target.includes("/models/gemini-test-model:generateContent")) {
      throw Object.assign(new Error("simulated primary timeout"), { name: "TimeoutError" });
    }
    return Response.json({
      candidates: [{
        content: { parts: [{ text: JSON.stringify({ cards: [{ question: "Missing answer" }] }) }] },
        finishReason: "STOP"
      }]
    });
  });
  const response = await worker.fetch(devRequest(validBody()), devEnv());
  const data = await response.json();
  assert.equal(response.status, 502);
  assert.equal(data.error, "AI_INVALID_RESPONSE");
  assert.equal(orderedCalls.length, 3);
});
