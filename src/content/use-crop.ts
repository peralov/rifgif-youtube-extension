import { computed, ref, watch, type Ref } from "vue";
import { getCropRect, resizeCrop, type CropCorner } from "../shared/capture-geometry";
import { ASPECT_RATIO_PRESETS, clamp, type AspectRatio, type NormalizedRect } from "../shared/protocol";

type VideoRect = { left: number; top: number; width: number; height: number };
type PlayerRect = { left: number; top: number };

export function useCropSelection(ratio: Ref<AspectRatio>, videoRect: Ref<VideoRect>, playerRect: Ref<PlayerRect>) {
	const crop = ref<NormalizedRect>({ x: 0, y: 0, width: 1, height: 1 });
	const initialized = ref(false);
	const layerRect = computed(() => {
		const rect = videoRect.value;
		return {
			x: rect.left - playerRect.value.left,
			y: rect.top - playerRect.value.top,
			width: rect.width,
			height: rect.height,
		};
	});
	const frameRect = computed(() => getCropRect(layerRect.value, crop.value));

	function reset(): void {
		const rect = videoRect.value;
		if (ratio.value === "source") {
			crop.value = { x: 0, y: 0, width: 1, height: 1 };
		} else if (ratio.value === "custom") {
			crop.value = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
		} else {
			const target = ASPECT_RATIO_PRESETS[ratio.value];
			const source = rect.width / Math.max(1, rect.height);
			const width = Math.min(1, target / source);
			const height = Math.min(1, source / target);
			crop.value = { x: (1 - width) / 2, y: (1 - height) / 2, width, height };
		}
	}

	function move(dx: number, dy: number, corner?: CropCorner): void {
		const rect = videoRect.value;
		crop.value = corner
			? resizeCrop(
					crop.value,
					corner,
					dx / rect.width,
					dy / rect.height,
					ratio.value === "custom" ? undefined : rect.width / rect.height,
				)
			: {
					...crop.value,
					x: clamp(crop.value.x + dx / rect.width, 0, 1 - crop.value.width),
					y: clamp(crop.value.y + dy / rect.height, 0, 1 - crop.value.height),
				};
	}

	watch(
		[ratio, videoRect],
		() => {
			if (!initialized.value || ratio.value !== "custom") {
				reset();
			}
			initialized.value = videoRect.value.width > 0 && videoRect.value.height > 0;
		},
		{ deep: true, immediate: true },
	);

	return { crop, frameRect, layerRect, move, reset };
}
