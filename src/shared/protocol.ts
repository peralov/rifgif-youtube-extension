export const MIN_CLIP_SECONDS = 0.2;
export const MAX_CLIP_SECONDS = 30;
const MIB = 1024 * 1024;

export const ASPECT_RATIO_PRESETS = {
	"16:9": 16 / 9,
	"4:3": 4 / 3,
	"1:1": 1,
	"9:16": 9 / 16,
} as const;

export type AspectRatio = "source" | "custom" | keyof typeof ASPECT_RATIO_PRESETS;
export type OutputSize = 320 | 480 | 640;
export type FrameRate = 8 | 12 | 15 | 20 | 25;

export const EXPORT_FORMATS = {
	gif: { label: "GIF", mimeType: "image/gif", maxMiB: 24, warnMiB: 10 },
	webp: { label: "WebP", mimeType: "image/webp", maxMiB: 24, warnMiB: 10 },
} as const;

export type ExportFormat = keyof typeof EXPORT_FORMATS;
export function isValidClipDuration(request: Pick<ClipExportRequest, "startTime" | "endTime">): boolean {
	const seconds = request.endTime - request.startTime;
	return (
		Number.isFinite(request.startTime) &&
		request.startTime >= 0 &&
		seconds > 0 &&
		seconds <= MAX_CLIP_SECONDS + 0.001
	);
}

export function outputTooLarge(format: ExportFormat, bytes: number): boolean {
	return bytes > EXPORT_FORMATS[format].maxMiB * MIB;
}

export function outputSizeError(format: ExportFormat): string {
	const { label, maxMiB } = EXPORT_FORMATS[format];
	return `This ${label} is over ${maxMiB} MiB. Try a shorter range or smaller output size.`;
}

export function outputSizeWarning(format: ExportFormat, bytes: number): string {
	const { label, warnMiB } = EXPORT_FORMATS[format];
	return bytes > warnMiB * MIB ? ` The ${label} is over ${warnMiB} MiB.` : "";
}

export interface ExtensionSettings {
	format: ExportFormat;
	aspectRatio: AspectRatio;
	frameRate: FrameRate;
	outputSize: OutputSize;
	downloadByDefault: boolean;
	studioUrl: string;
	addToStudioByDefault: boolean;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
	format: "gif",
	aspectRatio: "source",
	frameRate: 12,
	outputSize: 480,
	downloadByDefault: true,
	studioUrl: "https://rifgif.com/studio/",
	addToStudioByDefault: false,
};

export interface NormalizedRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface ClipExportRequest {
	format: ExportFormat;
	viewportAspectRatio: number;
	viewportCrop: NormalizedRect;
	aspectRatio: AspectRatio;
	frameRate: FrameRate;
	outputSize: OutputSize;
	startTime: number;
	endTime: number;
	videoWidth: number;
	videoHeight: number;
	videoTitle: string;
	videoUrl: string;
	download: boolean;
	addToStudio: boolean;
}

export interface PreparedClipExportRequest extends ClipExportRequest {
	studioAddress?: string;
}

export interface CaptureState {
	enabled: boolean;
	active: boolean;
	message?: string;
	tone?: "info" | "error" | "success";
}

export type BeginExportResult = { ok: true } | { ok: false; message: string; needsAuthorization?: true };

export const SETTINGS_POPUP_PORT = "rifgif-settings-popup";

export type RuntimeMessage =
	| { target?: "background"; type: "get-settings" }
	| { target?: "background"; type: "get-capture-state" }
	| { target?: "background"; type: "seek-video"; videoId: string; time: number }
	| { target?: "background"; type: "activate-editor"; tabId: number }
	| { target?: "background"; type: "begin-export"; request: ClipExportRequest }
	| { target?: "background"; type: "sample-frame"; mediaTime: number }
	| { target?: "background"; type: "finish-export" }
	| { target?: "background"; type: "cancel-export" }
	| { target: "background"; type: "capture-error" | "encoder-error"; message: string }
	| { target: "background"; type: "capture-ended" }
	| { target: "offscreen"; type: "get-capture-health" }
	| { target: "offscreen"; type: "start-capture"; streamId: string }
	| { target: "offscreen"; type: "stop-capture" }
	| { target: "offscreen"; type: "begin-export"; request: PreparedClipExportRequest }
	| { target: "offscreen"; type: "sample-frame"; mediaTime: number }
	| { target: "offscreen"; type: "finish-export" }
	| { target: "offscreen"; type: "cancel-export" }
	| { target: "offscreen"; type: "release-download-url"; url: string }
	| ({ type: "capture-state" } & CaptureState)
	| { type: "import-animation"; studioUrl: string; resource: StudioAnimationResource }
	| { type: "studio-import-result"; ok: boolean; message?: string };

export interface StudioAnimationResource {
	dataBase64: string;
	filename: string;
	finalUrl: string;
	mimeType: (typeof EXPORT_FORMATS)[ExportFormat]["mimeType"];
	sizeBytes: number;
	sourceUrl: string;
}

export function isYouTubeWatchUrl(value: string | undefined): boolean {
	return isYouTubeTabUrl(value) && new URL(value).pathname === "/watch";
}

export function isYouTubeTabUrl(value: string | undefined): value is string {
	if (!value) {
		return false;
	}
	try {
		const url = new URL(value);
		return url.origin === "https://www.youtube.com";
	} catch {
		return false;
	}
}

export function clamp(value: number, minimum: number, maximum: number): number {
	return Math.min(maximum, Math.max(minimum, value));
}
