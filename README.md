# X Post Extractor

X Post Extractor is a small Chrome extension for saving the text from X (Twitter) posts and threads.

I built it because copying long threads manually is slow and messy. With this extension, you can open a post, extract the content, and copy or download it in a usable format.

## Features

- Extract a single post or a full thread
- Copy extracted content to the clipboard
- Download as TXT, Markdown, HTML, or a print-to-PDF page
- Options for what to include (author, date, post URL, media links, replies, etc.)
- Light/dark theme

## Installation (unpacked)

1. Clone or download this repository.
2. Open Chrome and go to `chrome://extensions/`.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select this project folder.

## Usage

1. Open a post on `x.com` (the URL should include `/status/`).
2. Click the extension icon.
3. Choose **Extract post** or **Extract thread**.
4. Copy the text or download it in your preferred format.

For threads, the extension can auto-scroll the page to load more posts. Scroll behavior can be adjusted in the options page.

## Options

Open the options page from the popup footer (or from the extension menu).

- Include/exclude author, date, post URL, image URLs, and video URLs
- Remove hashtags from extracted text
- Auto-scroll threads and set a max scroll limit
- Include replies from other users
- Number posts in thread output
- Theme (system / light / dark)

## Notes

- Extraction depends on X/Twitter's current page structure. If X changes its markup, selectors may need to be updated.
- Thread extraction works best when you are logged in and the thread is visible.
- PDF export opens a printable page in a new tab. Use the browser's **Print > Save as PDF** option.

## Project structure

```text
.
├── manifest.json      # Extension config (Manifest V3)
├── popup.html         # Popup UI
├── popup.js           # Popup logic
├── style.css          # Popup styles
├── content.js         # Extraction logic (runs on x.com/twitter.com)
├── background.js      # Service worker
├── options.html       # Settings page
├── options.js         # Settings logic
└── images/            # Extension icons
```

## Development

This is a plain Manifest V3 Chrome extension (no build step).

To work on it locally:

1. Make your changes.
2. Go to `chrome://extensions/` and reload the extension.
3. Test on an X post/thread page.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.
