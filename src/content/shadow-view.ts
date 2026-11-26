import { createApp, type VNode } from "vue";

export function mountShadowView(className: string, css: string, render: () => VNode) {
	// Chrome's isolated content scripts cannot register custom elements.
	const host = document.createElement("div");
	host.className = className;
	const shadow = host.attachShadow({ mode: "open" });
	const style = document.createElement("style");
	style.textContent = css;
	const container = document.createElement("div");
	container.style.display = "contents";
	shadow.append(style, container);
	const app = createApp({ render });
	app.mount(container);

	return {
		host,
		shadow,
		destroy() {
			app.unmount();
			host.remove();
		},
	};
}
