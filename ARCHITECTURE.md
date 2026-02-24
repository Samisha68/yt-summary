# ClipMind – Architecture & Setup Guide

## Overview

ClipMind is a YouTube video summarizer powered by Claude AI. It comes in two forms:
1. **Chrome Extension** — adds a "Summarize" button directly on YouTube
2. **Web App** — a standalone tool where you paste a YouTube URL

---

## How It Works (Data Flow)

```
User on YouTube
      │
      ▼
[Content Script] injects "✦ Summarize" button into YouTube UI
      │
      ▼  (on click)
[Content Script] extracts Video ID from URL
      │
      ▼
[Transcript Fetcher] hits YouTube's timedtext API
      │   youtube.com/watch?v=ID → finds captionTracks in page HTML
      │   → fetches XML transcript from track URL
      │   → parses into plain text
      │
      ▼
[Background Service Worker] calls Claude API
      │   POST https://api.anthropic.com/v1/messages
      │   Model: claude-sonnet-4-6
      │   Prompt: transcript + structured JSON output request
      │
      ▼
[Claude API] returns JSON with:
      │   - takeaways: string[10]
      │   - jargon: {term, definition}[10]
      │   - tweet: string
      │
      ▼
[Content Script] renders results in floating panel on YouTube
```

---

## Chrome Extension File Structure

```
chrome-extension/
├── manifest.json       # Extension config, permissions, entry points
├── content.js          # Injected into youtube.com/watch pages
│                         - Injects the "Summarize" button
│                         - Fetches transcript from YouTube
│                         - Renders the results panel
├── content.css         # Styles for the injected panel & button
├── background.js       # Service worker
│                         - Receives transcript from content.js
│                         - Calls Claude API with API key from storage
│                         - Returns structured JSON
├── popup.html          # Extension popup (click extension icon)
├── popup.js            # Saves/loads Anthropic API key to chrome.storage
└── icons/              # Extension icons (16px, 48px, 128px)
```

---

## Web App File Structure

```
web-app/
└── index.html          # Single-file app
                          - URL input + API key input
                          - Fetches transcript client-side
                          - Calls Claude API directly
                          - Renders tabs: Takeaways | Jargon | Tweet
```

---

## Key Technical Decisions

### Transcript Fetching
YouTube provides auto-generated and manual captions via their `timedtext` API.
The flow:
1. Fetch the video's HTML page
2. Extract `captionTracks` JSON from the page source
3. Prefer English (`languageCode: "en"`) tracks
4. Fetch the XML transcript from the track's `baseUrl`
5. Parse XML `<text>` nodes into a plain string

**Limitation**: Videos without subtitles/captions cannot be summarized.

### Claude API Prompt Design
The prompt asks Claude to respond in **raw JSON only** with a fixed schema:
```json
{
  "takeaways": ["...", "...", ...],     // 10 items
  "jargon": [{"term": "...", "definition": "..."},...],  // 10 items
  "tweet": "..."
}
```
Transcript is truncated to ~15,000 chars to stay within token limits while covering most videos.

### Security
- API key is stored in `chrome.storage.local` (encrypted by Chrome, never sent to any third party)
- No backend server — all API calls go directly from the user's browser to Anthropic
- The extension only requests `activeTab`, `scripting`, and `storage` permissions

---

## Installation Guide

### Chrome Extension
1. Open Chrome → go to `chrome://extensions`
2. Enable **Developer Mode** (top right toggle)
3. Click **"Load unpacked"**
4. Select the `chrome-extension/` folder
5. Click the ClipMind icon in your toolbar
6. Enter your Anthropic API key (get one at console.anthropic.com)
7. Navigate to any YouTube video with subtitles
8. Click **✦ Summarize** in the action bar

### Web App
1. Open `web-app/index.html` in a browser
   - Or deploy to any static host (Netlify, Vercel, GitHub Pages)
2. Paste a YouTube URL
3. Enter your Anthropic API key
4. Click **✦ Summarize**

---

## Claude API Details

- **Endpoint**: `https://api.anthropic.com/v1/messages`
- **Model**: `claude-sonnet-4-6`
- **Max tokens**: 2000 (enough for structured JSON output)
- **Auth**: `x-api-key` header with user's key

---

## Future Improvements

| Feature | Complexity | Notes |
|---|---|---|
| Multi-language support | Low | Already supported by YouTube's timedtext API |
| Save history | Low | Use `chrome.storage.local` or `localStorage` |
| Timestamp linking | Medium | Parse start time from XML and link each takeaway to a moment |
| Notion/Obsidian export | Medium | Format as Markdown and copy to clipboard |
| Custom summary styles | Low | Let users pick tone: academic, casual, exec summary |
| YouTube Shorts support | Low | Same architecture, shorter transcripts |

---

## Known Limitations

1. **No captions = no summary** — Videos without auto-generated or manual subtitles cannot be processed
2. **Long videos** — Transcripts over 15,000 chars are truncated (roughly 90+ min videos)
3. **Private/age-gated videos** — Cannot fetch transcript from restricted videos
4. **CORS in web app** — Fetching YouTube pages from a web app may hit CORS restrictions depending on browser; the extension bypasses this with `host_permissions`
