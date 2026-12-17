// Copied from the Lookbook (zekehowey/photography, src/lib). Keep the two in sync.
/**
 * Colour analysis. Each photo is summarised as the share of its pixels that
 * fall into a dozen colour families, plus an overall hue for sorting. This
 * runs in the browser (on upload, or as a backfill) and is stored with the photo.
 */

export const COLORS = [
	{ id: 'red', label: 'Red', swatch: '#d4473a' },
	{ id: 'orange', label: 'Orange', swatch: '#e5873a' },
	{ id: 'yellow', label: 'Yellow', swatch: '#e6c53c' },
	{ id: 'green', label: 'Green', swatch: '#5c9a4c' },
	{ id: 'teal', label: 'Teal', swatch: '#3b9c98' },
	{ id: 'blue', label: 'Blue', swatch: '#3d6fcf' },
	{ id: 'purple', label: 'Purple', swatch: '#7e50c2' },
	{ id: 'pink', label: 'Pink', swatch: '#d76ba6' },
	{ id: 'brown', label: 'Brown', swatch: '#7b5434' },
	{ id: 'black', label: 'Black', swatch: '#141414' },
	{ id: 'gray', label: 'Gray', swatch: '#8c8c8a' },
	{ id: 'white', label: 'White', swatch: '#f6f5f1' }
] as const;

export type ColorId = (typeof COLORS)[number]['id'];

export interface Palette {
	/** share of pixels (0–1) per colour family; families under 3% are left out */
	shares: Partial<Record<ColorId, number>>;
	/** overall hue in degrees, or null for black-and-white / very muted photos */
	hue: number | null;
	/** average lightness, 0–1 */
	light: number;
}

const COLOR_IDS = new Set<string>(COLORS.map((c) => c.id));
const NEUTRAL = new Set<ColorId>(['black', 'gray', 'white']);

export function isColor(value: unknown): value is ColorId {
	return typeof value === 'string' && COLOR_IDS.has(value);
}

/**
 * How much of a photo a colour has to cover to count as "in" it. Neutrals need
 * more, since nearly every photo has some shadows or highlights.
 */
export function hasColor(palette: Palette | null, color: ColorId): boolean {
	const share = palette?.shares[color] ?? 0;
	return share >= (NEUTRAL.has(color) ? 0.3 : 0.1);
}

/** Sort key: colourful photos in spectrum order, then neutrals from light to dark. */
export function colorSortKey(palette: Palette | null): number {
	if (!palette) return 2000;
	if (palette.hue === null) return 1000 + (1 - palette.light) * 100;
	return (palette.hue + 20) % 360; // start the spectrum at red rather than mid-red
}

function classify(
	r: number,
	g: number,
	b: number
): { id: ColorId; h: number; chroma: number; l: number } {
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const chroma = max - min;
	const l = (max + min) / 2;

	let h = 0;
	if (chroma > 0) {
		if (max === r) h = ((g - b) / chroma + 6) % 6;
		else if (max === g) h = (b - r) / chroma + 2;
		else h = (r - g) / chroma + 4;
		h *= 60;
	}

	let id: ColorId;
	if (l < 0.1) id = 'black';
	else if (chroma < 0.09) id = l > 0.8 ? 'white' : l < 0.22 ? 'black' : 'gray';
	else if (l > 0.93) id = 'white';
	else if (h >= 10 && h < 50 && l < 0.4) id = 'brown';
	else if (h < 15 || h >= 345) id = 'red';
	else if (h < 42) id = 'orange';
	else if (h < 68) id = 'yellow';
	else if (h < 165) id = 'green';
	else if (h < 195) id = 'teal';
	else if (h < 255) id = 'blue';
	else if (h < 290) id = 'purple';
	else id = 'pink';

	return { id, h, chroma, l };
}

/** Analyses an image (browser only). */
export function analyzePalette(source: CanvasImageSource): Palette {
	const size = 64;
	const canvas = document.createElement('canvas');
	canvas.width = size;
	canvas.height = size;
	const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
	ctx.drawImage(source, 0, 0, size, size);
	const { data } = ctx.getImageData(0, 0, size, size);

	const counts = new Map<ColorId, number>();
	let hueX = 0;
	let hueY = 0;
	let weight = 0;
	let light = 0;
	const total = size * size;

	for (let i = 0; i < data.length; i += 4) {
		const { id, h, chroma, l } = classify(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255);
		counts.set(id, (counts.get(id) ?? 0) + 1);
		light += l;
		if (!NEUTRAL.has(id)) {
			// average hue on the colour wheel, weighted by how vivid each pixel is
			const rad = (h * Math.PI) / 180;
			hueX += Math.cos(rad) * chroma;
			hueY += Math.sin(rad) * chroma;
			weight += chroma;
		}
	}

	const shares: Palette['shares'] = {};
	for (const [id, count] of counts) {
		const share = Math.round((count / total) * 100) / 100;
		if (share >= 0.03) shares[id] = share;
	}

	const vivid = weight / total >= 0.04;
	const hue = vivid ? Math.round(((Math.atan2(hueY, hueX) * 180) / Math.PI + 360) % 360) : null;

	return { shares, hue, light: Math.round((light / total) * 100) / 100 };
}

/** Validates a palette coming from a client. */
export function cleanPalette(input: unknown): Palette | null {
	if (!input || typeof input !== 'object') return null;
	const { shares, hue, light } = input as Record<string, unknown>;
	if (!shares || typeof shares !== 'object') return null;

	const clean: Palette['shares'] = {};
	for (const [id, value] of Object.entries(shares)) {
		if (isColor(id) && typeof value === 'number' && value >= 0 && value <= 1) clean[id] = value;
	}
	return {
		shares: clean,
		hue: typeof hue === 'number' && hue >= 0 && hue < 360 ? hue : null,
		light: typeof light === 'number' && light >= 0 && light <= 1 ? light : 0.5
	};
}
