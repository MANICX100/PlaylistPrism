(() => {
  if (location.pathname !== "/watch") return;
  const api = globalThis.browser ?? chrome;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function read(url) {
    const id = new URL(url).searchParams.get("v");
    const pause = (event) => {
      if (event.target instanceof HTMLMediaElement) event.target.pause();
    };
    document.addEventListener("play", pause, true);
    try {
      document.querySelector("video")?.pause();
      let opened = false,
        previous = "",
        stable = 0;
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        if (
          document.querySelector("#captcha-form, #recaptcha") ||
          (!document.querySelector("ytd-app") &&
            document.body?.textContent.includes("Our systems have detected unusual traffic"))
        ) {
          return { blocked: true, error: "YouTube requested a traffic check. Please try later." };
        }
        if (new URL(location.href).searchParams.get("v") !== id)
          return { error: "Video changed during retrieval." };
        const segments = document.querySelectorAll(
          "transcript-segment-view-model, ytd-transcript-segment-renderer",
        );
        if (segments.length) {
          const lines = [];
          for (const node of segments) {
            const body = node.querySelector("span[role=text], .segment-text")?.textContent.trim();
            const time = node
              .querySelector(".ytwTranscriptSegmentViewModelTimestamp, .segment-timestamp")
              ?.textContent.trim();
            if (body) lines.push((time ? time + " " : "") + body);
          }
          const text = lines.join("\n");
          stable = text && text === previous && lines.length === segments.length ? stable + 1 : 0;
          if (stable >= 3) return { transcript: text };
          previous = text;
        } else if (!opened) {
          const button =
            document.querySelector("ytd-video-description-transcript-section-renderer button") ||
            [...document.querySelectorAll("button")].find(
              (b) =>
                b.textContent.trim() === "Show transcript" ||
                b.getAttribute("aria-label") === "Show transcript",
            );
          if (button) {
            button.click();
            opened = true;
          } else if (
            document.querySelector(
              "ytd-player-error-message-renderer, yt-playability-error-supported-renderers",
            )
          ) {
            return { error: "Video unavailable." };
          }
        }
        await sleep(350);
      }
      return {
        error: opened ? "Transcript failed to load completely." : "Show transcript unavailable.",
      };
    } finally {
      document.removeEventListener("play", pause, true);
    }
  }

  api.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg.action !== "transcript") return;
    read(msg.url).then(reply, () => reply({ error: "Unable to read this video." }));
    return true;
  });
})();
