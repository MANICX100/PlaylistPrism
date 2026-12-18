// Compare identical JSONL output, including the native messaging boundary.
import { strict as assert } from "node:assert";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const bin = resolve(
  "tests/native/target/release/prism-baseline" + (process.platform === "win32" ? ".exe" : ""),
);
const local = existsSync("src/core.js");
if (local) await import("../src/core.js");
const rounds = 21;
function median(samples) {
  return samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)].toFixed(3);
}
for (const count of [1, 10, 100]) {
  const rows = Array.from({ length: count }, (_, i) => ({
    index: i + 1,
    title: "Package review " + i,
    url: "https://www.youtube.com/watch?v=abcdefghijk",
    transcript: "0:10 Install the π package.\n".repeat(700),
  }));
  const proc = Bun.spawn([bin], { stdin: "pipe", stdout: "pipe" });
  const reader = proc.stdout.getReader();
  let buffer = Buffer.alloc(0);
  async function read(length) {
    while (buffer.length < length) {
      const { value, done } = await reader.read();
      if (done) throw Error("Unexpected EOF");
      buffer = Buffer.concat([buffer, value]);
    }
    const part = buffer.subarray(0, length);
    buffer = buffer.subarray(length);
    return part;
  }
  const native = [],
    js = [];
  let bytes = 0;
  try {
    for (let i = 0; i <= rounds; i++) {
      let start = performance.now();
      const data = Buffer.from(JSON.stringify(rows));
      const header = Buffer.alloc(4);
      header.writeUInt32LE(data.length);
      proc.stdin.write(header);
      proc.stdin.write(data);
      await proc.stdin.flush();
      const result = [];
      // The fixed-size inputs fit exactly three entries per 64 kB frame.
      for (let n = 0; n < Math.ceil(count / 3); n++) {
        const len = (await read(4)).readUInt32LE();
        const batch = JSON.parse((await read(len)).toString());
        result.push(batch);
      }
      const elapsed = performance.now() - start;
      bytes = data.length;
      if (i) native.push(elapsed);
      else console.log("First native request (ms)", elapsed.toFixed(3));
      if (local) {
        start = performance.now();
        const batches = Prism.batches(rows);
        if (i) js.push(performance.now() - start);
        assert.deepEqual(batches, result);
      }
    }
  } finally {
    proc.stdin.end();
    reader.releaseLock();
    await proc.exited;
  }
  console.log({
    count,
    bytes,
    nativeMs: median(native),
    inProcessMs: local ? median(js) : null,
    peakRSS: process.resourceUsage().maxRSS,
  });
}
