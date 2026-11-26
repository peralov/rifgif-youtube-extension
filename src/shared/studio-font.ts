import monoFont from "@fontsource-variable/roboto-mono/files/roboto-mono-latin-wght-normal.woff2?inline";

export function installStudioFont(): void {
	// Register the bundled bytes so the font also works inside the YouTube shadow roots.
	const bytes = Uint8Array.from(atob(monoFont.slice(monoFont.indexOf(",") + 1)), (character) =>
		character.charCodeAt(0),
	);
	document.fonts.add(new FontFace("RifGif Roboto Mono", bytes, { weight: "100 700" }));
}
