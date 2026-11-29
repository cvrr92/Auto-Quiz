/**
 * API Configuration & Model Constants — Multi-Provider
 * Supports: Google Gemini, DeepSeek, Anthropic Claude, OpenAI ChatGPT
 */

export const AI_PROVIDERS = {

  // ── Google Gemini ──────────────────────────────────────────────────────────
  gemini: {
    id:          'gemini',
    name:        'Google Gemini',
    shortName:   'Gemini',
    icon:        '🔵',
    color:       '#4285F4',
    keyPrefix:   'AIza',
    keyPlaceholder: 'AIzaSy...',
    keyHint:     'Get your key at aistudio.google.com/app/apikey',
    keyLink:     'https://aistudio.google.com/app/apikey',
    defaultModel: 'gemini-2.0-flash',
    models: [
      { id: 'gemini-2.0-flash',    name: 'Gemini 2.0 Flash',    description: 'Fast & accurate — recommended' },
      { id: 'gemini-1.5-flash',    name: 'Gemini 1.5 Flash',    description: 'Cost-effective multimodal' },
      { id: 'gemini-1.5-pro',      name: 'Gemini 1.5 Pro',      description: 'Deep reasoning' }
    ]
  },

  // ── DeepSeek ───────────────────────────────────────────────────────────────
  deepseek: {
    id:          'deepseek',
    name:        'DeepSeek',
    shortName:   'DeepSeek',
    icon:        '🌊',
    color:       '#00B4D8',
    keyPrefix:   'sk-',
    keyPlaceholder: 'sk-...',
    keyHint:     'Get your key at platform.deepseek.com/api_keys',
    keyLink:     'https://platform.deepseek.com/api_keys',
    defaultModel: 'deepseek-chat',
    models: [
      { id: 'deepseek-chat',       name: 'DeepSeek V3 (Chat)',   description: 'Latest flagship — fast & smart' },
      { id: 'deepseek-reasoner',   name: 'DeepSeek R1 (Reasoner)', description: 'Chain-of-thought reasoning' }
    ]
  },

  // ── Anthropic Claude ───────────────────────────────────────────────────────
  claude: {
    id:          'claude',
    name:        'Anthropic Claude',
    shortName:   'Claude',
    icon:        '🟠',
    color:       '#D97706',
    keyPrefix:   'sk-ant-',
    keyPlaceholder: 'sk-ant-...',
    keyHint:     'Get your key at console.anthropic.com/keys',
    keyLink:     'https://console.anthropic.com/keys',
    defaultModel: 'claude-3-5-haiku-20241022',
    models: [
      { id: 'claude-3-5-haiku-20241022',  name: 'Claude 3.5 Haiku',  description: 'Fastest & cheapest — recommended' },
      { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet', description: 'Balanced intelligence & speed' },
      { id: 'claude-3-opus-20240229',     name: 'Claude 3 Opus',     description: 'Most powerful reasoning' }
    ]
  },

  // ── OpenAI ChatGPT ─────────────────────────────────────────────────────────
  openai: {
    id:          'openai',
    name:        'OpenAI ChatGPT',
    shortName:   'ChatGPT',
    icon:        '🟢',
    color:       '#10A37F',
    keyPrefix:   'sk-',
    keyPlaceholder: 'sk-...',
    keyHint:     'Get your key at platform.openai.com/api-keys',
    keyLink:     'https://platform.openai.com/api-keys',
    defaultModel: 'gpt-4o-mini',
    models: [
      { id: 'gpt-4o-mini',    name: 'GPT-4o Mini',   description: 'Fast, affordable — recommended' },
      { id: 'gpt-4o',         name: 'GPT-4o',         description: 'Most capable multimodal model' },
      { id: 'gpt-4-turbo',    name: 'GPT-4 Turbo',   description: 'High intelligence, context-rich' },
      { id: 'gpt-3.5-turbo',  name: 'GPT-3.5 Turbo', description: 'Legacy fast model' }
    ]
  }
};

// Default settings stored in chrome.storage.local
export const DEFAULT_SETTINGS = {
  // Active provider + per-provider keys
  activeProvider:  'gemini',
  providerKeys: {
    gemini:   '',
    deepseek: '',
    claude:   '',
    openai:   ''
  },
  providerModels: {
    gemini:   'gemini-2.0-flash',
    deepseek: 'deepseek-chat',
    claude:   'claude-3-5-haiku-20241022',
    openai:   'gpt-4o-mini'
  },
  // Legacy keys (kept for backward compatibility)
  apiKey:         '',
  selectedModel:  '',
  availableModels: [],
  // General preferences
  portalPreset:            'auto',
  enableSidebar:           true,
  autoHighlight:           true,
  autoScanOnNavigation:    true
};

// Network settings
export const NETWORK_CONFIG = {
  TIMEOUT_MS:      25000,
  MAX_RETRIES:     2,
  RETRY_DELAY_MS:  1500,
  TEMPERATURE:     0.1,
  MAX_OUTPUT_TOKENS: 1024
};
