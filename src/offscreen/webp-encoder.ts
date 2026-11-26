import { clamp, outputSizeError, outputTooLarge } from "../shared/protocol";

export class WebpStreamEncoder {
	private readonly canvas: OffscreenCanvas;
	private readonly context: OffscreenCanvasRenderingContext2D;
	private readonly frames: { chunk: Uint8Array; start: number }[] = [];
	private readonly duration: number;
	private previousPixels: Uint8ClampedArray | undefined;
	private size = 44;
	private finished = false;

	constructor(
		private readonly width: number,
		private readonly height: number,
		private readonly startTime: number,
		endTime: number,
	) {
		this.duration = Math.max(1, Math.round((endTime - startTime) * 1000));
		this.canvas = new OffscreenCanvas(width, height);
		const context = this.canvas.getContext("2d");
		if (!context) {
			throw new Error("Chrome could not create a WebP canvas.");
		}
		this.context = context;
	}

	async addFrame(pixels: Uint8ClampedArray, mediaTime: number): Promise<void> {
		if (this.finished) {
			throw new Error("The WebP encoder is already finished.");
		}
		if (pixels.length !== this.width * this.height * 4 || !Number.isFinite(mediaTime)) {
			throw new Error("A captured WebP frame is invalid.");
		}
		const previous = this.frames.at(-1);
		const start = previous ? clamp(Math.round((mediaTime - this.startTime) * 1000), 0, this.duration) : 0;
		if (
			previous &&
			(start <= previous.start || start >= this.duration || samePixels(this.previousPixels!, pixels))
		) {
			return;
		}
		this.context.putImageData(new ImageData(new Uint8ClampedArray(pixels), this.width, this.height), 0, 0);
		const image = await this.canvas.convertToBlob({ type: "image/webp", quality: 0.82 });
		if (image.type !== "image/webp") {
			throw new Error("Chrome could not encode WebP.");
		}
		const payload = imageChunks(new Uint8Array(await image.arrayBuffer()));
		const chunk = new Uint8Array(24 + payload.length);
		chunk.set(new TextEncoder().encode("ANMF"));
		new DataView(chunk.buffer).setUint32(4, chunk.length - 8, true);
		uint24(chunk, 14, this.width - 1);
		uint24(chunk, 17, this.height - 1);
		chunk[23] = 2;
		chunk.set(payload, 24);
		this.size += chunk.length;
		if (outputTooLarge("webp", this.size)) {
			throw new Error(outputSizeError("webp"));
		}
		this.frames.push({ chunk, start });
		this.previousPixels = pixels;
	}

	finish(): Uint8Array {
		if (this.finished) {
			throw new Error("The WebP encoder is already finished.");
		}
		if (!this.frames.length) {
			throw new Error("No WebP frames were captured.");
		}
		this.finished = true;
		const bytes = new Uint8Array(this.size);
		const view = new DataView(bytes.buffer);
		bytes.set(new TextEncoder().encode("RIFF"), 0);
		view.setUint32(4, bytes.length - 8, true);
		bytes.set(new TextEncoder().encode("WEBPVP8X"), 8);
		view.setUint32(16, 10, true);
		bytes[20] = 2;
		uint24(bytes, 24, this.width - 1);
		uint24(bytes, 27, this.height - 1);
		bytes.set(new TextEncoder().encode("ANIM"), 30);
		view.setUint32(34, 6, true);
		let offset = 44;
		for (let index = 0; index < this.frames.length; index++) {
			const frame = this.frames[index];
			uint24(frame.chunk, 20, (this.frames[index + 1]?.start ?? this.duration) - frame.start);
			bytes.set(frame.chunk, offset);
			offset += frame.chunk.length;
		}
		this.frames.length = 0;
		this.previousPixels = undefined;
		return bytes;
	}
}

function samePixels(previous: Uint8ClampedArray, current: Uint8ClampedArray): boolean {
	for (let index = 0; index < current.length; index++) {
		if (previous[index] !== current[index]) {
			return false;
		}
	}
	return true;
}

function imageChunks(bytes: Uint8Array): Uint8Array {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const chunks: Uint8Array[] = [];
	let length = 0;
	let hasImage = false;
	for (let offset = 12; offset + 8 <= bytes.length;) {
		const tag = String.fromCharCode(...bytes.subarray(offset, offset + 4));
		const size = view.getUint32(offset + 4, true);
		const end = offset + 8 + size + (size & 1);
		if (end > bytes.length) {
			throw new Error("Chrome produced an incomplete WebP frame.");
		}
		if (tag === "ALPH" || tag === "VP8 " || tag === "VP8L") {
			const chunk = bytes.subarray(offset, end);
			chunks.push(chunk);
			length += chunk.length;
			if (tag !== "ALPH") {
				hasImage = true;
			}
		}
		offset = end;
	}
	if (!hasImage) {
		throw new Error("Chrome did not produce a readable WebP frame.");
	}
	const output = new Uint8Array(length);
	let offset = 0;
	for (const chunk of chunks) {
		output.set(chunk, offset);
		offset += chunk.length;
	}
	return output;
}

function uint24(bytes: Uint8Array, offset: number, value: number): void {
	bytes[offset] = value & 255;
	bytes[offset + 1] = (value >> 8) & 255;
	bytes[offset + 2] = (value >> 16) & 255;
}
