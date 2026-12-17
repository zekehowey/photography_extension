/**
 * Talking to the Lookbook from the side panel. The extension signs in with the
 * Lookbook password once and keeps the returned token (valid 30 days) in its
 * own storage; requests send it as `Authorization: Bearer`.
 */
import type { Tag } from '../shared/tags.ts';
import { getLookbookUrl } from './settings.ts';

interface StoredToken {
	token: string;
	expires: number;
	/** the Lookbook address the token belongs to */
	base: string;
}

export class ApiError extends Error {
	constructor(
		message: string,
		readonly status: number
	) {
		super(message);
	}
}

async function readToken(): Promise<StoredToken | null> {
	const { lookbookToken } = await chrome.storage.local.get('lookbookToken');
	const stored = lookbookToken as StoredToken | undefined;
	if (!stored || stored.expires < Date.now() || stored.base !== (await getLookbookUrl()))
		return null;
	return stored;
}

export async function signOut(): Promise<void> {
	await chrome.storage.local.remove('lookbookToken');
}

async function messageFrom(res: Response): Promise<string> {
	try {
		const body = (await res.json()) as { message?: string };
		if (body.message) return body.message;
	} catch {
		// not JSON
	}
	return `Request failed (${res.status})`;
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
	const base = await getLookbookUrl();
	const stored = await readToken();
	const headers = new Headers(init.headers);
	if (stored) headers.set('authorization', `Bearer ${stored.token}`);
	let res: Response;
	try {
		res = await fetch(base + path, { ...init, headers });
	} catch {
		throw new ApiError(`Couldn't reach ${base}`, 0);
	}
	if (!res.ok) {
		if (res.status === 401) await signOut();
		throw new ApiError(await messageFrom(res), res.status);
	}
	return res;
}

/** Whether the stored token is still accepted. */
export async function isSignedIn(): Promise<boolean> {
	if (!(await readToken())) return false;
	try {
		const res = await call('/api/session');
		return ((await res.json()) as { authed: boolean }).authed;
	} catch {
		return false;
	}
}

export async function signIn(password: string): Promise<void> {
	const res = await call('/api/session', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ password })
	});
	const { token, expires } = (await res.json()) as { token: string; expires: number };
	const stored: StoredToken = { token, expires, base: await getLookbookUrl() };
	await chrome.storage.local.set({ lookbookToken: stored });
}

/** Every tag already used in the Lookbook, for autocomplete. */
export async function fetchTags(): Promise<Tag[]> {
	const res = await call('/api/tags');
	return ((await res.json()) as { tags: Tag[] }).tags;
}

/** Uploads one prepared photo (the same form the Lookbook's upload page sends). */
export async function uploadPhoto(form: FormData): Promise<void> {
	await call('/api/photos', { method: 'POST', body: form });
}
