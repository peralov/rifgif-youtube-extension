import { h, shallowReactive } from "vue";
import playerCss from "./player-controls.css?inline";
import { moveClip, setClipEnd, setClipStart, type ClipRange } from "../shared/clip-range";
import themeCss from "../shared/theme.css?inline";
import RangeMarkers from "./RangeMarkers.vue";
import PlayerToolbar from "./YoutubePlayerToolbar.vue";
import markerCss from "./range-markers.css?inline";
import { mountShadowView } from "./shadow-view";
import toolbarCss from "./toolbar.css?inline";

interface TimelineStripHandlers {
	onExport: (range: ClipRange) => void;
	onToggle: () => void;
	onSeek: (time: number) => Promise<void>;
	onLoopChange: (enabled: boolean) => void;
	onRangeChange: () => void;
	onMarkerScrubChange: (scrubbing: boolean) => void;
}

interface FrameDrag {
	target: number;
	position: number;
	released: boolean;
	move: (time: number) => number;
}

const PROGRESS_SELECTOR = ".ytp-progress-bar";
const PROGRESS_LAYOUT_SELECTOR =
	".ytp-chrome-bottom, .ytp-progress-bar-container, .ytp-progress-bar, .ytp-progress-list";
const TIME_DISPLAY_SELECTOR = ".ytp-time-display";
const TIME_WRAPPER_SELECTOR = ".ytp-time-wrapper";
const PIXELS_PER_FRAME = 5;

export interface TimelineStrip {
	getRange(): ClipRange;
	syncMount(): void;
	setDuration(duration: number): void;
	setExpanded(expanded: boolean): void;
	setLoop(enabled: boolean): void;
	setBusy(busy: boolean): void;
	setVisible(visible: boolean): void;
	setMessage(message: string, kind?: "info" | "error" | "success", durationMs?: number): void;
	destroy(): void;
}

export function createTimelineStrip(
	player: HTMLElement,
	video: HTMLVideoElement,
	maxSeconds: number,
	handlers: TimelineStripHandlers,
): TimelineStrip {
	let duration = video.duration;
	const playhead = video.currentTime;
	let range = setClipStart({ start: playhead, end: playhead + 3 }, playhead, duration, maxSeconds);
	let busy = false;
	let expanded = true;
	let visible = true;
	let expandedWidth = 0;
	let progress: HTMLElement | undefined;
	let progressList: Element | null | undefined;
	let statusTimer: ReturnType<typeof setTimeout> | undefined;
	let loopEnabled = false;
	const frameStepEvents = new AbortController();
	const pendingFrameSteps: boolean[] = [];
	let waitingForPause = false;
	let frameDrag: FrameDrag | undefined;
	let inFlightFrameDrag: { direction: number; previousTime: number } | undefined;
	let markerDragWasPlaying: boolean | undefined;

	const toolbarProps = shallowReactive({
		...range,
		expanded,
		busy,
		compact: false,
		looping: loopEnabled,
		statusMessage: "",
		statusKind: "info" as "info" | "error" | "success",
	});
	const markerProps = shallowReactive({ ...range, duration, disabled: false, leftInset: 0, rightInset: 0 });
	const toolbar = mountShadowView("yt-gif-timeline-host", toolbarCss, () =>
		h(PlayerToolbar, {
			...toolbarProps,
			onStep({ direction, count }: { direction: -1 | 1; count: number }) {
				stepFrames(direction > 0, count);
			},
			onSetStart: markStartAtPlayhead,
			onSetEnd: () => updateRange(setClipEnd(range, video.currentTime, duration, maxSeconds)),
			onJump: jumpTo,
			onLoop(next: boolean) {
				setLoop(next);
				handlers.onLoopChange(next);
			},
			onExport: () => handlers.onExport({ ...range }),
			onToggle: handlers.onToggle,
		}),
	);
	const track = mountShadowView("yt-gif-range-host", themeCss + markerCss, () => h(RangeMarkers, { ...markerProps }));
	player.append(toolbar.host, track.host);
	const controls = toolbar.shadow.querySelector<HTMLElement>(".toolbar")!;
	const menu = toolbar.shadow.querySelector<HTMLElement>(".toolbar-menu")!;
	const startHandle = track.shadow.querySelector<HTMLButtonElement>(".start")!;
	const selection = track.shadow.querySelector<HTMLElement>(".selection")!;
	const endHandle = track.shadow.querySelector<HTMLButtonElement>(".end")!;
	const playerStyle = document.createElement("style");
	playerStyle.textContent = playerCss;
	document.head.append(playerStyle);

	const resizeObserver = new ResizeObserver(positionTrack);
	const toolbarObserver = new ResizeObserver(layoutToolbar);
	toolbarObserver.observe(player);
	toolbarObserver.observe(controls);
	// A previously hidden bar can return without resizing the current bar.
	const layoutObserver = new MutationObserver((changes) => {
		if (
			changes.some(
				({ target }) =>
					target instanceof Element &&
					(target === player ||
						target.matches(PROGRESS_LAYOUT_SELECTOR) ||
						(progress && target.contains(progress))),
			)
		) {
			positionTrack();
		}
		if (
			changes.some(
				({ target }) =>
					target instanceof Element &&
					(target === player || target.matches(`${TIME_WRAPPER_SELECTOR}, ${TIME_DISPLAY_SELECTOR}`)),
			)
		) {
			updateToolbarOverlay();
		}
		layoutToolbar();
	});
	layoutObserver.observe(player, { subtree: true, attributeFilter: ["class", "style", "hidden"] });
	watchProgressLayout();

	function render(): void {
		markerProps.start = range.start;
		markerProps.end = range.end;
		markerProps.duration = duration;
		markerProps.disabled = busy || !expanded;
	}

	function updateRange(next: ClipRange, seek?: number): void {
		const changed = next.start !== range.start || next.end !== range.end;
		range = next;
		toolbarProps.start = range.start;
		toolbarProps.end = range.end;
		if (changed) {
			render();
		}
		if (seek !== undefined && (!loopEnabled || video.paused) && Math.abs(video.currentTime - seek) > 0.001) {
			video.currentTime = seek;
		}
		if (changed) {
			handlers.onRangeChange();
		}
	}

	function markStartAtPlayhead(): void {
		updateRange(setClipStart(range, video.currentTime, duration, maxSeconds));
	}

	function watchProgressLayout(): void {
		resizeObserver.disconnect();
		if (progressList) {
			resizeObserver.observe(progressList);
		}
		for (let element: HTMLElement | null = progress ?? player; element; element = element.parentElement) {
			resizeObserver.observe(element);
			if (element === player) {
				break;
			}
		}
	}

	function layoutToolbar(): void {
		const row = toolbar.host.parentElement;
		if (
			!expanded ||
			controls.dataset.expanded !== "true" ||
			!row ||
			!toolbar.host.isConnected ||
			toolbar.host.hidden
		) {
			return;
		}
		const width = controls.getBoundingClientRect().width;
		if (!width) {
			return;
		}
		const bottom = toolbar.host.closest(".ytp-chrome-bottom") ?? player;
		const rightControls = bottom.querySelector<HTMLElement>(".ytp-right-controls");
		const right = rightControls?.getBoundingClientRect();
		const bounds = bottom.getBoundingClientRect();
		const edge = right?.width ? Math.min(right.left, bounds.right - right.width) : bounds.right;
		const rowGap = parseFloat(getComputedStyle(row).columnGap) || 0;
		const toolbarEndMargin = parseFloat(getComputedStyle(toolbar.host).marginInlineEnd) || 0;
		let followingWidth = 0;
		for (let control = toolbar.host.nextElementSibling; control; control = control.nextElementSibling) {
			if (rightControls && control.contains(rightControls)) {
				break;
			}
			const controlWidth = control.getBoundingClientRect().width;
			if (!controlWidth) {
				continue;
			}
			const style = getComputedStyle(control);
			if (style.position === "absolute" || style.position === "fixed") {
				continue;
			}
			const startMargin = parseFloat(style.marginInlineStart) || 0;
			const endMargin = parseFloat(style.marginInlineEnd) || 0;
			followingWidth += rowGap + startMargin + controlWidth + endMargin;
		}
		const available = Math.max(
			0,
			edge - toolbar.host.getBoundingClientRect().left - toolbarEndMargin - followingWidth,
		);
		if (!menu.hasAttribute("popover")) {
			expandedWidth = width;
		}
		toolbarProps.compact = available < expandedWidth;
	}

	function positionTrack(): void {
		layoutToolbar();
		if (!track.host.isConnected) {
			return;
		}
		let nextProgress = progress && player.contains(progress) ? progress : undefined;
		let bounds = nextProgress && getProgressRect(nextProgress);
		if (!bounds) {
			for (const candidate of player.querySelectorAll<HTMLElement>(PROGRESS_SELECTOR)) {
				nextProgress ??= candidate;
				bounds = getProgressRect(candidate);
				if (bounds) {
					nextProgress = candidate;
					break;
				}
			}
		}
		const nextList = nextProgress?.querySelector(".ytp-progress-list");
		if (nextProgress !== progress || nextList !== progressList) {
			progress = nextProgress;
			progressList = nextList;
			watchProgressLayout();
		}
		track.host.style.visibility = bounds ? "" : "hidden";
		if (!bounds) {
			return;
		}
		const parent = player.getBoundingClientRect();
		const left = bounds.left - parent.left - player.clientLeft;
		track.host.style.left = `${left}px`;
		track.host.style.top = `${bounds.top - parent.top - player.clientTop}px`;
		track.host.style.width = `${bounds.width}px`;
		markerProps.leftInset = left;
		markerProps.rightInset = player.clientWidth - left - bounds.width;
	}

	function syncMount(): void {
		let needsPosition =
			!progress || !player.contains(progress) || progress.querySelector(".ytp-progress-list") !== progressList;
		const display = player.querySelector<HTMLElement>(TIME_DISPLAY_SELECTOR);
		const row = player.querySelector<HTMLElement>(".ytp-left-controls") ?? display?.parentElement;
		if (!row) {
			return;
		}
		if (toolbar.host.parentElement !== row) {
			if (display?.parentElement === row) {
				display.after(toolbar.host);
			} else {
				row.append(toolbar.host);
			}
			updateToolbarOverlay();
			const bottom = toolbar.host.closest(".ytp-chrome-bottom");
			const right = bottom?.querySelector(".ytp-right-controls");
			if (bottom) {
				toolbarObserver.observe(bottom);
			}
			if (right) {
				toolbarObserver.observe(right);
			}
			needsPosition = true;
		}
		if (track.host.parentElement !== player) {
			// YouTube can clip or replace the progress bar independently of the bottom controls.
			player.append(track.host);
			needsPosition = true;
		}
		if (needsPosition || track.host.style.visibility === "hidden") {
			positionTrack();
		}
		layoutToolbar();
	}

	function updateToolbarOverlay(): void {
		const display = player.querySelector(TIME_DISPLAY_SELECTOR);
		const wrapper = display?.closest(TIME_WRAPPER_SELECTOR);
		const surface = (wrapper && getOverlayStyle(wrapper)) || (display && getOverlayStyle(display));
		controls.style.setProperty("--player-overlay-color", surface?.backgroundColor ?? "");
		controls.style.setProperty("--player-overlay-image", surface?.backgroundImage ?? "");
		controls.style.setProperty("--player-overlay-filter", surface?.backdropFilter ?? "");
		controls.style.setProperty("--player-overlay-opacity", surface?.opacity ?? "");
	}

	function setMessage(message: string, kind: "info" | "error" | "success" = "info", durationMs = 6_000): void {
		clearTimeout(statusTimer);
		toolbarProps.statusMessage = message;
		toolbarProps.statusKind = kind;
		if (message) {
			statusTimer = setTimeout(() => {
				toolbarProps.statusMessage = "";
			}, durationMs);
		}
	}

	function setLoop(enabled: boolean): void {
		loopEnabled = enabled;
		toolbarProps.looping = enabled;
	}

	function drainFrameSteps(): void {
		if (busy || waitingForPause || !player.contains(video)) {
			return;
		}
		// Let each native frame seek finish before sending the next shortcut.
		while (video.paused && !video.seeking) {
			let forward: boolean | undefined;
			if (frameDrag) {
				if (inFlightFrameDrag) {
					const { direction, previousTime } = inFlightFrameDrag;
					inFlightFrameDrag = undefined;
					const time = video.currentTime;
					const markerTime = frameDrag.move(time);
					// At a clip or media boundary, discard any remaining movement in that direction.
					if (time === previousTime || Math.abs(markerTime - time) > 0.001) {
						if (Math.sign(frameDrag.target - frameDrag.position) === direction) {
							frameDrag.position = frameDrag.target;
						}
					} else {
						frameDrag.position += direction;
					}
					if (video.seeking) {
						return;
					}
				}
				const direction = Math.sign(frameDrag.target - frameDrag.position);
				if (direction === 0) {
					if (frameDrag.released) {
						stopFrameDrag();
						finishMarkerDrag();
					}
					return;
				}
				inFlightFrameDrag = { direction, previousTime: video.currentTime };
				forward = direction > 0;
			} else {
				forward = pendingFrameSteps.shift();
				if (forward === undefined) {
					return;
				}
			}
			const keyCode = forward ? 190 : 188;
			const eventInit = {
				key: forward ? "." : ",",
				code: forward ? "Period" : "Comma",
				keyCode,
				which: keyCode,
				bubbles: true,
				cancelable: true,
			};
			player.dispatchEvent(new KeyboardEvent("keydown", eventInit));
			player.dispatchEvent(new KeyboardEvent("keyup", eventInit));
		}
	}

	function stopFrameDrag(): void {
		frameDrag = undefined;
		inFlightFrameDrag = undefined;
	}

	function beginMarkerDrag(): void {
		if (markerDragWasPlaying === undefined) {
			markerDragWasPlaying = !video.paused;
			handlers.onMarkerScrubChange(true);
		}
		pauseForFrameSteps();
	}

	function finishMarkerDrag(restorePlayback = true): void {
		const wasPlaying = markerDragWasPlaying;
		if (wasPlaying === undefined) {
			return;
		}
		markerDragWasPlaying = undefined;
		handlers.onMarkerScrubChange(false);
		if (restorePlayback && wasPlaying && !busy && player.isConnected && player.contains(video)) {
			void video.play().catch((error: unknown) => {
				if ((error as Error)?.name !== "AbortError" && toolbar.host.isConnected) {
					setMessage("Playback could not resume.", "error");
				}
			});
		}
	}

	function pauseForFrameSteps(): void {
		if (video.paused) {
			return;
		}
		waitingForPause = true;
		video.pause();
	}

	function stepFrames(forward: boolean, count: number): void {
		if (busy) {
			return;
		}
		if (frameDrag?.released) {
			stopFrameDrag();
			finishMarkerDrag(false);
		}
		for (let i = 0; i < count; i++) {
			pendingFrameSteps.push(forward);
		}
		pauseForFrameSteps();
		drainFrameSteps();
	}

	video.addEventListener(
		"pause",
		() => {
			waitingForPause = false;
			drainFrameSteps();
		},
		{ signal: frameStepEvents.signal },
	);
	video.addEventListener("seeked", drainFrameSteps, { signal: frameStepEvents.signal });
	video.addEventListener(
		"play",
		() => {
			if (markerDragWasPlaying !== undefined) {
				pauseForFrameSteps();
				return;
			}
			waitingForPause = false;
			pendingFrameSteps.length = 0;
			stopFrameDrag();
		},
		{ signal: frameStepEvents.signal },
	);
	function jumpTo(time: number): void {
		if (busy) {
			return;
		}
		pendingFrameSteps.length = 0;
		stopFrameDrag();
		finishMarkerDrag(false);
		void handlers.onSeek(time).catch((error: unknown) => {
			if (toolbar.host.isConnected) {
				setMessage(error instanceof Error ? error.message : "YouTube could not jump to this marker.", "error");
			}
		});
	}

	// RifGif controls are inside YouTube's controls. Its own seek and click handlers
	// still receive gestures made on the native progress bar.
	for (const { shadow } of [toolbar, track]) {
		for (const type of [
			"pointerdown",
			"pointermove",
			"pointerup",
			"mousedown",
			"mousemove",
			"mouseup",
			"click",
			"dblclick",
			"keydown",
		]) {
			shadow.addEventListener(type, (event) => event.stopPropagation());
		}
	}
	const handles: [HTMLElement, "start" | "selection" | "end"][] = [
		[startHandle, "start"],
		[selection, "selection"],
		[endHandle, "end"],
	];
	let activePointer: number | undefined;
	for (const [handle, which] of handles) {
		let origin: { clientX: number; time: number; width: number; fine: boolean; lastX: number } | undefined;
		const usesFrameDrag = (event: PointerEvent) =>
			which !== "selection" && (event.shiftKey || event.metaKey || event.ctrlKey);
		const markerTime = () => (which === "end" ? range.end : range.start);
		const adjustRange = which === "start" ? setClipStart : which === "end" ? setClipEnd : moveClip;
		const move = (time: number): number => {
			const next = adjustRange(range, time, duration, maxSeconds);
			updateRange(next, which === "end" ? next.end : next.start);
			return markerTime();
		};
		const beginFrameDrag = () => {
			frameDrag = { target: 0, position: 0, released: false, move };
			const time = markerTime();
			if (Math.abs(video.currentTime - time) > 0.001) {
				video.currentTime = time;
			}
		};
		handle.addEventListener("pointerdown", (event) => {
			const width = track.host.getBoundingClientRect().width;
			if (busy || activePointer !== undefined || event.button !== 0 || !width) {
				return;
			}
			event.preventDefault();
			handle.focus({ preventScroll: true });
			handle.setPointerCapture(event.pointerId);
			activePointer = event.pointerId;
			pendingFrameSteps.length = 0;
			stopFrameDrag();
			const fine = usesFrameDrag(event);
			origin = { clientX: event.clientX, lastX: event.clientX, width, time: markerTime(), fine };
			if (which === "selection") {
				finishMarkerDrag();
				return;
			}
			beginMarkerDrag();
			if (fine) {
				beginFrameDrag();
			} else {
				video.currentTime = origin.time;
			}
		});
		const onMove = (event: PointerEvent) => {
			if (!origin || activePointer !== event.pointerId || busy) {
				return;
			}
			if (event.type === "pointerup" && event.clientX === origin.lastX) {
				return;
			}
			const fine = usesFrameDrag(event);
			if (fine !== origin.fine || (fine && !frameDrag)) {
				stopFrameDrag();
				origin.clientX = origin.lastX;
				origin.time = markerTime();
				origin.fine = fine;
				if (fine) {
					beginFrameDrag();
				}
			}
			origin.lastX = event.clientX;
			const dx = event.clientX - origin.clientX;
			if (fine && frameDrag) {
				frameDrag.target = Math.trunc(dx / PIXELS_PER_FRAME);
				drainFrameSteps();
			} else {
				move(origin.time + (dx * duration) / origin.width);
			}
		};
		const release = (event: PointerEvent) => {
			if (activePointer !== event.pointerId) {
				return;
			}
			activePointer = undefined;
			origin = undefined;
			if (which === "selection") {
				return;
			}
			if (frameDrag && event.type === "pointerup") {
				frameDrag.released = true;
				drainFrameSteps();
			} else {
				stopFrameDrag();
				finishMarkerDrag();
			}
		};
		handle.addEventListener("pointermove", onMove);
		handle.addEventListener("pointerup", (event) => {
			onMove(event);
			release(event);
		});
		handle.addEventListener("pointercancel", release);
		handle.addEventListener("lostpointercapture", release);
		handle.addEventListener("contextmenu", (event) => {
			if (which === "selection" || (!event.ctrlKey && !event.metaKey && !origin?.fine)) {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
		});
		handle.addEventListener("keydown", (event) => {
			if (busy) {
				return;
			}
			const direction =
				event.key === "ArrowLeft" || event.key === "ArrowDown"
					? -1
					: event.key === "ArrowRight" || event.key === "ArrowUp"
						? 1
						: 0;
			if (!direction) {
				return;
			}
			event.preventDefault();
			move((which === "end" ? range.end : range.start) + direction * (event.shiftKey ? 1 : 0.1));
		});
	}

	function updateDisabledControls(): void {
		toolbarProps.expanded = expanded;
		toolbarProps.busy = busy;
		markerProps.disabled = busy || !expanded;
	}

	syncMount();
	return {
		getRange: () => ({ ...range }),
		syncMount,
		setDuration(nextDuration) {
			if (!Number.isFinite(nextDuration) || nextDuration <= 0 || nextDuration === duration) {
				return;
			}
			duration = nextDuration;
			updateRange(moveClip(range, range.start, duration, maxSeconds));
			render();
		},
		setExpanded(value) {
			if (value === expanded) {
				return;
			}
			expanded = value;
			track.host.hidden = !value || !visible;
			if (!value) {
				pendingFrameSteps.length = 0;
				stopFrameDrag();
				finishMarkerDrag(false);
			} else {
				markStartAtPlayhead();
				positionTrack();
			}
			updateDisabledControls();
		},
		setLoop,
		setBusy(value) {
			busy = value;
			if (value) {
				pendingFrameSteps.length = 0;
				stopFrameDrag();
				finishMarkerDrag(false);
			}
			updateDisabledControls();
		},
		setVisible(value) {
			visible = value;
			toolbar.host.hidden = !value;
			track.host.hidden = !value || !expanded;
			if (value) {
				positionTrack();
			}
		},
		setMessage,
		destroy() {
			clearTimeout(statusTimer);
			frameStepEvents.abort();
			stopFrameDrag();
			finishMarkerDrag(false);
			resizeObserver.disconnect();
			toolbarObserver.disconnect();
			layoutObserver.disconnect();
			playerStyle.remove();
			toolbar.destroy();
			track.destroy();
		},
	};
}

function getOverlayStyle(element: Element): CSSStyleDeclaration | undefined {
	for (const pseudo of [undefined, "::before", "::after"]) {
		const style = getComputedStyle(element, pseudo);
		if (
			style.display === "none" ||
			style.opacity === "0" ||
			(pseudo && (!style.content || style.content === "none" || style.content === "normal"))
		) {
			continue;
		}
		const hasColor = style.backgroundColor && style.backgroundColor !== "rgba(0, 0, 0, 0)";
		const hasImage = style.backgroundImage && style.backgroundImage !== "none";
		if (hasColor || hasImage) {
			return style;
		}
	}
}

function getProgressRect(progress: HTMLElement): DOMRect | undefined {
	if (progress.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false) {
		return;
	}
	const list = progress.querySelector(".ytp-progress-list");
	const listBounds = list?.getBoundingClientRect();
	if (listBounds && listBounds.width > 0 && listBounds.height > 0) {
		return listBounds;
	}
	const bounds = progress.getBoundingClientRect();
	if (bounds.width > 0 && bounds.height > 0) {
		return bounds;
	}
}
