import assert from "node:assert/strict";
import { readFile, writeFile, readdir } from "node:fs/promises";

const root = "dist-store/";
const manifest = JSON.parse(await readFile(root + "manifest.json", "utf8"));
manifest.permissions = ["storage", "identity", "unlimitedStorage", "declarativeNetRequestWithHostAccess"];
manifest.host_permissions = ["https://unfographic.com/*", "https://pbs.twimg.com/*"];
manifest.optional_host_permissions = ["http://127.0.0.1/*", "https://auth.openai.com/*", "https://api.openai.com/*"];
manifest.content_scripts[0].matches = ["https://x.com/*"];
manifest.web_accessible_resources = [{ resources: ["reader.html"], matches: ["https://x.com/*"] }];
await writeFile(root + "manifest.json", JSON.stringify(manifest, null, 2) + "\n");
const html = await readFile(root + "options.html", "utf8");
assert(html.includes('id="scrolling"') && html.includes('id="plan-connect"'));
for (const file of await readdir(root, { recursive: true })) {
  if (/\.js$/.test(file)) {
    assert.doesNotMatch(await readFile(root + file, "utf8"), /\/api\/charts\//, file);
  }
}
