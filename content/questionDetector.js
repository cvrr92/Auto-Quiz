/**
 * AI Quiz Assistant - Question Detection Engine
 * Uses semantic DOM traversal and heuristic analysis to identify questions across university portals.
 */

(function () {
  'use strict';

  const QuestionDetector = {
    /**
     * Scans the document or specified root element for questions
     * @param {HTMLElement} root 
     * @returns {Array<Object>} List of detected question models
     */
    detect(root = document.body) {
      const detected = [];

      // Strategy 1: Check for GLA University Portal structure
      const glaQuestions = this.detectGLAPortalQuestions(root);
      if (glaQuestions.length > 0) {
        return glaQuestions;
      }

      // Strategy 2: Check for standard LMS / Quiz portals (Moodle, Canvas, Blackboard, Google Forms)
      const lmsQuestions = this.detectStandardLMSQuestions(root);
      if (lmsQuestions.length > 0) {
        return lmsQuestions;
      }

      // Strategy 3: Generic heuristic radio-group cluster scanner
      const heuristicQuestions = this.detectByInputClusters(root);
      if (heuristicQuestions.length > 0) {
        return heuristicQuestions;
      }

      return detected;
    },

    /**
     * Detection tailored specifically for GLA University quiz layout
     * Screenshot pattern:
     * Card containing:
     * "1 :"
     * "What is the purpose of a T-test in statistics?"
     * "A) To compare means between groups..."
     * "Select Answer : O A  O B  O C  O D"
     */
    detectGLAPortalQuestions(root) {
      const results = [];
      const text = root.innerText || '';

      // Check if page contains signature "Select Answer" or "Save & Next" or question number pattern
      const hasGLASignatures = /Select\s*Answer\s*:/i.test(text) || /Save\s*&\s*Next/i.test(text);
      if (!hasGLASignatures) {
        return results;
      }

      // Find the question card container
      const candidateElements = root.querySelectorAll('div, section, article, form, td');
      let bestContainer = null;

      for (const el of candidateElements) {
        // Skip large containers like body or top wrapper
        if (el === document.body || el === document.documentElement) continue;
        const inner = el.innerText || '';
        if (inner.includes('Select Answer') && /\d+\s*:\s*[A-Za-z]/.test(inner)) {
          // Choose the deepest element that contains both
          if (!bestContainer || (bestContainer.contains(el) && el !== bestContainer)) {
            bestContainer = el;
          }
        }
      }

      if (bestContainer) {
        const fullText = bestContainer.innerText;
        
        // Extract question number and question prompt
        // Match: "1 :" or "Question 1:" or "1."
        const numMatch = fullText.match(/(?:^|\n)\s*(\d+)\s*[:.]\s*([\s\S]*?)(?=(?:\n\s*[A-Fa-f][\.\)\:])|Select\s*Answer|$)/i);
        
        let questionNumber = '1';
        let questionText = '';

        if (numMatch) {
          questionNumber = numMatch[1];
          questionText = numMatch[2].trim();
        } else {
          // Fallback question text
          const lines = fullText.split('\n').map(l => l.trim()).filter(Boolean);
          questionText = lines[0] || 'Quiz Question';
        }

        // Clean any residual artifacts
        questionText = questionText.replace(/\s+/g, ' ').trim();

        // Extract options using OptionExtractor
        const optionData = window.OptionExtractor.extract(bestContainer);

        if (Object.keys(optionData.options).length >= 2) {
          const qId = `gla_q_${questionNumber}_${this.simpleHash(questionText)}`;
          results.push({
            id: qId,
            number: questionNumber,
            question: questionText,
            options: optionData.options,
            inputElements: optionData.inputElements,
            optionElements: optionData.optionElements,
            container: bestContainer,
            question_type: 'single_choice',
            portal: 'GLA University'
          });
        }
      }

      return results;
    },

    /**
     * Detection for Moodle, Canvas, Google Forms, Blackboard
     */
    detectStandardLMSQuestions(root) {
      const results = [];
      const selectors = [
        '.que',                  // Moodle
        '.question',             // Canvas, general
        '.form-group',           // General form quiz
        '.freebirdFormviewerViewNumberedItemContainer', // Google Forms
        '.quiz-question',        // General
        '[role="radiogroup"]'    // ARIA standard
      ];

      const containers = new Set();
      selectors.forEach(sel => {
        root.querySelectorAll(sel).forEach(el => containers.add(el));
      });

      let index = 1;
      containers.forEach(container => {
        // Skip hidden containers
        if (container.offsetParent === null && container.style.display === 'none') return;

        const optionData = window.OptionExtractor.extract(container);
        if (!optionData || Object.keys(optionData.options).length < 2) return;

        // Find question prompt text
        let questionText = '';
        const promptEl = container.querySelector(
          '.qtext, .question-text, .prompt, .question_text, h2, h3, h4, legend, .doc-title, .title'
        );

        if (promptEl) {
          questionText = promptEl.innerText.trim();
        } else {
          // Look for text before options
          const fullText = container.innerText.trim();
          const lines = fullText.split('\n').map(l => l.trim()).filter(Boolean);
          questionText = lines[0] || 'Question';
        }

        // Detect question number
        let qNumber = String(index);
        const numMatch = questionText.match(/^(?:Question\s*)?(\d+)[\.\:\)]\s*(.*)$/i);
        if (numMatch) {
          qNumber = numMatch[1];
          questionText = numMatch[2].trim();
        }

        // Determine question type
        const hasCheckboxes = container.querySelectorAll('input[type="checkbox"]').length > 1;
        const questionType = hasCheckboxes ? 'multiple_select' : 'single_choice';

        const qId = `lms_q_${qNumber}_${this.simpleHash(questionText)}`;
        results.push({
          id: qId,
          number: qNumber,
          question: questionText,
          options: optionData.options,
          inputElements: optionData.inputElements,
          optionElements: optionData.optionElements,
          container: container,
          question_type: questionType,
          portal: 'LMS Standard'
        });
        index++;
      });

      return results;
    },

    /**
     * Generic fallback: clusters radio or checkbox inputs sharing names
     */
    detectByInputClusters(root) {
      const results = [];
      const radios = Array.from(root.querySelectorAll('input[type="radio"]'));
      
      // Group by input 'name'
      const groups = new Map();
      radios.forEach(r => {
        const name = r.name || 'unnamed_group';
        if (!groups.has(name)) groups.set(name, []);
        groups.get(name).push(r);
      });

      let index = 1;
      groups.forEach((groupInputs, name) => {
        if (groupInputs.length < 2) return;

        // Find lowest common ancestor
        let common = groupInputs[0].parentElement;
        for (let i = 1; i < groupInputs.length; i++) {
          while (common && !common.contains(groupInputs[i])) {
            common = common.parentElement;
          }
        }

        if (!common || common === document.body) {
          common = groupInputs[0].closest('form, div, section, fieldset') || groupInputs[0].parentElement;
        }

        const optionData = window.OptionExtractor.extract(common);
        if (!optionData || Object.keys(optionData.options).length < 2) return;

        const text = common.innerText.trim();
        const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
        const questionText = lines[0] || `Question ${index}`;

        const qId = `cluster_q_${index}_${this.simpleHash(questionText)}`;
        results.push({
          id: qId,
          number: String(index),
          question: questionText,
          options: optionData.options,
          inputElements: optionData.inputElements,
          optionElements: optionData.optionElements,
          container: common,
          question_type: 'single_choice',
          portal: 'Generic Heuristic'
        });
        index++;
      });

      return results;
    },

    /**
     * Simple hash for question identity
     */
    simpleHash(str) {
      let hash = 0;
      for (let i = 0; i < str.length; i++) {
        hash = (hash << 5) - hash + str.charCodeAt(i);
        hash |= 0;
      }
      return Math.abs(hash).toString(16);
    }
  };

  window.QuestionDetector = QuestionDetector;
})();
