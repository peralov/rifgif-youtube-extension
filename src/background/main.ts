import {
	EXPORT_FORMATS,
	type BeginExportResult,
	type CaptureState,
	type ClipExportRequest,
	type RuntimeMessage,
	type StudioAnimationResource,
	isYouTubeTabUrl,
	isYouTubeWatchUrl,
	isValidClipDuration,
	MAX_CLIP_SECONDS,
	outputSizeError,
	outputSizeWarning,
	outputTooLarge,
} from "../shared/protocol";
import { readSettings } from "../shared/settings";
import { seekYouTubePlayer } from "../shared/player-seek";

const OFFSCREEN_PATH = "offscreen.html";
const CAPTURE_TAB_KEY = "captureTabId";
const DOWNLOAD_URL_KEY = "downloadUrlsById";
const MAX_STUDIO_RESOURCE_BYTES = 25 * 1024 * 1024;
let captureTasks: Promise<void> = Promise.resolve();

class CaptureAuthorizationError extends Error {}

interface OffscreenStartResponse {
	ok: boolean;
	message?: string;
}

interface ExportResult {
	ok: boolean;
	message?: string;
	dataBase64?: string;
	downloadUrl?: string;
	filename?: string;
	sizeBytes?: number;
	request?: ClipExportRequest;
}

chrome.tabs.onRemoved.addListener((tabId) => {
	void runCaptureTask(() => closeEditor(tabId)).catch(() => undefined);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
	if ((changeInfo.url || changeInfo.status) && !isYouTubeTabUrl(changeInfo.url ?? tab.pendingUrl ?? tab.url)) {
		void runCaptureTask(() => closeEditor(tabId)).catch(() => undefined);
	}
});

chrome.tabCapture.onStatusChanged.addListener((info) => {
	if (info.status === "stopped" || info.status === "error") {
		void runCaptureTask(() => handleCaptureEnded(info.tabId)).catch(() => undefined);
	}
});

chrome.runtime.onMessage.addListener((rawMessage: unknown, sender, sendResponse) => {
	if (!isRuntimeMessage(rawMessage)) {
		return false;
	}
	const message = rawMessage;
	if ("target" in message && message.target === "offscreen") {
		return false;
	}
	if (message.type === "capture-state") {
		return false;
	}
	if (message.type === "capture-ended") {
		void runCaptureTask(() => handleCaptureEnded()).catch(() => undefined);
		return false;
	}
	if (message.type === "capture-error" || message.type === "encoder-error") {
		void getCaptureTabId().then((tabId) => {
			if (typeof tabId === "number") {
				void notifyTab(tabId, message.message, "error");
			}
		});
		return false;
	}
	if (message.type === "get-settings") {
		void readSettings().then(sendResponse, () => sendResponse(undefined));
		return true;
	}
	if (message.type === "get-capture-state") {
		void getCaptureState(sender.tab?.id).then(sendResponse);
		return true;
	}
	if (message.type === "seek-video") {
		void runCaptureTask(async () => {
			const tabId = sender.tab?.id;
			if (
				typeof tabId !== "number" ||
				!isYouTubeWatchUrl(sender.tab?.url) ||
				!(await getCaptureState(tabId)).enabled
			) {
				return { ok: false, message: "Open RifGif on the YouTube video before jumping to a marker." };
			}
			const [result] = await chrome.scripting.executeScript({
				target: { tabId },
				world: "MAIN",
				func: seekYouTubePlayer,
				args: [message.videoId, message.time],
			});
			return result?.result ?? { ok: false, message: "YouTube did not respond to the jump." };
		}).then(sendResponse, () =>
			sendResponse({ ok: false, message: "YouTube could not seek. Refresh the page and try again." }),
		);
		return true;
	}
	if (message.type === "activate-editor") {
		if (sender.url !== `${chrome.runtime.getURL("options.html")}?popup=1` || !Number.isInteger(message.tabId)) {
			return false;
		}
		void runCaptureTask(async () => {
			const tabId = message.tabId;
			const tab = await chrome.tabs.get(tabId);
			if (!tab.active || !isYouTubeTabUrl(tab.pendingUrl ?? tab.url)) {
				return { ok: false };
			}
			if ((await getCaptureState(tabId)).enabled) {
				return { ok: true };
			}
			await chrome.storage.session.set({ [editorKey(tabId)]: true });
			await updateAction(tabId);
			await notifyTab(tabId);
			return { ok: true };
		}).then(sendResponse, () => sendResponse({ ok: false }));
		return true;
	}
	if (message.type === "begin-export") {
		void runCaptureTask(() => beginExport(message.request, sender.tab?.id)).then(sendResponse);
		return true;
	}
	if (message.type === "sample-frame") {
		void getCaptureTabId()
			.then((tabId) => {
				if (typeof tabId === "number" && tabId === sender.tab?.id) {
					return sendToOffscreen({ target: "offscreen", type: "sample-frame", mediaTime: message.mediaTime });
				}
			})
			.catch(() => undefined);
		return false;
	}
	if (message.type === "finish-export") {
		void finishExport(sender.tab?.id).then(sendResponse);
		return true;
	}
	if (message.type === "cancel-export") {
		void runCaptureTask(async () => {
			const tabId = await getCaptureTabId();
			return typeof tabId === "number" && tabId === sender.tab?.id ? cancelExport() : { ok: true };
		}).then(sendResponse);
		return true;
	}
	return false;
});

chrome.downloads.onChanged.addListener((delta) => {
	if (!delta.state || (delta.state.current !== "complete" && delta.state.current !== "interrupted")) {
		return;
	}
	void releaseDownloadUrl(delta.id);
});

function runCaptureTask<T>(task: () => Promise<T>): Promise<T> {
	const result = captureTasks.then(task);
	captureTasks = result.then(
		() => undefined,
		() => undefined,
	);
	return result;
}

function editorKey(tabId: number): string {
	return `editorTab:${tabId}`;
}

async function getCaptureState(tabId: number | undefined): Promise<CaptureState> {
	if (typeof tabId !== "number") {
		return { enabled: false, active: false };
	}
	const key = editorKey(tabId);
	const state = await chrome.storage.session.get([key, CAPTURE_TAB_KEY]);
	return { enabled: state[key] === true, active: state[CAPTURE_TAB_KEY] === tabId };
}

async function startCapture(tabId: number): Promise<void> {
	const currentTabId = await getCaptureTabId();
	// An existing stream can still have frames from before the player was isolated.
	if (typeof currentTabId === "number") {
		await stopCapture(currentTabId, currentTabId !== tabId);
	}
	await ensureOffscreenDocument();
	let streamId: string;
	try {
		streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
	} catch (error) {
		if (/not been invoked|activeTab/i.test(getErrorMessage(error, ""))) {
			throw new CaptureAuthorizationError(
				"Click RifGif in Chrome’s toolbar, then close settings to start your export.",
			);
		}
		throw error;
	}
	const response = await sendToOffscreen<OffscreenStartResponse>({
		target: "offscreen",
		type: "start-capture",
		streamId,
	});
	if (!response?.ok) {
		throw new Error(response?.message ?? "Chrome could not start tab capture.");
	}
	await chrome.storage.session.set({ [CAPTURE_TAB_KEY]: tabId });
}

async function captureIsLive(): Promise<boolean> {
	try {
		return (
			(await sendToOffscreen<{ active: boolean }>({ target: "offscreen", type: "get-capture-health" }))
				?.active === true
		);
	} catch {
		return false;
	}
}

async function handleCaptureEnded(tabId?: number): Promise<void> {
	const currentTabId = await getCaptureTabId();
	if (currentTabId === undefined || (tabId !== undefined && tabId !== currentTabId) || (await captureIsLive())) {
		return;
	}
	await stopCapture(currentTabId);
	await notifyTab(currentTabId, "Capture stopped. Export the clip again to resume.", "error");
}

async function closeEditor(tabId: number): Promise<void> {
	const { active, enabled } = await getCaptureState(tabId);
	if (!enabled && !active) {
		return;
	}
	await chrome.storage.session.remove(editorKey(tabId));
	if (active) {
		await stopCapture(tabId);
	} else {
		await updateAction(tabId);
		await notifyTab(tabId);
	}
}

async function stopCapture(tabId: number, notify = true): Promise<void> {
	try {
		await sendToOffscreen({ target: "offscreen", type: "stop-capture" });
	} catch {
		// The offscreen document may already be gone.
	}
	await chrome.storage.session.remove(CAPTURE_TAB_KEY);
	// Replacing a stream for the same tab is part of starting its next export.
	if (!notify) {
		return;
	}
	await updateAction(tabId);
	await notifyTab(tabId);
}

async function updateAction(tabId: number): Promise<void> {
	const { enabled } = await getCaptureState(tabId);
	try {
		await chrome.action.setBadgeText({ tabId, text: enabled ? "ON" : "" });
		await chrome.action.setBadgeBackgroundColor({ tabId, color: "#173327" });
		await chrome.action.setTitle({ tabId, title: "RifGif YouTube settings" });
	} catch {
		// The tab may have closed while capture was stopping.
	}
}

async function beginExport(request: ClipExportRequest, senderTabId?: number): Promise<BeginExportResult> {
	if (typeof senderTabId !== "number" || !(await getCaptureState(senderTabId)).enabled) {
		return { ok: false, message: "Enable RifGif using the icon in the YouTube player first." };
	}
	if (request.format !== "gif" && request.format !== "webp") {
		return { ok: false, message: "Refresh the YouTube tab to use the updated export formats." };
	}
	if (!request.download && !request.addToStudio) {
		return { ok: false, message: "Choose Download, Add to Studio, or both." };
	}
	if (!isValidClipDuration(request)) {
		return { ok: false, message: `Choose a clip up to ${MAX_CLIP_SECONDS} seconds long.` };
	}
	try {
		await startCapture(senderTabId);
		await notifyTab(senderTabId);
		const result = await sendToOffscreen<OffscreenStartResponse>({
			target: "offscreen",
			type: "begin-export",
			request,
		});
		if (!result?.ok) {
			return { ok: false, message: result?.message ?? "Capture is not ready." };
		}
		await chrome.action.setBadgeText({ tabId: senderTabId, text: EXPORT_FORMATS[request.format].label });
		return { ok: true };
	} catch (error) {
		if (error instanceof CaptureAuthorizationError) {
			return { ok: false, message: error.message, needsAuthorization: true };
		}
		return { ok: false, message: getErrorMessage(error, "Capture is not ready.") };
	}
}

async function finishExport(
	senderTabId?: number,
): Promise<{ ok: boolean; message?: string; sizeBytes?: number; partial?: boolean }> {
	const captureTabId = await getCaptureTabId();
	if (typeof senderTabId !== "number" || senderTabId !== captureTabId) {
		return { ok: false, message: "The YouTube tab changed during capture." };
	}

	try {
		const result = await sendToOffscreen<ExportResult>({ target: "offscreen", type: "finish-export" });
		if (!result?.ok || !result.request || !result.filename) {
			return { ok: false, message: result?.message ?? "Encoding failed." };
		}
		const { format } = result.request;
		const { label } = EXPORT_FORMATS[format];
		if (result.request.addToStudio && !result.dataBase64) {
			return { ok: false, message: `${label} data is unavailable for Studio import.` };
		}
		const byteLength = result.sizeBytes ?? (result.dataBase64 ? Math.floor((result.dataBase64.length * 3) / 4) : 0);
		if (outputTooLarge(format, byteLength)) {
			return { ok: false, message: outputSizeError(format) };
		}
		let downloaded = false;
		let studioAdded = false;
		const errors: string[] = [];
		if (result.request.download) {
			if (!result.downloadUrl) {
				errors.push(`The ${label} download could not be prepared.`);
			} else {
				try {
					const downloadId = await chrome.downloads.download({
						url: result.downloadUrl,
						filename: result.filename,
						conflictAction: "uniquify",
						saveAs: false,
					});
					await rememberDownloadUrl(downloadId, result.downloadUrl);
					downloaded = true;
				} catch {
					errors.push(`Chrome could not start the ${label} download.`);
				}
			}
		}
		if (result.request.addToStudio) {
			if (byteLength > MAX_STUDIO_RESOURCE_BYTES || !result.dataBase64) {
				errors.push(`This ${label} is too large to add to RifGif Studio. Try a smaller output size.`);
			} else {
				try {
					await addAnimationToStudio(result);
					studioAdded = true;
				} catch (error) {
					errors.push(getErrorMessage(error, `Could not add the ${label} to RifGif Studio.`));
				}
			}
		}
		if (errors.length) {
			return {
				ok: downloaded || studioAdded,
				message: `${describeDestinations(label, downloaded, studioAdded)} ${errors.join(" ")}`.trim(),
				sizeBytes: byteLength,
				partial: true,
			};
		}
		return {
			ok: true,
			message: `${describeDestinations(label, downloaded, studioAdded)}${outputSizeWarning(format, byteLength)}`,
			sizeBytes: byteLength,
		};
	} catch (error) {
		return { ok: false, message: getErrorMessage(error, "Export failed.") };
	} finally {
		if (typeof captureTabId === "number" && (await getCaptureTabId()) === captureTabId) {
			await chrome.action.setBadgeText({ tabId: captureTabId, text: "ON" });
		}
	}
}

async function cancelExport(): Promise<{ ok: boolean }> {
	try {
		await sendToOffscreen({ target: "offscreen", type: "cancel-export" });
	} catch {
		// Cancellation is best-effort when Chrome has closed the offscreen document.
	}
	const tabId = await getCaptureTabId();
	if (typeof tabId === "number") {
		await chrome.action.setBadgeText({ tabId, text: "ON" });
	}
	return { ok: true };
}

async function addAnimationToStudio(result: ExportResult): Promise<void> {
	const request = result.request;
	const dataBase64 = result.dataBase64;
	const filename = result.filename;
	if (!request || !dataBase64 || !filename) {
		throw new Error("Animation data is unavailable for Studio import.");
	}
	const { label, mimeType } = EXPORT_FORMATS[request.format];
	const settings = await readSettings();
	let studioUrl: URL;
	try {
		studioUrl = new URL(settings.studioUrl);
	} catch {
		throw new Error("Set a valid Studio address in the extension settings.");
	}
	const originPattern = `${studioUrl.origin}/*`;
	if (!(await chrome.permissions.contains({ origins: [originPattern] }))) {
		throw new Error("Open extension settings and allow access to your RifGif Studio address.");
	}
	const studioTabs = await chrome.tabs.query({ url: originPattern });
	const studioTab = studioTabs.find((tab) => {
		if (!tab.url) {
			return false;
		}
		try {
			return new URL(tab.url).pathname.startsWith(studioUrl.pathname.replace(/\/$/, ""));
		} catch {
			return false;
		}
	});
	if (typeof studioTab?.id !== "number") {
		throw new Error(`Open RifGif Studio in a tab before adding this ${label}.`);
	}
	await chrome.scripting.executeScript({ target: { tabId: studioTab.id }, files: ["studio-bridge.js"] });
	const resource: StudioAnimationResource = {
		dataBase64,
		filename,
		finalUrl: request.videoUrl,
		mimeType,
		sizeBytes: result.sizeBytes ?? Math.floor((dataBase64.length * 3) / 4),
		sourceUrl: request.videoUrl,
	};
	const response = await chrome.tabs.sendMessage(studioTab.id, {
		type: "import-animation",
		resource,
	} satisfies RuntimeMessage);
	if (!response?.ok) {
		throw new Error(
			typeof response?.message === "string" ? response.message : `RifGif Studio did not accept the ${label}.`,
		);
	}
}

async function ensureOffscreenDocument(): Promise<void> {
	const url = chrome.runtime.getURL(OFFSCREEN_PATH);
	const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [url] });
	if (contexts.length) {
		return;
	}
	await chrome.offscreen.createDocument({
		url: OFFSCREEN_PATH,
		reasons: ["USER_MEDIA", "BLOBS", "WORKERS"],
		justification: "Capture and encode the selected YouTube video frames locally.",
	});
}

async function sendToOffscreen<T = unknown>(message: RuntimeMessage): Promise<T> {
	return (await chrome.runtime.sendMessage(message)) as T;
}

async function getCaptureTabId(): Promise<number | undefined> {
	const state = await chrome.storage.session.get(CAPTURE_TAB_KEY);
	return typeof state[CAPTURE_TAB_KEY] === "number" ? (state[CAPTURE_TAB_KEY] as number) : undefined;
}

async function notifyTab(tabId: number, message?: string, tone?: CaptureState["tone"]): Promise<void> {
	const state = { type: "capture-state", ...(await getCaptureState(tabId)), message, tone } satisfies RuntimeMessage;
	try {
		await chrome.tabs.sendMessage(tabId, state);
	} catch {
		// The tab may have navigated or closed while its state was updating.
	}
}

async function rememberDownloadUrl(downloadId: number, url: string): Promise<void> {
	const state = await chrome.storage.session.get(DOWNLOAD_URL_KEY);
	const map = state[DOWNLOAD_URL_KEY] && typeof state[DOWNLOAD_URL_KEY] === "object" ? state[DOWNLOAD_URL_KEY] : {};
	await chrome.storage.session.set({ [DOWNLOAD_URL_KEY]: { ...map, [downloadId]: url } });
}

async function releaseDownloadUrl(downloadId: number): Promise<void> {
	const state = await chrome.storage.session.get(DOWNLOAD_URL_KEY);
	const urls = state[DOWNLOAD_URL_KEY] as Record<string, string> | undefined;
	const url = urls?.[downloadId];
	if (!url) {
		return;
	}
	const next = { ...urls };
	delete next[downloadId];
	await chrome.storage.session.set({ [DOWNLOAD_URL_KEY]: next });
	await sendToOffscreen({ target: "offscreen", type: "release-download-url", url }).catch(() => undefined);
}

function describeDestinations(label: string, downloaded: boolean, studioAdded: boolean): string {
	if (downloaded && studioAdded) {
		return `${label} downloaded and added to RifGif Studio.`;
	}
	if (downloaded) {
		return `${label} downloaded.`;
	}
	if (studioAdded) {
		return `${label} added to RifGif Studio.`;
	}
	return `${label} was not delivered.`;
}

function getErrorMessage(error: unknown, fallback: string): string {
	return error instanceof Error && error.message ? error.message : fallback;
}

function isRuntimeMessage(value: unknown): value is RuntimeMessage {
	return Boolean(value && typeof value === "object" && typeof (value as { type?: unknown }).type === "string");
}
