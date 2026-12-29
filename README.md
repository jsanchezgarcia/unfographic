# Unfographic

A Chrome extension that turns a crowded infographic on X into a list you can search, sort and filter.

Try an example at https://unfographic.com.

## Unlisted release candidate

Run `pnpm build:store` and package the contents of `dist-store` only. The store variant supports free reads, OpenRouter and ChatGPT on x.com. Automatic checks require opt-in. The owner path is excluded. See [submission notes](store/listing.md) for release gates. A different extension ID starts with separate storage. Remove unwanted links in the original installation before switching. The instructions and defaults below describe the developer build.

## Install

The extension is not in the Chrome Web Store yet. To build it yourself:

```sh
pnpm install
pnpm build:extension
```

Open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and pick the `dist-extension` folder. Try up to five charts free. For more, connect an account in settings.

| Account | What it costs you | Speed |
| --- | --- | --- |
| OpenRouter | Usually under a cent a chart. You choose a spending cap when you connect. | Fastest |
| ChatGPT | Counts toward your paid plan's limits. | Slower |

## Where your images go

- **Connected account:** your browser sends images straight to OpenRouter or OpenAI. The last 50 results are kept in your browser.
- **Read charts as I scroll:** when this is on, large images on X are sent to the connected service before you click. It starts on for OpenRouter and off for ChatGPT. The extension remembers your choice for each service when you reconnect.
- **Keyboard and touch:** the button also appears when a post is focused with the keyboard or its image is tapped. Alt+Shift+U reads the focused image, or the one nearest the middle of the screen, and closes the reader again. Change the key at `chrome://extensions/shortcuts`.
- **Photos:** two checks inside the browser leave the button off images with almost no small print and images a small bundled model finds unlike a chart, before anything is sent. They are cautious, so some slides and text screenshots still get the button. Point at an image and press Alt+Shift+U to read it anyway.
- **No account:** nothing is sent until you click. Each click uses a free read. The image goes through Unfographic's server, which does not store it.
- **Access key:** if you run the server, add `#owner` to the extension settings URL to enter your key. The server stores results and a copy of every chart it sees.

Your OpenRouter key and ChatGPT sign-in are stored in Chrome's extension storage, which web pages cannot read. The store build encrypts them on disk. The developer build does not. The full policy is at https://unfographic.com/privacy.

## Shared links

"Copy link" saves the list, the summary, and the addresses of the image and its post on Unfographic's server. Anyone with the link can see them. The image is not copied. Links last 90 days, and you can remove them sooner in the extension's settings.

## What it gets wrong

It can miss items on text-heavy sheets, and it can place an item on its neighbour's marker when a chart is crowded. Values marked ~ are read off an axis, so they are approximate.

## Work on it

```sh
pnpm dev          # site and API on port 5173; needs OPENROUTER_API_KEY or a .dev.vars with MODEL_API_KEY
                  # /fixtures shows the test chart that has a truth.json (dev only)
pnpm test
OPENROUTER_API_KEY=... pnpm eval --model anthropic/claude-haiku-5.5 --effort none \
  --base-url https://openrouter.ai/api/v1 --key-env OPENROUTER_API_KEY
```

`pnpm eval` reads a chart from `fixtures/` with any OpenAI-compatible chat completions endpoint and saves the result next to it. A chart with a `truth.json` is also scored. The charts in `fixtures/` were drawn for this project, with invented data.

| Path | What it is |
| --- | --- |
| `extension/` | The Chrome extension |
| `src/core/extract.ts` | The prompts, and how the calls fit together |
| `src/core/ask.ts` | One model call, to OpenRouter or a ChatGPT plan |
| `src/core/lines.ts` | Parses the plain lines the model writes, one item at a time |
| `src/core/written-list.ts` | Reads long written lists section by section |
| `src/core/quadrants.ts` | Reads a chart in four parts at once, for ChatGPT |
| `src/core/scales.ts`, `columns.ts` | Turn printed figures, or positions on an axis, into sortable columns |
| `src/core/score.ts` | Scores a result against a hand-made one |
| `src/reader/` | The reader, shared by the site and the extension |
| `src/web/` | The site |
| `worker/` | The server, a Cloudflare Worker |

## How a read works

The image is scaled so its longer edge is 1568 px. Five model calls start at once, all with thinking off except the arrows:

| Call | Returns |
| --- | --- |
| Layout | Whether the image is a long written list. If it is, each printed section is read by its own call instead |
| Items | One plain line per item, `label \| note \| category \| x \| y`, forwarded as each line is finished |
| Header | Title, axes, plot box, quadrant names, headline figures and takeaways, as JSON |
| Scales | The numbers printed along each axis and where they sit |
| Arrows | Arrows between items, if the chart has any |

When every item has arrived, up to three more calls improve the result, one after another. If both axes have printed numbers, the model looks at the image again with its own list of positions and corrects the ones that sit on the wrong marker. Points still too close together to be sure of are marked with a ?. Then, if there are values or axis positions to compare, it rewrites the summary from the list, with the highest and lowest items worked out in code. A last call checks each sentence against the list and corrects it.

On a server, the response is a stream of JSON lines: `{id}`, any number of `{patch}`, `{listed}` when every item has arrived, then `{done}` or `{error}`. If the reader closes early, the Worker keeps going for up to 30 seconds and stores the result if it finishes in time. A second request for an image that is being read waits for the first one instead of paying again. If the item lines cannot be used, or come back as headings with no items under them, it asks once more for the items as JSON, which is slower and does not stream.

Two details keep positions accurate. The model reports pixels, and at other image sizes it can report them on a different scale, so the size is fixed. The reply also starts with the image's corners and title, because without them the first few items were sometimes misplaced.

## How positions work

The model returns each item's marker position, plus the plot's bounding box and the point where the quadrant dividers cross. Where an item sits on each axis, and which named quadrant it is in, are computed from those in code. The dividers do not always sit in the middle of the plot, so the plot box alone would put some items on the wrong side.

When an axis has printed numbers, `src/core/scales.ts` fits them, on a linear or logarithmic scale, and reads each item's value off its position. The reader marks these with ~ and leaves them out when the items already print their own numbers.

## Run your own server

The Worker serves the built site and the API together. It needs one KV namespace, which holds both results and images, and the model key as a secret:

```sh
wrangler kv namespace create skim-store   # put the id in wrangler.jsonc
wrangler secret put MODEL_API_KEY
wrangler secret put ACCESS_KEY          # any long random text; nothing is served until this is set
pnpm deploy
```

`MODEL`, `MODEL_EFFORT`, `MODEL_BASE_URL` and `DAILY_NEW_IMAGE_LIMIT` are plain variables in `wrangler.jsonc`. The daily limit caps how many new images are sent to the model per day, and `DAILY_CHECK_LIMIT` how many are checked for being a chart; images already read are always served. The counts live in a Durable Object, so requests that arrive together cannot slip past them.

Visitors without the key see a page that explains the project, with one worked example (`exampleId` in `src/core/brand.ts`), and any result that has been shared. Every other page and API route answers 401 until the browser opens any URL once with `?key=<the key>`, which stores it in a cookie. API clients can send `Authorization: Bearer <the key>` instead. To make a deployment public, delete the secret and set the variable `PUBLIC` to `yes`. That lets anyone spend the model key, up to the daily limits, and see the saved charts.

The extension's server address is set in `extension/links.ts`, `extension/background.ts`, `extension/welcome.tsx`, `extension/options.html` and `extension/public/manifest.json`. The project was first called Skim, and the Worker and its address still use that name.

### Free reads

People who have connected nothing get five reads, through `POST /api/free`, the only route that reads a chart without the access key. It is off until it has its own OpenRouter key:

```sh
wrangler secret put FREE_MODEL_API_KEY   # a separate key with a $10 limit that never resets
```

| Limit | Where it is set |
| --- | --- |
| 5 finished reads per installed extension | `src/core/free.ts` |
| 20 attempts a day per IP address, or per /64 network for IPv6 | `worker/index.ts` |
| 200 attempts a day for everyone | `DAILY_FREE_LIMIT` |
| $10 for everyone, ever | `FREE_DOLLAR_LIMIT` |
| $0.15 for one read | `worker/index.ts` |

The Ledger holds back the full $0.15 before a read starts and returns what was not spent, so reads running together cannot pass the $10. OpenRouter charges a request when it finishes, so the key's own limit is only the second line. Requests carry the highest price the Worker will pay. If the model's price goes up or `MODEL` changes, update `src/core/budget.ts`, or free reads will fail. To pay for more reads, raise both the key's limit and `FREE_DOLLAR_LIMIT`, which counts everything spent so far.

The Worker does not store or log these images or results. Addresses are stored only as a keyed hash that changes daily.

### Shared links

`POST /api/links` is open to anyone, so that people without the access key can share. It accepts only lists whose image is on `pbs.twimg.com/media`, up to 48 KB each. The limits are 20 links a day per installed extension, 40 per network and `DAILY_LINK_LIMIT` for everyone; without that variable it makes none. The server's owner can remove any link:

```sh
curl -X DELETE -H "Authorization: Bearer $ACCESS_KEY" https://<your server>/api/links/<the id in the link>
```

A result the owner shared from the site is a different kind of link. Make it private again with:

```sh
curl -X DELETE -H "Authorization: Bearer $ACCESS_KEY" https://<your server>/api/r/<the id in the link>/share
```

## License

MIT
