<p align="center"><img src="extension/icons/icon128.png" width="96" alt=""></p>

<h1 align="center">Feed Filter for X</h1>

<p align="center">Giving you the control over what you see on X.<br>
Free, open source, and everything stays in your browser.</p>

<p align="center"><img src="docs/screenshot-1-overview.png" width="760" alt="Feed Filter for X settings page"></p>

## What it does

Build your own rules. Each one says **where to look**, **what to match** and **what to do**:

- **Look in** display names, bios, locations or post text
- **Match** specific flag emoji (every country and region flag, plus pride, transgender, pirate and more), any flag, words and phrases, or regular expressions
- **Block sites**: hide posts that link to chosen websites, including their subdomains
- **Sensitive content**: hide posts X itself labels as adult content, graphic violence or sensitive
- **Trends**: hide trends containing words you choose
- **Then** collapse the post to a one-line bar, blur it, or hide it completely

Plus a few page tidy-ups: open Home on the **Following** tab, and hide the **What's happening** and **Today's News** sidebar panels.

Every hidden post says which rule hid it, with a **Show** button, so nothing disappears without you knowing why.

## Install

Works in Chrome, Edge, Brave and other Chromium browsers (version 111 or later).

1. Download `feed-filter-for-x-<version>.zip` from the [latest release](../../releases/latest).
2. Unzip it somewhere permanent, for example `Documents/feed-filter-for-x`. Don't delete the folder afterwards; the browser loads the extension from it.
3. Open `chrome://extensions` (Edge: `edge://extensions`).
4. Turn on **Developer mode** (top right).
5. Click **Load unpacked** and choose the unzipped folder (the one containing `manifest.json`).
6. Click the extension's icon in the toolbar to set up your rules, then open [x.com](https://x.com).

> Your browser may show a notice about extensions running in developer mode. That's normal for extensions installed from outside a store.

## Update

1. Download the new release zip.
2. Replace the contents of your extension folder with the new files.
3. Open `chrome://extensions` and click the reload ↻ button on Feed Filter for X.

Your rules are kept between updates. You can also back them up any time with **Export settings** on the settings page.

## Privacy

All data is local to your browser and never sent anywhere. No accounts, no analytics, no tracking, and the extension makes no network requests of its own. See [PRIVACY.md](PRIVACY.md).

## How it works

- `content.js` watches the page and applies your rules to posts and trends as they load.
- `inject.js` reads the data X's own web app has already downloaded (bios, locations, sensitive-media labels, link destinations) so rules can match fields that aren't visible on the page. It doesn't change, block or send any request.
- `options.html` / `options.js` is the settings page. Rules are stored in `chrome.storage.local`.

There's no build step: the `extension/` folder is the extension. To work on it, load that folder unpacked and click reload after each change.

## Releasing

1. Bump `"version"` in `extension/manifest.json` and push.
2. Go to **Actions → Release → Run workflow**.

GitHub Actions builds the zip, tags the commit (for example `v1.0.1`) and publishes the release. Pushing a matching `v*` tag does the same.

## Credits

Flag images on the settings page use [Twemoji Country Flags](https://github.com/talkjs/country-flag-emoji-polyfill) (MIT), with artwork from [Twemoji](https://github.com/twitter/twemoji) (CC-BY 4.0).

Feed Filter for X is an independent project and is not affiliated with or endorsed by X Corp.

## License

[MIT](LICENSE)
