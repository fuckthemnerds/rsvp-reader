// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { createBrandElement } from "./brand";
import {
	iconFullscreen,
	iconFullscreenExit,
	iconMenu,
	iconSearch,
} from "./icons";

export interface TopBarOptions {
	initialTitle: string;
	onToggleMenu: () => void;
	onOpenSearch?: () => void;
}

export interface TopBar {
	element: HTMLElement;
	setTitle(title: string): void;
	toggleFullscreen(): void;
}

export function createTopBar(doc: Document, options: TopBarOptions): TopBar {
	function toggleFullscreen(): void {
		if (!doc.fullscreenElement) {
			doc.documentElement.requestFullscreen().catch(() => {});
		} else {
			doc.exitFullscreen().catch(() => {});
		}
	}

	const topBar = doc.createElement("header");
	topBar.className = "top-bar";

	const topBarLeft = doc.createElement("div");
	topBarLeft.className = "top-bar-left";

	// Left Navigation Sidebar Button (Hamburger)
	const menuBtn = doc.createElement("button");
	menuBtn.type = "button";
	menuBtn.className = "rsvp-menu-btn";
	menuBtn.title = "Open Menu / Sidebar (M)";
	menuBtn.setAttribute("aria-label", "Open navigation menu");
	menuBtn.append(iconMenu());
	menuBtn.addEventListener("click", () => {
		options.onToggleMenu();
	});

	const brand = createBrandElement(doc);

	const divider = doc.createElement("span");
	divider.className = "top-bar-divider";
	divider.textContent = "/";

	const headerBookTitle = doc.createElement("span");
	headerBookTitle.className = "header-book-title";
	headerBookTitle.textContent = options.initialTitle;
	headerBookTitle.title = options.initialTitle;

	topBarLeft.append(menuBtn, brand, divider, headerBookTitle);

	const topBarRight = doc.createElement("div");
	topBarRight.className = "top-bar-right";

	if (options.onOpenSearch) {
		const searchButton = doc.createElement("button");
		searchButton.type = "button";
		searchButton.className = "rsvp-top-btn rsvp-search-btn-trigger";
		searchButton.title = "Search in book (/)";
		searchButton.setAttribute("aria-label", "Search in book");
		searchButton.append(iconSearch());
		searchButton.addEventListener("click", options.onOpenSearch);
		topBarRight.append(searchButton);
	}

	// Fullscreen Button
	const fullscreenButton = doc.createElement("button");
	fullscreenButton.type = "button";
	fullscreenButton.className = "rsvp-top-btn";
	fullscreenButton.title = "Toggle Fullscreen";
	fullscreenButton.setAttribute("aria-label", "Toggle fullscreen");
	fullscreenButton.append(iconFullscreen());
	fullscreenButton.addEventListener("click", toggleFullscreen);

	doc.addEventListener("fullscreenchange", () => {
		fullscreenButton.replaceChildren(
			doc.fullscreenElement ? iconFullscreenExit() : iconFullscreen(),
		);
	});

	topBarRight.append(fullscreenButton);
	topBar.append(topBarLeft, topBarRight);

	return {
		element: topBar,
		setTitle(title: string): void {
			headerBookTitle.textContent = title;
			headerBookTitle.title = title;
		},
		toggleFullscreen,
	};
}
