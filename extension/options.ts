import { settings } from "./account";
import { account, connect as connectChatgpt, disconnect as disconnectChatgpt, SignInError } from "./chatgpt";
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
  say("Finish signing in to ChatGPT in the tab that opens.");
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
});
void show();
