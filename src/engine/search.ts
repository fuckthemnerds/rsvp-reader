// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import type { Token } from "./types";

export const MAX_SEARCH_MATCHES = 10_000;
export const MAX_REGEX_PATTERN_LENGTH = 200;

export function hasNestedQuantifiers(pattern: string): boolean {
	let inCharClass = false;
	let escaped = false;
	const groupStack: Array<{ hasQuantifierInside: boolean }> = [];
	let lastClosedGroupHadQuantifier: boolean | null = null;

	const markEnclosingGroups = () => {
		for (const frame of groupStack) {
			frame.hasQuantifierInside = true;
		}
	};

	const isQuantifierAt = (
		idx: number,
	): { isQuant: boolean; endIdx: number } => {
		const ch = pattern[idx];
		if (ch === "*" || ch === "+" || ch === "?") {
			const next = pattern[idx + 1];
			return {
				isQuant: true,
				endIdx: next === "?" || next === "+" ? idx + 1 : idx,
			};
		}
		if (ch === "{") {
			const closeIdx = pattern.indexOf("}", idx + 1);
			if (closeIdx > idx + 1) {
				const inner = pattern.slice(idx + 1, closeIdx);
				if (/^\d+(,\d*)?$/.test(inner)) {
					const next = pattern[closeIdx + 1];
					return {
						isQuant: true,
						endIdx: next === "?" || next === "+" ? closeIdx + 1 : closeIdx,
					};
				}
			}
		}
		return { isQuant: false, endIdx: idx };
	};

	for (let i = 0; i < pattern.length; i += 1) {
		const ch = pattern[i];
		if (escaped) {
			escaped = false;
			lastClosedGroupHadQuantifier = null;
			continue;
		}
		if (ch === "\\") {
			escaped = true;
			lastClosedGroupHadQuantifier = null;
			continue;
		}
		if (inCharClass) {
			if (ch === "]") {
				inCharClass = false;
			}
			continue;
		}
		if (ch === "[") {
			inCharClass = true;
			lastClosedGroupHadQuantifier = null;
			continue;
		}
		if (ch === "(") {
			groupStack.push({ hasQuantifierInside: false });
			lastClosedGroupHadQuantifier = null;
			continue;
		}
		if (ch === ")") {
			const frame = groupStack.pop();
			lastClosedGroupHadQuantifier = frame ? frame.hasQuantifierInside : false;
			continue;
		}

		const q = isQuantifierAt(i);
		if (q.isQuant) {
			if (lastClosedGroupHadQuantifier === true) {
				return true;
			}
			markEnclosingGroups();
			lastClosedGroupHadQuantifier = null;
			i = q.endIdx;
			continue;
		}

		lastClosedGroupHadQuantifier = null;
	}

	return false;
}

export interface BookSearchMatch {
	readonly startTokenIndex: number;
	readonly endTokenIndex: number;
}

export interface SearchOptions {
	readonly maxMatches?: number;
	readonly regex?: boolean;
}

export interface BookSearchResult {
	readonly matches: readonly BookSearchMatch[];
	readonly truncated: boolean;
	readonly error?: string;
}

export interface BookSearchIndex {
	search(
		query: string,
		maxMatchesOrOptions?: number | SearchOptions,
	): BookSearchResult;
}

interface BuiltCorpus {
	readonly corpus: string;
	readonly tokenStarts: Int32Array;
	readonly tokenIndices: Int32Array;
}

function findTokenPositionAtOffset(
	tokenStarts: Int32Array,
	offset: number,
): number {
	let lo = 0;
	let hi = tokenStarts.length - 1;
	let result = 0;
	while (lo <= hi) {
		const mid = (lo + hi) >>> 1;
		const start = tokenStarts[mid];
		if (start !== undefined && start <= offset) {
			result = mid;
			lo = mid + 1;
		} else {
			hi = mid - 1;
		}
	}
	return result;
}

export function createBookSearchIndex(
	tokens: readonly Token[],
): BookSearchIndex {
	let built: BuiltCorpus | null = null;

	function ensureBuilt(): BuiltCorpus {
		if (built !== null) return built;
		const len = tokens.length;
		const tokenStarts = new Int32Array(len);
		const tokenIndices = new Int32Array(len);
		const parts: string[] = new Array<string>(len);
		let offset = 0;

		for (let i = 0; i < len; i += 1) {
			const token = tokens[i];
			if (token === undefined) {
				parts[i] = "";
				tokenStarts[i] = offset;
				tokenIndices[i] = i;
				continue;
			}
			const lower =
				token.text.toLowerCase() +
				(token.trailingPunctuation ?? "").toLowerCase();
			parts[i] = lower;
			tokenStarts[i] = offset;
			tokenIndices[i] = token.index;
			offset += lower.length + 1;
		}

		built = {
			corpus: parts.join(" "),
			tokenStarts,
			tokenIndices,
		};
		return built;
	}

	return {
		search(
			query: string,
			maxMatchesOrOptions?: number | SearchOptions,
		): BookSearchResult {
			const maxMatches =
				typeof maxMatchesOrOptions === "number"
					? maxMatchesOrOptions
					: (maxMatchesOrOptions?.maxMatches ?? MAX_SEARCH_MATCHES);
			const useRegex =
				typeof maxMatchesOrOptions === "object" &&
				maxMatchesOrOptions.regex === true;

			if (tokens.length === 0 || maxMatches <= 0) {
				return { matches: [], truncated: false };
			}

			if (useRegex) {
				const pattern = query.trim();
				if (pattern.length === 0) {
					return { matches: [], truncated: false };
				}
				if (pattern.length > MAX_REGEX_PATTERN_LENGTH) {
					return {
						matches: [],
						truncated: false,
						error: `Regular expression exceeds ${MAX_REGEX_PATTERN_LENGTH} characters`,
					};
				}
				if (hasNestedQuantifiers(pattern)) {
					return {
						matches: [],
						truncated: false,
						error: "Unsafe regular expression (nested quantifiers)",
					};
				}

				let re: RegExp;
				try {
					re = new RegExp(pattern, "gi");
				} catch (err) {
					return {
						matches: [],
						truncated: false,
						error:
							err instanceof Error ? err.message : "Invalid regular expression",
					};
				}

				const { corpus, tokenStarts, tokenIndices } = ensureBuilt();
				const matches: BookSearchMatch[] = [];
				let truncated = false;

				for (
					let match = re.exec(corpus);
					match !== null;
					match = re.exec(corpus)
				) {
					if (match[0].length === 0) {
						re.lastIndex = match.index + 1;
						continue;
					}
					if (matches.length >= maxMatches) {
						truncated = true;
						break;
					}

					const matchStart = match.index;
					const matchEnd = matchStart + match[0].length - 1;
					const startPos = findTokenPositionAtOffset(tokenStarts, matchStart);
					const endPos = findTokenPositionAtOffset(tokenStarts, matchEnd);

					matches.push({
						startTokenIndex: tokenIndices[startPos] ?? 0,
						endTokenIndex: tokenIndices[endPos] ?? 0,
					});
				}

				return { matches, truncated };
			}

			const needle = query.trim().replace(/\s+/g, " ").toLowerCase();
			if (needle.length === 0) {
				return { matches: [], truncated: false };
			}

			const { corpus, tokenStarts, tokenIndices } = ensureBuilt();
			const matches: BookSearchMatch[] = [];
			let truncated = false;
			let pos = 0;

			while (pos <= corpus.length - needle.length) {
				const matchStart = corpus.indexOf(needle, pos);
				if (matchStart < 0) break;

				if (matches.length >= maxMatches) {
					truncated = true;
					break;
				}

				const matchEnd = matchStart + needle.length - 1;
				const startPos = findTokenPositionAtOffset(tokenStarts, matchStart);
				const endPos = findTokenPositionAtOffset(tokenStarts, matchEnd);

				matches.push({
					startTokenIndex: tokenIndices[startPos] ?? 0,
					endTokenIndex: tokenIndices[endPos] ?? 0,
				});

				pos = matchStart + needle.length;
			}

			return { matches, truncated };
		},
	};
}

export function searchTokens(
	tokens: readonly Token[],
	query: string,
	maxMatchesOrOptions?: number | SearchOptions,
): BookSearchResult {
	return createBookSearchIndex(tokens).search(query, maxMatchesOrOptions);
}

export function findInitialMatchIndex(
	matches: readonly BookSearchMatch[],
	currentTokenIndex: number,
): number {
	if (matches.length === 0) return -1;

	let lo = 0;
	let hi = matches.length - 1;
	let found = -1;

	while (lo <= hi) {
		const mid = (lo + hi) >>> 1;
		const match = matches[mid];
		if (match !== undefined && match.startTokenIndex >= currentTokenIndex) {
			found = mid;
			hi = mid - 1;
		} else {
			lo = mid + 1;
		}
	}

	return Math.max(found, 0);
}

export function stepMatchIndex(
	currentMatchIndex: number,
	matchCount: number,
	delta: 1 | -1,
): number {
	if (matchCount <= 0) return -1;
	if (currentMatchIndex < 0) {
		return delta > 0 ? 0 : matchCount - 1;
	}
	return (((currentMatchIndex + delta) % matchCount) + matchCount) % matchCount;
}
