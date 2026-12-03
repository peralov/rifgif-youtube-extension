import { createClipLoop, type ClipLoop } from "./clip-loop";
import { createCropOverlay, type CropOverlay } from "./crop-overlay";
import {
	isYouTubeWatchUrl,
	MAX_CLIP_SECONDS,
	SETTINGS_POPUP_PORT,
	type CaptureState,
	type ExtensionSettings,
} from "../shared/protocol";
import { normalizeSettings } from "../shared/settings";
import { createTimelineStrip, type TimelineStrip } from "./timeline-controller";
import { createExportSession, type ExportUi } from "./export-session";

const VIDEO_SELECTOR = "#movie_player video.html5-main-video, #movie_player video";

interface PlayerUi extends ExportUi {
	player: HTMLElement;
	video: HTMLVideoElement;
	videoId: string | null;
	timeline: TimelineStrip;
	crop: CropOverlay;
	loop: ClipLoop;
	settings: ExtensionSettings;
	busy: boolean;
	dispose: () => void;
}

let activeUi: PlayerUi | undefined;
const observer = new MutationObserver((changes) => {
	if (
		changes.some(
			({ type, target }) =>
				type === "childList" || target === activeUi?.player || (target as Element).id === "movie_player",
		)
	) {
		void syncPlayerUi();
	}
});
let captureState: CaptureState = { enabled: false, active: false };
let receivedCaptureState = false;
let toolbarExpanded = true;
let loopEnabled = false;
const exporter = createExportSession({
	isLiveUi,
	isEnabled: () => captureState.enabled,
	isCropVisible: () => captureState.enabled && toolbarExpanded,
	isPlayingAd,
	getVisibleVideoRect,
});

// Keep one set of listeners if the content bundle is injected more than once.
const contentContext = globalThis as typeof globalThis & { rifGifYouTubeStarted?: boolean };
if (!contentContext.rifGifYouTubeStarted) {
	contentContext.rifGifYouTubeStarted = true;
	void start();
}

async function start(): Promise<void> {
	window.addEventListener("yt-navigate-finish", onYouTubeNavigation);
	window.addEventListener("yt-page-data-updated", onYouTubeNavigation);
	window.addEventListener("resize", updateGeometry, { passive: true });
	window.addEventListener("keydown", onKeyDown, true);
	document.addEventListener("loadedmetadata", updateDurationSafely, true);
	document.addEventListener("durationchange", updateDurationSafely, true);
	chrome.runtime.onMessage.addListener(onRuntimeMessage);
	chrome.runtime.onConnect.addListener(onSettingsPopupConnect);
	chrome.storage.onChanged.addListener(onStorageChanged);
	observer.observe(document.documentElement, {
		childList: true,
		attributes: true,
		attributeFilter: ["class"],
		subtree: true,
	});
	const state = (await chrome.runtime.sendMessage({ type: "get-capture-state" }).catch(() => undefined)) as
		CaptureState | undefined;
	if (!receivedCaptureState && state) {
		applyCaptureState(state);
	} else if (!activeUi) {
		void syncPlayerUi();
	}
}

async function syncPlayerUi(): Promise<void> {
	if (!captureState.enabled || !isYouTubeWatchUrl(location.href)) {
		destroyPlayerUi();
		return;
	}
	if (!getPlayerToMount()) {
		activeUi?.timeline.syncMount();
		return;
	}
	const settings = await loadSettings();
	// YouTube can fire several mutations and navigation events while settings load.
	// Check the current player and the mounted UI again before attaching controls.
	const target = getPlayerToMount();
	if (!target) {
		return;
	}
	const { player, video } = target;
	destroyPlayerUi();
	const ui = createPlayerUi(player, video, settings);
	activeUi = ui;
	showCaptureMessage(ui);
	ui.timeline.setLoop(loopEnabled);
	updateGeometry();
	applyToolbarExpansion();
	ui.loop.setEnabled(loopEnabled);
}

function getPlayerToMount(): { player: HTMLElement; video: HTMLVideoElement } | undefined {
	if (!captureState.enabled || !isYouTubeWatchUrl(location.href)) {
		return;
	}
	const player = document.querySelector<HTMLElement>("#movie_player");
	const video = player?.querySelector<HTMLVideoElement>(VIDEO_SELECTOR);
	if (!player || !video || isPlayingAd(player) || !Number.isFinite(video.duration) || video.duration <= 0) {
		return;
	}
	if (activeUi?.player === player && activeUi.video === video && activeUi.videoId === getVideoId()) {
		return;
	}
	return { player, video };
}

function createPlayerUi(player: HTMLElement, video: HTMLVideoElement, settings: ExtensionSettings): PlayerUi {
	// The timeline callbacks need the completed UI object, so initialize it after they are wired.
	// eslint-disable-next-line prefer-const
	let ui: PlayerUi;
	const videoId = getVideoId();
	for (const host of player.querySelectorAll(".yt-gif-timeline-host, .yt-gif-range-host, .yt-gif-crop-host")) {
		host.remove();
	}
	const crop = createCropOverlay(player, settings.aspectRatio);
	const timeline = createTimelineStrip(player, video, MAX_CLIP_SECONDS, {
		onExport: (range) => void exporter.exportRange(ui, range, ui.settings),
		onToggle: () => {
			toolbarExpanded = !toolbarExpanded;
			applyToolbarExpansion();
		},
		onSeek: async (time) => {
			if (!isLiveUi(ui) || !videoId) {
				return;
			}
			const result = await chrome.runtime.sendMessage({ type: "seek-video", videoId, time });
			if (!result?.ok) {
				throw new Error(result?.message ?? "YouTube could not jump to this marker.");
			}
		},
		onLoopChange: (enabled) => {
			loopEnabled = enabled;
			loop.setEnabled(captureState.enabled && enabled);
		},
		onRangeChange: () => loop.rangeChanged(),
		onMarkerScrubChange: (scrubbing) => loop.setSuspended(scrubbing || ui.busy),
	});
	const loop = createClipLoop(
		video,
		timeline.getRange,
		() => isLiveUi(ui) && !isPlayingAd(player),
		(error) => {
			loopEnabled = false;
			loop.setEnabled(false);
			timeline.setLoop(false);
			timeline.setMessage(errorMessage(error, "The selected range could not play."), "error");
		},
	);
	const resizeObserver = new ResizeObserver(updateGeometry);
	resizeObserver.observe(player);
	resizeObserver.observe(video);
	video.addEventListener("loadedmetadata", updateGeometry);
	video.addEventListener("resize", updateGeometry);
	video.addEventListener("durationchange", updateDurationSafely);
	ui = {
		player,
		video,
		videoId,
		timeline,
		crop,
		loop,
		settings: { ...settings },
		busy: false,
		dispose: () => {
			resizeObserver.disconnect();
			video.removeEventListener("loadedmetadata", updateGeometry);
			video.removeEventListener("resize", updateGeometry);
			video.removeEventListener("durationchange", updateDurationSafely);
			loop.destroy();
			timeline.destroy();
			crop.destroy();
		},
	};
	return ui;
}

function updateGeometry(): void {
	if (!activeUi) {
		return;
	}
	activeUi.crop.setVideoRect(getVisibleVideoRect(activeUi.player, activeUi.video));
}

function getVisibleVideoRect(player: HTMLElement, video: HTMLVideoElement): DOMRect {
	const elementRect = video.getBoundingClientRect();
	const playerRect = player.getBoundingClientRect();
	let picture = elementRect;
	const fit = getComputedStyle(video).objectFit;
	if (video.videoWidth && video.videoHeight && (fit === "contain" || fit === "scale-down")) {
		const containScale = Math.min(elementRect.width / video.videoWidth, elementRect.height / video.videoHeight);
		const scale = fit === "scale-down" ? Math.min(containScale, 1) : containScale;
		const width = video.videoWidth * scale;
		const height = video.videoHeight * scale;
		picture = new DOMRect(
			elementRect.left + (elementRect.width - width) / 2,
			elementRect.top + (elementRect.height - height) / 2,
			width,
			height,
		);
	}
	// YouTube can round the video and the player bounds to different pixel sizes.
	const left = Math.max(picture.left, playerRect.left);
	const top = Math.max(picture.top, playerRect.top);
	const right = Math.min(picture.right, playerRect.right);
	const bottom = Math.min(picture.bottom, playerRect.bottom);
	return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
}

function isPlayingAd(player: HTMLElement): boolean {
	return player.classList.contains("ad-showing") || player.classList.contains("ad-interrupting");
}

function onSettingsPopupConnect(port: chrome.runtime.Port): void {
	const popupUrl = `${chrome.runtime.getURL("options.html")}?popup=1`;
	if (port.name !== SETTINGS_POPUP_PORT || port.sender?.url !== popupUrl) {
		return;
	}
	// A toolbar click grants tab capture. Wait for settings to close before resuming.
	port.onDisconnect.addListener(() => {
		if (activeUi) {
			exporter.resumePending(activeUi, activeUi.settings);
		}
	});
}

function onRuntimeMessage(
	rawMessage: unknown,
	_sender: chrome.runtime.MessageSender,
	sendResponse: (value: unknown) => void,
): void {
	if (!rawMessage || typeof rawMessage !== "object") {
		return;
	}
	const message = rawMessage as { type?: unknown } & CaptureState;
	if (message.type !== "capture-state") {
		return;
	}
	receivedCaptureState = true;
	applyCaptureState(message);
	sendResponse({ ok: true });
}

function applyCaptureState(state: CaptureState): void {
	const previousState = captureState;
	captureState = state;
	if (!state.enabled) {
		toolbarExpanded = true;
		loopEnabled = false;
		destroyPlayerUi();
		return;
	}
	if (previousState.active && !state.active && !exporter.isFinalizing) {
		exporter.cancel();
	}
	if (state.tone === "error" && state.message) {
		exporter.cancel(new Error(state.message));
	}
	if (activeUi) {
		showCaptureMessage(activeUi);
	} else {
		void syncPlayerUi();
	}
}

function applyToolbarExpansion(): void {
	if (!activeUi) {
		return;
	}
	activeUi.timeline.setExpanded(toolbarExpanded);
	activeUi.crop.setVisible(toolbarExpanded && !activeUi.busy);
}

function showCaptureMessage(ui: PlayerUi): void {
	if (captureState.message) {
		ui.timeline.setMessage(captureState.message, captureState.tone);
	}
}

async function loadSettings(): Promise<ExtensionSettings> {
	try {
		const settings = await chrome.runtime.sendMessage({ type: "get-settings" });
		return normalizeSettings(settings);
	} catch {
		return normalizeSettings(undefined);
	}
}

function onStorageChanged(changes: Record<string, chrome.storage.StorageChange>, areaName: string): void {
	if (areaName !== "local" || !changes.settings || !activeUi) {
		return;
	}
	void loadSettings().then((settings) => {
		if (!activeUi) {
			return;
		}
		activeUi.settings = settings;
		activeUi.crop.setAspectRatio(settings.aspectRatio);
	});
}

function onYouTubeNavigation(): void {
	if (activeUi && activeUi.videoId !== getVideoId()) {
		destroyPlayerUi();
	}
	void syncPlayerUi();
}

function getVideoId(): string | null {
	return isYouTubeWatchUrl(location.href) ? new URL(location.href).searchParams.get("v") : null;
}

function onKeyDown(event: KeyboardEvent): void {
	if (event.key === "Escape" && exporter.isActive) {
		event.preventDefault();
		exporter.cancel();
	}
}

function updateDurationSafely(): void {
	if (!activeUi) {
		void syncPlayerUi();
		return;
	}
	if (!isPlayingAd(activeUi.player) && activeUi.video.duration > 0) {
		activeUi.timeline.setDuration(activeUi.video.duration);
	}
}

function destroyPlayerUi(): void {
	if (!activeUi) {
		return;
	}
	exporter.cancel();
	activeUi.dispose();
	activeUi = undefined;
}

function isLiveUi(ui: ExportUi): boolean {
	return activeUi === ui && ui.video.isConnected && ui.player.isConnected && ui.videoId === getVideoId();
}

function errorMessage(error: unknown, fallback: string): string {
	return error instanceof Error && error.message ? error.message : fallback;
}
