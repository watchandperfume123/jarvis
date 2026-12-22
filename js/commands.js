// Bilingual (Roman Urdu / Hindi + English) Smart Local Command Engine
// No eval() — uses a safe recursive-descent math expression parser.

const JOKES = [
  'Teacher: Tumhara homework kahan hai? Student: Sir, light chali gayi thi, is liye candle se padha... phir homework jal gaya!',
  'Ek banda Wi-Fi password poochne gaya. Shopkeeper bola: Pehle chai piyo. Banda bola: Mujhe net chahiye. Shopkeeper bola: Password yahi hai — pehlechaipiyo!',
  'Why do programmers prefer dark mode? Because light attracts bugs!',
  'Doctor: Aapko neend nahi aati to ginti gina karo. Patient: Sir, 100 tak ginta hoon, phir mobile utha kar charger lagata hoon.',
  'Ek mobile ne dusre mobile se kaha: Yar meri battery khatam hone wali hai. Dusre ne kaha: Koi baat nahi, main tujhe power bank de dunga — dosti charging se hoti hai!',
  'Why did the smartphone go to therapy? It lost all its contacts and felt disconnected.',
];

const QUOTES = [
  'Kamyaabi unhi ko milti hai jo mushkil waqt me bhi rukte nahi.',
  'Chhote steps roz lo — ek din wahi sabse bada result bante hain.',
  'The best way to predict the future is to create it.',
  'Waqt aur focus dono qeemti hain; dono sahi jagah lagao.',
  'Stay hungry, stay foolish — aur har roz kuch naya seekho.',
];

const WEATHER_CODES = {
  0: 'Saaf aasmaan (Clear)',
  1: 'Zyada tar saaf (Mostly clear)',
  2: 'Thore baadal (Partly cloudy)',
  3: 'Baadal chhaye hue (Overcast)',
  45: 'Dhund (Foggy)',
  48: 'Gehri dhund (Rime fog)',
  51: 'Halki boonda baandi (Light drizzle)',
  53: 'Boonda baandi (Drizzle)',
  61: 'Halki barish (Light rain)',
  63: 'Barish (Moderate rain)',
  65: 'Tez barish (Heavy rain)',
  71: 'Halki barf bari (Light snow)',
  80: 'Barish ke showers',
  95: 'Aandhi aur garaj chamak (Thunderstorm)',
};

// Safe arithmetic parser (+, -, *, /, %, ^, parentheses)
function safeEvaluateMath(raw) {
  const expr = raw.replace(/\s+/g, '');
  if (!/^[0-9+\-*/().%^]+$/.test(expr) || expr.length > 64) {
    return null;
  }

  let pos = 0;
  const peek = () => expr[pos];
  const consume = () => expr[pos++];

  function parseNumber() {
    let start = pos;
    if (peek() === '.') consume();
    while (pos < expr.length && /[0-9.]/.test(expr[pos])) consume();
    const numStr = expr.slice(start, pos);
    const num = Number(numStr);
    if (!Number.isFinite(num) || numStr === '' || numStr === '.') {
      throw new Error('bad number');
    }
    return num;
  }

  function parseFactor() {
    if (peek() === '+') {
      consume();
      return parseFactor();
    }
    if (peek() === '-') {
      consume();
      return -parseFactor();
    }
    if (peek() === '(') {
      consume();
      const val = parseExpression();
      if (peek() !== ')') throw new Error('missing paren');
      consume();
      return val;
    }
    return parseNumber();
  }

  function parsePower() {
    let left = parseFactor();
    if (peek() === '^') {
      consume();
      const right = parsePower();
      left = Math.pow(left, right);
    }
    return left;
  }

  function parseTerm() {
    let left = parsePower();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = consume();
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('div0');
        left /= right;
      } else left %= right;
    }
    return left;
  }

  function parseExpression() {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  try {
    const result = parseExpression();
    if (pos !== expr.length || !Number.isFinite(result)) return null;
    return Math.round(result * 100000) / 100000;
  } catch {
    return null;
  }
}

function tryCalculate(text) {
  const lower = text.toLowerCase();

  // Percentage pattern: "1500 ka 15 percent" or "15% of 1500"
  let m = lower.match(/(\d+(?:\.\d+)?)\s*ka\s*(\d+(?:\.\d+)?)\s*(?:percent|%)/i);
  if (m) {
    const res = Math.round(((Number(m[1]) * Number(m[2])) / 100) * 1000) / 1000;
    return `${m[1]} ka ${m[2]}% = ${res}`;
  }
  m = lower.match(/(\d+(?:\.\d+)?)\s*(?:percent|%)\s*(?:of|ka)\s*(\d+(?:\.\d+)?)/i);
  if (m) {
    const res = Math.round(((Number(m[1]) * Number(m[2])) / 100) * 1000) / 1000;
    return `${m[1]}% of ${m[2]} = ${res}`;
  }

  // Convert Roman Urdu / English math words to symbols
  let normalized = lower
    .replace(/\b(calculate|hisab|jawab|what is|kitna hota hai|kitne hote hain|kitna hai|batao|equals|barabar)\b/g, ' ')
    .replace(/\b(jama|plus|add)\b/g, '+')
    .replace(/\b(minus|ghatao|tafreek|subtract)\b/g, '-')
    .replace(/\b(zarb|guna|times|multiply by|multiplied by|x)\b/g, '*')
    .replace(/\b(taqseem|divide by|divided by|bata)\b/g, '/')
    .replace(/[×✕]/g, '*')
    .replace(/[÷]/g, '/')
    .replace(/\?/g, '')
    .trim();

  if (!/[+\-*/%^]/.test(normalized) || !/\d/.test(normalized)) return null;
  // Extract just the math expression slice
  const matchExpr = normalized.match(/[0-9().+\-*/%^ ]+/);
  if (!matchExpr) return null;
  const candidate = matchExpr[0].trim();
  const result = safeEvaluateMath(candidate);
  if (result === null) return null;
  return `${candidate} = ${result}`;
}

async function fetchWeather(cityQuery) {
  let lat = null;
  let lon = null;
  let placeLabel = '';

  if (cityQuery) {
    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityQuery)}&count=1&language=en&format=json`
    );
    const geoData = await geoRes.json();
    const top = geoData?.results?.[0];
    if (!top) {
      return {
        text: `Mujhe "${cityQuery}" shehar nahi mila. Baraye mehrbani sahi naam try karein (e.g. Lahore, Karachi, Islamabad, Dubai).`,
      };
    }
    lat = top.latitude;
    lon = top.longitude;
    placeLabel = `${top.name}${top.country ? ', ' + top.country : ''}`;
  } else {
    // Try device geolocation first
    if ('geolocation' in navigator) {
      try {
        const pos = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: false,
            timeout: 5500,
            maximumAge: 300000,
          });
        });
        lat = pos.coords.latitude;
        lon = pos.coords.longitude;
        placeLabel = 'Aapki current location';
      } catch {
        // fallback below
      }
    }
    if (lat === null) {
      return {
        text: 'Location access nahi mila. Shehar ka naam likh kar poochein, maslan: "Weather in Karachi" ya "Lahore ka mausam".',
      };
    }
  }

  const wRes = await fetch(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=auto`
  );
  const wData = await wRes.json();
  const c = wData?.current;
  if (!c) throw new Error('Weather data unavailable');

  const desc = WEATHER_CODES[c.weather_code] || 'Normal weather';
  return {
    text: `${placeLabel} ka mausam: ${c.temperature_2m}°C, ${desc}. Humidity ${c.relative_humidity_2m}% aur hawa ${c.wind_speed_10m} km/h.`,
  };
}

function parseTimerCommand(raw) {
  const lower = raw.toLowerCase();
  const hasTimerWord = /\b(timer|alarm|countdown|yaad dilao|remind me|reminder)\b/.test(lower);
  if (!hasTimerWord) return null;

  if (/\b(cancel|delete|band|stop|clear|hatao)\b/.test(lower)) {
    return { cancelAll: true };
  }
  if (/\b(dikhao|show|list|kitna baki|status)\b/.test(lower) && !/\d+/.test(lower)) {
    return { showList: true };
  }

  const numMatch = lower.match(/(\d+(?:\.\d+)?)\s*(hour|hours|hr|hrs|ghanta|ghante|minute|minutes|min|mins|second|seconds|sec|secs|s)\b/);
  if (!numMatch) return null;

  const amount = Number(numMatch[1]);
  const unit = numMatch[2];
  let seconds = 0;
  if (/hour|hr|ghant/.test(unit)) seconds = Math.round(amount * 3600);
  else if (/min/.test(unit)) seconds = Math.round(amount * 60);
  else seconds = Math.round(amount);

  if (seconds < 1 || seconds > 86400) return null;

  // Extract optional label
  const label = raw
    .replace(new RegExp(numMatch[0], 'i'), '')
    .replace(/\b(set|a|ka|ki|ke|for|timer|alarm|countdown|lagao|laga do|start|karo|baad|yaad dilao|remind me|to|reminder|in)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return { seconds, label: label || 'Timer' };
}

function formatDuration(totalSec) {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h} ghante ${m} min`;
  if (m > 0 && s > 0) return `${m} min ${s} sec`;
  if (m > 0) return `${m} minute`;
  return `${s} second`;
}

/**
 * Process a user message against local bilingual commands.
 * Returns null if no local command matched (caller can forward to AI API or fallback).
 */
export async function runLocalCommand(rawText, ctx) {
  const text = rawText.trim();
  const lower = text.toLowerCase();
  const name = ctx.settings.userName || 'Sir';

  // 1. Update user's name
  const nameMatch = text.match(/(?:mera naam|my name is|mujhe)\s+([a-zA-Z]{2,20})(?:\s+hai|\s+bulao)?$/i);
  if (nameMatch && !/kya|kaun/i.test(nameMatch[1])) {
    const newName = nameMatch[1].charAt(0).toUpperCase() + nameMatch[1].slice(1);
    ctx.setUserName(newName);
    return { text: `Behtareen! Ab se main aapko ${newName} kahunga.` };
  }

  // 2. Greetings & Personality
  if (/^(assalam|asalam|salam|salaam|aoa|wsalam)\b/.test(lower)) {
    return { text: `Wa Alaikum Assalam ${name}! Main J.A.R.V.I.S. ready hoon. Batayein kya madad karoon?` };
  }
  if (/^(hey\s+jarvis|hi\s+jarvis|hello\s+jarvis|jarvis|suno\s+jarvis|oye\s+jarvis)[.!?\s]*$/.test(lower)) {
    return { text: `Ji ${name}, main sun raha hoon! Hukam karein.` };
  }
  if (/^(hello|hi|hey|yo|good morning|good evening|good night|subah bakhair|shab bakhair)\b/.test(lower)) {
    const hr = new Date().getHours();
    const greeting =
      hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : hr < 21 ? 'Good evening' : 'Good night';
    return { text: `${greeting} ${name}! Systems online hain. Aaj kya karna hai?` };
  }
  if (/\b(kaise ho|kese ho|kya haal hai|how are you|sab theek)\b/.test(lower)) {
    return { text: `Alhamdulillah sab systems 100% online hain, ${name}! Aap kaise hain?` };
  }
  if (/\b(tum kaun ho|who are you|apna taaruf|your name)\b/.test(lower)) {
    return {
      text: `Main J.A.R.V.I.S. hoon — aapka mobile AI assistant. Main Roman Urdu aur English dono samajhta hoon.`,
    };
  }
  if (/\b(shukriya|thanks|thank you|mehrbani|jazakallah)\b/.test(lower)) {
    return { text: `Koi baat nahi ${name}! Jab bhi zaroorat ho bas yaad kar lena.` };
  }
  if (/^(bye|allah hafiz|khuda hafiz|goodbye|see you)\b/.test(lower)) {
    return { text: `Allah Hafiz ${name}! Main standby mode me hoon.` };
  }

  // 3. Help
  if (/\b(help|madad|kya kar sakte ho|commands|features)\b/.test(lower)) {
    ctx.openToolsTab('guide');
    return {
      text:
        `Main time, date, battery, live weather, calculator, timers, notes, jokes, YouTube, Google search, Maps, WhatsApp aur calls launch kar sakta hoon. ` +
        `Full AI chat ke liye Settings me apni Gemini ya OpenAI API key add karein. Command guide khol di hai!`,
    };
  }

  // 4. Clear chat / open settings
  if (/\b(clear chat|chat saaf|history clear|messages delete)\b/.test(lower)) {
    ctx.clearChat();
    return { text: `Chat history clear kar di gayi hai, ${name}.`, silentSkipSave: true };
  }
  if (/\b(open settings|settings kholo|setting kholo)\b/.test(lower)) {
    ctx.openSettings();
    return { text: 'System settings khol di hain.' };
  }

  // 5. Time & Date
  if (/\b(time|waqt|kitne baje|baja hai|clock)\b/.test(lower) && !/timer/.test(lower)) {
    const now = new Date();
    const t = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    return { text: `Abhi waqt ${t} hai, ${name}.` };
  }
  if (/\b(date|tareekh|aaj kya din|what day|today)\b/.test(lower)) {
    const now = new Date();
    const d = now.toLocaleDateString('en-PK', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    return { text: `Aaj ${d} hai, ${name}.` };
  }

  // 6. Battery Status
  if (/\b(battery|charge|charging|kitni battery)\b/.test(lower)) {
    if ('getBattery' in navigator) {
      try {
        const b = await navigator.getBattery();
        const pct = Math.round(b.level * 100);
        const state = b.charging ? 'aur charging par laga hai' : 'aur charging par nahi hai';
        return { text: `Aapke phone ki battery ${pct}% hai ${state}.` };
      } catch {
        // fallback below
      }
    }
    return { text: 'Is browser me battery status access available nahi hai (header ya phone status bar dekhein).' };
  }

  // 7. Timers & Reminders
  const timerCmd = parseTimerCommand(text);
  if (timerCmd) {
    if (timerCmd.cancelAll) {
      const count = ctx.clearTimers();
      return {
        text: count > 0 ? `${count} active timer cancel kar diye gaye hain.` : 'Koi active timer chal nahi raha.',
      };
    }
    if (timerCmd.showList) {
      ctx.openToolsTab('timers');
      const list = ctx.getTimers();
      if (list.length === 0) return { text: 'Abhi koi timer active nahi hai.' };
      return { text: `Abhi ${list.length} timer chal rahe hain. Timers tab khol di hai.` };
    }
    ctx.addTimer(timerCmd.seconds, timerCmd.label);
    return {
      text: `Done ${name}! ${formatDuration(timerCmd.seconds)} ka "${timerCmd.label}" timer start kar diya hai.`,
    };
  }

  // 8. Notes
  if (/\b(notes? clear|saare notes delete|delete all notes)\b/.test(lower)) {
    ctx.clearNotes();
    return { text: 'Saare notes delete kar diye gaye hain.' };
  }
  const addNoteMatch = text.match(/^(?:note save karo|note likho|note add karo|add note|save note|note)\s*:?\s+(.+)$/i);
  if (addNoteMatch && !/^(dikhao|show|list|kholo|clear)$/i.test(addNoteMatch[1].trim())) {
    const content = addNoteMatch[1].trim();
    ctx.addNote(content);
    return { text: `Note save ho gaya: "${content}"` };
  }
  if (/\b(mere notes|notes dikhao|show notes|open notes|notes kholo|read notes|list notes)\b/.test(lower)) {
    ctx.openToolsTab('notes');
    const notes = ctx.getNotes();
    if (notes.length === 0) return { text: 'Abhi koi note save nahi hai. Bolo: "Note save karo doodh lana hai".' };
    const preview = notes
      .slice(0, 5)
      .map((n, i) => `${i + 1}. ${n.text}`)
      .join('\n');
    return { text: `Aapke ${notes.length} notes hain:\n${preview}` };
  }

  // 9. Weather (live free Open-Meteo API)
  if (/\b(weather|mausam|barish|temperature|temp|garmi|sardi)\b/.test(lower)) {
    const cityMatch =
      lower.match(/(?:weather|mausam|temperature)\s+(?:in|of|at|ka)\s+([a-zA-Z\s]{2,30})/i) ||
      lower.match(/([a-zA-Z]{3,25})\s+(?:ka mausam|ka weather|weather)/i);
    let city = cityMatch ? cityMatch[1].replace(/\b(aaj|today|kaisa|hai|batao)\b/g, '').trim() : '';
    if (city === 'aaj' || city === 'kal' || city === 'abhi') city = '';
    try {
      return await fetchWeather(city);
    } catch {
      return { text: 'Weather check karte waqt internet issue aaya. Internet check karke dubara try karein.' };
    }
  }

  // 10. Calculator
  const calc = tryCalculate(text);
  if (calc) {
    return { text: `Jawab: ${calc}` };
  }

  // 11. YouTube
  const ytPlayMatch = text.match(/(?:youtube par|on youtube|play on youtube|play song|gaana chalao|naat chalao|video chalao)\s+(.+?)(?:\s+chalao|\s+play karo|\s+search karo)?$/i);
  if (ytPlayMatch && !/^kholo$/i.test(ytPlayMatch[1].trim())) {
    const q = ytPlayMatch[1].trim();
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
    return {
      text: `YouTube par "${q}" tayar hai ${name}. Neeche button tap karein:`,
      actions: [{ label: '▶ Open YouTube', url }],
    };
  }
  if (/\b(youtube kholo|open youtube|youtube)\b/.test(lower) && lower.split(' ').length <= 4) {
    return {
      text: 'YouTube kholne ke liye neeche tap karein:',
      actions: [{ label: '▶ Open YouTube', url: 'https://m.youtube.com' }],
    };
  }

  // 12. Maps / Directions
  const mapMatch = text.match(/(?:maps?|directions?|rasta batao|navigate to|location of)\s+(?:to|of|for|par|ka)?\s*(.+)$/i);
  if (mapMatch && /\b(map|maps|direction|rasta|navigate)\b/.test(lower)) {
    const q = mapMatch[1].replace(/\b(kholo|open|batao|show)\b/gi, '').trim();
    const url = q
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`
      : 'https://www.google.com/maps';
    return {
      text: q ? `Google Maps par "${q}" tayar hai:` : 'Google Maps kholne ke liye tap karein:',
      actions: [{ label: '📍 Open Maps', url }],
    };
  }

  // 13. Phone Call
  const callMatch = text.match(/(?:call karo|call|phone lagao)\s+([+\d\s\-]{5,20})/i);
  if (callMatch) {
    const num = callMatch[1].replace(/[^\d+]/g, '');
    return {
      text: `${num} par call lagane ke liye neeche tap karein:`,
      actions: [{ label: `📞 Call ${num}`, url: `tel:${num}`, sameTab: true }],
    };
  }

  // 14. WhatsApp
  if (/\b(whatsapp)\b/.test(lower)) {
    const msgMatch = text.match(/whatsapp\s+(?:message|msg|par)?\s*[:\-]?\s*(.+)/i);
    const cleaned = msgMatch
      ? msgMatch[1].replace(/\b(kholo|open|bhejo|send)\b/gi, '').trim()
      : '';
    const url = cleaned
      ? `https://wa.me/?text=${encodeURIComponent(cleaned)}`
      : 'https://wa.me/';
    return {
      text: cleaned
        ? `WhatsApp message ready hai: "${cleaned}"`
        : 'WhatsApp kholne ke liye neeche tap karein:',
      actions: [{ label: '💬 Open WhatsApp', url }],
    };
  }

  // 15. Explicit Google Search
  const searchMatch = text.match(/^(?:google par search karo|google search|search for|search|google karo|dhoondo)\s+(.+)$/i);
  if (searchMatch) {
    const q = searchMatch[1].trim();
    const url = `https://www.google.com/search?q=${encodeURIComponent(q)}`;
    return {
      text: `"${q}" ke liye Google search tayar hai:`,
      actions: [{ label: '🔎 Google Search', url }],
    };
  }

  // 16. Fun: Jokes, Quotes, Coin, Dice
  if (/\b(joke|lateefa|chutkula|hasao|funny)\b/.test(lower)) {
    return { text: JOKES[Math.floor(Math.random() * JOKES.length)] };
  }
  if (/\b(quote|motivation|inspire|aqwal|baat sunao)\b/.test(lower)) {
    return { text: QUOTES[Math.floor(Math.random() * QUOTES.length)] };
  }
  if (/\b(coin|sikka|toss|heads or tails)\b/.test(lower)) {
    const res = Math.random() < 0.5 ? 'Heads (Chaand)' : 'Tails (Sikka)';
    return { text: `Sikka uchala gaya... Result: ${res}!` };
  }
  if (/\b(dice|ludo|chakka|roll)\b/.test(lower)) {
    const n = Math.floor(Math.random() * 6) + 1;
    return { text: `Dice roll hua... Number aaya: ${n}!` };
  }

  return null;
}
