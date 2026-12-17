/** The Lookbook this extension sends images to. Changeable in the popup. */
export const DEFAULT_LOOKBOOK_URL = 'https://lookbook.gisland.workers.dev';

export async function getLookbookUrl(): Promise<string> {
	const { lookbookUrl } = await chrome.storage.sync.get('lookbookUrl');
	return typeof lookbookUrl === 'string' && lookbookUrl ? lookbookUrl : DEFAULT_LOOKBOOK_URL;
}

export async function setLookbookUrl(url: string): Promise<void> {
	await chrome.storage.sync.set({ lookbookUrl: url.replace(/\/+$/, '') });
}
