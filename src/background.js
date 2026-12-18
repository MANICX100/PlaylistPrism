// Each job is owned by a port in the initiating playlist document.
const api = globalThis.browser ?? chrome;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
    if (msg.action === "read") {
      if (!/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(msg.url))
        throw Error("Invalid video.");
      try {
        const tab = await api.tabs.create({ active: false, url: "about:blank" });
        worker = tab.id;
        if (stopped) throw Error("Cancelled.");
        await api.tabs.update(worker, { muted: true });
        await api.tabs.update(worker, { url: msg.url + "&hl=en" });
        return await deliver(worker, { action: "transcript", url: msg.url });
      } finally {
        await closeWorker();
      }
    }
    if (msg.action === "send") {
      if (chat === undefined) {
        chat = (await api.tabs.create({ url: "about:blank" })).id;
        await api.tabs.update(chat, { url: "https://chatgpt.com/" });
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
