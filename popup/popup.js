/**
 * AI Quiz Assistant - Popup Controller
 * Coordinates scanning and solving on the active tab and reflects status in real time.
 */

const PROVIDER_DISPLAY = {
  gemini:   { icon: '🔵', name: 'Gemini',   label: 'Gemini API Ready'   },
  deepseek: { icon: '🌊', name: 'DeepSeek', label: 'DeepSeek API Ready' },
  claude:   { icon: '🟠', name: 'Claude',   label: 'Claude API Ready'   },
  openai:   { icon: '🟢', name: 'ChatGPT',  label: 'ChatGPT API Ready'  }
};

document.addEventListener('DOMContentLoaded', async () => {
  // Elements
  const apiStatusDot = document.getElementById('api-status-dot');
  const apiStatusText = document.getElementById('api-status-text');
  const modelSelector = document.getElementById('model-selector');
  const scanBtn = document.getElementById('scan-page-btn');
  const solveBtn = document.getElementById('solve-all-btn');
  const stopBtn = document.getElementById('stop-scan-btn');
  const detectedCounter = document.getElementById('detected-counter');
  const solvedCounter = document.getElementById('solved-counter');
  const progressContainer = document.getElementById('progress-container');
  const progressText = document.getElementById('progress-text');
  const resultsList = document.getElementById('results-list');
  const resultsCount = document.getElementById('results-count');
  const toggleSidebarBtn = document.getElementById('toggle-sidebar-btn');

  let currentTabId = null;
  let questionsData = [];

  // 1. Get active tab
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab) {
    currentTabId = activeTab.id;
  }

  // 2. Load settings and verify API key
  async function checkApiConfig() {
    chrome.runtime.sendMessage({ action: 'GET_SETTINGS' }, (res) => {
      if (res?.success && res.data) {
        const { hasApiKey, activeProvider, providerKeys, providerModels, selectedModel, availableModels } = res.data;

        // Update provider tag in header
        const providerTag  = document.getElementById('popup-provider-tag');
        const pid          = activeProvider || 'gemini';
        const provInfo     = PROVIDER_DISPLAY[pid] || PROVIDER_DISPLAY.gemini;
        if (providerTag) providerTag.textContent = `${provInfo.icon} ${provInfo.name} Active`;

        // Update solve button label
        const solveBtn = document.getElementById('solve-all-btn');
        if (solveBtn) {
          const span = solveBtn.querySelector('span');
          if (span) span.textContent = `✨ Solve with ${provInfo.name}`;
        }

        // Update progress text
        const progressText = document.getElementById('progress-text');
        if (progressText) progressText.textContent = `${provInfo.name} AI is analyzing questions...`;

        // Populate model dropdown
        const curModels = providerModels?.[pid] ? [] : (availableModels || []);
        if (curModels.length > 0) {
          modelSelector.innerHTML = '';
          curModels.forEach((m, idx) => {
            const opt = document.createElement('option');
            opt.value = m.id;
            opt.textContent = m.displayName || m.id;
            if (m.id === (providerModels?.[pid] || selectedModel) || idx === 0) opt.selected = true;
            modelSelector.appendChild(opt);
          });
        } else if (providerModels?.[pid]) {
          modelSelector.value = providerModels[pid];
        } else if (selectedModel) {
          modelSelector.value = selectedModel;
        }

        if (hasApiKey) {
          apiStatusDot.className  = 'status-dot dot-connected';
          apiStatusText.textContent = provInfo.label;
        } else {
          apiStatusDot.className   = 'status-dot dot-error';
          apiStatusText.innerHTML  = '<a href="../settings/settings.html" target="_blank" style="color:#f87171;text-decoration:underline;">Set API Key</a>';
        }
      }
    });
  }

  await checkApiConfig();

  // Model change handler — saves for active provider
  modelSelector.addEventListener('change', () => {
    chrome.runtime.sendMessage({ action: 'GET_SETTINGS' }, res => {
      const pid = res?.data?.activeProvider || 'gemini';
      const curModels = res?.data?.providerModels || {};
      chrome.runtime.sendMessage({
        action:  'SAVE_SETTINGS',
        payload: { providerModels: { ...curModels, [pid]: modelSelector.value }, selectedModel: modelSelector.value }
      });
    });
  });

  // 3. Sync initial state from content script
  if (currentTabId) {
    chrome.tabs.sendMessage(currentTabId, { action: 'GET_PAGE_STATUS' }, (res) => {
      if (chrome.runtime.lastError) {
        // Content script might not be injected yet
        return;
      }
      if (res?.success && res.questions) {
        questionsData = res.questions;
        updateUI();
      }
    });
  }

  // 4. Scan Page Action
  scanBtn.addEventListener('click', async () => {
    if (!currentTabId) return;

    scanBtn.disabled = true;
    scanBtn.innerHTML = '<span>Scanning...</span>';

    try {
      chrome.tabs.sendMessage(currentTabId, { action: 'SCAN_PAGE' }, (res) => {
        scanBtn.disabled = false;
        scanBtn.innerHTML = `
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <span>Scan Current Page</span>
        `;

        if (chrome.runtime.lastError) {
          showErrorState('Cannot connect to page. If this page was already open, please refresh it once.');
          return;
        }

        if (res?.success) {
          syncQuestionsFromTab();
        }
      });
    } catch {
      scanBtn.disabled = false;
    }
  });

  // 5. Solve All Action
  // Note: content.js will auto-scan if no questions are loaded yet, so we
  // do NOT gate this on questionsData.length — just send the message.
  solveBtn.addEventListener('click', () => {
    if (!currentTabId) return;

    solveBtn.disabled = true;
    progressContainer.classList.remove('hidden');    progressText.textContent = 'Gemini AI is analyzing questions...';

    chrome.tabs.sendMessage(currentTabId, { action: 'SOLVE_ALL' }, (res) => {
      solveBtn.disabled = false;
      progressContainer.classList.add('hidden');
      if (chrome.runtime.lastError) {
        showErrorState('Cannot connect to page. Please refresh the quiz page and try again.');
        return;
      }
      syncQuestionsFromTab();
    });
  });

  // 6. Stop / Clear Action
  stopBtn.addEventListener('click', () => {
    if (!currentTabId) return;
    chrome.tabs.sendMessage(currentTabId, { action: 'CLEAR_HIGHLIGHTS' }, () => {
      questionsData = [];
      updateUI();
    });
  });

  // 7. Toggle In-Page Widget
  toggleSidebarBtn.addEventListener('click', () => {
    if (!currentTabId) return;
    chrome.tabs.sendMessage(currentTabId, { action: 'TOGGLE_SIDEBAR' });
  });

  /**
   * Syncs questions and answers from content script
   */
  function syncQuestionsFromTab() {
    if (!currentTabId) return;
    chrome.tabs.sendMessage(currentTabId, { action: 'GET_PAGE_STATUS' }, (res) => {
      if (res?.success && res.questions) {
        questionsData = res.questions;
        updateUI();
      }
    });
  }

  /**
   * Refreshes popup UI counters and questions feed
   */
  function updateUI() {
    const total = questionsData.length;
    const solved = questionsData.filter(q => q.solution).length;

    detectedCounter.textContent = total;
    solvedCounter.textContent = solved;
    resultsCount.textContent = `${total} question${total === 1 ? '' : 's'}`;

    solveBtn.disabled = total === 0;

    if (total === 0) {
      resultsList.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">📝</div>
          <p class="empty-title">No Quiz Questions Scanned</p>
          <p class="empty-desc">Open your university quiz portal and click <strong>Scan Current Page</strong>.</p>
        </div>
      `;
      return;
    }

    resultsList.innerHTML = '';

    questionsData.forEach(q => {
      const card = document.createElement('div');
      card.className = 'result-card';

      const solution = q.solution;

      card.innerHTML = `
        <div class="result-card-header">
          <span class="card-num-tag">Question ${q.number}</span>
          <span class="card-status-tag ${solution ? 'text-success' : 'text-muted'}">
          ${solution ? '✨ AI Solved' : '⏳ Detected'}
          </span>
        </div>
        <div class="card-q-text">${escapeHtml(q.question)}</div>
        
        <div class="card-options">
          ${Object.entries(q.options || {}).map(([key, text]) => {
            const isCorrect = solution && (
              solution.correct_option === key || 
              (Array.isArray(solution.correct_option) && solution.correct_option.includes(key))
            );
            return `
              <div class="card-opt ${isCorrect ? 'card-opt-selected' : ''}">
                <strong>${key}:</strong> ${escapeHtml(text)}
              </div>
            `;
          }).join('')}
        </div>

        ${solution ? `
          <div class="card-solution-box">
            <div class="sol-row">
              <span class="sol-badge">✨ Answer: Option ${solution.correct_option}</span>
              <span class="sol-conf">${Math.round((solution.confidence || 0.85) * 100)}% Confidence</span>
            </div>
            <div class="sol-explanation">
              <strong>Explanation:</strong> ${escapeHtml(solution.explanation)}
            </div>
          </div>
        ` : ''}
      `;

      resultsList.appendChild(card);
    });
  }

  function showErrorState(msg) {
    resultsList.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⚠️</div>
        <p class="empty-title" style="color:#ef4444;">Connection Notice</p>
        <p class="empty-desc">${escapeHtml(msg)}</p>
      </div>
    `;
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
});
