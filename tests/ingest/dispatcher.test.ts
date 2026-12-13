// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { describe, expect, it } from "vitest";
import { ingest } from "../../src/ingest/index";

describe("ingest dispatcher", () => {
	it("returns unsupported-format for unknown mime/ext", async () => {
		const res = await ingest({
			bytes: new Uint8Array([1, 2, 3]),
			md5Hex: "x",
			mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
			filename: "archive.docx",
		});
		expect(res.ok).toBe(false);
		if (!res.ok) expect(res.error.kind).toBe("unsupported-format");
	});

	it("ingests .txt and text/plain files with distinct paragraph locators", async () => {
		const raw =
			"\uFEFFFirst paragraph\r\nwith wrapped line.\r\n\r\nSecond paragraph.";
		const bytes = new TextEncoder().encode(raw);
		const res = await ingest({
			bytes,
			md5Hex: "abc123",
			mime: "text/plain; charset=utf-8",
			filename: "My Notes.txt",
		});
		expect(res.ok).toBe(true);
		if (!res.ok) return;
		expect(res.book.format).toBe("text");
		expect(res.book.id).toBe("foliate:abc123");
		expect(res.book.title).toBe("My Notes");
		expect(res.book.paragraphs.map((p) => p.text)).toEqual([
			"First paragraph with wrapped line.",
			"Second paragraph.",
		]);
		expect(res.book.paragraphs[0]?.locator).not.toEqual(
			res.book.paragraphs[1]?.locator,
		);
	});

	it("returns empty-document for blank .txt files", async () => {
		const bytes = new TextEncoder().encode("   \r\n\r\n  ");
		const res = await ingest({
			bytes,
			md5Hex: "empty123",
			mime: "text/plain",
			filename: "blank.txt",
		});
		expect(res.ok).toBe(false);
		if (!res.ok) expect(res.error.kind).toBe("empty-document");
	});

	it("returns io-error when epub loader missing", async () => {
		const res = await ingest({
			bytes: new Uint8Array([]),
			md5Hex: "x",
			mime: "application/epub+zip",
			filename: "book.epub",
		});
		expect(res.ok).toBe(false);
		if (!res.ok) expect(res.error.kind).toBe("io-error");
	});

	it("routes pdf by extension", async () => {
		const res = await ingest({
			bytes: new Uint8Array([1, 2, 3]),
			md5Hex: "x",
			mime: "application/octet-stream",
			filename: "doc.pdf",
		});
		// PDF.js will fail on garbage bytes → parse-failed, not unsupported-format
		expect(res.ok).toBe(false);
		if (!res.ok) expect(res.error.kind).not.toBe("unsupported-format");
	});
});
