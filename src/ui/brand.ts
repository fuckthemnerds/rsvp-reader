// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Create the shared Carbon app-brand element without innerHTML parsing.
 */
export function createBrandElement(doc: Document): HTMLDivElement {
	const brand = doc.createElement("div");
	brand.className = "app-brand";

	const badge = doc.createElement("span");
	badge.className = "app-brand-badge";
	badge.textContent = "SPEED";

	brand.append(doc.createTextNode("RSVP "), badge);
	return brand;
}
