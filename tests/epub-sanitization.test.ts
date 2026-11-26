// @vitest-environment jsdom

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
});
