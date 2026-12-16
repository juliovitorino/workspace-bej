// Run after npx playwright-core install chromium, or set CHROMIUM_PATH to a local executable.
// Uses an isolated browser context and synthetic catalogs, never the user's storage.
import { chromium } from "playwright-core";
import { createServer } from "vite";
import assert from "node:assert/strict";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const server = await createServer({
  configFile: false, server: { host: "127.0.0.1", hmr: false }, optimizeDeps: { entries: [] }
});
try {
  await server.listen();
  const page = await browser.newPage();
  const key = "mental-hashmap-data-v4-target-hq-only-source-description-pt-BR-en-US";
  const other = key.replace("en-US", "es-ES");
  const personal = ["bej-study-v2:hourly:en-US:2026-12", "bej:small-talk:answer-overrides:v1", "mental-hashmap-student-language"];
  await page.route("**/test-cache", route => route.fulfill({ contentType: "text/html", body: "<html></html>" }));
  await page.route("**/sample-hashmap-*.json", route => route.abort());
  await page.goto(server.resolvedUrls.local[0] + "test-cache");
  await page.evaluate(({ key, other, personal }) => {
    const fixture = (language, english) => JSON.stringify({
      metadata: { schemaVersion: "4.0.0", language, sourceLanguage: "pt-BR" },
      mentalMap: [{ id: "1", intention: "Olá", english, sourceTags: [], targetTags: [], examples: [] }]
    });
    localStorage.setItem(key, fixture("en-US", "x".repeat(4312000)));
    localStorage.setItem(other, fixture("es-ES", "Hola"));
    personal.forEach(k => localStorage.setItem(k, "preservar"));
  }, { key, other, personal });
  const load = () => page.evaluate(async () => {
    const { loadHashmap } = await import("/src/services/hashmapService.ts");
    const { source, data } = await loadHashmap();
    const english = data.mentalMap[0].english;
    return [source, english.length, english.slice(0, 5)];
  });
  assert.deepEqual(await load(), ["cache", 4312000, "xxxxx"]);
  await page.waitForFunction(([a, b]) => !localStorage.getItem(a) && !localStorage.getItem(b), [key, other]);
  await page.reload();
  assert.deepEqual(await load(), ["cache", 4312000, "xxxxx"]);
  assert.equal(await page.evaluate(async () => {
    const { loadHashmap } = await import("/src/services/hashmapService.ts");
    return (await loadHashmap("es-ES")).data.mentalMap[0].english;
  }), "Hola");

  await page.route("**/sample-hashmap-*.json", route => {
    const language = route.request().url().split("hashmap-")[1].split(".json")[0];
    return route.fulfill({ json: {
      metadata: { schemaVersion: "4.0.0", language },
      mentalMap: [{ id: "1", intention: language === "en-US" ? "Hello" : "Olá" }]
    } });
  });
  assert.deepEqual(await load(), ["remote", 5, "Hello"]);
  await page.waitForFunction(async () => {
    const { getHashmapCache } = await import("/src/services/cacheService.ts");
    return (await getHashmapCache())?.mentalMap[0].english === "Hello";
  });
  await page.route("**/sample-hashmap-*.json", route => route.abort());
  await page.reload();
  assert.deepEqual(await load(), ["cache", 5, "Hello"]);
  await page.evaluate(async () => {
    const { clearHashmapCache, getHashmapCache } = await import("/src/services/cacheService.ts");
    await clearHashmapCache();
    if (await getHashmapCache() || !(await getHashmapCache("es-ES"))) throw Error("Pair isolation");
  });

  await page.evaluate(async key => {
    const { getHashmapCache, saveHashmapCache } = await import("/src/services/cacheService.ts");
    const data = await getHashmapCache("es-ES");
    localStorage.setItem(key, JSON.stringify(data));
    if (await getHashmapCache()) throw Error("Wrong language accepted");
    data.metadata.language = "en-US";
    const raw = JSON.stringify(data);
    localStorage.setItem(key, raw);
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      request.onsuccess = () => this.transaction.abort();
      return request;
    };
    await saveHashmapCache(data);
    if (localStorage.getItem(key) !== raw) throw Error("Lost legacy copy on abort");
    IDBObjectStore.prototype.put = function (_, id) {
      return put.call(this, "corrupt", id);
    };
    await saveHashmapCache(data);
    if (localStorage.getItem(key) !== raw) throw Error("Lost legacy copy on read-back mismatch");
    IDBObjectStore.prototype.put = put;
    const saving = saveHashmapCache(data);
    localStorage.setItem(key, "another-tab");
    await saving;
    if (localStorage.getItem(key) !== "another-tab") throw Error("Concurrent update removed");
    localStorage.setItem(key, raw);
    await saveHashmapCache(data);
    if (localStorage.getItem(key) !== null) throw Error("Verified copy retained in localStorage");
    localStorage.setItem(key, raw);
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = () => {
      const request = {};
      queueMicrotask(() => request.onblocked());
      return request;
    };
    if (!(await getHashmapCache())) throw Error("Blocked database prevented fallback");
    IDBFactory.prototype.open = open;
    Object.defineProperty(window, "indexedDB", { value: undefined });
  }, key);
  assert.deepEqual(await load(), ["cache", 4, "Hola"]);
  assert.ok(await page.evaluate(keys => keys.every(k => localStorage.getItem(k) === "preservar"), personal));
  console.log("OK: IndexedDB migration, offline reload, refresh, language isolation, abort and legacy fallback");
} finally {
  await server.close();
  await browser.close();
}
