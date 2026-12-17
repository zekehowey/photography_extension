/**
 * Finding images on arbitrary web pages. Sites wrap photos in links, put
 * invisible layers over them (Instagram) or use CSS backgrounds, so this looks
 * a little deeper than the element that was clicked.
 */

export interface FoundImage {
	url: string;
	alt: string;
}

/** The smallest an image can be on screen to be worth collecting. */
export const MIN_SIZE = 120;

/** Picks the largest candidate from a srcset attribute ("a.jpg 640w, b.jpg 1280w"). */
function largestFromSrcset(srcset: string, base: string): { url: string; score: number } | null {
	let best: { url: string; score: number } | null = null;
	for (const part of srcset.split(/,\s+/)) {
		const [raw, descriptor = '1x'] = part.trim().split(/\s+/);
		if (!raw) continue;
		const value = parseFloat(descriptor);
		// widths outrank densities: "1080w" beats "2x"
		const score = descriptor.endsWith('w') ? value : value * 1000;
		if (!best || score > best.score) best = { url: new URL(raw, base).href, score };
	}
	return best;
}

/** The highest-resolution source for an <img>, including <picture> sources. */
export function bestSource(img: HTMLImageElement): string {
	const base = document.baseURI;
	let best = img.srcset ? largestFromSrcset(img.srcset, base) : null;
	if (img.parentElement instanceof HTMLPictureElement) {
		for (const source of img.parentElement.querySelectorAll('source')) {
			const candidate = source.srcset ? largestFromSrcset(source.srcset, base) : null;
			if (candidate && (!best || candidate.score > best.score)) best = candidate;
		}
	}
	return best?.url ?? img.currentSrc ?? img.src;
}

function backgroundUrl(el: Element): string | null {
	const bg = getComputedStyle(el).backgroundImage;
	const match = bg && bg !== 'none' ? /url\(["']?(.*?)["']?\)/.exec(bg) : null;
	return match ? new URL(match[1], document.baseURI).href : null;
}

function bigEnough(el: Element): boolean {
	const r = el.getBoundingClientRect();
	return r.width >= MIN_SIZE && r.height >= MIN_SIZE;
}

/** Describes an element as an image, if it is (or shows) one. */
export function asImage(el: Element): FoundImage | null {
	if (el instanceof HTMLImageElement) {
		const url = bestSource(el);
		return url ? { url, alt: el.alt } : null;
	}
	if (el instanceof HTMLVideoElement && el.poster) return null; // videos aren't supported
	const url = bigEnough(el) ? backgroundUrl(el) : null;
	return url ? { url, alt: el.getAttribute('aria-label') ?? '' } : null;
}

/** The image under a point, looking through invisible overlays. */
export function imageAt(x: number, y: number): FoundImage | null {
	for (const el of document.elementsFromPoint(x, y)) {
		const found = asImage(el);
		if (found) return found;
	}
	return null;
}

export interface Candidate extends FoundImage {
	el: Element;
}

/** Every reasonably sized image on the page, without duplicates. */
export function findCandidates(): Candidate[] {
	const seen = new Set<string>();
	const out: Candidate[] = [];
	const add = (el: Element) => {
		if (!bigEnough(el)) return;
		const found = asImage(el);
		if (!found || seen.has(found.url) || found.url.startsWith('data:image/svg')) return;
		seen.add(found.url);
		out.push({ ...found, el });
	};
	for (const img of document.images) add(img);
	// CSS background images: only check elements big enough to matter
	const all = document.body?.querySelectorAll('*') ?? [];
	for (let i = 0; i < all.length && i < 5000; i++) {
		const el = all[i];
		if (!(el instanceof HTMLImageElement)) add(el);
	}
	return out;
}
