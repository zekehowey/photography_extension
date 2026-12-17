/**
 * Runs on every page. Remembers which image is under the cursor when the
 * context menu opens (so "Add to Lookbook" gets the real, largest image even
 * under overlays), fetches images the background can't, and shows toasts.
 */
import { imageAt, type FoundImage } from '../lib/images.ts';
import { blobToDataUrl, type ToBackground, type ToTracker } from '../lib/messages.ts';

let lastTarget: FoundImage | null = null;

function remember(e: MouseEvent) {
	lastTarget = imageAt(e.clientX, e.clientY);
	const message: ToBackground = { type: 'context-target', found: !!lastTarget };
	chrome.runtime.sendMessage(message).catch(() => undefined);
}

// mousedown comes first, giving the menu a head start on hiding or showing the item
addEventListener('mousedown', (e) => e.button === 2 && remember(e), true);
addEventListener('contextmenu', remember, true);

// ---- toast ----

let toastHost: HTMLElement | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

function toast(text: string) {
	if (!toastHost) {
		toastHost = document.createElement('lookbook-toast');
		const shadow = toastHost.attachShadow({ mode: 'open' });
		shadow.innerHTML = `<style>
			div {
				position: fixed; left: 50%; bottom: 88px; z-index: 2147483647;
				transform: translate(-50%, 8px); opacity: 0;
				transition: opacity 200ms ease, transform 200ms cubic-bezier(0.22, 0.75, 0.2, 1);
				padding: 10px 14px; background: #111; color: #f4f4f1;
				font: 500 13px/1.3 ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
				letter-spacing: 0.01em; pointer-events: none; border-radius: 0;
			}
			div.on { opacity: 1; transform: translate(-50%, 0); }
		</style><div role="status"></div>`;
		document.documentElement.append(toastHost);
	}
	const box = toastHost.shadowRoot!.querySelector('div')!;
	box.textContent = text;
	requestAnimationFrame(() => box.classList.add('on'));
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => box.classList.remove('on'), 2600);
}

// ---- messages ----

chrome.runtime.onMessage.addListener((message: ToTracker, _sender, sendResponse) => {
	if (message.type === 'get-context-target') {
		sendResponse(lastTarget);
	} else if (message.type === 'toast') {
		toast(message.text);
		sendResponse(true);
	} else if (message.type === 'fetch-bytes') {
		// some images only load from the page itself (blob: URLs, referrer checks)
		fetch(message.url)
			.then((res) => (res.ok ? res.blob() : Promise.reject()))
			.then(blobToDataUrl)
			.then(sendResponse, () => sendResponse(null));
		return true;
	}
});

// Let the picker reuse the toast.
Object.assign(window, { __lookbookToast: toast });
