// Multi-provider AI brain client (Gemini REST API + OpenAI/Groq/OpenRouter compatible)

import { DEFAULT_SYSTEM_PROMPT } from './storage.js';

function buildSystemInstruction(settings, extraContext = {}) {
  const now = new Date();
  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateStr = now.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const base = (settings.systemPrompt || DEFAULT_SYSTEM_PROMPT).trim();

  return (
    `${base}\n\n` +
    `Context:\n` +
    `- User's preferred name/title: ${settings.userName || 'Sir'}\n` +
    `- Current local date: ${dateStr}\n` +
    `- Current local time: ${timeStr}\n` +
    `- Saved notes count: ${extraContext.notesCount ?? 0}\n` +
    `- Active timers count: ${extraContext.timersCount ?? 0}`
  );
}

export function isAiConfigured(settings) {
  return (
    settings.aiProvider !== 'local' &&
    typeof settings.apiKey === 'string' &&
    settings.apiKey.trim().length > 8
  );
}

export async function askAI(userText, history, settings, extraContext = {}) {
  const systemInstruction = buildSystemInstruction(settings, extraContext);
  const recent = history.slice(-10).map((m) => ({
    role: m.role === 'user' ? 'user' : 'assistant',
    text: String(m.text || ''),
  }));

  if (settings.aiProvider === 'gemini') {
    return askGemini(userText, recent, systemInstruction, settings);
  }
  if (settings.aiProvider === 'openai') {
    return askOpenAICompatible(userText, recent, systemInstruction, settings);
  }
  throw new Error('Local mode active');
}

async function askGemini(userText, recent, systemInstruction, settings) {
  const rawModel = (settings.aiModel || 'gemini-3.5-flash-lite').trim();
  // Accept "gemini-3.5-flash-lite", "model/gemini-3.5-flash-lite", or "models/gemini-3.5-flash-lite"
  const model = rawModel.replace(/^models?\//i, '') || 'gemini-3.5-flash-lite';
  const apiKey = settings.apiKey.trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const contents = [];
  for (const item of recent) {
    if (!item.text) continue;
    contents.push({
      role: item.role === 'user' ? 'user' : 'model',
      parts: [{ text: item.text }],
    });
  }
  contents.push({ role: 'user', parts: [{ text: userText }] });

  const body = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents,
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 512,
    },
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = data?.error?.message || `HTTP ${res.status}`;
    throw new Error(`Gemini API Error: ${errMsg}`);
  }

  const reply = data?.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || '')
    .join('')
    .trim();

  if (!reply) {
    throw new Error('Gemini ne empty response diya.');
  }
  return reply;
}

async function askOpenAICompatible(userText, recent, systemInstruction, settings) {
  const baseUrl = (settings.aiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = (settings.aiModel || 'gpt-4o-mini').trim();
  const apiKey = settings.apiKey.trim();
  const url = `${baseUrl}/chat/completions`;

  const messages = [{ role: 'system', content: systemInstruction }];
  for (const item of recent) {
    if (!item.text) continue;
    messages.push({ role: item.role, content: item.text });
  }
  messages.push({ role: 'user', content: userText });

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.7,
      max_tokens: 512,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = data?.error?.message || `HTTP ${res.status}`;
    throw new Error(`AI API Error: ${errMsg}`);
  }

  const reply = data?.choices?.[0]?.message?.content?.trim();
  if (!reply) {
    throw new Error('AI ne empty response diya.');
  }
  return reply;
}
