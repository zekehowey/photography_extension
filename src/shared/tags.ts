// Copied from the Lookbook (zekehowey/photography, src/lib). Keep the two in sync.
import type { Palette } from './color.ts';

/**
 * Tag categories. Every tag belongs to exactly one category, which keeps the
 * filter panel organised ("Film" vs "Camera") while the values stay free text.
 * Add or reorder categories here; nothing else needs to change.
 */
export const CATEGORIES = [
	{ id: 'subject', label: 'Subject', placeholder: 'sunset, portrait, street…' },
	{ id: 'film', label: 'Film', placeholder: 'Portra 400, HP5…' },
	{ id: 'camera', label: 'Camera', placeholder: 'Sony A7IV, Nikon FM2…' },
	{ id: 'lens', label: 'Lens', placeholder: '50mm f/1.8…' },
	{ id: 'medium', label: 'Medium', placeholder: 'analog, digital…' },
	{ id: 'photographer', label: 'Photographer', placeholder: 'who shot it' },
	{ id: 'tag', label: 'Tags', placeholder: 'anything else…' }
] as const;

export type Category = (typeof CATEGORIES)[number]['id'];

export interface TagInput {
	category: Category;
	name: string;
}

export interface Tag extends TagInput {
	slug: string;
}

export interface Photo {
	id: string;
	palette: Palette | null;
	/** only visible to signed-in visitors */
	private: boolean;
	/** goes up each time the images are replaced, to bust browser caches */
	version: number;
	/** the web page the photo was collected from, if known */
	sourceUrl: string | null;
	width: number;
	height: number;
	color: string;
	ext: string;
	createdAt: number;
	tags: Tag[];
}

const CATEGORY_IDS = new Set<string>(CATEGORIES.map((c) => c.id));

export function isCategory(value: unknown): value is Category {
	return typeof value === 'string' && CATEGORY_IDS.has(value);
}

export function slugify(name: string): string {
	return name
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

// Joining words stay lowercase unless they start the tag ("Point and Shoot").
const MINOR_WORDS = new Set([
	'a',
	'an',
	'and',
	'as',
	'at',
	'by',
	'for',
	'in',
	'of',
	'on',
	'or',
	'the',
	'to',
	'with'
]);

/**
 * Title-cases a tag for consistent display: "golden hour" → "Golden Hour".
 * Only first letters are raised, so "Nikon FM2" keeps its capitals. Words
 * with a capital after the first letter ("iPhone", "McCurry"), words with a
 * slash ("f/1.8", "u/name") and photographer names are left as typed.
 */
export function formatTagName(category: string, name: string): string {
	if (category === 'photographer') return name;
	return name
		.split(' ')
		.map((word, i) => {
			if (word.includes('/')) return word;
			// a capital after the first letter means a deliberate spelling: iPhone, McCurry, eBay
			if (/^.+[A-Z]/.test(word)) return word;
			if (i > 0 && MINOR_WORDS.has(word.toLowerCase())) return word.toLowerCase();
			return word.charAt(0).toUpperCase() + word.slice(1);
		})
		.join(' ');
}

/** The key used for a tag in filters and the URL, e.g. `film:portra-400`. */
export function tagKey(tag: { category: string; slug: string }): string {
	return `${tag.category}:${tag.slug}`;
}

/** Validates and de-duplicates tags coming from a client. */
export function cleanTags(input: unknown): Tag[] {
	if (!Array.isArray(input)) return [];
	const seen = new Set<string>();
	const tags: Tag[] = [];
	for (const raw of input.slice(0, 50)) {
		if (!raw || typeof raw !== 'object') continue;
		const { category, name } = raw as Record<string, unknown>;
		if (!isCategory(category) || typeof name !== 'string') continue;
		const trimmed = formatTagName(category, name.trim().replace(/\s+/g, ' ').slice(0, 60));
		const slug = slugify(trimmed);
		if (!slug) continue;
		const key = tagKey({ category, slug });
		if (seen.has(key)) continue;
		seen.add(key);
		tags.push({ category, name: trimmed, slug });
	}
	return tags;
}

export function imageUrl(
	photo: Pick<Photo, 'id' | 'ext' | 'version'>,
	size: 'thumb' | 'large'
): string {
	const url = `/img/${photo.id}/${size}.${photo.ext}`;
	return photo.version ? `${url}?v=${photo.version}` : url;
}

export type Sort = 'newest' | 'oldest' | 'shuffle' | 'color';

/** Pulls a readable message out of a failed API response. */
export async function errorMessage(res: Response): Promise<string> {
	try {
		const body = (await res.json()) as { message?: string };
		if (body.message) return body.message;
	} catch {
		// not JSON
	}
	return `Request failed (${res.status})`;
}
