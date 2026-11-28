(() => {
  let settings = { ...FH.DEFAULTS };
  let postRules = [];
  let trendRules = [];

  const WHERE = { name: "name", bio: "bio", location: "location", text: "post" };
  const LABEL_TEXT = { adult: "adult content", violence: "graphic violence", other: "sensitive media", possibly: "possibly sensitive", account: "sensitive account" };

  // ---------- Rules ----------
  function compile() {
    const compiled = (settings.rules || []).filter((r) => r && r.on).map((r) => {
      const c = { ...r, values: Array.isArray(r.values) ? r.values : [] };
      if (c.op === "flags") c.set = new Set(c.values.map(FH.normFlag));
      if (c.op === "contains") c.terms = c.values.map((v) => String(v).toLowerCase()).filter(Boolean);
      if (c.op === "regex") c.res = c.values.map((v) => { try { return new RegExp(v, "iu"); } catch { return null; } }).filter(Boolean);
      if (c.kind === "domain") c.doms = c.values.map(FH.normDomain).filter(Boolean);
      if (c.kind === "label") c.labels = new Set(c.values);
      return c;
    });
    postRules = compiled.filter((c) => c.kind !== "trend");
    trendRules = compiled.filter((c) => c.kind === "trend");
  }

  function matchText(c, s) {
    if (!s) return null;
    switch (c.op) {
      case "flags": return FH.flagsIn(s).find((f) => c.set.has(FH.normFlag(f))) || null;
      case "anyflag": return FH.flagsIn(s)[0] || null;
      case "contains": { const l = s.toLowerCase(); return c.terms.find((t) => l.includes(t)) || null; }
      case "regex": for (const re of c.res) { const m = s.match(re); if (m && m[0]) return `“${m[0].slice(0, 40)}”`; } return null;
    }
    return null;
  }

  function matchDomain(c, domains) {
    for (const d of domains) for (const v of c.doms) if (d === v || d.endsWith("." + v)) return v;
    return null;
  }

  function matchLabel(c, ids, user) {
    for (const id of ids) {
      const t = tweets.get(id);
      if (!t) continue;
      for (const k of ["adult", "violence", "other", "possibly"]) if (c.labels.has(k) && t[k]) return LABEL_TEXT[k];
    }
    if (c.labels.has("account") && user?.sensitive) return LABEL_TEXT.account;
    return null;
  }

  // ---------- Caches fed by inject.js from X's own API responses ----------
  const MAX = 5000;
  const users = new Map();  // lowercased handle -> { bio, loc, sensitive }
  const tweets = new Map(); // post id -> { possibly, adult, violence, other, domains }
  const put = (map, k, v) => { map.delete(k); map.set(k, v); while (map.size > MAX) map.delete(map.keys().next().value); };

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.data?.source !== "x-flag-filter") return;
    const changedUsers = new Set(), changedIds = new Set();
    for (const u of e.data.users || []) {
      if (!u || typeof u.handle !== "string") continue;
      const k = u.handle.toLowerCase();
      put(users, k, { bio: String(u.bio || ""), loc: String(u.loc || ""), sensitive: !!u.sensitive });
      changedUsers.add(k);
    }
    for (const t of e.data.tweets || []) {
      if (!t || !t.id) continue;
      const id = String(t.id);
      put(tweets, id, { ...(tweets.get(id) || {}), ...t });
      changedIds.add(id);
    }
    if (settings.enabled && (changedUsers.size || changedIds.size)) recheck(changedUsers, changedIds);
  });

  // ---------- DOM helpers ----------
  const textWithEmoji = FH.textWithEmoji;

  function getHandle(nameEl) {
    for (const a of nameEl.querySelectorAll("a[href]")) {
      const m = /^\/([A-Za-z0-9_]{1,15})$/.exec(a.getAttribute("href"));
      if (m) return m[1].toLowerCase();
    }
    return null;
  }

  // All post ids referenced in an article (the post itself plus any quoted post).
  function getIds(article) {
    const ids = new Set();
    article.querySelectorAll('a[href*="/status/"]').forEach((a) => {
      const m = /\/status\/(\d+)/.exec(a.getAttribute("href"));
      if (m) ids.add(m[1]);
    });
    if (!ids.size) { const m = /\/status\/(\d+)/.exec(location.pathname); if (m) ids.add(m[1]); }
    return [...ids];
  }

  const IGNORE_HOST = /(^|\.)(x\.com|twitter\.com|twimg\.com)$/;
  function domainsFor(article, ids) {
    const out = new Set();
    for (const id of ids) for (const d of tweets.get(id)?.domains || []) out.add(d);
    // DOM fallback: links show their destination as text ("example.com/page…") even though href is t.co.
    article.querySelectorAll("a[href]").forEach((a) => {
      const href = a.getAttribute("href") || "";
      if (!/^https?:\/\//i.test(href)) return;
      let host = FH.normDomain(href);
      if (host === "t.co") {
        const t = a.textContent.trim();
        host = /^(https?:\/\/)?[^\s@#/]+\.[a-z]{2,}/i.test(t) ? FH.normDomain(t) : "";
      }
      if (host && host !== "t.co" && !IGNORE_HOST.test(host)) out.add(host);
    });
    return out;
  }

  // ---------- Posts ----------
  function evaluate(article, nameEl, handle, ids) {
    const user = handle ? users.get(handle) : null;
    let name, text, domains;
    const get = (f) => {
      if (f === "name") return (name ??= textWithEmoji(nameEl.querySelector("a[href]") || nameEl));
      if (f === "text") return (text ??= [...article.querySelectorAll('[data-testid="tweetText"]')].map(textWithEmoji).join("\n"));
      if (f === "bio") return user?.bio || "";
      if (f === "location") return user?.loc || "";
      return "";
    };
    for (const c of postRules) {
      let m = null;
      if (c.kind === "text") {
        for (const f of c.fields || []) { const hit = matchText(c, get(f)); if (hit) { m = `${hit} in ${WHERE[f]}`; break; } }
      } else if (c.kind === "domain") {
        const hit = matchDomain(c, (domains ??= domainsFor(article, ids)));
        if (hit) m = `link to ${hit}`;
      } else if (c.kind === "label") {
        m = matchLabel(c, ids, user);
      }
      if (m) return { action: c.action || "collapse", label: m + (c.title ? ` · ${c.title}` : "") };
    }
    return null;
  }

  function apply(article, action, label) {
    article.dataset.fhMatched = "1";
    if (action === "hide") {
      (article.closest('[data-testid="cellInnerDiv"]') || article).classList.add("fh-hidden");
      return;
    }
    const cls = action === "blur" ? "fh-blurred" : "fh-hidden";
    const bar = document.createElement("div");
    bar.className = "fh-bar";
    const text = document.createElement("span");
    text.textContent = `${action === "blur" ? "Blurred" : "Post hidden"} · ${label}`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Show";
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      article.classList.remove(cls);
      article.dataset.fhRevealed = "1";
      bar.remove();
    });
    bar.append(text, btn);
    article.classList.add(cls);
    article.before(bar);
  }

  function check(article) {
    article.dataset.fhChecked = "1";
    if (!settings.enabled || article.dataset.fhRevealed || article.dataset.fhMatched) return;
    const nameEl = article.querySelector('[data-testid="User-Name"]');
    if (!nameEl) { delete article.dataset.fhChecked; return; } // not rendered yet; retry later
    const handle = getHandle(nameEl);
    const ids = getIds(article);
    if (handle) article.dataset.fhHandle = handle;
    article.dataset.fhIds = ids.join(",");

    const hit = evaluate(article, nameEl, handle, ids);
    if (hit) apply(article, hit.action, hit.label);
  }

  // ---------- Trends ----------
  function checkTrend(trend) {
    trend.dataset.fhChecked = "1";
    if (!settings.enabled || !trendRules.length) return;
    const text = textWithEmoji(trend);
    if (trendRules.some((c) => matchText(c, text))) {
      (trend.closest('[data-testid="cellInnerDiv"]') || trend).classList.add("fh-hidden");
    }
  }

  function hideBox(section) {
    if (!section || section.dataset.fhPanel) return;
    section.dataset.fhPanel = "1";
    // Hide the bordered box around the section too, if the section is its only content.
    const box = section.parentElement?.children.length === 1 ? section.parentElement : section;
    box.classList.add("fh-hidden");
    box.dataset.fhPanelBox = "1";
  }

  const NEWS_TITLE = /^\s*today[’']?s news\s*$/i;
  function hideSidebarPanels() {
    if (!settings.enabled) return;
    const side = document.querySelector('[data-testid="sidebarColumn"]');
    if (!side) return;
    if (settings.hideTrendsPanel) {
      side.querySelectorAll('[data-testid="trend"]').forEach((t) => hideBox(t.closest("section")));
    }
    if (settings.hideTodaysNews) {
      // "Today's News": a sidebar module of story links (/i/trending/<id>), titled "Today’s News".
      side.querySelectorAll("section:not([data-fh-panel])").forEach((s) => {
        if (s.querySelector('[data-testid="trend"]')) return; // that's "What's happening"
        const heading = s.querySelector('h2, [role="heading"]');
        if ((heading && NEWS_TITLE.test(heading.textContent)) || s.querySelector('a[href^="/i/trending/"]')) hideBox(s);
      });
      // Fallback if the module isn't wrapped in a <section>: hide the heading's nearest bordered container.
      side.querySelectorAll('h2, [role="heading"]').forEach((h) => {
        if (!NEWS_TITLE.test(h.textContent) || h.closest("[data-fh-panel]")) return;
        let box = h;
        while (box.parentElement && box.parentElement !== side && !box.parentElement.querySelector(":scope > * ~ *")) box = box.parentElement;
        hideBox(box.parentElement && box.parentElement !== side ? box.parentElement : box);
      });
    }
  }

  // ---------- Layout: Following tab ----------
  // Switch Home to the Following tab (second tab) once each time you arrive on /home.
  let lastPath = null;
  let wantFollowing = false;
  function routeCheck() {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      wantFollowing = lastPath === "/home";
    }
    if (!wantFollowing || !settings.enabled || !settings.openFollowing) return;
    const tabs = document.querySelectorAll('[data-testid="primaryColumn"] [role="tablist"] [role="tab"]');
    if (tabs.length < 2) return;
    wantFollowing = false;
    if (tabs[1].getAttribute("aria-selected") !== "true") tabs[1].click();
  }

  // ---------- Loop ----------
  function scan() {
    routeCheck();
    document.querySelectorAll('article[data-testid="tweet"]:not([data-fh-checked])').forEach(check);
    document.querySelectorAll('[data-testid="trend"]:not([data-fh-checked])').forEach(checkTrend);
    hideSidebarPanels();
  }

  // Re-evaluate posts whose author/post data just arrived.
  function recheck(handles, ids) {
    document.querySelectorAll('article[data-testid="tweet"][data-fh-checked]:not([data-fh-matched])').forEach((a) => {
      const hit = handles.has(a.dataset.fhHandle) || (a.dataset.fhIds || "").split(",").some((id) => ids.has(id));
      if (hit) delete a.dataset.fhChecked;
    });
    scan();
  }

  function resetAll() {
    document.querySelectorAll(".fh-bar").forEach((b) => b.remove());
    document.querySelectorAll(".fh-hidden, .fh-blurred").forEach((e) => e.classList.remove("fh-hidden", "fh-blurred"));
    document.querySelectorAll("[data-fh-checked], [data-fh-revealed], [data-fh-matched], [data-fh-panel], [data-fh-panel-box]").forEach((e) => {
      for (const k of ["fhChecked", "fhRevealed", "fhMatched", "fhPanel", "fhPanelBox"]) delete e.dataset[k];
    });
    scan();
  }

  let queued = false;
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; scan(); });
  });

  const start = () => {
    scan();
    observer.observe(document.body, { childList: true, subtree: true });
  };

  FH.load().then((s) => {
    settings = s;
    compile();
    if (document.body) start();
    else document.addEventListener("DOMContentLoaded", start, { once: true });
  });

  FH.api.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const [k, { newValue }] of Object.entries(changes)) settings[k] = newValue ?? FH.DEFAULTS[k];
    compile();
    resetAll();
  });
})();
