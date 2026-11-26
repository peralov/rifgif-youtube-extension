import { computed, reactive, ref } from "vue";
import { DEFAULT_SETTINGS, type ExtensionSettings } from "../shared/protocol";
import { normalizeSettings } from "../shared/settings";

export function useSettings() {
	const settings = reactive<ExtensionSettings>({ ...DEFAULT_SETTINGS });
	const ready = ref(false);
	const saving = ref(false);
	const error = ref("");
	const studioAddressVisible = computed(() => settings.addToStudioByDefault);
	let revision = 0;
	let saves = Promise.resolve();

	async function load(): Promise<void> {
		try {
			const result = await chrome.storage.local.get("settings");
			Object.assign(settings, normalizeSettings(result.settings));
		} catch {
			error.value = "Settings could not load. Reopen this popup to try again.";
		} finally {
			ready.value = true;
		}
	}

	function update<K extends keyof ExtensionSettings>(key: K, value: ExtensionSettings[K]): void {
		settings[key] = value;
		void save(
			(key === "addToStudioByDefault" && value === true) ||
				(key === "studioUrl" && settings.addToStudioByDefault),
		);
	}

	async function save(requestStudioAccess: boolean): Promise<void> {
		const currentRevision = ++revision;
		const next = normalizeSettings(settings);
		const studioUrl = validateStudioUrl(next.studioUrl);
		if (!studioUrl && next.addToStudioByDefault) {
			error.value = "Enter a Studio address beginning with http:// or https://.";
			return;
		}
		next.studioUrl = studioUrl?.href ?? DEFAULT_SETTINGS.studioUrl;
		const permission =
			requestStudioAccess && next.addToStudioByDefault
				? chrome.permissions.request({ origins: [`${new URL(next.studioUrl).origin}/*`] }).catch(() => false)
				: Promise.resolve(true);
		saving.value = true;
		saves = saves
			.catch(() => undefined)
			.then(async () => {
				const granted = await permission;
				if (currentRevision !== revision) {
					return;
				}
				if (!granted) {
					next.addToStudioByDefault = false;
				}
				await chrome.storage.local.set({ settings: next satisfies ExtensionSettings });
				if (currentRevision !== revision) {
					return;
				}
				Object.assign(settings, next);
				error.value = granted ? "" : "Studio access was declined. Your other settings were saved.";
			});
		try {
			await saves;
		} catch {
			if (currentRevision === revision) {
				error.value = "Settings could not save. Change the setting again to retry.";
			}
		} finally {
			if (currentRevision === revision) {
				saving.value = false;
			}
		}
	}

	return { settings, ready, saving, error, studioAddressVisible, load, update };
}

function validateStudioUrl(value: string): URL | undefined {
	try {
		const url = new URL(value);
		if (url.protocol !== "https:" && url.protocol !== "http:") {
			return;
		}
		url.hash = "";
		return url;
	} catch {
		return undefined;
	}
}
