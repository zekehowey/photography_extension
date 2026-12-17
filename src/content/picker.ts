/**
 * Injected when "Pick images" is chosen: overlays every sizeable image with a
 * checkbox. Running it again closes it.
 */
import { mount, unmount } from 'svelte';
import { createOverlay } from '../lib/overlay.ts';
import Picker from './Picker.svelte';

declare global {
	interface Window {
		__lookbookPicker?: () => void;
	}
}

if (window.__lookbookPicker) {
	window.__lookbookPicker();
} else {
	const { host, shadow } = createOverlay('picker');

	const close = () => {
		unmount(app);
		host.remove();
		delete window.__lookbookPicker;
	};
	const app = mount(Picker, { target: shadow, props: { onclose: close } });
	window.__lookbookPicker = close;
}
