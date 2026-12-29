// Each job is owned by a port in the initiating playlist document.
const api = globalThis.browser ?? chrome;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const target = { filename: "playlistprism.txt", conflictAction: "overwrite" };
const pending = new Set();
function chooseName(item, suggest) {
  if (pending.has(item.url)) suggest(target);
  else suggest();
}

// Firefox can receive a Blob but needs an extension URL. Chromium's service
// worker cannot create blob URLs, so the initiating document owns its URL.
async function download({ blob, url }) {
  if (blob instanceof Blob) url = URL.createObjectURL(blob);
  else if (!url?.startsWith("blob:https://www.youtube.com/")) throw Error("Invalid download.");
  // Another filename listener can cause Chromium to ignore download().filename.
  // Only suggest a name for our own pending blob URLs.
  const names = api.downloads.onDeterminingFilename;
  try {
    if (!pending.size) names?.addListener(chooseName);
    pending.add(url);
    const id = await api.downloads.download({ url, ...target, saveAs: false });
    // download() only acknowledges the start. Keep the URL alive until completion.
    const deadline = Date.now() + 15000;
    do {
      const [item] = await api.downloads.search({ id });
      if (item?.state === "complete")
        return { saved: item.filename.split(/[\\/]/).pop() === target.filename };
      if (item?.state !== "in_progress") break;
      await sleep(100);
    } while (Date.now() < deadline);
    return { saved: false };
  } finally {
    pending.delete(url);
    if (!pending.size) names?.removeListener(chooseName);
    if (blob instanceof Blob) URL.revokeObjectURL(url);
  }
}

api.runtime.onConnect.addListener((port) => {
  if (
    port.name !== "playlist" ||
    !port.sender.tab ||
    !port.sender.url?.startsWith("https://www.youtube.com/")
  )
    return;
  let stopped = false,
    worker,
    chat,
    busy = false;
  async function closeWorker() {
    const id = worker;
    worker = undefined;
    if (id !== undefined) await api.tabs.remove(id).catch(() => {});
  }
  port.onDisconnect.addListener(() => {
    stopped = true;
    closeWorker();
    if (chat !== undefined) api.tabs.sendMessage(chat, { action: "cancel" }).catch(() => {});
  });

  async function deliver(id, message) {
    for (let i = 0; i < 100 && !stopped; i++) {
      try {
        const answer = await api.tabs.sendMessage(id, message);
        if (answer) return answer;
        if (message.action === "send") throw Error("No confirmation.");
      } catch (err) {
        // Retry only before any listener received the message. Never replay a send.
        if (!/receiving end does not exist|could not establish connection/i.test(err.message))
          throw Error("The destination page changed or closed.");
        await api.tabs.get(id).catch(() => {
          throw Error("Tab closed.");
        });
      }
      await sleep(250);
    }
    throw Error("Page unavailable. Check site access and sign-in.");
  }

  async function request(msg) {
    if (msg.action === "save") return download(msg);
    if (msg.action === "read" || msg.action === "watchLater") {
      const list = msg.action === "watchLater";
      if (!list && !/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(msg.url))
        throw Error("Invalid video.");
      try {
        const tab = await api.tabs.create({ active: false, url: "about:blank" });
        worker = tab.id;
        if (stopped) throw Error("Cancelled.");
        await api.tabs.update(worker, { muted: true });
        const url = list ? "https://www.youtube.com/playlist?list=WL&hl=en" : msg.url + "&hl=en";
        await api.tabs.update(worker, { url });
        return await deliver(
          worker,
          list ? { action: "watchLater" } : { action: "transcript", url: msg.url },
        );
      } finally {
        await closeWorker();
      }
    }
    if (msg.action === "send") {
      if (chat === undefined) {
        chat = (await api.tabs.create({ url: "about:blank", active: !msg.watching })).id;
        await api.tabs.update(chat, {
          url: msg.site === "Claude" ? "https://claude.ai/new" : "https://chatgpt.com/",
        });
      }
      return await deliver(chat, msg);
    }
    throw Error("Unknown operation.");
  }

  port.onMessage.addListener(async (msg) => {
    if (msg.action === "ping" || stopped || busy) return;
    busy = true;
    let result;
    try {
      result = await request(msg);
    } catch (e) {
      result = { error: e.message, blocked: true };
    }
    busy = false;
    if (!stopped) port.postMessage(result);
  });
});
