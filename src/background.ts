/**
 * The extension's background worker: the right-click menu, downloading and
 * storing picked images, the icon's count, and handing images to the
 * Lookbook's upload page.
 */
import { blobToDataUrl, dataUrlToBlob } from './lib/messages.ts';
import type { AddResult, ItemInfo, ToBackground, ToTracker } from './lib/messages.ts';
import type { FoundImage } from './lib/images.ts';
import { getLookbookUrl } from './lib/settings.ts';
import {
	countImages,
	getImage,
	hasImageUrl,
	listImages,
	putImage,
	removeImages
} from './lib/store.ts';

const MENU_ID = 'add-to-lookbook';
const MAX_BYTES = 40 * 1024 * 1024;

/** Clicking the toolbar icon opens the side panel. */
function usePanel() {
	chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
}
usePanel();

chrome.runtime.onInstalled.addListener(() => {
	chrome.contextMenus.create({
		id: MENU_ID,
		title: 'Add to Lookbook',
		// 'page' and 'link' too, for images hidden under overlays or inside links
		contexts: ['image', 'link', 'page']
	});
	updateBadge();
});
chrome.runtime.onStartup.addListener(() => {
	usePanel();
	updateBadge();
});

async function updateBadge() {
	const count = await countImages();
	await chrome.action.setBadgeBackgroundColor({ color: '#111111' });
	await chrome.action.setBadgeText({ text: count ? String(count) : '' });
}

function tellTab(tabId: number, message: ToTracker): Promise<unknown> {
	return chrome.tabs.sendMessage(tabId, message).catch(() => undefined);
}

// ---- adding images ----

/** Downloads an image, from here or (if the site insists) from inside the page. */
async function download(url: string, tabId?: number): Promise<Blob> {
	if (!url.startsWith('blob:')) {
		try {
			const res = await fetch(url, { credentials: 'include' });
			if (res.ok) return await res.blob();
		} catch {
			// fall through to fetching from the page
		}
	}
	if (tabId === undefined) throw new Error('Could not download image');
	const dataUrl = await tellTab(tabId, { type: 'fetch-bytes', url });
	if (typeof dataUrl !== 'string') throw new Error('Could not download image');
	return dataUrlToBlob(dataUrl);
}

async function addImages(
	images: FoundImage[],
	page: { url: string; title: string },
	tabId?: number
): Promise<AddResult> {
	const result: AddResult = { added: 0, skipped: 0, failed: 0, total: 0 };
	for (const image of images) {
		try {
			if (await hasImageUrl(image.url)) {
				result.skipped++;
				continue;
			}
			const blob = await download(image.url, tabId);
			if (!blob.type.startsWith('image/') || blob.size > MAX_BYTES) throw new Error('Not an image');
			await putImage({
				id: crypto.randomUUID(),
				blob,
				imageUrl: image.url,
				pageUrl: page.url,
				pageTitle: page.title,
				alt: image.alt,
				photographer: image.photographer,
				addedAt: Date.now()
			});
			result.added++;
		} catch {
			result.failed++;
		}
	}
	result.total = await countImages();
	await updateBadge();
	chrome.runtime.sendMessage({ type: 'collection-changed' }).catch(() => undefined);
	return result;
}

function describe(result: AddResult): string {
	const parts = [];
	if (result.added) parts.push(`Added ${result.added} to Lookbook`);
	if (result.skipped) parts.push(`${result.skipped} already collected`);
	if (result.failed) parts.push(`${result.failed} couldn't be saved`);
	return `${parts.join(' · ') || 'Nothing added'} (${result.total} collected)`;
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
	if (info.menuItemId !== MENU_ID || !tab?.id) return;
	// open the side panel right away (only allowed directly in response to the click),
	// so the photo shows up there ready to tag
	chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => undefined);
	// The page script knows the real image under the cursor (and its largest size).
	const fromPage = (await tellTab(tab.id, { type: 'get-context-target' })) as FoundImage | null;
	const image: FoundImage | null = fromPage ?? (info.srcUrl ? { url: info.srcUrl, alt: '' } : null);
	if (!image) {
		await tellTab(tab.id, { type: 'toast', text: 'No image found here' });
		return;
	}
	const result = await addImages([image], { url: tab.url ?? '', title: tab.title ?? '' }, tab.id);
	await tellTab(tab.id, { type: 'toast', text: describe(result) });
});

// ---- the picker ----

async function startPicker(tabId: number) {
	await chrome.scripting.executeScript({ target: { tabId }, files: ['picker.js'] });
}

chrome.commands.onCommand.addListener(async (command, tab) => {
	if (command === 'pick-images' && tab?.id) await startPicker(tab.id).catch(() => undefined);
});

// ---- sending to the Lookbook ----

/** The tab opened by "Send to Lookbook", which gets the bridge script once /upload loads. */
async function getPendingTab(): Promise<number | null> {
	const { pendingTab } = await chrome.storage.session.get('pendingTab');
	return typeof pendingTab === 'number' ? pendingTab : null;
}

async function send() {
	const base = await getLookbookUrl();
	const tab = await chrome.tabs.create({ url: `${base}/upload` });
	if (tab.id) await chrome.storage.session.set({ pendingTab: tab.id });
}

chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
	if (change.status !== 'complete' || tabId !== (await getPendingTab())) return;
	const base = await getLookbookUrl();
	// signed out, the tab passes through /login first; wait for /upload
	if (!tab.url?.startsWith(`${base}/upload`)) return;
	await chrome.scripting.executeScript({ target: { tabId }, files: ['bridge.js'] });
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
	if (tabId === (await getPendingTab())) await chrome.storage.session.remove('pendingTab');
});

// ---- messages ----

async function handle(message: ToBackground, sender: chrome.runtime.MessageSender) {
	switch (message.type) {
		case 'context-target':
			// only offer the menu item where there's an image to add
			await chrome.contextMenus.update(MENU_ID, { visible: message.found }).catch(() => undefined);
			return;
		case 'add-images': {
			const tab = sender.tab;
			return addImages(message.images, { url: tab?.url ?? '', title: tab?.title ?? '' }, tab?.id);
		}
		case 'start-picker': {
			const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
			if (!tab?.id) throw new Error('No tab');
			await startPicker(tab.id);
			return true;
		}
		case 'send':
			await send();
			return true;
		case 'collected-urls':
			return (await listImages()).map((i) => i.imageUrl);
		case 'bridge-list': {
			const items: ItemInfo[] = (await listImages()).map((i) => ({
				id: i.id,
				type: i.blob.type,
				pageUrl: i.pageUrl,
				pageTitle: i.pageTitle,
				photographer: i.photographer
			}));
			return items;
		}
		case 'bridge-item': {
			const image = await getImage(message.id);
			return image ? blobToDataUrl(image.blob) : null;
		}
		case 'bridge-done':
			await removeImages(message.ids);
			await chrome.storage.session.remove('pendingTab');
			await updateBadge();
			chrome.runtime.sendMessage({ type: 'collection-changed' }).catch(() => undefined);
			return true;
	}
}

chrome.runtime.onMessage.addListener((message: ToBackground, sender, sendResponse) => {
	handle(message, sender).then(sendResponse, (e) =>
		sendResponse({ error: e instanceof Error ? e.message : String(e) })
	);
	return true; // keep the channel open for the async answer
});

// Exposed for automated tests, which can't click the browser's own menus.
Object.assign(globalThis, { lookbookTest: { addImages, send, startPicker, updateBadge } });
