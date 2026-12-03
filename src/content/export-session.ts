import { getCropRect, rectFitsInside } from "../shared/capture-geometry";
import type { ClipRange } from "../shared/clip-range";
import {
	EXPORT_FORMATS,
	MIN_CLIP_SECONDS,
	clamp,
	isValidClipDuration,
	MAX_CLIP_SECONDS,
	outputSizeWarning,
	type BeginExportResult,
	type ClipExportRequest,
	type ExtensionSettings,
} from "../shared/protocol";
import type { ClipLoop } from "./clip-loop";
import type { CropOverlay } from "./crop-overlay";
import type { TimelineStrip } from "./timeline-controller";
import { isolateVideoForCapture, waitForCleanCaptureFrame } from "./clean-capture";
import { createExportProgress, fitCropAboveProgress } from "./export-progress";

const AUTHORIZATION_TIMEOUT_MS = 60_000;

export interface ExportUi {
	player: HTMLElement;
	video: HTMLVideoElement;
	videoId: string | null;
	timeline: TimelineStrip;
	crop: CropOverlay;
	loop: ClipLoop;
	busy: boolean;
}

interface ExportSessionDependencies {
	isLiveUi: (ui: ExportUi) => boolean;
	isEnabled: () => boolean;
	isCropVisible: () => boolean;
	isPlayingAd: (player: HTMLElement) => boolean;
	getVisibleVideoRect: (player: HTMLElement, video: HTMLVideoElement) => DOMRect;
}

export function createExportSession(dependencies: ExportSessionDependencies) {
	let activeCancel: ((error?: Error) => void) | undefined;
	let finalizing = false;
	let pendingExport: { ui: ExportUi; range: ClipRange; expiresAt: number } | undefined;

	return {
		get isActive() {
			return activeCancel !== undefined || Boolean(pendingExport && Date.now() < pendingExport.expiresAt);
		},
		exportRange,
		get isFinalizing() {
			return finalizing;
		},
		resumePending(ui: ExportUi, settings: ExtensionSettings) {
			const pending = pendingExport;
			if (!pending || pending.ui !== ui || document.hidden) {
				return;
			}
			pendingExport = undefined;
			if (Date.now() >= pending.expiresAt) {
				return;
			}
			const range = ui.timeline.getRange();
			if (range.start !== pending.range.start || range.end !== pending.range.end) {
				ui.timeline.setMessage("The selection changed. Click Export to use the new range.");
				return;
			}
			void exportRange(ui, range, settings);
		},
		cancel(error?: Error) {
			pendingExport?.ui.timeline.setMessage("");
			pendingExport = undefined;
			activeCancel?.(error);
		},
	};

	async function exportRange(ui: ExportUi, range: ClipRange, settings: ExtensionSettings): Promise<void> {
		if (activeCancel || !dependencies.isEnabled() || !isLive(ui) || ui.busy) {
			return;
		}
		pendingExport = undefined;
		if (dependencies.isPlayingAd(ui.player)) {
			ui.timeline.setMessage("Wait for the ad to finish before exporting.", "error");
			return;
		}
		const minLength = Math.min(ui.video.duration, MIN_CLIP_SECONDS);
		const start = clamp(range.start, 0, ui.video.duration - minLength);
		const end = clamp(range.end, start + minLength, ui.video.duration);
		const videoRect = dependencies.getVisibleVideoRect(ui.player, ui.video);
		ui.crop.setVideoRect(videoRect);
		const selectedCrop = getCropRect(videoRect, ui.crop.getCrop());
		const viewport = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
		if (!rectFitsInside(selectedCrop, viewport)) {
			ui.timeline.setMessage("Bring the whole crop into view before exporting.", "error");
			return;
		}
		if (!isValidClipDuration({ startTime: start, endTime: end })) {
			ui.timeline.setMessage(`Choose a range no longer than ${MAX_CLIP_SECONDS} seconds.`, "error");
			return;
		}
		if (!settings.downloadByDefault && !settings.addToStudioByDefault) {
			ui.timeline.setMessage("Choose Download, Add to Studio, or both.", "error");
			return;
		}

		const previousTime = ui.video.currentTime;
		const { label } = EXPORT_FORMATS[settings.format];
		const wasPaused = ui.video.paused;
		ui.busy = true;
		ui.loop.setSuspended(true);
		ui.timeline.setBusy(true);
		let restoreView: (() => void) | undefined;
		let restoreVideoLayout: (() => void) | undefined;
		let progress: ReturnType<typeof createExportProgress> | undefined;
		let cancellation: Error | undefined;
		let cancelFrameLoop: (error?: Error) => void = () => undefined;
		const clearProgress = (): void => {
			progress?.destroy();
			progress = undefined;
		};
		const cancel = (error = new Error("Export cancelled.")): void => {
			if (cancellation) {
				return;
			}
			cancellation = error;
			clearProgress();
			cancelFrameLoop(error);
			if (restoreView) {
				ui.video.pause();
			}
			void chrome.runtime.sendMessage({ type: "cancel-export" }).catch(() => undefined);
		};
		const onVisibilityChange = (): void => {
			if (document.hidden) {
				cancel(new Error("Keep the YouTube tab visible while exporting."));
			}
		};
		activeCancel = cancel;
		document.addEventListener("visibilitychange", onVisibilityChange);
		try {
			ui.timeline.setMessage("");
			const progressView = createExportProgress(ui.player, selectedCrop, viewport);
			progress = progressView;
			const { getCrop, restore } = fitCropAboveProgress(
				ui.video,
				selectedCrop,
				Math.max(viewport.y, videoRect.top),
				progressView.captureBottom,
			);
			restoreVideoLayout = restore;
			const cropRect = getCrop();
			const checkCaptureLayout = (): void => {
				if (cancellation) {
					throw cancellation;
				}
				if (document.hidden) {
					throw new Error("Keep the YouTube tab visible while exporting.");
				}
				if (!isLive(ui) || dependencies.isPlayingAd(ui.player)) {
					throw new Error("The video changed during capture. Try the clip again.");
				}
				const currentCrop = getCrop();
				const cropMoved = (Object.keys(cropRect) as (keyof typeof cropRect)[]).some(
					(key) => Math.abs(currentCrop[key] - cropRect[key]) > 0.5,
				);
				if (
					window.innerWidth !== viewport.width ||
					window.innerHeight !== viewport.height ||
					cropMoved ||
					!rectFitsInside(cropRect, viewport) ||
					!progressView.isClearOf(cropRect) ||
					!rectFitsInside(cropRect, dependencies.getVisibleVideoRect(ui.player, ui.video))
				) {
					throw new Error(
						"Keep the player and crop in view while exporting. Move the player fully into view and try again.",
					);
				}
			};
			const request: ClipExportRequest = {
				format: settings.format,
				viewportAspectRatio: viewport.width / viewport.height,
				viewportCrop: {
					x: cropRect.x / viewport.width,
					y: cropRect.y / viewport.height,
					width: cropRect.width / viewport.width,
					height: cropRect.height / viewport.height,
				},
				aspectRatio: settings.aspectRatio,
				frameRate: settings.frameRate,
				outputSize: settings.outputSize,
				startTime: start,
				endTime: end,
				videoWidth: ui.video.videoWidth,
				videoHeight: ui.video.videoHeight,
				videoTitle: document.title.replace(/\s*-\s*YouTube\s*$/, "").trim(),
				videoUrl: location.href,
				download: settings.downloadByDefault,
				addToStudio: settings.addToStudioByDefault,
			};
			checkCaptureLayout();
			ui.timeline.setVisible(false);
			ui.crop.setVisible(false);
			restoreView = isolateVideoForCapture(ui.video);
			ui.video.pause();
			await Promise.all([seekVideo(ui.video, start, 0.001), waitForCleanCaptureFrame()]);
			checkCaptureLayout();

			// Start the tab stream after the clean paint so it cannot buffer the editor UI.
			const prepared: BeginExportResult | undefined = await chrome.runtime.sendMessage({
				type: "begin-export",
				request,
			});
			if (cancellation) {
				throw cancellation;
			}
			if (prepared?.ok === false && prepared.needsAuthorization) {
				pendingExport = { ui, range, expiresAt: Date.now() + AUTHORIZATION_TIMEOUT_MS };
				ui.timeline.setMessage(prepared.message, "info", AUTHORIZATION_TIMEOUT_MS);
				return;
			}
			if (!prepared?.ok) {
				throw new Error(prepared?.message ?? "Capture could not start.");
			}
			checkCaptureLayout();

			progressView.setPhase("Capturing loop", 0);
			const frameLoop = createFrameLoop(
				ui.video,
				request,
				checkCaptureLayout,
				(stop) => (cancelFrameLoop = stop),
				progressView.setPercent,
			);
			await Promise.all([frameLoop, ui.video.play()]);
			checkCaptureLayout();
			document.removeEventListener("visibilitychange", onVisibilityChange);
			progressView.setPhase(`Finalizing ${label}…`);
			finalizing = true;
			const result = await chrome.runtime.sendMessage({ type: "finish-export" });
			if (cancellation) {
				throw cancellation;
			}
			if (!result?.ok) {
				throw new Error(result?.message ?? `${label} export failed.`);
			}
			const resultKind = result.partial
				? "error"
				: outputSizeWarning(request.format, result.sizeBytes)
					? "info"
					: "success";
			ui.timeline.setMessage(result.message ?? `${label} exported.`, resultKind);
		} catch (error) {
			cancelFrameLoop();
			if (restoreView) {
				ui.video.pause();
			}
			await chrome.runtime.sendMessage({ type: "cancel-export" }).catch(() => undefined);
			ui.timeline.setMessage(errorMessage(cancellation ?? error, `${label} export failed.`), "error");
		} finally {
			finalizing = false;
			if (activeCancel === cancel) {
				activeCancel = undefined;
			}
			document.removeEventListener("visibilitychange", onVisibilityChange);
			clearProgress();
			restoreView?.();
			restoreVideoLayout?.();
			if (restoreView && isLive(ui)) {
				ui.crop.setVideoRect(dependencies.getVisibleVideoRect(ui.player, ui.video));
				ui.video.pause();
				await seekVideo(ui.video, previousTime).catch(() => undefined);
				if (!wasPaused && isLive(ui)) {
					await ui.video.play().catch(() => undefined);
				}
			}
			if (isLive(ui)) {
				ui.timeline.setVisible(true);
				ui.crop.setVisible(dependencies.isCropVisible());
				ui.busy = false;
				ui.timeline.setBusy(false);
				ui.loop.setSuspended(false);
			}
		}
	}

	function isLive(ui: ExportUi): boolean {
		return dependencies.isLiveUi(ui);
	}
}

function createFrameLoop(
	video: HTMLVideoElement,
	{ startTime: start, endTime: end, frameRate }: ClipExportRequest,
	checkCaptureLayout: () => void,
	registerCancel: (cancel: (error?: Error) => void) => void,
	updateProgress: (percent: number) => void,
): Promise<void> {
	return new Promise((resolve, reject) => {
		if (typeof video.requestVideoFrameCallback !== "function") {
			reject(new Error("This Chrome version does not support video frame callbacks."));
			return;
		}
		let callbackId = 0;
		let nextSampleIndex = 0;
		let settled = false;
		const events = new AbortController();
		const options = { signal: events.signal };
		const onEnded = (): void => finish();
		const expectedPlaybackMs = ((end - start) * 1_000) / Math.max(0.1, video.playbackRate);
		const timeout = setTimeout(
			() => finish(new Error("The video did not finish playing the selected range.")),
			Math.max(30_000, expectedPlaybackMs + 15_000),
		);
		const finish = (error?: Error): void => {
			if (settled) {
				return;
			}
			settled = true;
			clearTimeout(timeout);
			events.abort();
			if (callbackId) {
				video.cancelVideoFrameCallback(callbackId);
			}
			if (error) {
				reject(error);
			} else {
				resolve();
			}
		};
		video.addEventListener("ended", onEnded, options);
		registerCancel((error = new Error("Export cancelled.")) => finish(error));
		const onFrame: VideoFrameRequestCallback = (_now, metadata) => {
			const mediaTime = metadata.mediaTime;
			if (mediaTime >= end) {
				finish();
				return;
			}
			const sampleIndex = Math.floor((mediaTime - start + 0.01) * frameRate);
			if (sampleIndex >= nextSampleIndex) {
				try {
					checkCaptureLayout();
				} catch (error) {
					finish(new Error(errorMessage(error, "The video changed during capture.")));
					return;
				}
				void chrome.runtime.sendMessage({ type: "sample-frame", mediaTime }).catch(() => undefined);
				nextSampleIndex = sampleIndex + 1;
				updateProgress(Math.floor(clamp((mediaTime - start) / (end - start), 0, 1) * 100));
			}
			callbackId = video.requestVideoFrameCallback(onFrame);
		};
		callbackId = video.requestVideoFrameCallback(onFrame);
	});
}

function seekVideo(video: HTMLVideoElement, time: number, tolerance = 0.03): Promise<void> {
	const needsSeek = Math.abs(video.currentTime - time) >= tolerance;
	if (!needsSeek && !video.seeking) {
		return Promise.resolve();
	}
	return new Promise((resolve, reject) => {
		const timeout = setTimeout(() => cleanup(new Error("Seeking to the selected time took too long.")), 8_000);
		const onSeeked = (): void => cleanup();
		const cleanup = (error?: Error): void => {
			clearTimeout(timeout);
			video.removeEventListener("seeked", onSeeked);
			if (error) {
				reject(error);
			} else {
				resolve();
			}
		};
		video.addEventListener("seeked", onSeeked, { once: true });
		if (needsSeek) {
			video.currentTime = time;
		}
	});
}

function errorMessage(error: unknown, fallback: string): string {
	return error instanceof Error && error.message ? error.message : fallback;
}
