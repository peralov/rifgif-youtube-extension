# Contributing to RifGif YouTube

## Local setup

Use desktop Chrome 116 or newer and a Node.js version supported by [Vite 8](https://v8.vite.dev/guide/). From the repository root, run:

```sh
npm ci
npm run typecheck
npm run build
```

Open `chrome://extensions`, turn on **Developer mode**, and use **Load unpacked** to select `dist/`. After rebuilding, reload the extension on that page and refresh any open YouTube tabs. An open RifGif Studio project is needed to exercise Studio import.

## Browser checks

On a regular YouTube watch page, verify the flows affected by your change:

- Open the toolbar, set and drag A/B markers, and preview the loop. Navigate to another video in the same tab and check that the controls work there.
- Change the crop and export settings. Download both a GIF and an animated WebP and check the resulting clips and filenames.
- Cancel an export with Escape. Confirm that you can export again and that the player's controls, position, and playback state recover after both completion and cancellation.
- Try **Add to Studio** with permission granted and denied. Confirm that a successful export appears in the open project. If the change affects delivery, also try both destinations together and check what the extension reports if one fails.

## Issues and pull requests

- For a bug report, include the extension version, Chrome version, operating system, reproduction steps, expected and actual behavior, and any relevant console errors. Remove personal data from logs and screenshots.
- Keep each commit focused on a single change. In the pull request, explain the user-visible behavior and list the commands and browser flows you verified. Add screenshots or a short clip for visual changes when they help show the result.
- Update the corresponding documentation when you change setup, behavior, permissions, or the Studio integration. See [DOCUMENTATION.md](DOCUMENTATION.md) for where each part of the extension lives.
- Leave version bumps to the release commit. See [VERSIONING.md](VERSIONING.md) for the release workflow.

Project contributions use the repository's [GPL-3.0-only license](LICENSE).
