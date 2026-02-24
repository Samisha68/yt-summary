// ClipMind Content Script
// Provides video info and transcript to the popup on request.

(function () {
  "use strict";

  // ── Helpers ──────────────────────────────────────────────────────────────

  function getVideoId() {
    return new URLSearchParams(window.location.search).get("v");
  }

  function getVideoTitle() {
    const el = document.querySelector(
      "h1.ytd-video-primary-info-renderer yt-formatted-string"
    );
    return el ? el.textContent.trim() : document.title;
  }

  // ── Caption track extraction ─────────────────────────────────────────────

  /**
   * Bracket-safe extraction of a JSON array starting at `key:[` in a string.
   * Uses depth counting instead of a regex, so nested brackets don't truncate it.
   */
  function extractJsonArray(source, key) {
    const marker = `"${key}":[`;
    const start = source.indexOf(marker);
    if (start === -1) return null;

    let depth = 0;
    let end = -1;
    for (let i = start + key.length + 3 /* `":[ */ ; i < source.length; i++) {
      if (source[i] === "[") depth++;
      else if (source[i] === "]") {
        if (--depth === 0) { end = i; break; }
      }
    }
    if (end === -1) return null;

    try {
      return JSON.parse(source.slice(start + key.length + 3, end + 1));
    } catch (_) {
      return null;
    }
  }

  /** Read captionTracks from the page's own inline <script> tags (no extra HTTP). */
  function getCaptionTracksFromDOM() {
    const scripts = document.querySelectorAll("script");
    console.log("ClipMind: scanning", scripts.length, "script tags");
    for (const script of scripts) {
      if (!script.textContent.includes('"captionTracks"')) continue;
      console.log("ClipMind: found captionTracks in a script tag, extracting...");
      const tracks = extractJsonArray(script.textContent, "captionTracks");
      console.log("ClipMind: extracted tracks from DOM:", tracks ? tracks.length : "null");
      if (tracks && tracks.length) return tracks;
    }
    console.log("ClipMind: captionTracks NOT found in any DOM script tag");
    return null;
  }

  async function fetchTranscript(videoId) {
    try {
      // Attempt 1 — read from DOM (fast, uses already-loaded page data)
      let tracks = getCaptionTracksFromDOM();

      // Attempt 2 — fetch the watch page and parse its source
      if (!tracks || !tracks.length) {
        console.log("ClipMind: DOM method failed, fetching page source...");
        const response = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
          headers: { "Accept-Language": "en-US,en;q=0.9" },
          credentials: "include"
        });
        const html = await response.text();
        console.log("ClipMind: fetched page, length:", html.length, "contains captionTracks:", html.includes('"captionTracks"'));
        tracks = extractJsonArray(html, "captionTracks");
        console.log("ClipMind: extracted tracks from fetch:", tracks ? tracks.length : "null");
      }

      if (!tracks || !tracks.length) {
        throw new Error("No captions found for this video");
      }

      const track =
        tracks.find(t => t.languageCode === "en" || t.languageCode === "en-US") ||
        tracks[0];

      console.log("ClipMind: using track:", track?.languageCode, "baseUrl present:", !!track?.baseUrl);
      if (!track || !track.baseUrl) throw new Error("No usable caption track found");

      const transcriptUrl = decodeURIComponent(
        track.baseUrl.replace(/\\u0026/g, "&")
      );

      const transcriptRes = await fetch(transcriptUrl);
      const xml = await transcriptRes.text();
      console.log("ClipMind: transcript XML length:", xml.length);

      const xmlDoc = new DOMParser().parseFromString(xml, "text/xml");
      const textNodes = xmlDoc.querySelectorAll("text");
      console.log("ClipMind: text nodes in XML:", textNodes.length);

      let transcript = "";
      textNodes.forEach(node => {
        const text = node.textContent
          .replace(/&amp;/g, "&")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&#39;/g, "'")
          .replace(/&quot;/g, '"')
          .trim();
        if (text) transcript += text + " ";
      });

      console.log("ClipMind: final transcript length:", transcript.trim().length);
      return transcript.trim();
    } catch (e) {
      throw new Error("Could not fetch transcript: " + e.message);
    }
  }

  // ── Message listener: answers requests from the popup ────────────────────

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === "GET_INFO") {
      sendResponse({ videoId: getVideoId(), title: getVideoTitle() });
      return false; // sync
    }
    if (msg.type === "GET_TRANSCRIPT") {
      fetchTranscript(getVideoId())
        .then(transcript => sendResponse({ transcript }))
        .catch(e => sendResponse({ error: e.message }));
      return true; // async — keep channel open
    }
  });

})();
