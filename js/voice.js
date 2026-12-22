// Mobile-hardened Voice Engine (SpeechRecognition + Wake-Word + TTS + Audio Level Meter)

const SpeechRecognitionClass = window.SpeechRecognition || window.webkitSpeechRecognition || null;

export function isSpeechRecognitionSupported() {
  return Boolean(SpeechRecognitionClass);
}

export function isSpeechSynthesisSupported() {
  return 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';
}

export function cleanTextForSpeech(raw) {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' code snippet ')
    .replace(/[*_`~#>\[\]]/g, '')
    .replace(/https?:\/\/\S+/g, ' link ')
    // Strip common emojis so TTS doesn't read emoji names awkwardly
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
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

  _pickBestVoice(preferredURI, langHint) {
    if (!this.voices.length) this.refreshVoices();
    if (preferredURI) {
      const exact = this.voices.find((v) => v.voiceURI === preferredURI);
      if (exact) return exact;
    }

    const lowerLang = (langHint || 'en-GB').toLowerCase();
    const langPrefix = lowerLang.split('-')[0];

    // Prefer exact match, then Urdu/Hindi/Indian English, then UK male/JARVIS-like English
    return (
      this.voices.find((v) => v.lang.toLowerCase() === lowerLang) ||
      this.voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix)) ||
      this.voices.find((v) => /en-gb|en-in/i.test(v.lang)) ||
      this.voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
      this.voices[0] ||
      null
    );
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

    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    const chosen = this._pickBestVoice(options.voiceURI, options.lang);
    if (chosen) {
      utter.voice = chosen;
      utter.lang = chosen.lang;
    } else {
      utter.lang = options.lang || 'en-GB';
    }
    utter.rate = Math.min(1.5, Math.max(0.6, Number(options.rate) || 1.0));
    utter.pitch = Math.min(1.5, Math.max(0.5, Number(options.pitch) || 0.95));

    utter.onstart = () => {
      this.isSpeaking = true;
      this.cb.onSpeakStart?.();
    };
    const finish = () => {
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
    utter.onend = finish;
    utter.onerror = finish;

    try {
      window.speechSynthesis.speak(utter);
    } catch {
      finish();
    }
  }

  stopSpeaking() {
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
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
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
