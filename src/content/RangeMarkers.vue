<script setup lang="ts">
import { computed } from "vue";
const props = defineProps<{
	start: number;
	end: number;
	duration: number;
	disabled: boolean;
	leftInset: number;
	rightInset: number;
}>();
const startTime = computed(() => formatTime(props.start));
const endTime = computed(() => formatTime(props.end));
const startPercent = computed(() => `${(props.start / Math.max(0.001, props.duration)) * 100}%`);
const endPercent = computed(() => `${(props.end / Math.max(0.001, props.duration)) * 100}%`);

function formatTime(value: number): string {
	const tenths = Math.max(0, Math.round(value * 10));
	const seconds = Math.floor(tenths / 10);
	const minutes = Math.floor(seconds / 60);
	return `${minutes}:${String(seconds % 60).padStart(2, "0")}.${tenths % 10}`;
}
</script>

<template>
	<div
		class="track"
		role="group"
		aria-label="RifGif clip range"
		:style="{
			'--clip-start': startPercent,
			'--clip-end': endPercent,
			'--rail-left-inset': `${leftInset}px`,
			'--rail-right-inset': `${rightInset}px`,
		}"
	>
		<button
			class="marker start rf-focus"
			type="button"
			role="slider"
			aria-label="A, clip start"
			title="Drag A to move the clip start · Shift, Command, or Ctrl for frame steps"
			:disabled="disabled"
			:aria-valuemin="0"
			:aria-valuemax="duration"
			:aria-valuenow="start"
			:aria-valuetext="startTime"
		>
			A
		</button>
		<div
			class="selection rf-focus"
			role="slider"
			aria-label="Clip position"
			title="Drag to move the clip"
			:tabindex="disabled ? -1 : 0"
			:aria-valuemin="0"
			:aria-valuemax="Math.max(0, duration - (end - start))"
			:aria-valuenow="start"
			:aria-valuetext="startTime + '–' + endTime"
		></div>
		<button
			class="marker end rf-focus"
			type="button"
			role="slider"
			aria-label="B, clip end"
			title="Drag B to move the clip end · Shift, Command, or Ctrl for frame steps"
			:disabled="disabled"
			:aria-valuemin="0"
			:aria-valuemax="duration"
			:aria-valuenow="end"
			:aria-valuetext="endTime"
		>
			B
		</button>
	</div>
</template>
