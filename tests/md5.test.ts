// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { describe, expect, it } from "vitest";
import { hashDocument, md5 } from "../src/utils/md5";

describe("RFC 1321 MD5 test vectors", () => {
	const vectors: readonly [string, string][] = [
		["", "d41d8cd98f00b204e9800998ecf8427e"],
		["a", "0cc175b9c0f1b6a831c399e269772661"],
		["abc", "900150983cd24fb0d6963f7d28e17f72"],
		["message digest", "f96b697d7cb7938d525a2f31aaf161d0"],
		["abcdefghijklmnopqrstuvwxyz", "c3fcd3d76192e4007dfb496cca67e13b"],
		[
			"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",
			"d174ab98d277d9f5a5611c2c9f419d9f",
		],
		[
			"12345678901234567890123456789012345678901234567890123456789012345678901234567890",
			"57edf4a22be3c955ac49da2e2107b67a",
		],
	];

	it.each(vectors)('hashes "%s" to %s', (input, expected) => {
		expect(md5(input)).toBe(expected);
	});

	it("hashes Uint8Array equivalently to string", () => {
		const text = "Quick brown fox";
		const bytes = new TextEncoder().encode(text);
		expect(md5(bytes)).toBe(md5(text));
	});

	it("hashDocument caps at 10,000,000 bytes", () => {
		const bytes = new Uint8Array(10_000_100);
		bytes.fill(0x42);
		const expected = md5(bytes.subarray(0, 10_000_000));
		expect(hashDocument(bytes)).toBe(expected);
	});
});
