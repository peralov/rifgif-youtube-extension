import { rectFitsInside } from "../shared/capture-geometry";
import {
	EXPORT_FORMATS,
	isValidClipDuration,
	MAX_CLIP_SECONDS,
	outputSizeError,
	outputTooLarge,
	type PreparedClipExportRequest,
	type ExportFormat,
	type RuntimeMessage,
} from "../shared/protocol";
import type { EncoderRequest, EncoderResponse, EncoderStart } from "./encoder-messages";
import { createFrameRenderer, type FrameRenderer } from "./frame-renderer";
import type { CaptureResponse } from "./capture";

export interface ExportResponse extends CaptureResponse {
	dataBase64?: string;
	downloadUrl?: string;
	filename?: string;
	sizeBytes?: number;
	request?: PreparedClipExportRequest;
}

export class ExportSession {
	private request: PreparedClipExportRequest | undefined;
	private worker: Worker | undefined;
	private renderer: FrameRenderer | undefined;
	private rejectFinish: ((error: Error) => void) | undefined;
	private framesInFlight = 0;
	private encodedFrameCount = 0;
	private lastError: string | undefined;
	private readonly downloadUrls = new Set<string>();

	async begin(request: PreparedClipExportRequest, video: HTMLVideoElement): Promise<CaptureResponse> {
		if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
			return { ok: false, message: "Local capture is not ready. Try exporting again." };
		}
		if (!isValidClipDuration(request)) {
			return { ok: false, message: `Choose a clip up to ${MAX_CLIP_SECONDS} seconds long.` };
		}
		if (
			!request.viewportCrop ||
			!Number.isFinite(request.viewportAspectRatio) ||
			request.viewportAspectRatio <= 0
		) {
			return { ok: false, message: "Refresh the YouTube tab to use the updated capture controls." };
		}
		if (
			request.outputSize < 1 ||
			request.frameRate < 1 ||
			!rectFitsInside(request.viewportCrop, { x: 0, y: 0, width: 1, height: 1 })
		) {
			return { ok: false, message: "The crop or output settings are invalid." };
		}
		if (this.request) {
			return { ok: false, message: "An export is already running." };
		}

		this.request = request;
		this.framesInFlight = 0;
		this.encodedFrameCount = 0;
		this.lastError = undefined;
		try {
			this.renderer = createFrameRenderer(request);
			const dimensions = this.renderer.context.canvas;
			this.worker = new Worker(new URL("./encoder.worker.ts", import.meta.url), { type: "module" });
			await this.waitForWorkerReady(this.worker, {
				type: "start",
				format: request.format,
				width: dimensions.width,
				height: dimensions.height,
				startTime: request.startTime,
				endTime: request.endTime,
			});
			if (this.request !== request) {
				throw new Error("Export cancelled.");
			}
			return { ok: true };
		} catch (error) {
			if (this.request === request) {
				this.cancel();
			}
			return { ok: false, message: getErrorMessage(error, "The encoder could not start.") };
		}
	}

	sampleFrame(mediaTime: number, video: HTMLVideoElement): void {
		const request = this.request;
		const worker = this.worker;
		if (
			!request ||
			!worker ||
			!this.renderer ||
			this.framesInFlight >= 2 ||
			!video.videoWidth ||
			!video.videoHeight
		) {
			return;
		}
		try {
			const image = this.renderer.render(video);
			worker.postMessage({ type: "frame", pixels: image.data.buffer, mediaTime } satisfies EncoderRequest, [
				image.data.buffer,
			]);
			this.framesInFlight += 1;
			this.encodedFrameCount += 1;
		} catch (error) {
			this.lastError = getErrorMessage(error, "Frame capture failed.");
			this.cancel(true);
			void chrome.runtime
				.sendMessage({
					target: "background",
					type: "capture-error",
					message: this.lastError,
				} satisfies RuntimeMessage)
				.catch(() => undefined);
		}
	}

	async finish(): Promise<ExportResponse> {
		if (!this.request) {
			const message = this.lastError ?? "There is no active export.";
			this.lastError = undefined;
			return { ok: false, message };
		}
		const worker = this.worker;
		const request = this.request;
		const { label } = EXPORT_FORMATS[request.format];
		try {
			if (!worker) {
				throw new Error("The animation encoder could not start.");
			}
			await this.waitForPendingFrames(worker);
			if (this.request !== request) {
				throw new Error(this.lastError ?? "Export cancelled.");
			}
			if (!this.encodedFrameCount) {
				throw new Error("No video frames were captured. Try playing the selected range again.");
			}
			const bytes = await this.finishWorker(worker);
			const blob = new Blob([bytes], { type: EXPORT_FORMATS[request.format].mimeType });
			const dataBase64 = request.addToStudio ? arrayBufferToBase64(bytes) : undefined;
			if (this.request !== request) {
				throw new Error(this.lastError ?? "Export cancelled.");
			}
			if (outputTooLarge(request.format, blob.size)) {
				throw new Error(outputSizeError(request.format));
			}
			const filename = createFilename(request.videoTitle, request.format);
			const downloadUrl = request.download ? URL.createObjectURL(blob) : undefined;
			if (downloadUrl) {
				this.downloadUrls.add(downloadUrl);
				setTimeout(() => this.releaseDownloadUrl(downloadUrl), 5 * 60_000);
			}
			return {
				ok: true,
				sizeBytes: blob.size,
				...(dataBase64 ? { dataBase64 } : {}),
				...(downloadUrl ? { downloadUrl } : {}),
				filename,
				request,
			};
		} catch (error) {
			return { ok: false, message: getErrorMessage(error, `${label} encoding failed.`) };
		} finally {
			if (this.request === request) {
				this.cancel();
			}
		}
	}

	cancel(preserveError = false): void {
		this.rejectFinish?.(new Error("Export cancelled."));
		this.rejectFinish = undefined;
		this.worker?.terminate();
		this.worker = undefined;
		this.request = undefined;
		this.framesInFlight = 0;
		this.encodedFrameCount = 0;
		this.renderer = undefined;
		if (!preserveError) {
			this.lastError = undefined;
		}
	}

	releaseDownloadUrl(url: string): void {
		if (this.downloadUrls.delete(url)) {
			URL.revokeObjectURL(url);
		}
	}

	private async waitForWorkerReady(worker: Worker, settings: EncoderStart): Promise<void> {
		await new Promise<void>((resolve, reject) => {
			const timeout = setTimeout(() => reject(new Error("The encoder took too long to start.")), 5_000);
			worker.onmessage = (event: MessageEvent<EncoderResponse>) => {
				if (event.data.type === "ready") {
					clearTimeout(timeout);
					worker.onmessage = this.receiveWorkerResponse;
					worker.onerror = (error) => this.reportEncoderError(error.message || "Encoding failed.");
					resolve();
				} else if (event.data.type === "error") {
					clearTimeout(timeout);
					reject(new Error(event.data.message));
				}
			};
			worker.onerror = (event) => {
				clearTimeout(timeout);
				reject(new Error(event.message || "The encoder failed to start."));
			};
			worker.postMessage(settings);
		});
	}

	private receiveWorkerResponse = (event: MessageEvent<EncoderResponse>): void => {
		if (event.data.type === "frame-accepted") {
			this.framesInFlight = Math.max(0, this.framesInFlight - 1);
			return;
		}
		if (event.data.type === "error") {
			this.reportEncoderError(event.data.message);
		}
	};

	private reportEncoderError(message: string): void {
		this.lastError = message;
		this.cancel(true);
		void chrome.runtime
			.sendMessage({ target: "background", type: "encoder-error", message } satisfies RuntimeMessage)
			.catch(() => undefined);
	}

	private async waitForPendingFrames(worker: Worker): Promise<void> {
		const startedAt = performance.now();
		while (this.worker === worker && this.framesInFlight > 0) {
			if (performance.now() - startedAt > 2_000) {
				throw new Error("Timed out waiting for the encoder to process the last frame.");
			}
			await new Promise((resolve) => setTimeout(resolve, 25));
		}
	}

	private async finishWorker(worker: Worker): Promise<ArrayBuffer> {
		return await new Promise<ArrayBuffer>((resolve, reject) => {
			const timeout = setTimeout(() => settleFailure(new Error("Encoding timed out.")), 30_000);
			const settleFailure = (error: Error): void => {
				clearTimeout(timeout);
				this.rejectFinish = undefined;
				reject(error);
			};
			this.rejectFinish = settleFailure;
			worker.onmessage = (event: MessageEvent<EncoderResponse>) => {
				if (event.data.type === "finished") {
					clearTimeout(timeout);
					this.rejectFinish = undefined;
					resolve(event.data.bytes);
				} else if (event.data.type === "error") {
					settleFailure(new Error(event.data.message));
				}
			};
			worker.onerror = (event) => settleFailure(new Error(event.message || "Encoding failed."));
			worker.postMessage({ type: "finish" } satisfies EncoderRequest);
		});
	}
}

function createFilename(title: string, format: ExportFormat): string {
	const safeTitle = title
		.normalize("NFKD")
		.replace(/[\\/:*?"<>|\p{Cc}]/gu, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 80);
	return `${safeTitle || "youtube-clip"}.${format}`;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
	const bytes = new Uint8Array(buffer);
	const chunkSize = 3 * 32_768;
	const encoded: string[] = [];
	for (let offset = 0; offset < bytes.length; offset += chunkSize) {
		const end = Math.min(bytes.length, offset + chunkSize);
		let binary = "";
		for (let index = offset; index < end; index += 1) {
			binary += String.fromCharCode(bytes[index]);
		}
		encoded.push(btoa(binary));
	}
	return encoded.join("");
}

function getErrorMessage(error: unknown, fallback: string): string {
	return error instanceof Error && error.message ? error.message : fallback;
}
