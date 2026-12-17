/**
 * Finding images on arbitrary web pages. Sites wrap photos in links, put
 * invisible layers over them (Instagram), slide them through clipped carousels
 * and hide them inside web components' shadow roots (Reddit), so this looks a
 * good deal deeper than the element that was clicked.
 */

export interface FoundImage {
	url: string;
	alt: string;
}

/** The smallest an image can be on screen to be worth collecting. */
export const MIN_SIZE = 120;

// ---- shadow DOM ----

/**
 * An element's shadow root, open or closed. Closed roots are only reachable
 * through the extension API (available to content scripts).
 */
function shadowOf(el: Element): ShadowRoot | null {
	if (el.shadowRoot) return el.shadowRoot;
	try {
		return chrome.dom?.openOrClosedShadowRoot?.(el as HTMLElement) ?? null;
	} catch {
		return null;
	}
}

/** The element's parent in the rendered tree: through slots and out of shadow roots. */
function composedParent(el: Element): Element | null {
	if (el.assignedSlot) return el.assignedSlot;
	if (el.parentElement) return el.parentElement;
	const root = el.getRootNode();
	return root instanceof ShadowRoot ? root.host : null;
}

/** Every element in the document, including those inside shadow roots. */
function* allElements(
	root: Document | ShadowRoot = document,
	limit = { left: 20000 }
): Generator<Element> {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
	for (let node = walker.nextNode(); node && limit.left > 0; node = walker.nextNode()) {
		limit.left--;
		const el = node as Element;
		yield el;
		const shadow = shadowOf(el);
		if (shadow) yield* allElements(shadow, limit);
	}
}

/** Elements under a point, looking inside shadow roots (deepest first). */
function elementsAt(
	x: number,
	y: number,
	root: Document | ShadowRoot = document,
	depth = 0
): Element[] {
	const out: Element[] = [];
	for (const el of root.elementsFromPoint(x, y)) {
		const shadow = shadowOf(el);
		if (shadow && shadow !== root && depth < 12) out.push(...elementsAt(x, y, shadow, depth + 1));
		out.push(el);
	}
	return [...new Set(out)];
}

// ---- image sources ----

/** Picks the largest candidate from a srcset attribute ("a.jpg 640w, b.jpg 1280w"). */
function largestFromSrcset(srcset: string, base: string): { url: string; score: number } | null {
	let best: { url: string; score: number } | null = null;
	for (const part of srcset.split(/,\s+/)) {
		const [raw, descriptor = '1x'] = part.trim().split(/\s+/);
		if (!raw) continue;
		const value = parseFloat(descriptor);
		// widths outrank densities: "1080w" beats "2x"
		const score = descriptor.endsWith('w') ? value : value * 1000;
		try {
			if (!best || score > best.score) best = { url: new URL(raw, base).href, score };
		} catch {
			// unparsable candidate
		}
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
	return best?.url || img.currentSrc || img.src;
}

function backgroundUrl(el: Element): string | null {
	const bg = getComputedStyle(el).backgroundImage;
	const match = bg && bg !== 'none' ? /url\(["']?(.*?)["']?\)/.exec(bg) : null;
	try {
		return match?.[1] ? new URL(match[1], document.baseURI).href : null;
	} catch {
		return null;
	}
}

function bigEnough(el: Element): boolean {
	const r = el.getBoundingClientRect();
	return r.width >= MIN_SIZE && r.height >= MIN_SIZE;
}

function usable(url: string): boolean {
	return !!url && !url.startsWith('data:image/svg') && !url.endsWith('.svg');
}

/** Describes an element as an image, if it is (or shows) one. */
export function asImage(el: Element): FoundImage | null {
	if (el instanceof HTMLImageElement) {
		const url = bestSource(el);
		return usable(url) ? { url, alt: el.alt } : null;
	}
	if (el instanceof HTMLVideoElement || el instanceof SVGElement) return null;
	const url = bigEnough(el) ? backgroundUrl(el) : null;
	return url && usable(url) ? { url, alt: el.getAttribute('aria-label') ?? '' } : null;
}

/** The image under a point, looking through invisible overlays and into shadow roots. */
export function imageAt(x: number, y: number): FoundImage | null {
	for (const el of elementsAt(x, y)) {
		const found = asImage(el);
		if (found) return found;
	}
	return null;
}

// ---- where an image actually shows ----

export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** Ancestors that cut off what's outside them (a carousel's frame, a scrolling list). */
export interface Clipper {
	el: Element;
	x: boolean;
	y: boolean;
}

export function findClippers(el: Element): Clipper[] {
	const out: Clipper[] = [];
	for (let p = composedParent(el); p && p !== document.documentElement; p = composedParent(p)) {
		const style = getComputedStyle(p);
		const x = style.overflowX !== 'visible';
		const y = style.overflowY !== 'visible';
		if (x || y) out.push({ el: p, x, y });
	}
	return out;
}

/** The part of an element that's actually visible on screen, or null. */
export function visibleRect(el: Element, clippers: Clipper[]): Rect | null {
	if (!el.isConnected) return null;
	if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
	const r = el.getBoundingClientRect();
	let left = Math.max(r.left, 0);
	let top = Math.max(r.top, 0);
	let right = Math.min(r.right, innerWidth);
	let bottom = Math.min(r.bottom, innerHeight);
	for (const c of clippers) {
		const cr = c.el.getBoundingClientRect();
		if (c.x) {
			left = Math.max(left, cr.left);
			right = Math.min(right, cr.right);
		}
		if (c.y) {
			top = Math.max(top, cr.top);
			bottom = Math.min(bottom, cr.bottom);
		}
	}
	const w = right - left;
	const h = bottom - top;
	return w >= 40 && h >= 40 ? { x: left, y: top, w, h } : null;
}

// ---- finding everything ----

export interface Candidate extends FoundImage {
	el: Element;
	clippers: Clipper[];
}

/** Every reasonably sized image on the page, including inside shadow roots, without duplicates. */
export function findCandidates(): Candidate[] {
	const seen = new Set<string>();
	const out: Candidate[] = [];
	for (const el of allElements()) {
		// images in carousels may be off to the side, so judge by size, not position
		if (el instanceof HTMLImageElement) {
			const big = (el.naturalWidth >= MIN_SIZE && el.naturalHeight >= MIN_SIZE) || bigEnough(el);
			if (!big) continue;
		} else if (!bigEnough(el)) {
			continue;
		}
		const found = asImage(el);
		if (!found || seen.has(found.url)) continue;
		seen.add(found.url);
		out.push({ ...found, el, clippers: findClippers(el) });
	}
	return out;
}
