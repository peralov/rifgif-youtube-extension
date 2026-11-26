import { MIN_CLIP_SECONDS, clamp } from "./protocol";

export interface ClipRange {
	start: number;
	end: number;
}

export function moveClip(range: ClipRange, startTime: number, duration: number, maxSeconds: number): ClipRange {
	const length = clamp(range.end - range.start, Math.min(duration, MIN_CLIP_SECONDS), Math.min(duration, maxSeconds));
	const start = clamp(startTime, 0, duration - length);
	return { start, end: Math.min(duration, start + length) };
}

export function setClipEnd(range: ClipRange, endTime: number, duration: number, maxSeconds: number): ClipRange {
	const minimum = Math.min(duration, MIN_CLIP_SECONDS);
	const end = clamp(endTime, minimum, duration);
	return { start: clamp(range.start, Math.max(0, end - maxSeconds), end - minimum), end };
}

export function setClipStart(range: ClipRange, startTime: number, duration: number, maxSeconds: number): ClipRange {
	const minimum = Math.min(duration, MIN_CLIP_SECONDS);
	const start = clamp(startTime, 0, duration - minimum);
	return { start, end: clamp(range.end, start + minimum, Math.min(duration, start + maxSeconds)) };
}
