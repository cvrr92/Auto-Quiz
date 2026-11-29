/**
 * Multi-Provider AI Service
 * Supports Google Gemini, DeepSeek, Anthropic Claude, OpenAI ChatGPT
 * Each provider routes to its own API endpoint with the correct auth/format.
 */

import { AI_PROVIDERS, NETWORK_CONFIG } from './apiConfig.js';

// ── Shared quiz prompt ────────────────────────────────────────────────────────

function buildSystemPrompt() {
  return `You are an expert academic quiz solver. Analyze the question and all options carefully.

Return ONLY a valid JSON object (no markdown, no extra text):
{
  "correct_option": "A",
  "answer": "Full text of the correct option",
  "explanation": "1-2 sentence explanation of why this is correct",
  "confidence": 0.95
}

Rules:
1. correct_option MUST be one of the provided option keys (A, B, C, D etc.)
2. For multiple-select questions use an array: ["A","C"]
3. confidence is 0.0–1.0
4. Output raw JSON only — no markdown fences`;
}

function buildUserPrompt(questionData) {
  const { question, options, question_type = 'single_choice' } = questionData;
  return `Question Type: ${question_type}

Question: ${question}

Options:
${Object.entries(options || {}).map(([k, v]) => `${k}) ${v}`).join('\n')}

Provide the JSON answer:`;
}

// ── FNV hash for caching ──────────────────────────────────────────────────────

function hashQuestion(question, options) {
  const combined = `${(question || '').trim().toLowerCase()}___${
    Object.keys(options || {}).sort().map(k => `${k}:${(options[k] || '').trim().toLowerCase()}`).join('|')
  }`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < combined.length; i++) {
    hash ^= combined.charCodeAt(i);
    hash = (hash * 0x01000193) >>> 0;
  }
  return hash.toString(16);
}

// ── Parse & validate JSON response ───────────────────────────────────────────

function parseAndValidateResponse(rawContent, availableOptions) {
  let cleaned = rawContent.trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const m = cleaned.match(/\{[\s\S]+\}/);
    if (m) {
      try { parsed = JSON.parse(m[0]); } catch { /* fall through */ }
    }
    if (!parsed) throw new Error('AI response was not valid JSON.');
  }

  const keys          = Object.keys(availableOptions || {});
  let   correctOption = parsed.correct_option;
  let   answerText    = parsed.answer || '';
  let   explanation   = parsed.explanation || 'No explanation provided.';
  let   confidence    = typeof parsed.confidence === 'number'
    ? Math.max(0, Math.min(1, parsed.confidence)) : 0.85;

  if (typeof correctOption === 'string') {
    correctOption = correctOption.trim().toUpperCase();
    const m = correctOption.match(/^([A-Z])/);
    if (m && keys.includes(m[1])) correctOption = m[1];
  }

  if (Array.isArray(correctOption)) {
    correctOption = correctOption.map(k => String(k).trim().toUpperCase());
  }

  if (typeof correctOption === 'string' && availableOptions?.[correctOption]) {
    answerText = availableOptions[correctOption];
  }

  const isUncertain = confidence < 0.60 ||
    (typeof correctOption === 'string' && keys.length > 0 && !keys.includes(correctOption));

  return { correct_option: correctOption, answer: answerText, explanation, confidence, is_uncertain: isUncertain };
}

// ── Fetch with timeout helper ─────────────────────────────────────────────────

async function fetchWithTimeout(url, options, timeoutMs = NETWORK_CONFIG.TIMEOUT_MS) {
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(tid);
    return res;
  } catch (err) {
    clearTimeout(tid);
    if (err.name === 'AbortError') throw new Error(`Request timed out after ${timeoutMs / 1000}s.`);
    throw err;
  }
}

// ════════════════════════════════════════════════════════════════════════════
//  PROVIDER IMPLEMENTATIONS
// ════════════════════════════════════════════════════════════════════════════

// ── 1. Google Gemini ──────────────────────────────────────────────────────────

async function gemini_testConnection(apiKey) {
  // Step 1: Fetch models
  const listUrl = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200';
  const listRes = await fetchWithTimeout(listUrl, {
    method:  'GET',
    headers: { 'x-goog-api-key': apiKey }
  }, 15000);

  if (!listRes.ok) {
    const body = await listRes.json().catch(() => ({}));
    const msg  = body?.error?.message || `HTTP ${listRes.status}`;
    if (listRes.status === 401 || listRes.status === 403) throw new Error(`Invalid Gemini API key: ${msg}`);
    throw new Error(`Gemini API error: ${msg}`);
  }

  const data   = await listRes.json();
  const usable = (data?.models || [])
    .filter(m => {
      const methods = m.supportedGenerationMethods || [];
      if (!methods.includes('generateContent')) return false;
      const lc = (m.name || '').toLowerCase();
      return !lc.includes('embedding') && !lc.includes('aqa') &&
             !lc.includes('imagen') && !lc.includes('tts');
    })
    .map(m => ({
      id:          m.name.replace(/^models\//, ''),
      displayName: m.displayName || m.name.replace(/^models\//, ''),
      description: m.description || ''
    }))
    .filter(m => !m.id.includes('2.5-flash') && !m.id.includes('2.5-pro'));

  if (usable.length === 0) throw new Error('No compatible Gemini models found for this API key.');

  // Pick best model: prefer 2.0-flash, then first available
  const best = usable.find(m => m.id.includes('gemini-2.0-flash')) || usable[0];

  // Step 2: Quick test call
  const testUrl = `https://generativelanguage.googleapis.com/v1beta/models/${best.id}:generateContent`;
  const testRes = await fetchWithTimeout(testUrl, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body:    JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: 'Reply with one word: OK' }] }],
      generationConfig: { temperature: 0.0, maxOutputTokens: 10 }
    })
  }, 12000);

  if (!testRes.ok) {
    const body = await testRes.json().catch(() => ({}));
    throw new Error(`Gemini test call failed: ${body?.error?.message || `HTTP ${testRes.status}`}`);
  }

  return { success: true, model: best.id, availableModels: usable };
}

async function gemini_solveQuestion(apiKey, modelId, questionData) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`;
  const payload = {
    contents:         [{ role: 'user', parts: [{ text: buildUserPrompt(questionData) }] }],
    systemInstruction: { parts: [{ text: buildSystemPrompt() }] },
    generationConfig:  { temperature: NETWORK_CONFIG.TEMPERATURE, maxOutputTokens: NETWORK_CONFIG.MAX_OUTPUT_TOKENS }
  };

  const res = await fetchWithTimeout(url, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body:    JSON.stringify(payload)
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(`Gemini API error (${res.status}): ${body?.error?.message || res.statusText}`);
  }

  const data       = await res.json();
  const rawContent = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawContent) throw new Error('Gemini returned an empty response.');
  return parseAndValidateResponse(rawContent, questionData.options);
}

// ── 2. DeepSeek ───────────────────────────────────────────────────────────────

async function deepseek_testConnection(apiKey) {
  // Test with a minimal chat completion
  const res = await fetchWithTimeout('https://api.deepseek.com/v1/chat/completions', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
    body:    JSON.stringify({
      model:       'deepseek-chat',
      messages:    [{ role: 'user', content: 'Reply with one word: OK' }],
      max_tokens:  10,
      temperature: 0.0
    })
  }, 15000);

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const msg  = body?.error?.message || `HTTP ${res.status}`;
    if (res.status === 401 || res.status === 403) throw new Error(`Invalid DeepSeek API key: ${msg}`);
    throw new Error(`DeepSeek API error: ${msg}`);
  }

  const provider = AI_PROVIDERS.deepseek;
  return {
    success:         true,
    model:           'deepseek-chat',
    availableModels: provider.models.map(m => ({ id: m.id, displayName: m.name, description: m.description }))
  };
}

async function deepseek_solveQuestion(apiKey, modelId, questionData) {
  const res = await fetchWithTimeout('https://api.deepseek.com/v1/chat/completions', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
    body:    JSON.stringify({
      model:       modelId,
      messages:    [
        { role: 'system',  content: buildSystemPrompt() },
        { role: 'user',    content: buildUserPrompt(questionData) }
      ],
      max_tokens:  NETWORK_CONFIG.MAX_OUTPUT_TOKENS,
      temperature: NETWORK_CONFIG.TEMPERATURE
    })
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(`DeepSeek API error (${res.status}): ${body?.error?.message || res.statusText}`);
  }

  const data       = await res.json();
  const rawContent = data?.choices?.[0]?.message?.content;
  if (!rawContent) throw new Error('DeepSeek returned an empty response.');
  return parseAndValidateResponse(rawContent, questionData.options);
}

// ── 3. Anthropic Claude ───────────────────────────────────────────────────────

async function claude_testConnection(apiKey) {
  const res = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
    method:  'POST',
    headers: {
      'Content-Type':      'application/json',
      'x-api-key':         apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model:      'claude-3-5-haiku-20241022',
      max_tokens: 10,
      messages:   [{ role: 'user', content: 'Reply with one word: OK' }]
    })
  }, 15000);

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const msg  = body?.error?.message || `HTTP ${res.status}`;
    if (res.status === 401 || res.status === 403) throw new Error(`Invalid Claude API key: ${msg}`);
    throw new Error(`Claude API error: ${msg}`);
  }

  const provider = AI_PROVIDERS.claude;
  return {
    success:         true,
    model:           'claude-3-5-haiku-20241022',
    availableModels: provider.models.map(m => ({ id: m.id, displayName: m.name, description: m.description }))
  };
}

async function claude_solveQuestion(apiKey, modelId, questionData) {
  const res = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
    method:  'POST',
    headers: {
      'Content-Type':      'application/json',
      'x-api-key':         apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model:      modelId,
      max_tokens: NETWORK_CONFIG.MAX_OUTPUT_TOKENS,
      system:     buildSystemPrompt(),
      messages:   [{ role: 'user', content: buildUserPrompt(questionData) }]
    })
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(`Claude API error (${res.status}): ${body?.error?.message || res.statusText}`);
  }

  const data       = await res.json();
  const rawContent = data?.content?.[0]?.text;
  if (!rawContent) throw new Error('Claude returned an empty response.');
  return parseAndValidateResponse(rawContent, questionData.options);
}

// ── 4. OpenAI ChatGPT ─────────────────────────────────────────────────────────

async function openai_testConnection(apiKey) {
  const res = await fetchWithTimeout('https://api.openai.com/v1/chat/completions', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
    body:    JSON.stringify({
      model:       'gpt-4o-mini',
      messages:    [{ role: 'user', content: 'Reply with one word: OK' }],
      max_tokens:  10,
      temperature: 0.0
    })
  }, 15000);

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const msg  = body?.error?.message || `HTTP ${res.status}`;
    if (res.status === 401 || res.status === 403) throw new Error(`Invalid OpenAI API key: ${msg}`);
    throw new Error(`OpenAI API error: ${msg}`);
  }

  const provider = AI_PROVIDERS.openai;
  return {
    success:         true,
    model:           'gpt-4o-mini',
    availableModels: provider.models.map(m => ({ id: m.id, displayName: m.name, description: m.description }))
  };
}

async function openai_solveQuestion(apiKey, modelId, questionData) {
  const res = await fetchWithTimeout('https://api.openai.com/v1/chat/completions', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
    body:    JSON.stringify({
      model:       modelId,
      messages:    [
        { role: 'system',  content: buildSystemPrompt() },
        { role: 'user',    content: buildUserPrompt(questionData) }
      ],
      max_tokens:  NETWORK_CONFIG.MAX_OUTPUT_TOKENS,
      temperature: NETWORK_CONFIG.TEMPERATURE
    })
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(`OpenAI API error (${res.status}): ${body?.error?.message || res.statusText}`);
  }

  const data       = await res.json();
  const rawContent = data?.choices?.[0]?.message?.content;
  if (!rawContent) throw new Error('OpenAI returned an empty response.');
  return parseAndValidateResponse(rawContent, questionData.options);
}

// ════════════════════════════════════════════════════════════════════════════
//  Main exported service class
// ════════════════════════════════════════════════════════════════════════════

export class AIService {
  constructor() {
    this.cache = new Map();
  }

  /**
   * Test the API connection for a given provider.
   * Returns { success, model, availableModels }
   */
  async testConnection(providerId, apiKey) {
    if (!apiKey || !apiKey.trim()) throw new Error('API key is empty.');
    const key = apiKey.trim();

    switch (providerId) {
      case 'gemini':   return gemini_testConnection(key);
      case 'deepseek': return deepseek_testConnection(key);
      case 'claude':   return claude_testConnection(key);
      case 'openai':   return openai_testConnection(key);
      default: throw new Error(`Unknown AI provider: ${providerId}`);
    }
  }

  /**
   * Solve a quiz question with the specified provider + model.
   * Returns the standard parsed answer object.
   */
  async solveQuestion(providerId, apiKey, modelId, questionData) {
    if (!apiKey) throw new Error(`API key not configured for ${providerId}.`);

    const { question, options } = questionData;
    const cacheKey = `${providerId}:${modelId}:${hashQuestion(question, options)}`;

    if (this.cache.has(cacheKey)) {
      return { ...this.cache.get(cacheKey), cached: true };
    }

    let result;
    let attempts = 0;
    const max    = NETWORK_CONFIG.MAX_RETRIES + 1;

    while (attempts < max) {
      attempts++;
      try {
        switch (providerId) {
          case 'gemini':   result = await gemini_solveQuestion(apiKey, modelId, questionData);   break;
          case 'deepseek': result = await deepseek_solveQuestion(apiKey, modelId, questionData); break;
          case 'claude':   result = await claude_solveQuestion(apiKey, modelId, questionData);   break;
          case 'openai':   result = await openai_solveQuestion(apiKey, modelId, questionData);   break;
          default: throw new Error(`Unknown AI provider: ${providerId}`);
        }
        this.cache.set(cacheKey, result);
        return { ...result, modelUsed: modelId, providerUsed: providerId, cached: false };

      } catch (err) {
        if (attempts >= max) throw err;
        // Retry on rate limit or server errors
        if (err.message.includes('429') || err.message.includes('500') || err.message.includes('503')) {
          await new Promise(r => setTimeout(r, NETWORK_CONFIG.RETRY_DELAY_MS * attempts));
          continue;
        }
        throw err; // Don't retry auth or format errors
      }
    }
  }

  clearCache() { this.cache.clear(); }
}
