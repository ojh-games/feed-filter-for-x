// Shared by content.js and options.js: settings shape, defaults, migration and small helpers.
var FH = (() => {
  // Firefox exposes promise-based `browser`; Chrome uses `chrome` (also promise-based in MV3).
  const api = globalThis.browser ?? globalThis.chrome;
  // Every flag emoji. Longest sequences first so e.g. 🏳️‍🌈 isn't read as 🏳️ alone.
  const FLAG_RE = new RegExp([
    "\\u{1F3F4}[\\u{E0061}-\\u{E007A}]+\\u{E007F}",        // subdivisions: England, Scotland, Wales
    "\\u{1F3F4}\\u{FE0F}?\\u{200D}\\u{2620}\\u{FE0F}?",     // 🏴‍☠️ pirate
    "\\u{1F3F3}\\u{FE0F}?\\u{200D}\\u{1F308}",              // 🏳️‍🌈 rainbow
    "\\u{1F3F3}\\u{FE0F}?\\u{200D}\\u{26A7}\\u{FE0F}?",     // 🏳️‍⚧️ transgender
    "\\u{1F3F3}\\u{FE0F}?",                                  // 🏳️ white
    "\\u{1F3F4}",                                             // 🏴 black
    "[\\u{1F1E6}-\\u{1F1FF}]{2}",                            // country & region flags
    "[\\u{1F3C1}\\u{1F6A9}\\u{1F38C}]",                      // 🏁 🚩 🎌
  ].join("|"), "gu");
  const flagsIn = (s) => (s ? s.match(FLAG_RE) || [] : []);
  // Sites differ on the invisible variation selector (U+FE0F); ignore it when comparing flags.
  const normFlag = (s) => String(s).replace(/️/g, "");
  const isFlag = (s) => { const m = flagsIn(s); return m.length > 0 && normFlag(m.join("")) === normFlag(s); };
  // Flags drawn by the bundled flag font (countries + subdivisions). Others use the system emoji font.
  const COUNTRY_FLAG_RE = /^(?:[\u{1F1E6}-\u{1F1FF}]{2}|\u{1F3F4}[\u{E0061}-\u{E007A}]+\u{E007F})$/u;
  const isCountryFlag = (s) => COUNTRY_FLAG_RE.test(s);

  const DEFAULTS = {
    version: 2,
    enabled: true,
    openFollowing: false,
    hideTrendsPanel: false,
    hideTodaysNews: false,
    rules: [],
  };

  // Rule shape:
  // { id, on, title, kind: "text"|"domain"|"label"|"trend", fields?: ["name","bio","location","text"],
  //   op?: "flags"|"anyflag"|"contains"|"regex", values: [], action: "collapse"|"hide"|"blur" }
  const KINDS = {
    text: "Text match",
    domain: "Linked sites",
    label: "Sensitive content",
    trend: "Trends",
  };
  const FIELDS = { name: "Display name", bio: "Bio", location: "Location", text: "Post text" };
  const OPS = {
    flags: "has one of these flags",
    anyflag: "has any flag",
    contains: "contains any of",
    regex: "matches a regex",
  };
  const LABELS = {
    adult: "Media labelled nudity / adult",
    violence: "Media labelled graphic violence",
    other: "Media labelled sensitive (other)",
    account: "Accounts X marks as sensitive",
    possibly: "Anything flagged “possibly sensitive” (broad)",
  };
  const ACTIONS = { collapse: "Collapse", blur: "Blur", hide: "Hide completely" };

  const uid = () => Math.random().toString(36).slice(2, 10);

  // X (and many sites) draw emoji as Twemoji <img>s. Recover the emoji from an image URL like .../1f1eb-1f1f7.svg
  function emojiFromSrc(src) {
    const m = /\/(?:emoji\/v2\/svg|twemoji[^"']*?\/(?:svg|72x72))\/([0-9a-f]+(?:-[0-9a-f]+)*)\.(?:svg|png)/i.exec(src || "");
    if (!m) return "";
    try { return String.fromCodePoint(...m[1].split("-").map((h) => parseInt(h, 16))); } catch { return ""; }
  }

  // Text of a DOM node with emoji images turned back into emoji characters.
  function textWithEmoji(node) {
    let out = "";
    const walk = (n) => {
      if (n.nodeType === 3) out += n.nodeValue;
      else if (n.nodeName === "IMG") out += n.getAttribute("alt") || emojiFromSrc(n.getAttribute("src"));
      else n.childNodes.forEach(walk);
    };
    walk(node);
    return out;
  }

  function normDomain(v) {
    return String(v || "").trim().toLowerCase()
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
      .replace(/^www\./, "")
      .split(/[\/?#:\s…]/)[0]
      .replace(/\.$/, "");
  }

  const PRESETS = {
    flags: () => ({ title: "Flags in name or bio", kind: "text", fields: ["name", "bio"], op: "flags", values: [], action: "collapse" }),
    words: () => ({ title: "Words in posts", kind: "text", fields: ["text"], op: "contains", values: [], action: "collapse" }),
    regex: () => ({ title: "Regex", kind: "text", fields: ["text"], op: "regex", values: [], action: "collapse" }),
    domain: () => ({ title: "Blocked sites", kind: "domain", values: [], action: "collapse" }),
    label: () => ({ title: "Sensitive content", kind: "label", values: ["adult", "violence"], action: "blur" }),
    trend: () => ({ title: "Trend keywords", kind: "trend", op: "contains", values: [], action: "hide" }),
  };
  const newRule = (preset) => ({ id: uid(), on: true, ...PRESETS[preset]() });

  // Convert v1.x settings (chrome.storage.sync) into rules.
  function migrate(old) {
    old = old || {};
    const action = old.mode === "hide" ? "hide" : "collapse";
    const fields = ["name", ...(old.checkBio !== false ? ["bio"] : []), ...(old.checkLocation ? ["location"] : [])];
    const items = Array.isArray(old.items) ? old.items : [];
    const flags = items.filter(isFlag);
    const words = items.filter((i) => i && !isFlag(i));
    const rules = [];
    if (flags.length) rules.push({ id: uid(), on: true, title: "Blocked flags", kind: "text", fields, op: "flags", values: flags, action });
    if (old.anyFlag) rules.push({ id: uid(), on: true, title: "Any flag", kind: "text", fields, op: "anyflag", values: [], action });
    if (words.length) rules.push({ id: uid(), on: true, title: "Blocked words & emoji", kind: "text", fields, op: "contains", values: words, action });
    const labels = [["nsfwAdult", "adult"], ["nsfwViolence", "violence"], ["nsfwOther", "other"], ["nsfwAccounts", "account"], ["nsfwPossibly", "possibly"]]
      .filter(([k]) => old[k]).map(([, v]) => v);
    if (labels.length) rules.push({ id: uid(), on: true, title: "Sensitive content", kind: "label", values: labels, action });
    if (Array.isArray(old.trendItems) && old.trendItems.length)
      rules.push({ id: uid(), on: true, title: "Trend keywords", kind: "trend", op: "contains", values: old.trendItems, action: "hide" });
    return { ...DEFAULTS, enabled: old.enabled !== false, hideTrendsPanel: !!old.hideTrendsPanel, rules };
  }

  // Settings live in chrome.storage.local (no 8 KB-per-item limit like sync).
  async function load() {
    const local = await api.storage.local.get(null);
    if (local.version === 2) return { ...DEFAULTS, ...local };
    let old = {};
    try { old = await api.storage.sync.get(null); } catch {}
    const s = migrate(old);
    await api.storage.local.set(s);
    return s;
  }

  return { api, emojiFromSrc, textWithEmoji, FLAG_RE, flagsIn, normFlag, isCountryFlag, isFlag, DEFAULTS, KINDS, FIELDS, OPS, LABELS, ACTIONS, PRESETS, newRule, normDomain, migrate, load, uid };
})();
