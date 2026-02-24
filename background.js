// ClipMind Background Service Worker
// Handles Claude API calls

const CLAUDE_API_URL = "https://api.anthropic.com/v1/messages";

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "SUMMARIZE") {
    handleSummarize(message).then(sendResponse).catch(err => {
      sendResponse({ error: err.message });
    });
    return true; // Keep channel open for async
  }

  if (message.type === "SAVE_API_KEY") {
    chrome.storage.local.set({ apiKey: message.apiKey }, () => {
      sendResponse({ success: true });
    });
    return true;
  }

  if (message.type === "GET_API_KEY") {
    chrome.storage.local.get(["apiKey"], (result) => {
      sendResponse({ apiKey: result.apiKey || null });
    });
    return true;
  }
});

async function handleSummarize({ transcript, title, videoId }) {
  const { apiKey } = await chrome.storage.local.get(["apiKey"]);

  if (!apiKey) {
    throw new Error("No API key set. Please open the extension popup and add your Anthropic API key.");
  }

  if (!transcript || transcript.length < 100) {
    throw new Error("Transcript too short or unavailable. This video may not have captions.");
  }

  const prompt = `You are ClipMind, an AI that helps people extract maximum value from YouTube videos.

Video Title: "${title}"

Transcript:
${transcript}

Analyze this video and respond with a JSON object (no markdown, raw JSON only) with this exact structure:
{
  "takeaways": [
    "Takeaway 1 (one clear, actionable or insightful sentence)",
    "Takeaway 2",
    "Takeaway 3",
    "Takeaway 4",
    "Takeaway 5",
    "Takeaway 6",
    "Takeaway 7",
    "Takeaway 8",
    "Takeaway 9",
    "Takeaway 10"
  ],
  "jargon": [
    { "term": "Term 1", "definition": "Clear, simple 1-2 sentence explanation" },
    { "term": "Term 2", "definition": "..." },
    { "term": "Term 3", "definition": "..." },
    { "term": "Term 4", "definition": "..." },
    { "term": "Term 5", "definition": "..." },
    { "term": "Term 6", "definition": "..." },
    { "term": "Term 7", "definition": "..." },
    { "term": "Term 8", "definition": "..." },
    { "term": "Term 9", "definition": "..." },
    { "term": "Term 10", "definition": "..." }
  ],
  "tweet": "An engaging, insightful tweet summarizing the video's core message. Under 280 characters. No hashtag spam. Conversational and shareable."
}

Make the takeaways genuinely insightful — not surface-level. The jargon list should cover real domain-specific terms from the video. The tweet should feel human-written.`;

  const response = await fetch(CLAUDE_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: 2000,
      messages: [{ role: "user", content: prompt }]
    })
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error?.message || `API error: ${response.status}`);
  }

  const data = await response.json();
  const text = data.content[0].text.trim();

  // Parse JSON response
  try {
    const parsed = JSON.parse(text);
    return parsed;
  } catch (e) {
    // Try to extract JSON from text
    const match = text.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]);
    throw new Error("Failed to parse Claude response");
  }
}
