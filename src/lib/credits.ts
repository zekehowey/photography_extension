/**
 * Who posted an image, where a site says so. On Reddit that's the post's (or
 * comment's) author, recorded as the photographer in the Lookbook's usual
 * "u/name" form.
 */
import { composedParent } from './images.ts';

function clean(name: string | null | undefined): string | null {
	const n = name?.trim().replace(/^\/?u\//, '');
	if (!n || n === '[deleted]' || !/^[\w-]{2,40}$/.test(n)) return null;
	return `u/${n}`;
}

/** "fussgaengerflo" from "Author: fussgaengerflo" or ".../user/fussgaengerflo/". */
function fromAuthorLink(a: Element | null): string | null {
	if (!a) return null;
	const label = a.getAttribute('aria-label')?.match(/^Author:\s*(.+)$/)?.[1];
	if (label) return clean(label);
	return clean(a.getAttribute('href')?.match(/\/user\/([^/?#]+)/)?.[1]);
}

function redditPoster(el: Element | null): string | null {
	// the post or comment the image sits in (works on feeds with many posts)
	for (let p = el; p; p = composedParent(p)) {
		if (p.localName === 'shreddit-post' || p.localName === 'shreddit-comment') {
			const author = clean(p.getAttribute('author'));
			if (author) return author;
			const link = fromAuthorLink(p.querySelector('a.author-name, a[aria-label^="Author:"]'));
			if (link) return link;
		}
		// old.reddit.com
		if (p.classList?.contains('thing') && p.getAttribute('data-author')) {
			return clean(p.getAttribute('data-author'));
		}
	}
	// on a post's own page, images shown elsewhere (e.g. an opened gallery) belong to the post
	if (!location.pathname.includes('/comments/')) return null;
	const post = document.querySelector('shreddit-post[author]');
	return (
		clean(post?.getAttribute('author')) ??
		fromAuthorLink(document.querySelector('a.author-name, a[aria-label^="Author:"]')) ??
		clean(document.querySelector('.thing.link[data-author]')?.getAttribute('data-author'))
	);
}

/** The photographer for an image element, if the site makes it clear. */
export function photographerFor(el: Element | null): string | undefined {
	if (/(^|\.)reddit\.com$/.test(location.hostname)) return redditPoster(el) ?? undefined;
	return undefined;
}
