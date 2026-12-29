# Unfographic · unlisted release candidate

Use only the store build. Hold submission until the updated privacy policy is live, the production free allowance is confirmed, and live X and provider checks pass. Keep automatic publication off.

## Listing

**Item ID**  lnachgkpkkehpnmkafkpkdfpmdmjgifb (0.8.5 submitted for review on December 23, 2026. 0.9.0 adds ChatGPT. 0.9.1 hides the button on photos. 0.9.2 recovers when the reader fails to open. 0.9.3 targets the main post for keyboard reads. 0.9.4 hides the button on more photos. 0.9.5 adds a small image model that runs in the browser and hides the button on images unlike charts.)

**Title**  Unfographic

**Short description**  Turn a crowded infographic on X into a list you can search and sort.

**Category**  Productivity · English

**Full description**

Hover over an infographic in an X post and click Unfographic. Search for an item to find it on the original chart. Sort the list, filter a section, compare two entries or copy the rows into a spreadsheet.

Try the included example without an account. AI can miss labels or place markers incorrectly. Check important figures against the image. A ~ marks an estimate.

Up to five free reads per installation are available while shared limits allow. Clicking sends the image through our Cloudflare service to OpenRouter and its AI provider. We use a random installation ID and a daily code derived from your IP address to limit use. Our service does not save free images or results during a read.

For more reads, sign in with a ChatGPT Plus or Pro plan, or connect OpenRouter and set a spending cap. ChatGPT reads count toward your plan’s limits. Your browser sends images directly to OpenAI or OpenRouter for AI processing under your account. Automatic checks start off. If you switch on “Read charts as I scroll”, large images in X posts, including photos and screenshots, can be sent without a click, using your plan or credits.

The extension keeps recent results and connection details on your device. Copy as table copies locally. Copy link publishes the result, image address and post address for anyone with the link. After the first confirmation, each Copy link publishes immediately. Links expire after 90 days. Remove them earlier in settings before uninstalling. Only share material you have permission to publish.

Independent open-source project. Unaffiliated with X, OpenAI or OpenRouter.

[Demo](https://unfographic.com/r/b83f43a5a1d056423f99) · [Support](https://github.com/jsanchezgarcia/unfographic/issues) · [Privacy](https://unfographic.com/privacy)

## Dashboard

Single purpose — turn infographics in X posts into searchable, sortable lists alongside their source images.

| Permission | Need |
|---|---|
| storage | Remember the scroll preference, connection, installation and quota state, up to 50 read results and deletion controls for shared links. |
| identity | Open the user-requested OpenRouter authorization window and receive its extension-specific callback. |
| unlimitedStorage | Keep Chrome from evicting the encryption key that protects saved connections and results on the device. Without it, low disk space can disconnect the user's account. |
| https://x.com/* | The content script places the button on qualifying post images and embeds the packaged reader. |
| https://pbs.twimg.com/* | Retrieve the source image from X’s media host for processing. |
| https://unfographic.com/* | Request free reads and create or delete public links. |
| declarativeNetRequestWithHostAccess | During a ChatGPT sign-in the user starts, stop the browser from loading the 127.0.0.1 address OpenAI returns to, so the extension can read the result. The rule is removed when sign-in ends. |
| https://auth.openai.com/* and http://127.0.0.1/* (optional) | Requested when the user presses Connect ChatGPT and removed when sign-in ends. |
| https://api.openai.com/* (optional) | Requested when the user presses Connect ChatGPT. Send images the user reads under their own ChatGPT plan. Removed on disconnect. |

Remote code — No. The package includes the UI and logic. AI responses are parsed as data.

Declare website content, web history (image and post URLs), authentication information (OpenRouter key, ChatGPT sign-in and link deletion secret), location (IP processing), and personally identifiable information (persistent installation identifier, ChatGPT account email). Disclose provider usage and remaining spending cap under financial information if applicable to the dashboard wording. No separate interaction tracking, health or private message feature. Disclose that images may contain sensitive content. Review the live form and processor terms before certifying no sale, unrelated transfer or credit use. Do not certify on behalf of a processor without checking.

## Reviewer instructions

Install, then use the yellow Unfographic button on the sample in the welcome tab. Search for nap, clear the search, sort, select two rows and open Summary. Copy as table and paste into a blank sheet. Escape closes the example. Click the extension icon to inspect settings. No credentials, payment, X session or model call needed. Reopen the sample at chrome-extension://lnachgkpkkehpnmkafkpkdfpmdmjgifb/welcome.html. The example uses fixed local data. The public demo shows a completed result.

Live extraction requires a visible infographic in an X post. Hover the image and click Unfographic. Free reads are limited and a signed-in X session may be required. OpenRouter and ChatGPT are optional. Do not provide personal credentials in reviewer notes.

## Submission checklist

1. Run the tests and build below in a clean checkout. Keep the developer build separate. Check the ZIP root, version, file list and hash. Load its extracted contents in a new Chrome for Testing profile.
2. Check the public policy against this release, support contact, processor retention and Limited Use terms. Verify live free capacity without changing the budget. Complete live X checks with authorized access.
3. With owner approval create a dashboard draft, upload the ZIP and record the extension ID. Use the public key to reproduce that ID locally and verify the actual OpenRouter callback, reconnect and revocation before submitting. Never include a private key.
4. Add the English text, demo, support and policy URLs. Upload icons/128.png from the build, promo-440x280.png and screenshots 1–5 in order. Review the preview.
5. Complete privacy practices, permission explanations, reviewer instructions, distribution territories and any account declarations. Select Unlisted. Anyone with the link can install it.
6. Disable automatic publication. Verify the saved draft, exact version, ID, visibility, policy and test instructions. Obtain explicit approval before submitting for review and again before publishing.

## Reproduce

Use Node 24 and pnpm 10.17.1. Install Playwright 1.66.1 in an isolated parent test workspace and its matching Chrome for Testing for the browser smoke test. The smoke test intercepts X, authorization, the Worker and OpenRouter.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm build
pnpm build:extension
pnpm build:store
(cd dist-store && find . -type f | LC_ALL=C sort | zip -X -q ../Unfographic-0.9.4.zip -@)
shasum -a 256 Unfographic-0.9.4.zip
unzip -q Unfographic-0.9.4.zip -d extracted
node scripts/store-smoke.mjs extracted
```

ZIP timestamps can change the digest between builds. Compare extracted files for content equality.
