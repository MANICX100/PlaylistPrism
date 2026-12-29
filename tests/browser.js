import { chromium, firefox } from "playwright-core";
import { resolve } from "node:path";
import { mkdtemp, mkdir, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { strict as assert } from "node:assert";
const live = process.argv.includes("--live");
const gecko = process.argv.includes("--firefox");
const faults = process.argv.includes("--claude-faults");
const claude = faults || process.argv.includes("--claude");
const dir = resolve("dist", gecko ? "firefox" : "chrome");
const uuid = crypto.randomUUID();
const port = 20000 + Math.floor(Math.random() * 30000);
const temp = await mkdtemp(resolve(tmpdir(), "playlistprism-"));
const downloads = resolve(temp, "downloads");
const transcript = resolve(downloads, "playlistprism.txt");
const profile = resolve(temp, "profile");
let browser, socket;
let command = 0;
function bidi(method, params) {
  const id = ++command;
  return new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(Error(method + " timed out")), 15000);
    socket.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id !== id) return;
      clearTimeout(timer);
      msg.error ? fail(Error(msg.message)) : ok(msg.result);
    };
    socket.send(JSON.stringify({ id, method, params }));
  });
}
try {
  await mkdir(downloads);
  await Bun.write(transcript, "previous download");
  if (!gecko) {
    await Bun.write(
      resolve(profile, "Default", "Preferences"),
      JSON.stringify({ download: { default_directory: downloads } }),
    );
  }
  browser = gecko
    ? await firefox.launchPersistentContext("", {
        headless: true,
        firefoxUserPrefs: {
          "browser.download.folderList": 2,
          "browser.download.dir": downloads,
          "extensions.webextensions.uuids": JSON.stringify({
            "playlistprism@manicx100.github.io": uuid,
          }),
        },
        args: ["--remote-debugging-port", String(port)],
      })
    : await chromium.launchPersistentContext(profile, {
        channel: "chromium",
        executablePath: process.env.PRISM_CHROME,
        args: ["--disable-extensions-except=" + dir, "--load-extension=" + dir],
        headless: true,
      });
  const page = browser.pages()[0] || (await browser.newPage());
  if (!gecko) {
    // Playwright's default download handler assigns GUIDs and bypasses overwrite.
    const cdp = await browser.newCDPSession(page);
    await cdp.send("Browser.setDownloadBehavior", { behavior: "default" });
    await cdp.detach();
  }
  if (gecko) {
    socket = new WebSocket("ws://127.0.0.1:" + port + "/session");
    await new Promise((ok, fail) => {
      socket.onopen = ok;
      socket.onerror = () => fail(Error("BiDi unavailable"));
    });
    await bidi("session.new", { capabilities: {} });
    await bidi("webExtension.install", { extensionData: { type: "path", path: dir } });
  }
  const messages = [];
  const files = [];
  let reads = 0,
    lists = 0,
    blocked = false,
    unavailable = false,
    existingDraft = false;
  await browser.exposeFunction("received", (text, name, contents) => {
    messages.push(text + "\n" + contents);
    files.push({ name, contents });
  });
  await browser.route("https://chatgpt.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `
  <textarea id="prompt-textarea" hidden></textarea><input type="file">
  ${lists === 1 ? '<div class="ProseMirror" contenteditable="true">Unrelated editor</div>' : ""}
  <button type="submit" aria-label="Send" onclick="throw Error('Unrelated send')">Other</button>
  <form onsubmit="return false">
  <input type="file" accept="image/*,video/*">
  ${lists === 1 ? '<input type="file" multiple>' : ""}
  <div class="ProseMirror" role="textbox" contenteditable="true">${existingDraft ? "My draft" : ""}</div>
  <span></span><button ${lists === 1 ? 'type="submit" aria-label="Send"' : 'type="button" data-testid="send-button"'} disabled>Send</button></form>
  <script>
    let box=document.querySelector("form .ProseMirror"), file;
    const input=document.querySelector("input[multiple]"), chip=document.querySelector("span"),
      button=document.querySelector("form button");
    function attach(f) {
      file=f;
      chip.title=file.name;
      chip.setAttribute("role","progressbar");
      box.replaceWith(box=box.cloneNode());
      setTimeout(()=>{
        if(input) {
          chip.title="";
          chip.textContent=file.name.replace(".txt","(3).txt");
        }
        chip.removeAttribute("role");
      },250);
    }
    if(input) input.onchange=()=>attach(input.files[0]);
    document.addEventListener("paste", e=>{
      e.preventDefault();
      if(e.clipboardData.files.length) attach(e.clipboardData.files[0]);
      else {
        box.innerText=e.clipboardData.getData("text/plain");
        if(!chip.hasAttribute("role")) button.disabled=false;
      }
    });
    button.onclick=async()=>{
      await received(box.innerText,file.name,await file.text());
      box.textContent="";
      chip.title="";
      chip.textContent="";
      button.disabled=true;
      if(input) input.value="";
      for(const role of ["user","assistant"]) {
        const el=document.createElement("div");
        if(!input) el.dataset.messageAuthorRole=role;
        else if(role==="user") el.dataset.userMessageBubble="true";
        else {
          el.dataset.chatgptAssistantResponse="";
          el.dataset.finalResponse="";
        }
        document.body.append(el);
      }
    };
  </script>`,
    }),
  );
  let claudeMode = "normal";
  await browser.route("https://claude.ai/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<nav>Chats</nav><main></main><script>
    const mode="${claudeMode}";
    if(mode==="login") history.replaceState(null,"","/login");
    else setTimeout(()=>{
      document.querySelector("main").innerHTML=\`<fieldset>
        <div class="ProseMirror" data-testid="chat-input" contenteditable="true"></div><div id="files"></div>
        <input type="file" accept="image/*"><input type="file" id="chat-input-file-upload-onpage" data-testid="file-upload" multiple hidden>
        <button aria-label="Send message">Send</button></fieldset>\`;
      let box=document.querySelector(".ProseMirror");
      // A saved draft appears shortly after the editor.
      if(mode==="draft") setTimeout(()=>{box.textContent="My draft"},300);
      const listen=()=>box.addEventListener("paste",e=>{
        e.preventDefault();
        box.innerText=e.clipboardData.getData("text/plain");
      });
      listen();
      document.querySelector("#chat-input-file-upload-onpage").onchange=async e=>{
        window.uploads=(window.uploads||0)+1;
        window.contents=await e.target.files[0].text();
        box.replaceWith(box=box.cloneNode());
        listen();
        const name=e.target.files[0].name;
        if(mode==="normal") setTimeout(()=>{
          document.querySelector("#files").innerHTML='<div data-testid="file-thumbnail"><h3>'+name+"</h3></div>";
        },300);
      };
      document.querySelector("button").onclick=()=>{window.sent=true};
    },300);
    </script>`,
    }),
  );
  if (!live)
    await browser.route("https://www.youtube.com/**", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/watch" && url.searchParams.get("list") === "WL")
        return route.fulfill({
          contentType: "text/html",
          body: `<video></video><div id="secondary-inner">
            <ytd-playlist-panel-renderer id="playlist">Watch Later · only the current video</ytd-playlist-panel-renderer>
            </div><script>window.pauses=0;document.querySelector("video").pause=()=>window.pauses++</script>`,
        });
      const list = url.pathname === "/playlist";
      if (list) lists++;
      if (!list) reads++;
      if (!list && blocked)
        return route.fulfill({ contentType: "text/html", body: '<form id="captcha-form"></form>' });
      if (!list && unavailable)
        return route.fulfill({
          contentType: "text/html",
          body: "<ytd-player-error-message-renderer></ytd-player-error-message-renderer>",
        });
      const long = "A package called Telescope. ".repeat(2450);
      const body = list
        ? `<ytd-browse page-subtype="playlist"><div id="primary">
      <ytd-playlist-header-renderer>3 videos</ytd-playlist-header-renderer>
      <ytd-playlist-video-renderer><a id="video-title" href="/watch?v=abcdefghijk">First</a></ytd-playlist-video-renderer>
      <ytd-continuation-item-renderer></ytd-continuation-item-renderer>
      <template><yt-lockup-view-model><h3><a href="/watch?v=12345678901">Second</a></h3></yt-lockup-view-model>
      <ytd-playlist-video-renderer>Private video</ytd-playlist-video-renderer>
      </template><script>setTimeout(()=>document.querySelector("ytd-continuation-item-renderer").replaceWith(document.querySelector("template").content), 1200)</script>
      </div></ytd-browse>`
        : `<button onclick="document.querySelector('template').replaceWith(document.querySelector('template').content)">Show transcript</button>
       <template><transcript-segment-view-model><span role="text">${reads === 1 ? long : "Test captions"}</span></transcript-segment-view-model>
       <ytd-transcript-segment-renderer><span class="segment-timestamp">10:00</span><span class="segment-text">End marker</span></ytd-transcript-segment-renderer></template>`;
      return route.fulfill({ contentType: "text/html", body });
    });
  await page.goto(
    "https://www.youtube.com/playlist?list=" + (live ? "PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi" : "WL"),
    { waitUntil: "domcontentloaded" },
  );
  if (live) {
    await page
      .getByRole("button", { name: "Reject all" })
      .first()
      .click({ timeout: 6000 })
      .catch(() => {});
    await page.locator("ytd-browse[page-subtype=playlist]").first().waitFor({ state: "attached" });
  }
  const panel = page.locator("#playlistprism");
  // Select the service through the packaged options page. Runs inside that page.
  async function choose(site) {
    const ready = async (test) => {
      for (let i = 0; i < 50 && !test(); i++) await new Promise((ok) => setTimeout(ok, 100));
      if (!test()) throw Error("Options page did not respond.");
    };
    await ready(() => document.querySelector("fieldset:enabled"));
    const current = document.querySelector("input:checked").value;
    if (site) {
      document.querySelector('[value="' + site + '"]').click();
      await ready(() => /Saved/.test(document.querySelector("p").textContent));
    }
    return current;
  }
  async function select(site, previous) {
    if (gecko) {
      // Playwright cannot follow Firefox into an extension page.
      const { context } = await bidi("browsingContext.create", { type: "tab", background: true });
      for (const [next, expected] of [
        [site, previous],
        [null, site],
      ]) {
        await bidi("browsingContext.navigate", {
          context,
          url: "moz-extension://" + uuid + "/options.html",
          wait: "complete",
        });
        const { result, exceptionDetails } = await bidi("script.evaluate", {
          expression: "(" + choose + ")(" + JSON.stringify(next) + ")",
          target: { context },
          awaitPromise: true,
        });
        assert.equal(result?.value, expected, exceptionDetails?.text);
      }
      await bidi("browsingContext.close", { context });
      return;
    }
    const worker = browser.serviceWorkers()[0] || (await browser.waitForEvent("serviceworker"));
    const options = await browser.newPage();
    const url = worker.url().replace("background.js", "options.html");
    await options.goto(url);
    assert.equal(await options.evaluate(choose, site), previous);
    await options.goto(url);
    assert.equal(await options.evaluate(choose, null), site);
    await options.close();
  }
  await panel.getByText("Summarize with LLM").waitFor();
  assert.equal(await panel.getByRole("button").count(), 1);
  if (claude) {
    const go = () => panel.getByText("Summarize with LLM").click({ timeout: 10000 });
    const inspect = () =>
      browser
        .pages()
        .at(-1)
        .evaluate(() => ({
          sent: window.sent,
          uploads: window.uploads,
          contents: window.contents,
          text: document.querySelector(".ProseMirror")?.innerText,
        }));
    await select("Claude", "ChatGPT");
    const begin = performance.now();
    await go();
    await panel.getByText(/Claude\.ai.*You press Send/).waitFor();
    await panel.getByText("Allow and start").click();
    await panel.getByText("Ready in Claude").waitFor({ timeout: 40000 });
    console.log("Claude draft ready", Math.round(performance.now() - begin), "ms");
    assert.match(await panel.innerText(), /press Send\. 2 transcripts · 1 unavailable/);
    let state = await inspect();
    assert.equal(new URL(browser.pages().at(-1).url()).pathname, "/new");
    assert.equal(state.sent, undefined);
    assert.equal(state.uploads, 1);
    // One file holds the data that ChatGPT would receive in two batches.
    assert.equal(state.contents, await Bun.file(transcript).text());
    assert.ok(state.contents.length > 64000);
    assert.match(state.text, /batch 1 of 1/);
    assert.match(state.text, /Finish with a cross-video comparison/);
    await browser.pages().at(-1).close();
    await panel.getByText("Close").click();

    if (!faults) {
      // Approval for Claude must not authorize ChatGPT.
      await select("ChatGPT", "Claude");
      await go();
      await panel.getByText(/new chat on ChatGPT\.com/).waitFor();
      // A later option change must not redirect the approval on screen.
      await select("Claude", "ChatGPT");
      await panel.getByText("Allow and start").click();
      await panel.getByText(/Reading 1/).waitFor();
      await panel.getByText("Cancel").click();
      await panel.getByText(/remains in ChatGPT/).waitFor();
      await panel.getByText("Close").click();
      for (let i = 0; i < 50 && browser.pages().length > 1; i++) await Bun.sleep(100);
      assert.equal(browser.pages().length, 1);
    }
    if (faults)
      for (const [mode, message, text, uploads] of [
        ["draft", /already has a draft/, "My draft", undefined],
        ["login", /Sign in to Claude/, undefined, undefined],
        ["nochip", /Couldn’t confirm the attachment/, /^Summarise/, 1],
      ]) {
        claudeMode = mode;
        await go();
        await panel.getByText(message).waitFor({ timeout: 60000 });
        state = await inspect();
        assert.equal(state.sent, undefined);
        assert.equal(state.uploads, uploads);
        if (text instanceof RegExp) assert.match(state.text, text);
        else assert.equal(state.text, text);
        console.log("Claude", mode, "passed");
        await browser.pages().at(-1).close();
        await panel.getByText("Close").click();
      }

    if (!faults) {
      claudeMode = "nochip";
      await go();
      await panel.getByText(/Preparing the draft/).waitFor({ timeout: 40000 });
      for (let i = 0; i < 40 && !(await inspect()).uploads; i++) await Bun.sleep(100);
      assert.equal((await inspect()).uploads, 1);
      await panel.getByText("Cancel").click();
      await Bun.sleep(1000);
      state = await inspect();
      assert.equal(state.text, "");
      assert.equal(state.sent, undefined);
      await browser.pages().at(-1).close();

      // Playback keeps the reader in place while the draft is prepared.
      claudeMode = "normal";
      await page.goto("https://www.youtube.com/watch?v=abcdefghijk&list=WL&index=1");
      await go();
      await panel.getByText("Ready in Claude").waitFor({ timeout: 40000 });
      assert.equal(await page.evaluate(() => window.pauses), 0);
      assert.equal((await inspect()).sent, undefined);
      assert.equal(messages.length, 0);
      console.log("Claude cancellation and playback passed");
    }
    socket?.close();
    await browser.close();
    await rm(temp, { recursive: true, force: true });
    process.exit();
  }
  if (process.env.SHOT) await panel.screenshot({ path: process.env.SHOT });
  const start = performance.now();
  await panel.getByText("Summarize with LLM").click({ timeout: 10000 });
  await panel.getByText("Allow and start").click({ timeout: 5000 });
  let last = "";
  for (let i = 0; i < (live ? 600 : 70); i++) {
    const status = await panel.innerText();
    if (status !== last) console.log(status.slice(0, 160));
    last = status;
    if (/Close/.test(status)) break;
    await Bun.sleep(1000);
  }
  assert.match(last, /Sent to ChatGPT/);
  const data = messages.join("\n");
  if (live) {
    assert.match(last, /10 transcripts/);
    assert.ok(data.includes("This is a 3") && data.includes("thank you Lisha"));
  } else {
    assert.equal(reads, 2);
    assert.equal(messages.length, 2);
    assert.equal(data.match(/Telescope/g).length, 2450);
    assert.ok(
      messages.every((message) => message.includes("Read the attached file as plain text")),
    );
    assert.ok(messages.every((message) => message.startsWith("Summarise")));
    assert.deepEqual(
      files.map((f) => f.name),
      ["playlistprism-1.txt", "playlistprism-2.txt"],
    );
    assert.match(last, /Saved playlistprism.txt/);
    assert.equal(await Bun.file(transcript).text(), files.map((f) => f.contents).join(""));
    assert.deepEqual(await readdir(downloads), ["playlistprism.txt"]);
    if (!gecko)
      assert.equal(
        await browser
          .serviceWorkers()[0]
          .evaluate(() => chrome.downloads.onDeterminingFilename.hasListeners()),
        false,
      );
    assert.equal(data.match(/End marker/g).length, 2);
    assert.match(data, /No accessible video link/);
  }
  assert.equal(browser.pages().length, 2);
  console.log(
    "OK",
    messages.length,
    "batches",
    data.length,
    "characters",
    Math.round(performance.now() - start),
    "ms",
  );
  if (!live) {
    await browser.pages().at(-1).close();
    const cdp = gecko ? null : await browser.newCDPSession(page);
    const counts = async () => {
      if (!cdp) return;
      await cdp.send("HeapProfiler.collectGarbage");
      console.log(
        await cdp.send("Memory.getDOMCounters"),
        (await cdp.send("Runtime.getHeapUsage")).usedSize,
      );
    };
    await counts();
    for (let i = 0; i < 4; i++) {
      await panel.getByText("Close").click();
      await panel.getByText("Summarize with LLM").click();
      await panel.getByText(/Reading 1/).waitFor();
      await panel.getByText("Cancel").click();
      await Bun.sleep(500);
      assert.equal(browser.pages().length, 1);
      await counts();
    }
    await cdp?.detach();
    blocked = true;
    await panel.getByText("Close").click();
    await panel.getByText("Summarize with LLM").click();
    await panel.getByText(/traffic check/).waitFor({ timeout: 10000 });
    assert.equal(messages.length, 2);
    assert.equal(browser.pages().length, 1);
    assert.equal(await Bun.file(transcript).text(), files.map((f) => f.contents).join(""));
    console.log("Cancellation and traffic check passed");

    blocked = false;
    await page.goto("https://www.youtube.com/watch?v=abcdefghijk&list=WL&index=1");
    const queue = page.locator("#secondary-inner #playlistprism + #playlist");
    await queue.waitFor({ timeout: 5000 });
    const navigate = (url) =>
      page.evaluate((url) => {
        history.pushState(null, "", url);
        window.dispatchEvent(new Event("yt-navigate-finish"));
      }, url);
    await navigate("/watch?v=abcdefghijk");
    assert.equal(await panel.count(), 0);
    await navigate("/watch?list=WL&v=abcdefghijk");
    await queue.waitFor({ timeout: 5000 });
    assert.equal(await panel.count(), 1);
    const before = reads;
    const watchStart = performance.now();
    await panel.getByText("Summarize with LLM").click();
    await panel.getByText(/Reading 1/).waitFor({ timeout: 15000 });
    await navigate("/watch?v=12345678901&list=WL&index=2");
    await panel.getByText("Sent to a new ChatGPT tab").waitFor({ timeout: 30000 });
    assert.equal(await page.evaluate(() => window.pauses), 0);
    assert.equal(lists, 2);
    assert.equal(reads - before, 2);
    assert.equal(messages.length, 3);
    assert.match(messages[2], /First/);
    assert.match(messages[2], /Second/);
    assert.match(messages[2], /No accessible video link/);
    assert.equal(files[2].name, "playlistprism.txt");
    assert.equal(await Bun.file(transcript).text(), files[2].contents);
    assert.deepEqual(await readdir(downloads), ["playlistprism.txt"]);
    assert.equal(browser.pages().length, 2);
    console.log("Playback queue passed", Math.round(performance.now() - watchStart), "ms");
    await browser.pages().at(-1).close();
    await panel.getByText("Close").click();
    const opened = browser.waitForEvent("page", { timeout: 5000 });
    await panel.getByText("Summarize with LLM").click();
    const helper = await opened;
    const closed = helper.waitForEvent("close", { timeout: 5000 });
    await panel.getByText("Cancel").click();
    await closed;
    assert.equal(browser.pages().length, 1);
    assert.equal(messages.length, 3);
    console.log("Playback cancellation passed");

    unavailable = true;
    await panel.getByText("Close").click();
    await panel.getByText("Summarize with LLM").click();
    await panel.getByText(/No transcripts were available/).waitFor();
    assert.equal(browser.pages().length, 1);
    assert.equal(await Bun.file(transcript).text(), files[2].contents);

    unavailable = false;
    existingDraft = true;
    await Bun.write(transcript, "old transcript");
    await panel.getByText("Close").click();
    await panel.getByText("Summarize with LLM").click();
    await panel.getByText(/already has a draft/).waitFor();
    assert.equal(messages.length, 3);
    assert.equal(await browser.pages().at(-1).locator(".ProseMirror").innerText(), "My draft");
    assert.equal(await Bun.file(transcript).text(), files[2].contents);
    console.log("Empty collection and existing draft passed");
  }
} finally {
  socket?.close();
  await browser?.close();
  await rm(temp, { recursive: true, force: true });
}
