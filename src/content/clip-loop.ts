export interface ClipLoop {
	setEnabled(enabled: boolean): void;
	rangeChanged(): void;
	setSuspended(suspended: boolean): void;
	destroy(): void;
}

export function createClipLoop(
	video: HTMLVideoElement,
	getRange: () => { start: number; end: number },
	canLoop: () => boolean,
	onError: (error: unknown) => void,
): ClipLoop {
	let enabled = false;
	let suspended = false;
	let frameId: number | undefined;
	let rangeUpdateId: number | undefined;

	function reconcile(resume = false): void {
		if (!enabled || suspended || (!resume && video.paused) || !canLoop()) {
			return;
		}
		const { start, end } = getRange();
		const time = video.currentTime;
		// Wrap one frame before the natural end so YouTube autoplay doesn't take over.
		const atNaturalEnd = !video.paused && end >= video.duration - 0.001 && end - time < 0.04;
		if (!video.seeking || resume) {
			if (time < start || time >= end || video.ended || atNaturalEnd) {
				video.currentTime = start;
			}
		}
		if (resume && video.paused) {
			void video.play().catch((error: unknown) => {
				if (enabled && !suspended && canLoop() && (error as Error)?.name !== "AbortError") {
					onError(error);
				}
			});
		}
		queueFrame();
	}

	function queueFrame(): void {
		if (frameId !== undefined || video.paused || typeof video.requestVideoFrameCallback !== "function") {
			return;
		}
		frameId = video.requestVideoFrameCallback(() => {
			frameId = undefined;
			reconcile();
		});
	}

	function stopWatching(): void {
		if (frameId !== undefined) {
			video.cancelVideoFrameCallback(frameId);
		}
		if (rangeUpdateId !== undefined) {
			cancelAnimationFrame(rangeUpdateId);
		}
		frameId = undefined;
		rangeUpdateId = undefined;
	}

	const onPlayback = (): void => reconcile();
	const onEnded = (): void => reconcile(true);
	const playbackEvents = ["play", "playing", "timeupdate", "seeked"] as const;
	for (const event of playbackEvents) {
		video.addEventListener(event, onPlayback);
	}
	video.addEventListener("ended", onEnded);

	return {
		setEnabled(value) {
			enabled = value;
			if (value) {
				reconcile(true);
			} else {
				stopWatching();
			}
		},
		rangeChanged() {
			if (!enabled || suspended || rangeUpdateId !== undefined) {
				return;
			}
			rangeUpdateId = requestAnimationFrame(() => {
				rangeUpdateId = undefined;
				reconcile(true);
			});
		},
		setSuspended(value) {
			suspended = value;
			if (value) {
				stopWatching();
			} else {
				reconcile();
			}
		},
		destroy() {
			enabled = false;
			stopWatching();
			for (const event of playbackEvents) {
				video.removeEventListener(event, onPlayback);
			}
			video.removeEventListener("ended", onEnded);
		},
	};
}
