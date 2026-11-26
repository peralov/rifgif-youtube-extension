import vue from "@vitejs/plugin-vue";
import { resolve } from "node:path";
import { defineConfig } from "vite";

const root = resolve(import.meta.dirname, ".");

export default defineConfig({
	root,
	plugins: [vue()],
	build: {
		outDir: resolve(root, "dist"),
		emptyOutDir: false,
		minify: true,
		rollupOptions: {
			input: resolve(root, "src/content/main.ts"),
			output: {
				format: "iife",
				name: "RifGifYouTubeVueContent",
				entryFileNames: "content.js",
				assetFileNames: "assets/[name][extname]",
			},
		},
	},
});
