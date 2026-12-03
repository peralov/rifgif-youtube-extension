import vue from "@vitejs/plugin-vue";
import { resolve } from "node:path";
import { defineConfig } from "vite";

const root = resolve(import.meta.dirname, ".");

export default defineConfig(({ mode }) => {
	const studioBridge = mode === "studio-bridge";
	return {
		root,
		plugins: [vue()],
		build: {
			outDir: resolve(root, "dist"),
			emptyOutDir: false,
			minify: true,
			rollupOptions: {
				input: resolve(root, studioBridge ? "src/background/studio-bridge.ts" : "src/content/main.ts"),
				output: {
					format: "iife",
					name: studioBridge ? "RifGifStudioBridge" : "RifGifYouTubeContent",
					entryFileNames: studioBridge ? "studio-bridge.js" : "content.js",
					assetFileNames: "assets/[name][extname]",
				},
			},
		},
	};
});
