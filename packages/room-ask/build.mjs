import { createRequire } from "node:module";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join, resolve } from "node:path";

// Build just the Hub-served entry using the same web workspace versions as the
// full T3 build. It has no dependency on the provider or orchestration server.
const root = fileURLToPath(new URL("../../apps/web/", import.meta.url));
const requireWeb = createRequire(join(root, "package.json"));
const { build } = await import(pathToFileURL(requireWeb.resolve("vite")));
const outDir = resolve(process.argv[2] ?? join(root, "dist-room-ask"));
await mkdir(outDir, { recursive: true });
// The standalone evidence pane uses plaintext and its two local themes. Keep
// optional language catalogs and alternative engines out of the Hub artifact.
const unused = new Set(["./backends/highlights.js", "@pierre/highlights/themes/loader",
  "@pierre/theming/themes", "shiki/langs", "shiki/engine/oniguruma", "shiki/wasm"]);
await build({
  plugins: [{
    name: "room-evidence-plaintext", enforce: "pre",
    resolveId(id, importer) {
      if (importer?.includes("/@pierre/diffs/") && unused.has(id)) return "\0room-evidence-unused";
    },
    load(id) {
      if (id === "\0room-evidence-unused") return 'throw new Error("Unsupported evidence highlighting mode")';
    },
  }],
  configFile: false,
  root,
  build: {
    outDir,
    emptyOutDir: false,
    license: { fileName: "room-ask-assets/THIRD-PARTY.md" },
    assetsDir: "room-ask-assets",
    modulePreload: { polyfill: false },
    rolldownOptions: { input: join(root, "room-ask.html") },
  },
});
// The Hub copies just this HTML and asset directory. Keep runtime notices in
// that distribution, including scheduler when pnpm isolates transitive packages.
const requireReactDom = createRequire(
  requireWeb.resolve("react-dom/package.json"),
);
const licenses = [];
for (const [name, manifest] of [
  ["React", requireWeb.resolve("react/package.json")],
  ["React DOM", requireWeb.resolve("react-dom/package.json")],
  ["Scheduler", requireReactDom.resolve("scheduler/package.json")],
]) {
  licenses.push(
    name + "\n" + (await readFile(join(dirname(manifest), "LICENSE"), "utf8")),
  );
}
await writeFile(
  join(outDir, "room-ask-assets", "NOTICE.txt"),
  licenses.join("\n"),
);
