import type { RuntimeMessage } from "../shared/protocol";
import { CaptureSession } from "./capture";
import { ExportSession } from "./export";

const video = document.querySelector<HTMLVideoElement>("#capture");
if (!video) {
	throw new Error("The local capture video element is missing.");
}

const exportSession = new ExportSession();
const capture = new CaptureSession(video, () => {
	exportSession.cancel();
	void chrome.runtime
		.sendMessage({ target: "background", type: "capture-ended" } satisfies RuntimeMessage)
		.catch(() => undefined);
});

chrome.runtime.onMessage.addListener((rawMessage: unknown, sender, sendResponse) => {
	if (sender.id !== chrome.runtime.id || sender.tab || !rawMessage || typeof rawMessage !== "object") {
		return false;
	}
	const message = rawMessage as RuntimeMessage;
	if (!("target" in message) || message.target !== "offscreen") {
		return false;
	}

	if (message.type === "get-capture-health") {
		sendResponse({ active: capture.hasLiveStream() });
		return false;
	}
	if (message.type === "start-capture") {
		exportSession.cancel();
		void capture.start(message.streamId).then(sendResponse);
		return true;
	}
	if (message.type === "stop-capture") {
		exportSession.cancel();
		void capture.stop().then(sendResponse);
		return true;
	}
	if (message.type === "begin-export") {
		if (!capture.hasLiveStream()) {
			sendResponse({ ok: false, message: "Local capture is not ready. Try exporting again." });
			return false;
		}
		void exportSession.begin(message.request, capture.video).then(sendResponse);
		return true;
	}
	if (message.type === "sample-frame") {
		if (Number.isFinite(message.mediaTime)) {
			exportSession.sampleFrame(message.mediaTime, capture.video);
		}
		return false;
	}
	if (message.type === "finish-export") {
		void capture
			.stop()
			.then(() => exportSession.finish())
			.then(sendResponse);
		return true;
	}
	if (message.type === "cancel-export") {
		exportSession.cancel();
		sendResponse({ ok: true });
		return false;
	}
	if (message.type === "release-download-url") {
		exportSession.releaseDownloadUrl(message.url);
		sendResponse({ ok: true });
		return false;
	}
	return false;
});
