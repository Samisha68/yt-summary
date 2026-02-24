// ClipMind Popup Script

// ── DOM refs ──
const noVideoView    = document.getElementById("no-video-view");
const youtubeView    = document.getElementById("youtube-view");
const videoTitleEl   = document.getElementById("video-title");
const summarizeBtn   = document.getElementById("summarize-btn");
const resultArea     = document.getElementById("result-area");
const settingsPanel  = document.getElementById("settings-panel");
const settingsToggle = document.getElementById("settings-toggle");
const apiKeyInput    = document.getElementById("api-key");
const saveBtn        = document.getElementById("save-btn");
const saveStatus     = document.getElementById("save-status");

let currentTabId   = null;
let currentVideoId = null;
let currentTitle   = "";

// ── Init: check if active tab is a YouTube watch page ──
(async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTabId = tab.id;

  if (tab.url && tab.url.includes("youtube.com/watch")) {
    try {
      const info = await sendToContent(currentTabId, { type: "GET_INFO" });
      currentVideoId = info.videoId;
      currentTitle   = info.title || "YouTube Video";
      videoTitleEl.textContent = currentTitle;
      noVideoView.classList.add("hidden");
      youtubeView.classList.remove("hidden");
    } catch (_) {
      // Content script not ready or page still loading – show fallback
      noVideoView.classList.remove("hidden");
      youtubeView.classList.add("hidden");
    }
  } else {
    noVideoView.classList.remove("hidden");
    youtubeView.classList.add("hidden");
  }

  // Show masked hint if an API key is already stored
  chrome.runtime.sendMessage({ type: "GET_API_KEY" }, (res) => {
    if (res && res.apiKey) {
      apiKeyInput.placeholder = "sk-ant-••••••••••••••••";
    }
  });
})();

// ── Settings panel toggle ──
settingsToggle.addEventListener("click", () => {
  settingsPanel.classList.toggle("hidden");
});

// ── Save API key ──
saveBtn.addEventListener("click", () => {
  const key = apiKeyInput.value.trim();
  if (!key) {
    showSaveStatus("Please enter an API key", true);
    return;
  }
  if (!key.startsWith("sk-ant-")) {
    showSaveStatus("Should start with sk-ant-", true);
    return;
  }
  chrome.runtime.sendMessage({ type: "SAVE_API_KEY", apiKey: key }, (res) => {
    if (res && res.success) {
      showSaveStatus("✓ Saved!", false);
      apiKeyInput.value = "";
      apiKeyInput.placeholder = "sk-ant-••••••••••••••••";
    }
  });
});

function showSaveStatus(msg, isError) {
  saveStatus.textContent = msg;
  saveStatus.className = "save-status" + (isError ? " error" : "");
  setTimeout(() => { saveStatus.textContent = ""; }, 3000);
}

// ── Summarize button ──
summarizeBtn.addEventListener("click", async () => {
  summarizeBtn.disabled = true;
  resultArea.innerHTML = `
    <div class="loading">
      <div class="spinner"></div>
      <span>Fetching transcript…</span>
    </div>`;

  try {
    // Step 1 – ask content script for the transcript
    const transcriptRes = await sendToContent(currentTabId, { type: "GET_TRANSCRIPT" });
    if (transcriptRes.error) throw new Error(transcriptRes.error);

    resultArea.innerHTML = `
      <div class="loading">
        <div class="spinner"></div>
        <span>Claude is analyzing…</span>
      </div>`;

    // Step 2 – send transcript to background → Claude API
    const result = await new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(
        {
          type: "SUMMARIZE",
          transcript: transcriptRes.transcript.slice(0, 15000),
          title: currentTitle,
          videoId: currentVideoId
        },
        (res) => {
          if (chrome.runtime.lastError)
            return reject(new Error(chrome.runtime.lastError.message));
          if (res.error) return reject(new Error(res.error));
          resolve(res);
        }
      );
    });

    renderResult(result);
  } catch (e) {
    resultArea.innerHTML = `
      <div class="error-box">
        <p>⚠️ ${escHtml(e.message)}</p>
        <p class="hint">Make sure the video has subtitles/captions enabled.</p>
      </div>`;
  } finally {
    summarizeBtn.disabled = false;
  }
});

// ── Render results into tabs ──
function renderResult({ takeaways, jargon, tweet }) {
  resultArea.innerHTML = `
    <div class="tabs">
      <button class="tab-btn active" data-tab="takeaways">📋 Takeaways</button>
      <button class="tab-btn" data-tab="jargon">📖 Jargon</button>
      <button class="tab-btn" data-tab="tweet">🐦 Tweet</button>
    </div>

    <div class="tab-panel active" id="tab-takeaways">
      <p class="section-title">10 Key Takeaways</p>
      <ol class="takeaways">
        ${takeaways.map(t => `<li>${escHtml(t)}</li>`).join("")}
      </ol>
    </div>

    <div class="tab-panel" id="tab-jargon">
      <p class="section-title">Key Jargon Explained</p>
      <div class="jargon-list">
        ${jargon.map(j => `
          <div class="jargon-item">
            <span class="term">${escHtml(j.term)}</span>
            <span class="def">${escHtml(j.definition)}</span>
          </div>
        `).join("")}
      </div>
    </div>

    <div class="tab-panel" id="tab-tweet">
      <p class="section-title">Ready-to-Share Tweet</p>
      <div class="tweet-box">
        <p id="tweet-text">${escHtml(tweet)}</p>
        <div class="tweet-actions">
          <button class="copy-btn" id="copy-tweet">Copy</button>
          <a class="share-btn"
             href="https://twitter.com/intent/tweet?text=${encodeURIComponent(tweet)}"
             target="_blank">Post to X</a>
        </div>
      </div>
    </div>
  `;

  // Tab switching
  resultArea.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      resultArea.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
      resultArea.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
      btn.classList.add("active");
      resultArea.querySelector(`#tab-${btn.dataset.tab}`).classList.add("active");
    });
  });

  // Copy tweet to clipboard
  resultArea.querySelector("#copy-tweet").addEventListener("click", function () {
    navigator.clipboard.writeText(tweet);
    this.textContent = "Copied ✓";
    setTimeout(() => (this.textContent = "Copy"), 2000);
  });
}

// ── Helpers ──
function sendToContent(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError)
        return reject(new Error(chrome.runtime.lastError.message));
      resolve(response);
    });
  });
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
