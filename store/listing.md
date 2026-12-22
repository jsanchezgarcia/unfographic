# Chrome Web Store listing

Text and answers for the developer dashboard. Images are in this folder. The zip to upload is the contents of `dist-extension` after `pnpm build:extension`.

## Store listing

**Name:** Unfographic

**Summary** (from the manifest): Turn a crowded infographic on X into a list you can search and sort.

**Category:** Productivity. **Language:** English.

**Description:**

> Some charts on X pack 80 labels into one image. Unfographic turns them into lists you can search and sort.
>
> Hover over a chart and click the yellow Unfographic button. You’ll see:
>
> - the items it can read, as a list you can search, sort and filter
> - a short summary of what the chart shows
> - the original image next to the list
> - a table you can copy into a spreadsheet
> - an option to create a public link that expires after 90 days
>
> It reads scatter plots, rankings, tier lists, tables and cheat sheets.
>
> Cost
> You can try up to five charts free, while the shared free budget lasts. After that, connect one of your own accounts:
> - OpenRouter: usually under a cent a chart. You choose a spending cap when you connect.
> - ChatGPT: slower, and counts toward your paid plan's limits.
>
> Which images get sent
> An AI service reads the charts, so images leave your computer. Before you connect an account, an image is sent only when you click its button. OpenRouter checks large images as you scroll, including photos and screenshots. These checks cost money even if you don’t click. You can turn off “Read charts as I scroll” in settings. It’s off by default for ChatGPT.
>
> Accuracy
> It can miss items on very crowded images or put one in the wrong place. Values marked ~ are estimates from the chart's axes. Check the original before you rely on a number.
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

> No account is needed to test. Sign in to X, open a post with a chart image, point at the image and click the "Unfographic" button at its top right. A new install opens a welcome page with a practice chart, and gets five free reads.
>
> Without a connected account the button appears on every large image, because nothing is sent until you click. An image with no chart in it shows "We couldn’t find a list"

Free reads must be on, with budget left, while the review is open.
