import { h, shallowReactive } from "vue";
import { ASPECT_RATIO_PRESETS, type AspectRatio, type NormalizedRect } from "../shared/protocol";
import themeCss from "../shared/theme.css?inline";
import CropOverlayView from "./CropOverlay.vue";
import cropCss from "./crop-overlay.css?inline";
import { mountShadowView } from "./shadow-view";

export interface CropOverlay {
	getCrop(): NormalizedRect;
	setAspectRatio(ratio: AspectRatio): void;
	setVideoRect(rect: DOMRect): void;
	setVisible(visible: boolean): void;
	destroy(): void;
}

const FULL_CROP: NormalizedRect = { x: 0, y: 0, width: 1, height: 1 };

export function createCropOverlay(player: HTMLElement, initialRatio: AspectRatio): CropOverlay {
	const state = shallowReactive({
		ratio: initialRatio,
		visible: false,
		videoRect: { left: 0, top: 0, width: 0, height: 0 },
		playerRect: { left: 0, top: 0 },
	});
	let crop =
		initialRatio === "source"
			? { ...FULL_CROP }
			: defaultCrop(initialRatio, player.clientWidth, player.clientHeight);
	const view = mountShadowView("yt-gif-crop-host", themeCss + cropCss, () =>
		h(CropOverlayView, {
			...state,
			onCropChange(next: NormalizedRect) {
				crop = next;
			},
		}),
	);
	player.append(view.host);

	return {
		getCrop: () => ({ ...crop }),
		setAspectRatio(ratio) {
			state.ratio = ratio;
			crop = ratio === "source" ? { ...FULL_CROP } : defaultCrop(ratio, player.clientWidth, player.clientHeight);
		},
		setVideoRect(rect) {
			const playerRect = player.getBoundingClientRect();
			state.playerRect = { left: playerRect.left, top: playerRect.top };
			state.videoRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
		},
		setVisible(visible) {
			state.visible = visible;
		},
		destroy: view.destroy,
	};
}

function defaultCrop(ratio: AspectRatio, width: number, height: number): NormalizedRect {
	if (ratio === "custom") {
		return { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
	}
	if (ratio === "source" || !width || !height) {
		return { ...FULL_CROP };
	}
	const sourceRatio = width / height;
	const targetRatio = ASPECT_RATIO_PRESETS[ratio];
	const cropWidth = Math.min(1, targetRatio / sourceRatio);
	const cropHeight = Math.min(1, sourceRatio / targetRatio);
	return { x: (1 - cropWidth) / 2, y: (1 - cropHeight) / 2, width: cropWidth, height: cropHeight };
}
