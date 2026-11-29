# AI Quiz Assistant 🎓✨
> **Intelligent University Quiz & Assessment Solver**  
> *Powered Exclusively by Google AI Studio Gemini API*

![AI Quiz Assistant](assets/icons/icon128.png)

**AI Quiz Assistant** is a high-performance, Manifest V3 Chrome Extension designed specifically for university quiz portals (such as **GLA University**, **Moodle**, **Canvas**, **Google Forms**, and generic assessment platforms). It detects questions and answer options directly from the webpage DOM, queries Google Gemini via the official Google AI Studio REST API, and highlights suggested answers with concise academic explanations.

---

## ⚡ Highlights & Key Capabilities

- **Strict Google AI Studio Integration**: Uses Google's official Gemini API (`generateContent`). No OpenAI, Claude, Groq, or third-party wrappers are used.
- **Configurable Models**: Seamlessly select between **Gemini 2.5 Flash** (recommended default), **Gemini 2.0 Flash**, **Gemini 1.5 Flash**, and **Gemini 1.5 Pro**.
- **Specialized University Portal Engine**: Built specifically to recognize complex quiz formats, such as the **GLA University portal** where question prompts and option texts (`A)`, `B)`, `C)`, `D)`) are rendered in a content block alongside separate radio button rows (`Select Answer : O A  O B  O C  O D`).
- **Dynamic MutationObserver**: Automatically detects newly loaded questions when students click **Save & Next** or jump across question navigation pills without requiring manual reloads.
- **Client-Side Security (MV3 Compliant)**:
  - User API key is stored locally in `chrome.storage.local`.
  - Content scripts and webpage DOM **never** receive or expose the API key.
  - All network requests to `generativelanguage.googleapis.com` are executed exclusively within the background service worker.
- **Non-Intrusive & Safe**:
  - Highlights correct options using a subtle emerald border (`#10b981`) and an **AI Suggested** badge with confidence percentage.
  - Displays inline expandable explanations justifying why the answer is correct.
  - **Zero automated clicking or form submission** on graded assessments to protect user safety and academic honor codes.
- **Smart Caching & Deduplication**: Fast hash-based LRU caching prevents duplicate queries, saving API quota and reducing latency to zero for repeated questions.
- **Dual UI Access**: Access analysis both through the sleek extension popup and through an optional floating collapsible in-page sidebar widget.

---

## 📁 Project Architecture

```
AI-Quiz-Assistant/
├── manifest.json                  # Manifest V3 configuration & declarative permissions
│
├── popup/                         # Extension Popup (Toolbar)
│   ├── popup.html                 # Modern dark UI for scan status and results
│   ├── popup.css                  # High-contrast dark styling & animations
│   └── popup.js                   # Popup controller & tab messaging
│
├── settings/                      # Configuration & Options UI
│   ├── settings.html              # API key setup, model selector, security notices
│   ├── settings.css               # Clean dashboard design
│   └── settings.js                # API connection tester and storage management
│
├── content/                       # Content Scripts injected into quiz pages
│   ├── optionExtractor.js         # Parses option letters (A, B, C, D) and radio inputs
│   ├── questionDetector.js        # GLA University & generic LMS heuristic detector
│   ├── pageScanner.js             # Page scanner & debounced MutationObserver
│   ├── highlighter.js             # Emerald border highlights, badges & explanations
│   └── content.js                 # In-page floating widget & message router
│
├── background/                    # Service Worker
│   └── background.js              # Secure handler for storage, caching & Gemini API calls
│
├── services/                      # AI Integration Layer
│   ├── apiConfig.js               # Model constants and configuration presets
│   └── geminiService.js           # Gemini generateContent client with retry & timeout
│
├── styles/
│   └── injected.css               # Isolated CSS for in-page badges, highlights & sidebar
│
├── assets/
│   └── icons/                     # Extension icons (16px, 32px, 48px, 128px)
│
├── test/
│   └── test_portal.html           # Offline simulation replicating the GLA University quiz portal
│
└── README.md
```

---

## 🚀 Installation Instructions

### 1. Load into Google Chrome

1. Open **Google Chrome** (or any Chromium browser such as Brave, Edge).
2. In the address bar, navigate to:  
   `chrome://extensions/`
3. In the top-right corner, toggle **Developer mode** to **ON**.
4. Click the **Load unpacked** button in the top-left toolbar.
5. Select the folder containing this project:  
   `c:\Users\Lenovo\Desktop\AUTO QUIZ 2`
6. The **AI Quiz Assistant** card will appear with its icon active.

### 2. Configure Your Google AI Studio API Key

1. Go to [Google AI Studio](https://aistudio.google.com/app/apikey) and generate your free API key.
2. In Chrome, right-click the **AI Quiz Assistant** extension icon and choose **Options** (or open `settings/settings.html`).
3. Paste your API key into the **Google AI Studio API Key** field.
4. Select your preferred Gemini model (e.g. `Gemini 2.5 Flash`).
5. Click **⚡ Test API Connection** to verify that Google AI Studio responds successfully.
6. Click **💾 Save Configuration**.

---

## 🧪 Testing the Extension

### Local Offline Test Portal
We have included a dedicated simulation of the GLA University quiz portal matching the screenshot provided:

1. In Chrome, press `Ctrl + O` (or drag and drop) to open:  
   `c:\Users\Lenovo\Desktop\AUTO QUIZ 2\test\test_portal.html`
2. Notice the question format:
   - Question 1: *"What is the purpose of a T-test in statistics?"*
   - Options A, B, C, D
   - Radio buttons row: `Select Answer : O A  O B  O C  O D`
3. Click the floating **✨ AI Quiz** pill at the bottom-right of the screen, or click the **AI Quiz Assistant** icon in your Chrome toolbar.
4. Click **Scan Current Page** followed by **✨ Solve with Gemini**.
5. Observe:
   - The correct answer option is outlined with an emerald green border.
   - An **✨ AI Suggested (98%)** badge appears next to Option A.
   - A detailed explanation card appears below the question.
   - Click **Save & Next** or the `[2]` pill on the test portal to test dynamic MutationObserver detection!

---

## 🛡️ Security & Privacy Notice

1. **Client-Side Storage**: In Manifest V3 extensions, `chrome.storage.local` is stored locally within your Chrome profile. Never share exported unpacked extensions containing pre-filled private keys.
2. **Webpage Isolation**: Content scripts cannot inspect or read your Gemini API key; queries are dispatched via `chrome.runtime.sendMessage` to `background.js`.
3. **Enterprise / Backend Proxy Recommendation**: For production or commercial distribution, route requests through a secure server proxy (e.g. Cloud Functions, Cloud Run) where master keys remain server-side.
4. **Academic Integrity**: This tool is designed for educational review, self-assessment, and exam revision. Always adhere to your institution's academic guidelines.

---

## 📄 License
MIT License. Built with ❤️ for students and educators.
