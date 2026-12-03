# Chrome Web Store listing draft

Prepared for the Chrome Web Store Developer Dashboard. The title and short summary below match the generated extension manifest.

## Product details — English

**Title**

RifGif Youtube

**Summary**

Create GIFs and animated WebP clips from YouTube. Download locally or send to RifGif Studio.

**Description**

Create a GIF or animated WebP clip from a short section of a YouTube video. Set the clip range, preview it on a loop, choose a crop and output settings, then download the finished file or send it to RifGif Studio.

With RifGif YouTube, you can:

- Mark the start and end of a clip, then loop the selection before exporting.
- Crop the image and choose an output size and frame rate.
- Create clips up to 30 seconds long in GIF or animated WebP format.
- Download the finished file to your device.
- Optionally send the animation to a RifGif Studio address you configure and approve.

Video frames are processed and the file is encoded locally in your browser. Your preferences are saved in Chrome. The extension does not use analytics or telemetry. When you choose Studio delivery, it sends the animation, filename, and YouTube video ID to the Studio page you configured.

RifGif YouTube is an independent project and is not affiliated with or endorsed by YouTube or Google.

**Category**

Recommended: **Art & Design**. The extension creates and exports image files. If the dashboard category descriptions presented to the publisher account differ, **Tools** is a reasonable alternative.

**Language**

English

## Graphic assets

**Store icon:** `public/icons/rifgif-128.png` (128 × 128 PNG)

**Screenshot:** `docs/store-assets/youtube-player-1280x800.png` (1280 × 800 PNG, converted to RGB)

**Small promo tile:** `docs/store-assets/small-promo-tile-440x280.png` (440 × 280 PNG)

**Promo video:** none prepared

**Marquee tile:** none prepared (optional)

## Additional fields

**Official URL:** `https://rifgif.com` after registering and verifying that domain in Google Search Console. The dashboard currently reports that no registered URL is available.

**Homepage URL:** `https://rifgif.com`

**Support URL:** `https://github.com/peralov/rifgif-youtube-extension/issues`

**Privacy policy URL:** `https://github.com/peralov/rifgif-youtube-extension/blob/main/PRIVACY.md`

**Mature content:** No

**Item support:** On

## Privacy practices tab — paste-ready text

**Single purpose description**

Capture a clip selected by the user from a YouTube video and export it as a GIF or animated WebP, with an optional handoff to RifGif Studio.

**Permission justifications**

| Permission | Justification |
| --- | --- |
| `activeTab` | Allows RifGif to capture the active YouTube tab after the user clicks the extension and starts an export. Access is tied to the user's action on the current tab. |
| `downloads` | Saves the GIF or animated WebP file to the user's device when they choose Download. |
| Host permissions | YouTube access is used to add clip controls to YouTube watch pages and capture the clip selected by the user. Optional access is requested only for the configured Studio website when the user enables Studio delivery, so RifGif can send the exported animation to that page. |
| `offscreen` | Opens an extension offscreen document to receive the captured video stream, process frames, and encode the GIF or animated WebP while the YouTube tab remains available. |
| `scripting` | Injects the seek helper into the active YouTube page for clip navigation and injects the Studio import bridge into the configured Studio tab when the user chooses Add to Studio. |
| `storage` | Stores the user's export preferences locally in Chrome and keeps temporary capture and download state needed to complete or clean up an export. |
| `tabCapture` | Captures the active YouTube tab after the user starts an export, so the selected video frames can be encoded locally into the requested file. Capture stops when the export ends or is cancelled. |

**Data use certification**

Select **Website content** because the extension captures video frames from a YouTube page. Select **Web history** because it reads the current YouTube video URL/ID to attach the source to an export. These are handled only when the user invokes capture/export; they are not logged or used to track browsing. The video frames are processed locally. When the user selects Add to Studio, the exported animation, filename, and video ID are sent to the Studio page at the address they configured.

If the above accurately describes the released build, certify all three statements: no sale or transfer beyond approved use cases; no use or transfer unrelated to the extension's single purpose; and no creditworthiness or lending use. The optional Studio transfer is used only to provide the user-requested import feature. Review these statements against [PRIVACY.md](../PRIVACY.md) before checking the certification boxes.

**Publisher contact email**

Enter the publisher's chosen contact address on the dashboard Settings page and complete Google's verification step. The email must be verified before publication.

## Privacy tab disclosures to review

The extension handles the selected YouTube video frames and source video ID only to provide the user-requested export. Frames are processed locally, and export preferences are saved in Chrome. The extension does not use analytics or telemetry. When the user chooses **Add to Studio**, it sends the animation, filename, and YouTube video ID to the configured Studio page, whose operator may process or store the import under that destination's own privacy practices.

Declare the data-use answers in the dashboard to match this behavior and the privacy policy. The extension requests YouTube access to add its clip controls and capture a user-selected clip. It requests optional access to the configured Studio origin only when the user enables delivery there. Browser permissions are listed in the generated `dist/manifest.json`.

## Submission checklist

- [ ] Register and verify `rifgif.com` in Google Search Console so it appears in the Official URL selector.
- [ ] Confirm the privacy policy URL is publicly accessible after the policy is published to the repository.
- [ ] Link the privacy policy from the product homepage, or make it available one click from the homepage, with the Limited Use statement included.
- [ ] Upload the icon, screenshot, and small promo tile above.
- [ ] Add at least one more current screenshot showing export settings and the destination choice; screenshots must show the real extension UI.
- [ ] Complete the Privacy tab disclosures and permission justifications in the dashboard.
- [ ] Complete the data use certification and verify the publisher contact email in Settings.
- [ ] Set visibility to Public when ready for release.
