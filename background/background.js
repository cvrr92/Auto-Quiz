/**
 * AI Quiz Assistant - Background Service Worker (Manifest V3)
 * Multi-Provider: Google Gemini, DeepSeek, Anthropic Claude, OpenAI ChatGPT
 * API keys never reach webpage scripts — all AI calls happen here.
 */

import { AI_PROVIDERS, DEFAULT_SETTINGS, NETWORK_CONFIG } from '../services/apiConfig.js';
import { AIService } from '../services/geminiService.js';

const aiService = new AIService();

// ── Storage helpers ───────────────────────────────────────────────────────────

function getStoredSettings() {
  return new Promise(resolve => {
    chrome.storage.local.get(null, items => {
      resolve({ ...DEFAULT_SETTINGS, ...items });
    });
  });
}

function saveToStorage(payload) {
  return new Promise(resolve => chrome.storage.local.set(payload, resolve));
}

// ── Resolve active provider + key for current operation ───────────────────────

function resolveActiveProvider(settings) {
  const pid    = settings.activeProvider || 'gemini';
  const keys   = settings.providerKeys   || {};
  const models = settings.providerModels || {};

  // Try the active provider first; fall back to any provider that has a key
  let resolvedPid   = pid;
  let resolvedKey   = (keys[pid] || '').trim();
  let resolvedModel = (models[pid] || AI_PROVIDERS[pid]?.defaultModel || '');

  if (!resolvedKey) {
    for (const fallbackPid of Object.keys(keys)) {
      const k = (keys[fallbackPid] || '').trim();
      if (k) {
        resolvedPid   = fallbackPid;
        resolvedKey   = k;
        resolvedModel = (models[fallbackPid] || AI_PROVIDERS[fallbackPid]?.defaultModel || '');
        break;
      }
    }
  }

  // Legacy single-key backward compatibility
  if (!resolvedKey && settings.apiKey) {
    resolvedPid   = 'gemini';
    resolvedKey   = settings.apiKey.trim();
    resolvedModel = settings.selectedModel || AI_PROVIDERS.gemini.defaultModel;
  }

  return { providerId: resolvedPid, apiKey: resolvedKey, modelId: resolvedModel };
}

// ── Message dispatcher ────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const { action, payload } = message;

  (async () => {
    try {
      switch (action) {

        // ── Returns full stored config ───────────────────────────────────────
        case 'GET_SETTINGS': {
          const s = await getStoredSettings();
          // Compute hasApiKey across all providers + legacy
          const keys = s.providerKeys || {};
          const hasAnyKey = Object.values(keys).some(k => k?.trim()) || Boolean(s.apiKey?.trim());
          sendResponse({ success: true, data: { ...s, hasApiKey: hasAnyKey } });
          break;
        }

        // ── Saves any subset of settings ─────────────────────────────────────
        case 'SAVE_SETTINGS': {
          if (!payload) throw new Error('No settings payload provided.');
          await saveToStorage(payload);
          sendResponse({ success: true });
          break;
        }

        // ── Test connection for a specific provider ───────────────────────────
        case 'TEST_PROVIDER_CONNECTION': {
          const { providerId, apiKey } = payload || {};
          if (!providerId) throw new Error('No providerId specified.');
          if (!apiKey)     throw new Error('API key is missing.');

          const result = await aiService.testConnection(providerId, apiKey.trim());
          sendResponse({ success: true, data: result });
          break;
        }

        // ── Legacy: test connection (uses active provider) ────────────────────
        case 'TEST_API_CONNECTION': {
          const s      = await getStoredSettings();
          const keyRaw = (payload?.apiKey || s.providerKeys?.gemini || s.apiKey || '').trim();
          if (!keyRaw) throw new Error('API key is missing. Please add your API key in Settings.');

          const result = await aiService.testConnection('gemini', keyRaw);
          if (result.success && result.model) {
            const newKeys   = { ...(s.providerKeys || {}), gemini: keyRaw };
            const newModels = { ...(s.providerModels || {}), gemini: result.model };
            await saveToStorage({ providerKeys: newKeys, providerModels: newModels, apiKey: keyRaw });
          }
          sendResponse({ success: true, data: result });
          break;
        }

        // ── Solve a single quiz question ──────────────────────────────────────
        case 'SOLVE_QUESTION': {
          const s = await getStoredSettings();
          const { providerId, apiKey, modelId } = resolveActiveProvider(s);

          if (!apiKey) {
            throw new Error('No API key configured. Please add an API key in Settings.');
          }

          const solution = await aiService.solveQuestion(providerId, apiKey, modelId, payload.questionData);
          sendResponse({ success: true, data: solution });
          break;
        }

        // ── Solve multiple questions sequentially ─────────────────────────────
        case 'SOLVE_BATCH': {
          const s = await getStoredSettings();
          const { providerId, apiKey, modelId } = resolveActiveProvider(s);

          if (!apiKey) throw new Error('No API key configured.');

          const results = [];
          for (const q of (payload?.questions || [])) {
            try {
              const sol = await aiService.solveQuestion(providerId, apiKey, modelId, q);
              results.push({ id: q.id, success: true, solution: sol });
            } catch (err) {
              results.push({ id: q.id, success: false, error: err.message });
            }
          }
          sendResponse({ success: true, data: results });
          break;
        }

        // ── Clear answer cache ────────────────────────────────────────────────
        case 'CLEAR_CACHE': {
          aiService.clearCache();
          sendResponse({ success: true });
          break;
        }

        default:
          sendResponse({ success: false, error: `Unknown action: ${action}` });
      }
    } catch (err) {
      sendResponse({ success: false, error: err.message || String(err) });
    }
  })();

  return true; // keep channel open for async sendResponse
});

// ── First-install defaults ────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async details => {
  if (details.reason === 'install') {
    const existing = await new Promise(r => chrome.storage.local.get(null, r));
    const toSet    = {};
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
      if (!(k in existing)) toSet[k] = v;
    }
    if (Object.keys(toSet).length) chrome.storage.local.set(toSet);
  }
});
