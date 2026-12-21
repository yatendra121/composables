// Checks what npm users get, which the specs (they import src) can't: every file package.json
// publishes exists, and the built entry has the same exports as src and sends a request.
// Run it after `pnpm build`.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const { publishConfig } = JSON.parse(read("package.json"));

const { types, default: entry } = publishConfig.exports["."];
for (const path of [types, entry, publishConfig.main, publishConfig.module, publishConfig.types]) {
    assert.ok(existsSync(new URL(path, root)), `${path} is missing: run pnpm build`);
}

// The names listed in src/index.ts, leaving out types, which don't exist at runtime.
const expected = [...read("src/index.ts").matchAll(/^export \{([^}]*)\}/gm)]
    .flatMap(([, names]) => names.split(","))
    .map((name) => name.trim())
    .filter(Boolean);
const built = await import(new URL(entry, root).href);
assert.deepEqual(Object.keys(built).sort(), expected.sort());

const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end('{"name":"Ann"}');
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
try {
    const url = `http://127.0.0.1:${server.address().port}/`;
    assert.deepEqual(await built.useAsyncAxios(url), { name: "Ann" });
    assert.deepEqual(await built.useAxios(url, { immediate: false }).execute(), { name: "Ann" });
} finally {
    server.closeAllConnections();
    server.close();
}

console.log(`dist OK: ${expected.length} exports`);
