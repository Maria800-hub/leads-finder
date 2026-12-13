'use strict';
/** One small door to the AI model. Gemini (API key) or a local Ollama model. Always returns parsed JSON. */
const { cfg } = require('../config');

function provider() {
  const c = cfg();
  if (c.geminiKey) return 'gemini';
  if (c.ollamaModel) return 'ollama';
  return null;
}

function parseJson(text) {
  const cleaned = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(cleaned); } catch (_) {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error('The AI answer was not valid JSON');
  }
}

async function post(url, headers, body, attempts = 2) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 60000);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal });
      if (res.ok) return await res.json();
      const txt = (await res.text().catch(() => '')).slice(0, 300);
      lastErr = new Error(`AI service ${res.status}: ${txt}`);
      if (res.status !== 429 && res.status < 500) break;
    } catch (e) {
      lastErr = e;
    } finally {
      clearTimeout(timer);
    }
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  throw lastErr;
}

async function generateJson(prompt, { system = '', temperature = 0.3 } = {}) {
  const c = cfg();
  const p = provider();
  if (p === 'gemini') {
    const data = await post(
      `${c.geminiBase}/v1beta/models/${encodeURIComponent(c.geminiModel)}:generateContent`,
      { 'x-goog-api-key': c.geminiKey },
      {
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature }
      }
    );
    const parts = data?.candidates?.[0]?.content?.parts || [];
    return parseJson(parts.map((x) => x.text || '').join(''));
  }
  if (p === 'ollama') {
    const data = await post(`${c.ollamaUrl}/api/chat`, {}, {
      model: c.ollamaModel, stream: false, format: 'json', options: { temperature },
      messages: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: prompt }]
    });
    return parseJson(data?.message?.content);
  }
  throw new Error('No AI model is configured');
}

module.exports = { provider, isConfigured: () => provider() !== null, generateJson };
