(() => {
  const api = globalThis.browser ?? chrome;
  const playback = () => location.pathname === "/watch";
  function listId() {
    const id = new URL(location.href).searchParams.get("list");
    if (playback()) return id === "WL" ? "watch:WL" : null;
    return location.pathname === "/playlist" ? id : null;
  }
  const browse = () => document.querySelector('ytd-browse[page-subtype="playlist"]:not([hidden])');
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let mounted, job, request, archive, downloadStatus;
  const panel = document.createElement("aside");
  panel.id = "playlistprism";
  panel.setAttribute("aria-label", "PlaylistPrism");

  function element(tag, label, parent = panel) {
    const el = document.createElement(tag);
    el.textContent = label;
    parent.append(el);
    return el;
  }
  function control(label, onClick, parent) {
    const button = element("button", label, parent);
    button.type = "button";
    button.addEventListener("click", (e) => {
      if (e.isTrusted) onClick();
    });
    return button;
  }
  function reset() {
    archive = null;
    downloadStatus = "";
    panel.classList.remove("prism-expanded");
    panel.replaceChildren();
    const star = control("Summarize with LLM", () => begin());
    star.className = "prism-start";
    star.title = "Read the full transcripts of this playlist. Choose ChatGPT or Claude in extension options.";
  }
  function card(title, detail) {
    panel.classList.add("prism-expanded");
    panel.replaceChildren();
    element("strong", title);
    const message = element("p", detail);
    message.setAttribute("role", "status");
    return message;
  }
  async function autoSave(batches, ask) {
    const blob = new Blob(batches, { type: "text/plain;charset=utf-8" });
    if (api.runtime.getURL("").startsWith("moz-extension:")) return ask({ action: "save", blob });
    const url = URL.createObjectURL(blob);
    try {
      return await ask({ action: "save", url });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  function save() {
    const text = Array.isArray(archive)
      ? archive.map((data, i) => Prism.prompt(i + 1, archive.length) + "\n\n" + data).join("\n")
      : archive;
    const href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.download = "playlistprism.txt";
    link.href = href;
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 10000);
  }
  function done(title, detail) {
    card(title, detail);
    if (downloadStatus) element("p", downloadStatus);
    const actions = element("div", "");
    control("Close", reset, actions);
    if (archive) control("Save transcripts", save, actions);
  }

  async function enumerate(isCurrent, status) {
    const top = window.scrollY;
    let last = -1,
      unchanged = 0,
      complete = 0;
    try {
      while (isCurrent()) {
        const page = browse();
        const rows = [
          ...(page?.querySelectorAll(
            "ytd-playlist-video-renderer, #primary yt-lockup-view-model, #primary ytd-playlist-video-list-renderer ytd-playlist-video-unavailable-renderer",
          ) || []),
        ];
        const more = page?.querySelector(
          "#primary ytd-continuation-item-renderer, #primary yt-continuation-item-renderer, #primary continuation-item-view-model, #primary yt-continuation-item-view-model",
        );
        const header = page?.querySelector("yt-page-header-view-model, ytd-playlist-header-renderer");
        const count = header?.innerText.match(/([\d,]+) videos?\b/i)?.[1];
        const expected = count ? Number(count.replaceAll(",", "")) : 0;
        const enough = expected && rows.length >= expected;
        if (status) status.textContent = "Loading playlist · " + rows.length + " entries";
        unchanged = rows.length === last ? unchanged + 1 : 0;
        last = rows.length;
        if (unchanged > 45)
          throw Error("Playlist loading stalled. Check sign-in, availability and site access.");
        if (rows.length && (enough || (!more && !expected))) {
          if (++complete >= 3 && unchanged >= 2) {
            return rows.map((row, i) => {
              const link = row.querySelector(
                'a#video-title, a[href*="/watch?"], a[href*="/shorts/"], a[href*="/live/"]',
              );
              const title = row
                .querySelector("#video-title, h3, .yt-lockup-metadata-view-model__title")
                ?.textContent.trim();
              return Prism.entry(link?.href, title || link?.title, i + 1);
            });
          }
        } else complete = 0;
        if (!enough) (more || rows.at(-1))?.scrollIntoView({ block: "end", behavior: "instant" });
        await sleep(400);
      }
      throw Error("Cancelled.");
    } finally {
      if (mounted === listId()) window.scrollTo({ top, behavior: "instant" });
    }
  }

  // A watch sidebar can show only a window of the queue. Enumerate the canonical list instead.
  if (listId() === "WL") {
    api.runtime.onMessage.addListener((msg, sender, reply) => {
      if (msg.action !== "watchLater") return;
      enumerate(() => listId() === "WL").then(
        (rows) => reply({ rows }),
        (error) => reply({ error: error.message }),
      );
      return true;
    });
  }

  function stop() {
    const current = job;
    job = null;
    if (current) {
      clearInterval(current.keepalive);
      current.port.disconnect();
      request?.({ error: "Cancelled." });
      request = null;
    }
  }

  async function begin(site) {
    if (job || !listId()) return;
    // Consent passes on the site it named, even if the option changes meanwhile.
    site ||= (await api.storage.local.get("site")).site || "ChatGPT";
    const claude = site === "Claude";
    // Consent covers one destination. Keep the original key for ChatGPT.
    const consent = claude ? "approvedClaude" : "approved";
    if (!(await api.storage.local.get(consent))[consent]) {
      card(
        "Read this playlist?",
        "PlaylistPrism opens videos in muted tabs, which may affect watch history. It overwrites playlistprism.txt in Downloads and sends titles, links and full captions, including Watch Later entries, to a new chat on " +
          (claude
            ? "Claude.ai. The draft and file are uploaded for you to review. You press Send. "
            : "ChatGPT.com. ") +
          "Your account limits apply.",
      );
      const actions = element("div", "");
      control("Cancel", reset, actions);
      control(
        "Allow and start",
        async () => {
          const playlist = mounted;
          await api.storage.local.set({ [consent]: true });
          if (mounted === playlist) begin(site);
        },
        actions,
      );
      element(
        "small",
        "Future clicks start directly. Change the service in extension options. Remove the extension to reset.",
      );
      return;
    }
    if (job || !listId()) return;
    const status = card("PlaylistPrism", "Loading playlist…");
    const bar = element("progress", "");
    const actions = element("div", "");
    const port = api.runtime.connect({ name: "playlist" });
    const active = (job = {
      port,
      keepalive: setInterval(() => port.postMessage({ action: "ping" }), 15000),
    });
    port.onMessage.addListener((result) => {
      request?.(result);
      request = null;
    });
    port.onDisconnect.addListener(() => {
      if (job !== active) return;
      stop();
      done("Connection lost", "Check extension access or reload YouTube.");
    });
    function ask(msg) {
      return new Promise((resolve, reject) => {
        if (job !== active) return reject(Error("Cancelled."));
        request = resolve;
        port.postMessage(msg);
      });
    }
    control(
      "Cancel",
      () => {
        stop();
        done("Stopped", "Anything already sent or drafted remains in " + site + ".");
      },
      actions,
    );
    try {
      const watching = playback();
      const result = watching ? await ask({ action: "watchLater" }) : null;
      if (job !== active) return;
      if (result?.error) throw Error(result.error);
      const rows = watching ? result.rows : await enumerate(() => job === active, status);
      bar.max = rows.length;
      let failed = 0;
      const cache = new Map();
      for (const row of rows) {
        status.textContent = "Reading " + row.index + " of " + rows.length + " · " + row.title;
        const result = !row.url
          ? { error: "No accessible video link." }
          : cache.get(row.url) || (await ask({ action: "read", url: row.url }));
        if (job !== active) return;
        if (result.blocked) {
          if (row.index > 1) archive = Prism.batches(rows.slice(0, row.index - 1)).join("");
          throw Error(result.error + " Nothing was sent.");
        }
        if (result.transcript) {
          cache.set(row.url, result);
          row.transcript = result.transcript;
        } else {
          row.unavailable = result.error || "No captions.";
          failed++;
        }
        bar.value = row.index;
      }
      const batches = Prism.batches(rows);
      archive = batches;
      if (failed === rows.length)
        throw Error(
          "No transcripts were available. Nothing was sent. Save the report for details.",
        );
      status.textContent = "Saving playlistprism.txt…";
      const download = await autoSave(batches, ask);
      if (job !== active) return;
      downloadStatus = download.saved
        ? "Saved playlistprism.txt in Downloads."
        : "Couldn’t confirm the download. Use Save transcripts for a copy.";
      if (claude) {
        status.textContent = "Preparing the draft in Claude · Keep both tabs open";
        const result = await ask({ action: "send", site, watching, batch: batches.join("") });
        if (!result.ready) throw Error(result.error || "Check Claude.");
        if (job === active)
          done(
            "Ready in Claude",
            (result.attached
              ? "Review the draft in the new tab and press Send. "
              : "Couldn’t confirm the attachment. Check for playlistprism.txt in the new tab before pressing Send. ") +
              (rows.length - failed) +
              " transcripts · " +
              failed +
              " unavailable",
          );
        return;
      }
      for (let i = 0; i < batches.length; i++) {
        status.textContent =
          "Sending batch " + (i + 1) + " of " + batches.length + " · Keep both tabs open";
        const result = await ask({
          action: "send",
          watching,
          batch: batches[i],
          index: i + 1,
          total: batches.length,
        });
        if (!result.sent) throw Error(result.error || "Check ChatGPT.");
      }
      if (job === active)
        done(
          watching ? "Sent to a new ChatGPT tab" : "Sent to ChatGPT",
          rows.length - failed + " transcripts · " + failed + " unavailable",
        );
    } catch (e) {
      if (job === active) done("Couldn’t finish", e.message);
    } finally {
      if (job === active) stop();
    }
  }

  function place() {
    const queue =
      playback() &&
      document.querySelector(
        "ytd-playlist-panel-renderer:not([hidden]), yt-playlist-panel-view-model:not([hidden])",
      );
    panel.classList.toggle("prism-queue", !!queue);
    if (queue) {
      if (queue.previousElementSibling !== panel) queue.before(panel);
    } else if (panel.parentNode !== document.body) document.body.append(panel);
  }

  function mount() {
    const id = listId();
    if (id !== mounted) {
      stop();
      mounted = id;
      panel.remove();
      reset();
    }
    if (id) place();
  }
  window.addEventListener("yt-navigate-finish", mount);
  window.addEventListener("yt-page-data-updated", mount);
  window.addEventListener("popstate", mount);
  window.addEventListener("pagehide", () => {
    stop();
    panel.remove();
    mounted = null;
    archive = null;
  });
  window.addEventListener("pageshow", mount);
  mount();
})();
