# Weibo & X Media Downloader

[简体中文](README.md) · English

Download full-resolution images, GIFs, and Live Photos from Weibo and X (formerly Twitter). Save all the media in a post with one click, or pick what you want from a grid of thumbnails. You can also opt in to video downloads.

## Installation

1. Install [Tampermonkey](https://www.tampermonkey.net/) (recommended) or [Violentmonkey](https://violentmonkey.github.io/) in your browser.
2. Install the userscript from [Greasy Fork](https://greasyfork.org/en/scripts/568598) or get the [latest build from GitHub](https://github.com/gbandszxc/weibo-image-downloader/raw/refs/heads/main/dist/weibo-image-downloader.user.js). The two versions may differ briefly after an update.
3. Open [Weibo](https://weibo.com), [Weibo Mobile](https://m.weibo.cn/), or [X](https://x.com). Reload any tabs you already had open.

If the installer doesn’t open, create a script in your userscript manager, paste in the contents of [`dist/weibo-image-downloader.user.js`](dist/weibo-image-downloader.user.js), and save it.

The script checks your browser’s preferred languages in order. It uses Simplified Chinese for any Chinese variant and English for any English variant. If neither is listed, it defaults to English. Reload the page after changing your preferences. Your filename templates and saved settings stay the same.

## Download media from a post

<img src="docs/screenshots/x_dl_button.png" alt="Taylor Swift’s full X post with the orange ↓8 button beside the date and two photos visible in the carousel" width="70%">

Look for the orange **`↓N`** button. On Weibo, it usually appears near the post actions. On X, it’s next to the author or timestamp, or just before the **More** menu. The number updates as media loads. By default, it counts images, GIFs, and Live Photos. A post with only a video gets a button when you turn on **Include videos**.

- **Download everything** by clicking the button. If you use a keyboard, press Tab to focus it, then press Enter or Space.
- **Choose individual items** by right-clicking the button with a mouse or pressing and holding it on a touchscreen. All items start out selected. Click or tap a thumbnail to toggle it, then choose **Download**.
- **Select several items at once** by dragging across thumbnails. On a phone, hold the first thumbnail for about half a second before dragging. Drag from a checked item to deselect the items you pass over, or from an unchecked item to select them. Swipe normally to scroll.

<img src="docs/screenshots/x_long_press_modal.png" alt="Choose media dialog with all eight photos from the same X post selected" width="70%">

In [this X post](https://x.com/taylorswift13/status/2128273056179065000), **↓8** opens a picker with eight photos when you right-click it. Select **Deselect all** to start with an empty selection, then choose the photos you want.

The picker includes images hidden behind Weibo’s `+N` overlay. Look for the `LIVE`, `GIF`, and `Video` badges. On longer posts, the four-column grid scrolls while the controls stay in view.

The button shows **Selecting** while the picker is open and **Saving** while the script finds the media, converts GIFs, and saves files. Hover over **Saving** to see **Downloading…**. You can download media from other posts while you wait. The script prevents duplicate downloads from the same post until the current one finishes. When the job finishes, the button briefly shows **Done**, **Started**, or **Failed**, then returns to the item count. [What does Started mean?](#faq)

## Settings

Open your userscript manager’s menu on Weibo or X. A switch shows its current state in brackets. Click it to turn it on or off.

| Menu item | Default | What it does |
| --- | --- | --- |
| **Include videos** | Off | Includes regular videos and selects the highest quality available. |
| **Convert X animations to GIF** | On | Converts X’s MP4 animations to `.gif` files in your browser. Turn it off to keep the original `.mp4`. Weibo GIFs are saved directly. |
| **Merge Weibo Live Photos** | On | Saves each Live Photo as a single Motion Photo (`.MP.jpg`). Turn it off for a matching `.jpg` and `.mov` pair with Apple Live Photo metadata. |
| **Filename settings** | `{platform}_{postId}_{index}` | Lets you set and preview separate filename templates for Weibo and X. |
| **Refresh download buttons** | — | Scans the current page again for downloadable media. |
| **FAQ** | — | Opens the [troubleshooting guide](#faq). |

If your userscript manager supports `GM_addValueChangeListener`, changes also apply to other open Weibo and X tabs. Otherwise, reload those tabs.

### Customize filenames

Open **Filename settings** and click a placeholder or drag it into a template. The preview updates as you type. Leave out the extension. The script adds it based on the file type.

| Placeholder | Value |
| --- | --- |
| `{platform}` | `weibo` or `x` |
| `{postId}` | The post ID |
| `{index}` | The item number, starting at 1 |
| `{author}` | The Weibo display name or X handle without `@` |
| `{source}` | The original filename without its extension |
| `{date}` | The date the post was published, in `yyyy-MM-dd` format |
| `{time}` | The time the post was published, in `HH-mm-ss` format |

Expand **Customize date and time formats** to pick a preset or edit the format inside a placeholder. For a post published on December 10, 2026 at 9:05 a.m. in your local time zone, `{date:yyMMdd}_{time:HHmm}_{index}` gives you `261210_0905_1.jpg` for the first image. Use uppercase `M` for months and lowercase `m` for minutes.

Keep `{index}` to distinguish files from the same post. Missing details such as the author or publication date are skipped. To restore the default templates, click **Reset**, then **Save**.

## Supported pages

- **Weibo** — The button appears in the home feed, on profiles and individual posts, and in search results on `weibo.com` and `s.weibo.com`. On `m.weibo.cn`, it works in the home feed, on profiles (`/profile/...`), and in search results (`/search`).
- **X** — The button appears in the home timeline, on profiles and individual posts, in search results, and in the photo and video viewers (`/status/:id/photo/:n` and `/status/:id/video/:n`). In the viewer, the button next to the author in the right sidebar covers the entire post. For videos without a direct link on the page, the script checks the post data for the best available MP4, including on posts with restricted replies.

## FAQ

### What does “Started” mean?

**Done** means the userscript manager confirmed the download. If it can’t save a file, the script hands the download to your browser and shows **Started**. Check your browser’s downloads list to see whether it finished.

### Why did only the first file download?

Your browser may have blocked multiple downloads. Allow them for the site when prompted. In Chrome, review the site’s permissions at `chrome://settings/content/automaticDownloads`.

### Why does the browser ask where to save every file?

Check that your userscript manager has permission to download files. If the browser handles the download, its usual save prompts apply. A separate download manager can also intercept files or change their names.

### What if a GIF fails to download on X?

Conversion preserves the original dimensions and duration. Large animations can take time and use a lot of memory. Close a few tabs and retry, or turn off **Convert X animations to GIF** to save the original MP4.

### Why does a Live Photo look like a still image?

Only some viewers play single-file Motion Photos, including supported versions of Windows Photos, Google Photos, and some Android and NAS gallery apps. For Apple Photos on iPhone or Mac, turn off **Merge Weibo Live Photos** and download the post again. Keep the JPG and MOV filenames intact and import both files together. The script also saves a pair if merging fails.

## Further reading

The following documents are in Chinese.

| Guide | Topics |
| --- | --- |
| [Changelog](docs/CHANGELOG.md) | Changes by release |
| [Technical notes](docs/TECHNICAL.md) | Image URLs, download methods, and GIF conversion performance |
| [Live Photo formats](docs/LIVEPHOTO.md) | File formats, device tests, and compatibility |
| [Full FAQ](docs/FAQ.md) | Download troubleshooting and filename rules |
| [Development guide](docs/DEVELOPMENT.md) | Building, testing, and releasing the script |
| [Example posts](docs/EXAMPLES.md) | Sample posts for testing the picker and media detection |
