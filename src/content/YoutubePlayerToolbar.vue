<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from "vue";
import logo from "../assets/rifgif.svg";
import { createToolbarTooltip } from "./toolbar-tooltip";

const props = withDefaults(
	defineProps<{
		expanded: boolean;
		busy?: boolean;
		compact?: boolean;
		looping?: boolean;
		start: number;
		end: number;
		statusMessage?: string;
		statusKind?: "info" | "error" | "success";
	}>(),
	{ busy: false, compact: false, looping: false, statusMessage: "", statusKind: "info" },
);
const emit = defineEmits<{
	toggle: [];
	step: [action: { direction: -1 | 1; count: number }];
	"set-start": [];
	"set-end": [];
	jump: [time: number];
	loop: [enabled: boolean];
	export: [];
}>();
const toolbar = useTemplateRef<HTMLElement>("toolbar");
const moreButton = useTemplateRef<HTMLButtonElement>("more");
const menu = useTemplateRef<HTMLElement>("menu");
const tooltipElement = useTemplateRef<HTMLElement>("tooltipElement");
const menuOpen = shallowRef(false);
const startTime = computed(() => formatTime(props.start));
const endTime = computed(() => formatTime(props.end));
const available = computed(() => props.expanded && !props.busy);
const brandLabel = computed(() => (props.expanded ? "Collapse RifGif controls" : "Expand RifGif controls"));
const events = new AbortController();
let tooltip: ReturnType<typeof createToolbarTooltip> | undefined;

onMounted(() => {
	if (toolbar.value && tooltipElement.value) {
		tooltip = createToolbarTooltip(toolbar.value, tooltipElement.value);
	}
	window.addEventListener("resize", positionMenu, { signal: events.signal });
	window.addEventListener("scroll", positionMenu, { signal: events.signal, capture: true, passive: true });
});

onBeforeUnmount(() => {
	events.abort();
	tooltip?.destroy();
});

watch([() => props.expanded, () => props.busy, () => props.compact], () => {
	tooltip?.hide();
	if ((!available.value || !props.compact) && menu.value?.matches(":popover-open")) {
		menu.value.hidePopover();
	}
});

function positionMenu(): void {
	const panel = menu.value;
	const button = moreButton.value;
	if (!panel?.matches(":popover-open") || !button) {
		return;
	}
	const bounds = button.getBoundingClientRect();
	panel.style.left = `${Math.max(4, Math.min(bounds.left, window.innerWidth - panel.offsetWidth - 4))}px`;
	panel.style.top = `${Math.max(4, bounds.top - panel.offsetHeight - 8)}px`;
}

function onMenuToggle(): void {
	menuOpen.value = menu.value?.matches(":popover-open") ?? false;
	if (!menuOpen.value) {
		tooltip?.hide();
	}
	positionMenu();
}

function step(event: MouseEvent, direction: -1 | 1): void {
	emit("step", { direction, count: event.shiftKey || event.metaKey ? 5 : 1 });
}
function formatTime(value: number): string {
	const tenths = Math.max(0, Math.round(value * 10));
	const seconds = Math.floor(tenths / 10);
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor(seconds / 60) % 60;
	const minuteText = hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}` : String(minutes);
	return `${minuteText}:${String(seconds % 60).padStart(2, "0")}.${tenths % 10}`;
}
</script>

<template>
	<div
		ref="toolbar"
		class="toolbar"
		role="group"
		aria-label="RifGif clip"
		:data-expanded="expanded"
	>
		<button
			class="action brand-toggle rf-focus"
			type="button"
			aria-controls="rifgif-toolbar-menu"
			:disabled="busy"
			:aria-expanded="expanded"
			:aria-label="brandLabel"
			:data-tooltip="brandLabel"
			@click="emit('toggle')"
		>
			<img
				alt=""
				:src="logo"
			/>
		</button>
		<div
			v-show="expanded"
			id="rifgif-toolbar-menu"
			ref="menu"
			class="toolbar-menu"
			role="group"
			aria-label="RifGif clip controls"
			:popover="compact ? 'auto' : null"
			@toggle="onMenuToggle"
		>
			<div
				class="frame-steps"
				role="group"
				aria-label="Step through video frames"
			>
				<button
					class="action frame-step rf-focus"
					type="button"
					aria-label="Previous frame"
					data-tooltip="Previous frame"
					:disabled="!available"
					@click="step($event, -1)"
				>
					‹
				</button>
				<button
					class="action frame-step rf-focus"
					type="button"
					aria-label="Next frame"
					data-tooltip="Next frame"
					:disabled="!available"
					@click="step($event, 1)"
				>
					›
				</button>
			</div>
			<div
				class="range-controls"
				role="group"
				aria-label="Clip endpoints"
			>
				<button
					class="mark mark-a rf-focus"
					type="button"
					aria-label="Set A at playhead"
					data-tooltip="Set start"
					:disabled="!available"
					@click="emit('set-start')"
				>
					A
				</button>
				<button
					class="action time rf-focus"
					type="button"
					data-tooltip="Jump to A (start)"
					:disabled="!available"
					:aria-label="`Jump to A (start), ${startTime}`"
					@click="emit('jump', start)"
				>
					{{ startTime }}
				</button>
				<span
					class="time-separator"
					aria-hidden="true"
					>–</span
				>
				<button
					class="action time rf-focus"
					type="button"
					data-tooltip="Jump to B (end)"
					:disabled="!available"
					:aria-label="`Jump to B (end), ${endTime}`"
					@click="emit('jump', end)"
				>
					{{ endTime }}
				</button>
				<button
					class="mark mark-b rf-focus"
					type="button"
					aria-label="Set B at playhead"
					data-tooltip="Set clip end at the playhead"
					:disabled="!available"
					@click="emit('set-end')"
				>
					B
				</button>
			</div>
			<div
				class="export-actions"
				role="group"
				aria-label="Preview and export"
			>
				<button
					class="action loop rf-focus"
					type="button"
					data-tooltip="Loop the selected clip"
					:disabled="!available"
					:aria-pressed="looping"
					@click="emit('loop', !looping)"
				>
					Loop
				</button>
				<button
					class="action export rf-focus"
					type="button"
					data-tooltip="Export the selected clip"
					:disabled="!available"
					@click="emit('export')"
				>
					Export
				</button>
			</div>
		</div>
		<div
			v-if="expanded && statusMessage"
			class="status"
			role="status"
			:data-kind="statusKind"
		>
			{{ statusMessage }}
		</div>
		<button
			v-show="expanded && compact"
			ref="more"
			class="action more rf-focus"
			type="button"
			aria-label="More RifGif controls"
			aria-controls="rifgif-toolbar-menu"
			popovertarget="rifgif-toolbar-menu"
			data-tooltip="Clip controls"
			:aria-expanded="menuOpen"
			:disabled="!available"
			@click="tooltip?.hide()"
		>
			···
		</button>
	</div>
	<div
		id="rifgif-toolbar-tooltip"
		ref="tooltipElement"
		class="toolbar-tooltip"
		role="tooltip"
		popover="manual"
	></div>
</template>
