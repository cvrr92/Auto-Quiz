/**
 * AI Quiz Assistant - Main Content Script
 * Features:
 *  - Freely draggable anywhere on screen (H + V) by dragging the pill or panel header
 *  - Double-click anywhere on the panel body to also start dragging
 *  - Page stays clickable (widget only occupies its visual footprint)
 *  - START button: auto-detects question → Gemini solves → ticks radio → clicks Save & Next
 *  - STOP button: stops the auto-pilot loop
 *  - API unchanged — all Gemini calls go through background service worker
 */

(function () {
  'use strict';

  if (window.__AI_QUIZ_ASSISTANT_INJECTED__) return;
  window.__AI_QUIZ_ASSISTANT_INJECTED__ = true;

  const POS_KEY            = 'ai_quiz_widget_pos';
  const DELAY_AFTER_ANSWER = 1200; // ms between selecting answer and clicking Save & Next
  const DELAY_AFTER_NEXT   = 2500; // ms to wait for next question to load

  class ContentController {
    constructor() {
      this.sidebarElement = null;
      this.isMinimized    = true;
      this.isSolving      = false;
      this.isAutoPilot    = false;
      this._stopRequested = false;
      this.questions      = [];
      this.solutions      = new Map();

      // Drag state
      this._dragging    = false;
      this._wasDragged  = false;
      this._startX      = 0;
      this._startY      = 0;
      this._startLeft   = 0;
      this._startTop    = 0;

      this.init();
    }

    // ── Init ──────────────────────────────────────────────────────────────────
    async init() {
      const settings = await this.getSettings();
      if (settings?.enableSidebar !== false) {
        this.injectSidebar();
      }

      if (settings?.autoScanOnNavigation !== false) {
        window.PageScanner.startObserving((questions) => {
          this.handleQuestionsDetected(questions, false);
        });
      }

      setTimeout(() => {
        const found = window.PageScanner.scan();
        if (found.length > 0) this.handleQuestionsDetected(found, false);
      }, 1000);

      chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        this.handleMessage(message, sendResponse);
        return true;
      });
    }

    async getSettings() {
      return new Promise((resolve) => {
        chrome.runtime.sendMessage({ action: 'GET_SETTINGS' }, (res) => {
          resolve(res?.data || {});
        });
      });
    }

    // ── Message router ────────────────────────────────────────────────────────
    handleMessage(message, sendResponse) {
      switch (message.action) {
        case 'SCAN_PAGE': {
          const found = window.PageScanner.scan();
          this.handleQuestionsDetected(found, false);
          sendResponse({
            success: true,
            count: found.length,
            questions: found.map(q => ({ id: q.id, number: q.number, question: q.question, options: q.options }))
          });
          break;
        }
        case 'SOLVE_ALL':
          this.solveAllQuestions().then(() => sendResponse({ success: true, count: this.questions.length }));
          break;
        case 'CLEAR_HIGHLIGHTS':
          window.Highlighter.clearAll();
          this.solutions.clear();
          this.renderSidebarQuestions();
          sendResponse({ success: true });
          break;
        case 'TOGGLE_SIDEBAR':
          this.toggleSidebar();
          sendResponse({ success: true, isMinimized: this.isMinimized });
          break;
        case 'GET_PAGE_STATUS':
          sendResponse({
            success: true,
            questionCount: this.questions.length,
            solvedCount: this.solutions.size,
            questions: this.questions.map(q => ({
              id: q.id, number: q.number, question: q.question, options: q.options,
              solution: this.solutions.get(q.id) || null
            }))
          });
          break;
        default:
          sendResponse({ success: false, error: 'Unknown action' });
      }
    }

    // ── Question handling ─────────────────────────────────────────────────────
    handleQuestionsDetected(detectedQuestions, autoSolve = false) {
      this.questions = detectedQuestions;
      this.updateSidebarHeader();
      this.renderSidebarQuestions();
      if (autoSolve) this.solveAllQuestions();
    }

    // ── Standard "Solve All" (highlights only, no auto-click) ─────────────────
    async solveAllQuestions() {
      if (this.isSolving) return;
      
      // Scan first if no questions loaded yet
      if (this.questions.length === 0) {
        const found = window.PageScanner.scan();
        this.handleQuestionsDetected(found, false);
      }
      
      if (this.questions.length === 0) {
        this.updateStatus('⚠️ No questions detected on this page.');
        return;
      }

      this.isSolving = true;
      this.updateStatus('Analyzing with Gemini AI…');

      for (const q of this.questions) {
        if (this._stopRequested) break;
        if (this.solutions.has(q.id)) {
          window.Highlighter.highlight(q, this.solutions.get(q.id));
          continue;
        }
        this.updateQuestionCardStatus(q.id, 'solving');

        try {
          const response = await this.askGemini(q);
          if (response?.success && response.data) {
            this.solutions.set(q.id, response.data);
            window.Highlighter.highlight(q, response.data);
            this.updateQuestionCardStatus(q.id, 'solved', response.data);
          } else {
            this.updateQuestionCardStatus(q.id, 'error', null, response?.error || 'Failed.');
          }
        } catch (err) {
          this.updateQuestionCardStatus(q.id, 'error', null, err.message);
        }
      }

      this.isSolving = false;
      this.updateStatus(`Done — ${this.solutions.size} of ${this.questions.length} solved.`);
    }

    // ── Ask Gemini helper ─────────────────────────────────────────────────────
    askGemini(q) {
      return new Promise((resolve) => {
        chrome.runtime.sendMessage({
          action: 'SOLVE_QUESTION',
          payload: {
            questionData: {
              id: q.id,
              question: q.question,
              options: q.options,
              question_type: q.question_type || 'single_choice'
            }
          }
        }, (res) => {
          if (chrome.runtime.lastError) {
            resolve({ success: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(res);
          }
        });
      });
    }

    // ── AUTO-PILOT: Start ─────────────────────────────────────────────────────
    async startAutoPilot() {
      if (this.isAutoPilot) return;
      this.isAutoPilot    = true;
      this._stopRequested = false;
      this.updateAutoPilotButtons(true);
      this.updateStatus('🤖 Auto-pilot running…');

      let questionCount = 0;

      while (!this._stopRequested) {
        // Step 1: Scan
        const found = window.PageScanner.scan();
        if (found.length === 0) {
          this.updateStatus('⚠️ No question found. Auto-pilot stopped.');
          break;
        }

        const q = found[0];
        questionCount++;
        this.questions = found;
        this.updateSidebarHeader();
        this.renderSidebarQuestions();
        this.updateQuestionCardStatus(q.id, 'solving');
        this.updateStatus(`🤖 Q${questionCount}: Asking Gemini…`);

        // Step 2: Gemini
        let solution = null;
        try {
          const resp = await this.askGemini(q);
          if (resp?.success && resp.data) {
            solution = resp.data;
            this.solutions.set(q.id, solution);
            window.Highlighter.highlight(q, solution);
            this.updateQuestionCardStatus(q.id, 'solved', solution);
            this.updateStatus(`🤖 Q${questionCount}: Option ${solution.correct_option} (${Math.round((solution.confidence||0.85)*100)}%)`);
          } else {
            this.updateStatus(`⚠️ Gemini error — ${resp?.error || 'unknown'}. Stopping.`);
            this.updateQuestionCardStatus(q.id, 'error', null, resp?.error || 'Failed.');
            break;
          }
        } catch (err) {
          this.updateStatus(`⚠️ Error: ${err.message}`);
          break;
        }

        if (this._stopRequested) break;

        // Step 3: Click the radio
        const clicked = this.clickAnswerOnPage(q, solution);
        if (!clicked) {
          this.updateStatus(`⚠️ Could not click radio for option ${solution.correct_option}.`);
        }

        // Step 4: Wait so user sees selection
        await this.sleep(DELAY_AFTER_ANSWER);
        if (this._stopRequested) break;

        // Step 5: Click Save & Next
        const nextClicked = this.clickSaveAndNext();
        if (!nextClicked) {
          this.updateStatus(`✅ Q${questionCount} done — no Save & Next button found. Quiz may be complete.`);
          break;
        }

        this.updateStatus(`🤖 Q${questionCount} submitted. Loading next…`);

        // Step 6: Wait for next question
        await this.sleep(DELAY_AFTER_NEXT);
        if (this._stopRequested) break;

        // Reset for next question
        this.solutions.clear();
        window.Highlighter.clearAll();
        // Reset PageScanner so the new question isn't deduped
        window.PageScanner.reset();
      }

      this.isAutoPilot    = false;
      this._stopRequested = false;
      this.updateAutoPilotButtons(false);
    }

    stopAutoPilot() {
      this._stopRequested = true;
      this.updateStatus('⏹ Stopping…');
    }

    // ── Click the correct radio on the PAGE ───────────────────────────────────
    clickAnswerOnPage(question, solution) {
      const correctKey = Array.isArray(solution.correct_option)
        ? solution.correct_option[0]
        : String(solution.correct_option).toUpperCase();

      // 1. Try inputElements map
      const inputEl = question.inputElements?.[correctKey];
      if (inputEl && (inputEl.type === 'radio' || inputEl.type === 'checkbox')) {
        this.fireClick(inputEl);
        return true;
      }

      // 2. Scan all radios on page
      const radios = document.querySelectorAll('input[type="radio"], input[type="checkbox"]');
      for (const radio of radios) {
        // Skip our own widget's inputs
        if (radio.closest('#ai-quiz-assistant-root')) continue;

        const val = (radio.value || '').trim().toUpperCase();
        if (val === correctKey) { this.fireClick(radio); return true; }

        // Label text
        let labelEl = radio.closest('label') || (radio.id && document.querySelector(`label[for="${radio.id}"]`));
        if (labelEl) {
          const txt = labelEl.innerText.trim().toUpperCase();
          if (txt.startsWith(correctKey)) { this.fireClick(radio); return true; }
        }

        // Parent text (for GLA "O A O B O C O D" row)
        const parent = radio.parentElement;
        if (parent) {
          const pTxt = (parent.innerText || '').trim().toUpperCase();
          if (pTxt.startsWith(correctKey) && pTxt.length <= 3) {
            this.fireClick(radio); return true;
          }
        }
      }
      return false;
    }

    fireClick(el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.focus();
      el.checked = true;
      ['mousedown', 'mouseup', 'click'].forEach(n =>
        el.dispatchEvent(new MouseEvent(n, { bubbles: true, cancelable: true }))
      );
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('input',  { bubbles: true }));
    }

    // ── Click "Save & Next" on the page ──────────────────────────────────────
    clickSaveAndNext() {
      const allBtns = document.querySelectorAll('button, input[type="button"], input[type="submit"], a');
      for (const btn of allBtns) {
        if (btn.closest('#ai-quiz-assistant-root')) continue;
        const txt = (btn.textContent || btn.value || '').trim().toLowerCase();
        if (txt.includes('save') && txt.includes('next')) { btn.click(); return true; }
        if (txt === 'save & next' || txt === 'save and next') { btn.click(); return true; }
      }
      // Fallback: any "next" button
      for (const btn of allBtns) {
        if (btn.closest('#ai-quiz-assistant-root')) continue;
        const txt = (btn.textContent || btn.value || '').toLowerCase();
        if (txt.includes('next')) { btn.click(); return true; }
      }
      return false;
    }

    // Interruptible sleep — resolves early (within 50 ms) if _stopRequested is set
    sleep(ms) {
      return new Promise(resolve => {
        const tick = 50;
        let elapsed = 0;
        const id = setInterval(() => {
          elapsed += tick;
          if (elapsed >= ms || this._stopRequested) {
            clearInterval(id);
            resolve();
          }
        }, tick);
      });
    }

    // ── Inject sidebar widget ─────────────────────────────────────────────────
    injectSidebar() {
      if (document.getElementById('ai-quiz-assistant-root')) return;

      const root = document.createElement('div');
      root.id = 'ai-quiz-assistant-root';

      root.innerHTML = `
        <!-- Pill (collapsed state) -->
        <button id="ai-quiz-trigger-pill" class="ai-quiz-pill" title="Click to open · Drag to move">
          <span class="ai-quiz-pill-sparkle">✨</span>
          <span class="ai-quiz-pill-text">AI Quiz</span>
          <span id="ai-quiz-pill-count" class="ai-quiz-pill-badge">0</span>
        </button>

        <!-- Panel (expanded state) -->
        <aside id="ai-quiz-panel" class="ai-quiz-panel ai-quiz-collapsed">
          <header class="ai-quiz-header" id="ai-quiz-panel-header">
            <div class="ai-quiz-brand">
              <span class="ai-quiz-logo">✨</span>
              <div>
                <h3 class="ai-quiz-title">AI Quiz Assistant</h3>
                <span class="ai-quiz-subtitle">Powered by Gemini · Drag header to move</span>
              </div>
            </div>
            <button id="ai-quiz-close-btn" class="ai-quiz-icon-btn" title="Minimize">✕</button>
          </header>

          <div class="ai-quiz-toolbar">
            <button id="ai-quiz-scan-btn"  class="ai-quiz-btn ai-quiz-btn-secondary">🔍 Scan</button>
            <button id="ai-quiz-solve-btn" class="ai-quiz-btn ai-quiz-btn-primary">✨ Solve</button>
            <button id="ai-quiz-start-btn" class="ai-quiz-btn ai-quiz-btn-start">▶ Start</button>
            <button id="ai-quiz-stop-btn"  class="ai-quiz-btn ai-quiz-btn-stop" style="display:none">⏹ Stop</button>
            <button id="ai-quiz-clear-btn" class="ai-quiz-btn ai-quiz-btn-icon" title="Clear">🧹</button>
          </div>

          <div id="ai-quiz-status-bar" class="ai-quiz-status-bar">Ready. Press ▶ Start to auto-answer.</div>

          <div id="ai-quiz-question-list" class="ai-quiz-question-list">
            <div class="ai-quiz-empty-state">
              No questions scanned yet.<br>Click <strong>Scan</strong> or press <strong>▶ Start</strong>.
            </div>
          </div>
        </aside>
      `;

      document.body.appendChild(root);
      this.sidebarElement = root;
      this.restorePosition(root);

      const pill   = root.querySelector('#ai-quiz-trigger-pill');
      const header = root.querySelector('#ai-quiz-panel-header');
      const panel  = root.querySelector('#ai-quiz-panel');

      // ── Button events ─────────────────────────────────────────────────────
      root.querySelector('#ai-quiz-close-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleSidebar(true);
      });

      root.querySelector('#ai-quiz-scan-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        const found = window.PageScanner.scan();
        this.handleQuestionsDetected(found, false);
      });

      root.querySelector('#ai-quiz-solve-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        this.solveAllQuestions();
      });

      root.querySelector('#ai-quiz-start-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        this.startAutoPilot();
      });

      root.querySelector('#ai-quiz-stop-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        this.stopAutoPilot();
      });

      root.querySelector('#ai-quiz-clear-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        window.Highlighter.clearAll();
        this.solutions.clear();
        this.renderSidebarQuestions();
        this.updateStatus('Cleared.');
      });

      // ── Drag: pill ────────────────────────────────────────────────────────
      this.attachDrag(root, pill);

      // ── Drag: panel header ────────────────────────────────────────────────
      this.attachDrag(root, header);

      // ── Double-click panel body → drag ────────────────────────────────────
      panel.addEventListener('dblclick', (e) => {
        const tag = e.target.tagName;
        if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT') return;
        // Inject a fake pointerdown drag using document listeners
        const rect = root.getBoundingClientRect();
        this._startLeft = rect.left;
        this._startTop  = rect.top;
        this._startX    = e.clientX;
        this._startY    = e.clientY;
        this._dragging  = true;
        root.style.right  = 'auto';
        root.style.bottom = 'auto';
        root.style.left   = this._startLeft + 'px';
        root.style.top    = this._startTop  + 'px';
        root.classList.add('ai-quiz-dragging');

        const onMove = (ev) => { if (this._dragging) this._applyMove(root, ev); };
        const onUp   = () => {
          this._dragging = false;
          this._wasDragged = true;
          root.classList.remove('ai-quiz-dragging');
          this._savePos(root);
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup',   onUp);
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup',   onUp);
      });

      // ── Pill click → toggle ───────────────────────────────────────────────
      pill.addEventListener('click', () => {
        if (this._wasDragged) { this._wasDragged = false; return; }
        this.toggleSidebar();
      });
    }

    // ── Drag: attach pointer events to a handle element ───────────────────────
    attachDrag(root, handle) {
      let moved = false;

      handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        const tag = e.target.tagName;
        // Don't steal from real buttons inside header (close btn etc.)
        if (tag === 'BUTTON' && e.target.id !== 'ai-quiz-trigger-pill') return;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

        e.preventDefault();
        moved = false;

        const rect       = root.getBoundingClientRect();
        this._startLeft  = rect.left;
        this._startTop   = rect.top;
        this._startX     = e.clientX;
        this._startY     = e.clientY;
        this._dragging   = true;

        root.style.right  = 'auto';
        root.style.bottom = 'auto';
        root.style.left   = this._startLeft + 'px';
        root.style.top    = this._startTop  + 'px';
        root.classList.add('ai-quiz-dragging');

        // setPointerCapture on the handle (which received pointerdown)
        handle.setPointerCapture(e.pointerId);
      }, { passive: false });

      handle.addEventListener('pointermove', (e) => {
        if (!this._dragging) return;
        if (this._applyMove(root, e)) moved = true;
      }, { passive: true });

      const endDrag = () => {
        if (!this._dragging) return;
        this._dragging   = false;
        this._wasDragged = moved;
        root.classList.remove('ai-quiz-dragging');
        this._savePos(root);
        moved = false;
      };

      handle.addEventListener('pointerup',     endDrag);
      handle.addEventListener('pointercancel', endDrag);
    }

    // ── Move calculation (clamped to viewport) ─────────────────────────────────
    _applyMove(root, e) {
      const clientX = e.clientX !== undefined ? e.clientX : (e.pageX - window.scrollX);
      const clientY = e.clientY !== undefined ? e.clientY : (e.pageY - window.scrollY);

      const dx = clientX - this._startX;
      const dy = clientY - this._startY;
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return false;

      const rw = root.offsetWidth  || 300;
      const rh = root.offsetHeight || 60;
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      const newLeft = Math.min(Math.max(this._startLeft + dx, 0), vw - rw);
      const newTop  = Math.min(Math.max(this._startTop  + dy, 0), vh - rh);

      root.style.left = newLeft + 'px';
      root.style.top  = newTop  + 'px';
      return true;
    }

    // ── Persist & restore position ────────────────────────────────────────────
    _savePos(root) {
      const pos = { left: parseInt(root.style.left) || 0, top: parseInt(root.style.top) || 0 };
      try { localStorage.setItem(POS_KEY, JSON.stringify(pos)); } catch (_) {}
    }

    restorePosition(root) {
      try {
        const saved = localStorage.getItem(POS_KEY);
        if (!saved) return;
        const { left, top } = JSON.parse(saved);
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        root.style.right  = 'auto';
        root.style.bottom = 'auto';
        root.style.left   = Math.min(Math.max(left, 0), vw - 120) + 'px';
        root.style.top    = Math.min(Math.max(top,  0), vh - 60)  + 'px';
      } catch (_) {}
    }

    // ── Toggle sidebar ────────────────────────────────────────────────────────
    toggleSidebar(forceMinimize = null) {
      if (!this.sidebarElement) return;
      const panel = this.sidebarElement.querySelector('#ai-quiz-panel');
      const pill  = this.sidebarElement.querySelector('#ai-quiz-trigger-pill');
      this.isMinimized = forceMinimize !== null ? forceMinimize : !this.isMinimized;

      if (this.isMinimized) {
        panel.classList.add('ai-quiz-collapsed');
        pill.classList.remove('ai-quiz-pill-hidden');
      } else {
        panel.classList.remove('ai-quiz-collapsed');
        pill.classList.add('ai-quiz-pill-hidden');
      }
    }

    // ── Auto-pilot button toggle ──────────────────────────────────────────────
    updateAutoPilotButtons(running) {
      if (!this.sidebarElement) return;
      const startBtn = this.sidebarElement.querySelector('#ai-quiz-start-btn');
      const stopBtn  = this.sidebarElement.querySelector('#ai-quiz-stop-btn');
      const solveBtn = this.sidebarElement.querySelector('#ai-quiz-solve-btn');
      const scanBtn  = this.sidebarElement.querySelector('#ai-quiz-scan-btn');

      if (running) {
        if (startBtn) startBtn.style.display = 'none';
        if (stopBtn)  stopBtn.style.display  = '';
        if (solveBtn) solveBtn.disabled = true;
        if (scanBtn)  scanBtn.disabled  = true;
      } else {
        if (startBtn) startBtn.style.display = '';
        if (stopBtn)  stopBtn.style.display  = 'none';
        if (solveBtn) solveBtn.disabled = false;
        if (scanBtn)  scanBtn.disabled  = false;
      }
    }

    // ── Status & UI helpers ───────────────────────────────────────────────────
    updateStatus(text) {
      if (!this.sidebarElement) return;
      const bar = this.sidebarElement.querySelector('#ai-quiz-status-bar');
      if (bar) bar.textContent = text;
    }

    updateSidebarHeader() {
      if (!this.sidebarElement) return;
      const badge = this.sidebarElement.querySelector('#ai-quiz-pill-count');
      if (badge) badge.textContent = this.questions.length;
      this.updateStatus(`Found ${this.questions.length} question(s).`);
    }

    renderSidebarQuestions() {
      if (!this.sidebarElement) return;
      const listContainer = this.sidebarElement.querySelector('#ai-quiz-question-list');
      if (!listContainer) return;

      if (this.questions.length === 0) {
        listContainer.innerHTML = `
          <div class="ai-quiz-empty-state">
            No questions detected.<br>Navigate to a quiz and click <strong>▶ Start</strong>.
          </div>
        `;
        return;
      }

      listContainer.innerHTML = '';
      this.questions.forEach(q => {
        const card     = document.createElement('div');
        card.className = 'ai-quiz-card';
        card.id        = `ai-quiz-card-${q.id}`;
        const solution = this.solutions.get(q.id);

        card.innerHTML = `
          <div class="ai-quiz-card-header">
            <span class="ai-quiz-card-num">Q${q.number}</span>
            <span class="ai-quiz-card-state" id="card-state-${q.id}">
              ${solution ? '✅ Solved' : '⏳ Ready'}
            </span>
          </div>
          <div class="ai-quiz-card-question">${this.escapeHtml(q.question)}</div>
          <div class="ai-quiz-card-options">
            ${Object.entries(q.options || {}).map(([k, v]) => `
              <div class="ai-quiz-card-opt ${solution && (solution.correct_option === k || (Array.isArray(solution.correct_option) && solution.correct_option.includes(k))) ? 'ai-quiz-opt-correct' : ''}">
                <strong class="ai-quiz-opt-key">${k}:</strong> ${this.escapeHtml(v)}
              </div>
            `).join('')}
          </div>
          ${solution ? `
            <div class="ai-quiz-card-solution">
              <div class="ai-quiz-sol-header">
                <span class="ai-quiz-sol-badge">✨ Option ${solution.correct_option}</span>
                <span class="ai-quiz-sol-conf">${Math.round((solution.confidence || 0.85) * 100)}% Conf.</span>
              </div>
              <div class="ai-quiz-sol-exp"><strong>Why:</strong> ${this.escapeHtml(solution.explanation)}</div>
            </div>
          ` : ''}
        `;
        listContainer.appendChild(card);
      });
    }

    updateQuestionCardStatus(questionId, status, solution = null, errorMsg = '') {
      const card = document.getElementById(`ai-quiz-card-${questionId}`);
      if (!card) return;
      const stateEl = card.querySelector(`#card-state-${questionId}`);
      if (!stateEl) return;

      if (status === 'solving') {
        stateEl.textContent = '⚡ Analyzing…';
        stateEl.className   = 'ai-quiz-card-state ai-quiz-state-loading';
      } else if (status === 'solved' && solution) {
        stateEl.textContent = '✅ Solved';
        stateEl.className   = 'ai-quiz-card-state ai-quiz-state-success';
        this.renderSidebarQuestions();
      } else if (status === 'error') {
        stateEl.textContent = '⚠️ Error';
        stateEl.className   = 'ai-quiz-card-state ai-quiz-state-error';
        stateEl.title       = errorMsg;
      }
    }

    escapeHtml(str) {
      if (!str) return '';
      return String(str)
        .replace(/&/g,  '&amp;')
        .replace(/</g,  '&lt;')
        .replace(/>/g,  '&gt;')
        .replace(/"/g,  '&quot;')
        .replace(/'/g,  '&#039;');
    }
  }

  new ContentController();
})();
