/**
 * AI Quiz Assistant - Settings Page Controller (Multi-Provider)
 * Manages per-provider API keys, model selection, and active provider switching.
 */

const PROVIDERS = ['gemini', 'deepseek', 'claude', 'openai'];

const PROVIDER_DISPLAY = {
  gemini:   { icon: '🔵', name: 'Google Gemini',   badgeClass: 'gemini-badge'   },
  deepseek: { icon: '🌊', name: 'DeepSeek',         badgeClass: 'deepseek-badge' },
  claude:   { icon: '🟠', name: 'Anthropic Claude', badgeClass: 'claude-badge'   },
  openai:   { icon: '🟢', name: 'OpenAI ChatGPT',   badgeClass: 'openai-badge'   }
};

document.addEventListener('DOMContentLoaded', async () => {

  // ── State ───────────────────────────────────────────────────────────────────
  let activeProvider = 'gemini';
  let currentTab     = 'gemini';

  // ── Load saved settings ─────────────────────────────────────────────────────
  async function loadSettings() {
    return new Promise(resolve => {
      chrome.runtime.sendMessage({ action: 'GET_SETTINGS' }, res => {
        if (chrome.runtime.lastError) {
          console.warn('[Settings] load error:', chrome.runtime.lastError.message);
          resolve({}); return;
        }
        resolve(res?.success ? (res.data || {}) : {});
      });
    });
  }

  const settings = await loadSettings();
  activeProvider = settings.activeProvider || 'gemini';

  // Fill key inputs + model selects from saved data
  const providerKeys   = settings.providerKeys   || {};
  const providerModels = settings.providerModels || {};

  PROVIDERS.forEach(pid => {
    const keyInput = document.getElementById(`key-${pid}`);
    if (keyInput && providerKeys[pid]) keyInput.value = providerKeys[pid];

    const modelSel = document.getElementById(`model-${pid}`);
    if (modelSel && providerModels[pid]) modelSel.value = providerModels[pid];
  });

  // Fill other settings
  const portalSel     = document.getElementById('portal-preset-select');
  const sidebarToggle = document.getElementById('enable-sidebar-toggle');
  const highlightTgl  = document.getElementById('auto-highlight-toggle');
  const scanToggle    = document.getElementById('auto-scan-toggle');

  if (settings.portalPreset)                                 portalSel.value      = settings.portalPreset;
  if (typeof settings.enableSidebar === 'boolean')           sidebarToggle.checked = settings.enableSidebar;
  if (typeof settings.autoHighlight === 'boolean')           highlightTgl.checked  = settings.autoHighlight;
  if (typeof settings.autoScanOnNavigation === 'boolean')    scanToggle.checked    = settings.autoScanOnNavigation;

  // Update the UI reflecting loaded state
  refreshActiveBadge();
  refreshKeyOverview(providerKeys);
  refreshSetActiveButtons();

  // ── Tab switching ───────────────────────────────────────────────────────────
  document.getElementById('provider-tabs').addEventListener('click', e => {
    const btn = e.target.closest('.provider-tab');
    if (!btn) return;
    const pid = btn.dataset.provider;
    if (!pid) return;

    currentTab = pid;

    // Update tab styles
    document.querySelectorAll('.provider-tab').forEach(t => t.classList.remove('active'));
    btn.classList.add('active');

    // Show matching panel
    document.querySelectorAll('.provider-panel').forEach(p => p.classList.add('hidden'));
    document.getElementById(`panel-${pid}`).classList.remove('hidden');

    // Hide any stale test results
    hideResult(pid);
  });

  // ── Show/hide key visibility ─────────────────────────────────────────────────
  document.querySelectorAll('.toggle-vis').forEach(btn => {
    btn.addEventListener('click', () => {
      const inp = document.getElementById(btn.dataset.target);
      if (!inp) return;
      inp.type         = inp.type === 'password' ? 'text' : 'password';
      btn.textContent  = inp.type === 'password' ? '👁️' : '🙈';
    });
  });

  // ── Set as Active Provider buttons ───────────────────────────────────────────
  PROVIDERS.forEach(pid => {
    const btn = document.getElementById(`set-active-${pid}`);
    if (!btn) return;
    btn.addEventListener('click', () => {
      activeProvider = pid;
      chrome.runtime.sendMessage({ action: 'SAVE_SETTINGS', payload: { activeProvider: pid } }, () => {
        showBanner(`✅ ${PROVIDER_DISPLAY[pid].name} is now the active AI provider.`, 'success');
        refreshActiveBadge();
        refreshSetActiveButtons();
      });
    });
  });

  // ── Save Key buttons ──────────────────────────────────────────────────────────
  document.querySelectorAll('.save-provider-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const pid   = btn.dataset.provider;
      const key   = document.getElementById(`key-${pid}`)?.value?.trim();
      const model = document.getElementById(`model-${pid}`)?.value;

      if (!key) {
        showBanner(`Please enter a ${PROVIDER_DISPLAY[pid].name} API key first.`, 'error');
        return;
      }

      btn.disabled    = true;
      btn.textContent = '⏳ Saving...';

      // Build updated providerKeys + providerModels
      const curSettings = await loadSettings();
      const newKeys   = { ...(curSettings.providerKeys || {}),   [pid]: key   };
      const newModels = { ...(curSettings.providerModels || {}), [pid]: model };

      chrome.runtime.sendMessage({
        action:  'SAVE_SETTINGS',
        payload: { providerKeys: newKeys, providerModels: newModels }
      }, () => {
        btn.disabled    = false;
        btn.textContent = '💾 Save Key';
        showBanner(`${PROVIDER_DISPLAY[pid].icon} ${PROVIDER_DISPLAY[pid].name} key saved.`, 'success');
        refreshKeyOverview(newKeys);
      });
    });
  });

  // ── Test Connection buttons ───────────────────────────────────────────────────
  document.querySelectorAll('.test-provider-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const pid   = btn.dataset.provider;
      const key   = document.getElementById(`key-${pid}`)?.value?.trim();

      if (!key) {
        showBanner(`Please enter a ${PROVIDER_DISPLAY[pid].name} API key first.`, 'error');
        return;
      }

      btn.disabled    = true;
      btn.textContent = '⏳ Testing...';
      showResult(pid, 'loading', 'Connecting to AI provider — this may take a few seconds...');

      chrome.runtime.sendMessage(
        { action: 'TEST_PROVIDER_CONNECTION', payload: { providerId: pid, apiKey: key } },
        async res => {
          btn.disabled    = false;
          btn.textContent = '⚡ Test Connection';

          if (chrome.runtime.lastError) {
            showResult(pid, 'error', `Extension error: ${chrome.runtime.lastError.message}`);
            return;
          }

          if (res?.success && res.data) {
            const { model, availableModels } = res.data;

            // Update model dropdown with live models if returned
            if (availableModels && availableModels.length > 0) {
              const sel = document.getElementById(`model-${pid}`);
              if (sel) {
                sel.innerHTML = '';
                availableModels.forEach((m, idx) => {
                  const opt = document.createElement('option');
                  opt.value = m.id;
                  opt.textContent = idx === 0 ? `${m.displayName} ★ Best Available` : (m.displayName || m.id);
                  if (m.id === model || idx === 0) opt.selected = true;
                  sel.appendChild(opt);
                });
              }
            }

            showResult(pid, 'success', `✅ Connected! Model: ${model}`);
            showBanner(`${PROVIDER_DISPLAY[pid].icon} ${PROVIDER_DISPLAY[pid].name} key verified! Active model: ${model}`, 'success');

            // Auto-save verified key + best model
            const curSettings = await loadSettings();
            const newKeys   = { ...(curSettings.providerKeys || {}),   [pid]: key   };
            const newModels = { ...(curSettings.providerModels || {}), [pid]: model };
            chrome.runtime.sendMessage({
              action:  'SAVE_SETTINGS',
              payload: { providerKeys: newKeys, providerModels: newModels }
            }, () => refreshKeyOverview(newKeys));

          } else {
            showResult(pid, 'error', `❌ ${res?.error || 'Connection failed. Please verify your API key.'}`);
          }
        }
      );
    });
  });

  // ── Remove Key buttons ────────────────────────────────────────────────────────
  document.querySelectorAll('.remove-provider-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const pid  = btn.dataset.provider;
      const name = PROVIDER_DISPLAY[pid].name;
      if (!confirm(`Remove your saved ${name} API key?`)) return;

      const inp = document.getElementById(`key-${pid}`);
      if (inp) inp.value = '';

      const curSettings = await loadSettings();
      const newKeys   = { ...(curSettings.providerKeys || {}),   [pid]: '' };
      const newModels = { ...(curSettings.providerModels || {}) };

      chrome.runtime.sendMessage({
        action:  'SAVE_SETTINGS',
        payload: { providerKeys: newKeys, providerModels: newModels }
      }, () => {
        showBanner(`${name} API key removed.`, 'success');
        hideResult(pid);
        refreshKeyOverview(newKeys);
      });
    });
  });

  // ── Portal settings save ──────────────────────────────────────────────────────
  document.getElementById('save-portal-btn').addEventListener('click', () => {
    chrome.runtime.sendMessage({
      action:  'SAVE_SETTINGS',
      payload: { portalPreset: portalSel.value }
    }, () => showBanner('Portal settings saved.', 'success'));
  });

  // ── Behavior settings save ────────────────────────────────────────────────────
  document.getElementById('save-behavior-btn').addEventListener('click', () => {
    chrome.runtime.sendMessage({
      action:  'SAVE_SETTINGS',
      payload: {
        enableSidebar:        sidebarToggle.checked,
        autoHighlight:        highlightTgl.checked,
        autoScanOnNavigation: scanToggle.checked
      }
    }, () => showBanner('Display preferences saved.', 'success'));
  });

  // ── UI helpers ────────────────────────────────────────────────────────────────

  function refreshActiveBadge() {
    const badge = document.getElementById('active-provider-badge');
    if (!badge) return;
    const info = PROVIDER_DISPLAY[activeProvider] || PROVIDER_DISPLAY.gemini;
    badge.textContent = `${info.icon} ${info.name}`;
    badge.className   = `provider-badge ${info.badgeClass}`;
  }

  function refreshSetActiveButtons() {
    PROVIDERS.forEach(pid => {
      const btn = document.getElementById(`set-active-${pid}`);
      if (!btn) return;
      if (pid === activeProvider) {
        btn.textContent = '✅ Active Provider';
        btn.classList.add('is-active');
      } else {
        btn.textContent = '✅ Set as Active Provider';
        btn.classList.remove('is-active');
      }
    });
  }

  function refreshKeyOverview(keys) {
    PROVIDERS.forEach(pid => {
      const badge = document.getElementById(`kbadge-${pid}`);
      if (!badge) return;
      const hasKey = !!(keys?.[pid]?.trim());
      badge.textContent = hasKey ? '✓ Saved' : 'No Key';
      badge.className   = `ks-badge ${hasKey ? 'saved' : 'missing'}`;
    });
  }

  function showResult(pid, type, message) {
    const box = document.getElementById(`result-${pid}`);
    if (!box) return;
    box.className = `test-result-box test-${type}`;
    box.classList.remove('hidden');
    box.querySelector('.result-icon').textContent    = type === 'loading' ? '⏳' : type === 'success' ? '✅' : '❌';
    box.querySelector('.result-message').textContent = message;
  }

  function hideResult(pid) {
    const box = document.getElementById(`result-${pid}`);
    if (box) box.classList.add('hidden');
  }

  let _bannerTimer;
  function showBanner(message, type = 'success') {
    const banner = document.getElementById('status-banner');
    banner.textContent = message;
    banner.className   = `status-banner banner-${type}`;
    banner.classList.remove('hidden');
    clearTimeout(_bannerTimer);
    _bannerTimer = setTimeout(() => banner.classList.add('hidden'), 7000);
  }
});
