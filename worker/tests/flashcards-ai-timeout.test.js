import test from "node:test";
import assert from "node:assert/strict";
import { handleFlashcardsAIDevDraft } from "../worker/flashcards-ai-dev-draft.js";

const ORIGIN = "https://freeunlimitedmultitools.blogspot.com";

function makeEnv() {
  return {
    FLASHCARDS_ALLOWED_ORIGIN: ORIGIN,
    FLASHCARDS_LIMITER: { limit: async () => ({ success: true }) },
    TURNSTILE_SECRET_KEY: "test-turnstile-secret-not-real",
    GEMINI_API_KEY: "test-gemini-key-not-real",
    GEMINI_MODEL: "gemini-primary-test",
    GEMINI_FALLBACK_MODEL: "gemini-fallback-test"
  };
}

function makeRequest() {
  return new Request("https://dev-worker.example/api/flashcards-ai", {
    method: "POST",
    headers: {
      Origin: ORIGIN,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      sourceText: "Plants use sunlight to make food.",
      cardCount: 2,
      turnstileToken: "mock-turnstile-token"
    })
  });
}

function successfulGeminiResponse() {
  const generated = {
    cards: [
      { question: "What do plants use to make food?", answer: "Sunlight." },
      { question: "What do plants make?", answer: "Food." }
    ]
  };
  return new Response(JSON.stringify({
    candidates: [{
      content: { parts: [{ text: JSON.stringify(generated) }] }
    }]
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

async function withMockFetch(mockFetch, run, timeoutCalls = []) {
  const originalFetch = globalThis.fetch;
  const originalTimeout = AbortSignal.timeout;
  globalThis.fetch = mockFetch;
  AbortSignal.timeout = milliseconds => {
    timeoutCalls.push(milliseconds);
    return new AbortController().signal;
  };
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
    AbortSignal.timeout = originalTimeout;
  }
}

test("flashcard prompt requires balanced concept coverage and source fidelity", async () => {
  let capturedPrompt = "";
  await withMockFetch(async (url, options) => {
    const target = String(url);
    if (target.includes("siteverify")) {
      return Response.json({ success: true, hostname: "freeunlimitedmultitools.blogspot.com" });
    }
    const requestBody = JSON.parse(options.body);
    capturedPrompt = requestBody.contents[0].parts[0].text;
    return successfulGeminiResponse();
  }, async () => {
    const response = await handleFlashcardsAIDevDraft(makeRequest(), makeEnv());
    assert.equal(response.status, 200);
  });

  assert.match(capturedPrompt, /analyse the ENTIRE source text from beginning to end/);
  assert.match(capturedPrompt, /identify its sections, main ideas, distinct concepts, processes, stages, definitions, relationships, and important supporting details/);
  assert.match(capturedPrompt, /section-coverage plan that lists the important distinct objectives under EVERY coverage area/);
  assert.match(capturedPrompt, /allocate at least one card to every major section/);
  assert.match(capturedPrompt, /Do not let the opening or final sections dominate the deck/);
  assert.match(capturedPrompt, /When the source contains enough distinct, useful objectives to support the requested count, return the FULL requested number of cards/);
  assert.match(capturedPrompt, /Treat independently testable facts as separate objectives/);
  assert.match(capturedPrompt, /Do not combine two different outcomes, functions, purposes, or results into one card solely to reduce the card count/);
  assert.match(capturedPrompt, /If the requested count is four and the source supports four distinct objectives, return four cards/);
  assert.match(capturedPrompt, /compare that number with the user-requested count/);
  assert.match(capturedPrompt, /Assign at most one card to each objective/i);
  assert.match(capturedPrompt, /objective ledger/i);
  assert.match(capturedPrompt, /A card is distinct only if a learner would need to recall a materially different piece of knowledge/i);
  assert.match(capturedPrompt, /Combine tightly connected details into one well-formed question/i);
  assert.match(capturedPrompt, /compare every pair of planned cards/i);
  assert.match(capturedPrompt, /A card is distinct only if a learner would need to recall a materially different piece of knowledge/i);
  assert.match(capturedPrompt, /Do not split one concept into several cards/i);
  assert.match(capturedPrompt, /return only those questions/i);
  assert.match(capturedPrompt, /Use only facts explicitly supported by the source notes/);
});

test("primary TimeoutError invokes fallback and validates returned cards", async () => {
  const calls = [];
  const timeouts = [];
  await withMockFetch(async (url) => {
    const target = String(url);
    calls.push(target);
    if (target.includes("siteverify")) {
      return Response.json({ success: true, hostname: "freeunlimitedmultitools.blogspot.com" });
    }
    if (target.includes("/models/gemini-primary-test:")) {
      const timeout = new Error("simulated timeout");
      timeout.name = "TimeoutError";
      throw timeout;
    }
    if (target.includes("/models/gemini-fallback-test:")) {
      return successfulGeminiResponse();
    }
    throw new Error("Unexpected network request in isolated test");
  }, async () => {
    const response = await handleFlashcardsAIDevDraft(makeRequest(), makeEnv());
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.cards.length, 2);
    assert.equal(data.cards[0].question, "What do plants use to make food?");
  }, timeouts);

  assert.deepEqual(timeouts, [30000, 30000, 15000]);
  assert.equal(calls.length, 3, "Turnstile, primary model, and fallback model only");
  assert.match(calls[1], /gemini-primary-test/);
  assert.match(calls[2], /gemini-fallback-test/);
});

test("fallback failure returns safe 502 and does not make another request", async () => {
  const calls = [];
  const timeouts = [];
  await withMockFetch(async (url) => {
    const target = String(url);
    calls.push(target);
    if (target.includes("siteverify")) {
      return Response.json({ success: true, hostname: "freeunlimitedmultitools.blogspot.com" });
    }
    const failure = new Error("simulated provider failure");
    failure.name = target.includes("gemini-primary-test") ? "TimeoutError" : "NetworkError";
    throw failure;
  }, async () => {
    const response = await handleFlashcardsAIDevDraft(makeRequest(), makeEnv());
    const data = await response.json();
    assert.equal(response.status, 502);
    assert.equal(data.success, false);
    assert.equal(data.error, "AI_PROVIDER_UNAVAILABLE");
    assert.equal(data.message, "AI generation is temporarily unavailable.");
  }, timeouts);

  assert.deepEqual(timeouts, [30000, 30000, 15000]);
  assert.equal(calls.length, 3, "No retry beyond the single fallback attempt");
});

test("a non-timeout primary exception does not invoke fallback", async () => {
  const calls = [];
  const timeouts = [];
  await withMockFetch(async (url) => {
    const target = String(url);
    calls.push(target);
    if (target.includes("siteverify")) {
      return Response.json({ success: true, hostname: "freeunlimitedmultitools.blogspot.com" });
    }
    const failure = new Error("simulated connection failure");
    failure.name = "TypeError";
    throw failure;
  }, async () => {
    const response = await handleFlashcardsAIDevDraft(makeRequest(), makeEnv());
    const data = await response.json();
    assert.equal(response.status, 502);
    assert.equal(data.error, "AI_PROVIDER_UNAVAILABLE");
  }, timeouts);

  assert.deepEqual(timeouts, [30000, 30000]);
  assert.equal(calls.length, 2, "Non-timeout errors must not trigger fallback");
});


test("HTTP 503 primary response uses the 15-second fallback timeout", async () => {
  const calls = [];
  const timeouts = [];
  await withMockFetch(async url => {
    const target = String(url);
    calls.push(target);
    if (target.includes("siteverify")) {
      return Response.json({ success: true, hostname: "freeunlimitedmultitools.blogspot.com" });
    }
    if (target.includes("gemini-primary-test")) {
      return new Response(JSON.stringify({ error: { message: "temporary capacity" } }), { status: 503 });
    }
    if (target.includes("gemini-fallback-test")) {
      return successfulGeminiResponse();
    }
    throw new Error("Unexpected network request in isolated test");
  }, async () => {
    const response = await handleFlashcardsAIDevDraft(makeRequest(), makeEnv());
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.cards.length, 2);
  }, timeouts);

  assert.deepEqual(timeouts, [30000, 30000, 15000]);
  assert.equal(calls.length, 3, "Only one fallback request is permitted");
});


test("fenced JSON text is normalized and validated", async () => {
  await withMockFetch(async url => {
    if (String(url).includes("siteverify")) {
      return Response.json({ success: true, hostname: "freeunlimitedmultitools.blogspot.com" });
    }
    const generated = {
      cards: [
        { question: "What do plants use to make food?", answer: "Sunlight." },
        { question: "What do plants make?", answer: "Food." }
      ]
    };
    return Response.json({
      candidates: [{
        content: { parts: [{ text: "```json\n" + JSON.stringify(generated) + "\n```" }] },
        finishReason: "STOP"
      }]
    });
  }, async () => {
    const response = await handleFlashcardsAIDevDraft(makeRequest(), makeEnv());
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.cards.length, 2);
  });
});

test("missing candidate text returns a specific safe diagnostic error", async () => {
  await withMockFetch(async url => {
    if (String(url).includes("siteverify")) {
      return Response.json({ success: true, hostname: "freeunlimitedmultitools.blogspot.com" });
    }
    return Response.json({ candidates: [{ content: { parts: [] }, finishReason: "SAFETY" }] });
  }, async () => {
    const response = await handleFlashcardsAIDevDraft(makeRequest(), makeEnv());
    const data = await response.json();
    assert.equal(response.status, 502);
    assert.equal(data.error, "AI_RESPONSE_EMPTY");
    assert.equal(data.success, false);
  });
});

test("truncated generated JSON is reported without exposing provider text", async () => {
  await withMockFetch(async url => {
    if (String(url).includes("siteverify")) {
      return Response.json({ success: true, hostname: "freeunlimitedmultitools.blogspot.com" });
    }
    return Response.json({
      candidates: [{
        content: { parts: [{ text: '{"cards":[{"question":"unfinished"' }] },
        finishReason: "MAX_TOKENS"
      }]
    });
  }, async () => {
    const response = await handleFlashcardsAIDevDraft(makeRequest(), makeEnv());
    const data = await response.json();
    assert.equal(response.status, 502);
    assert.equal(data.error, "AI_GENERATED_JSON_INVALID");
    assert.equal(data.message, "The AI service returned an incomplete response. Please try again.");
    assert.equal(JSON.stringify(data).includes("unfinished"), false);
  });
});


test("development endpoint accepts 20 cards and allocates enough output tokens", async () => {
  let capturedRequest = null;
  const generated = {
    cards: Array.from({ length: 20 }, (_, index) => ({
      question: `Question ${index + 1}?`,
      answer: `Answer ${index + 1}.`
    }))
  };
  await withMockFetch(async (url, options) => {
    if (String(url).includes("siteverify")) {
      return Response.json({ success: true, hostname: "freeunlimitedmultitools.blogspot.com" });
    }
    capturedRequest = JSON.parse(options.body);
    return Response.json({
      candidates: [{
        content: { parts: [{ text: JSON.stringify(generated) }] },
        finishReason: "STOP"
      }]
    });
  }, async () => {
    const request = new Request("https://dev-worker.example/api/flashcards-ai", {
      method: "POST",
      headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceText: "Notes covering many important topics.",
        cardCount: 20,
        turnstileToken: "mock-turnstile-token"
      })
    });
    const response = await handleFlashcardsAIDevDraft(request, makeEnv());
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.cards.length, 20);
  });
  assert.equal(capturedRequest.generationConfig.maxOutputTokens, 4096);
});

test("development endpoint rejects more than 20 cards", async () => {
  const response = await handleFlashcardsAIDevDraft(
    new Request("https://dev-worker.example/api/flashcards-ai", {
      method: "POST",
      headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceText: "Study notes.",
        cardCount: 21,
        turnstileToken: "mock-turnstile-token"
      })
    }),
    makeEnv()
  );
  const data = await response.json();
  assert.equal(response.status, 400);
  assert.equal(data.error, "INVALID_CARD_COUNT");
  assert.match(data.message, /1 and 20/);
});


test("development endpoint accepts fewer distinct cards than requested", async () => {
  const generated = {
    cards: [
      { question: "What is the water cycle?", answer: "The continuous movement of water between Earth's surface and atmosphere." },
      { question: "What two forces drive the water cycle?", answer: "Energy from the Sun and gravity." },
      { question: "What is evaporation?", answer: "Liquid water is heated, becomes water vapour, and rises." }
    ]
  };
  await withMockFetch(async url => {
    if (String(url).includes("siteverify")) {
      return Response.json({ success: true, hostname: "freeunlimitedmultitools.blogspot.com" });
    }
    return Response.json({
      candidates: [{
        content: { parts: [{ text: JSON.stringify(generated) }] },
        finishReason: "STOP"
      }]
    });
  }, async () => {
    const request = new Request("https://dev-worker.example/api/flashcards-ai", {
      method: "POST",
      headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceText: "Short notes with only three distinct concepts.",
        cardCount: 20,
        turnstileToken: "mock-turnstile-token"
      })
    });
    const response = await handleFlashcardsAIDevDraft(request, makeEnv());
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.cards.length, 3);
  });
});

test("development endpoint rejects more cards than requested", async () => {
  const generated = {
    cards: [
      { question: "Question 1?", answer: "Answer 1." },
      { question: "Question 2?", answer: "Answer 2." },
      { question: "Question 3?", answer: "Answer 3." }
    ]
  };
  await withMockFetch(async url => {
    if (String(url).includes("siteverify")) {
      return Response.json({ success: true, hostname: "freeunlimitedmultitools.blogspot.com" });
    }
    return Response.json({
      candidates: [{
        content: { parts: [{ text: JSON.stringify(generated) }] },
        finishReason: "STOP"
      }]
    });
  }, async () => {
    const request = new Request("https://dev-worker.example/api/flashcards-ai", {
      method: "POST",
      headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceText: "Short notes.",
        cardCount: 2,
        turnstileToken: "mock-turnstile-token"
      })
    });
    const response = await handleFlashcardsAIDevDraft(request, makeEnv());
    const data = await response.json();
    assert.equal(response.status, 502);
    assert.equal(data.success, false);
    assert.equal(data.error, "AI_INVALID_RESPONSE");
  });
});
