import type { ExportFormat } from "../shared/protocol";

export type EncoderStart = {
	type: "start";
	format: ExportFormat;
	width: number;
	height: number;
	startTime: number;
	endTime: number;
};

export type EncoderRequest =
	EncoderStart | { type: "frame"; pixels: ArrayBuffer; mediaTime: number } | { type: "finish" };

export type EncoderResponse =
	| { type: "ready" }
	| { type: "frame-accepted" }
	| { type: "finished"; bytes: ArrayBuffer }
	| { type: "error"; message: string };
