const TOGGLES = ["enabled", "openFollowing", "hideTrendsPanel", "hideTodaysNews"];

const CODES = ("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET EU FI FJ FK FM FO FR " +
  "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
  "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT " +
  "MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
  "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG " +
  "UM UN US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW").split(" ");
const toFlag = (cc) => String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
const subFlag = (tag) => "\u{1F3F4}" + String.fromCodePoint(...[...tag].map((c) => 0xe0000 + c.charCodeAt(0))) + "\u{E007F}";
let regionName = (cc) => cc;
try { const dn = new Intl.DisplayNames(["en"], { type: "region" }); regionName = (cc) => dn.of(cc) || cc; } catch {}
const OTHER_FLAGS = [
  { e: "🏳️‍🌈", name: "Rainbow flag", kw: "pride lgbt lgbtq gay rainbow" },
  { e: "🏳️‍⚧️", name: "Transgender flag", kw: "trans transgender pride lgbt" },
  { e: "🏴‍☠️", name: "Pirate flag", kw: "pirate jolly roger skull" },
  { e: "🏳️", name: "White flag", kw: "white surrender" },
  { e: "🏴", name: "Black flag", kw: "black" },
  { e: "🏁", name: "Chequered flag", kw: "checkered chequered racing finish" },
  { e: "🚩", name: "Triangular flag", kw: "red flag triangular" },
  { e: "🎌", name: "Crossed flags", kw: "crossed japan" },
].map((f) => ({ ...f, cc: "", group: "other" }));

const FLAGS = [
  ...OTHER_FLAGS,
  ...[
    ...CODES.map((cc) => ({ e: toFlag(cc), name: regionName(cc), cc })),
    { e: subFlag("gbeng"), name: "England", cc: "GB-ENG" },
    { e: subFlag("gbsct"), name: "Scotland", cc: "GB-SCT" },
    { e: subFlag("gbwls"), name: "Wales", cc: "GB-WLS" },
  ].map((f) => ({ ...f, kw: "", group: "country" })).sort((a, b) => a.name.localeCompare(b.name)),
];
const flagName = new Map(FLAGS.map((f) => [FH.normFlag(f.e), f.name]));
// Same flag with or without the invisible U+FE0F → the picker's version.
const canonFlag = new Map(FLAGS.map((f) => [FH.normFlag(f.e), f.e]));
const canon = (e) => canonFlag.get(FH.normFlag(e)) || e;
const nameOf = (v) => flagName.get(FH.normFlag(v));

// Show a flag in the right font: bundled flag font for countries (Windows has none), system emoji font otherwise.
const flagSpan = (e, cls = "") => el("span", { class: (FH.isCountryFlag(e) ? "cf " : "emo ") + cls }, e);

let state = { ...FH.DEFAULTS };
let openPicker = null; // rule id whose flag picker is open
let pickerQuery = "";
const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e[k] = v;
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k);
  return e;
}

function flash(msg) {
  $("status").textContent = msg;
  clearTimeout(flash.t);
  flash.t = setTimeout(() => ($("status").textContent = ""), 1400);
}

function persist(patch) {
  Object.assign(state, patch);
  chrome.storage.local.set(patch, () => flash(chrome.runtime.lastError ? "Couldn’t save: " + chrome.runtime.lastError.message : "Saved"));
}
const saveRules = () => persist({ rules: state.rules });
let saveTimer;
const saveRulesSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveRules, 400); };

// ---------- Rule cards ----------
const placeholderFor = (r) =>
  r.kind === "domain" ? "example.com (commas for several)" :
  r.op === "regex" ? "Pattern, e.g. \\b(crypto|airdrop)\\b" :
  r.op === "flags" ? "Search flags (e.g. France, FR, pride) or paste flags" :
  "Word, phrase or emoji (commas for several)";

const matchFlags = (q) => {
  q = q.trim().toLowerCase();
  if (!q) return FLAGS;
  return FLAGS.filter((f) => f.name.toLowerCase().includes(q) || (f.cc && (f.cc.toLowerCase() === q || f.cc.toLowerCase().startsWith(q + "-"))) ||
    (f.kw && f.kw.split(" ").some((k) => k.startsWith(q) || (q.includes(" ") && f.kw.includes(q)))));
};

// A name, code or keyword ("France", "fr", "gb-sct", "pride") → its flag, if it's unambiguous.
function resolveFlag(tok) {
  const t = tok.trim().toLowerCase();
  if (!t) return null;
  const exact = FLAGS.find((f) => f.name.toLowerCase() === t || (f.cc && f.cc.toLowerCase() === t));
  if (exact) return exact.e;
  const partial = matchFlags(t);
  return partial.length === 1 ? partial[0].e : null;
}

function addValues(r, raw) {
  let vals;
  if (r.op === "regex") {
    vals = [raw.trim()].filter(Boolean);
    try { new RegExp(vals[0], "iu"); } catch (e) { alert("That regex isn’t valid:\n" + e.message); return false; }
  } else if (r.op === "flags") {
    const unknown = [];
    vals = raw.split(",").flatMap((tok) => {
      const flags = FH.flagsIn(tok).map(canon);
      if (flags.length) return flags;
      const f = resolveFlag(tok);
      if (f) return [f];
      if (tok.trim()) unknown.push(tok.trim());
      return [];
    });
    if (unknown.length && !vals.length) {
      const hits = matchFlags(raw);
      if (hits.length === 1) vals = [hits[0].e];
      else { alert(`Couldn’t find a single country for “${unknown.join(", ")}”. Click one in the list below instead.`); return false; }
    } else if (unknown.length) alert(`Added the others, but couldn’t find: ${unknown.join(", ")}`);
  } else {
    vals = raw.split(",").map((v) => v.trim());
    if (r.kind === "domain") vals = vals.map(FH.normDomain);
  }
  vals = vals.filter(Boolean);
  if (!vals.length) return false;
  if (r.op === "flags") {
    const have = new Set(r.values.map(FH.normFlag));
    vals = vals.filter((v) => !have.has(FH.normFlag(v)) && have.add(FH.normFlag(v)));
  }
  r.values = [...new Set([...r.values, ...vals])];
  return true;
}

// Pasting from X (or any page that draws emoji as images) gives HTML with <img alt="🇫🇷">; plain text would lose them.
function pasteWithEmoji(e) {
  const html = e.clipboardData?.getData("text/html");
  if (!html || !/<img/i.test(html)) return;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const text = FH.textWithEmoji(doc.body).replace(/\s+/g, " ").trim();
  if (!text) return;
  e.preventDefault();
  const t = e.target;
  t.setRangeText(text, t.selectionStart ?? t.value.length, t.selectionEnd ?? t.value.length, "end");
  t.dispatchEvent(new Event("input"));
}

function ruleCard(r, i) {
  const rerender = () => { saveRules(); renderRules(); };
  const card = el("div", { class: "rule" + (r.on ? "" : " off") });

  // Header
  card.append(el("div", { class: "rule-head" },
    el("input", { type: "checkbox", checked: r.on, title: "Rule on/off", onchange: (e) => { r.on = e.target.checked; rerender(); } }),
    el("input", { type: "text", class: "title", value: r.title || "", placeholder: "Untitled rule",
      oninput: (e) => { r.title = e.target.value; saveRulesSoon(); } }),
    el("span", { class: "badge" }, FH.KINDS[r.kind] || r.kind),
    el("button", { class: "icon", title: "Move up", disabled: i === 0,
      onclick: () => { [state.rules[i - 1], state.rules[i]] = [state.rules[i], state.rules[i - 1]]; rerender(); } }, "↑"),
    el("button", { class: "icon", title: "Move down", disabled: i === state.rules.length - 1,
      onclick: () => { [state.rules[i + 1], state.rules[i]] = [state.rules[i], state.rules[i + 1]]; rerender(); } }, "↓"),
    el("button", { class: "icon danger", title: "Delete rule",
      onclick: () => { if (confirm(`Delete “${r.title || "Untitled rule"}”?`)) { state.rules.splice(i, 1); rerender(); } } }, "Delete"),
  ));

  // Where to look
  if (r.kind === "text") {
    card.append(el("div", { class: "field" }, el("span", { class: "k" }, "Look in"),
      Object.entries(FH.FIELDS).map(([f, label]) => el("label", {},
        el("input", { type: "checkbox", checked: (r.fields || []).includes(f), onchange: (e) => {
          const set = new Set(r.fields || []); e.target.checked ? set.add(f) : set.delete(f); r.fields = [...set]; rerender();
        } }), label)),
    ));
  }

  // Condition
  if (r.kind === "text" || r.kind === "trend") {
    const ops = r.kind === "trend" ? ["contains", "regex"] : Object.keys(FH.OPS);
    card.append(el("div", { class: "field" }, el("span", { class: "k" }, "Match if"),
      el("select", { onchange: (e) => { r.op = e.target.value; if (r.op !== "flags") openPicker = null; rerender(); } },
        ops.map((op) => el("option", { value: op, selected: r.op === op }, FH.OPS[op])))));
  }

  // Values
  if (r.kind === "label") {
    card.append(el("div", { class: "field", style: "align-items:flex-start" }, el("span", { class: "k" }, "Hide"),
      el("div", { class: "stack" }, Object.entries(FH.LABELS).map(([k, label]) => el("label", {},
        el("input", { type: "checkbox", checked: r.values.includes(k), onchange: (e) => {
          const set = new Set(r.values); e.target.checked ? set.add(k) : set.delete(k); r.values = [...set]; rerender();
        } }), label)))));
  } else if (r.op !== "anyflag") {
    const chips = el("div", { class: "chips" },
      r.values.length ? r.values.map((v) => el("span", { class: "chip" }, ...(nameOf(v) ? [flagSpan(v), " " + nameOf(v)] : [v]),
        el("button", { class: "x", title: "Remove", onclick: () => { r.values = r.values.filter((x) => x !== v); rerender(); } }, "×")))
        : el("span", { class: "empty" }, "Nothing added yet."));
    const isFlags = r.op === "flags";
    const input = el("input", { type: "text", placeholder: placeholderFor(r), "data-rule": r.id, onpaste: pasteWithEmoji });
    const add = () => {
      if (input.value.trim() && addValues(r, input.value)) { pickerQuery = ""; rerender(); refocus(r.id); }
    };
    input.onkeydown = (e) => { if (e.key === "Enter") add(); };

    let picker = null;
    const pickBtn = isFlags && el("button", { onclick: () => { openPicker = openPicker === r.id ? null : r.id; renderRules(); } },
      openPicker === r.id ? "Hide list" : "Browse flags");
    if (isFlags) {
      picker = flagPicker(r);
      picker.node.hidden = openPicker !== r.id;
      if (openPicker === r.id) input.value = pickerQuery;
      // Typing searches the list; pasting or typing a flag emoji adds it straight away.
      input.oninput = () => {
        if (FH.flagsIn(input.value).length) { add(); return; }
        pickerQuery = input.value;
        if (openPicker !== r.id) { openPicker = r.id; picker.node.hidden = false; pickBtn.textContent = "Hide list"; }
        picker.fill();
      };
    }
    card.append(chips, el("div", { class: "row" }, input,
      el("button", { class: "primary", onclick: add }, "Add"),
      pickBtn,
      r.values.length > 0 && el("button", { class: "danger", onclick: () => { if (confirm("Remove all values from this rule?")) { r.values = []; rerender(); } } }, "Clear"),
    ));
    if (picker) card.append(picker.node);
  }

  // Action
  if (r.kind !== "trend") {
    card.append(el("div", { class: "field" }, el("span", { class: "k" }, "Then"),
      el("select", { onchange: (e) => { r.action = e.target.value; rerender(); } },
        Object.entries(FH.ACTIONS).map(([a, label]) => el("option", { value: a, selected: r.action === a }, label)))));
  }

  if (r.kind === "text" && !(r.fields || []).length) card.append(el("p", { class: "hint" }, "Pick at least one place to look, or this rule won’t match anything."));
  return card;
}

function flagPicker(r) {
  const grid = el("div", { class: "grid" });
  const fill = () => {
    const hits = matchFlags(pickerQuery);
    const have = new Set(r.values.map(FH.normFlag));
    const btn = (f) => el("button", {
      class: "flag" + (have.has(FH.normFlag(f.e)) ? " on" : ""), title: f.name, onclick: () => {
        const n = FH.normFlag(f.e);
        r.values = have.has(n) ? r.values.filter((v) => FH.normFlag(v) !== n) : [...r.values, f.e];
        saveRules(); renderRules(); refocus(r.id);
      } }, flagSpan(f.e, "e"), f.name);
    const other = hits.filter((f) => f.group === "other");
    const countries = hits.filter((f) => f.group === "country");
    grid.replaceChildren(
      ...(other.length ? [el("div", { class: "group" }, "Other flags"), ...other.map(btn)] : []),
      ...(countries.length ? [el("div", { class: "group" }, "Countries & regions"), ...countries.map(btn)] : []),
      ...(hits.length ? [] : [el("span", { class: "empty" }, "No flags match.")]),
    );
  };
  fill();
  return { node: el("div", { class: "picker" }, grid), fill };
}

// Keep typing focus in a rule's input after a re-render.
function refocus(id) {
  const input = document.querySelector(`input[data-rule="${id}"]`);
  if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
}

function renderRules() {
  const box = $("rules");
  box.replaceChildren(...(state.rules.length ? state.rules.map(ruleCard) :
    [el("p", { class: "empty", style: "margin:0 0 12px" }, "No rules yet. Add one below.")]));
}

function render() {
  for (const k of TOGGLES) $(k).checked = !!state[k];
  renderRules();
}

// ---------- Wiring ----------
for (const k of TOGGLES) $(k).onchange = (e) => persist({ [k]: e.target.checked });

document.querySelectorAll("[data-preset]").forEach((b) => (b.onclick = () => {
  const r = FH.newRule(b.dataset.preset);
  state.rules.push(r);
  if (r.op === "flags") openPicker = r.id;
  saveRules();
  renderRules();
  $("rules").lastElementChild?.scrollIntoView({ behavior: "smooth", block: "center" });
}));

$("export").onclick = () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const a = el("a", { href: URL.createObjectURL(blob), download: "feed-filter-for-x-settings.json" });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$("import").onclick = () => $("importFile").click();
$("importFile").onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!data || !Array.isArray(data.rules)) throw new Error("No rules found in this file.");
    const rules = data.rules.filter((r) => r && FH.KINDS[r.kind]).map((r) => ({ ...r, id: FH.uid(), values: Array.isArray(r.values) ? r.values : [] }));
    const mode = confirm(`Found ${rules.length} rule(s).\n\nOK = add them to your rules\nCancel = replace all your settings`) ? "add" : "replace";
    if (mode === "add") persist({ rules: [...state.rules, ...rules] });
    else {
      const next = { ...FH.DEFAULTS };
      for (const k of TOGGLES) if (typeof data[k] === "boolean") next[k] = data[k];
      next.rules = rules;
      persist(next);
    }
    render();
  } catch (err) {
    alert("Couldn’t import: " + err.message);
  }
};

FH.load().then((s) => { state = s; render(); });
