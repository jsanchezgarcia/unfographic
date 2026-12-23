import { loadLocal, removeLocal, saveLocal } from "./storage";
import { storeBuild } from "./store";
import { settings } from "./account";
import { account, connect as connectChatgpt, disconnect as disconnectChatgpt, SignInError } from "./chatgpt";
import { sharedLinks, unshare } from "./links";
import { service } from "../src/core/brand";
import { allowance, connect, keyPage } from "./openrouter";
import "../src/web/web.css";

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const dollars = (amount: number) => "$" + amount.toFixed(2);
const say = (message: string) => { find("status").textContent = message; };

async function show() {
  const { openrouter, chatgpt, key, ahead, preference } = await settings();
  find("connect").hidden = Boolean(openrouter);
  find("connected").hidden = !openrouter;
  const toggle = find<HTMLInputElement>("ahead");
  toggle.checked = ahead;
  toggle.onchange = preference ? () => void saveLocal({ [preference]: toggle.checked }) : null;
  find<HTMLInputElement>("key").value = key ?? "";
  find("scrolling").hidden = !preference;
  find("owner").hidden = storeBuild || !key && location.hash !== "#owner";
  if (!storeBuild) {
    find("default-ahead").textContent = "Automatic checks cost extra and start on by default.";
    find("plan-connect").hidden = chatgpt;
    find("plan-connected").hidden = !chatgpt;
    if (chatgpt) {
      const { email } = (await account()) ?? {};
      find("plan-use").textContent = [email && `Signed in as ${email}.`, openrouter && "Disconnect OpenRouter to use ChatGPT."].filter(Boolean).join(" ");
    }
  }
  if (!openrouter) {
    if (storeBuild) find("default-ahead").textContent = (await loadLocal("aheadOpenRouter")).aheadOpenRouter
      ? "You previously enabled automatic checks. Confirm your choice when reconnecting."
      : "Automatic checks are off.";
    return;
  }
  find("spent").textContent = "";
  find<HTMLAnchorElement>("manage").href = await keyPage(openrouter);
  const used = await allowance(openrouter);
  if (used === "refused") {
    await removeLocal("openrouter");
    say("OpenRouter no longer accepts this connection. Connect it again.");
    return show();
  }
  find("spent").textContent = !used
    ? "Couldn’t load your spending. Check OpenRouter for your balance."
    : used.limit === null
      ? `${dollars(used.usage)} spent so far. You haven't set a cap.`
      : `${dollars(used.usage)} spent so far, with ${dollars(used.limit_remaining ?? 0)} left of your ${dollars(used.limit)} cap.`;
}

async function showLinks() {
  const links = await sharedLinks();
  find("sharing").hidden = links.length === 0;
  find("links").replaceChildren(
    ...links.map((link) => {
      const row = document.createElement("li");
      const open = Object.assign(document.createElement("a"), { href: service + "/r/" + link.id, target: "_blank", rel: "noreferrer", textContent: link.title });
      const until = Object.assign(document.createElement("span"), { textContent: "Expires " + new Date(link.expires).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) });
      const remove = Object.assign(document.createElement("button"), { className: "button", textContent: "Remove" });
      remove.setAttribute("aria-label", "Remove the link to " + link.title);
      remove.addEventListener("click", async () => {
        remove.disabled = true;
        say((await unshare(link)) ? "Link removed. It may still work for up to a minute." : "The link couldn't be removed. Try again.");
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
  if (storeBuild && (await loadLocal("aheadOpenRouter")).aheadOpenRouter) {
    const resume = confirm("Resume sending large images on X, including photos and screenshots, to OpenRouter and its AI provider as you scroll? This uses credits on the account you connect. Cancel to connect with automatic checks off.");
    if (!resume) await saveLocal({ aheadOpenRouter: false });
  }
  say("Finish signing in to OpenRouter in the new window.");
  await connect().then(
    () => say("Connected. You can go back to X."),
    () => {
      say("OpenRouter wasn't connected. Try again.");
    },
  );
  button.disabled = false;
  await show();
});
if (!storeBuild) {
  find("plan-button").addEventListener("click", async () => {
    const button = find<HTMLButtonElement>("plan-button");
    button.disabled = true;
    say("Allow the two addresses Chrome asks about. Unfographic needs them only while you sign in. Then sign in to ChatGPT in the tab that opens.");
    await connectChatgpt().then(
      () => say("Connected. You can go back to X."),
      (error: unknown) => {
        say(error instanceof SignInError ? error.message : "ChatGPT wasn't connected. Try again.");
      },
    );
    button.disabled = false;
    await show();
  });
  find("plan-disconnect").addEventListener("click", async () => {
    say((await disconnectChatgpt()) ? "Disconnected." : "Disconnected here. You can also remove Unfographic in ChatGPT's settings.");
    await show();
  });
}
find("disconnect").addEventListener("click", async () => {
  await removeLocal("openrouter");
  say("Disconnected.");
  await show();
});
if (!storeBuild) find("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  await saveLocal({ key: find<HTMLInputElement>("key").value.trim() });
  say("Saved.");
  await show();
});
window.addEventListener("hashchange", () => void show());
void show();
void showLinks();
