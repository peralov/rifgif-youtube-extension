export interface CaptureResponse {
	ok: boolean;
	message?: string;
}

export class CaptureSession {
	private stream: MediaStream | undefined;
	private events: AbortController | undefined;

	constructor(
		readonly video: HTMLVideoElement,
		private readonly onEnded: () => void,
	) {}

	async start(streamId: string): Promise<CaptureResponse> {
		await this.stop();
		try {
			const constraints = {
				audio: false,
				video: {
					mandatory: {
						chromeMediaSource: "tab",
						chromeMediaSourceId: streamId,
						maxFrameRate: 30,
					},
				},
			} as unknown as MediaStreamConstraints;
			this.stream = await navigator.mediaDevices.getUserMedia(constraints);
			this.events = new AbortController();
			for (const track of this.stream.getTracks()) {
				track.addEventListener("ended", this.onEnded, { signal: this.events.signal });
			}
			this.video.srcObject = this.stream;
			await this.video.play();
			return { ok: true };
		} catch (error) {
			await this.stop();
			return { ok: false, message: getErrorMessage(error, "Chrome could not open the local tab stream.") };
		}
	}

	async stop(): Promise<CaptureResponse> {
		this.events?.abort();
		this.events = undefined;
		for (const track of this.stream?.getTracks() ?? []) {
			track.stop();
		}
		this.stream = undefined;
		this.video.pause();
		this.video.srcObject = null;
		return { ok: true };
	}

	hasLiveStream(): boolean {
		return Boolean(
			this.stream?.getVideoTracks().length &&
			this.stream.getTracks().every((track) => track.readyState === "live"),
		);
	}
}

function getErrorMessage(error: unknown, fallback: string): string {
	return error instanceof Error && error.message ? error.message : fallback;
}
