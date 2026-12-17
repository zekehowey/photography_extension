/**
 * Injected when "Pick images" is chosen: overlays every sizeable image with a
 * checkbox. Running it again closes it.
 */
import { mount, unmount } from 'svelte';
import Picker from './Picker.svelte';

declare global {
	interface Window {
		__lookbookPicker?: () => void;
	}
}

if (window.__lookbookPicker) {
	window.__lookbookPicker();
} else {
	// a shadow root keeps the page's CSS and ours apart
	const host = document.createElement('lookbook-picker');
	const shadow = host.attachShadow({ mode: 'open' });
	document.documentElement.append(host);

	const close = () => {
		unmount(app);
		host.remove();
		delete window.__lookbookPicker;
	};
	const app = mount(Picker, { target: shadow, props: { onclose: close } });
	window.__lookbookPicker = close;
}
