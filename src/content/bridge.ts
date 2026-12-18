/**
 * Injected into the Lookbook's /upload page after "Send to Lookbook". Passes
 * the collected images to the page, which adds them to its upload list, then
 * tells the background worker they can be forgotten.
 */
import { dataUrlToBlob, PAGE_PROTOCOL, type ItemInfo } from '../lib/messages.ts';

declare global {
	interface Window {
		__lookbookBridge?: boolean;
	}
}

async function deliver() {
	const items = (await chrome.runtime.sendMessage({ type: 'bridge-list' })) as ItemInfo[];
	if (!items?.length) return;

	// wait for the upload page to be ready (it may still be starting up)
	await new Promise<void>((resolve) => {
		const onmessage = (e: MessageEvent) => {
			if (e.source === window && e.data?.type === PAGE_PROTOCOL.ready) {
				removeEventListener('message', onmessage);
				clearInterval(timer);
				resolve();
			}
		};
		addEventListener('message', onmessage);
		const hello = () => postMessage({ type: PAGE_PROTOCOL.hello }, location.origin);
		const timer = setInterval(hello, 300);
		hello();
	});

	const files = [];
	for (const item of items) {
		const dataUrl = (await chrome.runtime.sendMessage({ type: 'bridge-item', id: item.id })) as
			string | null;
		if (!dataUrl) continue;
		const blob = await dataUrlToBlob(dataUrl);
		const ext = blob.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'img';
		files.push({
			id: item.id,
			file: new File([blob], `lookbook-${item.id.slice(0, 8)}.${ext}`, { type: blob.type }),
			sourceUrl: item.pageUrl,
			sourceTitle: item.pageTitle,
			photographer: item.photographer
		});
	}

	const received = new Promise<string[]>((resolve) => {
		const onmessage = (e: MessageEvent) => {
			if (e.source === window && e.data?.type === PAGE_PROTOCOL.received) {
				removeEventListener('message', onmessage);
				resolve(e.data.ids as string[]);
			}
		};
		addEventListener('message', onmessage);
	});
	postMessage({ type: PAGE_PROTOCOL.import, files }, location.origin);

	const ids = await received;
	await chrome.runtime.sendMessage({ type: 'bridge-done', ids });
}

if (!window.__lookbookBridge) {
	window.__lookbookBridge = true;
	deliver().catch((e) => console.error('[Lookbook extension]', e));
}
