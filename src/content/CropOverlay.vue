<script setup lang="ts">
import { computed, shallowRef, watch } from "vue";
import { useCropSelection } from "./use-crop";
import type { AspectRatio, NormalizedRect } from "../shared/protocol";
import type { CropCorner } from "../shared/capture-geometry";

const props = withDefaults(
	defineProps<{
		ratio: AspectRatio;
		videoRect: { left: number; top: number; width: number; height: number };
		playerRect: { left: number; top: number };
		visible?: boolean;
	}>(),
	{ visible: false },
);
const emit = defineEmits<{ "crop-change": [crop: NormalizedRect] }>();
const ratio = computed(() => props.ratio);
const videoRect = computed(() => props.videoRect);
const playerRect = computed(() => props.playerRect);
const { crop, frameRect, layerRect, move } = useCropSelection(ratio, videoRect, playerRect);
const frame = shallowRef<HTMLElement>();
let drag:
	{ pointerId: number; x: number; y: number; start: NormalizedRect; corner?: "nw" | "ne" | "sw" | "se" } | undefined;

watch(crop, (next) => emit("crop-change", { ...next }), { deep: true, immediate: true });

function onPointerDown(event: PointerEvent): void {
	if (event.button !== 0 || drag) {
		return;
	}
	event.preventDefault();
	event.stopPropagation();
	const target = event.target;
	const corner = target instanceof HTMLElement ? (target.dataset.corner as CropCorner | undefined) : undefined;
	(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
	drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, start: { ...crop.value }, corner };
}

function onPointerMove(event: PointerEvent): void {
	if (drag?.pointerId !== event.pointerId) {
		return;
	}
	event.stopPropagation();
	const dx = event.clientX - drag.x;
	const dy = event.clientY - drag.y;
	crop.value = { ...drag.start };
	move(dx, dy, drag.corner);
}

function onPointerEnd(event: PointerEvent): void {
	event.stopPropagation();
	if (drag?.pointerId === event.pointerId) {
		drag = undefined;
	}
}

function onKeyDown(event: KeyboardEvent): void {
	event.stopPropagation();
	const step = event.shiftKey ? 0.02 : 0.005;
	let dx = 0;
	let dy = 0;
	if (event.key === "ArrowLeft") {
		dx = -step;
	} else if (event.key === "ArrowRight") {
		dx = step;
	} else if (event.key === "ArrowUp") {
		dy = -step;
	} else if (event.key === "ArrowDown") {
		dy = step;
	} else {
		return;
	}
	event.preventDefault();
	move(dx * videoRect.value.width, dy * videoRect.value.height);
}
</script>

<template>
	<div
		v-show="visible && ratio !== 'source' && videoRect.width > 0 && videoRect.height > 0"
		class="layer"
	>
		<div
			class="shade shade--top"
			:style="{
				left: `${layerRect.x}px`,
				top: `${layerRect.y}px`,
				width: `${layerRect.width}px`,
				height: `${crop.y * layerRect.height}px`,
			}"
		></div>
		<div
			class="shade shade--right"
			:style="{
				left: `${frameRect.x + frameRect.width}px`,
				top: `${layerRect.y}px`,
				width: `${Math.max(0, layerRect.x + layerRect.width - (frameRect.x + frameRect.width))}px`,
				height: `${layerRect.height}px`,
			}"
		></div>
		<div
			class="shade shade--bottom"
			:style="{
				left: `${layerRect.x}px`,
				top: `${frameRect.y + frameRect.height}px`,
				width: `${layerRect.width}px`,
				height: `${Math.max(0, layerRect.y + layerRect.height - (frameRect.y + frameRect.height))}px`,
			}"
		></div>
		<div
			class="shade shade--left"
			:style="{
				left: `${layerRect.x}px`,
				top: `${layerRect.y}px`,
				width: `${crop.x * layerRect.width}px`,
				height: `${layerRect.height}px`,
			}"
		></div>
		<div
			ref="frame"
			class="frame rf-focus"
			role="group"
			tabindex="0"
			aria-label="Clip crop. Drag to reposition, use arrow keys for precise movement."
			:style="{
				left: `${frameRect.x}px`,
				top: `${frameRect.y}px`,
				width: `${frameRect.width}px`,
				height: `${frameRect.height}px`,
			}"
			@pointerdown="onPointerDown"
			@pointermove="onPointerMove"
			@pointerup="onPointerEnd"
			@pointercancel="onPointerEnd"
			@lostpointercapture="onPointerEnd"
			@keydown="onKeyDown"
		>
			<button
				v-for="corner in ['nw', 'ne', 'sw', 'se'] as const"
				:key="corner"
				type="button"
				class="corner rf-focus"
				:class="`corner--${corner}`"
				:data-corner="corner"
				:aria-label="`Resize crop from ${corner}`"
			></button>
		</div>
	</div>
</template>
