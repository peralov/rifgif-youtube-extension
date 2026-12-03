import vue from "@vitejs/plugin-vue";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";

const root = resolve(import.meta.dirname, ".");
const output = resolve(root, "dist");
const version = (JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as { version: string }).version;
const icons = {
	16: "icons/rifgif-16.png",
	32: "icons/rifgif-32.png",
	48: "icons/rifgif-48.png",
	128: "icons/rifgif-128.png",
};

export default defineConfig({
	root,
	build: {
		outDir: output,
		emptyOutDir: true,
		minify: true,
		rollupOptions: {
			input: {
				background: resolve(root, "src/background/main.ts"),
				offscreen: resolve(root, "offscreen.html"),
				options: resolve(root, "options.html"),
			},
			output: {
				entryFileNames: "[name].js",
				chunkFileNames: "chunks/[name]-[hash].js",
				assetFileNames: "assets/[name][extname]",
			},
		},
	},
	plugins: [
		vue(),
		{
			name: "youtube-gif-extension-manifest",
			generateBundle() {
				for (const [fileName, sourcePath] of [
					["LICENSE", "LICENSE"],
					["licenses/vue.txt", "node_modules/vue/LICENSE"],
				]) {
					this.emitFile({ type: "asset", fileName, source: readFileSync(resolve(root, sourcePath), "utf8") });
				}
				this.emitFile({
					type: "asset",
					fileName: "manifest.json",
					source: JSON.stringify(
						{
							manifest_version: 3,
							name: "RifGif Youtube",
							version,
							description: "Create GIFs and animated WebP clips from YouTube. Download locally or send to RifGif Studio.",
							minimum_chrome_version: "116",
							permissions: ["activeTab", "downloads", "offscreen", "scripting", "storage", "tabCapture"],
							host_permissions: ["https://www.youtube.com/*"],
							optional_host_permissions: ["http://*/*", "https://*/*"],
							background: { service_worker: "background.js", type: "module" },
							icons,
							action: {
								default_title: "RifGif YouTube settings",
								default_popup: "options.html?popup=1",
								default_icon: { 16: icons[16], 32: icons[32] },
							},
							options_page: "options.html",
							content_scripts: [
								{ matches: ["https://www.youtube.com/*"], js: ["content.js"], run_at: "document_idle" },
							],
						},
						null,
						2,
					),
				});
			},
		},
	],
});
