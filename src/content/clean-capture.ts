import cleanCaptureCss from "./clean-capture.css?inline";

const VIDEO_PATH = "data-rifgif-video-path";
const CLEAN_CAPTURE = "data-rifgif-clean-capture";
const CAPTURE_SETTLE_MS = 100;

export function isolateVideoForCapture(video: HTMLVideoElement): () => void {
	const body = document.body;
	const path: HTMLElement[] = [];
	for (let node: HTMLElement | null = video; node && node !== body; node = node.parentElement) {
		path.push(node);
	}
	const style = document.createElement("style");
	style.textContent = cleanCaptureCss;
	// Keep the video in its original layout so the selection stays in the same place.
	document.head.append(style);
	for (const node of path) {
		node.setAttribute(VIDEO_PATH, "");
	}
	body.setAttribute(CLEAN_CAPTURE, "");

	const hadControls = video.controls;
	if (hadControls) {
		video.controls = false;
	}
	const tracks = video.textTracks;
	const suppressedTracks = new Set<TextTrack>();
	const hideCaptions = (): void => {
		for (const track of tracks) {
			if (track.mode !== "showing") {
				continue;
			}
			suppressedTracks.add(track);
			track.mode = "hidden";
		}
	};
	tracks.addEventListener("addtrack", hideCaptions);
	tracks.addEventListener("change", hideCaptions);
	hideCaptions();

	return () => {
		tracks.removeEventListener("addtrack", hideCaptions);
		tracks.removeEventListener("change", hideCaptions);
		for (const track of suppressedTracks) {
			if (track.mode === "hidden") {
				track.mode = "showing";
			}
		}
		if (hadControls) {
			video.controls = true;
		}
		body.removeAttribute(CLEAN_CAPTURE);
		for (const node of path) {
			node.removeAttribute(VIDEO_PATH);
		}
		style.remove();
	};
}

export async function waitForCleanCaptureFrame(): Promise<void> {
	// Wait for the clean page to paint and for the tab stream to receive that paint.
	await new Promise<void>((resolve, reject) => {
		let frameId = 0;
		const timeout = window.setTimeout(() => {
			cancelAnimationFrame(frameId);
			reject(new Error("Keep the YouTube tab visible while exporting."));
		}, 1_000);
		frameId = requestAnimationFrame(() => {
			frameId = requestAnimationFrame(() => {
				window.clearTimeout(timeout);
				resolve();
			});
		});
	});
	await new Promise<void>((resolve) => window.setTimeout(resolve, CAPTURE_SETTLE_MS));
}
