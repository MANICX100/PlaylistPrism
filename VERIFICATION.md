# Preview verification

## Single button and service option in 0.3.0

One **Summarize with LLM** button replaces the two service buttons. The service comes from the options page, with ChatGPT as the default. Browser tests in Chromium and Firefox check that one button appears, that the unset option shows ChatGPT, that a choice survives a page reload and applies without reloading YouTube, that consent stays separate for each service, and that changing the option while a consent card is open does not redirect the approval. All six suites passed. The live sites were not retested, and the submission and draft code is unchanged.

The options page has one listener, which ends with the page. Each click adds one read of extension storage. Four cancellations left 44 nodes and 20 listeners after garbage collection in both 0.2.0 and 0.3.0.

On the simulated playlist, Chromium playback took 6.69 s before and 6.67–6.68 s after. Firefox took 10.29 → 10.21–10.27 s for the playlist and 6.75 → 6.76–6.78 s for playback. Claude drafts were ready in 7.96 → 7.89–7.92 s and 8.14 → 8.01–8.07 s. The later suites ran in parallel, and these differences are smaller than the polling intervals. Three interleaved JSONL benchmark runs gave in-process medians of 0.025–0.042, 0.114–0.219 and 0.718–0.840 ms before and 0.025–0.029, 0.081–0.132 and 0.699–0.818 ms after for 1, 10 and 100 entries. Peak RSS was 140,456–143,748 KiB before and 119,728–146,608 KiB after. The batching code is unchanged. The options page adds 1,000 bytes to the Chrome ZIP and 999 to the Firefox ZIP, for 14,402 and 14,503 bytes. The coverage gaps listed at the end still apply.

## Claude drafts in 0.2.0

**The Claude flow has not been run on the live site.** Its selectors come from public code that targets claude.ai. Simulated pages in Chromium and Firefox cover separate consent, a delayed editor, an editor replaced during upload, a restored draft, a signed-out visit, an attachment that never appears, cancellation during upload and Watch Later playback. Every case checks that Send was not pressed. The attachment matched the file saved in Downloads, including a collection that ChatGPT receives in two batches.

The Claude path reuses the existing port, cancellation and temporary tab ownership. Its waits are bounded and it adds no persistent listeners. Four cancellations left 44 nodes and 20 listeners after garbage collection in both 0.1.3 and 0.2.0.

Three interleaved JSONL benchmark runs on Linux x64 with Bun 1.5.0 gave in-process medians of 0.024–0.026, 0.111–0.123 and 0.700–0.904 ms before and 0.025, 0.114–0.124 and 0.719–0.779 ms after for 1, 10 and 100 entries. Combined harness peak RSS was 135,908–158,468 KiB before and 140,672–156,772 KiB after. These ranges overlap. On the simulated playlist, Chromium took 10.13 s before and after, and playback took 6.69 s before and after. The new code adds 911 bytes to the Chrome ZIP and 913 to the Firefox ZIP, for 13,402 and 13,504 bytes. Repeated builds matched. The coverage gaps listed at the end still apply.

## Live submission in 0.1.3

On a signed-in Vivaldi profile, 0.1.2 uploaded a file but left the prompt blank. ChatGPT added a parenthesised number to the filename on upload completion. The Send button had a submit type and accessible label but lacked the expected ID and test attributes. A first submission exposed a separate prompt issue. The model declined to read the attachment because of the blanket ban on commands.

The release build collected a five-entry Watch Later playlist, replaced the existing download, submitted the prompt with the renamed attachment and received a summary based on its contents. The prompt permits read-only access to the uploaded transcript alone. The regression fixture also exercises a second batch, the new message markers, an unrelated editor and Send button, and a file picker that accepts only media alongside one that accepts documents. Live multi-batch replies and other accounts remain unverified.

The original download had a generated name in this profile. Chromium can [ignore a requested filename when another extension has a filename listener](https://developer.chrome.com/docs/extensions/reference/api/downloads). A temporary listener now suggests the overwrite target only for pending extension blob URLs. The download finally block releases the URL registration and detaches the listener after the last download. Chromium verified listener removal, stable DOM counts of 44 nodes and 20 listeners across cancellations, and no orphaned worker tabs. The rest of the ownership review below still applies.

The unchanged JSONL benchmark ran three times on each version. In-process warm medians for 1, 10 and 100 entries ranged from 0.025–0.028, 0.109–0.125 and 0.697–0.844 ms before and 0.025–0.051, 0.121–0.174 and 0.732–0.946 ms after. The 100-entry throughput ranged from 2.50–3.03 GB/s before and 2.23–2.88 GB/s after. Combined harness peak RSS ranged from 141,564–151,012 KiB before and 141,000–150,700 KiB after. The benchmark excludes download, prompt and DOM code. It cannot attribute timing variation to those changes. Chrome and Firefox ZIPs grew by 434 and 435 bytes to 12,491 and 12,591 bytes. Repeated builds matched.

On the simulated playlist, Chromium took 10.16 s before and 10.15 s after. Firefox took 10.22 s before and 10.24 s after. Playback took 6.64 → 6.73 s and 6.68 → 6.73 s respectively. The post-change harness included the new regression cases. These differences are smaller than the polling intervals. Peak RSS from GNU time for the complete final run was 237,472 KiB on Chromium and 413,940 KiB on Firefox.

## Automatic download and ChatGPT submission in 0.1.2

On Fedora x64, the previous build stalled at the first batch with a hidden textarea ahead of the visible editor. A fresh ChatGPT visit reached a site check. These tests reproduce failure modes without establishing the exact layout in a signed-in account.

The expanded Chromium and Firefox fixtures use real extension downloads in temporary folders. They check that the old file is replaced without a numbered duplicate, that its text equals the concatenated uploads and that each submission starts with a summary request. They cover an unrelated file picker, a hidden textarea, a replaced editor, an attachment identified by its title, delayed upload completion, file paste, a short playlist, multipart captions, cancellation, blocked collection and a pre-existing draft. The Vivaldi executable also passed with its custom UI disabled. The normal Vivaldi UI and live signed-in flows remain unverified.

The automatic download uses the [downloads API](https://developer.chrome.com/docs/extensions/reference/api/downloads) with [overwrite](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/downloads/FilenameConflictAction). Chromium's initiating tab releases its blob URL in a finally block. Firefox creates and releases the URL in the extension background script. The completion check has a 15-second polling limit. The manual copy only builds a second string on demand. No extra persistent event handlers, processes or sockets were added. A separate Chromium run injected a download error and cancelled during an upload. The previous file survived, the panel reported the problem and no message was sent. Four consecutive cancellations left 44 nodes and 20 listeners after garbage collection, as in 0.1.1.

The unchanged JSONL benchmark used Bun 1.5.0 and rustc 1.100.1 on an i9-14900KS. Across three runs of the commands below, warm medians for 1, 10 and 100 entries ranged from 0.023–0.027, 0.061–0.123 and 0.700–0.816 ms before and 0.026–0.034, 0.084–0.120 and 0.724–0.768 ms after. Throughput for 100 entries ranged from 2.59–3.02 GB/s before and 2.75–2.92 GB/s after. Combined harness peak RSS ranged from 138,084–145,264 KiB before and 146,576–149,564 KiB after. This benchmark does not call the changed browser code or prompt. The Rust comparator took 4.67–4.92 ms warm for 100 entries after the change, including transfer. The existing browser implementation remains faster and needs no native host.

Two runs of the original simulated sites on each build used the same playlist and playback inputs. The updated harness isolated downloads and expected both batches as files. Times include the one-second playlist status polling interval. Differences of tens of milliseconds are inconclusive.

| Browser | Playlist before → after (s) | Playback before → after (s) | Peak RSS before → after (KiB, GNU time) |
|---|---|---|---|
| Chromium | 9.13–9.14 → 9.14–9.16 | 6.70 → 6.66–6.67 | 232,756–232,872 → 235,416–235,496 |
| Firefox | 9.24–9.27 → 9.25–9.28 | 6.76–6.79 → 6.74–6.79 | 409,680–411,428 → 413,180–414,284 |

Chrome and Firefox ZIPs grew by 1,267 and 1,264 bytes to 12,057 and 12,156 bytes. Two builds produced matching digests. The audit remains incomplete for allocation traces, long runs, handle counts, all timeout paths and live account behavior.

## Watch Later playback in 0.1.1

Version 0.1.0 showed zero buttons on the playback fixture. Version 0.1.1 showed one. Both Chromium and Firefox exercised direct navigation, leaving and re-entering Watch Later, a video change during collection, a partial sidebar with a longer list, and cancellation while loading the list. The original player received no pause calls. Cancelling closed the temporary tab and sent no new messages. The playback fixture took 6.64 and 6.71 seconds respectively. On a live public YouTube player with a locally simulated Watch Later URL, the button rendered immediately above the playlist panel.

The existing playlist workload took 10.22 seconds before and 10.24 seconds after on Chromium, and 9.44 seconds before and 10.36–10.45 seconds after on Firefox. The test polls at one-second intervals. These individual samples cannot resolve small timing differences. Four cancellations kept Chromium at 44 DOM nodes and 20 listeners after collection, including one additional page-data listener. The helper uses the existing temporary tab owner and closes on completion, cancellation and failure.

For 1, 10 and 100 entries, the unchanged batching code took 0.079, 0.441 and 4.250 ms before and 0.079–0.086, 0.433–0.441 and 4.252–4.550 ms across three runs after. The 100-entry workload processed about 464–496 MB/s. Combined harness peak RSS was 141,296 KiB before and 149,008–156,596 KiB after. The browser scripts changed in this release do not run in that benchmark. Chrome and Firefox ZIPs increased by 513 and 514 bytes to 10,790 and 10,892 bytes. Repeated builds matched.

## Original 0.1.0 performance

This is a new project with no previous release or inherited suite. The comparison below covers the data packaging step. Browser DOM access requires a [content script](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts). The native candidate was a persistent, optimized Rust process using [serde_json RawValue](https://docs.rs/serde_json/latest/serde_json/value/struct.RawValue.html) to borrow serialized records and avoid reconstructing them. A [native messaging host](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) would also require local installation and browser registration.

Run on Windows x64 with an Intel Core i9-14900KS, Bun 1.4.5 and rustc 1.100.1.

```sh
cargo build --locked --release --manifest-path tests/native/Cargo.toml
bun run bench
```

The fixture starts with caption objects in the browser-side runtime and ends with 64,000-byte-bounded JSONL batches in that same runtime. The native side includes serialization, framed pipe transfer, processing and response decoding. The harness verifies identical results on each iteration. The optimized native comparator handles ordinary rows within the limit. Splitting an oversized single video is separately unit-tested. Each of three runs measures one cold request and 21 warm requests per workload.

| Entries | Input bytes | Warm Rust median range | Warm in-process median range | Speedup at middle medians |
|---|---:|---:|---:|---:|
| 1 | 21,108 | 0.238–0.530 ms | 0.077–0.130 ms | 4.16× |
| 10 | 211,072 | 1.568–1.922 ms | 0.435–0.484 ms | 4.22× |
| 100 | 2,110,883 | 12.165–13.881 ms | 4.346–5.018 ms | 2.80× |

Native first requests took 42–60 ms after launching the process. The 100-entry middle medians give about 156 MB/s native and 438 MB/s in process. Peak RSS reported by the combined Bun harness was 141,980–157,340 KiB. This includes both paths and test buffers. The packaged Chrome and Firefox ZIPs measured 10,277 and 10,378 bytes respectively. Two consecutive builds produced matching SHA-256 digests.

These are local measurements. The benchmark uses Bun as a proxy for the JavaScript engine. It excludes network requests, model latency and OS registration. There is no evidence of an equivalent whole-browser speedup.

## Resource review and coverage

- `playlist.js` owns the initiating port, progress state, active-job interval and in-memory archive. Completing, cancelling or leaving the playlist ends the job. Closing the result clears the archive. Manual download URLs are revoked after ten seconds.
- `background.js` owns a single temporary tab per job. It closes the tab in a finally block and on disconnect. The conversation belongs to the user and stays open.
- `transcript.js` bounds waiting for a stable transcript and removes the media listener. `chat.js` checks cancellation and time limits during composer, upload and reply waits. `core.js` retains no per-job state. No extension code opens sockets or spawns native processes.
- The benchmark closes its child input and waits for process exit. Browser tests close the Firefox WebDriver BiDi socket and close the whole temporary context. The packaging script waits for 7-Zip.
- Browser tests use temporary profiles, simulated lazy loading and two different transcript layouts. They exercise both file input and paste, an unavailable row, four cancellations and a traffic check. Both browsers returned to the original tab count after cancellation. Chromium CDP DOM counters after garbage collection were stable across cancellations.

**Audit incomplete.** The browser fixture cannot establish the completeness of every live transcript or model response. Extended soak tests, native handle counts, per-component peak memory and allocation traces, every timeout path and all supported browser and OS combinations remain unverified.
