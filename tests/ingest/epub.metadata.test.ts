// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createFflateEpubLoader, ingestEpub } from "../../src/ingest/epub";

function makeEpub(title: string, author: string): Uint8Array {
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
<body><p>Hello world paragraph.</p></body></html>`);
	files["content.opf"] = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="pub-id">urn:uuid:test</dc:identifier>
    <dc:title>${title}</dc:title>
    <dc:creator>${author}</dc:creator>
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

describe("epub metadata extraction", () => {
	it("reads title and author from OPF", async () => {
		const bytes = makeEpub("My Book Title", "Jane Author");
		const loader = createFflateEpubLoader(bytes);
		const res = await ingestEpub({ bytes, md5Hex: "abc", loader });
		expect(res.ok).toBe(true);
		if (!res.ok) return;
		expect(res.book.title).toBe("My Book Title");
		expect(res.book.author).toBe("Jane Author");
	});

	it("records foliate-derived CFI locators", async () => {
		const bytes = makeEpub("T", "A");
		const loader = createFflateEpubLoader(bytes);
		const res = await ingestEpub({ bytes, md5Hex: "abc", loader });
		expect(res.ok).toBe(true);
		if (!res.ok) return;
		const cfi = res.book.paragraphs[0]?.locator;
		expect(cfi?.kind).toBe("cfi");
		if (cfi?.kind === "cfi") {
			expect(cfi.cfi).toContain("epubcfi(");
		}
	});
});
