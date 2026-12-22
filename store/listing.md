# Chrome Web Store listing

Text and answers for the developer dashboard. Images are in this folder. The zip to upload is the contents of `dist-extension` after `pnpm build:extension`.

## Store listing

**Name:** Unfographic

**Summary** (from the manifest): Turn a crowded infographic on X into a list you can search and sort.

**Category:** Productivity. **Language:** English.

**Description:**

> Hover over a chart on X and click Unfographic. Search, sort and filter the list beside the original image.
>
> Read a short summary, copy the table into a spreadsheet or share a public link. Links expire after 90 days.
>
> Cost
> Try up to five charts free. For more, connect an account:
> - OpenRouter: usually under a cent per chart. You can set a spending cap.
> - ChatGPT: reads count toward your paid plan’s limits.
>
> Which images get sent
> Free reads send images to OpenRouter only when you click. ChatGPT also waits for a click by default.
>
> “Read charts as I scroll” is on by default for OpenRouter. OpenRouter charges for checking large images, including photos and screenshots. If you turn it off, it stays off when you reconnect.
>
> Accuracy
> AI can miss or misplace items. Check numbers against the original, especially estimates marked ~.
>
> The code is open source: https://github.com/jsanchezgarcia/unfographic
>
> Unfographic is not affiliated with X, OpenAI or OpenRouter.

**Homepage:** https://skim.juansg-eng.workers.dev
**Support:** https://github.com/jsanchezgarcia/unfographic/issues

| Image | File |
| --- | --- |
| Store icon, 128x128 | `extension/public/icons/128.png` |
| Small promo tile, 440x280 | `promo-440x280.png` |
| Screenshots, 1280x800, in order | `1-list.png`, `2-summary.png`, `3-table.png`, `4-welcome.png`, `5-settings.png` |

## Privacy practices

**Single purpose:** Turn charts and infographics in X posts into a list the user can search, sort and filter.

| Permission | Justification |
| --- | --- |
| `storage` | Saves the user's settings, their OpenRouter or ChatGPT connection, a count of free reads left, their last 50 results and the links they have shared. |
| `identity` | Opens OpenRouter's sign-in window and receives the result, so the user can connect their account. |
| `declarativeNetRequestWithHostAccess` | During ChatGPT sign-in, OpenAI returns the user to a 127.0.0.1 address. A temporary rule stops Chrome loading that address, and the extension reads the sign-in code from it. The rule is removed when sign-in ends. |
| Host: `x.com`, `twitter.com` (content script) | Shows the Unfographic button on images in posts and opens the reader over the page. |
| Host: `pbs.twimg.com` | Downloads the image the user wants to read. X serves post images from this address. |
| Host: `skim.juansg-eng.workers.dev` | Unfographic's own server, which handles free reads and shared links. |
| Host: `api.openai.com` | Sends images to OpenAI when the user has connected ChatGPT. |
| Optional hosts: `127.0.0.1`, `auth.openai.com` | Requested only when the user clicks Connect ChatGPT, and given back when sign-in ends. |

**Remote code:** No. All code is in the package. The AI services return text, which is shown as data and never run.

**Data collected.** Tick:

| Category | Why |
| --- | --- |
| Personally identifiable information | The email address on a connected ChatGPT account is shown in the settings. It is stored only on the user's computer. |
| Authentication information | The OpenRouter key or ChatGPT sign-in. Stored on the user's computer and sent only to that service. |
| Location | Covers IP addresses. The server uses one to limit free reads and keeps only a keyed hash that changes daily. |
| Website content | Images from X posts, sent to be read. When the user makes a link, the list, the image's address and the post's address are saved for 90 days. |

Leave the others unticked. All three certifications apply: data is not sold, not used for unrelated purposes, and not used for creditworthiness or lending.

**Privacy policy:** https://skim.juansg-eng.workers.dev/privacy

## Notes for the reviewer

> Try the sample chart on the welcome page without an account. To test on X, sign in to X, hover over a chart and click “Unfographic” at the top right. You can try up to five charts free.
>
> Without a connected account the button appears on every large image, because nothing is sent until you click. An image with no chart in it shows "We couldn’t find a list"

Free reads must be on, with budget left, while the review is open.
