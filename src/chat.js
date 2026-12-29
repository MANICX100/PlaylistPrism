(() => {
  const api = globalThis.browser ?? chrome;
  const visible = (selector, root = document) =>
    [...root.querySelectorAll(selector)].find((el) => el.getClientRects().length);
  const editor = () =>
    visible('form .ProseMirror[contenteditable="true"]') ||
    visible('#prompt-textarea[contenteditable="true"], .ProseMirror[contenteditable="true"]') ||
    visible('textarea#prompt-textarea:enabled, textarea[name="prompt-textarea"]:enabled');
  const sendButton = (box) =>
    visible('button[type="submit"][aria-label="Send"]', box.closest("form") || box) ||
    visible('button[data-testid="send-button"], button[aria-label="Send prompt"]') ||
    visible('button#composer-submit-button:not([data-testid]):not([aria-label*="voice" i])');
  const busy = () =>
    visible(
      'button[data-testid="stop-button"], button[aria-label="Stop streaming"], form button[aria-label="Stop"]',
    );
  const messages = (role) =>
    document.querySelectorAll(
      role === "user"
        ? '[data-user-message-bubble="true"]'
        : "[data-chatgpt-assistant-response][data-final-response]",
    ).length || document.querySelectorAll('[data-message-author-role="' + role + '"]').length;
  const draft = (box) => (box.value ?? box.innerText).trim();
  const normalized = (s) => s.replace(/\s+/g, " ").trim();
  let cancelled = false,
    conversation,
    next = 1;

  async function waitFor(predicate, timeout, failure) {
    const deadline = Date.now() + timeout;
    do {
      if (cancelled) throw Error("Cancelled.");
      const value = predicate();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 250));
    } while (Date.now() < deadline);
    throw Error(failure);
  }

  function paste(box, data) {
    box.focus();
    const event = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: new DataTransfer(),
    });
    // Firefox hides extension-owned transfer items from the page. Give the
    // page only the payload it would receive through a normal paste.
    const clipboard = event.wrappedJSObject?.clipboardData || event.clipboardData;
    if (typeof data === "string") clipboard.setData("text/plain", data);
    else clipboard.items.add(event.wrappedJSObject ? cloneInto(data, window) : data);
    return box.dispatchEvent(event);
  }

  function insert(box, text) {
    if (box.tagName === "TEXTAREA") {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(box, text);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      // ProseMirror handles pasted text through its own editor state.
      if (paste(box, text) && !draft(box)) document.execCommand("insertText", false, text);
    }
  }

  function fileInput(box) {
    const input = document.querySelector('input#upload-files[type="file"]:enabled');
    if (input) return input;
    const root = box.closest("form") || document;
    return [...root.querySelectorAll('input[type="file"]:enabled')].find(
      (el) => !el.accept || /text\/(plain|\*)|\.txt|\*\/\*/i.test(el.accept),
    );
  }

  function choose(input, file) {
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function attachmentPresent(box, pattern) {
    const area =
      box.closest("form") ||
      box.closest("#thread-bottom-container") ||
      box.closest('[data-testid="composer"], #composer-background') ||
      box.parentElement.parentElement;
    if (area.querySelector('[role="progressbar"], [aria-busy="true"]')) return false;
    if (pattern.test(area.textContent)) return true;
    return [
      ...area.querySelectorAll('[title*="playlistprism"], [aria-label*="playlistprism"]'),
    ].some((el) => pattern.test(el.title) || pattern.test(el.getAttribute("aria-label")));
  }

  async function send({ batch, index, total }) {
    // A temporary textarea can be replaced while ChatGPT starts up.
    const fallbackAt = Date.now() + 1500;
    let box = await waitFor(
      () => {
        const current = editor();
        if (current?.tagName !== "TEXTAREA" || Date.now() >= fallbackAt) return current;
      },
      60000,
      "Sign in to ChatGPT and try again.",
    );
    const path = location.pathname;
    if (index !== next || (conversation && path !== conversation))
      throw Error("The ChatGPT conversation changed. No more batches will be sent.");
    if (draft(box) || busy() || (index === 1 && (path !== "/" || messages("user"))))
      throw Error("ChatGPT already has a draft or conversation. Left it untouched.");
    const before = messages("user"),
      replies = messages("assistant");
    const stem = total === 1 ? "playlistprism" : "playlistprism-" + index;
    // ChatGPT renames an uploaded file to e.g. playlistprism(3).txt on completion.
    const pattern = new RegExp(stem + String.raw`(?: ?\(\d+\))?\.txt`);
    if (attachmentPresent(box, pattern))
      throw Error("ChatGPT already has a transcript attached. Left it untouched.");
    const file = new File([batch], stem + ".txt", { type: "text/plain" });
    const input = fileInput(box);
    if (input) choose(input, file);
    else paste(box, file);
    // Uploads can remount the composer. Read the current editor and chip together.
    box = await waitFor(
      () => {
        const current = editor();
        return current && attachmentPresent(current, pattern) && current;
      },
      90000,
      "ChatGPT did not confirm the attachment. Check sign-in and upload limits.",
    );
    if (cancelled || draft(box) || location.pathname !== path || messages("user") !== before)
      throw Error("The composer changed. Check the draft.");
    const text = Prism.prompt(index, total);
    insert(box, text);
    const button = await waitFor(
      () => {
        const b = sendButton(box);
        return b && !b.disabled && b.getAttribute("aria-disabled") !== "true" && !busy() && b;
      },
      30000,
      "Check the ChatGPT draft and send manually.",
    );
    if (
      normalized(draft(box)) !== normalized(text) ||
      !attachmentPresent(box, pattern) ||
      editor() !== box ||
      messages("user") !== before ||
      location.pathname !== path
    )
      throw Error("The draft changed. Check it before sending.");
    button.click();
    await waitFor(
      () => messages("user") > before || busy(),
      30000,
      "Could not confirm submission. Check ChatGPT.",
    );
    if (index < total) {
      let readySince = 0;
      await waitFor(
        () => {
          if (
            !busy() &&
            messages("user") === before + 1 &&
            messages("assistant") > replies &&
            editor() &&
            !draft(editor())
          ) {
            readySince ||= Date.now();
            return Date.now() - readySince >= 2500;
          }
          readySince = 0;
        },
        300000,
        "ChatGPT has not finished. Check the conversation before continuing.",
      );
      conversation = location.pathname;
      next++;
    }
    return { sent: true };
  }

  // Claude gets one reviewable draft. The user presses Send.
  async function prepare({ batch }) {
    const name = "playlistprism.txt";
    let box,
      since = 0;
    // Startup can replace the editor or restore a saved draft. Wait for it to settle.
    await waitFor(
      () => {
        if (/^\/(login|logout)/.test(location.pathname)) throw Error("Sign in to Claude and try again.");
        const current = editor();
        if (!current || current !== box) {
          box = current;
          since = Date.now();
        }
        return box && Date.now() - since >= 1000;
      },
      60000,
      "Claude's message editor did not load. Check the tab and sign-in.",
    );
    if (location.pathname !== "/new" || draft(box) || visible('[data-testid="file-thumbnail"]'))
      throw Error("Claude already has a draft or conversation. Left it untouched.");
    const mentions = () =>
      document.body.innerText.split(name).length +
      document.querySelectorAll(
        ["title", "aria-label", "alt", "data-testid"].map((a) => `[${a}*="${name}"]`).join(),
      ).length;
    const before = mentions();
    const file = new File([batch], name, { type: "text/plain" });
    const input =
      document.querySelector("input#chat-input-file-upload-onpage:enabled") ||
      document.querySelector('input[type="file"][data-testid="file-upload"]:enabled') ||
      fileInput(box);
    if (input) choose(input, file);
    else paste(box, file);
    const attached = await waitFor(() => mentions() > before, 30000, "unconfirmed").catch((e) => {
      if (cancelled) throw e;
    });
    box = editor();
    if (!box || draft(box) || location.pathname !== "/new")
      throw Error("The Claude composer changed. Check the draft.");
    const text = Prism.prompt(1, 1);
    insert(box, text);
    await waitFor(
      () => normalized(draft(editor() || box)) === normalized(text),
      3000,
      "Claude did not accept the complete prompt. Check the draft.",
    );
    return { ready: true, attached: !!attached };
  }

  api.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg.action === "cancel") cancelled = true;
    if (msg.action !== "send") return;
    (location.hostname === "claude.ai" ? prepare : send)(msg).then(reply, (e) => reply({ error: e.message }));
    return true;
  });
})();
