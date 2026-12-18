# Preview verification

## Performance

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

- `playlist.js` owns the initiating port, progress state, active-job interval and in-memory archive. Completing, cancelling or leaving the playlist ends the job. Closing the result clears the archive. Download URLs are revoked after ten seconds.
- `background.js` owns a single temporary tab per job. It closes the tab in a finally block and on disconnect. The conversation belongs to the user and stays open.
- `transcript.js` bounds waiting for a stable transcript and removes the media listener. `chat.js` checks cancellation and time limits during composer, upload and reply waits. `core.js` retains no per-job state. No extension code opens sockets or spawns native processes.
- The benchmark closes its child input and waits for process exit. Browser tests close the Firefox WebDriver BiDi socket and close the whole temporary context. The packaging script waits for 7-Zip.
- Browser tests use temporary profiles, simulated lazy loading and two different transcript layouts. They exercise both file and inline handoff, an unavailable row, four cancellations and a traffic check. Both browsers returned to the original tab count after cancellation. Chromium CDP DOM counters after garbage collection were stable across cancellations.

**Audit incomplete.** The browser fixture cannot establish the completeness of every live transcript or model response. A YouTube traffic check stopped the live playlist run. The signed-in flows, extended soak tests, native handle counts, per-component peak memory and allocation traces, every timeout path, and other OSes remain unverified. There is no previous release for regression deltas.
