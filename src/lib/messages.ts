import type { FoundImage } from './images.ts';

/** Messages sent to the background worker. */
export type ToBackground =
	| { type: 'context-target'; found: boolean }
	| { type: 'add-images'; images: FoundImage[] }
	| { type: 'start-picker' }
	| { type: 'collected-urls' }
	| { type: 'send' }
	| { type: 'bridge-list' }
	| { type: 'bridge-item'; id: string }
	| { type: 'bridge-done'; ids: string[] };

/** Messages sent to the content script on an ordinary page. */
export type ToTracker =
	| { type: 'get-context-target' }
	| { type: 'fetch-bytes'; url: string }
	| { type: 'toast'; text: string };

/** What the background worker answers to `add-images`. */
export interface AddResult {
	added: number;
	skipped: number;
	failed: number;
	total: number;
}

/** Collected image details handed to the Lookbook (without the file). */
export interface ItemInfo {
	id: string;
	type: string;
	pageUrl: string;
	pageTitle: string;
	photographer?: string;
}

/** Messages between the bridge script and the Lookbook's upload page. */
export const PAGE_PROTOCOL = {
	hello: 'lookbook-extension:hello',
	import: 'lookbook-extension:import',
	ready: 'lookbook-upload:ready',
	received: 'lookbook-upload:received'
} as const;

/** Encodes a blob as a data: URL (works in the background worker too). */
export async function blobToDataUrl(blob: Blob): Promise<string> {
	const bytes = new Uint8Array(await blob.arrayBuffer());
	let binary = '';
	for (let i = 0; i < bytes.length; i += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`;
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
	return (await fetch(dataUrl)).blob();
}
