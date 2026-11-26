import { h, shallowReactive } from "vue";
import { getCropRect, rectFitsInside, type Rect } from "../shared/capture-geometry";
import themeCss from "../shared/theme.css?inline";
import ExportProgress from "./ExportProgress.vue";
import progressCss from "./export-progress.css?inline";
import { mountShadowView } from "./shadow-view";

const STRIP_HEIGHT = 36;
const STRIP_WIDTH = 320;
const CAPTURE_GAP = 6;

export function createExportProgress(player: HTMLElement, crop: Rect, viewport: Rect) {
	const state = shallowReactive<{ label: string; percent?: number }>({ label: "Preparing capture…" });
	const view = mountShadowView("yt-gif-export-progress-host", themeCss + progressCss, () =>
		h(ExportProgress, { ...state }),
	);
	const { host } = view;
	const container = document.fullscreenElement ?? document.body;
	const playerRect = player.getBoundingClientRect();
	const left = Math.max(0, playerRect.left);
	const right = Math.min(viewport.width, playerRect.right);
	const width = Math.min(STRIP_WIDTH, right - left);
	const top = Math.min(
		viewport.height - STRIP_HEIGHT,
		Math.max(playerRect.bottom - STRIP_HEIGHT, Math.ceil(crop.y + crop.height) + CAPTURE_GAP),
	);
	Object.assign(host.style, {
		left: `${(left + right - width) / 2}px`,
		top: `${top}px`,
		width: `${width}px`,
		height: `${STRIP_HEIGHT}px`,
	});
	host.setAttribute("data-rifgif-capture-progress", "");
	container.append(host);

	return {
		captureBottom: host.getBoundingClientRect().top - CAPTURE_GAP,
		isClearOf(rect: Rect) {
			const bounds = host.getBoundingClientRect();
			return (
				host.isConnected &&
				container === (document.fullscreenElement ?? document.body) &&
				rectFitsInside(bounds, viewport) &&
				rect.y + rect.height <= bounds.top - CAPTURE_GAP + 0.001
			);
		},
		setPhase(label: string, percent?: number) {
			state.label = label;
			state.percent = percent;
		},
		setPercent(percent: number) {
			state.percent = Math.max(state.percent ?? 0, percent);
		},
		destroy: view.destroy,
	};
}

export function fitCropAboveProgress(video: HTMLVideoElement, crop: Rect, top: number, bottom: number) {
	const original = video.getBoundingClientRect();
	// Use the video's element bounds so changes to player clipping cannot recenter the selection.
	const selection = {
		x: (crop.x - original.x) / original.width,
		y: (crop.y - original.y) / original.height,
		width: crop.width / original.width,
		height: crop.height / original.height,
	};
	const getCrop = () => getCropRect(video.getBoundingClientRect(), selection);
	if (crop.y + crop.height <= bottom) {
		return { getCrop };
	}

	const height = bottom - top - 1;
	if (height <= 0) {
		throw new Error("There is not enough room to display export progress. Enlarge the player and try again.");
	}

	const scale = Math.min(1, height / crop.height);
	const targetX = crop.x + (crop.width * (1 - scale)) / 2;
	const targetY = Math.min(crop.y, bottom - crop.height * scale - 1);
	const { style } = video;
	const properties = ["transform", "transition-property"];
	const originalStyles = properties.map((property) => ({
		property,
		value: style.getPropertyValue(property),
		priority: style.getPropertyPriority(property),
	}));
	const transform = getComputedStyle(video).transform;
	const scaledTransform = `scale(${scale}) ${transform === "none" ? "" : transform}`;
	style.setProperty("transition-property", "none", "important");
	style.setProperty("transform", scaledTransform, "important");
	const scaledCrop = getCrop();
	style.setProperty(
		"transform",
		`translate(${targetX - scaledCrop.x}px, ${targetY - scaledCrop.y}px) ${scaledTransform}`,
		"important",
	);

	return {
		getCrop,
		restore() {
			for (const { property, value, priority } of originalStyles) {
				style.setProperty(property, value, priority);
				if (property === "transform") {
					video.getBoundingClientRect();
				}
			}
		},
	};
}
