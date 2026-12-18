/**
 * The collected images, kept in the extension's IndexedDB until they're sent
 * to the Lookbook. Shared by the background worker and the popup.
 */

import type { Crop } from '../shared/image.ts';
import type { TagInput } from '../shared/tags.ts';

export interface CollectedImage {
	id: string;
	blob: Blob;
	/** where the image file itself came from */
	imageUrl: string;
	/** the page it was found on */
	pageUrl: string;
	pageTitle: string;
	alt: string;
	addedAt: number;
	/** set in the side panel's crop editor */
	crop?: Crop;
	/** who posted it, if the site said (e.g. "u/name" on Reddit) */
	photographer?: string;
	/** this photo's tags, once set in the side panel */
	tags?: TagInput[];
}

const DB_NAME = 'lookbook-extension';
const STORE = 'images';

function open(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, 1);
		req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

async function run<T>(
	mode: IDBTransactionMode,
	fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
	const db = await open();
	try {
		return await new Promise<T>((resolve, reject) => {
			const req = fn(db.transaction(STORE, mode).objectStore(STORE));
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error);
		});
	} finally {
		db.close();
	}
}

export async function listImages(): Promise<CollectedImage[]> {
	const all = await run<CollectedImage[]>('readonly', (s) => s.getAll());
	return all.sort((a, b) => a.addedAt - b.addedAt);
}

export function getImage(id: string): Promise<CollectedImage | undefined> {
	return run('readonly', (s) => s.get(id));
}

export async function putImage(image: CollectedImage): Promise<void> {
	await run('readwrite', (s) => s.put(image));
}

export async function updateImage(id: string, patch: Partial<CollectedImage>): Promise<void> {
	const image = await getImage(id);
	if (image) await putImage({ ...image, ...patch });
}

export async function removeImages(ids: string[]): Promise<void> {
	for (const id of ids) await run('readwrite', (s) => s.delete(id));
}

export async function clearImages(): Promise<void> {
	await run('readwrite', (s) => s.clear());
}

export async function countImages(): Promise<number> {
	return run('readonly', (s) => s.count());
}

export async function hasImageUrl(url: string): Promise<boolean> {
	return (await listImages()).some((i) => i.imageUrl === url);
}
