// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { beforeEach, describe, expect, it } from "vitest";
import {
	clearReadingStats,
	getReadingStats,
	MAX_SESSIONS,
	recordReadingSession,
} from "../src/storage/analytics";
import { resetDbForTesting } from "../src/storage/db";

describe("Reading analytics with SQLite", () => {
	beforeEach(async () => {
		resetDbForTesting();
		await clearReadingStats();
	});

	it("starts with zero statistics", async () => {
		const stats = await getReadingStats();
		expect(stats.totalSeconds).toBe(0);
		expect(stats.totalWords).toBe(0);
		expect(stats.averageWpm).toBe(0);
		expect(stats.sessionCount).toBe(0);
	});

	it("records sessions and calculates weighted average WPM", async () => {
		await recordReadingSession("book-1", 60, 300, 300);
		await recordReadingSession("book-1", 60, 600, 600);

		const stats = await getReadingStats("book-1");
		expect(stats.sessionCount).toBe(2);
		expect(stats.totalSeconds).toBe(120);
		expect(stats.totalWords).toBe(900);
		expect(stats.averageWpm).toBe(450);
	});

	it("caps stored sessions at MAX_SESSIONS", async () => {
		for (let i = 0; i < MAX_SESSIONS + 5; i += 1) {
			await recordReadingSession("book-1", 1, 1, 200);
		}
		const stats = await getReadingStats();
		expect(stats.sessionCount).toBe(MAX_SESSIONS);
	});

	it("filters statistics by bookId", async () => {
		await recordReadingSession("book-1", 60, 300, 300);
		await recordReadingSession("book-2", 120, 800, 400);

		const book1Stats = await getReadingStats("book-1");
		expect(book1Stats.sessionCount).toBe(1);
		expect(book1Stats.totalWords).toBe(300);

		const allStats = await getReadingStats();
		expect(allStats.sessionCount).toBe(2);
		expect(allStats.totalWords).toBe(1100);
	});
});
