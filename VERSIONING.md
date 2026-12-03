# Versioning and releases

RifGif YouTube is versioned independently of RifGif Studio. `package.json` is the source of truth for the version that Vite writes to `dist/manifest.json`. Keep the root version in `package-lock.json`, the Git tag (`v0.1.0`), and the ZIP filename (`rifgif-youtube-0.1.0.zip`) aligned with the release version.

## Planned releases

| Version | Scope |
| --- | --- |
| `0.1.0` | First public release. Include clip selection, loop preview, crop, GIF and animated WebP export, local downloads, and optional Studio import. Release on GitHub first, then submit the same ZIP to the Chrome Web Store. |
| `0.1.1` | First patch if needed. Prioritize reproducible capture, export, and Studio delivery issues found during review or reported after launch. |
| `0.2.0` | First feature update. Use early feedback to choose scope, such as clearer export errors or crop presets. |
| `1.0.0` | Stable release after the capture, export, Studio import, and extension update workflows have held up in public use. |

Use patch versions for fixes and minor versions for features. Before `1.0.0`, call out any changes to supported Chrome versions, saved settings, permissions, or Studio compatibility in the release notes. After `1.0.0`, use major versions for breaking changes. Changes to repository-only documentation can ship without a version bump.

## Release checklist

1. Review changes since the previous tag. Draft release notes covering features, fixes, compatibility changes, and known issues. Update `package.json` and `package-lock.json` together when the release needs a new version.
2. Run `npm ci`, `npm run typecheck`, and `npm run build`. Check that `dist/manifest.json` has the intended version. Run the browser checks in [CONTRIBUTING.md](CONTRIBUTING.md). For updates, also load the new build over the previous build and verify that settings still work.
3. Package the verified `dist/` contents. For `0.1.0`, run the following from the repository root with a fresh archive path:

   ```sh
   (cd dist && zip -r ../rifgif-youtube-0.1.0.zip .)
   unzip -l rifgif-youtube-0.1.0.zip
   ```

   Verify that `manifest.json` sits at the archive root and that the ZIP includes the project license and Vue notice. Chrome documents its [package requirements](https://developer.chrome.com/docs/webstore/prepare/).
4. Tag the verified source commit and create the matching GitHub release. Attach the ZIP and include installation steps and the Chrome 116+ requirement.
5. Submit the same ZIP in the Chrome Developer Dashboard. For the initial listing, prepare screenshots, permission explanations, and privacy disclosures that cover local encoding and optional Studio delivery. Add the install link to the README and GitHub release once the listing is live. Follow the [Chrome Web Store publishing guide](https://developer.chrome.com/docs/webstore/publish/).

If review requires a packaged change, use a higher version and publish matching source and release notes. Listing-only edits can be made in the dashboard. If a shipped build must be reverted, package the last good code with a higher patch version. See the [Chrome Web Store update guide](https://developer.chrome.com/docs/webstore/update/).
