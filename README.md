# J.A.R.V.I.S. Mobile (PWA + Real Android Always-On Wake-Word APK)

Ek complete **bilingual (Roman Urdu / Hindi + English)** J.A.R.V.I.S. voice assistant repository:
1. **Mobile Web App / PWA** (Android & iPhone browser + Home Screen install, auto-deploys to **GitHub Pages**).
2. **Real Native Android App (`android/`)** with **Foreground Service (`microphone`) + Picovoice Porcupine (`JARVIS` built-in keyword)** taake **phone ki screen band (locked) hone par bhi `"Jarvis"` bolne se screen on ho aur assistant listen kare!** (Auto-builds `.apk` via **GitHub Actions**).

---

## Features
- **Arc Reactor HUD** — Live reactive audio visualizer (`Idle`, `Listening`, `Thinking`, `Speaking`).
- **Roman Urdu / Hindi + English Voice & TTS** (`ur-PK`, `hi-IN`, `en-US`, `en-GB`, `en-IN`).
- **Free Offline / Built-In Smart Commands:**
  - Time, Date, Battery status
  - Live Weather (Open-Meteo API — location ya city naam se)
  - Safe Calculator (`250 * 14`, `1500 ka 15 percent`, `100 jama 45`)
  - Countdown Timers + Notifications (`5 minute ka timer lagao`)
  - Persistent Notes (`note save karo doodh lana hai`, `mere notes dikhao`)
  - App Shortcuts: YouTube, Google Search, Maps, WhatsApp, Call (`call 0300...`)
  - Jokes, Quotes, Coin Flip, Dice Roll
- **Optional Full AI Brain (Settings ⚙)** — Apni **Google Gemini API** ya **OpenAI / Groq / OpenRouter** API key lagayein (key sirf phone ke `localStorage` me rehti hai).

---

## 1) Live Web App / PWA (Vercel ya GitHub Pages)
- **GitHub Pages (Already Live):** `https://watchandperfume123.github.io/jarvis/`
- **Vercel Deploy (Zero-Setup Full Gemini AI):**
  1. [vercel.com/new](https://vercel.com/new) par repo import karein (**Framework:** `Other`).
  2. **Settings → Environment Variables** me add karein:
     - `GEMINI_API_KEY` = *(apni free key [aistudio.google.com/apikey](https://aistudio.google.com/apikey) se)*
     - `GEMINI_MODEL` = `gemini-3.5-flash-lite` *(optional — yahi default hai)*
  3. **Redeploy** karein — `/api/chat` proxy auto-activate ho jayega aur har phone par bina Settings me key daale full **Gemini AI** chalega!

- **Android Chrome:** Link khol kar Menu (⋮) → **Install app / Add to Home screen**
- **iPhone Safari:** Share (□↑) → **Add to Home Screen**
- **iPhone Lock-Screen Voice Tip:** Shortcuts app me `Open URL` → `https://watchandperfume123.github.io/jarvis/?autolisten=1` bana kar naam `"Jarvis"` rakhein → *"Hey Siri, Jarvis"*!

---

## 2) Real Screen-Off Always-On `"Jarvis"` Android APK
Repo push hone ke baad **GitHub → Actions → Build Android APK** workflow automatically **`app-debug.apk`** build karega:
1. Actions tab se latest run khol kar **`jarvis-mobile-apk`** artifact download & unzip karein.
2. Phone me `app-debug.apk` install karein.
3. App khol kar **Settings (⚙) → Configure Screen-Off Wake Word** par tap karein.
4. [console.picovoice.ai](https://console.picovoice.ai/) se apna **free Picovoice AccessKey** paste karein (repo me koi hardcoded secret nahi hai).
5. **Allow Unrestricted Battery** enable karein aur **Always-On Screen-Off Listening** ON karke **SAVE & APPLY** dabayein.
6. Ab phone ki screen band karke **"Jarvis"** bolein — screen jaag jayegi aur assistant seedha aapka command sunega!

> **Android Studio se locally build karne ke liye:** `android/` folder Android Studio me kholein (JDK 17, Gradle 8.10+, SDK 35). `syncWebAssets` task automatically root PWA files ko APK ke andar copy kar deta hai.
