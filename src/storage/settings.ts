// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { HIGHLIGHT_MODES, type HighlightMode } from "../engine/types";
import { clampWpm, DEFAULT_WPM } from "../engine/wpm";
import { getAppSetting, getAppSettingNumber, setAppSetting } from "./db";

export type IrlenTint = "none" | "peach" | "mint" | "parchment";
export type TextClaritySetting = "subpixel" | "antialiased" | "auto";

export interface ReaderSettings {
	readonly default_starting_wpm: number;
	readonly chunk_size: number;
	readonly highlight_mode: HighlightMode;
	readonly show_on_pause: boolean;
	readonly font_family: string;
	readonly font_weight: number;
	readonly font_size: number;
	readonly letter_spacing: number;
	readonly reticle_offset: number;
	readonly context_lines: number;
	readonly irlen_tint: IrlenTint;
	readonly text_clarity: TextClaritySetting;
}

export const SETTING_KEYS = [
	"default_starting_wpm",
	"chunk_size",
	"highlight_mode",
	"show_on_pause",
	"font_family",
	"font_weight",
	"font_size",
	"letter_spacing",
	"reticle_offset",
	"context_lines",
	"irlen_tint",
	"text_clarity",
] as const satisfies readonly (keyof ReaderSettings)[];

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
	default_starting_wpm: DEFAULT_WPM,
	chunk_size: 3,
	highlight_mode: "orp",
	show_on_pause: false,
	font_family: "iA Writer Quattro",
	font_weight: 400,
	font_size: 48,
	letter_spacing: 0,
	reticle_offset: 0,
	context_lines: 1,
	irlen_tint: "none",
	text_clarity: "subpixel",
};

function clampChunkSizeValue(value: number): number {
	if (!Number.isFinite(value)) return DEFAULT_READER_SETTINGS.chunk_size;
	return Math.min(4, Math.max(1, Math.round(value)));
}

function clampFontWeightValue(value: number): number {
	if (!Number.isFinite(value)) return DEFAULT_READER_SETTINGS.font_weight;
	const clamped = Math.min(800, Math.max(300, value));
	return 300 + Math.round((clamped - 300) / 25) * 25;
}

function clampFontSizeValue(value: number): number {
	if (!Number.isFinite(value)) return DEFAULT_READER_SETTINGS.font_size;
	return Math.min(120, Math.max(12, Math.round(value)));
}

function clampLetterSpacingValue(value: number): number {
	if (!Number.isFinite(value)) return DEFAULT_READER_SETTINGS.letter_spacing;
	const clamped = Math.min(0.5, Math.max(-0.1, value));
	return Math.round(clamped * 100) / 100;
}

function clampReticleOffsetValue(value: number): number {
	if (!Number.isFinite(value)) return DEFAULT_READER_SETTINGS.reticle_offset;
	return Math.min(40, Math.max(-40, Math.round(value)));
}

function clampContextLinesValue(value: number): number {
	if (!Number.isFinite(value)) return DEFAULT_READER_SETTINGS.context_lines;
	return Math.min(3, Math.max(1, Math.trunc(value)));
}

function normalizeHighlightMode(raw: string | null): HighlightMode {
	if (raw !== null && (HIGHLIGHT_MODES as readonly string[]).includes(raw)) {
		return raw as HighlightMode;
	}
	return DEFAULT_READER_SETTINGS.highlight_mode;
}

function normalizeIrlenTint(raw: string | null): IrlenTint {
	if (raw === "peach" || raw === "mint" || raw === "parchment") {
		return raw;
	}
	return "none";
}

function normalizeTextClarity(raw: string | null): TextClaritySetting {
	if (raw === "subpixel" || raw === "antialiased" || raw === "auto") {
		return raw;
	}
	return "subpixel";
}

export async function loadReaderSettings(): Promise<ReaderSettings> {
	const [
		wpm,
		chunkSize,
		highlightModeRaw,
		showOnPauseRaw,
		fontFamilyRaw,
		fontWeight,
		fontSize,
		letterSpacing,
		reticleOffset,
		contextLines,
		irlenTintRaw,
		textClarityRaw,
	] = await Promise.all([
		getAppSettingNumber(
			"default_starting_wpm",
			DEFAULT_READER_SETTINGS.default_starting_wpm,
		),
		getAppSettingNumber("chunk_size", DEFAULT_READER_SETTINGS.chunk_size),
		getAppSetting("highlight_mode"),
		getAppSetting("show_on_pause"),
		getAppSetting("font_family"),
		getAppSettingNumber("font_weight", DEFAULT_READER_SETTINGS.font_weight),
		getAppSettingNumber("font_size", DEFAULT_READER_SETTINGS.font_size),
		getAppSettingNumber(
			"letter_spacing",
			DEFAULT_READER_SETTINGS.letter_spacing,
		),
		getAppSettingNumber(
			"reticle_offset",
			DEFAULT_READER_SETTINGS.reticle_offset,
		),
		getAppSettingNumber("context_lines", DEFAULT_READER_SETTINGS.context_lines),
		getAppSetting("irlen_tint"),
		getAppSetting("text_clarity"),
	]);

	const fontFamily =
		fontFamilyRaw !== null && fontFamilyRaw.trim().length > 0
			? fontFamilyRaw.trim()
			: DEFAULT_READER_SETTINGS.font_family;

	return {
		default_starting_wpm: clampWpm(wpm),
		chunk_size: clampChunkSizeValue(chunkSize),
		highlight_mode: normalizeHighlightMode(highlightModeRaw),
		show_on_pause: showOnPauseRaw === "true",
		font_family: fontFamily,
		font_weight: clampFontWeightValue(fontWeight),
		font_size: clampFontSizeValue(fontSize),
		letter_spacing: clampLetterSpacingValue(letterSpacing),
		reticle_offset: clampReticleOffsetValue(reticleOffset),
		context_lines: clampContextLinesValue(contextLines),
		irlen_tint: normalizeIrlenTint(irlenTintRaw),
		text_clarity: normalizeTextClarity(textClarityRaw),
	};
}

export async function saveReaderSetting<K extends keyof ReaderSettings>(
	key: K,
	value: ReaderSettings[K],
): Promise<void> {
	let serialized: string;
	switch (key) {
		case "default_starting_wpm":
			serialized = String(
				Number.isFinite(value as number)
					? clampWpm(value as number)
					: DEFAULT_READER_SETTINGS.default_starting_wpm,
			);
			break;
		case "chunk_size":
			serialized = String(clampChunkSizeValue(value as number));
			break;
		case "highlight_mode":
			serialized = normalizeHighlightMode(String(value));
			break;
		case "show_on_pause":
			serialized = value ? "true" : "false";
			break;
		case "font_family": {
			const trimmed = String(value).trim();
			serialized =
				trimmed.length > 0 ? trimmed : DEFAULT_READER_SETTINGS.font_family;
			break;
		}
		case "font_weight":
			serialized = String(clampFontWeightValue(value as number));
			break;
		case "font_size":
			serialized = String(clampFontSizeValue(value as number));
			break;
		case "letter_spacing":
			serialized = String(clampLetterSpacingValue(value as number));
			break;
		case "reticle_offset":
			serialized = String(clampReticleOffsetValue(value as number));
			break;
		case "context_lines":
			serialized = String(clampContextLinesValue(value as number));
			break;
		case "irlen_tint":
			serialized = normalizeIrlenTint(String(value));
			break;
		case "text_clarity":
			serialized = normalizeTextClarity(String(value));
			break;
	}
	await setAppSetting(key, serialized);
}
