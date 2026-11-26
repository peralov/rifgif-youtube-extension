import { ASPECT_RATIO_PRESETS, DEFAULT_SETTINGS, type ExtensionSettings } from "./protocol";

export async function readSettings(): Promise<ExtensionSettings> {
	const storage = globalThis.chrome?.storage?.local;
	if (!storage || typeof storage.get !== "function") {
		return normalizeSettings(undefined);
	}
	try {
		const { settings } = await storage.get("settings");
		return normalizeSettings(settings);
	} catch {
		// Keep the YouTube UI usable if Chrome's storage API is unavailable here.
		return normalizeSettings(undefined);
	}
}

export function normalizeSettings(value: unknown): ExtensionSettings {
	const candidate =
		value && typeof value === "object"
			? (value as Partial<Omit<ExtensionSettings, "format">> & { format?: unknown })
			: {};
	return {
		...DEFAULT_SETTINGS,
		format: candidate.format === "webp" ? "webp" : "gif",
		aspectRatio: isAspectRatio(candidate.aspectRatio) ? candidate.aspectRatio : DEFAULT_SETTINGS.aspectRatio,
		frameRate: isFrameRate(candidate.frameRate) ? candidate.frameRate : DEFAULT_SETTINGS.frameRate,
		outputSize: isOutputSize(candidate.outputSize) ? candidate.outputSize : DEFAULT_SETTINGS.outputSize,
		downloadByDefault:
			typeof candidate.downloadByDefault === "boolean"
				? candidate.downloadByDefault
				: DEFAULT_SETTINGS.downloadByDefault,
		addToStudioByDefault:
			typeof candidate.addToStudioByDefault === "boolean"
				? candidate.addToStudioByDefault
				: DEFAULT_SETTINGS.addToStudioByDefault,
		studioUrl: typeof candidate.studioUrl === "string" ? candidate.studioUrl : DEFAULT_SETTINGS.studioUrl,
	};
}

export function isAspectRatio(value: unknown): value is ExtensionSettings["aspectRatio"] {
	return (
		value === "source" ||
		value === "custom" ||
		(typeof value === "string" && Object.hasOwn(ASPECT_RATIO_PRESETS, value))
	);
}

export function isFrameRate(value: unknown): value is ExtensionSettings["frameRate"] {
	return value === 8 || value === 12 || value === 15 || value === 20 || value === 25;
}

export function isOutputSize(value: unknown): value is ExtensionSettings["outputSize"] {
	return value === 320 || value === 480 || value === 640;
}
