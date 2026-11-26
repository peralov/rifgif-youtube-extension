import { clamp, type NormalizedRect } from "./protocol";

export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export type CropCorner = "nw" | "ne" | "sw" | "se";

export function resizeCrop(
	crop: NormalizedRect,
	corner: CropCorner,
	dx: number,
	dy: number,
	fixedCropVideoAspect?: number,
): NormalizedRect {
	const minWidth = Math.min(0.05, crop.width);
	const minHeight = Math.min(0.05, crop.height);
	const fromLeft = corner === "nw" || corner === "sw";
	const fromTop = corner === "nw" || corner === "ne";
	let { x, y } = crop;
	let right = x + crop.width;
	let bottom = y + crop.height;

	if (fixedCropVideoAspect !== undefined) {
		// Project the drag onto the crop diagonal in screen coordinates, keeping the opposite corner fixed.
		const diagonalX = (fromLeft ? -crop.width : crop.width) * fixedCropVideoAspect;
		const diagonalY = fromTop ? -crop.height : crop.height;
		const scaleChange =
			(dx * fixedCropVideoAspect * diagonalX + dy * diagonalY) / (diagonalX * diagonalX + diagonalY * diagonalY);
		const availableWidth = fromLeft ? right : 1 - x;
		const availableHeight = fromTop ? bottom : 1 - y;
		const scale = clamp(
			1 + scaleChange,
			Math.max(minWidth / crop.width, minHeight / crop.height),
			Math.min(availableWidth / crop.width, availableHeight / crop.height),
		);
		const width = crop.width * scale;
		const height = crop.height * scale;
		return { x: fromLeft ? right - width : x, y: fromTop ? bottom - height : y, width, height };
	}

	if (fromLeft) {
		x = clamp(x + dx, 0, right - minWidth);
	} else {
		right = clamp(right + dx, x + minWidth, 1);
	}
	if (fromTop) {
		y = clamp(y + dy, 0, bottom - minHeight);
	} else {
		bottom = clamp(bottom + dy, y + minHeight, 1);
	}
	return { x, y, width: right - x, height: bottom - y };
}

export function getCropRect(video: Rect, crop: NormalizedRect): Rect {
	return {
		x: video.x + crop.x * video.width,
		y: video.y + crop.y * video.height,
		width: crop.width * video.width,
		height: crop.height * video.height,
	};
}

export function rectFitsInside(rect: Rect, bounds: Rect): boolean {
	const tolerance = 0.001;
	return (
		rect.width > 0 &&
		rect.height > 0 &&
		rect.x >= bounds.x - tolerance &&
		rect.y >= bounds.y - tolerance &&
		rect.x + rect.width <= bounds.x + bounds.width + tolerance &&
		rect.y + rect.height <= bounds.y + bounds.height + tolerance
	);
}

export function viewportCropToStream(crop: NormalizedRect, viewportAspect: number, frame: Rect): Rect {
	// Tab capture centers the viewport inside the stream frame when their aspect ratios differ.
	const viewportWidth = Math.min(frame.width, frame.height * viewportAspect);
	const viewportHeight = Math.min(frame.height, frame.width / viewportAspect);
	return getCropRect(
		{
			x: frame.x + (frame.width - viewportWidth) / 2,
			y: frame.y + (frame.height - viewportHeight) / 2,
			width: viewportWidth,
			height: viewportHeight,
		},
		crop,
	);
}
