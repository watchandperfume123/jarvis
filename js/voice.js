// Mobile-hardened, High-Clarity Voice Engine
// (SpeechRecognition + Wake-Word + Scored Neural TTS + Sentence Chunking + Noise-Suppressed Mic)

const SpeechRecognitionClass = window.SpeechRecognition || window.webkitSpeechRecognition || null;

export function isSpeechRecognitionSupported() {
  return Boolean(SpeechRecognitionClass);
}

export function isSpeechSynthesisSupported() {
  return 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';
}

function detectScript(text) {
  if (/[\u0600-\u06FF]/.test(text)) return 'ur'; // Urdu / Arabic script
  if (/[\u0900-\u097F]/.test(text)) return 'hi'; // Devanagari / Hindi script
  return 'latin'; // English & Roman Urdu / Hinglish
}

export function cleanTextForSpeech(raw) {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' code snippet ')
    .replace(/https?:\/\/\S+/g, ' link ')
    // Make abbreviations & symbols sound natural instead of spelled out
    .replace(/\bJ\.A\.R\.V\.I\.S\.?/gi, 'Jarvis')
    .replace(/\be\.g\.\s*/gi, 'for example, ')
    .replace(/\bi\.e\.\s*/gi, 'that is, ')
    .replace(/°\s*C\b/gi, ' degrees Celsius')
    .replace(/°\s*F\b/gi, ' degrees Fahrenheit')
    .replace(/\bkm\/h\b/gi, ' kilometers per hour')
    .replace(/(\d)\s*%/g, '$1 percent')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s*=\s*/g, ' equals ')
    .replace(/\b(\d+)\s*\+\s*(\d+)\b/g, '$1 plus $2')
    .replace(/\b(\d+)\s*\*\s*(\d+)\b/g, '$1 times $2')
    .replace(/\b(\d+)\s*\/\s*(\d+)\b/g, '$1 divided by $2')
    // Replace markdown, bullets, and visual separators with soft pauses
    .replace(/[*_`~#>\[\]]/g, '')
    .replace(/[•|—–]/g, ', ')
    .replace(/\n+/g, '. ')
    // Strip emojis so TTS never reads emoji names awkwardly
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    // Tidy repeated punctuation & spacing
    .replace(/\s*([.,!?])\s*/g, '$1 ')
    .replace(/([.,!?]){2,}/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitIntoSpeechChunks(text, maxLen = 170) {
  const parts = text.match(/[^.!?]+[.!?]*/g) || [text];
  const chunks = [];
  let current = '';

  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) continue;
    if ((current + ' ' + part).trim().length <= maxLen) {
      current = (current + ' ' + part).trim();
    } else {
      if (current) chunks.push(current);
      if (part.length <= maxLen) {
        current = part;
      } else {
        // Break extra-long sentence softly at commas/spaces
        const words = part.split(/\s+/);
        let buf = '';
        for (const w of words) {
          if ((buf + ' ' + w).trim().length <= maxLen) {
            buf = (buf + ' ' + w).trim();
          } else {
            if (buf) chunks.push(buf);
            buf = w;
          }
        }
        current = buf;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function scoreVoiceQuality(voice, script = 'latin', langHint = 'ur-PK') {
  const name = (voice?.name || '').toLowerCase();
  const lang = (voice?.lang || '').toLowerCase();
  let score = 0;

  // Strong preference for crisp Neural / Natural / Enhanced / Google voices
  if (/natural|neural|online|premium|enhanced|studio|wavenet/.test(name)) score += 60;
  else if (/google/.test(name)) score += 45;
  else if (/siri|samantha|daniel|rishi|veena|moira|karen|arthur|oliver|ava|allison|serena/.test(name)) score += 32;

  // Penalize robotic / low-quality legacy voices
  if (/espeak|compact|pico|flite|robot|zarvox|whisper|bells/.test(name)) score -= 50;

  // Prefer male JARVIS-like voices slightly when quality is comparable
  if (/rishi|daniel|arthur|oliver|brian|ryan|george|prabhat|madhur|guy|andrew|christopher|male/.test(name)) {
    score += 8;
  }

  // Script-aware language matching:
  // Roman Urdu / English uses Latin letters, so en-IN / en-GB / en-US sound MUCH clearer than ur-PK voices!
  if (script === 'ur') {
    if (lang.startsWith('ur')) score += 80;
    else if (lang.startsWith('hi')) score += 45;
  } else if (script === 'hi') {
    if (lang.startsWith('hi')) score += 80;
    else if (lang.startsWith('en-in')) score += 45;
  } else {
    // Latin (English & Roman Urdu)
    if (lang === 'en-in') score += 52; // Clearest pronunciation for Roman Urdu + English mix!
    else if (lang === 'en-gb') score += 48; // Classic crisp JARVIS accent
    else if (lang === 'en-us') score += 44;
    else if (lang.startsWith('en')) score += 35;
    else if (lang === (langHint || '').toLowerCase()) score += 18;
    else if (lang.startsWith('hi')) score += 15;
    else if (lang.startsWith('ur')) score -= 10;
  }

  // Online voices on Chrome/Edge usually sound far cleaner than tiny local fallback voices
  if (voice?.localService === false) score += 12;

  return score;
}

export function sortVoicesByClarity(voices, langHint = 'ur-PK') {
  return [...(voices || [])].sort(
    (a, b) => scoreVoiceQuality(b, 'latin', langHint) - scoreVoiceQuality(a, 'latin', langHint)
  );
}

export class VoiceEngine {
  constructor(callbacks = {}) {
    this.cb = callbacks; // onInterim, onFinal, onWake, onStart, onEnd, onError, onSpeakStart, onSpeakEnd
    this.recognition = null;
    this.isListening = false;
    this.isSpeaking = false;
    this.wakeMode = false;
    this.manualCommandActive = false;
    this.lang = 'ur-PK';
    this.restartTimer = null;
    this.speakQueueToken = 0;
    this.speakStartTimer = null;

    // Optional mic level analyser for Arc Reactor visual pulse
    this.micStream = null;
    this.micCtx = null;
    this.analyser = null;
    this.freqData = null;

    this.voices = [];
    if (isSpeechSynthesisSupported()) {
      this.refreshVoices();
      window.speechSynthesis.addEventListener('voiceschanged', () => this.refreshVoices());
    }
  }

  refreshVoices() {
    if (!isSpeechSynthesisSupported()) return [];
    this.voices = window.speechSynthesis.getVoices() || [];
    if (this.cb.onVoicesChanged) this.cb.onVoicesChanged(this.voices);
    return this.voices;
  }

  setLang(lang) {
    this.lang = lang || 'ur-PK';
  }

  setWakeMode(enabled) {
    this.wakeMode = Boolean(enabled);
    clearTimeout(this.restartTimer);
    if (!isSpeechRecognitionSupported()) return;

    if (this.wakeMode) {
      if (!this.isListening && !this.isSpeaking) {
        this._startRecognition({ continuousWake: true });
      }
    } else if (!this.manualCommandActive && this.isListening) {
      this.stopListening();
    }
  }

  startCommandListening() {
    if (!isSpeechRecognitionSupported()) {
      this.cb.onError?.('Is browser me Voice Input available nahi hai. Android Chrome ya iPhone Safari use karein.');
      return false;
    }
    this.stopSpeaking();
    clearTimeout(this.restartTimer);
    this.manualCommandActive = true;
    this._startMicMeter();
    this._startRecognition({ continuousWake: false });
    return true;
  }

  stopListening() {
    clearTimeout(this.restartTimer);
    this.manualCommandActive = false;
    this._stopMicMeter();
    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {
        // ignore
      }
      this.recognition = null;
    }
    this.isListening = false;
    this.cb.onEnd?.();
  }

  _startRecognition({ continuousWake }) {
    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {
        // ignore
      }
      this.recognition = null;
    }

    const rec = new SpeechRecognitionClass();
    rec.lang = this.lang;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.continuous = false; // More reliable across Android Chrome & iOS Safari

    let gotFinal = false;
    let lastInterim = '';

    rec.onstart = () => {
      this.isListening = true;
      if (!continuousWake) {
        this.cb.onStart?.();
      }
    };

    rec.onresult = (event) => {
      let interim = '';
      let finalText = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalText += transcript;
        } else {
          interim += transcript;
        }
      }

      if (continuousWake) {
        const combined = (finalText || interim).toLowerCase().trim();
        const wakeMatch = combined.match(/\b(?:hey|hi|ok|okay|suno|oye)?\s*jarvis\b[,.!?\s]*(.*)/i);
        if (wakeMatch) {
          const trailingCmd = (wakeMatch[1] || '').trim();
          gotFinal = true;
          try {
            rec.abort();
          } catch {
            // ignore
          }
          if (trailingCmd.length >= 2) {
            this.cb.onWake?.(trailingCmd);
          } else {
            this.cb.onWake?.('');
          }
        }
        return;
      }

      if (interim) {
        lastInterim = interim.trim();
        this.cb.onInterim?.(lastInterim);
      }
      if (finalText.trim()) {
        gotFinal = true;
        this.manualCommandActive = false;
        this._stopMicMeter();
        this.cb.onFinal?.(finalText.trim());
      }
    };

    rec.onerror = (event) => {
      const code = event?.error || '';
      if (continuousWake && (code === 'no-speech' || code === 'aborted')) {
        return; // silently retry wake listening
      }
      if (code === 'no-speech') {
        if (!continuousWake) this.cb.onError?.('Kuch sunai nahi diya — dubara tap karke bolein.');
      } else if (code === 'not-allowed' || code === 'service-not-allowed') {
        this.wakeMode = false;
        this.manualCommandActive = false;
        this.cb.onError?.('Mic permission blocked hai. Browser address bar / Settings me Microphone Allow karein.');
      } else if (code !== 'aborted') {
        this.cb.onError?.(`Voice error (${code || 'unknown'}). Dubara try karein.`);
      }
    };

    rec.onend = () => {
      this.recognition = null;
      this.isListening = false;

      if (!continuousWake) {
        this._stopMicMeter();
        // If browser ended abruptly with good interim text, accept it
        if (!gotFinal && lastInterim && this.manualCommandActive) {
          this.manualCommandActive = false;
          this.cb.onFinal?.(lastInterim);
        } else {
          this.manualCommandActive = false;
          this.cb.onEnd?.();
        }
      }

      // Resume wake-word listener if enabled and not speaking/hidden
      if (this.wakeMode && !this.isSpeaking && !this.manualCommandActive && document.visibilityState === 'visible') {
        clearTimeout(this.restartTimer);
        this.restartTimer = setTimeout(() => {
          if (this.wakeMode && !this.isSpeaking && !this.manualCommandActive && !this.isListening) {
            this._startRecognition({ continuousWake: true });
          }
        }, 500);
      }
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch {
      this.isListening = false;
      this.manualCommandActive = false;
      this._stopMicMeter();
      if (!continuousWake) this.cb.onEnd?.();
    }
  }

  _pickBestVoice(preferredURI, langHint, text = '') {
    if (!this.voices.length) this.refreshVoices();
    if (preferredURI) {
      const exact = this.voices.find((v) => v.voiceURI === preferredURI);
      if (exact) return exact;
    }

    if (!this.voices.length) return null;
    const script = detectScript(text);

    let best = null;
    let bestScore = -Infinity;
    for (const v of this.voices) {
      const s = scoreVoiceQuality(v, script, langHint);
      if (s > bestScore) {
        bestScore = s;
        best = v;
      }
    }
    return best;
  }

  speak(rawText, options = {}) {
    if (!isSpeechSynthesisSupported()) {
      this.cb.onSpeakEnd?.();
      return;
    }

    const clean = cleanTextForSpeech(rawText);
    if (!clean) {
      this.cb.onSpeakEnd?.();
      return;
    }

    // Pause recognition while JARVIS speaks so it doesn't hear itself
    if (this.isListening && !this.manualCommandActive) {
      this.stopListening();
    }

    clearTimeout(this.speakStartTimer);
    const token = ++this.speakQueueToken;
    const chunks = splitIntoSpeechChunks(clean);
    const chosen = this._pickBestVoice(options.voiceURI, options.lang, clean);
    const rate = Math.min(1.4, Math.max(0.7, Number(options.rate) || 0.98));
    // Keep pitch natural (1.0 default) so mobile neural voices stay crisp and undistorted
    const pitch = Math.min(1.3, Math.max(0.75, Number(options.pitch) || 1.0));

    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }

    const finishAll = () => {
      if (token !== this.speakQueueToken) return;
      this.isSpeaking = false;
      this.cb.onSpeakEnd?.();
      if (this.wakeMode && !this.manualCommandActive && document.visibilityState === 'visible') {
        clearTimeout(this.restartTimer);
        this.restartTimer = setTimeout(() => {
          if (this.wakeMode && !this.isSpeaking && !this.manualCommandActive && !this.isListening) {
            this._startRecognition({ continuousWake: true });
          }
        }, 550);
      }
    };

    const speakChunkAt = (idx) => {
      if (token !== this.speakQueueToken) return;
      if (idx >= chunks.length) {
        finishAll();
        return;
      }

      const utter = new SpeechSynthesisUtterance(chunks[idx]);
      if (chosen) {
        utter.voice = chosen;
        utter.lang = chosen.lang;
      } else {
        utter.lang = detectScript(clean) === 'ur' ? 'ur-PK' : 'en-IN';
      }
      utter.rate = rate;
      utter.pitch = pitch;
      utter.volume = 1.0;

      utter.onstart = () => {
        if (token !== this.speakQueueToken) return;
        if (!this.isSpeaking) {
          this.isSpeaking = true;
          this.cb.onSpeakStart?.();
        }
      };

      utter.onend = () => {
        if (token !== this.speakQueueToken) return;
        if (idx + 1 < chunks.length) {
          setTimeout(() => speakChunkAt(idx + 1), 70);
        } else {
          finishAll();
        }
      };

      utter.onerror = () => {
        if (token !== this.speakQueueToken) return;
        finishAll();
      };

      try {
        window.speechSynthesis.speak(utter);
      } catch {
        finishAll();
      }
    };

    // Short 60ms delay after cancel() avoids clipped first syllable on Android Chrome & iOS Safari
    this.speakStartTimer = setTimeout(() => speakChunkAt(0), 60);
  }

  stopSpeaking() {
    clearTimeout(this.speakStartTimer);
    this.speakQueueToken++;
    if (isSpeechSynthesisSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    if (this.isSpeaking) {
      this.isSpeaking = false;
      this.cb.onSpeakEnd?.();
    }
  }

  async _startMicMeter() {
    if (!navigator.mediaDevices?.getUserMedia || this.micStream) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.micStream = stream;
      this.micCtx = new AudioContextClass();
      const source = this.micCtx.createMediaStreamSource(stream);
      this.analyser = this.micCtx.createAnalyser();
      this.analyser.fftSize = 64;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      source.connect(this.analyser);
    } catch {
      // Optional visual feature — SpeechRecognition still works without it
    }
  }

  _stopMicMeter() {
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.micCtx) {
      this.micCtx.close().catch(() => {});
      this.micCtx = null;
    }
    this.analyser = null;
    this.freqData = null;
  }

  getAudioLevel() {
    if (!this.analyser || !this.freqData) return 0;
    this.analyser.getByteFrequencyData(this.freqData);
    let sum = 0;
    for (let i = 0; i < this.freqData.length; i++) sum += this.freqData[i];
    return sum / (this.freqData.length * 255);
  }
}
