import assert from "node:assert/strict";
import { readFileSync, existsSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import vm from "node:vm";
import { transpileModule, ModuleKind, ScriptTarget } from "typescript";

const require = createRequire(import.meta.url), cache = new Map();
function load(file) {
  file = resolve(file);
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} }; cache.set(file, module);
  const output = transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 } }).outputText;
  const localRequire = id => {
    if (!id.startsWith(".")) return require(id);
    const base = resolve(dirname(file), id);
    return load([base + ".ts", base + ".tsx", base].find(p => existsSync(p) && statSync(p).isFile()));
  };
  vm.runInThisContext(`(function(require,module,exports){${output}\n})`, { filename: file })(localRequire, module, module.exports);
  return module.exports;
}
const { parseYouTubeVideoId, validateYouTubeShadowingLibrary, mergeYouTubeShadowingLibraries,
  addYouTubeShadowingVideo, deleteYouTubeShadowingVideo } = load("src/features/youtube-shadowing/youtubeShadowingStorage.ts");
const id = "6o4869HA3Aw";
assert.equal(parseYouTubeVideoId(`https://www.youtube.com/shorts/${id}`), id);
assert.equal(parseYouTubeVideoId(`https://youtu.be/${id}`), id);
assert.equal(parseYouTubeVideoId(`https://www.youtube.com/watch?v=${id}`), id);
assert.equal(parseYouTubeVideoId("https://youtube.com.evil.example/shorts/6o4869HA3Aw"), null);
assert.equal(parseYouTubeVideoId("javascript:alert(1)"), null);
assert.equal(parseYouTubeVideoId("https://www.youtube.com/shorts/invalid"), null);
globalThis.crypto ??= { randomUUID: () => "test-uuid" };
const empty = validateYouTubeShadowingLibrary(undefined);
const first = addYouTubeShadowingVideo(empty, `https://youtu.be/${id}`, "en-US");
assert.equal(first.videos.length, 1);
assert.equal(first.videos[0].url, `https://www.youtube.com/shorts/${id}`);
assert.throws(() => addYouTubeShadowingVideo(first, `https://www.youtube.com/shorts/${id}`, "en-US"), /já está/);
const removed = deleteYouTubeShadowingVideo(first, first.videos[0].id);
assert.equal(removed.videos.length, 1);
assert.ok(removed.videos[0].deletedAt, "deletion tombstone must be retained");
const merged = mergeYouTubeShadowingLibraries(first, removed);
assert.ok(merged.videos[0].deletedAt, "deleted video must not be resurrected by an older device");
const restored = addYouTubeShadowingVideo(removed, `https://www.youtube.com/shorts/${id}`, "en-US");
assert.equal(restored.videos[0].deletedAt, undefined, "explicit re-add must restore video");
console.log("PASS: YouTube Shadowing URL parsing, deduplication, tombstones and merging.");
