(() => {
  const api = globalThis.browser ?? chrome;
  const editor = () =>
    document.querySelector('#prompt-textarea[contenteditable="true"], textarea#prompt-textarea');
  const sendButton = () =>
    document.querySelector('button[data-testid="send-button"], button#composer-submit-button');
  const busy = () =>
    document.querySelector('button[data-testid="stop-button"], button[aria-label="Stop streaming"]');
  const messages = (role) =>
    document.querySelectorAll('[data-message-author-role="' + role + '"]').length;
  const draft = (box) => (box.value ?? box.innerText).trim();
  let cancelled = false,
    conversation,
    next = 1;

  async function waitFor(predicate, timeout, failure) {
    const deadline = Date.now() + timeout;
    do {
      if (cancelled) throw Error("Cancelled.");
      const value = predicate();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 300));
    } while (Date.now() < deadline);
    throw Error(failure);
  }

  function insert(box, text) {
    box.focus();
    if (box.tagName === "TEXTAREA") {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(box, text);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      document.execCommand("insertText", false, text);
    }
  }

  async function send({ batch, index, total }) {
    const box = await waitFor(editor, 60000, "Sign in to ChatGPT and try again.");
    const root = box.closest("form") || box.parentElement.parentElement;
    if (index !== next || (conversation && location.pathname !== conversation))
      throw Error("The ChatGPT conversation changed. No more batches will be sent.");
    if (draft(box) || busy() || (index === 1 && (location.pathname !== "/" || messages("user"))))
      throw Error("ChatGPT already has a draft or conversation. Left it untouched.");
    const before = messages("user"),
      replies = messages("assistant");
    let text = Prism.prompt(index, total);
    // Plain text avoids consuming upload quota for small jobs.
    const fileInput = [...document.querySelectorAll('input[type="file"]')].find(
      (input) => !input.accept || /text\/plain|\.txt|\*\/\*/.test(input.accept),
    );
    let name;
    if (batch.length > 12000 && fileInput) {
      name = "playlistprism-" + index + ".txt";
      const transfer = new DataTransfer();
      transfer.items.add(new File([batch], name, { type: "text/plain" }));
      fileInput.files = transfer.files;
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      await waitFor(
        () => root.textContent.includes(name) && !root.querySelector('[role="progressbar"]'),
        90000,
        "ChatGPT did not confirm the attachment. Check upload limits.",
      );
      text += "\nRead the complete attached transcript file.";
    } else {
      text += "\n\n" + batch;
    }
    if (cancelled || !box.isConnected || draft(box))
      throw Error("The composer changed. Check the draft.");
    insert(box, text);
    const button = await waitFor(
      () => {
        const b = sendButton();
        return b && !b.disabled && b.getAttribute("aria-disabled") !== "true" && !busy() && b;
      },
      30000,
      "Check the ChatGPT draft and send manually.",
    );
    const normalized = (s) => s.replace(/\s+/g, " ").trim();
    if (
      normalized(draft(box)) !== normalized(text) ||
      (name && !root.textContent.includes(name)) ||
      editor() !== box ||
      messages("user") !== before ||
      (conversation && location.pathname !== conversation)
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

  api.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg.action === "cancel") cancelled = true;
    if (msg.action !== "send") return;
    send(msg).then(reply, (e) => reply({ error: e.message }));
    return true;
  });
})();
