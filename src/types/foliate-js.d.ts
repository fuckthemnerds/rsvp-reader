// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
declare module "foliate-js/epub.js" {
	export class EPUB {
		constructor(options: {
			loadText: (uri: string) => Promise<string | null>;
			loadBlob: (uri: string) => Promise<Blob | ArrayBuffer | null>;
			getSize: (uri: string) => number;
			sha1: (str: string) => Promise<string>;
		});
		init(): Promise<this>;
		sections?: { idref?: string }[];
		loadDocument(section: unknown): Promise<Document>;
		destroy(): void;
	}
}

declare module "foliate-js/epubcfi.js" {
	export interface CfiStep {
		readonly index: number;
		readonly id?: string | null;
		readonly offset?: number | null;
	}
	export type CfiPath = readonly CfiStep[];
	export interface RangeCfiParts {
		readonly parent: readonly CfiPath[];
		readonly start?: readonly CfiPath[];
		readonly end?: readonly CfiPath[];
	}
	export type ParsedFoliateCfi = readonly CfiPath[] | RangeCfiParts;

	export const isCFI: RegExp;
	export function joinIndir(...xs: string[]): string;
	export function parse(cfi: string): ParsedFoliateCfi;
	export function collapse(x: string, toEnd?: boolean): string;
	export function collapse(
		x: ParsedFoliateCfi,
		toEnd?: boolean,
	): ParsedFoliateCfi;
	export function compare(
		a: string | ParsedFoliateCfi,
		b: string | ParsedFoliateCfi,
	): number;
	export function fromRange(
		range: Range,
		filter?: (node: Node) => number,
	): string;
	export function toRange(
		doc: Document,
		parts: string | ParsedFoliateCfi,
		filter?: (node: Node) => number,
	): Range;
	export function fromElements(elements: Element[]): string[];
	export function toElement(
		doc: Document,
		parts: string | ParsedFoliateCfi,
	): Element;
}
