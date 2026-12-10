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
  addYouTubeShadowingVideo, deleteYouTubeShadowingVideo, setYouTubeShadowingFavorite } = load("src/features/youtube-shadowing/youtubeShadowingStorage.ts");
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


const spanish = addYouTubeShadowingVideo(first, `https://www.youtube.com/shorts/${id}`, "es-ES");
assert.equal(spanish.videos.length, 2, "same YouTube video may exist for two languages");
assert.equal(spanish.videos.filter(v => v.language === "en-US").length, 1);
assert.equal(spanish.videos.filter(v => v.language === "es-ES").length, 1);
const spanishRemoved = deleteYouTubeShadowingVideo(spanish, spanish.videos.find(v => v.language === "es-ES").id);
assert.ok(spanishRemoved.videos.find(v => v.language === "es-ES").deletedAt);
assert.equal(spanishRemoved.videos.find(v => v.language === "en-US").deletedAt, undefined, "deletion must not affect other languages");
const mergedLanguages = mergeYouTubeShadowingLibraries(first, spanishRemoved);
assert.equal(mergedLanguages.videos.length, 2, "merge preserves per-language video records");
assert.ok(mergedLanguages.videos.find(v => v.language === "es-ES").deletedAt);
let capped = empty;
for (let i = 0; i < 10; i++) {
  capped = addYouTubeShadowingVideo(capped, `https://www.youtube.com/shorts/${String(i).padStart(11, "0")}`, "en-US");
}
assert.throws(() => addYouTubeShadowingVideo(capped, "https://www.youtube.com/shorts/AAAAAAAAAAA", "en-US"), /Limite de 10/);
const differentLanguage = addYouTubeShadowingVideo(capped, "https://www.youtube.com/shorts/AAAAAAAAAAA", "fr-FR");
assert.equal(differentLanguage.videos.filter(v => !v.deletedAt && v.language === "fr-FR").length, 1);
const withSpace = deleteYouTubeShadowingVideo(capped, capped.videos[0].id);
const afterDelete = addYouTubeShadowingVideo(withSpace, "https://www.youtube.com/shorts/AAAAAAAAAAA", "en-US");
assert.equal(afterDelete.videos.filter(v => !v.deletedAt && v.language === "en-US").length, 10);
console.log("PASS: per-language video isolation and 10-video limit.");

const favoritedPersonal = setYouTubeShadowingFavorite(first, "en-US", id, true);
assert.equal(favoritedPersonal.favorites.find(entry => entry.youtubeVideoId === id && entry.language === "en-US")?.favorite, true);
const favoritedOtherLanguage = setYouTubeShadowingFavorite(favoritedPersonal, "es-ES", id, true);
const unfavoritedPersonal = setYouTubeShadowingFavorite(favoritedOtherLanguage, "en-US", id, false);
assert.equal(unfavoritedPersonal.favorites.find(entry => entry.youtubeVideoId === id && entry.language === "en-US")?.favorite, false);
assert.equal(unfavoritedPersonal.favorites.find(entry => entry.youtubeVideoId === id && entry.language === "es-ES")?.favorite, true);
const mergedFavorites = mergeYouTubeShadowingLibraries(favoritedPersonal, unfavoritedPersonal);
assert.equal(mergedFavorites.favorites.find(entry => entry.youtubeVideoId === id && entry.language === "en-US")?.favorite, false, "newer unfavorite must survive synchronization");
console.log("PASS: personal Shorts favorites, per-language isolation and synchronization.");
