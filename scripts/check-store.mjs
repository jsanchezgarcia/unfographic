import assert from "node:assert/strict";
import { readFile, writeFile, readdir } from "node:fs/promises";

const root = "dist-store/";
const manifest = JSON.parse(await readFile(root + "manifest.json", "utf8"));
manifest.permissions = ["storage", "identity"];
manifest.host_permissions = ["https://skim.juansg-eng.workers.dev/*", "https://pbs.twimg.com/*"];
delete manifest.optional_host_permissions;
manifest.content_scripts[0].matches = ["https://x.com/*"];
manifest.web_accessible_resources = [{ resources: ["reader.html"], matches: ["https://x.com/*"] }];
await writeFile(root + "manifest.json", JSON.stringify(manifest, null, 2) + "\n");
const path = root + "options.html";
const html = (await readFile(path, "utf8")).replace(/<section hidden id="plan-connect"[\s\S]*?(?=<label class="switch")/, "");
assert(html.includes('id="scrolling"') && !html.includes("ChatGPT"));
await writeFile(path, html);
for (const file of await readdir(root, { recursive: true })) {
  if (/\.js$/.test(file)) {
    assert.doesNotMatch(await readFile(root + file, "utf8"), /openai\.com|chatgpt\.com|dynamic_agent_client|updateSessionRules|\/api\/charts\//, file);
  }
}
