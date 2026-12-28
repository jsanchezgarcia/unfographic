// Run from the repository with Playwright installed. All requests are intercepted.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const extension = resolve(process.argv[2] ?? "dist-store");
const profile = await mkdtemp(join(tmpdir(), "unfographic-smoke-"));
const calls = [];
let context;
const sample = "https://pbs.twimg.com/media/sample?format=png&name=small";
async function launch() {
  context = await chromium.launchPersistentContext(profile, {
    executablePath: chromium.executablePath(),
    headless: true,
    args: ["--disable-extensions-except=" + extension, "--load-extension=" + extension],
  });
  context.setDefaultTimeout(10000);
  await context.route("https://**/*", async route => {
    const { hostname, pathname } = new URL(route.request().url());
    if (hostname === "x.com") return route.fulfill({ contentType: "text/html", body: '<article><a href="/test/status/123/photo/1"><img width="420" height="315" src="' + (calls.length ? sample : sample.replace("sample", "failed")) + '"></a></article>' });
    if (hostname === "pbs.twimg.com") return route.fulfill({ path: "fixtures/made-table/image.png" });
    calls.push(pathname);
    if (pathname === "/api/free") {
      if (calls.length === 1) return route.fulfill({ status: 429, json: { error: "Slow down" } });
      if (calls.length === 2) return route.fulfill({ status: 403, json: { error: "Quota" } });
      const events = [{patch:{title:"Test",items:[{id:"a",label:"Sample row",position:null}]}},{listed:true},{done:true,left:4}];
      return route.fulfill({ contentType: "application/x-ndjson", body: events.map(e => JSON.stringify(e)).join("\n") + "\n" });
    }
    if (hostname === "openrouter.ai" && ["/api/v1/auth/keys", "/api/v1/key"].includes(pathname)) {
      return route.fulfill({ headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, json: { key: "test-connection", data: { usage: 0, limit: 5, limit_remaining: 5 } } });
    }
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const options = await context.newPage();
  await options.goto(new URL("options.html", worker.url()).href);
  await options.evaluate(() => {
    chrome.identity.launchWebAuthFlow = async ({url}) => {
      const params = new URL(url).searchParams;
      return params.get("callback_url") + "?code=fake&state=" + params.get("state");
    };
  });
  return options;
}

async function openChart() {
  const page = await context.newPage();
  await page.goto("https://x.com/home");
  await page.bringToFront();
  await page.locator("img").hover();
  const button = page.getByRole("button", {name:"Unfographic"});
  await button.waitFor();
  assert(!calls.includes("/api/v1/chat/completions"));
  await button.click();

  return page;
}

try {
  const options = await launch();
  console.log("Chrome", context.browser().version());
  assert(await options.locator("#plan-button").isVisible());
  assert.deepEqual((await options.evaluate(() => chrome.permissions.getAll())).origins.filter(origin => /openai|127/.test(origin)), []);
  let blocked = 0;
  await context.route("**/assets/reader-*.js", route => blocked++ ? route.continue() : route.abort());
  const failed = await openChart();
  await failed.getByText("The reader didn’t open").waitFor({timeout: 15000});
  assert.deepEqual(calls, []);
  await failed.getByRole("button", {name:"Try again"}).click();
  await failed.frameLocator("iframe").getByText("Try again", {exact:true}).waitFor();
  assert.deepEqual(calls, ["/api/free"]);
  await failed.frameLocator("iframe").getByText("Try again", {exact:true}).click();
  await failed.frameLocator("iframe").getByText("Connect an account").waitFor();
  await failed.keyboard.press("Escape");
  await failed.locator("iframe:visible").waitFor({state:"hidden"});
  assert.deepEqual(calls, ["/api/free", "/api/free"]);
  const success = await openChart();
  await success.frameLocator("iframe").getByText("4 free reads left").waitFor();
  await options.bringToFront();
  await options.click("#connect-button");
  await options.locator("#disconnect").waitFor();
  assert.equal(await options.isChecked("#ahead"), false);
  await failed.bringToFront();
  await failed.locator("img").evaluate(img => { img.src = "https://pbs.twimg.com/media/uncached?format=png&name=small"; });
  await failed.locator("img").hover();
  await failed.getByRole("button", { name: "Unfographic" }).waitFor();
  await failed.waitForTimeout(1400);
  assert.equal(calls.filter(path => path === "/api/free").length, 3);
  assert(!calls.includes("/api/v1/chat/completions"));
  await options.bringToFront();
  const protectedFields = await options.evaluate(async () => {
    const saved = await chrome.storage.local.get(null);
    return ["reads","install","openrouter"].filter(k => saved[k]?.data && saved[k]?.iv);
  });
  assert.equal(protectedFields.length, 3);
  await options.check("#ahead");
  await options.click("#disconnect");
  await options.getByText(/previously enabled/).waitFor();
  const confirmation = options.waitForEvent("dialog");
  const reconnect = options.click("#connect-button");
  const dialog = await confirmation;
  assert.match(dialog.message(), /Resume sending large images/);
  await dialog.dismiss();
  await reconnect;
  await options.locator("#disconnect").waitFor();
  assert.equal(await options.isChecked("#ahead"), false);
  await context.close();
  const restarted = await launch();
  await restarted.locator("#disconnect").waitFor();
  const cached = await openChart();
  await cached.frameLocator("iframe").getByText("Sample row").waitFor();
  assert.equal(calls.filter(path => path === "/api/free").length, 3);
  assert(calls.every(path => ["/api/free","/api/v1/auth/keys","/api/v1/key"].includes(path)));
  console.log("PASS reader recovery, encrypted cache across restart, click-only defaults, rate limit, hidden overlay, no extra calls", calls);
} finally {
  await context?.close();
  await rm(profile, {recursive:true, force:true});
}
