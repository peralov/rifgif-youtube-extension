import { isYouTubeWatchUrl, type RuntimeMessage, type StudioAnimationResource } from "../shared/protocol";
import { matchesStudioPage, validateStudioUrl } from "../shared/studio-url";

interface StudioDelivery extends Omit<StudioAnimationResource, "sourceUrl" | "finalUrl"> {
	studioAddress: string | undefined;
	videoUrl: string;
}

export async function addAnimationToStudio({ studioAddress, videoUrl, ...animation }: StudioDelivery): Promise<void> {
	const studioUrl = studioAddress && validateStudioUrl(studioAddress);
	if (!studioUrl) {
		throw new Error("Set an HTTPS RifGif Studio address on rifgif.com in the extension settings.");
	}
	const sourceUrl = getVideoSourceUrl(videoUrl);
	const originPattern = `${studioUrl.origin}/*`;
	if (!(await chrome.permissions.contains({ origins: [originPattern] }))) {
		throw new Error("Open extension settings and allow access to your RifGif Studio address.");
	}
	const tabs = await chrome.tabs.query({ url: originPattern });
	const studioTab = tabs.find((tab) => typeof tab.id === "number" && matchesStudioPage(tab.url, studioUrl));
	if (typeof studioTab?.id !== "number") {
		throw new Error("Open RifGif Studio in a tab before adding this animation.");
	}
	const [injection] = await chrome.scripting.executeScript({
		target: { tabId: studioTab.id },
		files: ["studio-bridge.js"],
	});
	if (!injection?.documentId) {
		throw new Error("Could not connect to the RifGif Studio page.");
	}
	const response = await chrome.tabs.sendMessage(
		studioTab.id,
		{
			type: "import-animation",
			studioUrl: studioUrl.href,
			resource: { ...animation, sourceUrl, finalUrl: sourceUrl },
		} satisfies RuntimeMessage,
		{ documentId: injection.documentId },
	);
	if (!response?.ok) {
		throw new Error(
			typeof response?.message === "string" ? response.message : "RifGif Studio did not accept the animation.",
		);
	}
}

function getVideoSourceUrl(videoUrl: string): string {
	if (!isYouTubeWatchUrl(videoUrl)) {
		throw new Error("The source is not a YouTube watch page.");
	}
	const url = new URL(videoUrl);
	const videoId = url.searchParams.get("v");
	if (!videoId || !/^[\w-]+$/.test(videoId)) {
		throw new Error("The YouTube video ID is missing or invalid.");
	}
	return `${url.origin}/watch?v=${videoId}`;
}
