import { computed, reactive, ref } from "vue";
import { DEFAULT_SETTINGS, type ExtensionSettings } from "../shared/protocol";
import { normalizeSettings } from "../shared/settings";
import { validateStudioUrl } from "../shared/studio-url";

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
			const saved = normalizeSettings(result.settings);
			if (!validateStudioUrl(saved.studioUrl)) {
				saved.studioUrl = DEFAULT_SETTINGS.studioUrl;
				if (saved.addToStudioByDefault) {
					saved.addToStudioByDefault = false;
					error.value = "Studio delivery is now limited to rifgif.com. Enable it again to grant RifGif access.";
				}
				void chrome.storage.local.set({ settings: saved }).catch(() => undefined);
			}
			Object.assign(settings, saved);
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
		if (!studioUrl) {
			error.value = "Use an HTTPS Studio address on rifgif.com.";
			return;
		}
		next.studioUrl = studioUrl.href;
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
