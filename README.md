# Lookbook extension

A browser extension for collecting images from any website into the
[Lookbook](https://github.com/zekehowey/photography). It runs in your own
browser, so it works on sites that block automated tools (Instagram, Reddit,
…) while you're logged in.

## Using it

- **Right-click any image → Add to Lookbook.** Works even when a site hides the
  image under an invisible layer (Instagram) or inside a link, and takes the
  largest size the page offers.
- **Pick several at once:** click the extension's icon → **Pick images on this
  page** (or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd>). Every
  sizeable image gets an outline and a checkbox in its corner; tick the ones
  you want, then **Add**. Only the checkboxes take clicks, so you can keep
  using the page while picking: step through carousels (Instagram, Reddit
  galleries) and tick each slide as it appears. Images inside web components'
  shadow roots are found too. Images you've already collected are marked.
  <kbd>Esc</kbd> closes the picker.
- The icon shows how many images you've collected. Its popup shows them, lets
  you remove any, and has **Send to Lookbook**.
- **Send to Lookbook** opens the Lookbook's upload page with everything already
  in the list (signing in first if needed). Tag, crop, mark private and upload
  as usual. Each photo remembers the page it came from, shown as a "via …" link
  in the Lookbook's viewer.

Images are downloaded as soon as you collect them (some sites' image links
expire), and kept in the extension until they're handed to the Lookbook.

## Installing

Works in Chrome, Edge, Arc, Brave and other Chromium browsers.

1. Get a built copy, either:
   - from GitHub: **Actions → Build →** the latest run on `main` **→ Artifacts
     → lookbook-extension**, then unzip it, or
   - by building it yourself: `npm install && npm run build` (creates `dist/`).
2. Open `chrome://extensions`, turn on **Developer mode** (top right), choose
   **Load unpacked**, and select the unzipped folder (or `dist/`).
3. Pin the extension so its icon and count are visible.

To update, replace the folder with a newer build and click the reload icon on
the extension's card in `chrome://extensions`.

The extension sends images to `https://photos.howey.dev`. To use a
different address (e.g. `http://localhost:5173` while developing the Lookbook),
change it under **Settings** in the popup.

## Developing

```bash
npm install
npm run dev      # rebuilds dist/ on every change
npm run check    # type-check
npm run lint     # formatting
```

After a rebuild, reload the extension in `chrome://extensions` (content
scripts also need the page to be reloaded).

### How it's put together

| File                        | What it does                                                                     |
| --------------------------- | -------------------------------------------------------------------------------- |
| `public/manifest.json`      | Extension manifest (Manifest V3)                                                 |
| `src/background.ts`         | Right-click menu, downloading and storing images, the icon count, sending        |
| `src/content/tracker.ts`    | On every page: finds the image under the cursor, fetches stubborn images, toasts |
| `src/content/Picker.svelte` | The "Pick images" overlay, injected only when asked for                          |
| `src/content/bridge.ts`     | Injected into the Lookbook's `/upload` page to hand over the images              |
| `src/popup/Popup.svelte`    | The popup                                                                        |
| `src/lib/images.ts`         | Finding images on a page (srcset, `<picture>`, overlays, CSS backgrounds)        |
| `src/lib/store.ts`          | The collection, in the extension's IndexedDB                                     |

The bridge and the upload page talk with `window.postMessage`
(`lookbook-extension:hello` / `:import`, `lookbook-upload:ready` / `:received`);
the Lookbook side lives in its `src/routes/upload/+page.svelte`.
