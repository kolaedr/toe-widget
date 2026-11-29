// Variables used by Scriptable.
// These must be at the very top of the script. Do not edit.
// icon-color: deep-blue; icon-glyph: bolt;
//
// TOE Light — віджет графіка погодинних відключень Тернопільобленерго для Scriptable.
// TOE_LIGHT_SCRIPT (маркер для самооновлення — не видаляти)
//
// • Запусти скрипт у Scriptable, щоб вибрати адресу, тему, колір і сповіщення.
// • Адреса й налаштування зберігаються лише на телефоні (Keychain), у коді їх немає.
// • Підтримує малий, середній і великий віджет, а також віджети на екрані блокування.
// • Дані: api-poweron.toe.com.ua (той самий бекенд, що й poweron.toe.com.ua). Неофіційно.
//
// Приклад профілю, який майстер зберігає в Keychain (значення вигадані):
//   { cityId: 1032, cityName: "Тернопіль", streetId: 10001, streetName: "вул. Прикладна",
//     building: "1", group: "1.1", theme: "auto", accent: "blue", notify: 30 }

const VERSION = "__VERSION__";   // підставляється при збірці
const BASE_URL = "__BASE_URL__"; // адреса сайту на GitHub Pages, звідки приходять оновлення

// ---------- загальні налаштування (однакові для всіх) ----------
const APP = {
  api: "https://api-poweron.toe.com.ua/api",
  site: "https://poweron.toe.com.ua",
  refreshMinutes: 15,       // як часто просити iOS оновити віджет
  notifyMinutesBefore: 30,  // за замовчуванням; змінюється в налаштуваннях скрипта
  updateCheckHours: 6,      // як часто перевіряти нову версію скрипта
  storeKey: "toe-light.profile",
};

const THEMES = { auto: "Як у системі", light: "Світла", dark: "Темна" };
const ACCENTS = {
  none:   ["Без кольору", null],
  blue:   ["Синій", "#0A84FF"],
  indigo: ["Індиго", "#5E5CE6"],
  purple: ["Фіолетовий", "#BF5AF2"],
  teal:   ["Бірюзовий", "#40C8E0"],
  green:  ["Зелений", "#30D158"],
  yellow: ["Жовтий", "#FFD60A"],
  orange: ["Помаранчевий", "#FF9F0A"],
  pink:   ["Рожевий", "#FF375F"],
};
const NOTIFY_OPTIONS = [0, 15, 30, 60];

const STATUS = { on: "#30D158", off: "#FF453A", sw: "#FFB340", unknown: "#8E8E93" };

// ---------- профіль ----------
function loadProfile() {
  try {
    if (!Keychain.contains(APP.storeKey)) return null;
    const p = JSON.parse(Keychain.get(APP.storeKey));
    return p && p.cityId && p.streetId && p.building && p.group ? p : null;
  } catch (e) { return null; }
}
function saveProfile(p) { Keychain.set(APP.storeKey, JSON.stringify(p)); }
const notifyOf = p => (typeof p.notify === "number" ? p.notify : APP.notifyMinutesBefore);
const shortCity = p => (p.cityName && p.cityName !== "Тернопіль" ? `${p.cityName}, ` : "");
const labelOf = p => `${shortCity(p)}${p.streetName || "вулиця"}, ${p.building}`;

// ---------- кольори й тема ----------
function hexToRgb(h) {
  const m = /^#?([0-9a-f]{6})$/i.exec(h || "");
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixHex(a, b, k) {
  const x = hexToRgb(a), y = hexToRgb(b);
  if (!x || !y) return a;
  const c = x.map((v, i) => Math.round(v + (y[i] - v) * k));
  return "#" + c.map(v => v.toString(16).padStart(2, "0")).join("").toUpperCase();
}
function accentHex(p) {
  if (ACCENTS[p.accent]) return ACCENTS[p.accent][1];
  return hexToRgb(p.accent) ? p.accent : null;
}
function accentName(p) {
  if (ACCENTS[p.accent]) return ACCENTS[p.accent][0];
  return hexToRgb(p.accent) ? p.accent.toUpperCase() : ACCENTS.none[0];
}
// кольори тексту статусу (таймер): на світлому фоні темніші, щоб читалися
const TXT = {
  light: { on: "#1E8E3E", off: "#D1342A", sw: "#F59E0B" },
  dark:  { on: "#32D74B", off: "#FF6961", sw: "#FFB340" },
};
function isDark(theme) {
  if (theme === "dark") return true;
  if (theme === "light") return false;
  try { return Device.isUsingDarkAppearance(); } catch (e) { return false; }
}
function makePalette(p) {
  const a = accentHex(p);
  const L = {
    bg: a ? mixHex("#FFFFFF", a, 0.12) : "#FFFFFF",
    text: "#000000",
    sub: "#6E6E73",
    head: a ? mixHex(a, "#000000", 0.3) : "#6E6E73",
  };
  const D = {
    bg: a ? mixHex("#1C1C1E", a, 0.2) : "#1C1C1E",
    text: "#FFFFFF",
    sub: "#A1A1A6",
    head: a ? mixHex(a, "#FFFFFF", 0.2) : "#A1A1A6",
  };
  const theme = THEMES[p.theme] ? p.theme : "auto";
  const dyn = (l, d) => theme === "light" ? new Color(l)
    : theme === "dark" ? new Color(d)
    : Color.dynamic(new Color(l), new Color(d));
  const mk = k => dyn(L[k], D[k]);
  return {
    bg: mk("bg"), text: mk("text"), sub: mk("sub"), head: mk("head"),
    tOn: dyn(TXT.light.on, TXT.dark.on), tOff: dyn(TXT.light.off, TXT.dark.off), tSw: dyn(TXT.light.sw, TXT.dark.sw),
    // у DrawContext динамічні кольори ненадійні, тому для підписів під смужкою вибираємо колір одразу
    subHex: isDark(theme) ? D.sub : L.sub,
    textHex: isDark(theme) ? D.text : L.text,
    // кольори сегментів кільця: на світлому фоні приглушені (як текст), на темному — яскраві
    ringHex: isDark(theme) ? { on: STATUS.on, off: STATUS.off, sw: STATUS.sw } : TXT.light,
    ringBgHex: isDark(theme) ? "#3A3A3C" : "#E5E5EA",
    on: new Color(STATUS.on), off: new Color(STATUS.off), sw: new Color(STATUS.sw), unknown: new Color(STATUS.unknown),
  };
}

// ---------- дата/час ----------
const pad = n => String(n).padStart(2, "0");
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const slotToTime = s => `${pad(Math.floor(s / 2))}:${s % 2 ? "30" : "00"}`;
const hhmm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
function slotDate(base, slot) {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 0, 0, 0, 0);
  d.setMinutes(slot * 30);
  return d;
}
// "о 10:30" / "об 11:00"
const at = s => (Math.floor(s / 2) === 11 ? "об " : "о ") + slotToTime(s);

// ---------- розміри віджета й ширина тексту ----------
// Ширина віджета в pt за розміром екрана (таблиця Apple HIG, iOS dimensions): [малий, середній і великий].
const WIDGET_WIDTHS = {
  "430x932": [170, 364], "428x926": [170, 364], "414x896": [169, 360], "414x736": [159, 348],
  "393x852": [158, 338], "390x844": [158, 338], "375x812": [155, 329], "375x667": [148, 321],
  "360x780": [155, 329], "320x568": [141, 292],
};
function widgetWidth(family) {
  let small = 158, medium = 338; // запасні значення
  try {
    const s = Device.screenSize();
    const w = Math.min(s.width, s.height), h = Math.max(s.width, s.height);
    let t = WIDGET_WIDTHS[`${w}x${h}`];
    if (!t) { // новіші моделі: беремо найближчий менший екран із таблиці (ширина віджета не завищується)
      const k = Object.keys(WIDGET_WIDTHS).map(x => x.split("x").map(Number)).filter(x => x[0] <= w).sort((a, b) => b[0] - a[0])[0];
      if (k) t = WIDGET_WIDTHS[`${k[0]}x${k[1]}`];
    }
    if (t) { small = t[0]; medium = t[1]; }
  } catch (e) { /* лишаємо запасні значення */ }
  return family === "small" ? small : medium;
}

// Scriptable не вміє міряти текст, тому ширину рахуємо за метриками Inter (за формою близький до системного SF)
// із запасом 6%. Це потрібно, щоб вибрати варіант тексту, який точно влізе, і щоб підписи не налізали одне на одне.
const EM = (() => {
  const m = {
    "0": .63, "1": .41, "2": .61, "3": .62, "4": .65, "5": .59, "6": .62, "7": .57, "8": .62, "9": .62,
    " ": .28, ":": .29, ",": .29, ".": .29, "–": .5, "-": .46, "(": .37, ")": .37, "·": .29, "+": .66, "…": .86, "/": .36, "ʼ": .26,
  };
  const lo = "абвгґдеєжзиіїйклмнопрстуфхцчшщьюя";
  const lw = [56, 59, 56, 44, 44, 61, 58, 57, 81, 49, 59, 24, 24, 59, 54, 58, 77, 59, 60, 59, 61, 57, 47, 56, 69, 55, 60, 58, 82, 84, 56, 84, 55];
  const uw = [69, 65, 65, 58, 58, 82, 60, 73, 96, 62, 75, 27, 27, 75, 67, 75, 90, 74, 76, 74, 64, 73, 65, 63, 83, 68, 72, 70, 96, 97, 65, 101, 64];
  [...lo].forEach((c, i) => { m[c] = lw[i] / 100; });
  [...lo.toUpperCase()].forEach((c, i) => { m[c] = uw[i] / 100; });
  return m;
})();
const WEIGHT_K = { regular: 1, medium: 1.015, semibold: 1.03, bold: 1.045 };
function textW(str, size, weight) {
  let em = 0;
  for (const ch of String(str)) em += EM[ch] !== undefined ? EM[ch] : 0.62;
  return em * size * (WEIGHT_K[weight || "regular"] || 1) * 1.06;
}

// ---------- API ----------
async function apiGet(path, extraHeaders) {
  const req = new Request(`${APP.api}${path}`);
  req.timeoutInterval = 20;
  req.headers = Object.assign({
    "Content-Type": "application/json",
    "Accept": "application/ld+json, application/json",
    "Referer": `${APP.site}/`,
    "Origin": APP.site,
  }, extraHeaders || {});
  const json = await req.loadJSON();
  const code = req.response && req.response.statusCode;
  if (code && code >= 400) throw new Error(`HTTP ${code}`);
  return json;
}
const membersOf = j => Array.isArray(j) ? j : (j && Array.isArray(j["hydra:member"]) ? j["hydra:member"] : []);

const searchCities = q => apiGet(`/pw_cities?pagination=false&name=${encodeURIComponent(q)}`).then(membersOf);
const getStreets = cityId => apiGet(`/pw_streets?pagination=false&city.id=${cityId}`).then(membersOf);
const getBuildings = (cityId, streetId) =>
  apiGet(`/pw-accounts/building-names?cityId=${cityId}&streetId=${streetId}`)
    .then(j => (j && Array.isArray(j.buildingNames) ? j.buildingNames : []));
const getBuildingGroups = (cityId, streetId, building) =>
  apiGet(`/pw-accounts/building-groups?cityId=${cityId}&streetId=${streetId}&buildingNames=${encodeURIComponent(building)}`)
    .then(j => (j && Array.isArray(j.buildingGroups) ? j.buildingGroups : []))
    .catch(() => []);

async function fetchSchedule(p) {
  const raw = `${p.cityId}/${p.streetId}/${p.building}`;
  const time = `${p.cityId}${p.streetId}${p.building}`;
  const q = `before=0&after=0&group=${encodeURIComponent(p.group)}&time=${encodeURIComponent(time)}`;
  const json = await apiGet(`/a_gpv_g?${q}`, { "X-debug-key": Data.fromString(raw).toBase64String() });
  return membersOf(json);
}

const NOT_IN_SCHEDULE = v => !v || /не входить/i.test(v);
// черга з building-groups (з підчергою, напр. "4.1"), інакше chergGpv будинку
function resolveGroup(building, groups) {
  if (NOT_IN_SCHEDULE(building.chergGpv)) return null;
  if (groups && groups.length) {
    const m = groups.find(g => g.chergGpv === building.chergGpv || String(g.chergGpv).startsWith(`${building.chergGpv}.`));
    return (m || groups[0]).chergGpv;
  }
  return building.chergGpv;
}

// ---------- кеш ----------
const fm = FileManager.local();
const cachePath = p => fm.joinPath(fm.documentsDirectory(), `toe-light-cache-${p.cityId}-${p.streetId}-${encodeURIComponent(p.building)}-${p.group}.json`);

async function loadData(p) {
  try {
    const members = await fetchSchedule(p);
    const payload = { fetchedAt: Date.now(), members };
    fm.writeString(cachePath(p), JSON.stringify(payload));
    return Object.assign({}, payload, { offline: false });
  } catch (e) {
    const path = cachePath(p);
    if (fm.fileExists(path)) {
      const cached = JSON.parse(fm.readString(path));
      return Object.assign({}, cached, { offline: true, error: String(e) });
    }
    return { fetchedAt: null, members: [], offline: true, error: String(e) };
  }
}

// ---------- розбір графіка ----------
// графік дня -> масив з 48 станів: "on" | "off" | "sw"
function parseDay(member, group) {
  const times = member && member.dataJson && member.dataJson[group] && member.dataJson[group].times;
  if (!times) return null;
  const slots = new Array(48).fill("on");
  for (const [k, v] of Object.entries(times)) {
    const [h, m] = k.split(":").map(Number);
    const i = h * 2 + (m >= 30 ? 1 : 0);
    if (!(i >= 0 && i <= 47)) continue;
    slots[i] = v === "1" ? "off" : v === "10" ? "sw" : "on";
  }
  return slots;
}

// найсвіжіший графік для кожної дати
function pickByDate(members) {
  const byDate = {};
  for (const m of members) {
    const key = String(m.dateGraph || "").slice(0, 10);
    if (!key) continue;
    if (!byDate[key] || new Date(m.dateCreate) > new Date(byDate[key].dateCreate)) byDate[key] = m;
  }
  return byDate;
}

// блоки без світла (off+sw підряд) -> [{start, end, offStart, offEnd}]
function outageBlocks(slots) {
  const blocks = [];
  if (!slots) return blocks;
  let i = 0;
  while (i < 48) {
    if (slots[i] === "on") { i++; continue; }
    const start = i;
    while (i < 48 && slots[i] !== "on") i++;
    const end = i;
    let offStart = -1, offEnd = -1;
    for (let j = start; j < end; j++) {
      if (slots[j] === "off") { if (offStart < 0) offStart = j; offEnd = j + 1; }
    }
    blocks.push({ start, end, offStart: offStart < 0 ? start : offStart, offEnd: offEnd < 0 ? end : offEnd });
  }
  return blocks;
}
const rangeText = b => `${slotToTime(b.offStart)}–${slotToTime(b.offEnd)}`;

// лише проміжки, коли світла точно немає (червоні), без перемикань -> [{offStart, offEnd}]
function offRuns(slots) {
  const out = [];
  if (!slots) return out;
  let i = 0;
  while (i < 48) {
    if (slots[i] !== "off") { i++; continue; }
    const st = i;
    while (i < 48 && slots[i] === "off") i++;
    out.push({ offStart: st, offEnd: i });
  }
  return out;
}

// ---------- стан "зараз" ----------
// Проста логіка: таймер завжди рахує до наступної зміни стану й фарбується кольором того стану, що настане.
//   світло є    → до перемикання (жовтий) або до відключення (червоний)
//   перемикання → до відключення (червоний) або до увімкнення (зелений)
//   світла немає → до перемикання (жовтий) або до увімкнення (зелений)
// lead — текст перед таймером, target — момент зміни, next — стан після зміни ("on" | "off" | "sw").
// Сам відлік малює iOS, тому він іде й тоді, коли віджет давно не оновлювався.
const LEAD = { // [дієслово, прийменник]
  on:  { off: ["вимкнуть", "о"], sw: ["вимкнуть", "з"] },
  off: { on: ["увімкнуть", "о"], sw: ["увімкнуть", "з"] },
  sw:  { off: ["вимкнуть", "о"], on: ["увімкнуть", "до"] },
};
const SHORT_VERB = { "вимкнуть": "вимк.", "увімкнуть": "увімк." };
const TITLES = { on: "Світло є", off: "Світла немає", sw: "Перемикання" };

function computeStatus(today, tomorrow, now) {
  const slot = now.getHours() * 2 + (now.getMinutes() >= 30 ? 1 : 0);
  const t = today || new Array(48).fill("on");
  const state = t[slot];
  const title = TITLES[state];
  const result = (lead, target, next, short) => ({ state, title, lead, target, next, short, slot });

  // шукаємо наступну зміну стану: спершу в сьогоднішньому графіку, далі — в завтрашньому (якщо він є)
  const all = tomorrow ? t.concat(tomorrow) : t;
  let i = slot + 1;
  while (i < all.length && all[i] === state) i++;

  if (i < all.length) {
    const next = all[i];
    const tmr = i >= 48;
    const time = slotToTime(i % 48);
    const [verb, prep0] = (LEAD[state] && LEAD[state][next]) || [next === "off" ? "вимкнуть" : "увімкнуть", "о"];
    const prep = prep0 === "о" && Math.floor((i % 48) / 2) === 11 ? "об" : prep0; // «об 11:00»
    const when = `${tmr ? "завтра " : ""}${prep} ${time}`;
    const target = slotDate(tmr ? new Date(now.getTime() + 864e5) : now, i % 48);
    return result(`${verb} ${when}`, target, next, `${SHORT_VERB[verb]} ${when}`);
  }

  // до кінця відомого графіка змін немає
  if (state === "on") {
    const anyToday = outageBlocks(today).length > 0;
    if (anyToday) return result(tomorrow ? "сьогодні й завтра відключень більше немає" : "сьогодні відключень більше немає", null, null, "без відключень");
    return result(tomorrow ? "сьогодні й завтра без відключень" : "на сьогодні відключень не заплановано", null, null, "без відключень");
  }
  return result(state === "off" ? "без світла до кінця доби" : "перемикання до кінця доби", null, null, "до 24:00");
}

// коли наступного разу зміниться стан (on/off/sw) — щоб попросити iOS оновити віджет саме тоді
function nextChange(today, tomorrow, now) {
  const slot = now.getHours() * 2 + (now.getMinutes() >= 30 ? 1 : 0);
  const all = (today || new Array(48).fill("on")).concat(tomorrow || new Array(48).fill("on"));
  for (let i = slot + 1; i < all.length; i++) {
    if (all[i] !== all[slot]) return slotDate(i < 48 ? now : new Date(now.getTime() + 864e5), i % 48);
  }
  return null;
}

// ---------- сповіщення ----------
async function scheduleNotifications(p, todaySlots, tomorrowSlots, now) {
  try {
    const pending = await Notification.allPending();
    for (const n of pending) if ((n.identifier || "").startsWith("toe-gpv-")) await n.remove();
    const before = notifyOf(p);
    if (!before) return;
    const days = [[todaySlots, now], [tomorrowSlots, new Date(now.getTime() + 864e5)]];
    for (const [slots, base] of days) {
      if (!slots) continue;
      for (const b of outageBlocks(slots)) {
        const start = slotDate(base, b.start);
        const fire = new Date(start.getTime() - before * 60000);
        if (fire <= now) continue;
        const n = new Notification();
        n.identifier = `toe-gpv-${start.getTime()}`;
        n.title = `Світло вимкнуть ${at(b.offStart)}`;
        const swNote = b.start < b.offStart ? ` (перемикання з ${slotToTime(b.start)})` : "";
        n.body = `${labelOf(p)}: відключення ${rangeText(b)}${swNote}. Через ${before} хв.`;
        n.sound = "default";
        n.setTriggerDate(fire);
        await n.schedule();
      }
    }
  } catch (e) { /* без дозволу на сповіщення просто мовчимо */ }
}

// ---------- смужка доби ----------
// Показує добу двома частинами: до 12:00 — 00:00–24:00, після 12:00 — 12:00–24:00.
// Під смужкою — час перемикань; підписи ставляться у два ряди так, щоб не налізати одне на одного.
const LABEL_SIZE = 9;
const BAR_H = 16, BAR_Y = 5;
function barWindow(now) {
  // лише два режими, щоб смужка не «їздила»: до 12:00 — уся доба, після — друга половина (12:00–24:00)
  return now.getHours() < 12 ? 0 : 24;
}
function placeLabels(arr, start, width) {
  const n = 48 - start;
  const xOf = s => ((s - start) / n) * width;
  const items = [];
  for (let s = start + 1; s < 48; s++) {
    if (arr[s] === arr[s - 1]) continue;
    const text = slotToTime(s);
    const important = arr[s] === "off" || arr[s - 1] === "off";
    items.push({ s, text, x: xOf(s), w: textW(text, LABEL_SIZE, "regular"), prio: important ? 0 : 1 });
  }
  const rows = [[], []];
  const placed = [];
  const GAP = 4;
  const order = items.slice().sort((a, b) => a.prio - b.prio || a.s - b.s);
  for (const it of order) {
    const x0 = Math.min(Math.max(it.x - it.w / 2, 0), width - it.w);
    const x1 = x0 + it.w;
    let row = -1;
    for (let r = 0; r < rows.length && row < 0; r++) {
      if (rows[r].every(q => x1 + GAP <= q[0] || x0 >= q[1] + GAP)) row = r;
    }
    if (row < 0) continue; // не влізло — пропускаємо (повний перелік є в рядку нижче)
    rows[row].push([x0, x1]);
    placed.push({ ...it, x0, row });
  }
  return { placed, dropped: items.length - placed.length, rowsUsed: placed.some(p => p.row === 1) ? 2 : placed.length ? 1 : 0, xOf };
}
function drawTimeline(slots, now, width, opts) {
  const o = opts || {};
  const arr = slots || new Array(48).fill("on");
  const start = barWindow(now);
  const n = 48 - start;
  const lay = placeLabels(arr, start, width);
  const H = BAR_Y + BAR_H + 5 + (lay.rowsUsed ? lay.rowsUsed * 11 + 1 : 0) + (lay.rowsUsed ? 0 : 3);
  const ctx = new DrawContext();
  ctx.size = new Size(width, H);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  const r = 5;
  const segs = [];
  let i = start;
  while (i < 48) {
    const st = arr[i]; let j = i;
    while (j < 48 && arr[j] === st) j++;
    segs.push({ st, x0: lay.xOf(i), x1: lay.xOf(j) });
    i = j;
  }
  segs.forEach((s, k) => {
    ctx.setFillColor(new Color((o.colors && o.colors[s.st]) || STATUS[s.st] || STATUS.on));
    const w = s.x1 - s.x0;
    const first = k === 0, last = k === segs.length - 1;
    if (first || last) {
      const p = new Path();
      p.addRoundedRect(new Rect(s.x0, BAR_Y, w, BAR_H), r, r);
      ctx.addPath(p); ctx.fillPath();
      if (first && !last) ctx.fillRect(new Rect(s.x0 + Math.min(r, w / 2), BAR_Y, Math.max(0, w - Math.min(r, w / 2)), BAR_H));
      if (last && !first) ctx.fillRect(new Rect(s.x0, BAR_Y, Math.max(0, w - Math.min(r, w / 2)), BAR_H));
    } else {
      ctx.fillRect(new Rect(s.x0, BAR_Y, w, BAR_H));
    }
  });

  // тонкі роздільники між клітинками по 30 хв
  ctx.setFillColor(new Color("#000000", 0.12));
  for (let s = start + 1; s < 48; s++) ctx.fillRect(new Rect(lay.xOf(s) - 0.25, BAR_Y, 0.5, BAR_H));

  // підписи перемикань
  ctx.setFont(Font.systemFont(LABEL_SIZE));
  ctx.setTextColor(new Color(o.labelHex || "#8E8E93"));
  ctx.setFillColor(new Color(o.labelHex || "#8E8E93"));
  ctx.setTextAlignedLeft();
  for (const l of lay.placed) {
    ctx.fillRect(new Rect(Math.min(Math.max(l.x - 0.5, 0), width - 1), BAR_Y + BAR_H + 1, 1, 3));
    ctx.drawTextInRect(l.text, new Rect(l.x0, BAR_Y + BAR_H + 4 + l.row * 11, l.w + 2, 12));
  }

  // маркер «зараз»
  const minutes = now.getHours() * 60 + now.getMinutes();
  const nx = Math.min(Math.max(((minutes - start * 30) / (n * 30)) * width, 2), width - 2);
  const line = () => { const p = new Path(); p.move(new Point(nx, BAR_Y - 3)); p.addLine(new Point(nx, BAR_Y + BAR_H + 3)); ctx.addPath(p); ctx.strokePath(); };
  ctx.setStrokeColor(new Color("#1C1C1E", 0.9)); ctx.setLineWidth(4); line();
  ctx.setStrokeColor(new Color("#FFFFFF")); ctx.setLineWidth(2); line();
  ctx.setFillColor(new Color("#1C1C1E", 0.9)); ctx.fillEllipse(new Rect(nx - 4, BAR_Y - 5, 8, 8));
  ctx.setFillColor(new Color("#FFFFFF")); ctx.fillEllipse(new Rect(nx - 2.5, BAR_Y - 3.5, 5, 5));
  return { image: ctx.getImage(), height: H, layout: lay };
}

function addTimeline(w, P, slots, now, width) {
  const t = drawTimeline(slots, now, width, { labelHex: P.subHex, colors: P.ringHex });
  const img = w.addImage(t.image);
  img.imageSize = new Size(width, t.height);
  img.resizable = true;
  img.centerAlignImage();
  return t;
}

// ---------- рядки з графіком дня ----------
const compactTime = s => { const h = Math.floor(s / 2); return s % 2 ? `${h}:30` : `${h}`; };
const compactRange = b => `${compactTime(b.offStart)}–${compactTime(b.offEnd)}`;
// Підбирає найповніший запис, що влізає в ширину: усі проміжки → лише майбутні → стислі → «+N».
function dayLine(word, slots, nowSlot, maxW, size, weight) {
  if (!slots) return null;
  const fits = s => textW(s, size, weight) <= maxW;
  const all = offRuns(slots);
  if (!all.length) return `${word}: без відключень`;
  const left = nowSlot == null ? all : all.filter(b => b.offEnd > nowSlot);
  const sets = nowSlot == null ? [all] : [all, left.length ? left : all];
  for (const bl of sets) { const s = `${word}: ${bl.map(rangeText).join(", ")}`; if (fits(s)) return s; }
  const bl = left.length ? left : all;
  const s2 = `${word}: ${bl.map(compactRange).join(", ")}`;
  if (fits(s2)) return s2;
  for (let k = bl.length - 1; k >= 1; k--) {
    const s3 = `${word}: ${bl.slice(0, k).map(compactRange).join(", ")} +${bl.length - k}`;
    if (fits(s3)) return s3;
  }
  return `${word}: ${bl.length} відкл.`;
}

// ---------- віджет ----------
async function buildModel(p) {
  const now = new Date();
  const data = await loadData(p);
  const byDate = pickByDate(data.members);
  const todayM = byDate[dayKey(now)] || null;
  const tomorrowM = byDate[dayKey(new Date(now.getTime() + 864e5))] || null;
  const todaySlots = todayM ? parseDay(todayM, p.group) : null;
  const tomorrowSlots = tomorrowM ? parseDay(tomorrowM, p.group) : null;
  // немає ні звʼязку, ні кешу — не вдаємо, що світло є
  const unknown = data.offline && !data.fetchedAt;
  const st = unknown
    ? { state: "unknown", title: "Немає даних", lead: "немає звʼязку з сервером TOE", target: null, next: null,
        short: "немає даних", slot: 0 }
    : computeStatus(todaySlots, tomorrowSlots, now);
  if (!data.offline) await scheduleNotifications(p, todaySlots, tomorrowSlots, now);

  // показуємо час останньої синхронізації, а не час публікації графіка
  const syncedAt = data.fetchedAt ? new Date(data.fetchedAt) : null;
  const syncText = syncedAt ? hhmm(syncedAt) : "—";

  // просимо iOS оновити віджет через 15 хв або одразу після зміни стану, якщо вона раніше
  const change = unknown ? null : nextChange(todaySlots, tomorrowSlots, now);
  let refreshMs = now.getTime() + APP.refreshMinutes * 60000;
  if (change) refreshMs = Math.min(refreshMs, change.getTime() + 30000);
  const barSlots = unknown ? new Array(48).fill("unknown") : todaySlots;
  return {
    now, data, todaySlots, tomorrowSlots, barSlots, unknown, st, syncText,
    graphAt: todayM ? new Date(todayM.dateCreate) : null,
    refreshAt: new Date(refreshMs),
  };
}

// ширину тексту рахуємо самі, тому мінімального масштабу не ставимо: шрифт однаковий у всьому рядку
function addText(stack, text, font, color, lines) {
  const t = stack.addText(text);
  t.font = font; t.textColor = color; t.lineLimit = lines || 1;
  return t;
}

const BULB = { on: "lightbulb.fill", off: "lightbulb.slash.fill", sw: "lightbulb.fill", unknown: "questionmark.circle.fill" };
function addBulb(stack, P, state, size) {
  const sym = SFSymbol.named(BULB[state] || "lightbulb.fill") || SFSymbol.named("lightbulb.fill");
  const img = stack.addImage(sym.image);
  img.imageSize = new Size(size, size);
  img.tintColor = P[state] || P.on;
  return img;
}
function addSymbol(stack, name, size, color) {
  const sym = SFSymbol.named(name) || SFSymbol.named("arrow.triangle.2.circlepath");
  const img = stack.addImage(sym.image);
  img.imageSize = new Size(size, size);
  img.tintColor = color;
  return img;
}

// «⟳ 14:32 (черга 4.1)»; якщо не влізає — «(4.1)»
const SYNC_SIZE = 10, SYNC_ICON = 11;
function syncParts(m, p, room) {
  const timeW = SYNC_ICON + 3 + textW(m.syncText, SYNC_SIZE, "regular");
  let q = `(черга ${p.group})`;
  if (timeW + 4 + textW(q, SYNC_SIZE, "medium") > room) q = `(${p.group})`;
  return { q, w: timeW + 4 + textW(q, SYNC_SIZE, "medium") };
}
function addSync(stack, P, m, p, room) {
  const parts = syncParts(m, p, room);
  const row = stack.addStack();
  row.centerAlignContent();
  const color = m.data.offline ? P.sw : P.sub;
  addSymbol(row, m.data.offline ? "wifi.slash" : "arrow.triangle.2.circlepath", SYNC_ICON, color);
  row.addSpacer(3);
  addText(row, m.syncText, Font.systemFont(SYNC_SIZE), color);
  row.addSpacer(4);
  addText(row, parts.q, Font.mediumSystemFont(SYNC_SIZE), P.sub);
  return parts.w;
}

// рядок 1: лампочка + «Світло є» ліворуч, синхронізація й черга праворуч (без адреси)
function addHeader(w, P, m, p, titleSize, cw) {
  const row = w.addStack();
  row.centerAlignContent();
  addBulb(row, P, m.st.state, titleSize);
  row.addSpacer(6);
  addText(row, m.st.title, Font.boldSystemFont(titleSize), P.text);
  row.addSpacer();
  const left = titleSize + 6 + textW(m.st.title, titleSize, "bold");
  addSync(row, P, m, p, cw - left - 8);
}

// рядок 2: «вимкнуть о 19:30 · 44:59». Текст і таймер одного розміру, таймер жирний
// і пофарбований кольором стану, який настане (жовтий — перемикання, червоний — відключення, зелений — світло).
// Таймер малює iOS, тож він іде й без оновлення віджета.
const TIMER_COLOR = { on: "tOn", off: "tOff", sw: "tSw" };
function addLead(w, P, st, size, cw, lines) {
  if (!st.target) { addText(w, st.lead, Font.systemFont(size), P.sub, lines || 1); return; }
  const timerColor = P[TIMER_COLOR[st.next]] || P.tOn;
  const timerW = textW("00:00:00", size, "bold");
  const sep = " · ";
  const addTimer = row => {
    const d = row.addDate(st.target);
    d.applyTimerStyle();
    d.font = Font.boldSystemFont(size);
    d.textColor = timerColor;
    d.lineLimit = 1;
    d.leftAlignText();
  };
  if (textW(st.lead + sep, size, "regular") + timerW <= cw) {
    const row = w.addStack();
    row.centerAlignContent();
    addText(row, st.lead + sep, Font.systemFont(size), P.sub);
    addTimer(row);
    row.addSpacer();
  } else {
    // вузький віджет: текст зверху, таймер окремим рядком
    addText(w, st.lead, Font.systemFont(size), P.sub, lines || 2);
    const row = w.addStack();
    row.centerAlignContent();
    addTimer(row);
    row.addSpacer();
  }
}

// ---------- кільце доби (великий віджет) ----------
// 24 секції по годині (кожна з двох половин по 30 хв), 00:00 угорі, за годинниковою стрілкою.
// Минулі півгодини притушені, поточний момент — стрілка. У центрі — скільки годин без світла за добу.
const fmtHours = slots => {
  const h = offRuns(slots).reduce((a, r) => a + (r.offEnd - r.offStart), 0) / 2;
  return { h, text: `${String(h).replace(".", ",")} год` };
};
// центр малого циферблата: "stack" — лампочка, під нею «до», праворуч великий час; "nodo" — без «до»
let CENTER_LAYOUT = "stack";
// opts.compact — для малого віджета: тонше кільце, без підписів і тексту в центрі (там живі елементи),
// поточний час — червоний трикутничок біля кільця.
function drawRing(slots, now, size, P, unknown, opts) {
  const compact = !!(opts && opts.compact);
  const arr = slots || new Array(48).fill("on");
  const ctx = new DrawContext();
  ctx.size = new Size(size, size);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  const c = size / 2;
  const R = c - (compact ? 3 : 6);                          // зовнішній радіус (запас під стрілку)
  const r = R - Math.round(size * (compact ? 0.1 : 0.14)); // внутрішній радіус
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const ang = min => (min / 1440) * 2 * Math.PI - Math.PI / 2;
  const pt = (a, rad) => new Point(c + rad * Math.cos(a), c + rad * Math.sin(a));
  const GAP = compact ? 0.04 : 0.03; // проміжок між годинами, рад

  // минуле — не притушене, а тонка смужка повного кольору по внутрішньому краю кільця («бордер»)
  const thin = Math.max(2.5, (R - r) * 0.3);
  const band = past => (past && !unknown ? [r + thin, r] : [R, r]);
  const sector = (a0, a1, color, past) => {
    const [ro, ri] = band(past);
    const n = Math.max(3, Math.ceil((a1 - a0) / 0.02));
    const p = new Path();
    p.move(pt(a0, ro));
    for (let k = 1; k <= n; k++) p.addLine(pt(a0 + ((a1 - a0) * k) / n, ro));
    for (let k = n; k >= 0; k--) p.addLine(pt(a0 + ((a1 - a0) * k) / n, ri));
    p.closeSubpath();
    ctx.addPath(p);
    ctx.setFillColor(color);
    ctx.fillPath();
  };
  const col = st => new Color((P.ringHex && P.ringHex[st]) || STATUS[st] || STATUS.on);

  for (let h = 0; h < 24; h++) {
    const s0 = arr[h * 2], s1 = arr[h * 2 + 1];
    const p0 = h * 60 + 30 <= nowMin, p1 = (h + 1) * 60 <= nowMin;
    const a0 = ang(h * 60) + GAP / 2, am = ang(h * 60 + 30), a1 = ang((h + 1) * 60) - GAP / 2;
    if (s0 === s1 && p0 === p1) sector(a0, a1, col(s0), p0);
    else { sector(a0, am, col(s0), p0); sector(am, a1, col(s1), p1); }
  }

  if (compact) {
    // підписи годин (3, 6, 9 …, без нуля) у місці, що звільнилось над тонкими минулими сегментами
    if (!unknown) {
      const fsz = Math.max(7, Math.round((R - r - thin) * 0.75));
      const rad = (R + r + thin) / 2;
      ctx.setFont(Font.semiboldSystemFont(fsz));
      ctx.setTextColor(new Color(P.subHex));
      ctx.setTextAlignedCenter();
      for (let h = 3; h < 24; h += 3) {
        if (nowMin - h * 60 < 45) continue; // ще не минуло або поруч трикутник «зараз»
        const q = pt(ang(h * 60), rad);
        ctx.drawTextInRect(String(h), new Rect(q.x - 10, q.y - fsz * 0.62, 20, fsz + 4));
      }
    }
    const an = ang(nowMin);
    // червоний трикутничок, вістрям заходить на кільце, всередину вилазить лише на ~5 pt — не чіпає текст;
    // біла обводка, щоб видно на будь-якому кольорі
    const tip = r + 5, base = r - 5, half = 5.5 / (r - 5);
    const tri = () => { const p = new Path(); p.move(pt(an, tip)); p.addLine(pt(an - half, base)); p.addLine(pt(an + half, base)); p.closeSubpath(); ctx.addPath(p); };
    ctx.setStrokeColor(new Color("#FFFFFF")); ctx.setLineWidth(3); tri(); ctx.strokePath();
    ctx.setFillColor(new Color("#FF3B30")); tri(); ctx.fillPath();
    return ctx.getImage();
  }

  // підписи годин усередині кільця
  const LS = Math.max(8, Math.round(size * 0.055));
  ctx.setFont(Font.mediumSystemFont(LS));
  ctx.setTextColor(new Color(P.subHex));
  ctx.setTextAlignedCenter();
  for (const h of [0, 6, 12, 18]) {
    const q = pt(ang(h * 60), r - LS - 1);
    ctx.drawTextInRect(String(h), new Rect(q.x - 12, q.y - LS * 0.65, 24, LS + 4));
  }

  // центр: скільки без світла
  // вільна ширина між підписами «18» і «6»
  const inner = (r - LS - 1 - 12) * 2;
  const info = unknown ? { text: "—" } : fmtHours(slots);
  const big = [24, 22, 20, 18, 16, 14].find(f => textW(info.text, f, "bold") <= inner - 4) || 13;
  ctx.setFont(Font.boldSystemFont(big));
  ctx.setTextColor(new Color(P.textHex));
  ctx.drawTextInRect(info.text, new Rect(c - inner / 2, c - big * 0.95, inner, big + 6));
  ctx.setFont(Font.systemFont(Math.max(9, Math.round(size * 0.065))));
  ctx.setTextColor(new Color(P.subHex));
  ctx.drawTextInRect(unknown ? "немає даних" : "без світла", new Rect(c - inner / 2, c + big * 0.3, inner, 16));

  // стрілка «зараз»
  const an = ang(nowMin);
  const hand = () => { const p = new Path(); p.move(pt(an, r - 3)); p.addLine(pt(an, R + 3)); ctx.addPath(p); ctx.strokePath(); };
  ctx.setStrokeColor(new Color("#1C1C1E", 0.9)); ctx.setLineWidth(4); hand();
  ctx.setStrokeColor(new Color("#FFFFFF")); ctx.setLineWidth(2); hand();
  const tip = pt(an, R + 1);
  ctx.setFillColor(new Color("#1C1C1E", 0.9)); ctx.fillEllipse(new Rect(tip.x - 4, tip.y - 4, 8, 8));
  ctx.setFillColor(new Color("#FFFFFF")); ctx.fillEllipse(new Rect(tip.x - 2.5, tip.y - 2.5, 5, 5));
  return ctx.getImage();
}

// права колонка біля кільця: сьогоднішні відключення (лише червоні проміжки)
function addTodayList(parent, P, slots, nowSlot, colW, unknown) {
  const col = parent.addStack();
  col.layoutVertically();
  addText(col, "Сьогодні", Font.semiboldSystemFont(14), P.text);
  col.addSpacer(2);
  if (unknown) { addText(col, "немає даних", Font.systemFont(12), P.sub); return; }
  const runs = offRuns(slots);
  if (!runs.length) { addText(col, "без відключень", Font.mediumSystemFont(13), P.tOn); return; }
  addText(col, "без світла:", Font.systemFont(11), P.sub);
  col.addSpacer(6);
  const sample = "00:00–00:00";
  const fs = [16, 15, 14, 13, 12].find(f => 12 + textW(sample, f, "semibold") <= colW) || 12;
  const MAX = 5;
  const shown = runs.length > MAX ? runs.slice(0, MAX - 1) : runs;
  for (const b of shown) {
    const past = b.offEnd <= nowSlot, current = b.offStart <= nowSlot && nowSlot < b.offEnd;
    const row = col.addStack();
    row.centerAlignContent();
    const dot = row.addStack();
    dot.size = new Size(7, 7); dot.cornerRadius = 3.5;
    dot.backgroundColor = past ? new Color(STATUS.off, 0.3) : P.off;
    row.addSpacer(5);
    addText(row, rangeText(b),
      current ? Font.boldSystemFont(fs) : past ? Font.systemFont(fs) : Font.semiboldSystemFont(fs),
      current ? P.tOff : past ? P.sub : P.text);
    col.addSpacer(4);
  }
  if (runs.length > shown.length) addText(col, `і ще ${runs.length - shown.length}`, Font.systemFont(11), P.sub);
}

async function renderWidget(p, family) {
  const fam = family || "medium";
  const m = await buildModel(p);
  const P = makePalette(p);
  const { now, st } = m;

  const w = new ListWidget();
  w.refreshAfterDate = m.refreshAt;
  w.url = `${APP.site}/`;

  // екран блокування
  if (fam.startsWith("accessory")) {
    const icon = { on: "💡", off: "🌑", sw: "⚡️", unknown: "❔" }[st.state];
    if (fam === "accessoryInline") {
      w.addText(`${icon} ${st.title} · ${st.short}`);
    } else if (fam === "accessoryCircular") {
      w.addAccessoryWidgetBackground = true;
      const s = w.addStack(); s.layoutVertically(); s.centerAlignContent();
      const row1 = s.addStack(); row1.addSpacer();
      const img = row1.addImage(SFSymbol.named(BULB[st.state] || "lightbulb.fill").image);
      img.imageSize = new Size(16, 16); row1.addSpacer();
      const row2 = s.addStack(); row2.addSpacer();
      const tm = st.short.match(/\d\d:\d\d/);
      const t = row2.addText(tm ? tm[0] : "—"); t.font = Font.semiboldSystemFont(11); t.minimumScaleFactor = 0.6; row2.addSpacer();
    } else {
      const t1 = w.addText(`${icon} ${st.title}`); t1.font = Font.boldSystemFont(14); t1.lineLimit = 1;
      const t2 = w.addText(st.lead); t2.font = Font.systemFont(12); t2.lineLimit = 1; t2.minimumScaleFactor = 0.8;
      if (st.target) {
        const r = w.addStack();
        const t3 = r.addText("через "); t3.font = Font.systemFont(12);
        const d = r.addDate(st.target); d.applyTimerStyle(); d.font = Font.boldSystemFont(12); d.lineLimit = 1; d.leftAlignText();
      }
    }
    return w;
  }

  w.backgroundColor = P.bg;
  const W = widgetWidth(fam === "small" ? "small" : "medium");

  if (fam === "small") {
    // циферблат доби на весь віджет; всередині: черга / лампочка + «до 11:00» / час оновлення. Без таймера.
    w.setPadding(5, 5, 5, 5);
    const D = Math.round(W - 10);
    const row = w.addStack(); row.addSpacer();
    const dial = row.addStack();
    dial.size = new Size(D, D);
    dial.backgroundImage = drawRing(m.unknown ? null : m.todaySlots, now, D, P, m.unknown, { compact: true });
    dial.layoutVertically();
    const centered = fn => { const r = dial.addStack(); r.centerAlignContent(); r.addSpacer(); fn(r); r.addSpacer(); };
    const hole = (D / 2 - 3 - Math.round(D * 0.1)) * 2;

    dial.addSpacer();
    centered(r => addText(r, `черга ${p.group}`, Font.mediumSystemFont(10), P.sub));
    dial.addSpacer(5);
    // центральна лінія: лампочка + до якої години триває поточний стан
    // лампочка й текст одного кольору — колір стану, на світлому фоні стриманіший
    const tint = m.unknown ? P.sub : P[TIMER_COLOR[st.state]];
    if (st.target) {
      // акцент на часі: ліворуч лампочка, під нею «до»; праворуч великий час
      const time = hhmm(st.target);
      const leftW = 18;
      const big = [34, 32, 30, 28, 26, 24, 22, 20].find(f => leftW + 4 + textW(time, f, "heavy") * 1.06 <= hole - 10) || 20;
      centered(r => {
        const col = r.addStack();
        col.layoutVertically();
        col.centerAlignContent();
        const b1 = col.addStack(); b1.addSpacer(); addBulb(b1, P, st.state, CENTER_LAYOUT === "nodo" ? 22 : 16).tintColor = tint; b1.addSpacer();
        if (CENTER_LAYOUT !== "nodo") {
          const b2 = col.addStack(); b2.addSpacer(); addText(b2, "до", Font.semiboldSystemFont(11), tint); b2.addSpacer();
        }
        col.size = new Size(leftW, 0);
        r.addSpacer(4);
        addText(r, time, Font.heavySystemFont(big), tint);
      });
    } else {
      const main = m.unknown ? "немає даних" : st.state === "on" ? "без відкл." : "до 24:00";
      const fs = [18, 17, 16, 15, 14, 13].find(f => f + 6 + textW(main, f, "semibold") <= hole - 24) || 13;
      centered(r => {
        addBulb(r, P, st.state, fs + 2).tintColor = tint;
        r.addSpacer(4);
        addText(r, main, Font.semiboldSystemFont(fs), tint);
      });
    }
    dial.addSpacer(5);
    centered(r => {
      const color = m.data.offline ? P.sw : P.sub;
      addSymbol(r, m.data.offline ? "wifi.slash" : "arrow.triangle.2.circlepath", SYNC_ICON, color);
      r.addSpacer(3);
      addText(r, m.syncText, Font.systemFont(SYNC_SIZE), color);
    });
    dial.addSpacer();
    row.addSpacer();
    return w;
  }

  if (fam === "medium") {
    const pl = 14, pr = 14;
    const cw = W - pl - pr;
    w.setPadding(12, pl, 11, pr);
    addHeader(w, P, m, p, 20, cw);
    w.addSpacer(4);
    addLead(w, P, st, 13, cw);
    w.addSpacer(7);
    addTimeline(w, P, m.barSlots, now, cw);
    w.addSpacer(3);
    const today = m.unknown ? null : dayLine("Сьогодні", m.todaySlots || new Array(48).fill("on"), st.slot, cw, 11, "medium");
    const tomorrow = m.unknown ? null : dayLine("Завтра", m.tomorrowSlots, null, cw, 11, "medium");
    if (today) addText(w, today, Font.mediumSystemFont(11), P.sub);
    if (tomorrow) { w.addSpacer(2); addText(w, tomorrow, Font.mediumSystemFont(11), P.sub); }
    return w;
  }

  // великий (і extraLarge на iPad): кільце доби + список відключень, внизу — завтра
  const pl = 16, pr = 16;
  const cw = W - pl - pr;
  w.setPadding(14, pl, 12, pr);
  addHeader(w, P, m, p, 22, cw);
  w.addSpacer(4);
  addLead(w, P, st, 14, cw, 2);
  w.addSpacer();
  const ringSize = Math.round(Math.min(184, cw * 0.56));
  const body = w.addStack();
  body.layoutHorizontally();
  body.centerAlignContent();
  const ri = body.addImage(drawRing(m.todaySlots, now, ringSize, P, m.unknown));
  ri.imageSize = new Size(ringSize, ringSize);
  body.addSpacer(14);
  addTodayList(body, P, m.todaySlots, st.slot, cw - ringSize - 14, m.unknown);
  body.addSpacer();
  w.addSpacer();
  if (!m.unknown) {
    const tomorrow = dayLine("Завтра", m.tomorrowSlots, null, cw, 12, "medium") || "Завтра: графіка ще немає";
    addText(w, tomorrow, Font.mediumSystemFont(12), P.sub);
    w.addSpacer(4);
  }
  if (m.graphAt) {
    const foot = w.addStack();
    foot.addSpacer();
    addText(foot, `графік TOE від ${hhmm(m.graphAt)}`, Font.systemFont(10), P.sub);
  }
  return w;
}

function notConfiguredWidget(family) {
  const w = new ListWidget();
  w.url = `scriptable:///run/${encodeURIComponent(Script.name())}`;
  if ((family || "").startsWith("accessory")) {
    w.addText("⚡️ Налаштуй TOE Light");
    return w;
  }
  const P = makePalette({ theme: "auto", accent: "none" });
  w.backgroundColor = P.bg;
  w.setPadding(14, 14, 14, 14);
  addText(w, "⚡️ TOE Light", Font.boldSystemFont(16), P.text);
  w.addSpacer(6);
  addText(w, "Натисни, щоб вибрати адресу. Відкриється Scriptable з налаштуванням.", Font.systemFont(12), P.sub, 4);
  return w;
}

// ---------- діалоги ----------
async function info(title, message) {
  const a = new Alert();
  a.title = title;
  if (message) a.message = message;
  a.addAction("OK");
  await a.present();
}
async function confirm(title, message, okText) {
  const a = new Alert();
  a.title = title;
  if (message) a.message = message;
  a.addAction(okText || "Так");
  a.addCancelAction("Скасувати");
  return (await a.present()) === 0;
}
// повертає введений текст або null, якщо скасовано
async function ask(title, message, value, placeholder) {
  const a = new Alert();
  a.title = title;
  if (message) a.message = message;
  a.addTextField(placeholder || "", value || "");
  a.addAction("Далі");
  a.addCancelAction("Назад");
  const i = await a.present();
  return i === -1 ? null : a.textFieldValue(0);
}
// список на весь екран; повертає вибраний елемент або null
async function pick(title, hint, items, render) {
  const LIMIT = 300;
  let chosen = null;
  const t = new UITable();
  t.showSeparators = true;
  const h = new UITableRow();
  h.isHeader = true;
  h.height = 64;
  const hc = h.addText(title, hint || "");
  hc.titleFont = Font.boldSystemFont(18);
  hc.subtitleFont = Font.systemFont(13);
  hc.subtitleColor = Color.gray();
  t.addRow(h);
  for (const it of items.slice(0, LIMIT)) {
    const [a, b] = render(it);
    const r = new UITableRow();
    r.height = b ? 54 : 44;
    r.dismissOnSelect = true;
    r.onSelect = () => { chosen = it; };
    const c = b ? r.addText(a, b) : r.addText(a);
    c.titleFont = Font.systemFont(16);
    if (b) { c.subtitleFont = Font.systemFont(12); c.subtitleColor = Color.gray(); }
    t.addRow(r);
  }
  if (items.length > LIMIT) {
    const r = new UITableRow();
    r.addText(`Показано ${LIMIT} з ${items.length}. Уточни пошук.`).subtitleColor = Color.gray();
    t.addRow(r);
  }
  await t.present(false);
  return chosen;
}

const byName = (a, b) => String(a.name).localeCompare(String(b.name), "uk");
const plural = (n, one, few, many) => {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
};
// ---------- пошук без вибагливості ----------
// Регістр, апострофи (' ’ ʼ `), подвійні пробіли, «м.», «с.», «вул.» і порядок слів не мають значення.
const APOS = /[\u0027\u2018\u2019\u02BC\u0060\u00B4]/g;
const norm = s => String(s || "").toLowerCase().replace(APOS, "").replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
const CITY_PREFIX = /^(м|місто|с|село|смт|селище|сел|хутір|х)(\s|$)/;
const STREET_WORDS = /^(вул|вулиця|пров|провулок|просп|проспект|бульв|бульвар|пл|площа|тупик|узвіз|шосе|майдан)$/;
const cityTokens = q => norm(q).replace(CITY_PREFIX, "").split(" ").filter(Boolean);
const streetTokens = q => norm(q).split(" ").filter(t => t && !STREET_WORDS.test(t));
const matchesAll = (name, tokens) => { const n = norm(name); return tokens.every(t => n.includes(t)); };

// точний збіг → починається з запиту → решта, далі за абеткою
const byRelevance = q => (a, b) => {
  const rank = x => { const n = norm(x.name); return n === q ? 0 : n.startsWith(q) ? 1 : 2; };
  return rank(a) - rank(b) || byName(a, b);
};
const naturally = (a, b) => String(a.buildingName).localeCompare(String(b.buildingName), "uk", { numeric: true });

// ---------- майстер вибору адреси ----------
async function stepCity(prev) {
  let q = prev && prev.cityName ? prev.cityName : "";
  while (true) {
    q = await ask("Населений пункт", "Введи назву (хоча б 2 літери), наприклад «Тернопіль» або «Бучач».", q, "Назва");
    if (q === null) {
      // під час першого налаштування не виходимо мовчки
      if (prev || await confirm("Вийти з налаштування?", "Адресу ще не вибрано, віджет не зможе показати графік.", "Вийти")) return null;
      q = "";
      continue;
    }
    const tokens = cityTokens(q);
    // на сервер шлемо найдовше слово без апострофа (у базі TOE свій апостроф і свій порядок слів), решту фільтруємо тут
    const key = String(q).toLowerCase().replace(APOS, " ").replace(/[.,]/g, " ").replace(/\s+/g, " ").trim()
      .replace(CITY_PREFIX, "").split(" ").sort((a, b) => b.length - a.length)[0] || "";
    if (key.length < 2) { await info("Закоротко", "Введи хоча б 2 літери."); continue; }
    let found;
    try { found = await searchCities(key); }
    catch (e) { await info("Немає звʼязку з сервером TOE", String(e)); continue; }
    let list = found.filter(x => matchesAll(x.name, tokens));
    if (!list.length) list = found; // краще показати схожі, ніж нічого
    if (!list.length) { await info("Нічого не знайдено", `За запитом «${q.trim()}» населених пунктів немає. Спробуй коротше, наприклад перші 4–5 літер.`); continue; }
    list.sort(byRelevance(tokens.join(" ")));
    if (list.length === 1) return list[0];
    const c = await pick("Населений пункт", `Знайдено ${list.length}`, list,
      x => [x.name, x.otg && x.otg.name ? `${x.otg.name} громада` : ""]);
    if (c) return c;
  }
}

async function stepStreet(city) {
  let streets;
  try { streets = (await getStreets(city.id)).sort(byName); }
  catch (e) { await info("Немає звʼязку з сервером TOE", String(e)); return null; }
  if (!streets.length) { await info("Вулиць не знайдено", `Для «${city.name}» у базі TOE немає вулиць.`); return null; }
  let q = "";
  while (true) {
    q = await ask("Вулиця", `${city.name}: ${streets.length} ${plural(streets.length, "вулиця", "вулиці", "вулиць")}. Введи частину назви або залиш порожнім, щоб побачити всі.`, q, "Назва вулиці");
    if (q === null) return null;
    const tokens = streetTokens(q);
    const list = tokens.length ? streets.filter(x => matchesAll(x.name, tokens)) : streets;
    if (!list.length) { await info("Нічого не знайдено", "Спробуй коротшу частину назви, без «вулиця» та номера будинку. Або залиш поле порожнім і вибери зі списку."); continue; }
    const st = await pick("Вулиця", `${city.name} · ${list.length}`, list, x => [x.name, ""]);
    if (st) return st;
  }
}

async function stepBuilding(city, street) {
  let list;
  try { list = (await getBuildings(city.id, street.id)).sort(naturally); }
  catch (e) { await info("Немає звʼязку з сервером TOE", String(e)); return null; }
  if (!list.length) { await info("Будинків не знайдено", `Для «${street.name}» немає будинків у базі TOE.`); return null; }
  while (true) {
    const b = await pick("Будинок", `${street.name} · ${list.length}`, list,
      x => [`буд. ${x.buildingName}`, NOT_IN_SCHEDULE(x.chergGpv) ? "не входить у графік" : `черга ${x.chergGpv}`]);
    if (!b) return null;
    if (NOT_IN_SCHEDULE(b.chergGpv)) {
      await info("Будинок не входить у графік", "Для нього немає погодинних відключень. Вибери інший будинок або повернись назад.");
      continue;
    }
    return b;
  }
}

async function setupWizard(prev) {
  let step = 0, city = null, street = null, bld = null;
  while (step < 3) {
    if (step === 0) { city = await stepCity(prev); if (!city) return null; step = 1; }
    else if (step === 1) { street = await stepStreet(city); step = street ? 2 : 0; }
    else { bld = await stepBuilding(city, street); step = bld ? 3 : 1; }
  }
  const groups = await getBuildingGroups(city.id, street.id, bld.buildingName);
  const group = resolveGroup(bld, groups);
  const p = Object.assign({ theme: "auto", accent: "none", notify: APP.notifyMinutesBefore }, prev || {}, {
    cityId: city.id, cityName: city.name,
    streetId: street.id, streetName: street.name,
    building: bld.buildingName, group,
  });
  saveProfile(p);
  return p;
}

// налаштування з посилання: scriptable:///run/TOE%20Light?city=..&street=..&building=..
async function applyFromLink(q, prev) {
  const cityId = Number(q.city), streetId = Number(q.street), building = q.building;
  if (!cityId || !streetId || !building) return null;
  let blds;
  try { blds = await getBuildings(cityId, streetId); }
  catch (e) { await info("Немає звʼязку з сервером TOE", String(e)); return null; }
  const b = blds.find(x => String(x.buildingName) === String(building));
  if (!b) { await info("Адресу не знайдено", "Посилання застаріле або містить помилку. Вибери адресу вручну."); return null; }
  const group = resolveGroup(b, await getBuildingGroups(cityId, streetId, building));
  if (!group) { await info("Будинок не входить у графік", "Для цієї адреси немає погодинних відключень."); return null; }
  const p = Object.assign({ theme: "auto", accent: "none", notify: APP.notifyMinutesBefore }, prev || {}, {
    cityId, cityName: q.cityName || "", streetId, streetName: q.streetName || "", building, group,
  });
  if (!(await confirm("Встановити адресу?", `${labelOf(p)}\nчерга ${group}`, "Встановити"))) return null;
  saveProfile(p);
  return p;
}

function shareLink(p) {
  const qs = [
    ["city", p.cityId], ["street", p.streetId], ["building", p.building],
    ["cityName", p.cityName], ["streetName", p.streetName],
  ].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return `scriptable:///run/${encodeURIComponent(Script.name())}?${qs}`;
}

// ---------- самооновлення ----------
async function checkUpdate(force, interactive) {
  if (BASE_URL.startsWith("__")) {
    if (interactive) await info("Самооновлення вимкнене", "Цю копію скрипта зібрано без адреси сайту.");
    return false;
  }
  const stamp = fm.joinPath(fm.documentsDirectory(), "toe-light-update.json");
  try {
    if (!force && fm.fileExists(stamp)) {
      const s = JSON.parse(fm.readString(stamp));
      if (Date.now() - s.t < APP.updateCheckHours * 3600e3) return false;
    }
    const metaReq = new Request(`${BASE_URL}version.json?t=${Date.now()}`);
    metaReq.timeoutInterval = 10;
    const meta = await metaReq.loadJSON();
    fm.writeString(stamp, JSON.stringify({ t: Date.now() }));
    if (!meta || !meta.version || meta.version === VERSION) {
      if (interactive) await info("У тебе остання версія", VERSION);
      return false;
    }
    const codeReq = new Request(`${BASE_URL}toe-light.js?v=${encodeURIComponent(meta.version)}`);
    codeReq.timeoutInterval = 15;
    const code = await codeReq.loadString();
    if (!code.includes("TOE_LIGHT_SCRIPT") || code.length < 5000) throw new Error("пошкоджений файл оновлення");
    const target = module.filename.includes("/Mobile Documents/") ? FileManager.iCloud() : FileManager.local();
    target.writeString(module.filename, code);
    if (interactive) await info("Скрипт оновлено", `Версія ${meta.version}. Запусти скрипт ще раз.`);
    return true;
  } catch (e) {
    if (interactive) await info("Не вдалося перевірити оновлення", String(e));
    return false;
  }
}

// ---------- меню налаштувань ----------
async function chooseTheme(p) {
  const keys = Object.keys(THEMES);
  const a = new Alert();
  a.title = "Тема віджета";
  keys.forEach(k => a.addAction(`${k === p.theme ? "✓ " : ""}${THEMES[k]}`));
  a.addCancelAction("Скасувати");
  const i = await a.presentSheet();
  if (i >= 0) p.theme = keys[i];
}

async function chooseAccent(p) {
  const keys = Object.keys(ACCENTS);
  const a = new Alert();
  a.title = "Головний колір";
  a.message = "Підфарбовує фон і рядок з адресою. Кольори статусу (зелений, червоний, жовтий) не змінюються.";
  keys.forEach(k => a.addAction(`${k === p.accent ? "✓ " : ""}${ACCENTS[k][0]}`));
  a.addAction("Свій колір (HEX)…");
  a.addCancelAction("Скасувати");
  const i = await a.presentSheet();
  if (i < 0) return;
  if (i < keys.length) { p.accent = keys[i]; return; }
  const v = await ask("Свій колір", "Формат #RRGGBB, наприклад #FF6B00", hexToRgb(p.accent) ? p.accent : "#", "#RRGGBB");
  if (v === null) return;
  const hex = v.trim().startsWith("#") ? v.trim() : `#${v.trim()}`;
  if (hexToRgb(hex)) p.accent = hex.toUpperCase();
  else await info("Невірний колір", "Потрібно 6 шістнадцяткових символів, наприклад #FF6B00.");
}

async function chooseNotify(p) {
  const a = new Alert();
  a.title = "Сповіщення перед відключенням";
  NOTIFY_OPTIONS.forEach(m => a.addAction(`${m === notifyOf(p) ? "✓ " : ""}${m ? `За ${m} хв` : "Вимкнено"}`));
  a.addCancelAction("Скасувати");
  const i = await a.presentSheet();
  if (i >= 0) p.notify = NOTIFY_OPTIONS[i];
}

async function preview(p) {
  const a = new Alert();
  a.title = "Розмір для перегляду";
  ["Малий", "Середній", "Великий"].forEach(x => a.addAction(x));
  a.addCancelAction("Скасувати");
  const i = await a.presentSheet();
  if (i < 0) return;
  const fam = ["small", "medium", "large"][i];
  const w = await renderWidget(p, fam);
  if (fam === "small") await w.presentSmall();
  else if (fam === "large") await w.presentLarge();
  else await w.presentMedium();
}

const HOW_TO_ADD =
  "1. Утримуй палець на порожньому місці головного екрана.\n" +
  "2. Натисни «Редагувати» → «Додати віджет» (або «+»).\n" +
  "3. Знайди Scriptable, вибери розмір і додай.\n" +
  "4. Натисни на доданий віджет і в полі Script вибери «" + Script.name() + "».";

async function settingsMenu(p) {
  while (true) {
    const items = [
      ["👀 Переглянути віджет", () => preview(p)],
      ["📍 Змінити адресу", async () => { const n = await setupWizard(p); if (n) Object.assign(p, n); }],
      [`🎨 Тема: ${THEMES[p.theme] || THEMES.auto}`, async () => { await chooseTheme(p); saveProfile(p); }],
      [`🖌 Колір: ${accentName(p)}`, async () => { await chooseAccent(p); saveProfile(p); }],
      [`🔔 Сповіщення: ${notifyOf(p) ? `за ${notifyOf(p)} хв` : "вимкнено"}`, async () => { await chooseNotify(p); saveProfile(p); }],
      ["➕ Як додати віджет", () => info("Як додати віджет", HOW_TO_ADD)],
      ["🔗 Поділитися адресою", async () => {
        const link = shareLink(p);
        Pasteboard.copy(link);
        await info("Посилання скопійовано", "Хто вже встановив TOE Light, відкриє його на iPhone і отримає цю адресу без пошуку.\n\n" + link);
      }],
      ["⬇️ Перевірити оновлення", () => checkUpdate(true, true)],
      ["🧹 Скинути налаштування", async () => {
        if (!(await confirm("Скинути налаштування?", "Адресу, тему й сповіщення буде видалено. Наступний запуск почнеться з вибору адреси.", "Скинути"))) return;
        if (Keychain.contains(APP.storeKey)) Keychain.remove(APP.storeKey);
        await info("Готово", "Налаштування скинуто. Запусти скрипт ще раз.");
        throw "reset";
      }],
    ];
    const a = new Alert();
    a.title = "TOE Light";
    a.message = `${labelOf(p)}\nчерга ${p.group} · версія ${VERSION}`;
    items.forEach(([t]) => a.addAction(t));
    a.addCancelAction("Готово");
    const i = await a.presentSheet();
    if (i < 0) return;
    try { await items[i][1](); } catch (e) { if (e === "reset") return; throw e; }
  }
}

// ---------- старт ----------
async function main() {
  let p = loadProfile();

  if (config.runsInWidget) {
    const w = p ? await renderWidget(p, config.widgetFamily) : notConfiguredWidget(config.widgetFamily);
    Script.setWidget(w);
    await checkUpdate(false, false);
    return;
  }

  const q = args.queryParameters || {};
  if (q.city) {
    const n = await applyFromLink(q, p);
    if (n) { p = n; await info("Готово", `Адресу збережено.\n\n${HOW_TO_ADD}`); }
  }

  await checkUpdate(false, false);

  if (!p) {
    await info("Вітаю в TOE Light ⚡️",
      "Зараз вибереш населений пункт, вулицю і будинок. Черга визначиться автоматично.");
    p = await setupWizard(null);
    if (!p) { await info("Налаштування не завершено", "Запусти скрипт ще раз, коли будеш готовий вибрати адресу."); return; }
    await info("Готово ✅", `${labelOf(p)}\nчерга ${p.group}\n\nТепер додай віджет:\n${HOW_TO_ADD}`);
    const w = await renderWidget(p, "medium");
    await w.presentMedium();
  }

  await settingsMenu(p);
}

await main();
Script.complete();
