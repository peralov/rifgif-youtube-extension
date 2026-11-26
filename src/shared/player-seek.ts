export function seekYouTubePlayer(videoId: string, time: number): { ok: boolean; message?: string } {
	// Chrome executes this function in the page's main world so the player API is available.
	const player = document.getElementById("movie_player") as
		| (HTMLElement & {
				seekTo?: (seconds: number, allowSeekAhead: boolean) => void;
				pauseVideo?: () => void;
		  })
		| null;
	const video = player?.querySelector<HTMLVideoElement>("video.html5-main-video, video");
	const url = new URL(location.href);
	if (
		url.origin !== "https://www.youtube.com" ||
		url.pathname !== "/watch" ||
		url.searchParams.get("v") !== videoId ||
		!video ||
		player?.matches(".ad-showing, .ad-interrupting")
	) {
		return { ok: false, message: "The video changed. Wait for it to load, then try the jump again." };
	}
	if (!Number.isFinite(time) || time < 0 || !Number.isFinite(video.duration) || time > video.duration) {
		return { ok: false, message: "The selected time is outside this video." };
	}
	if (typeof player?.seekTo !== "function") {
		return { ok: false, message: "YouTube's seek controls are not ready. Refresh the page and try again." };
	}
	if (video.paused) {
		player.pauseVideo?.();
	}
	player.seekTo(time, true);
	return { ok: true };
}
