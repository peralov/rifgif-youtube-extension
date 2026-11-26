import { GifStreamEncoder } from "./gif-encoder";
import { WebpStreamEncoder } from "./webp-encoder";
import type { EncoderRequest, EncoderResponse } from "./encoder-messages";

const workerScope = self as unknown as {
	onmessage: ((event: MessageEvent<EncoderRequest>) => void) | null;
	postMessage(message: EncoderResponse, transfer?: Transferable[]): void;
};

let encoder: GifStreamEncoder | WebpStreamEncoder | undefined;
let pending = Promise.resolve();

workerScope.onmessage = ({ data: message }) => {
	pending = pending
		.then(() => handleMessage(message))
		.catch((error: unknown) => {
			encoder = undefined;
			workerScope.postMessage({
				type: "error",
				message: error instanceof Error ? error.message : "Encoding failed.",
			});
		});
};

async function handleMessage(message: EncoderRequest): Promise<void> {
	if (message.type === "start") {
		const Encoder = message.format === "webp" ? WebpStreamEncoder : GifStreamEncoder;
		encoder = new Encoder(message.width, message.height, message.startTime, message.endTime);
		workerScope.postMessage({ type: "ready" });
		return;
	}
	if (!encoder) {
		throw new Error("The animation encoder is not ready.");
	}
	if (message.type === "frame") {
		await encoder.addFrame(new Uint8ClampedArray(message.pixels), message.mediaTime);
		workerScope.postMessage({ type: "frame-accepted" });
		return;
	}
	const bytes = encoder.finish();
	encoder = undefined;
	const transferable = bytes.buffer as ArrayBuffer;
	workerScope.postMessage({ type: "finished", bytes: transferable }, [transferable]);
}
