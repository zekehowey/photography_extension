# Lookbook extension

A browser extension for collecting images from any website into the
[Lookbook](https://github.com/zekehowey/photography). It runs in your own
browser, so it works on sites that block automated tools (Instagram, Reddit,
…) while you're logged in.

## Using it

Click the extension's icon to open the **Lookbook side panel**. It stays open
next to the page while you browse, so you can copy details (photographer,
camera, film…) straight from a post into the tag fields.

- **Right-click any image → Add to Lookbook.** Works even when a site hides the
  image under an invisible layer (Instagram) or inside a link, and takes the
  largest size the page offers. The side panel opens with the photo in it.
- **Pick several at once:** **Pick images on this page** in the panel (or
  <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd>). Every sizeable image gets an
  outline and a checkbox in its corner; tick the ones you want, then **Add**.
  Only the checkboxes take clicks, so you can keep using the page while
  picking: step through carousels (Instagram, Reddit galleries) and tick each
  slide as it appears. Images you've already collected are marked.
  <kbd>Esc</kbd> closes the picker.
- **Reddit credit:** images collected on Reddit get the poster (or commenter)
  as their **Photographer**, as `u/name`. Each image gets the author of the post
  it's in, so a feed with several posts credits each one correctly.
- **Tags per photo, edited together:** the tag editor applies to every photo in
  the panel. Tap photos to select some, and the editor then changes only those.
  Tags only some photos have show outlined with a count (e.g. `Portra 400 2/5`):
  click one to give it to all, or × to take it off all. A thumbnail's `+n`
  shows how many tags it has beyond the shared ones.
- **In the panel**, for each photo: **Crop** (with **Auto-trim border** for
  frames and film rebates) or remove it. For the batch: tags in every category,
  with autocomplete from the tags already in your Lookbook, and **Make
  private**.
- **Upload** resizes, crops and colour-analyses each photo in the panel, exactly
  like the Lookbook's upload page, and uploads it with the page it came from as
  its source link. Uploaded photos leave the panel; anything that fails stays
  with its error.
- Your typed tags, crops and collected photos are kept if you close the panel.
- **Finish on the website instead** still opens the Lookbook's upload page with
  everything in it.

The first time, sign in with your Lookbook password in the panel. It stays
signed in for 30 days (or until the password changes).

Images are downloaded as soon as you collect them (some sites' image links
expire), and kept in the extension until they're uploaded.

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

The manifest's `key` pins the extension's ID to
`ogjlfjgphhhpjoefmgjlocdmipogdbeb` wherever it's loaded from. The Lookbook
trusts uploads from exactly that origin (`csrf.trustedOrigins` in its
`vite.config.ts`). Only the public key is in the repository; the matching
private key, needed to sign `.crx` builds, is kept outside it.

The extension sends images to `https://photos.howey.dev`. To use a
different address (e.g. `http://localhost:5173` while developing the Lookbook),
change it under **Settings** in the side panel.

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

| File                             | What it does                                                                     |
| -------------------------------- | -------------------------------------------------------------------------------- |
| `public/manifest.json`           | Extension manifest (Manifest V3)                                                 |
| `src/background.ts`              | Right-click menu, downloading and storing images, the icon count, sending        |
| `src/content/tracker.ts`         | On every page: finds the image under the cursor, fetches stubborn images, toasts |
| `src/content/Picker.svelte`      | The "Pick images" overlay, injected only when asked for                          |
| `src/content/bridge.ts`          | Injected into the Lookbook's `/upload` page to hand over the images              |
| `src/sidepanel/SidePanel.svelte` | The side panel: sign-in, photos, cropping, tags, uploading                       |
| `src/lib/api.ts`                 | Talking to the Lookbook (sign-in token, tags, uploads)                           |
| `src/shared/`                    | Copied from the Lookbook: tag editor, crop editor, image preparation, colours    |
| `src/lib/images.ts`              | Finding images on a page (srcset, `<picture>`, overlays, CSS backgrounds)        |
| `src/lib/store.ts`               | The collection, in the extension's IndexedDB                                     |

The bridge and the upload page talk with `window.postMessage`
(`lookbook-extension:hello` / `:import`, `lookbook-upload:ready` / `:received`);
the Lookbook side lives in its `src/routes/upload/+page.svelte`.
