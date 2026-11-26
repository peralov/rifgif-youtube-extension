export function createToolbarTooltip(toolbar: HTMLElement, tooltip: HTMLElement) {
	const events = new AbortController();
	const options = { signal: events.signal };
	let trigger: HTMLElement | undefined;

	function hide(): void {
		trigger?.removeAttribute("aria-describedby");
		trigger = undefined;
		if (tooltip.matches(":popover-open")) {
			tooltip.hidePopover();
		}
	}

	function position(): void {
		if (!trigger) {
			return;
		}
		const bounds = trigger.getBoundingClientRect();
		if (!bounds.width || bounds.bottom <= 0 || bounds.top >= window.innerHeight) {
			hide();
			return;
		}
		const gap = 4;
		const below = bounds.bottom + gap;
		const above = Math.max(0, bounds.top - tooltip.offsetHeight - gap);
		tooltip.style.left = `${Math.min(bounds.left, Math.max(0, window.innerWidth - tooltip.offsetWidth - gap))}px`;
		tooltip.style.top = `${below + tooltip.offsetHeight <= window.innerHeight ? below : above}px`;
	}

	function show(control: HTMLElement): void {
		const label = control.dataset.tooltip;
		if (!label || trigger === control || control.matches(":disabled")) {
			return;
		}
		hide();
		trigger = control;
		tooltip.textContent = label;
		control.setAttribute("aria-describedby", tooltip.id);
		tooltip.showPopover();
		position();
	}

	for (const control of toolbar.querySelectorAll<HTMLElement>("[data-tooltip]")) {
		const hideForControl = () => {
			if (trigger === control) {
				hide();
			}
		};
		control.addEventListener(
			"pointerenter",
			(event) => {
				if (event.pointerType !== "touch") {
					show(control);
				}
			},
			options,
		);
		control.addEventListener("pointerleave", hideForControl, options);
		control.addEventListener(
			"focus",
			() => {
				if (control.matches(":focus-visible")) {
					show(control);
				}
			},
			options,
		);
		control.addEventListener("blur", hideForControl, options);
	}

	window.addEventListener("scroll", position, { ...options, capture: true, passive: true });
	window.addEventListener("resize", position, options);
	window.addEventListener(
		"keydown",
		(event) => {
			if (event.key === "Escape") {
				hide();
			}
		},
		{ ...options, capture: true },
	);

	return {
		hide,
		destroy() {
			hide();
			events.abort();
		},
	};
}
