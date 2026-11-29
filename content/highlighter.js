/**
 * AI Quiz Assistant - Answer Highlighter
 * Highlights the AI-suggested option cleanly in the DOM without auto-submitting
 * (unless called explicitly by the auto-pilot loop in content.js).
 */

(function () {
  'use strict';

  const Highlighter = {
    highlightedElements: new Set(),
    injectedNodes: new Set(),

    /**
     * Highlights the correct option and displays the explanation inline.
     * Also injects a "Save & Next" convenience button in the explanation box
     * so the user can manually advance without hunting for the portal button.
     *
     * @param {Object} question - The detected question object
     * @param {Object} solution - Solution returned by Gemini
     */
    highlight(question, solution) {
      if (!solution || !question) return;

      const { correct_option, explanation, confidence, is_uncertain } = solution;
      const keysToHighlight = Array.isArray(correct_option)
        ? correct_option
        : [String(correct_option).toUpperCase()];

      keysToHighlight.forEach(key => {
        // 1. Highlight option DOM element
        const optEl = question.optionElements?.[key];
        if (optEl) {
          optEl.classList.add('ai-quiz-highlighted-option');
          this.highlightedElements.add(optEl);

          if (!optEl.querySelector('.ai-quiz-badge')) {
            const badge = this.createBadge(confidence, is_uncertain);
            optEl.appendChild(badge);
            this.injectedNodes.add(badge);
          }
        }

        // 2. Highlight radio/checkbox input wrapper
        const inputEl = question.inputElements?.[key];
        if (inputEl) {
          const wrapper = inputEl.closest('label') || inputEl.parentElement;
          if (wrapper && wrapper !== optEl) {
            wrapper.classList.add('ai-quiz-highlighted-option');
            this.highlightedElements.add(wrapper);

            if (!wrapper.querySelector('.ai-quiz-badge')) {
              const badge = this.createBadge(confidence, is_uncertain);
              wrapper.appendChild(badge);
              this.injectedNodes.add(badge);
            }
          }
        }
      });

      // 3. Inject explanation box below question container
      if (question.container && explanation && !question.container.querySelector('.ai-quiz-explanation-box')) {
        const expBox = this.createExplanationBox(solution);
        question.container.appendChild(expBox);
        this.injectedNodes.add(expBox);
      }
    },

    /**
     * Creates an "AI Suggested" badge element
     */
    createBadge(confidence, isUncertain) {
      const badge = document.createElement('span');
      badge.className = `ai-quiz-badge ${isUncertain ? 'ai-quiz-badge-uncertain' : 'ai-quiz-badge-success'}`;
      const pct = Math.round((confidence || 0.85) * 100);
      badge.innerHTML = `
        <span class="ai-quiz-sparkle">✨</span>
        <span class="ai-quiz-badge-text">${isUncertain ? 'Uncertain' : 'AI Suggested'} (${pct}%)</span>
      `;
      return badge;
    },

    /**
     * Creates an inline explanation card with a "Save & Next" button.
     * The button just fires a click on whatever "Save & Next" button exists on the page.
     */
    createExplanationBox(solution) {
      const box = document.createElement('div');
      box.className = 'ai-quiz-explanation-box';

      // Header row
      const header = document.createElement('div');
      header.className = 'ai-quiz-exp-header';

      const title = document.createElement('span');
      title.className   = 'ai-quiz-exp-title';
      title.textContent = '💡 Gemini AI Explanation';

      const confTag = document.createElement('span');
      confTag.className   = 'ai-quiz-exp-confidence';
      confTag.textContent = `${Math.round((solution.confidence || 0.85) * 100)}% Confidence`;

      // "Save & Next" button injected into the explanation box for manual use
      const saveBtn = document.createElement('button');
      saveBtn.className   = 'ai-quiz-save-next-btn';
      saveBtn.textContent = 'Save & Next';
      saveBtn.title       = 'Click to submit this answer and move to the next question';
      saveBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._clickSaveAndNext();
      });

      header.appendChild(title);
      header.appendChild(confTag);
      header.appendChild(saveBtn);

      // Body
      const body = document.createElement('div');
      body.className   = 'ai-quiz-exp-body';
      body.textContent = solution.explanation || 'No detailed explanation provided.';

      box.appendChild(header);
      box.appendChild(body);
      return box;
    },

    /**
     * Finds and clicks the "Save & Next" button on the host page.
     * Looks for buttons whose text contains "save" and "next" (case-insensitive).
     */
    _clickSaveAndNext() {
      const allBtns = document.querySelectorAll('button, input[type="button"], input[type="submit"]');
      for (const btn of allBtns) {
        // Skip our own injected button
        if (btn.classList.contains('ai-quiz-save-next-btn')) continue;
        const txt = (btn.textContent || btn.value || '').trim().toLowerCase();
        if (txt.includes('save') && txt.includes('next')) { btn.click(); return; }
        if (txt === 'save & next' || txt === 'save and next') { btn.click(); return; }
      }
      // Fallback: any button with "next" in text
      for (const btn of allBtns) {
        if (btn.classList.contains('ai-quiz-save-next-btn')) continue;
        const txt = (btn.textContent || btn.value || '').toLowerCase();
        if (txt.includes('next')) { btn.click(); return; }
      }
    },

    /**
     * Clears all injected highlights and explanation boxes
     */
    clearAll() {
      this.highlightedElements.forEach(el => {
        if (el && el.classList) el.classList.remove('ai-quiz-highlighted-option');
      });
      this.highlightedElements.clear();

      this.injectedNodes.forEach(node => {
        if (node && node.parentElement) node.remove();
      });
      this.injectedNodes.clear();

      // Clean any orphaned nodes
      document.querySelectorAll('.ai-quiz-highlighted-option')
        .forEach(el => el.classList.remove('ai-quiz-highlighted-option'));
      document.querySelectorAll('.ai-quiz-badge, .ai-quiz-explanation-box')
        .forEach(el => el.remove());
    }
  };

  window.Highlighter = Highlighter;
})();
