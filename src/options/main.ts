import { createApp } from "vue";
import SettingsApp from "./SettingsApp.vue";
import "./options.css";
import { isYouTubeTabUrl, SETTINGS_POPUP_PORT, type RuntimeMessage } from "../shared/protocol";

if (new URLSearchParams(location.search).get("popup") === "1") {
	document.body.classList.add("settings-popup");
	void connectToYouTubeTab().catch(() => undefined);
}
createApp(SettingsApp).mount("#app");

async function connectToYouTubeTab(): Promise<void> {
	const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
	if (tab?.id === undefined || !isYouTubeTabUrl(tab.url)) {
		return;
	}
	const activated = (await chrome.runtime.sendMessage({
		type: "activate-editor",
		tabId: tab.id,
	} satisfies RuntimeMessage)) as { ok?: boolean } | undefined;
	if (!activated?.ok) {
		return;
	}
	const port = chrome.tabs.connect(tab.id, { name: SETTINGS_POPUP_PORT, frameId: 0 });
	port.onDisconnect.addListener(() => {
		// The YouTube tab may not have an available content script yet.
		void chrome.runtime.lastError;
	});
}
