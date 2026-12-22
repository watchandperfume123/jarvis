// Vercel Serverless Function: Secure server-side proxy for Google Gemini API
// Reads GEMINI_API_KEY from Vercel Environment Variables (never exposed to browser or GitHub).
// Optional env var: GEMINI_MODEL (defaults to "gemini-3.5-flash-lite").

function normalizeModel(raw) {
  const value = String(raw || 'gemini-3.5-flash-lite').trim();
  return value.replace(/^models?\//i, '') || 'gemini-3.5-flash-lite';
}

export default async function handler(req, res) {
  // Basic headers
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(204).end();
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const model = normalizeModel(process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite');

  // Health/config probe so the PWA auto-detects server-side AI with zero user setup
  if (req.method === 'GET') {
    return res.status(200).json({
      configured: apiKey.length > 8,
      provider: 'gemini',
      model,
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (apiKey.length <= 8) {
    return res.status(503).json({
      error: 'Server par GEMINI_API_KEY set nahi hai. Vercel → Settings → Environment Variables me add karke Redeploy karein.',
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const userText = String(body.userText || '').trim();
    const systemInstruction = String(body.systemInstruction || '').trim();
    const history = Array.isArray(body.history) ? body.history.slice(-10) : [];
    const requestedModel = body.model ? normalizeModel(body.model) : model;

    if (!userText) {
      return res.status(400).json({ error: 'userText is required' });
    }

    const contents = [];
    for (const item of history) {
      const text = String(item?.text || '').trim();
      if (!text) continue;
      contents.push({
        role: item?.role === 'user' ? 'user' : 'model',
        parts: [{ text }],
      });
    }
    contents.push({ role: 'user', parts: [{ text: userText }] });

    const payload = {
      contents,
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 512,
      },
    };
    if (systemInstruction) {
      payload.system_instruction = { parts: [{ text: systemInstruction }] };
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(requestedModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const upstream = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const errMsg = data?.error?.message || `HTTP ${upstream.status}`;
      return res.status(upstream.status).json({ error: `Gemini API Error: ${errMsg}` });
    }

    const reply = data?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || '')
      .join('')
      .trim();

    if (!reply) {
      return res.status(502).json({ error: 'Gemini ne empty response diya.' });
    }

    return res.status(200).json({ reply, model: requestedModel });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Server error' });
  }
}
