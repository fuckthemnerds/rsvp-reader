// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
	createFflateEpubLoader,
	extractParagraphs,
	findTokenIndexForCfi,
	generateTokenCfi,
	ingestEpub,
	parseCfi,
	rangeToCfi,
	resolveCfiToRange,
} from "../../src/ingest/epub";

function createXhtmlDoc(content: string): Document {
	const parser = new DOMParser();
	return parser.parseFromString(
		`<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Test</title></head><body>${content}</body></html>`,
		"application/xhtml+xml",
	);
}

function makeEpubWithContent(content: string): Uint8Array {
	const files: Record<string, Uint8Array> = {
		mimetype: strToU8("application/epub+zip"),
		"META-INF/container.xml": strToU8(`<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`),
	};
	files["chapter1.xhtml"] = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Ch1</title></head>
<body>${content}</body></html>`);
	files["content.opf"] = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="pub-id">urn:uuid:test</dc:identifier>
    <dc:title>CFI Test Book</dc:title>
    <dc:creator>Test Author</dc:creator>
    <dc:language>en</dc:language>
  </metadata>
  <manifest>
    <item id="c1" href="chapter1.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="c1"/>
  </spine>
</package>`);
	return zipSync(files, { level: 0 });
}

describe("ING-08: Granular Foliate CFI generation and round-trip", () => {
	it("generates granular CFIs referencing DOM child nodes and character offsets", () => {
		const doc = createXhtmlDoc(`
      <h1>Chapter Title</h1>
      <p id="first-p">The quick brown fox jumps over the lazy dog.</p>
      <p id="second-p">Second paragraph with <em>emphasis</em> and continuation.</p>
    `);

		const paragraphs = extractParagraphs(doc, "/6/2");
		expect(paragraphs.length).toBe(3);

		const h1Para = paragraphs[0];
		expect(h1Para?.text).toBe("Chapter Title");
		expect(h1Para?.locator.kind).toBe("cfi");
		if (h1Para?.locator.kind === "cfi") {
			// H1 is child 2 in body (head is 2, body is 4; inside body h1 is 2)
			expect(h1Para.locator.cfi).toContain("/6/2!/4/2");
			expect(h1Para.locator.cfi).toMatch(/epubcfi\(\/6\/2!\/4\/2\/1:0\)/);
		}

		const p1 = paragraphs[1];
		expect(p1?.text).toBe("The quick brown fox jumps over the lazy dog.");
		if (p1?.locator.kind === "cfi") {
			// First p with ID
			expect(p1.locator.cfi).toContain("[first-p]");
			expect(p1.locator.cfi).toContain(":0");
		}

		const p2 = paragraphs[2];
		expect(p2?.text).toContain("Second paragraph with emphasis");
		if (p2?.locator.kind === "cfi") {
			expect(p2.locator.cfi).toContain("[second-p]");
			expect(p2.locator.cfi).toContain(":0");
		}
	});

	it("generates fallback granular CFIs with character offsets when no block tags exist", () => {
		const doc = createXhtmlDoc("Line one plain text.\n\nLine two plain text.");
		const paragraphs = extractParagraphs(doc, "/6/4");
		expect(paragraphs.length).toBe(2);
		expect(paragraphs[0]?.text).toBe("Line one plain text.");
		expect(paragraphs[1]?.text).toBe("Line two plain text.");

		if (paragraphs[0]?.locator.kind === "cfi") {
			expect(paragraphs[0].locator.cfi).toContain("epubcfi(/6/4!");
			expect(paragraphs[0].locator.cfi).toContain(":");
		}
	});

	it("derives precise token-level CFIs using generateTokenCfi", () => {
		const baseCfi = "epubcfi(/6/4!/4/2/1:0)";
		const tokenCfi0 = generateTokenCfi(baseCfi, 0);
		const tokenCfi10 = generateTokenCfi(baseCfi, 10);
		const tokenCfi25 = generateTokenCfi(baseCfi, 25);

		expect(tokenCfi0).toBe("epubcfi(/6/4!/4/2/1:0)");
		expect(tokenCfi10).toBe("epubcfi(/6/4!/4/2/1:10)");
		expect(tokenCfi25).toBe("epubcfi(/6/4!/4/2/1:25)");

		// Appending offset to element-level CFI
		const elemCfi = "epubcfi(/6/4!/4/2)";
		expect(generateTokenCfi(elemCfi, 15)).toBe("epubcfi(/6/4!/4/2/1:15)");
	});

	it("parses Foliate CFI ranges and point CFIs into structured details", () => {
		// Single CFI with sub-offset
		const single = parseCfi("epubcfi(/6/4!/4/2/10:5)");
		expect(single.isRange).toBe(false);
		expect(single.spineStep).toBe("/6/4");
		expect(single.innerPath).toBe("/4/2/10");
		expect(single.charOffset).toBe(5);

		// Range CFI
		const range = parseCfi("epubcfi(/6/4!/4/2,/1:5,/1:20)");
		expect(range.isRange).toBe(true);
		expect(range.spineStep).toBe("/6/4");
		expect(range.innerPath).toBe("/4/2");
		expect(range.startOffset).toBe(5);
		expect(range.endOffset).toBe(20);
	});

	it("performs round-trip DOM Range resolution and reconstruction", () => {
		const doc = createXhtmlDoc(
			'<p id="sample">0123456789abcdefghijklmnopqrstuvwxyz</p>',
		);

		const targetCfi = "epubcfi(/6/4!/4/2[sample]/1:10)";
		const domRange = resolveCfiToRange(doc, targetCfi);
		expect(domRange).not.toBeNull();
		if (!domRange) return;

		expect(domRange.startContainer.nodeType).toBe(3); // Text node
		expect(domRange.startOffset).toBe(10);
		expect(
			domRange.startContainer.nodeValue?.slice(domRange.startOffset, 15),
		).toBe("abcde");

		// Reconstruct CFI from the DOM range
		const reconstructed = rangeToCfi(domRange, "/6/4");
		expect(reconstructed).toBe(targetCfi);

		// Range round-trip
		const rangeCfi = "epubcfi(/6/4!/4/2[sample],/1:5,/1:15)";
		const multiRange = resolveCfiToRange(doc, rangeCfi);
		expect(multiRange).not.toBeNull();
		if (!multiRange) return;
		expect(multiRange.toString()).toBe("56789abcde");

		const reconstructedRange = rangeToCfi(multiRange, "/6/4");
		expect(reconstructedRange).toBe(rangeCfi);
	});

	it("maps target CFIs and ranges directly to the matching token index", () => {
		const tokens = [
			{
				text: "Hello",
				locator: { kind: "cfi" as const, cfi: "epubcfi(/6/2!/4/2/1:0)" },
			},
			{
				text: "brave",
				locator: { kind: "cfi" as const, cfi: "epubcfi(/6/2!/4/2/1:6)" },
			},
			{
				text: "new",
				locator: { kind: "cfi" as const, cfi: "epubcfi(/6/2!/4/2/1:12)" },
			},
			{
				text: "world",
				locator: { kind: "cfi" as const, cfi: "epubcfi(/6/2!/4/2/1:16)" },
			},
			{
				text: "Second",
				locator: { kind: "cfi" as const, cfi: "epubcfi(/6/2!/4/4/1:0)" },
			},
			{
				text: "paragraph",
				locator: { kind: "cfi" as const, cfi: "epubcfi(/6/2!/4/4/1:7)" },
			},
		];

		// Exact matches
		expect(findTokenIndexForCfi(tokens, "epubcfi(/6/2!/4/2/1:0)")).toBe(0);
		expect(findTokenIndexForCfi(tokens, "epubcfi(/6/2!/4/2/1:6)")).toBe(1);
		expect(findTokenIndexForCfi(tokens, "epubcfi(/6/2!/4/2/1:16)")).toBe(3);

		// Sub-offset interpolation (between tokens)
		expect(findTokenIndexForCfi(tokens, "epubcfi(/6/2!/4/2/1:14)")).toBe(2);

		// Range CFI collapses to start point
		expect(findTokenIndexForCfi(tokens, "epubcfi(/6/2!/4/2,/1:6,/1:12)")).toBe(
			1,
		);

		// Jump into second paragraph
		expect(findTokenIndexForCfi(tokens, "epubcfi(/6/2!/4/4/1:7)")).toBe(5);
	});

	it("resolves tokens when tokens share paragraph-level CFIs with target sub-offsets", () => {
		const tokens = [
			{
				text: "Alpha",
				locator: { kind: "cfi" as const, cfi: "epubcfi(/6/2!/4/2/1:0)" },
			},
			{
				text: "Beta",
				locator: { kind: "cfi" as const, cfi: "epubcfi(/6/2!/4/2/1:0)" },
			},
			{
				text: "Gamma",
				locator: { kind: "cfi" as const, cfi: "epubcfi(/6/2!/4/2/1:0)" },
			},
			{
				text: "Next",
				locator: { kind: "cfi" as const, cfi: "epubcfi(/6/2!/4/4/1:0)" },
			},
		];

		// Target at offset 7 ('Beta' starts around offset 6)
		expect(findTokenIndexForCfi(tokens, "epubcfi(/6/2!/4/2/1:7)")).toBe(1);
		// Target at offset 12 ('Gamma' starts around offset 11)
		expect(findTokenIndexForCfi(tokens, "epubcfi(/6/2!/4/2/1:12)")).toBe(2);
	});

	it("end-to-end: ingestEpub produces paragraphs with precise granular CFIs", async () => {
		const bytes = makeEpubWithContent(`
      <h1 id="title">My Great Book</h1>
      <p id="intro">Introduction paragraph with multiple words.</p>
    `);
		const loader = createFflateEpubLoader(bytes);
		const result = await ingestEpub({
			bytes,
			md5Hex: "1234567890abcdef",
			loader,
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;

		expect(result.book.paragraphs.length).toBe(2);
		const loc1 = result.book.paragraphs[0]?.locator;
		const loc2 = result.book.paragraphs[1]?.locator;

		expect(loc1?.kind).toBe("cfi");
		expect(loc2?.kind).toBe("cfi");

		if (loc1?.kind === "cfi" && loc2?.kind === "cfi") {
			expect(loc1.cfi).toContain("[title]");
			expect(loc1.cfi).toContain(":0");
			expect(loc2.cfi).toContain("[intro]");
			expect(loc2.cfi).toContain(":0");
		}
	});

	it("deduplicates nested block elements without losing mixed lead text", () => {
		const quoteDoc = createXhtmlDoc(
			"<blockquote><p>First</p><p>Second</p></blockquote>",
		);
		const quoteParagraphs = extractParagraphs(quoteDoc, "/6/2");
		expect(quoteParagraphs.map((p) => p.text)).toEqual(["First", "Second"]);

		const listDoc = createXhtmlDoc(
			"<ul><li><p>Alpha</p></li><li>Outer<ul><li>Inner</li></ul></li></ul>",
		);
		const listParagraphs = extractParagraphs(listDoc, "/6/4");
		expect(listParagraphs.map((p) => p.text)).toEqual([
			"Alpha",
			"Outer",
			"Inner",
		]);
	});
});
