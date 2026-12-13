// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

import { describe, expect, it, vi } from "vitest";
import {
	checkAndroidShareIntent,
	clipText,
	clipUrl,
	fetchAndIngestUrl,
	getInitialSharedText,
	handleSharedIntake,
	ingestAndroidShare,
	ingestRustHttp,
	ingestWebClip,
	isWebUrl,
	runReadability,
	splitIntoParagraphs,
} from "../src/scraper/index";

const SAMPLE_HTML = `
<!DOCTYPE html>
<html>
<head><title>The Science of RSVP Speed Reading</title></head>
<body>
  <header><nav><a href="/">Home</a></nav></header>
  <article>
    <h1>The Science of RSVP Speed Reading</h1>
    <p class="byline">By Dr. Jane Doe</p>
    <p>Rapid Serial Visual Presentation presents words sequentially at a single focal point, eliminating the time lost during saccadic eye movements.</p>
    <p>By keeping the optimal recognition point anchored at a reticle line, cognitive load is significantly reduced for the reader.</p>
    <p>Punctuation pauses grant consolidation time, allowing full comprehension even at speeds surpassing six hundred words per minute.</p>
  </article>
  <footer><p>Copyright 2026</p></footer>
</body>
</html>
`;

describe("Mozilla Readability parser", () => {
	it("extracts clean title and article paragraphs from noisy HTML", async () => {
		const result = await runReadability(
			SAMPLE_HTML,
			"https://example.com/rsvp",
		);
		expect(result.title).toContain("The Science of RSVP Speed Reading");
		expect(result.textContent).toContain("Rapid Serial Visual Presentation");
		expect(result.textContent).not.toContain("Home");
	});

	it("splits article content into block paragraphs with offsets", async () => {
		const readability = await runReadability(
			SAMPLE_HTML,
			"https://example.com/rsvp",
		);
		const paragraphs = splitIntoParagraphs(readability.content);
		expect(paragraphs.length).toBeGreaterThanOrEqual(2);
		expect(paragraphs[0]?.text).toContain("Rapid Serial Visual Presentation");
		expect(paragraphs[0]?.charOffset).toBe(0);
	});
});

describe("Web clip processor", () => {
	it("converts raw HTML clip into a valid WebClipBook", async () => {
		const result = await ingestWebClip({
			html: SAMPLE_HTML,
			url: "https://example.com/rsvp",
			timestamp: Date.now(),
			route: "rust-http",
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;

		const book = result.book;
		expect(book.format).toBe("web");
		expect(book.id.startsWith("foliate:")).toBe(true);
		expect(book.title).toContain("The Science of RSVP Speed Reading");
		expect(book.paragraphs.length).toBeGreaterThanOrEqual(2);
		expect(book.virtualLocations).toBeGreaterThanOrEqual(1);
		expect(book.paragraphs[0]?.locator.kind).toBe("web-clip");
	});

	it("processes HTML via ingestRustHttp", async () => {
		const result = await ingestRustHttp(
			SAMPLE_HTML,
			"https://example.com/native",
		);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.book.title).toContain("The Science of RSVP Speed Reading");
		expect(result.book.paragraphs[0]?.locator).toMatchObject({
			kind: "web-clip",
			url: "https://example.com/native",
		});
	});

	it("processes Android text/plain share into a readable book", async () => {
		const sharedText =
			"This is an article shared from a browser on Android. It has multiple sentences explaining RSVP speed reading technology.";
		const result = await ingestAndroidShare({ text: sharedText });

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.book.paragraphs[0]?.text).toContain(
			"This is an article shared",
		);
	});

	it("preserves Android share subject as book title while HTML-escaping special chars", async () => {
		const sharedText =
			"Shared paragraph body explaining RSVP focal presentation without horizontal jitter.";
		const res = await ingestAndroidShare({
			text: sharedText,
			title: "Shared Subject",
		});
		expect(res.ok).toBe(true);
		if (res.ok) {
			expect(res.book.title).toBe("Shared Subject");
			expect(res.book.chapters[0]?.title).toBe("Shared Subject");
		}

		const escapedTitle = '</title><p>Injected</p> & "Title"';
		const escapedRes = await ingestAndroidShare({
			text: sharedText,
			title: escapedTitle,
		});
		expect(escapedRes.ok).toBe(true);
		if (escapedRes.ok) {
			expect(escapedRes.book.title).toBe(escapedTitle);
			expect(escapedRes.book.paragraphs).toHaveLength(1);
			expect(escapedRes.book.paragraphs[0]?.text).not.toContain("Injected");
		}
	});
});

describe("fetchAndIngestUrl pipeline", () => {
	it("rejects empty or whitespace URLs", async () => {
		const res = await fetchAndIngestUrl("   ");
		expect(res.ok).toBe(false);
		if (!res.ok) {
			expect(res.error.kind).toBe("empty-clip");
		}
	});

	it("requires Tauri runtime for URL fetching outside tests without injected fetchHtml", async () => {
		const fetchSpy = vi.fn();
		const originalFetch = global.fetch;
		global.fetch = fetchSpy;
		try {
			const res = await fetchAndIngestUrl("https://example.com/rsvp");
			expect(fetchSpy).not.toHaveBeenCalled();
			expect(res.ok).toBe(false);
			if (!res.ok) {
				expect(res.error.reason).toContain("Tauri");
				expect(res.error.reason).toContain("copy and paste");
			}
		} finally {
			global.fetch = originalFetch;
		}
	});

	it("fetches and ingests a normalized URL via injected fetchHtml", async () => {
		const fetchHtml = vi.fn(async () => SAMPLE_HTML);
		const res = await fetchAndIngestUrl("example.com/rsvp", { fetchHtml });
		expect(fetchHtml).toHaveBeenCalledWith("https://example.com/rsvp");
		expect(res.ok).toBe(true);
		if (res.ok) {
			expect(res.book.title).toContain("The Science of RSVP Speed Reading");
			expect(res.book.paragraphs.length).toBeGreaterThanOrEqual(2);
		}
	});

	it("handles HTTP error responses cleanly", async () => {
		const fetchHtml = vi.fn(async () => {
			throw new Error("HTTP 404: Not Found");
		});
		const res = await fetchAndIngestUrl("https://example.com/missing", {
			fetchHtml,
		});
		expect(res.ok).toBe(false);
		if (!res.ok) {
			expect(res.error.reason).toContain("HTTP 404");
		}
	});

	it("provides helpful message when HTTP 403 occurs", async () => {
		const fetchHtml = vi.fn(async () => {
			throw new Error("HTTP 403: Forbidden");
		});
		const res = await fetchAndIngestUrl("https://example.com/blocked", {
			fetchHtml,
		});
		expect(res.ok).toBe(false);
		if (!res.ok) {
			expect(res.error.reason).toContain("HTTP 403 Forbidden");
			expect(res.error.reason).toContain("copy and paste");
		}
	});

	it("directly ingests pasted raw article text without network request", async () => {
		const fetchHtml = vi.fn();
		const rawText =
			"Rapid Serial Visual Presentation presents words sequentially at a single focal point.\n\nBy keeping the optimal recognition point anchored at a reticle line, cognitive load is significantly reduced.";
		const res = await fetchAndIngestUrl(rawText, { fetchHtml });
		expect(fetchHtml).not.toHaveBeenCalled();
		expect(res.ok).toBe(true);
		if (res.ok) {
			expect(res.book.format).toBe("web");
			expect(res.book.paragraphs.length).toBeGreaterThanOrEqual(2);
		}
	});
});

describe("Android Share and Intent routing", () => {
	it("identifies web URLs correctly with isWebUrl", () => {
		expect(isWebUrl("https://example.com/article")).toBe(true);
		expect(isWebUrl("http://sub.domain.org/path?q=1")).toBe(true);
		expect(isWebUrl("example.com/speed-reading")).toBe(true);
		expect(isWebUrl("just some random plain text words")).toBe(false);
		expect(isWebUrl("multi line\ntext url https://example.com")).toBe(false);
	});

	it("routes raw plain text through clipText into a valid WebClipBook", async () => {
		const raw =
			"Rapid serial visual presentation enables high speed reading by fixing the focal point.\nSecond paragraph discusses cadence pauses.";
		const res = await clipText(raw);
		expect(res.ok).toBe(true);
		if (res.ok) {
			expect(res.book.format).toBe("web");
			expect(res.book.paragraphs.length).toBe(2);
			expect(res.book.paragraphs[0]?.text).toContain(
				"Rapid serial visual presentation",
			);
		}
	});

	it("rejects empty text in clipText", async () => {
		const res = await clipText("   ");
		expect(res.ok).toBe(false);
		if (!res.ok) {
			expect(res.error.kind).toBe("empty-clip");
		}
	});

	it("routes URL through clipUrl via fetchHtml", async () => {
		const fetchHtml = vi.fn(async () => SAMPLE_HTML);
		const res = await clipUrl("https://example.com/article", { fetchHtml });
		expect(fetchHtml).toHaveBeenCalledWith("https://example.com/article");
		expect(res.ok).toBe(true);
		if (res.ok) {
			expect(res.book.title).toContain("The Science of RSVP Speed Reading");
		}
	});

	it("handleSharedIntake routes URL inputs to clipUrl and text inputs to clipText", async () => {
		const fetchHtml = vi.fn(async () => SAMPLE_HTML);

		// URL input
		const urlRes = await handleSharedIntake("https://example.com/shared-url", {
			fetchHtml,
		});
		expect(urlRes?.ok).toBe(true);
		if (urlRes?.ok) {
			expect(urlRes.book.title).toContain("The Science of RSVP Speed Reading");
		}

		// Plain text input
		const textRes = await handleSharedIntake(
			"Punctuation pauses grant consolidation time.",
			{ fetchHtml },
		);
		expect(textRes?.ok).toBe(true);
		if (textRes?.ok) {
			expect(textRes.book.paragraphs[0]?.text).toContain("Punctuation pauses");
		}

		// Empty or null input
		const nullRes = await handleSharedIntake(null);
		expect(nullRes).toBeNull();
		const emptyRes = await handleSharedIntake("   ");
		expect(emptyRes).toBeNull();
	});

	it("checkAndroidShareIntent delegates to handleSharedIntake", async () => {
		const res = await checkAndroidShareIntent();
		// In test environment without Tauri backend, returns null cleanly
		expect(res).toBeNull();
	});

	it("getInitialSharedText returns null in non-Tauri environment", async () => {
		const text = await getInitialSharedText();
		expect(text).toBeNull();
	});

	it("keeps inline elements inside one paragraph and preserves literal < > & in plain text", async () => {
		const { splitIntoParagraphs } = await import("../src/scraper/readability");
		const paras = splitIntoParagraphs(
			'<p>Hello <em>world</em> and <a href="https://x.test">friends</a>, today.</p><p>Second <strong>block</strong>.</p>',
		);
		expect(paras.map((p) => p.text)).toEqual([
			"Hello world and friends, today.",
			"Second block.",
		]);
		expect(paras[0]?.charOffset).toBe(0);

		const inlineSpaceParas = splitIntoParagraphs(
			"<p><em>Hello</em> <strong>world</strong></p>",
		);
		expect(inlineSpaceParas.map((p) => p.text)).toEqual(["Hello world"]);

		const specialText = "Check 1 < 2 && 3 > 1 and <note>tag</note> literally.";
		const clipRes = await clipText(specialText);
		expect(clipRes.ok).toBe(true);
		if (clipRes.ok) {
			expect(clipRes.book.paragraphs[0]?.text).toContain("1 < 2 && 3 > 1");
			expect(clipRes.book.paragraphs[0]?.text).toContain("<note>tag</note>");
		}

		const shareRes = await ingestAndroidShare({ text: specialText });
		expect(shareRes.ok).toBe(true);
		if (shareRes.ok) {
			expect(shareRes.book.paragraphs[0]?.text).toContain("<note>tag</note>");
		}

		const pasteRes = await fetchAndIngestUrl(specialText);
		expect(pasteRes.ok).toBe(true);
		if (pasteRes.ok) {
			expect(pasteRes.book.paragraphs[0]?.text).toContain("<note>tag</note>");
		}
	});
});
