/**
 * AI Quiz Assistant - Option Extractor Module
 * Extracts options and associates radio/checkbox inputs from varied quiz DOM structures.
 */

(function () {
  'use strict';

  const OptionExtractor = {
    /**
     * Attempts to extract options from a question container
     * @param {HTMLElement} container 
     * @returns {{ options: Object, inputElements: Object, optionElements: Object }}
     */
    extract(container) {
      // 1. Check for GLA University style: text containing A), B), C), D) and separate radio inputs
      const glaResult = this.extractGLAStyle(container);
      if (glaResult && Object.keys(glaResult.options).length >= 2) {
        return glaResult;
      }

      // 2. Check for standard radio/checkbox form controls
      const formControlsResult = this.extractFromFormControls(container);
      if (formControlsResult && Object.keys(formControlsResult.options).length >= 2) {
        return formControlsResult;
      }

      // 3. Check for list/item structures (.option, .choice, [role="radio"])
      const listResult = this.extractFromListItems(container);
      if (listResult && Object.keys(listResult.options).length >= 2) {
        return listResult;
      }

      // 4. Fallback: Parse pure text options with regex
      const textResult = this.extractFromTextBlocks(container);
      if (textResult && Object.keys(textResult.options).length >= 2) {
        return textResult;
      }

      return { options: {}, inputElements: {}, optionElements: {} };
    },

    /**
     * GLA University portal specific parser
     * Text format:
     * A) Option text 1
     * B) Option text 2
     * ...
     * Select Answer : O A  O B  O C  O D
     */
    extractGLAStyle(container) {
      const fullText = container.innerText || '';
      
      // Regex to match option lines: A) text or A. text or (A) text
      const optionRegex = /(?:^|\n)\s*([A-Fa-f0-9])[\.\)\:]\s*([^\n\r]+)/g;
      const options = {};
      const optionLines = [];
      let match;

      while ((match = optionRegex.exec(fullText)) !== null) {
        const key = match[1].toUpperCase();
        const text = match[2].trim();
        // Skip question number like "1 :" or "1)"
        if (/^\d+$/.test(key) && fullText.includes(`${key} :`)) continue;
        if (text.length > 0 && !text.toLowerCase().startsWith('select answer')) {
          options[key] = text;
          optionLines.push({ key, text });
        }
      }

      if (Object.keys(options).length < 2) {
        return null;
      }

      // Find radio buttons
      const inputElements = {};
      const optionElements = {};
      const radios = container.querySelectorAll('input[type="radio"], input[type="checkbox"]');

      radios.forEach((radio) => {
        // Check value
        let val = (radio.value || '').trim().toUpperCase();
        
        // Or check adjacent label / text
        if (!val || val.length > 2 || !options[val]) {
          const parent = radio.parentElement;
          const parentText = (parent ? parent.innerText : '').trim().toUpperCase();
          const matchLabel = parentText.match(/^[A-F]/);
          if (matchLabel && options[matchLabel[0]]) {
            val = matchLabel[0];
          } else if (radio.id) {
            const label = container.querySelector(`label[for="${radio.id}"]`);
            if (label) {
              const lblText = label.innerText.trim().toUpperCase();
              const lblMatch = lblText.match(/^[A-F]/);
              if (lblMatch && options[lblMatch[0]]) val = lblMatch[0];
            }
          }
        }

        if (val && options[val]) {
          inputElements[val] = radio;
          optionElements[val] = radio.closest('label') || radio.parentElement || radio;
        }
      });

      return { options, inputElements, optionElements };
    },

    /**
     * Extracts options associated with standard radio or checkbox inputs
     */
    extractFromFormControls(container) {
      const inputs = Array.from(container.querySelectorAll('input[type="radio"], input[type="checkbox"]'));
      if (inputs.length < 2) return null;

      const options = {};
      const inputElements = {};
      const optionElements = {};
      const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

      inputs.forEach((input, index) => {
        let labelText = '';
        let labelEl = null;

        // 1. Associated label via 'for'
        if (input.id) {
          labelEl = container.querySelector(`label[for="${CSS.escape(input.id)}"]`);
          if (labelEl) labelText = labelEl.innerText;
        }

        // 2. Parent label
        if (!labelText) {
          const parentLabel = input.closest('label');
          if (parentLabel) {
            labelEl = parentLabel;
            // clone and remove the input itself to get clean text
            const clone = parentLabel.cloneNode(true);
            const cloneInput = clone.querySelector('input');
            if (cloneInput) cloneInput.remove();
            labelText = clone.innerText;
          }
        }

        // 3. Sibling element
        if (!labelText && input.nextElementSibling) {
          labelText = input.nextElementSibling.innerText;
          labelEl = input.nextElementSibling;
        }

        // 4. Value attribute fallback
        if (!labelText && input.value && input.value !== 'on') {
          labelText = input.value;
        }

        labelText = (labelText || '').trim();

        if (labelText) {
          // Detect key prefix like "A.", "B)", or index
          const keyMatch = labelText.match(/^([A-Za-z0-9])[\.\)\:\-]\s*(.*)$/);
          let key;
          let text;

          if (keyMatch) {
            key = keyMatch[1].toUpperCase();
            text = keyMatch[2].trim();
          } else {
            key = alphabet[index] || String(index + 1);
            text = labelText;
          }

          options[key] = text;
          inputElements[key] = input;
          optionElements[key] = labelEl || input.parentElement || input;
        }
      });

      return Object.keys(options).length >= 2 ? { options, inputElements, optionElements } : null;
    },

    /**
     * Extracts options from list items or semantic classes (.option, .choice, etc.)
     */
    extractFromListItems(container) {
      const selectors = [
        '.option', '.choice', '.answer', '.quiz-option', 
        '[role="radio"]', '[role="checkbox"]', 'li.answer', '.answers li'
      ];

      for (const sel of selectors) {
        const items = Array.from(container.querySelectorAll(sel));
        if (items.length >= 2) {
          const options = {};
          const inputElements = {};
          const optionElements = {};
          const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

          items.forEach((item, index) => {
            const raw = item.innerText.trim();
            const keyMatch = raw.match(/^([A-Za-z0-9])[\.\)\:\-]\s*(.*)$/);
            let key = keyMatch ? keyMatch[1].toUpperCase() : alphabet[index];
            let text = keyMatch ? keyMatch[2].trim() : raw;

            options[key] = text;
            optionElements[key] = item;

            const input = item.querySelector('input[type="radio"], input[type="checkbox"]');
            if (input) {
              inputElements[key] = input;
            }
          });

          if (Object.keys(options).length >= 2) {
            return { options, inputElements, optionElements };
          }
        }
      }

      return null;
    },

    /**
     * Fallback for plain text parsing
     */
    extractFromTextBlocks(container) {
      const text = container.innerText || '';
      const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
      const options = {};
      const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      let optIdx = 0;

      for (const line of lines) {
        const match = line.match(/^([A-Da-d])[\.\)\:\-]\s+(.+)$/);
        if (match) {
          const key = match[1].toUpperCase();
          options[key] = match[2].trim();
        }
      }

      if (Object.keys(options).length >= 2) {
        return { options, inputElements: {}, optionElements: {} };
      }

      return null;
    }
  };

  window.OptionExtractor = OptionExtractor;
})();
