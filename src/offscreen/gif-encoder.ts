import { clamp, outputSizeError, outputTooLarge } from "../shared/protocol";

const MAX_CODE_SIZE = 12;

export class GifStreamEncoder {
	private readonly chunks: Uint8Array[] = [];
	private readonly palette = create332Palette();
	private totalBytes = 0;
	private pendingFrame: Uint8Array | undefined;
	private pendingStart = 0;
	private readonly duration: number;
	private finished = false;

	constructor(
		private readonly width: number,
		private readonly height: number,
		private readonly startTime: number,
		endTime: number,
	) {
		if (
			!Number.isInteger(width) ||
			!Number.isInteger(height) ||
			width < 1 ||
			height < 1 ||
			width > 65_535 ||
			height > 65_535
		) {
			throw new Error("The GIF dimensions are invalid.");
		}
		if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime) {
			throw new Error("The GIF time range is invalid.");
		}
		this.duration = Math.max(1, Math.round((endTime - startTime) * 100));
		this.append(createHeader(width, height, this.palette));
	}

	addFrame(rgba: Uint8ClampedArray, mediaTime: number): void {
		if (this.finished) {
			throw new Error("The GIF encoder is already finished.");
		}
		if (rgba.length !== this.width * this.height * 4) {
			throw new Error("A captured frame has invalid dimensions.");
		}
		if (!Number.isFinite(mediaTime)) {
			throw new Error("A captured frame has an invalid timestamp.");
		}
		const nextStart = this.pendingFrame
			? clamp(Math.round((mediaTime - this.startTime) * 100), 0, this.duration)
			: 0;
		// GIF viewers can stretch delays below 20 ms. Hold the current frame across those gaps.
		if (this.pendingFrame && (nextStart - this.pendingStart < 2 || this.duration - nextStart < 2)) {
			return;
		}
		this.flushFrame(nextStart);
		const indexed = ditherTo332(rgba, this.width, this.height);
		const lzw = encodeLzw(indexed);
		this.pendingFrame = createFrameBlock(this.width, this.height, 0, lzw);
		this.pendingStart = nextStart;
	}

	finish(): Uint8Array {
		if (this.finished) {
			throw new Error("The GIF encoder is already finished.");
		}
		if (!this.pendingFrame) {
			throw new Error("No video frames were captured.");
		}
		this.finished = true;
		this.flushFrame(this.duration);
		this.append(new Uint8Array([0x3b]));
		const output = new Uint8Array(this.totalBytes);
		let offset = 0;
		for (const chunk of this.chunks) {
			output.set(chunk, offset);
			offset += chunk.length;
		}
		this.chunks.length = 0;
		return output;
	}

	private flushFrame(end: number): void {
		if (!this.pendingFrame) {
			return;
		}
		new DataView(this.pendingFrame.buffer, this.pendingFrame.byteOffset).setUint16(
			4,
			end - this.pendingStart,
			true,
		);
		this.append(this.pendingFrame);
		this.pendingFrame = undefined;
	}

	private append(chunk: Uint8Array): void {
		this.totalBytes += chunk.length;
		if (outputTooLarge("gif", this.totalBytes)) {
			throw new Error(outputSizeError("gif"));
		}
		this.chunks.push(chunk);
	}
}

function create332Palette(): Uint8Array {
	const palette = new Uint8Array(256 * 3);
	for (let index = 0; index < 256; index += 1) {
		const red = (index >> 5) & 0x07;
		const green = (index >> 2) & 0x07;
		const blue = index & 0x03;
		palette[index * 3] = Math.round((red * 255) / 7);
		palette[index * 3 + 1] = Math.round((green * 255) / 7);
		palette[index * 3 + 2] = Math.round((blue * 255) / 3);
	}
	return palette;
}

function createHeader(width: number, height: number, palette: Uint8Array): Uint8Array {
	const bytes = new Uint8Array(6 + 7 + palette.length + 19);
	const view = new DataView(bytes.buffer);
	bytes.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0); // GIF89a
	view.setUint16(6, width, true);
	view.setUint16(8, height, true);
	bytes[10] = 0xf7; // Global table, 8-bit color resolution, 256 entries.
	bytes[11] = 0;
	bytes[12] = 0;
	bytes.set(palette, 13);
	bytes.set(
		[
			0x21, 0xff, 0x0b, 0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, 0x03, 0x01, 0x00, 0x00,
			0x00,
		],
		13 + palette.length,
	);
	return bytes;
}

function createFrameBlock(width: number, height: number, delay: number, lzwData: Uint8Array): Uint8Array {
	const subBlockBytes = Math.ceil(lzwData.length / 255) + lzwData.length + 1;
	const output = new Uint8Array(19 + subBlockBytes);
	const view = new DataView(output.buffer);
	output.set([0x21, 0xf9, 0x04, 0x04], 0); // Graphic control extension, disposal method 1.
	view.setUint16(4, delay, true);
	output[6] = 0;
	output[7] = 0;
	output[8] = 0x2c;
	view.setUint16(9, 0, true);
	view.setUint16(11, 0, true);
	view.setUint16(13, width, true);
	view.setUint16(15, height, true);
	output[17] = 0;
	output[18] = 8; // Minimum LZW code size.
	let outputOffset = 19;
	let inputOffset = 0;
	while (inputOffset < lzwData.length) {
		const size = Math.min(255, lzwData.length - inputOffset);
		output[outputOffset] = size;
		output.set(lzwData.subarray(inputOffset, inputOffset + size), outputOffset + 1);
		outputOffset += size + 1;
		inputOffset += size;
	}
	output[outputOffset] = 0;
	return output;
}

function ditherTo332(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
	const indexed = new Uint8Array(width * height);
	let currentErrors = new Float32Array((width + 2) * 3);
	let nextErrors = new Float32Array((width + 2) * 3);
	for (let y = 0; y < height; y += 1) {
		for (let x = 0; x < width; x += 1) {
			const pixelOffset = (y * width + x) * 4;
			const errorOffset = (x + 1) * 3;
			const red = clampByte(rgba[pixelOffset] + currentErrors[errorOffset]);
			const green = clampByte(rgba[pixelOffset + 1] + currentErrors[errorOffset + 1]);
			const blue = clampByte(rgba[pixelOffset + 2] + currentErrors[errorOffset + 2]);
			const redLevel = Math.round((red * 7) / 255);
			const greenLevel = Math.round((green * 7) / 255);
			const blueLevel = Math.round((blue * 3) / 255);
			const paletteIndex = (redLevel << 5) | (greenLevel << 2) | blueLevel;
			indexed[y * width + x] = paletteIndex;
			const redError = red - Math.round((redLevel * 255) / 7);
			const greenError = green - Math.round((greenLevel * 255) / 7);
			const blueError = blue - Math.round((blueLevel * 255) / 3);
			distributeError(currentErrors, nextErrors, errorOffset, redError, greenError, blueError);
		}
		[currentErrors, nextErrors] = [nextErrors, currentErrors];
		nextErrors.fill(0);
	}
	return indexed;
}

function distributeError(
	current: Float32Array,
	next: Float32Array,
	offset: number,
	red: number,
	green: number,
	blue: number,
): void {
	for (let channel = 0; channel < 3; channel += 1) {
		const error = channel === 0 ? red : channel === 1 ? green : blue;
		current[offset + 3 + channel] += (error * 7) / 16;
		next[offset - 3 + channel] += (error * 3) / 16;
		next[offset + channel] += (error * 5) / 16;
		next[offset + 3 + channel] += error / 16;
	}
}

function encodeLzw(indices: Uint8Array): Uint8Array {
	const clearCode = 256;
	const endCode = 257;
	const dictionary = new Map<number, number>();
	const writer = new GifBitWriter(Math.ceil(indices.length * 1.55) + 32);
	let nextCode = 258;
	let codeSize = 9;
	const writePrefix = (code: number): void => {
		writer.write(code, codeSize);
		// The decoder adds this dictionary entry after reading the current code.
		// The wider code size first applies to the following code.
		if (nextCode === 1 << codeSize && codeSize < MAX_CODE_SIZE) {
			codeSize += 1;
		}
	};
	writer.write(clearCode, codeSize);
	if (!indices.length) {
		writer.write(endCode, codeSize);
		return writer.finish();
	}
	let prefix = indices[0];
	for (let index = 1; index < indices.length; index += 1) {
		const symbol = indices[index];
		const key = (prefix << 8) | symbol;
		const found = dictionary.get(key);
		if (found !== undefined) {
			prefix = found;
			continue;
		}
		writePrefix(prefix);
		if (nextCode < 1 << MAX_CODE_SIZE) {
			dictionary.set(key, nextCode);
			nextCode += 1;
		} else {
			writer.write(clearCode, codeSize);
			dictionary.clear();
			nextCode = 258;
			codeSize = 9;
		}
		prefix = symbol;
	}
	writePrefix(prefix);
	writer.write(endCode, codeSize);
	return writer.finish();
}

class GifBitWriter {
	private readonly buffer: Uint8Array;
	private bitOffset = 0;

	constructor(capacity: number) {
		this.buffer = new Uint8Array(capacity);
	}

	write(code: number, width: number): void {
		for (let bit = 0; bit < width; bit += 1) {
			if ((code & (1 << bit)) !== 0) {
				const byteOffset = this.bitOffset >> 3;
				this.buffer[byteOffset] |= 1 << (this.bitOffset & 7);
			}
			this.bitOffset += 1;
		}
	}

	finish(): Uint8Array {
		return this.buffer.slice(0, Math.ceil(this.bitOffset / 8));
	}
}

function clampByte(value: number): number {
	return Math.max(0, Math.min(255, value));
}
