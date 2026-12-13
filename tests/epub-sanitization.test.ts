// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

import { describe, expect, it } from "vitest";
import { sanitizeHtml } from "../src/ingest/epub";

describe("epub HTML sanitization", () => {
	it("removes script tags", () => {
		const out = sanitizeHtml("<p>hi</p><script>alert(1)</script>");
		expect(out).not.toContain("<script");
		expect(out).not.toContain("alert(1)");
	});

	it("removes iframe tags", () => {
		const out = sanitizeHtml('<p>hi</p><iframe src="x"></iframe>');
		expect(out).not.toContain("<iframe");
	});

	it("removes on* event handlers", () => {
		const out = sanitizeHtml(
			'<img src="x" onerror="alert(1)" onclick="foo()"/>',
		);
		expect(out).not.toContain("onerror");
		expect(out).not.toContain("onclick");
	});

	it("removes javascript: hrefs", () => {
		const out = sanitizeHtml('<a href="javascript:alert(1)">click</a>');
		expect(out).not.toContain("javascript:");
	});

	it("preserves benign HTML", () => {
		const out = sanitizeHtml("<p>Hello <b>world</b></p>");
		expect(out).toContain("Hello");
		expect(out).toContain("<b>");
	});

	it("unzipEpubSafe rejects archives exceeding entry count or uncompressed size limits", async () => {
		const { zipSync, strToU8 } = await import("fflate");
		const { unzipEpubSafe } = await import("../src/ingest/epub");

		const zipBytes = zipSync({
			"a.txt": strToU8("hello"),
			"b.txt": strToU8("world!"),
		});

		expect(() => unzipEpubSafe(zipBytes, { maxEntries: 1 })).toThrow(
			"maximum entry count",
		);
		expect(() => unzipEpubSafe(zipBytes, { maxBytes: 8 })).toThrow(
			"maximum uncompressed size",
		);
		expect(Object.keys(unzipEpubSafe(zipBytes))).toEqual(["a.txt", "b.txt"]);
	});
});
