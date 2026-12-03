export function validateStudioUrl(value: string): URL | undefined {
	try {
		const url = new URL(value);
		if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) {
			return;
		}
		url.hash = "";
		return url;
	} catch {
		return undefined;
	}
}

export function matchesStudioPage(pageUrl: string | undefined, studioUrl: URL): boolean {
	if (!pageUrl) {
		return false;
	}
	try {
		const page = new URL(pageUrl);
		const path = studioUrl.pathname.replace(/\/$/, "");
		return page.origin === studioUrl.origin && (page.pathname === path || page.pathname.startsWith(`${path}/`));
	} catch {
		return false;
	}
}
