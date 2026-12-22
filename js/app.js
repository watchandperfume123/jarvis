// Main J.A.R.V.I.S. Mobile Application Controller

import {
  DEFAULT_SETTINGS,
  clearAllData,
  loadMessages,
  loadNotes,
  loadSettings,
  loadTimers,
  saveMessages,
  saveNotes,
  saveSettings,
  saveTimers,
} from './storage.js';
import {
  playAlarm,
  playBootChime,
  playCommandOk,
  playError,
  playListenStart,
  playListenStop,
  playReplyReady,
  setSfxEnabled,
  unlockAudio,
} from './sfx.js';
import { askAI, checkServerAi, ensureServerAiChecked, getServerAiInfo, isAiConfigured, isServerAiReady } from './ai.js';
import { runLocalCommand } from './commands.js';
import { VoiceEngine, isSpeechRecognitionSupported, scoreVoiceQuality, sortVoicesByClarity } from './voice.js';

// State
let settings = loadSettings();
let messages = loadMessages();
let notes = loadNotes();
let timers = loadTimers().filter((t) => t.endAt > Date.now() - 2000);
let currentState = 'idle'; // idle | listening | thinking | speaking | error
let deferredInstallPrompt = null;
let wakeLockSentinel = null;
let booted = false;
let toastTimer = null;

// DOM refs
const el = (id) => document.getElementById(id);
const dom = {
  body: document.body,
  modeBadge: el('modeBadge'),
  hudClock: el('hudClock'),
  batteryBtn: el('batteryBtn'),
  batteryLabel: el('batteryLabel'),
  sfxToggleBtn: el('sfxToggleBtn'),
  sfxIconOn: el('sfxIconOn'),
  sfxIconOff: el('sfxIconOff'),
  toolsBtn: el('toolsBtn'),
  timerCountBadge: el('timerCountBadge'),
  settingsBtn: el('settingsBtn'),
  installBanner: el('installBanner'),
  installAppBtn: el('installAppBtn'),
  dismissInstallBtn: el('dismissInstallBtn'),
  reactorBtn: el('reactorBtn'),
  canvas: el('visualizerCanvas'),
  stateLabel: el('stateLabel'),
  stateSub: el('stateSub'),
  activeTimerStrip: el('activeTimerStrip'),
  chatFeed: el('chatFeed'),
  chatForm: el('chatForm'),
  textInput: el('textInput'),
  stopSpeakBtn: el('stopSpeakBtn'),
  sendBtn: el('sendBtn'),
  micBtn: el('micBtn'),
  wakeDot: el('wakeDot'),
  dockHintText: el('dockHintText'),
  // Settings Drawer
  settingsBackdrop: el('settingsBackdrop'),
  closeSettingsBtn: el('closeSettingsBtn'),
  userNameInput: el('userNameInput'),
  aiProviderSelect: el('aiProviderSelect'),
  serverAiBanner: el('serverAiBanner'),
  aiConfigFields: el('aiConfigFields'),
  apiKeyInput: el('apiKeyInput'),
  toggleKeyVisBtn: el('toggleKeyVisBtn'),
  aiModelInput: el('aiModelInput'),
  modelHint: el('modelHint'),
  baseUrlGroup: el('baseUrlGroup'),
  aiBaseUrlInput: el('aiBaseUrlInput'),
  systemPromptInput: el('systemPromptInput'),
  langSelect: el('langSelect'),
  voiceSelect: el('voiceSelect'),
  rateRange: el('rateRange'),
  rateVal: el('rateVal'),
  pitchRange: el('pitchRange'),
  pitchVal: el('pitchVal'),
  autoSpeakToggle: el('autoSpeakToggle'),
  sfxToggle: el('sfxToggle'),
  wakeWordToggle: el('wakeWordToggle'),
  testVoiceBtn: el('testVoiceBtn'),
  saveSettingsBtn: el('saveSettingsBtn'),
  nativeWakeSection: el('nativeWakeSection'),
  nativeWakeStatus: el('nativeWakeStatus'),
  openNativeWakeBtn: el('openNativeWakeBtn'),
  clearChatBtn: el('clearChatBtn'),
  resetAllBtn: el('resetAllBtn'),
  // Tools Drawer
  toolsBackdrop: el('toolsBackdrop'),
  closeToolsBtn: el('closeToolsBtn'),
  addTimerForm: el('addTimerForm'),
  timerMinsInput: el('timerMinsInput'),
  timerLabelInput: el('timerLabelInput'),
  timersList: el('timersList'),
  addNoteForm: el('addNoteForm'),
  noteTextInput: el('noteTextInput'),
  notesList: el('notesList'),
  toast: el('toast'),
};

// Voice Engine
const voice = new VoiceEngine({
  onVoicesChanged: populateVoices,
  onStart: () => {
    setAppState('listening', 'SUN RAHA HOON...', 'Bolein, main sun raha hoon...');
    playListenStart();
    vibrate(30);
  },
  onInterim: (text) => {
    dom.stateSub.textContent = `"${text}"`;
  },
  onFinal: (text) => {
    playCommandOk();
    handleUserMessage(text);
  },
  onWake: (trailingCmd) => {
    vibrate([40, 30, 40]);
    playListenStart();
    if (trailingCmd) {
      handleUserMessage(trailingCmd);
    } else {
      voice.startCommandListening();
    }
  },
  onEnd: () => {
    if (currentState === 'listening') {
      setAppState('idle', 'STANDBY', 'Tap orb ya mic dabakar bolein');
    }
  },
  onError: (msg) => {
    playError();
    setAppState('error', 'VOICE ALERT', msg);
    showToast(msg, 3600);
    setTimeout(() => {
      if (currentState === 'error') setAppState('idle', 'STANDBY', 'Tap orb ya mic dabakar bolein');
    }, 2800);
  },
  onSpeakStart: () => {
    dom.stopSpeakBtn.classList.remove('hidden');
    setAppState('speaking', 'BOL RAHA HOON...', 'Stop button se chup kar sakte hain');
  },
  onSpeakEnd: () => {
    dom.stopSpeakBtn.classList.add('hidden');
    if (currentState === 'speaking') {
      setAppState('idle', 'STANDBY', settings.wakeWord ? '"Hey Jarvis" bolkar activate karein' : 'Ready for next command');
    }
  },
});

function vibrate(pattern) {
  if (navigator.vibrate) {
    try {
      navigator.vibrate(pattern);
    } catch {
      // ignore
    }
  }
}

function showToast(msg, ms = 2600) {
  dom.toast.textContent = msg;
  dom.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dom.toast.classList.add('hidden'), ms);
}

function setAppState(state, label, sub) {
  currentState = state;
  dom.body.dataset.state = state;
  if (label) dom.stateLabel.textContent = label;
  if (sub !== undefined) dom.stateSub.textContent = sub;
}

function updateModeBadge() {
  if (isAiConfigured(settings)) {
    dom.modeBadge.textContent = settings.aiProvider === 'gemini' ? 'GEMINI AI' : 'CLOUD AI';
  } else if (isServerAiReady()) {
    dom.modeBadge.textContent = 'GEMINI AI';
  } else {
    dom.modeBadge.textContent = 'LOCAL AI';
  }
}

function updateSfxIcons() {
  setSfxEnabled(settings.sfx);
  dom.sfxIconOn.classList.toggle('hidden', !settings.sfx);
  dom.sfxIconOff.classList.toggle('hidden', settings.sfx);
}

function updateWakeIndicator() {
  dom.wakeDot.classList.toggle('hidden', !settings.wakeWord);
  dom.dockHintText.textContent = settings.wakeWord
    ? 'Hands-free active ("Hey Jarvis") • Screen khuli rakhein'
    : isSpeechRecognitionSupported()
      ? 'Voice ready • Roman Urdu & English'
      : 'Type mode ready (Chrome/Safari for Voice)';
}

// Keep screen awake when user enables hands-free wake-word mode
async function syncWakeLock() {
  if (!('wakeLock' in navigator)) return;
  try {
    if (settings.wakeWord && document.visibilityState === 'visible') {
      if (!wakeLockSentinel) {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => {
          wakeLockSentinel = null;
        });
      }
    } else if (wakeLockSentinel) {
      await wakeLockSentinel.release();
      wakeLockSentinel = null;
    }
  } catch {
    // Device may disallow wake lock in low battery mode
  }
}

// Clock & Battery
function updateClock() {
  const now = new Date();
  dom.hudClock.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

async function initBattery() {
  if (!('getBattery' in navigator)) return;
  try {
    const b = await navigator.getBattery();
    const render = () => {
      dom.batteryBtn.hidden = false;
      dom.batteryLabel.textContent = `${Math.round(b.level * 100)}%${b.charging ? '⚡' : ''}`;
    };
    render();
    b.addEventListener('levelchange', render);
    b.addEventListener('chargingchange', render);
  } catch {
    // ignore
  }
}

// Chat Rendering (safe DOM nodes — zero innerHTML injection)
function formatMsgTime(ts) {
  return new Date(ts || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function appendMessageElement(msg) {
  const wrap = document.createElement('article');
  wrap.className = `msg ${msg.role === 'user' ? 'user' : 'jarvis'}`;

  const meta = document.createElement('div');
  meta.className = 'msg-meta';
  const sender = document.createElement('span');
  sender.className = 'msg-sender';
  sender.textContent = msg.role === 'user' ? (settings.userName || 'YOU').toUpperCase() : 'J.A.R.V.I.S.';
  const time = document.createElement('span');
  time.textContent = formatMsgTime(msg.ts);
  meta.append(sender, time);

  const body = document.createElement('div');
  body.className = 'msg-body';
  body.textContent = msg.text;

  wrap.append(meta, body);

  if (Array.isArray(msg.actions) && msg.actions.length > 0) {
    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'msg-actions';
    for (const act of msg.actions) {
      const a = document.createElement('a');
      a.className = 'msg-action-link';
      a.textContent = act.label;
      a.href = act.url;
      if (!act.sameTab) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
      actionsDiv.appendChild(a);
    }
    wrap.appendChild(actionsDiv);
  }

  if (msg.role === 'jarvis') {
    const tools = document.createElement('div');
    tools.className = 'msg-tools';

    const replayBtn = document.createElement('button');
    replayBtn.type = 'button';
    replayBtn.className = 'msg-tool-btn';
    replayBtn.textContent = '🔊 Suno';
    replayBtn.addEventListener('click', () => {
      unlockAudio();
      voice.speak(msg.text, settings);
    });

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'msg-tool-btn';
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', () => {
      navigator.clipboard?.writeText(msg.text).then(
        () => showToast('Copy ho gaya!'),
        () => showToast('Copy failed')
      );
    });

    tools.append(replayBtn, copyBtn);
    wrap.appendChild(tools);
  }

  dom.chatFeed.appendChild(wrap);
  dom.chatFeed.scrollTop = dom.chatFeed.scrollHeight;
}

function renderAllMessages() {
  dom.chatFeed.innerHTML = '';
  for (const m of messages) appendMessageElement(m);
}

function pushMessage(role, text, actions = null, skipSave = false) {
  const msg = { role, text, actions: actions || undefined, ts: Date.now() };
  appendMessageElement(msg);
  if (!skipSave) {
    messages.push(msg);
    messages = messages.slice(-60);
    saveMessages(messages);
  }
  return msg;
}

// Notes & Timers Management
function addNote(text) {
  const clean = text.trim();
  if (!clean) return;
  notes.unshift({ id: Date.now().toString(36), text: clean, ts: Date.now() });
  saveNotes(notes);
  renderNotes();
}

function deleteNote(id) {
  notes = notes.filter((n) => n.id !== id);
  saveNotes(notes);
  renderNotes();
}

function clearNotes() {
  notes = [];
  saveNotes(notes);
  renderNotes();
}

function renderNotes() {
  dom.notesList.innerHTML = '';
  if (!notes.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-note';
    empty.textContent = 'Abhi koi note save nahi hai.';
    dom.notesList.appendChild(empty);
    return;
  }
  for (const n of notes) {
    const card = document.createElement('div');
    card.className = 'item-card';
    const main = document.createElement('div');
    main.className = 'item-card-main';
    const title = document.createElement('div');
    title.className = 'item-card-title';
    title.textContent = n.text;
    const sub = document.createElement('div');
    sub.className = 'item-card-sub';
    sub.textContent = new Date(n.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    main.append(title, sub);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'icon-btn sm';
    del.textContent = '✕';
    del.setAttribute('aria-label', 'Delete note');
    del.addEventListener('click', () => deleteNote(n.id));

    card.append(main, del);
    dom.notesList.appendChild(card);
  }
}

function addTimer(seconds, label = 'Timer') {
  const item = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    label: label.trim() || 'Timer',
    totalSec: seconds,
    endAt: Date.now() + seconds * 1000,
  };
  timers.push(item);
  saveTimers(timers);
  renderTimers();
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }
}

function removeTimer(id) {
  timers = timers.filter((t) => t.id !== id);
  saveTimers(timers);
  renderTimers();
}

function clearTimers() {
  const count = timers.length;
  timers = [];
  saveTimers(timers);
  renderTimers();
  return count;
}

function formatMMSS(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${pad(m)}:${pad(rem)}`;
}

function renderTimers() {
  const activeCount = timers.length;
  dom.timerCountBadge.textContent = String(activeCount);
  dom.timerCountBadge.classList.toggle('hidden', activeCount === 0);

  // Header strip on main screen
  dom.activeTimerStrip.innerHTML = '';
  dom.activeTimerStrip.classList.toggle('hidden', activeCount === 0);
  for (const t of timers.slice(0, 3)) {
    const left = (t.endAt - Date.now()) / 1000;
    const pill = document.createElement('span');
    pill.className = 'timer-pill';
    pill.textContent = `⏱ ${t.label}: ${formatMMSS(left)}`;
    dom.activeTimerStrip.appendChild(pill);
  }

  // Drawer list
  dom.timersList.innerHTML = '';
  if (!activeCount) {
    const empty = document.createElement('div');
    empty.className = 'empty-note';
    empty.textContent = 'Koi active timer nahi chal raha.';
    dom.timersList.appendChild(empty);
    return;
  }
  for (const t of timers) {
    const left = (t.endAt - Date.now()) / 1000;
    const card = document.createElement('div');
    card.className = 'item-card';
    const main = document.createElement('div');
    main.className = 'item-card-main';
    const title = document.createElement('div');
    title.className = 'item-card-title';
    title.textContent = t.label;
    const sub = document.createElement('div');
    sub.className = 'item-card-sub';
    sub.textContent = `Remaining: ${formatMMSS(left)}`;
    main.append(title, sub);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'icon-btn sm';
    del.textContent = '✕';
    del.addEventListener('click', () => removeTimer(t.id));

    card.append(main, del);
    dom.timersList.appendChild(card);
  }
}

function tickTimers() {
  if (!timers.length) return;
  const now = Date.now();
  const done = timers.filter((t) => t.endAt <= now);
  if (done.length) {
    timers = timers.filter((t) => t.endAt > now);
    saveTimers(timers);
    for (const d of done) {
      playAlarm();
      vibrate([250, 120, 250, 120, 400]);
      const alertText = `⏰ ${settings.userName || 'Sir'}, aapka "${d.label}" timer poora ho gaya hai!`;
      pushMessage('jarvis', alertText);
      if (settings.autoSpeak) voice.speak(alertText, settings);
      if ('Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification('J.A.R.V.I.S. Timer', { body: alertText, icon: './icons/icon-192.png' });
        } catch {
          // ignore
        }
      }
    }
  }
  renderTimers();
}

// Command Processing Pipeline
async function handleUserMessage(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return;

  unlockAudio();
  if (!booted) {
    booted = true;
    playBootChime();
  }

  pushMessage('user', text);
  dom.textInput.value = '';
  setAppState('thinking', 'SOCH RAHA HOON...', 'Processing command...');

  const cmdCtx = {
    settings,
    setUserName: (newName) => {
      settings.userName = newName;
      saveSettings(settings);
      dom.userNameInput.value = newName;
    },
    addNote,
    clearNotes,
    getNotes: () => notes,
    addTimer,
    clearTimers,
    getTimers: () => timers,
    clearChat: () => {
      messages = [];
      saveMessages(messages);
      dom.chatFeed.innerHTML = '';
    },
    openSettings,
    openToolsTab: (tabName) => openTools(tabName),
  };

  try {
    // 1. Check fast local bilingual commands first
    const localResult = await runLocalCommand(text, cmdCtx);
    if (localResult) {
      pushMessage('jarvis', localResult.text, localResult.actions, Boolean(localResult.silentSkipSave));
      playReplyReady();
      if (settings.autoSpeak) {
        voice.speak(localResult.text, settings);
      } else {
        setAppState('idle', 'STANDBY', 'Ready for next command');
      }
      return;
    }

    // 2. Ensure server proxy detection finished (prevents race on fast first message)
    if (!isAiConfigured(settings)) {
      await ensureServerAiChecked();
    }

    // 3. If user AI API key OR Vercel server proxy is configured, ask Gemini / OpenAI brain
    if (isAiConfigured(settings) || isServerAiReady()) {
      const reply = await askAI(text, messages.slice(0, -1), settings, {
        notesCount: notes.length,
        timersCount: timers.length,
      });
      pushMessage('jarvis', reply);
      playReplyReady();
      if (settings.autoSpeak) {
        voice.speak(reply, settings);
      } else {
        setAppState('idle', 'STANDBY', 'Ready for next command');
      }
      return;
    }

    // 3. Helpful fallback when no API key is configured
    const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(text)}`;
    const fallbackText =
      `Ye sawaal offline commands me nahi tha. Agar aap full AI jawab chahte hain to Settings (⚙) me free Gemini API key daal dein — ya seedha Google par search karein:`;
    pushMessage('jarvis', fallbackText, [
      { label: '🔎 Search Google', url: searchUrl },
    ]);
    playReplyReady();
    if (settings.autoSpeak) {
      voice.speak('Ye sawaal offline mode me nahi mila. Full AI ke liye Settings me API key add karein.', settings);
    } else {
      setAppState('idle', 'STANDBY', 'Tap orb ya mic dabakar bolein');
    }
  } catch (err) {
    playError();
    const errMsg = `Error: ${err.message || 'Connection issue aya.'}`;
    pushMessage('jarvis', errMsg);
    setAppState('error', 'SYSTEM ERROR', errMsg);
    setTimeout(() => {
      if (currentState === 'error') setAppState('idle', 'STANDBY', 'Ready to retry');
    }, 3200);
  }
}

// Drawers
function populateVoices() {
  const current = settings.voiceURI;
  const rawList = window.speechSynthesis?.getVoices?.() || [];
  const list = sortVoicesByClarity(rawList, settings.lang);
  dom.voiceSelect.innerHTML = '';

  const autoOpt = document.createElement('option');
  autoOpt.value = '';
  autoOpt.textContent = 'Auto Select Clearest Voice (Recommended)';
  dom.voiceSelect.appendChild(autoOpt);

  for (const v of list) {
    const opt = document.createElement('option');
    opt.value = v.voiceURI;
    const isClear = scoreVoiceQuality(v, 'latin', settings.lang) >= 75;
    opt.textContent = `${isClear ? '★ ' : ''}${v.name} (${v.lang})`;
    if (v.voiceURI === current) opt.selected = true;
    dom.voiceSelect.appendChild(opt);
  }
}

function syncAiFormFields() {
  const provider = dom.aiProviderSelect.value;
  dom.aiConfigFields.classList.toggle('hidden', provider === 'local');
  dom.baseUrlGroup.classList.toggle('hidden', provider !== 'openai');
  if (provider === 'gemini') {
    dom.modelHint.innerHTML = 'Gemini default: <code>gemini-3.5-flash-lite</code> (<code>model/</code> prefix auto-handled)';
    if (!dom.aiModelInput.value || dom.aiModelInput.value === 'gpt-4o-mini') {
      dom.aiModelInput.value = 'gemini-3.5-flash-lite';
    }
  } else if (provider === 'openai') {
    dom.modelHint.innerHTML = 'Example: <code>gpt-4o-mini</code>, <code>llama-3.3-70b-versatile</code> (Groq)';
    if (!dom.aiModelInput.value || /^(?:models?\/)?gemini/i.test(dom.aiModelInput.value)) {
      dom.aiModelInput.value = 'gpt-4o-mini';
    }
  }
}

function updateNativeWakeCard() {
  const bridge = window.JarvisNative;
  const isNative = Boolean(bridge && typeof bridge.isNative === 'function' && bridge.isNative());
  dom.nativeWakeSection.classList.toggle('hidden', !isNative);
  if (!isNative) return;
  const running = bridge.isWakeServiceRunning?.();
  const hasKey = bridge.hasPicovoiceKey?.();
  if (running) {
    dom.nativeWakeStatus.textContent = 'Active: Screen band hone par bhi "Jarvis" bolne se app khul kar sunegi.';
  } else if (!hasKey) {
    dom.nativeWakeStatus.textContent = 'Setup zaroori hai: Free Picovoice AccessKey daal kar screen-off "Jarvis" wake-word ON karein.';
  } else {
    dom.nativeWakeStatus.textContent = 'Service abhi band hai. Neeche button se Screen-Off Wake Word ON karein.';
  }
}

function openSettings() {
  dom.userNameInput.value = settings.userName;
  dom.aiProviderSelect.value = settings.aiProvider;
  dom.apiKeyInput.value = settings.apiKey;
  dom.aiModelInput.value = settings.aiModel;
  dom.aiBaseUrlInput.value = settings.aiBaseUrl;
  dom.systemPromptInput.value = settings.systemPrompt;
  dom.langSelect.value = settings.lang;
  dom.rateRange.value = String(settings.rate);
  dom.rateVal.textContent = Number(settings.rate).toFixed(2);
  dom.pitchRange.value = String(settings.pitch);
  dom.pitchVal.textContent = Number(settings.pitch).toFixed(2);
  dom.autoSpeakToggle.checked = settings.autoSpeak;
  dom.sfxToggle.checked = settings.sfx;
  dom.wakeWordToggle.checked = settings.wakeWord;
  populateVoices();
  syncAiFormFields();
  if (dom.serverAiBanner) {
    const info = getServerAiInfo();
    dom.serverAiBanner.classList.toggle('hidden', !info.configured);
    if (info.configured) {
      dom.serverAiBanner.textContent = '';
      const strong = document.createElement('strong');
      strong.textContent = '✓ Gemini AI Permanently Connected!';
      const br = document.createElement('br');
      const code = document.createElement('code');
      code.textContent = info.model;
      dom.serverAiBanner.append(
        strong,
        br,
        document.createTextNode('Server key active ('),
        code,
        document.createTextNode(') — kisi bhi phone par dobara API key enter karne ki zaroorat nahi.')
      );
    }
  }
  updateNativeWakeCard();
  dom.settingsBackdrop.classList.remove('hidden');
}

function closeSettings() {
  dom.settingsBackdrop.classList.add('hidden');
}

function saveSettingsFromForm() {
  settings = {
    ...settings,
    userName: dom.userNameInput.value.trim() || 'Sir',
    aiProvider: dom.aiProviderSelect.value,
    apiKey: dom.apiKeyInput.value.trim(),
    aiModel: dom.aiModelInput.value.trim() || (dom.aiProviderSelect.value === 'gemini' ? 'gemini-3.5-flash-lite' : 'gpt-4o-mini'),
    aiBaseUrl: dom.aiBaseUrlInput.value.trim() || 'https://api.openai.com/v1',
    systemPrompt: dom.systemPromptInput.value.trim() || DEFAULT_SETTINGS.systemPrompt,
    lang: dom.langSelect.value,
    voiceURI: dom.voiceSelect.value,
    rate: Number(dom.rateRange.value),
    pitch: Number(dom.pitchRange.value),
    autoSpeak: dom.autoSpeakToggle.checked,
    sfx: dom.sfxToggle.checked,
    wakeWord: dom.wakeWordToggle.checked,
  };
  saveSettings(settings);
  voice.setLang(settings.lang);
  voice.setWakeMode(settings.wakeWord);
  updateModeBadge();
  updateSfxIcons();
  updateWakeIndicator();
  syncWakeLock();
  closeSettings();
  showToast('Settings save ho gayin!');
}

function openTools(tabName = 'timers') {
  renderTimers();
  renderNotes();
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
  });
  dom.toolsBackdrop.classList.remove('hidden');
}

function closeTools() {
  dom.toolsBackdrop.classList.add('hidden');
}

// Arc Reactor Reactive Canvas Visualizer
function startVisualizer() {
  const canvas = dom.canvas;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const size = 320;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  ctx.scale(dpr, dpr);

  const cx = size / 2;
  const cy = size / 2;
  const bars = 48;
  let phase = 0;

  function colorForState() {
    switch (currentState) {
      case 'listening':
        return '#00ffb3';
      case 'thinking':
        return '#ffab00';
      case 'speaking':
        return '#38bdf8';
      case 'error':
        return '#ff4d6d';
      default:
        return '#00e5ff';
    }
  }

  function frame() {
    ctx.clearRect(0, 0, size, size);
    phase += currentState === 'thinking' ? 0.14 : currentState === 'idle' ? 0.025 : 0.08;

    const micLevel = currentState === 'listening' ? voice.getAudioLevel() : 0;
    const baseRadius = 114;
    const color = colorForState();

    ctx.strokeStyle = color;
    ctx.lineCap = 'round';

    for (let i = 0; i < bars; i++) {
      const angle = (i / bars) * Math.PI * 2 + phase * 0.12;
      let amp = 4;
      if (currentState === 'listening') {
        const wave = Math.abs(Math.sin(i * 0.55 + phase * 2.2));
        amp = 6 + wave * 14 + micLevel * 42;
      } else if (currentState === 'speaking') {
        const wave = Math.abs(Math.sin(i * 0.45 - phase * 2.8) * Math.cos(i * 0.2 + phase));
        amp = 6 + wave * 24;
      } else if (currentState === 'thinking') {
        const sweep = Math.max(0, Math.sin(i * 0.25 - phase * 2.6));
        amp = 4 + sweep * 16;
      } else {
        amp = 3 + Math.sin(i * 0.5 + phase) * 2.5;
      }

      const x1 = cx + Math.cos(angle) * baseRadius;
      const y1 = cy + Math.sin(angle) * baseRadius;
      const x2 = cx + Math.cos(angle) * (baseRadius + amp);
      const y2 = cy + Math.sin(angle) * (baseRadius + amp);

      ctx.globalAlpha = currentState === 'idle' ? 0.35 : 0.78;
      ctx.lineWidth = currentState === 'idle' ? 2 : 2.8;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// Toggle Voice Trigger
function toggleVoice() {
  unlockAudio();
  if (!booted) {
    booted = true;
    playBootChime();
  }
  if (voice.isListening && voice.manualCommandActive) {
    voice.stopListening();
    playListenStop();
    setAppState('idle', 'STANDBY', 'Tap orb ya mic dabakar bolein');
    return;
  }
  if (voice.isSpeaking) {
    voice.stopSpeaking();
    return;
  }
  voice.startCommandListening();
}

// Event Wiring
function bindEvents() {
  dom.reactorBtn.addEventListener('click', toggleVoice);
  dom.micBtn.addEventListener('click', toggleVoice);
  dom.stopSpeakBtn.addEventListener('click', () => voice.stopSpeaking());

  dom.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = dom.textInput.value.trim();
    if (!val) return;
    handleUserMessage(val);
  });

  document.querySelectorAll('.quick-chip').forEach((chip) => {
    chip.addEventListener('click', () => handleUserMessage(chip.dataset.cmd));
  });

  dom.sfxToggleBtn.addEventListener('click', () => {
    unlockAudio();
    settings.sfx = !settings.sfx;
    saveSettings(settings);
    updateSfxIcons();
    showToast(settings.sfx ? 'Sound FX ON' : 'Sound FX OFF');
  });

  dom.settingsBtn.addEventListener('click', openSettings);
  dom.closeSettingsBtn.addEventListener('click', closeSettings);
  dom.settingsBackdrop.addEventListener('click', (e) => {
    if (e.target === dom.settingsBackdrop) closeSettings();
  });
  dom.aiProviderSelect.addEventListener('change', syncAiFormFields);
  dom.toggleKeyVisBtn.addEventListener('click', () => {
    dom.apiKeyInput.type = dom.apiKeyInput.type === 'password' ? 'text' : 'password';
  });
  dom.rateRange.addEventListener('input', () => {
    dom.rateVal.textContent = Number(dom.rateRange.value).toFixed(2);
  });
  dom.pitchRange.addEventListener('input', () => {
    dom.pitchVal.textContent = Number(dom.pitchRange.value).toFixed(2);
  });
  dom.testVoiceBtn.addEventListener('click', () => {
    unlockAudio();
    voice.speak(`Assalam o Alaikum ${dom.userNameInput.value.trim() || 'Sir'}! Main J.A.R.V.I.S. ready hoon.`, {
      voiceURI: dom.voiceSelect.value,
      lang: dom.langSelect.value,
      rate: Number(dom.rateRange.value),
      pitch: Number(dom.pitchRange.value),
    });
  });
  dom.saveSettingsBtn.addEventListener('click', saveSettingsFromForm);
  dom.openNativeWakeBtn.addEventListener('click', () => {
    window.JarvisNative?.openWakeSetup?.();
  });
  // Native Android WakeWordService fires this custom event after waking the screen
  window.addEventListener('jarvis:wake', () => {
    unlockAudio();
    if (!booted) {
      booted = true;
      playBootChime();
    }
    voice.startCommandListening();
  });
  dom.clearChatBtn.addEventListener('click', () => {
    messages = [];
    saveMessages(messages);
    dom.chatFeed.innerHTML = '';
    showToast('Chat clear ho gayi');
    closeSettings();
  });
  dom.resetAllBtn.addEventListener('click', () => {
    if (!confirm('Saari settings, API key, notes aur history reset karein?')) return;
    clearAllData();
    location.reload();
  });

  // Tools Drawer
  dom.toolsBtn.addEventListener('click', () => openTools('timers'));
  dom.closeToolsBtn.addEventListener('click', closeTools);
  dom.toolsBackdrop.addEventListener('click', (e) => {
    if (e.target === dom.toolsBackdrop) closeTools();
  });
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => openTools(btn.dataset.tab));
  });
  dom.addTimerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const mins = Number(dom.timerMinsInput.value);
    if (!mins || mins < 1) return;
    addTimer(Math.round(mins * 60), dom.timerLabelInput.value.trim() || `${mins}m Timer`);
    dom.timerLabelInput.value = '';
    showToast(`${mins} minute timer start!`);
  });
  dom.addNoteForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = dom.noteTextInput.value.trim();
    if (!text) return;
    addNote(text);
    dom.noteTextInput.value = '';
    showToast('Note save ho gaya!');
  });

  // Visibility changes (keep wake lock / wake-word cleanly synced)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncWakeLock();
      if (settings.wakeWord && !voice.isSpeaking && !voice.manualCommandActive) {
        voice.setWakeMode(true);
      }
    }
  });

  // PWA Install prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    dom.installBanner.classList.remove('hidden');
  });
  dom.installAppBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    dom.installBanner.classList.add('hidden');
    if (outcome === 'accepted') showToast('JARVIS install ho raha hai!');
  });
  dom.dismissInstallBtn.addEventListener('click', () => {
    dom.installBanner.classList.add('hidden');
  });
}

// Service Worker Registration
function registerSW() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // ignore on unsupported local origins
    });
  }
}

// Boot
function init() {
  updateClock();
  setInterval(updateClock, 15000);
  setInterval(tickTimers, 1000);
  initBattery();

  voice.setLang(settings.lang);
  updateModeBadge();
  updateSfxIcons();
  updateWakeIndicator();
  renderTimers();
  renderNotes();
  bindEvents();
  startVisualizer();
  registerSW();

  // Auto-detect Vercel serverless GEMINI_API_KEY so zero setup is required on mobile
  checkServerAi().then((state) => {
    if (state.configured) {
      updateModeBadge();
      if (dom.serverAiBanner) {
        dom.serverAiBanner.classList.remove('hidden');
      }
      if (!messages.length && dom.chatFeed.children.length === 1) {
        dom.chatFeed.innerHTML = '';
        pushMessage(
          'jarvis',
          `Assalam o Alaikum ${settings.userName || 'Sir'}! Main J.A.R.V.I.S. online hoon (${state.model} connected).\nMic button ya Arc Reactor tap karke kuch bhi poochein ya command dein!`,
          null,
          true
        );
      }
    }
  });

  if (messages.length > 0) {
    renderAllMessages();
  } else {
    pushMessage(
      'jarvis',
      `Assalam o Alaikum ${settings.userName || 'Sir'}! Main J.A.R.V.I.S. online hoon.\nMic button ya Arc Reactor tap karke bolein — maslan "Time kya hai", "Weather in Lahore", "5 minute ka timer lagao", ya Settings (⚙) me Gemini API key add karke full AI enable karein.`,
      null,
      true
    );
  }

  // Deep-link support: ?autolisten=1 (used by App Shortcuts, Siri Shortcuts, Google Assistant / MacroDroid)
  const params = new URLSearchParams(location.search);
  if (params.get('autolisten') === '1') {
    setAppState('idle', 'TAP TO SPEAK', 'Quick launch ready — orb tap karein');
    setTimeout(() => {
      // Auto-start works directly on Android WebView/trusted launches; falls back cleanly if browser requires a tap
      voice.startCommandListening();
    }, 350);
  }

  if (settings.wakeWord) {
    setTimeout(() => {
      voice.setWakeMode(true);
      syncWakeLock();
    }, 600);
  }
}

init();
