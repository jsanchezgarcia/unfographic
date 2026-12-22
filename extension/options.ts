import { settings } from "./account";
import { account, connect as connectChatgpt, disconnect as disconnectChatgpt, SignInError } from "./chatgpt";
import { freeReads } from "../src/core/free";
import { service, sharedLinks, unshare } from "./links";
import { allowance, connect, keyPage } from "./openrouter";
import "../src/web/web.css";

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const dollars = (amount: number) => "$" + amount.toFixed(2);
const say = (message: string) => { find("status").textContent = message; };

async function show() {
  const { openrouter, chatgpt, key, ahead } = await settings();
  find("connect").hidden = Boolean(openrouter);
  find("connected").hidden = !openrouter;
  find<HTMLInputElement>("ahead").checked = ahead;
  find<HTMLInputElement>("key").value = key ?? "";
  const own = Boolean(openrouter || chatgpt || key);
  find("scrolling").hidden = !own;
  find("free").hidden = own;
  if (!own) {
    const left = ((await chrome.storage.local.get("freeLeft")).freeLeft as number | undefined) ?? freeReads;
    find("free").textContent = `${left ? `You have ${left} free ${left === 1 ? "read" : "reads"} left.` : "You have no free reads left."} An image is sent only when you click its button, through Unfographic's server, which doesn't keep it.`;
  }
  find("plan-connect").hidden = chatgpt;
  find("plan-connected").hidden = !chatgpt;
  if (chatgpt) {
    const { email } = (await account()) ?? {};
    find("plan-use").textContent = [email && `Signed in as ${email}.`, openrouter && "OpenRouter is used first because it is faster."].filter(Boolean).join(" ");
  }
  if (!openrouter) return;
  find("spent").textContent = "";
  find<HTMLAnchorElement>("manage").href = await keyPage(openrouter);
  const used = await allowance(openrouter);
  if (used === "refused") {
    await chrome.storage.local.remove("openrouter");
    say("OpenRouter no longer accepts that connection. Connect again to keep reading.");
    return show();
  }
  find("spent").textContent = !used
    ? "OpenRouter could not be reached, so your spending isn't shown."
    : used.limit === null
      ? `${dollars(used.usage)} spent so far. You have not set a cap.`
      : `${dollars(used.usage)} spent so far, with ${dollars(used.limit_remaining ?? 0)} left of your ${dollars(used.limit)} cap.`;
}

async function showLinks() {
  const links = await sharedLinks();
  find("sharing").hidden = links.length === 0;
  find("links").replaceChildren(
    ...links.map((link) => {
      const row = document.createElement("li");
      const open = Object.assign(document.createElement("a"), { href: service + "/r/" + link.id, target: "_blank", rel: "noreferrer", textContent: link.title });
      const until = Object.assign(document.createElement("span"), { textContent: "Until " + new Date(link.expires).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) });
      const remove = Object.assign(document.createElement("button"), { className: "button", textContent: "Remove" });
      remove.setAttribute("aria-label", "Remove the link to " + link.title);
      remove.addEventListener("click", async () => {
        remove.disabled = true;
        say((await unshare(link)) ? "Link removed. It can take a minute to stop working everywhere." : "The link could not be removed. Try again.");
        await showLinks();
      });
      row.append(open, until, remove);
      return row;
    }),
  );
}

find("connect-button").addEventListener("click", async () => {
  const button = find<HTMLButtonElement>("connect-button");
  button.disabled = true;
  say("Finish signing in to OpenRouter in the window that opened.");
  await connect().then(
    async () => {
      await chrome.storage.local.set({ ahead: true });
      say("Connected. You can go back to X.");
    },
    (error: unknown) => {
      console.error(error);
      say("OpenRouter was not connected. Try again.");
    },
  );
  button.disabled = false;
  await show();
});
find("plan-button").addEventListener("click", async () => {
  const button = find<HTMLButtonElement>("plan-button");
  button.disabled = true;
  say("Chrome will ask to let Unfographic use 127.0.0.1 and auth.openai.com, which it needs only while you sign in. Then finish signing in to ChatGPT in the tab that opens.");
  await connectChatgpt().then(
    async () => {
      if (!(await settings()).openrouter) await chrome.storage.local.set({ ahead: false });
      say("Connected. You can go back to X.");
    },
    (error: unknown) => {
      console.error(error);
      say(error instanceof SignInError ? error.message : "ChatGPT was not connected. Try again.");
    },
  );
  button.disabled = false;
  await show();
});
find("plan-disconnect").addEventListener("click", async () => {
  say((await disconnectChatgpt()) ? "Disconnected." : "Disconnected here. You can also remove Unfographic in ChatGPT's settings.");
  await show();
});
find("disconnect").addEventListener("click", async () => {
  await chrome.storage.local.remove("openrouter");
  say("Disconnected.");
  await show();
});
find("ahead").addEventListener("change", () => void chrome.storage.local.set({ ahead: find<HTMLInputElement>("ahead").checked }));
find("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  await chrome.storage.local.set({ key: find<HTMLInputElement>("key").value.trim() });
  say("Saved.");
  await show();
});
void show();
void showLinks();
