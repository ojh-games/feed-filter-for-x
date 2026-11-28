// Runs in the page's own context (MAIN world). Reads the JSON X already downloads for timelines,
// pulls out user bios/locations, post sensitivity labels, and linked domains,
// and hands them to content.js. Makes no extra network requests.
(() => {
  const TAG = "x-flag-filter";
  const isApi = (url) => /\/i\/api\/|\/graphql\//.test(String(url || ""));

  const hostOf = (u) => {
    try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : "https://" + u).hostname.toLowerCase().replace(/^www\./, ""); }
    catch { return ""; }
  };

  function extract(data) {
    const users = new Map();
    const tweets = new Map();
    const seen = new WeakSet();

    const visit = (o, depth) => {
      if (!o || typeof o !== "object" || depth > 60 || seen.has(o)) return;
      seen.add(o);
      if (Array.isArray(o)) { for (const v of o) visit(v, depth + 1); return; }

      // ---- Posts ----
      // GraphQL: { __typename: "Tweet", rest_id, legacy: { full_text, possibly_sensitive, entities, extended_entities }, card, note_tweet }
      // Older:   { id_str, full_text, possibly_sensitive, entities, extended_entities }
      const tid =
        o.rest_id && (o.__typename === "Tweet" || (o.legacy && "full_text" in o.legacy)) ? String(o.rest_id) :
        o.id_str && "full_text" in o ? String(o.id_str) : null;
      if (tid) {
        const L = o.legacy || o;
        const media = [...(L.extended_entities?.media || []), ...(L.entities?.media || [])];
        let adult = false, violence = false, other = false;
        for (const m of media) {
          const w = m?.sensitive_media_warning;
          if (w) { adult ||= !!w.adult_content; violence ||= !!w.graphic_violence; other ||= !!w.other; }
        }
        const domains = new Set();
        const urls = [...(L.entities?.urls || []), ...(o.note_tweet?.note_tweet_results?.result?.entity_set?.urls || [])];
        for (const u of urls) { const h = hostOf(u?.expanded_url || ""); if (h) domains.add(h); }
        const bv = o.card?.legacy?.binding_values || o.card?.binding_values;
        if (Array.isArray(bv)) {
          for (const b of bv) if (b?.key === "vanity_url" || b?.key === "domain") {
            const h = hostOf(b.value?.string_value || ""); if (h) domains.add(h);
          }
        }
        tweets.set(tid, { id: tid, possibly: !!L.possibly_sensitive, adult, violence, other, domains: [...domains] });
      }

      // ---- Users ----
      // GraphQL (newer): { __typename: "User", core: { screen_name }, legacy: { description }, location: { location } }
      // Older:           { screen_name, description, location }
      const handle = o.core?.screen_name ?? o.legacy?.screen_name ?? (typeof o.screen_name === "string" ? o.screen_name : null);
      if (handle && !tid && (o.__typename === "User" || o.screen_name || o.legacy)) {
        const L = o.legacy || o;
        const bio = o.legacy?.description ?? o.profile_bio?.description ?? (typeof o.description === "string" ? o.description : null);
        const loc = (typeof o.location === "object" ? o.location?.location : null) ?? o.legacy?.location ??
          (typeof o.location === "string" ? o.location : null);
        const sensitive = !!L.possibly_sensitive || L.profile_interstitial_type === "sensitive_media" ||
          o.profile_interstitial_type === "sensitive_media";
        if (bio != null || loc != null || sensitive) {
          const prev = users.get(handle) || {};
          users.set(handle, { handle, bio: bio ?? prev.bio ?? "", loc: loc ?? prev.loc ?? "", sensitive: sensitive || !!prev.sensitive });
        }
      }

      for (const k in o) visit(o[k], depth + 1);
    };

    visit(data, 0);
    return { users: [...users.values()], tweets: [...tweets.values()] };
  }

  function handle(data) {
    try {
      const { users, tweets } = extract(data);
      if (users.length || tweets.length) window.postMessage({ source: TAG, users, tweets }, window.location.origin);
    } catch {}
  }

  // XHR (what X's web app mostly uses)
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__fhUrl = url;
    return open.apply(this, arguments);
  };
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    if (isApi(this.__fhUrl)) {
      this.addEventListener("load", () => {
        try {
          if (this.responseType === "json") handle(this.response);
          else if (this.responseType === "" || this.responseType === "text") handle(JSON.parse(this.responseText));
        } catch {}
      });
    }
    return send.apply(this, arguments);
  };

  // fetch, just in case
  const origFetch = window.fetch;
  window.fetch = async function (input, init) {
    const res = await origFetch.apply(this, arguments);
    try {
      const url = typeof input === "string" ? input : input?.url;
      if (isApi(url)) res.clone().json().then(handle).catch(() => {});
    } catch {}
    return res;
  };
})();
