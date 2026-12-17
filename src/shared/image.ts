// Copied from the Lookbook (zekehowey/photography, src/lib). Keep the two in sync.
/**
 * Browser-side image preparation. Photos are cropped (optionally) and resized
 * before upload so the Worker only ever stores two web-ready renditions:
 *   large: up to 2560px on the long edge (viewer)
 *   thumb: up to 1000px on the long edge (grid)
 */

import { analyzePalette, type Palette } from './color.ts';

export interface PreparedImage {
	large: Blob;
	thumb: Blob;
	width: number;
	height: number;
	color: string;
	palette: Palette;
}

/** A crop rectangle as fractions (0–1) of the image's width and height. */
export interface Crop {
	x: number;
	y: number;
	w: number;
	h: number;
}

export const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 };

/** Whether a crop keeps (practically) the whole image. */
export function isFull(crop: Crop): boolean {
	return crop.w > 0.995 && crop.h > 0.995;
}

const LARGE = 2560;
const THUMB = 1000;

async function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
	return new Promise((resolve, reject) =>
		canvas.toBlob(
			(b) => (b ? resolve(b) : reject(new Error('Could not encode image'))),
			type,
			quality
		)
	);
}

/** Draws the cropped part of a bitmap, scaled down to fit `maxEdge`. */
function draw(bitmap: ImageBitmap, crop: Crop, maxEdge: number): HTMLCanvasElement {
	const sx = crop.x * bitmap.width;
	const sy = crop.y * bitmap.height;
	const sw = crop.w * bitmap.width;
	const sh = crop.h * bitmap.height;
	const scale = Math.min(1, maxEdge / Math.max(sw, sh));
	const canvas = document.createElement('canvas');
	canvas.width = Math.max(1, Math.round(sw * scale));
	canvas.height = Math.max(1, Math.round(sh * scale));
	const ctx = canvas.getContext('2d')!;
	ctx.imageSmoothingQuality = 'high';
	ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
	return canvas;
}

function averageColor(source: HTMLCanvasElement): string {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 1;
	const ctx = canvas.getContext('2d')!;
	ctx.drawImage(source, 0, 0, 1, 1);
	const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
	return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}

async function load(file: Blob): Promise<ImageBitmap> {
	try {
		return await createImageBitmap(file, { imageOrientation: 'from-image' });
	} catch {
		throw new Error('This browser can’t read that file. Try a JPEG, PNG or WebP.');
	}
}

export async function prepareImage(file: Blob, crop: Crop = FULL): Promise<PreparedImage> {
	const bitmap = await load(file);
	try {
		const largeCanvas = draw(bitmap, crop, LARGE);
		const thumbCanvas = draw(bitmap, crop, THUMB);

		// WebP where the browser can encode it, JPEG otherwise (older Safari).
		let large = await encode(largeCanvas, 'image/webp', 0.9);
		let thumb: Blob;
		if (large.type === 'image/webp') {
			thumb = await encode(thumbCanvas, 'image/webp', 0.82);
		} else {
			large = await encode(largeCanvas, 'image/jpeg', 0.9);
			thumb = await encode(thumbCanvas, 'image/jpeg', 0.82);
		}

		return {
			large,
			thumb,
			width: largeCanvas.width,
			height: largeCanvas.height,
			color: averageColor(thumbCanvas),
			palette: analyzePalette(thumbCanvas)
		};
	} finally {
		bitmap.close();
	}
}

/** A small preview of the cropped image, for the upload list. */
export async function cropPreview(file: Blob, crop: Crop): Promise<string> {
	const bitmap = await load(file);
	try {
		const canvas = draw(bitmap, crop, 480);
		return URL.createObjectURL(await encode(canvas, 'image/jpeg', 0.85));
	} finally {
		bitmap.close();
	}
}

/**
 * Finds a plain border (a white frame, black film rebate, scanner bed…) by
 * walking in from each edge while the rows/columns stay close to the edge's
 * colour. Returns the crop that removes it, or the full image if there's none.
 */
export async function detectBorder(file: Blob): Promise<Crop> {
	const bitmap = await load(file);
	const canvas = draw(bitmap, FULL, 600);
	bitmap.close();
	const { width: w, height: h } = canvas;
	const { data } = canvas.getContext('2d')!.getImageData(0, 0, w, h);

	const px = (x: number, y: number) => {
		const i = (y * w + x) * 4;
		return [data[i], data[i + 1], data[i + 2]];
	};

	const diff = (p: number[], ref: number[]) =>
		Math.max(Math.abs(p[0] - ref[0]), Math.abs(p[1] - ref[1]), Math.abs(p[2] - ref[2]));

	/** Whether a line of pixels is (almost) all close to `ref`. */
	const plain = (points: number[][], ref: number[]) =>
		points.filter((p) => diff(p, ref) < 40).length / points.length >= 0.9;

	/** The share of a line that is clearly different from `ref`. */
	const changed = (points: number[][], ref: number[]) =>
		points.filter((p) => diff(p, ref) >= 40).length / points.length;

	const average = (points: number[][]) =>
		[0, 1, 2].map((c) => points.reduce((sum, p) => sum + p[c], 0) / points.length);

	const row = (y: number) => Array.from({ length: w }, (_, x) => px(x, y));
	const col = (x: number) => Array.from({ length: h }, (_, y) => px(x, y));

	/** How many lines in from one edge the border goes (0 if there's none). */
	function scan(count: number, line: (i: number) => number[][]) {
		const ref = average(line(0));
		const limit = Math.floor(count * 0.2); // borders are thin
		// Thin marks inside a border (edge print, sprocket holes) are skipped,
		// as long as plain border carries on within a few lines.
		const gap = Math.max(2, Math.round(count * 0.03));
		let last = -1;
		let misses = 0;
		for (let i = 0; i < limit; i++) {
			if (plain(line(i), ref)) {
				last = i;
				misses = 0;
			} else if (++misses > gap) break;
		}
		const edge = last + 1;
		if (edge === 0 || edge >= limit) return 0;
		// A real border meets the photo along a hard edge across most of the
		// line. A soft or partial change (sky, a gradient, one object) means
		// this was part of the picture, so leave it.
		const after = line(Math.min(edge + 1, count - 1));
		if (changed(after, ref) < 0.6) return 0;
		// step past the soft line between border and photo
		return Math.min(edge + 2, limit);
	}

	const top = scan(h, (i) => row(i));
	const bottom = scan(h, (i) => row(h - 1 - i));
	const left = scan(w, (i) => col(i));
	const right = scan(w, (i) => col(w - 1 - i));

	return { x: left / w, y: top / h, w: (w - left - right) / w, h: (h - top - bottom) / h };
}
