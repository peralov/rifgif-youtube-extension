# RifGif YouTube

A standalone Chrome extension for exporting short YouTube clips as GIF or animated WebP. Capture, encoding, and delivery run locally in the browser. This package builds independently of RifGif Studio.

## Screenshots

### YouTube player controls

![RifGif controls in the YouTube player with A and B clip markers, a loop button, and an export button](docs/screenshots/youtube-player.png)

## Build and install

From this folder, install its declared dependencies and build the unpacked extension:

```sh
npm ci
npm run typecheck
npm run build
```

In desktop Chrome 116 or newer, open `chrome://extensions`, turn on **Developer mode**, select **Load unpacked**, and choose this folder's `dist/` directory. If you have another RifGif YouTube build installed, enable only one at a time. After rebuilding, reload the extension and refresh open YouTube tabs, then click RifGif in the toolbar on each tab where you want to enable the controls.

## Use

1. Open a regular `youtube.com/watch` video and click RifGif in the Chrome toolbar to open settings and activate editing controls for that tab.
2. Scrub the video, use the frame arrows for precise positioning, then click **A** and **B** to set the clip range. Click a timestamp to seek to its endpoint, drag a marker to adjust it, or drag between markers to move the range. Use **Loop** to preview it. The RifGif logo in the player bar collapses or expands the controls.
3. Choose a format, crop, size, and destinations in the settings popup. Settings save automatically. Select **Download**, **Add to Studio**, or both. Studio delivery is limited to an HTTPS address on `rifgif.com`; grant access and keep RifGif Studio open with a Project.
4. Click **Export** and keep the video visible during capture. Press Escape to cancel an active capture. The extension temporarily isolates the video from player controls and captions, then restores the player and its previous position and playback state.

## Privacy

The extension processes video frames locally and saves preferences in Chrome's local extension storage. Downloads stay on your device. There is no telemetry. If you enable **Add to Studio** and grant access to an address on `rifgif.com`, the extension passes the animation, filename, and YouTube video URL (video ID only) to that Studio page. Scripts on the destination page can read the import message.

## Supported settings

- Clip length: 0.2 to 30 seconds.
- Formats: GIF and animated WebP.
- Output edge: 320, 480, or 640 pixels.
- Aspect ratios: source, 16:9, 4:3, 1:1, 9:16, or custom crop.
- Frame rates: 8, 12, 15, 20, or 25 fps.
- Maximum output size: 24 MiB.

The default is GIF at 480 px and 12 fps, using the source aspect ratio and local download. Captured GIF and WebP files contain video frames only.

## Source layout

The package is organized by Chrome execution context. The player toolbar, range markers, and crop overlay are Vue views mounted into Shadow DOM. The settings popup is a separate Vue app backed by `chrome.storage.local`.

| Area              | Responsibility                                                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------------------------------- |
| `src/content/`    | Mount controls on the active YouTube player, select and preview a clip, manage capture, and restore player state. |
| `src/options/`    | Edit saved export and destination settings and request optional access to the RifGif Studio origin.                |
| `src/background/` | Coordinate tab capture and the offscreen document, trigger downloads, and forward files to Studio.                |
| `src/offscreen/`  | Receive the tab's video stream, crop and sample frames, and encode the clip in a worker.                          |
| `src/shared/`     | Settings, clip bounds, geometry, and message contracts.                                                           |

The build emits the YouTube content script and Studio bridge as separate, standalone scripts so Chrome can inject each directly. For browser verification, check A/B selection and crop on a regular YouTube video, both file formats, destination permissions, cancellation, and player restoration. The Studio handoff stores accepted files in the selected Project folder or the Library root.

## License

RifGif YouTube is licensed under [GPL-3.0-only](LICENSE). The build includes the project license and the MIT notice for the bundled Vue runtime.

## Project guides

- [Technical documentation](DOCUMENTATION.md) for the capture pipeline, build output, and Studio integration.
- [Contributing](CONTRIBUTING.md) for setup, browser checks, and pull requests.
- [Versioning and releases](VERSIONING.md) for release scope, package versions, and publication.
