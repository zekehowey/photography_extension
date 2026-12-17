/**
 * A host element for the extension's on-page UI (the picker and toasts).
 *
 * - It's a plain <div>, not a custom tag: sites like Reddit hide every custom
 *   element that isn't registered (`:not(:defined) { display: none }`), and a
 *   content script can't register one.
 * - Its own styles are inline and !important, so page CSS can't move or hide it,
 *   and everything inside lives in a shadow root, away from page CSS.
 * - It's placed in the browser's top layer (as a popover), above page modals
 *   and lightboxes. If a modal dialog is open it goes inside that dialog
 *   instead, because a modal makes everything outside it unclickable.
 */
import { openModalDialog } from './images.ts';

const HOST_STYLE = [
	'all: initial',
	'display: block',
	'position: fixed',
	'inset: 0',
	'width: 100vw',
	'height: 100vh',
	'max-width: none',
	'max-height: none',
	'margin: 0',
	'padding: 0',
	'border: 0',
	'background: transparent',
	'overflow: visible',
	'pointer-events: none',
	'z-index: 2147483647'
]
	.map((rule) => `${rule} !important`)
	.join('; ');

export const HOST_ATTRIBUTE = 'data-lookbook-extension';

export function createOverlay(name: string): { host: HTMLElement; shadow: ShadowRoot } {
	const host = document.createElement('div');
	host.setAttribute(HOST_ATTRIBUTE, name);
	host.style.cssText = HOST_STYLE;
	const shadow = host.attachShadow({ mode: 'open' });
	(openModalDialog() ?? document.documentElement).append(host);
	if ('showPopover' in host) {
		host.setAttribute('popover', 'manual');
		try {
			host.showPopover();
		} catch {
			// already shown, or popovers unsupported here: the z-index still applies
		}
	}
	return { host, shadow };
}
