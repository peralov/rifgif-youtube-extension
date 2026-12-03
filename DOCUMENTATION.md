# RifGif YouTube technical documentation

RifGif YouTube is a Chrome Manifest V3 extension for capturing short clips from regular YouTube watch pages. See the [README](README.md) for installation, controls, and supported settings.

## Extension contexts

| Context | Entry point | Responsibility |
| --- | --- | --- |
| YouTube content script | [`src/content/main.ts`](src/content/main.ts) | Mounts the Vue player toolbar, markers, and crop overlay in Shadow DOM. Manages clip selection, preview, capture preparation, and player restoration. |
| Settings popup and options page | [`src/options/main.ts`](src/options/main.ts) | Edits export preferences and destinations. Saves settings to `chrome.storage.local` and requests optional access to the configured Studio origin. |
| Background service worker | [`src/background/main.ts`](src/background/main.ts) | Coordinates tab capture and the offscreen document, tracks exports, and delivers completed files. |
| Offscreen document | [`src/offscreen/main.ts`](src/offscreen/main.ts) | Receives the captured video stream and samples and crops frames for encoding. |
| Encoder worker | [`src/offscreen/encoder.worker.ts`](src/offscreen/encoder.worker.ts) | Encodes frames as GIF or animated WebP. |
| Studio bridge | [`src/background/studio-bridge.ts`](src/background/studio-bridge.ts) | Forwards a completed animation to the configured Studio page and waits for its import result. |

Shared settings, clip and crop geometry, and typed messages live in [`src/shared/`](src/shared/). The [runtime message contract](src/shared/protocol.ts) connects the extension contexts.

## Capture and delivery

The content script prepares the selected clip for capture and temporarily hides player overlays. The service worker coordinates the captured tab stream with the offscreen document, which sends sampled video frames to the encoder worker. The extension reports export progress and restores the player when the export ends. The output contains video frames only.

Downloads use Chrome's downloads API. Studio delivery checks that optional host permission exists and locates a tab matching the configured Studio address. It injects the bridge into that document. The bridge posts `add-downloaded-resources` to the configured origin and waits for a matching `add-resources-result` response. The payload contains the animation, its filename and format, and a YouTube source URL reduced to the video ID. The Studio integration is optional for local exports.

## Build output

[`vite.config.ts`](vite.config.ts) builds the extension pages and service worker, generates `dist/manifest.json` from the package version, and includes the project license and Vue notice. [`vite.injected.config.ts`](vite.injected.config.ts) builds `content.js` and `studio-bridge.js` as standalone scripts that Chrome can inject directly. Each build starts by clearing `dist/` in the main Vite pass, then adds the injected scripts.

## Troubleshooting

- **Player controls are missing.** Confirm you are on a regular `youtube.com/watch` video, click the extension icon, and refresh the tab if you just reloaded the extension.
- **Export is interrupted.** Keep the video visible during capture. If the output exceeds the size limit, shorten the clip or lower its resolution or frame rate.
- **Studio import fails.** Check the configured address and host permission, then keep the matching Studio tab open with a project loaded. Use **Download** if you need a local file while checking the Studio connection.
