import { viewportCropToStream } from "../shared/capture-geometry";
import { ASPECT_RATIO_PRESETS, type ClipExportRequest } from "../shared/protocol";

export interface FrameRenderer {
	context: OffscreenCanvasRenderingContext2D;
	render(video: HTMLVideoElement): ImageData;
}

export function createFrameRenderer(request: ClipExportRequest): FrameRenderer {
	const dimensions = getOutputDimensions(request);
	const canvas = new OffscreenCanvas(dimensions.width, dimensions.height);
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) {
		throw new Error("The browser could not create an output canvas.");
	}
	return {
		context,
		render(video) {
			const source = viewportCropToStream(request.viewportCrop, request.viewportAspectRatio, {
				x: 0,
				y: 0,
				width: video.videoWidth,
				height: video.videoHeight,
			});
			context.drawImage(
				video,
				source.x,
				source.y,
				source.width,
				source.height,
				0,
				0,
				canvas.width,
				canvas.height,
			);
			return context.getImageData(0, 0, canvas.width, canvas.height);
		},
	};
}

function getOutputDimensions(request: ClipExportRequest): { width: number; height: number } {
	let ratio: number;
	if (request.aspectRatio === "source") {
		ratio = Math.max(0.01, request.videoWidth / Math.max(1, request.videoHeight));
	} else if (request.aspectRatio === "custom") {
		ratio = (request.viewportCrop.width / request.viewportCrop.height) * request.viewportAspectRatio;
	} else {
		ratio = ASPECT_RATIO_PRESETS[request.aspectRatio];
	}
	return ratio >= 1
		? { width: request.outputSize, height: Math.max(1, Math.round(request.outputSize / ratio)) }
		: { width: Math.max(1, Math.round(request.outputSize * ratio)), height: request.outputSize };
}
