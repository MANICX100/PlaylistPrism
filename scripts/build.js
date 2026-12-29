import { mkdir, copyFile, rm } from "node:fs/promises";
import { resolve } from "node:path";

const source = await Bun.file("src/manifest.json").json();
const files = [
  "background.js",
  "options.html",
  "options.js",
  ...source.content_scripts.flatMap((s) => [...s.js, ...(s.css || [])]),
];
for (const target of ["chrome", "firefox"]) {
  const manifest = structuredClone(source);
  if (target === "firefox") {
    manifest.background = { scripts: ["background.js"] };
    manifest.browser_specific_settings = {
      gecko: {
        id: "playlistprism@manicx100.github.io",
        data_collection_permissions: { required: ["websiteContent", "browsingActivity"] },
      },
    };
  }
  const dir = resolve("dist", target);
  await mkdir(dir, { recursive: true });
  const paths = [...new Set(files)].sort();
  for (const name of paths) await copyFile("src/" + name, dir + "/" + name);
  await Bun.write(dir + "/manifest.json", JSON.stringify(manifest, null, 2) + "\n");
  const output = resolve("dist", "PlaylistPrism-" + target + ".zip");
  await rm(output, { force: true });
  const args = [
    "7z",
    "a",
    "-tzip",
    "-mx=9",
    "-mtc=off",
    "-mta=off",
    "-mtm=off",
    output,
    "manifest.json",
    ...paths,
  ];
  const result = Bun.spawnSync(args, { cwd: dir });
  if (result.exitCode) throw Error(result.stderr.toString());
  console.log(target, manifest.version, Bun.file(output).size);
}
