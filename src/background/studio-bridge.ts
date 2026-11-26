import type { StudioAnimationResource } from "../shared/protocol";

const marker = "__RIFGIF_YOUTUBE_GIF_BRIDGE__";
const extensionWindow = window as typeof window & { [marker]?: boolean };
if (extensionWindow[marker]) {
	// The worker can inject this bridge more than once; keep a single listener.
} else {
	extensionWindow[marker] = true;
	chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
		if (!isImportMessage(message)) {
			return false;
		}
		void forwardImport(message.resource).then(sendResponse);
		return true;
	});
}

interface ImportMessage {
	type: "import-animation";
	resource: StudioAnimationResource;
}

async function forwardImport(resource: StudioAnimationResource): Promise<{ ok: boolean; message?: string }> {
	const requestId = crypto.randomUUID();
	return await new Promise((resolve) => {
		const timeout = setTimeout(() => {
			window.removeEventListener("message", onResult);
			resolve({ ok: false, message: "RifGif Studio did not respond. Keep the Project open and try again." });
		}, 20_000);
		const onResult = (event: MessageEvent<unknown>): void => {
			if (
				event.source !== window ||
				event.origin !== window.location.origin ||
				!event.data ||
				typeof event.data !== "object"
			) {
				return;
			}
			const result = event.data as {
				source?: unknown;
				type?: unknown;
				requestId?: unknown;
				ok?: unknown;
				message?: unknown;
			};
			if (
				result.source !== "rifgif-studio" ||
				result.type !== "add-resources-result" ||
				result.requestId !== requestId
			) {
				return;
			}
			clearTimeout(timeout);
			window.removeEventListener("message", onResult);
			resolve({
				ok: result.ok === true,
				...(typeof result.message === "string" ? { message: result.message } : {}),
			});
		};
		window.addEventListener("message", onResult);
		window.postMessage(
			{
				source: "rifgif-extension",
				type: "add-downloaded-resources",
				requestId,
				resources: [resource],
			},
			window.location.origin,
		);
	});
}

function isImportMessage(value: unknown): value is ImportMessage {
	if (!value || typeof value !== "object") {
		return false;
	}
	const message = value as Partial<ImportMessage>;
	const resource = message.resource;
	return (
		message.type === "import-animation" &&
		Boolean(
			resource &&
			typeof resource.dataBase64 === "string" &&
			typeof resource.filename === "string" &&
			typeof resource.sourceUrl === "string" &&
			typeof resource.finalUrl === "string" &&
			(resource.mimeType === "image/gif" || resource.mimeType === "image/webp") &&
			Number.isSafeInteger(resource.sizeBytes) &&
			resource.sizeBytes > 0,
		)
	);
}
