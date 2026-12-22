// Safe localStorage persistence for JARVIS Mobile

const KEYS = {
  settings: 'jarvis_mobile_settings_v1',
  messages: 'jarvis_mobile_messages_v1',
  notes: 'jarvis_mobile_notes_v1',
  timers: 'jarvis_mobile_timers_v1',
};

export const DEFAULT_SYSTEM_PROMPT =
  'Tum J.A.R.V.I.S. ho — ek smart, respectful aur tezi se madad karne wala AI mobile assistant. ' +
  'User ke language style ko follow karo: agar wo Roman Urdu/Hindi me baat kare to clear aur natural Roman Urdu + English mix me jawab do. ' +
  'Jawab voice-friendly, concise (2-4 lines tak jab tak detail na maangi jaye), aur helpful rakho. Markdown symbols (*, #, `) kam se kam use karo.';

export const DEFAULT_SETTINGS = {
  userName: 'Sir',
  aiProvider: 'local', // 'local' | 'gemini' | 'openai'
  apiKey: '',
  aiModel: 'gemini-3.5-flash-lite',
  aiBaseUrl: 'https://api.openai.com/v1',
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  lang: 'ur-PK',
  voiceURI: '',
  rate: 0.98,
  pitch: 1.0,
  autoSpeak: true,
  sfx: true,
  wakeWord: false,
};

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn('Storage write failed:', err);
  }
}

export function loadSettings() {
  return { ...DEFAULT_SETTINGS, ...readJSON(KEYS.settings, {}) };
}

export function saveSettings(settings) {
  writeJSON(KEYS.settings, settings);
}

export function loadMessages() {
  const list = readJSON(KEYS.messages, []);
  return Array.isArray(list) ? list : [];
}

export function saveMessages(messages) {
  // Keep latest 60 messages to stay lightweight on mobile storage
  writeJSON(KEYS.messages, messages.slice(-60));
}

export function loadNotes() {
  const list = readJSON(KEYS.notes, []);
  return Array.isArray(list) ? list : [];
}

export function saveNotes(notes) {
  writeJSON(KEYS.notes, notes);
}

export function loadTimers() {
  const list = readJSON(KEYS.timers, []);
  return Array.isArray(list) ? list : [];
}

export function saveTimers(timers) {
  writeJSON(KEYS.timers, timers);
}

export function clearAllData() {
  Object.values(KEYS).forEach((k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      // ignore
    }
  });
}
