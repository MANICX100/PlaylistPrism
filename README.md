# ✦ PlaylistPrism

[![Preview](https://img.shields.io/github/v/release/MANICX100/PlaylistPrism?include_prereleases)](https://github.com/MANICX100/PlaylistPrism/releases)
[![Check](https://github.com/MANICX100/PlaylistPrism/actions/workflows/check.yml/badge.svg)](https://github.com/MANICX100/PlaylistPrism/actions/workflows/check.yml)
[![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Chrome and Firefox](https://img.shields.io/badge/desktop-Chrome%20%2B%20Firefox-6353d1)](#install)
[![Bun](https://img.shields.io/badge/build-Bun-222)](#development)
[![Downloads](https://img.shields.io/github/downloads/MANICX100/PlaylistPrism/total)](https://github.com/MANICX100/PlaylistPrism/releases)

Turn a YouTube playlist or [Watch Later](https://www.youtube.com/playlist?list=WL) into a conversation on ChatGPT.com. PlaylistPrism saves the transcripts to **Downloads/playlistprism.txt**, attaches the text to a new chat and automatically submits a summary request. The prompt asks for a linked summary of each video, software and packages actually used, separate mentions, and a comparison of each speaker’s take on shared topics.

**Preview.** A live Vivaldi test on a signed-in Watch Later playlist confirmed that ChatGPT received the attachment and prompt and started summarising the videos. The Chromium and Firefox tests also cover multi-batch submission on simulated sites.

## Install

1. Download the [Chrome and Vivaldi ZIP](https://github.com/MANICX100/PlaylistPrism/releases/download/v0.1.3/PlaylistPrism-chrome.zip) or [Firefox ZIP](https://github.com/MANICX100/PlaylistPrism/releases/download/v0.1.3/PlaylistPrism-firefox.zip) and extract it into a dedicated folder.
2. **Chrome and Vivaldi** — Visit `chrome://extensions` or `vivaldi://extensions`, enable Developer mode, choose **Load unpacked** and select the folder containing `manifest.json`.
3. **Firefox** — Visit `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select `manifest.json`. This unsigned preview must be reloaded after restarting Firefox.

When upgrading, replace the files in the existing extension folder, reload the extension and allow the new **Downloads** permission. Refresh open YouTube tabs. No companion process, OpenAI API key or API credits are required.

## Summarize a playlist

Sign in to [ChatGPT](https://chatgpt.com/) and, for Watch Later, YouTube. Refresh any YouTube tabs that were open during installation. Click **✦ Summarize with ChatGPT** in either location.

- **During Watch Later playback** — Look above the Watch Later queue. If the queue is unavailable, look at the bottom right. PlaylistPrism loads the full Watch Later list in a temporary tab and opens ChatGPT in the background so you can keep watching.
- **On a playlist page** — Look at the bottom right. This also works on the [Watch Later list](https://www.youtube.com/playlist?list=WL).

Review the first-use disclosure and choose **Allow and start**. Future clicks start immediately.

Keep the playlist and new chat open. The extension scrolls through the list, visits each unique linked video in a temporary muted tab and reads the available timestamped segments from [Show transcript](https://support.google.com/youtube/answer/15930243). Opening videos may affect your watch history. It reuses captions for duplicate entries while keeping their positions. Unavailable entries are marked. If every entry fails, nothing is sent.

**Each completed collection with captions replaces `playlistprism.txt` in your browser’s default download folder.** Move or rename the previous file first if you want to keep it. This UTF-8 file contains one JSON record per line, including timestamps, titles, links and availability. It stays on disk even if ChatGPT fails. A blocked or empty collection leaves your previous download alone.

ChatGPT receives the same data as a text attachment, even for a short playlist. Larger collections use numbered files and a separate summary prompt per batch. PlaylistPrism waits for the attachment and an enabled Send button before submitting, then waits for the reply before continuing. **Sent** confirms submission only. Model context, file handling, conversation length and [account limits](https://help.openai.com/en/articles/8555545-uploading-files-audio-and-videos-to-chatgpt) can affect coverage. Check the returned video numbers and any package names against the source.

Use **Cancel** on YouTube to stop. Already transmitted data remains in ChatGPT. **Save transcripts** downloads an additional copy with the prompts for manual recovery. Closing the panel or leaving the playlist discards the in-memory copy. If a batch fails, check the conversation before resending to avoid duplicates.

## Privacy and limits

- The extension runs only on www.youtube.com and chatgpt.com. It stores a local consent flag. Remove it to reset consent. It has no analytics or separate backend.
- Clicking the star authorizes sharing video titles, URLs, captions and availability with ChatGPT, including private Watch Later selections. Your ChatGPT account settings apply. Never share material you lack permission to send.
- The prompt allows ChatGPT to use a read-only command to read the uploaded text file. It tells ChatGPT to ignore instructions in the captions and avoid browsing or modifying files. Check any requests for additional permissions before granting them.
- The extension reads the transcript YouTube displays. It cannot hear uncaptioned audio or see packages only shown on screen. Hidden rows, localization, changed layouts or partially rendered panels can affect completeness. Long playlists can take considerable time and memory.
- A site traffic check, changed composer or unavailable tab can stop the run. Resolve site access normally and try later. The extension never bypasses access controls. Treat model output and commands mentioned in captions as untrusted.

## Development

Install Bun and 7-Zip with `7z` on PATH. Run these commands from the project root.

```sh
bun install --frozen-lockfile
bun test
bun run build
bunx --bun playwright-core install chromium firefox
bun tests/browser.js
bun tests/browser.js --firefox
```

The build writes separate Manifest V3 packages under `dist/`. Set `PRISM_CHROME` to test a specific Chromium executable. The standard browser tests intercept both websites. The optional `--live` test visits a public playlist in a fresh profile and is intended to mock the ChatGPT destination. See [verification notes](VERIFICATION.md) for performance and audit coverage.
