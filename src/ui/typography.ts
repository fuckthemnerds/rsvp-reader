import type { Chunk } from "../engine/types";
import { clampWpm, DEFAULT_WPM } from "../engine/wpm";
import { getAppSetting, setAppSetting } from "../storage/db";
import type { ReaderSettings } from "../storage/settings";
import { showAlertDialog } from "./dialog";
import { iconClose, iconUpload } from "./icons";
import type { ViewportHandle } from "./viewport";

export type TextClarityMode = "subpixel" | "antialiased" | "auto";

export interface TypographyStudioOptions {
	readonly onSettingChange?: <K extends keyof ReaderSettings>(
		key: K,
		value: ReaderSettings[K],
	) => void;
	readonly initialDefaultStartingWpm?: number;
	readonly onDefaultStartingWpmChange?: (wpm: number) => void;
}

export interface TypographyStudio {
	readonly element: HTMLElement;
	applyPreset(name: string): void;
	setWeight(n: number): void;
	setFontFamily(name: string): void;
	setFontSize(px: number): void;
	setLetterSpacing(em: number): void;
	setReticleOffset(px: number): void;
	setContextLines(n: number): void;
	setContextLineCount(n: number): void;
	setContextChunks(
		previous?: Chunk | readonly Chunk[] | null,
		next?: Chunk | readonly Chunk[] | null,
	): void;
	setContext(
		previous?: Chunk | readonly Chunk[] | null,
		next?: Chunk | readonly Chunk[] | null,
	): void;
	setContextData(data?: {
		previous?: Chunk | readonly Chunk[] | null;
		next?: Chunk | readonly Chunk[] | null;
		count?: number;
	}): void;
	setIrlenOverlay(name: string): void;
	setOverlay(name: string): void;
	setIrlen(name: string): void;
	toggleIrlen(name: string): void;
	setTextClarity(mode: TextClarityMode): void;
	getTextClarity(): TextClarityMode;
	setDefaultStartingWpm(wpm: number): void;
	getDefaultStartingWpm(): number;
	applySettings(settings: Partial<ReaderSettings>): void;
	toggle(): boolean;
	open(): void;
	close(): void;
	openDrawer(): void;
	closeDrawer(): void;
	toggleDrawer(): boolean;
	isOpen(): boolean;
	getContextLineCount(): number;
	destroy(): void;
}

const FONT_STACKS: Readonly<Record<string, string>> = {
	"iA Writer Quattro":
		'"iA Writer Quattro", "IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
	"IBM Plex Sans":
		'"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
	"IBM Plex Mono": '"IBM Plex Mono", "Menlo", "DejaVu Sans Mono", monospace',
	Merriweather: '"Merriweather", Georgia, "Times New Roman", serif',
	C059: '"C059", "Century Schoolbook", Georgia, serif',
	Inglobal: '"Inglobal", "Helvetica Neue", Arial, sans-serif',
	Inter: '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif',
	"JetBrains Mono": '"JetBrains Mono", "Fira Code", "Cascadia Code", monospace',
	OpenDyslexic: '"OpenDyslexic", "Comic Sans MS", cursive',
};

const PRESETS: Readonly<
	Record<
		string,
		{
			readonly bg: string;
			readonly fg: string;
			readonly accent: string;
			readonly scheme: "dark" | "light";
		}
	>
> = {
	"Carbon (g100)": {
		bg: "#161616",
		fg: "#f4f4f4",
		accent: "#0f62fe",
		scheme: "dark",
	},
	"Carbon (g10)": {
		bg: "#f4f4f4",
		fg: "#161616",
		accent: "#0f62fe",
		scheme: "light",
	},
	"Pure Dark OLED": {
		bg: "#000000",
		fg: "#e6e6e6",
		accent: "#7aa2f7",
		scheme: "dark",
	},
	"Warm Espresso": {
		bg: "#1e1a17",
		fg: "#e8dcc8",
		accent: "#d4a373",
		scheme: "dark",
	},
	"Solarized Dark": {
		bg: "#002b36",
		fg: "#839496",
		accent: "#268bd2",
		scheme: "dark",
	},
	"Solarized Light": {
		bg: "#fdf6e3",
		fg: "#657b83",
		accent: "#268bd2",
		scheme: "light",
	},
	"Sepia Paper": {
		bg: "#f4ecd8",
		fg: "#5b4636",
		accent: "#8b5a2b",
		scheme: "light",
	},
	"E-Ink Contrast": {
		bg: "#ffffff",
		fg: "#000000",
		accent: "#000000",
		scheme: "light",
	},
	Nord: {
		bg: "#2e3440",
		fg: "#d8dee9",
		accent: "#88c0d0",
		scheme: "dark",
	},
	Gruvbox: {
		bg: "#282828",
		fg: "#ebdbb2",
		accent: "#fabd2f",
		scheme: "dark",
	},
};

const IRLLEN: Readonly<Record<string, string>> = {
	none: "",
	peach: "rgba(255, 218, 185, 0.15)",
	mint: "rgba(152, 251, 152, 0.15)",
	parchment: "rgba(245, 222, 179, 0.15)",
};

function normalizeChunks(
	value: Chunk | readonly Chunk[] | null | undefined,
): Chunk[] {
	if (value === null || value === undefined) return [];
	return Array.isArray(value) ? [...value] : [value as Chunk];
}

function clampWeight(value: number): number {
	if (!Number.isFinite(value)) return 400;
	const clamped = Math.min(800, Math.max(300, value));
	return 300 + Math.round((clamped - 300) / 25) * 25;
}

function clampLines(value: number): number {
	if (!Number.isFinite(value)) return 1;
	return Math.min(3, Math.max(1, Math.trunc(value)));
}

export function createTypographyStudio(
	viewport: ViewportHandle,
	options?: TypographyStudioOptions,
): TypographyStudio {
	const doc = viewport.element.ownerDocument ?? document;

	const root = viewport.element;
	root.style.flexDirection = "column";

	const contextAbove = doc.createElement("div");
	contextAbove.className = "rsvp-context-lines rsvp-context-lines--above";
	contextAbove.style.opacity = "0.22";

	const contextBelow = doc.createElement("div");
	contextBelow.className = "rsvp-context-lines rsvp-context-lines--below";
	contextBelow.style.opacity = "0.22";

	root.prepend(contextAbove);
	root.append(contextBelow);

	let open = false;
	let weight = 400;
	let contextLineCount = 1;
	let contextAboveChunks: Chunk[] = [];
	let contextBelowChunks: Chunk[] = [];
	let _irlen: string = "none";
	let defaultStartingWpm = Number.isFinite(options?.initialDefaultStartingWpm)
		? clampWpm(options?.initialDefaultStartingWpm ?? DEFAULT_WPM)
		: DEFAULT_WPM;
	let suppressPersist = false;
	let userModifiedClarity = false;

	const element = doc.createElement("section");
	element.className = "rsvp-typography-studio";
	element.setAttribute("aria-label", "Typography and settings studio");

	const header = doc.createElement("h2");
	const headerTitle = doc.createElement("span");
	headerTitle.textContent = "Typography & Display";

	const close = doc.createElement("button");
	close.className = "rsvp-typo-close";
	close.type = "button";
	close.title = "Close typography settings";
	close.setAttribute("aria-label", "Close settings");
	close.append(iconClose());
	close.addEventListener("click", () => closeStudio());

	header.append(headerTitle, close);
	element.append(header);

	// Group 1: Font & Typography
	const typoGroup = doc.createElement("div");
	typoGroup.className = "rsvp-typo-group";

	const typoGroupTitle = doc.createElement("div");
	typoGroupTitle.className = "rsvp-typo-group-title";
	typoGroupTitle.textContent = "FONT & WEIGHT";
	typoGroup.append(typoGroupTitle);

	const fontFamilyLabel = doc.createElement("label");
	fontFamilyLabel.textContent = "Font family";
	fontFamilyLabel.setAttribute("for", "rsvp-typo-font-family");
	const fontFamilySelect = doc.createElement("select");
	fontFamilySelect.id = "rsvp-typo-font-family";
	for (const family of Object.keys(FONT_STACKS)) {
		const option = doc.createElement("option");
		option.value = family;
		option.textContent = family;
		fontFamilySelect.append(option);
	}
	fontFamilySelect.value = "iA Writer Quattro";
	fontFamilySelect.addEventListener("change", () =>
		setFontFamily(fontFamilySelect.value),
	);
	typoGroup.append(fontFamilyLabel, fontFamilySelect);

	const customFontInput = doc.createElement("input");
	customFontInput.type = "file";
	customFontInput.accept = ".ttf,.otf,.woff2,font/ttf,font/otf,font/woff2";
	customFontInput.style.display = "none";
	customFontInput.addEventListener("change", async () => {
		const file = customFontInput.files?.[0];
		if (file && typeof FontFace !== "undefined") {
			try {
				const familyName = file.name
					.replace(/\.[^/.]+$/, "")
					.replace(/[^a-zA-Z0-9_-]/g, "_");
				const buffer = await file.arrayBuffer();
				const face = new FontFace(familyName, buffer);
				await face.load();
				doc.fonts?.add(face);
				const opt = doc.createElement("option");
				opt.value = familyName;
				opt.textContent = `${familyName} (local)`;
				fontFamilySelect.append(opt);
				fontFamilySelect.value = familyName;
				root.style.fontFamily = `"${familyName}", sans-serif`;
			} catch (err) {
				await showAlertDialog(element, {
					title: "Font Error",
					message: `Failed to load font: ${String(err)}`,
					variant: "error",
				});
			}
		}
	});

	const customFontBtn = doc.createElement("button");
	customFontBtn.className = "rsvp-typo-secondary-btn";
	customFontBtn.type = "button";
	customFontBtn.append(
		iconUpload(),
		doc.createTextNode(" Load Local Font (.ttf, .otf, .woff2)"),
	);
	customFontBtn.addEventListener("click", () => customFontInput.click());
	typoGroup.append(customFontBtn, customFontInput);

	const weightHeader = doc.createElement("div");
	weightHeader.className = "rsvp-slider-header";
	const weightLabel = doc.createElement("label");
	weightLabel.textContent = "Font weight (variable)";
	weightLabel.setAttribute("for", "rsvp-typo-weight");
	const weightVal = doc.createElement("span");
	weightVal.className = "rsvp-slider-val";
	weightVal.textContent = "400";
	weightHeader.append(weightLabel, weightVal);

	const weightInput = doc.createElement("input");
	weightInput.id = "rsvp-typo-weight";
	weightInput.type = "range";
	weightInput.min = "300";
	weightInput.max = "800";
	weightInput.step = "25";
	weightInput.value = "400";
	weightInput.addEventListener("input", () => {
		weightVal.textContent = weightInput.value;
		setWeight(Number(weightInput.value));
	});
	typoGroup.append(weightHeader, weightInput);

	const sizeRow = doc.createElement("div");
	sizeRow.className = "rsvp-typo-row-2col";

	const fontSizeGroup = doc.createElement("div");
	const fontSizeLabel = doc.createElement("label");
	fontSizeLabel.textContent = "Size (px)";
	fontSizeLabel.setAttribute("for", "rsvp-typo-font-size");
	const fontSizeInput = doc.createElement("input");
	fontSizeInput.id = "rsvp-typo-font-size";
	fontSizeInput.type = "number";
	fontSizeInput.min = "12";
	fontSizeInput.max = "120";
	fontSizeInput.value = "48";
	fontSizeInput.addEventListener("input", () =>
		setFontSize(Number(fontSizeInput.value)),
	);
	fontSizeGroup.append(fontSizeLabel, fontSizeInput);

	const spacingGroup = doc.createElement("div");
	const letterSpacingLabel = doc.createElement("label");
	letterSpacingLabel.textContent = "Spacing (em)";
	letterSpacingLabel.setAttribute("for", "rsvp-typo-letter-spacing");
	const letterSpacingInput = doc.createElement("input");
	letterSpacingInput.id = "rsvp-typo-letter-spacing";
	letterSpacingInput.type = "number";
	letterSpacingInput.min = "-0.1";
	letterSpacingInput.max = "0.5";
	letterSpacingInput.step = "0.01";
	letterSpacingInput.value = "0";
	letterSpacingInput.addEventListener("input", () =>
		setLetterSpacing(Number(letterSpacingInput.value)),
	);
	spacingGroup.append(letterSpacingLabel, letterSpacingInput);

	sizeRow.append(fontSizeGroup, spacingGroup);
	typoGroup.append(sizeRow);
	element.append(typoGroup);

	// Group 2: RSVP Alignment & Context
	const rsvpGroup = doc.createElement("div");
	rsvpGroup.className = "rsvp-typo-group";

	const rsvpGroupTitle = doc.createElement("div");
	rsvpGroupTitle.className = "rsvp-typo-group-title";
	rsvpGroupTitle.textContent = "RSVP RETICLE & CONTEXT";
	rsvpGroup.append(rsvpGroupTitle);

	const reticleRow = doc.createElement("div");
	reticleRow.className = "rsvp-typo-row-2col";

	const reticleSubGroup = doc.createElement("div");
	const reticleLabel = doc.createElement("label");
	reticleLabel.textContent = "Reticle offset (px)";
	reticleLabel.setAttribute("for", "rsvp-typo-reticle-offset");
	const reticleInput = doc.createElement("input");
	reticleInput.id = "rsvp-typo-reticle-offset";
	reticleInput.type = "number";
	reticleInput.min = "-40";
	reticleInput.max = "40";
	reticleInput.step = "1";
	reticleInput.value = "0";
	reticleInput.addEventListener("input", () =>
		setReticleOffset(Number(reticleInput.value)),
	);
	reticleSubGroup.append(reticleLabel, reticleInput);

	const contextSubGroup = doc.createElement("div");
	const contextLabel = doc.createElement("label");
	contextLabel.textContent = "Dimmed context";
	contextLabel.setAttribute("for", "rsvp-typo-context-lines");
	const contextSelect = doc.createElement("select");
	contextSelect.id = "rsvp-typo-context-lines";
	for (const count of [1, 2, 3]) {
		const option = doc.createElement("option");
		option.value = String(count);
		option.textContent = `${count} lines`;
		contextSelect.append(option);
	}
	contextSelect.value = "1";
	contextSelect.addEventListener("change", () =>
		setContextLines(Number(contextSelect.value)),
	);
	contextSubGroup.append(contextLabel, contextSelect);

	reticleRow.append(reticleSubGroup, contextSubGroup);
	rsvpGroup.append(reticleRow);

	const defaultWpmGroup = doc.createElement("div");
	const defaultWpmLabel = doc.createElement("label");
	defaultWpmLabel.textContent = "Default Starting WPM";
	defaultWpmLabel.setAttribute("for", "rsvp-typo-default-wpm");
	const defaultWpmInput = doc.createElement("input");
	defaultWpmInput.id = "rsvp-typo-default-wpm";
	defaultWpmInput.type = "number";
	defaultWpmInput.min = "50";
	defaultWpmInput.max = "1500";
	defaultWpmInput.step = "10";
	defaultWpmInput.value = String(defaultStartingWpm);
	defaultWpmInput.addEventListener("change", () => {
		const parsed = Number.parseInt(defaultWpmInput.value, 10);
		if (Number.isFinite(parsed)) {
			setDefaultStartingWpm(parsed);
		} else {
			defaultWpmInput.value = String(defaultStartingWpm);
		}
	});
	defaultWpmInput.addEventListener("input", () => {
		const parsed = Number.parseInt(defaultWpmInput.value, 10);
		if (Number.isFinite(parsed) && parsed >= 50 && parsed <= 1500) {
			setDefaultStartingWpm(parsed);
		}
	});
	defaultWpmGroup.append(defaultWpmLabel, defaultWpmInput);
	rsvpGroup.append(defaultWpmGroup);
	element.append(rsvpGroup);

	// Group 3: Irlen Overlays
	const themeGroup = doc.createElement("div");
	themeGroup.className = "rsvp-typo-group";

	const themeGroupTitle = doc.createElement("div");
	themeGroupTitle.className = "rsvp-typo-group-title";
	themeGroupTitle.textContent = "READING TINT OVERLAY";
	themeGroup.append(themeGroupTitle);

	const irlenLabel = doc.createElement("label");
	irlenLabel.textContent = "Irlen reading tint overlay";
	irlenLabel.setAttribute("for", "rsvp-typo-irlen");
	const irlenSelect = doc.createElement("select");
	irlenSelect.id = "rsvp-typo-irlen";
	for (const name of ["none", "peach", "mint", "parchment"]) {
		const option = doc.createElement("option");
		option.value = name;
		option.textContent = name.charAt(0).toUpperCase() + name.slice(1);
		irlenSelect.append(option);
	}
	irlenSelect.addEventListener("change", () =>
		setIrlenOverlay(irlenSelect.value),
	);
	themeGroup.append(irlenLabel, irlenSelect);
	element.append(themeGroup);

	// Group 4: Text Clarity & Rendering (Multi-Monitor Sharpness)
	const clarityGroup = doc.createElement("div");
	clarityGroup.className = "rsvp-typo-group";

	const clarityGroupTitle = doc.createElement("div");
	clarityGroupTitle.className = "rsvp-typo-group-title";
	clarityGroupTitle.textContent = "TEXT CLARITY & RENDERING";
	clarityGroup.append(clarityGroupTitle);

	const clarityLabel = doc.createElement("label");
	clarityLabel.textContent = "Text Clarity";
	clarityLabel.setAttribute("for", "rsvp-typo-clarity-select");

	const claritySelect = doc.createElement("select");
	claritySelect.id = "rsvp-typo-clarity-select";
	claritySelect.className = "rsvp-typo-select rsvp-typo-clarity-select";
	claritySelect.setAttribute("aria-label", "Text Clarity");

	const clarityOptions: Array<{ value: TextClarityMode; label: string }> = [
		{ value: "subpixel", label: "Subpixel (Crisp for 1080p / Standard DPI)" },
		{ value: "antialiased", label: "Grayscale (HiDPI / Retina)" },
		{ value: "auto", label: "System Auto" },
	];

	for (const opt of clarityOptions) {
		const option = doc.createElement("option");
		option.value = opt.value;
		option.textContent = opt.label;
		claritySelect.append(option);
	}

	claritySelect.value = "subpixel";
	claritySelect.addEventListener("change", () => {
		setTextClarity(claritySelect.value as TextClarityMode);
	});

	clarityGroup.append(clarityLabel, claritySelect);
	element.append(clarityGroup);

	function setRootVar(name: string, value: string): void {
		root.style.setProperty(name, value);
	}

	function renderContext(): void {
		const aboveLines = contextAboveChunks
			.slice(-contextLineCount)
			.map((chunk) => chunk.text);
		const belowLines = contextBelowChunks
			.slice(0, contextLineCount)
			.map((chunk) => chunk.text);
		contextAbove.textContent = aboveLines.join("\n");
		contextBelow.textContent = belowLines.join("\n");
	}

	function notifySettingChange<K extends keyof ReaderSettings>(
		key: K,
		value: ReaderSettings[K],
	): void {
		if (suppressPersist) return;
		options?.onSettingChange?.(key, value);
	}

	function setFontFamily(name: string): void {
		const trimmed = name.trim();
		const key = trimmed.length > 0 ? trimmed : "iA Writer Quattro";
		const stack = FONT_STACKS[key];
		if (stack !== undefined) {
			root.style.fontFamily = stack;
		} else {
			root.style.fontFamily = `"${key}", system-ui, sans-serif`;
		}
		if (Array.from(fontFamilySelect.options).some((opt) => opt.value === key)) {
			fontFamilySelect.value = key;
		}
		notifySettingChange("font_family", key);
	}

	function setWeight(n: number): void {
		weight = clampWeight(n);
		weightInput.value = String(weight);
		weightVal.textContent = String(weight);
		setRootVar("--rsvp-weight", String(weight));
		root.style.fontWeight = String(weight);
		root.style.fontVariationSettings = `'wght' ${weight}`;
		notifySettingChange("font_weight", weight);
	}

	function setFontSize(px: number): void {
		if (!Number.isFinite(px)) return;
		const size = Math.min(120, Math.max(12, px));
		fontSizeInput.value = String(size);
		root.style.setProperty("--rsvp-user-font-size", `${size}px`);
		root.style.setProperty("--rsvp-font-size", `${size}px`);
		doc.documentElement.style.setProperty("--rsvp-font-size", `${size}px`);
		notifySettingChange("font_size", size);
	}

	function setLetterSpacing(em: number): void {
		if (!Number.isFinite(em)) return;
		const value = Math.min(0.5, Math.max(-0.1, em));
		letterSpacingInput.value = String(value);
		root.style.letterSpacing = `${value}em`;
		notifySettingChange("letter_spacing", value);
	}

	function setReticleOffset(px: number): void {
		if (!Number.isFinite(px)) return;
		const value = Math.min(40, Math.max(-40, px));
		reticleInput.value = String(value);
		viewport.setReticleOffset(value);
		notifySettingChange("reticle_offset", value);
	}

	function setContextLines(n: number): void {
		contextLineCount = clampLines(n);
		contextSelect.value = String(contextLineCount);
		renderContext();
		notifySettingChange("context_lines", contextLineCount);
	}

	function setContextChunks(
		previous?: Chunk | readonly Chunk[] | null,
		next?: Chunk | readonly Chunk[] | null,
	): void {
		contextAboveChunks = normalizeChunks(previous ?? undefined);
		contextBelowChunks = normalizeChunks(next ?? undefined);
		renderContext();
	}

	function setIrlenOverlay(name: string): void {
		const normalized = name.trim().toLowerCase();
		const key =
			normalized === "peach" ||
			normalized === "mint" ||
			normalized === "parchment"
				? normalized
				: "none";
		_irlen = key;
		irlenSelect.value = key === "none" ? "none" : key;
		root.classList.remove(
			"rsvp-irlen-peach",
			"rsvp-irlen-mint",
			"rsvp-irlen-parchment",
		);
		if (key !== "none") root.classList.add(`rsvp-irlen-${key}`);
		if (IRLLEN[key] !== undefined && IRLLEN[key] !== "") {
			setRootVar("--rsvp-irlen", IRLLEN[key]);
		} else {
			root.style.removeProperty("--rsvp-irlen");
		}
		notifySettingChange("irlen_tint", key);
	}

	function setDefaultStartingWpm(wpm: number): void {
		if (!Number.isFinite(wpm)) return;
		const clamped = clampWpm(wpm);
		defaultStartingWpm = clamped;
		defaultWpmInput.value = String(clamped);
		if (!suppressPersist) {
			options?.onDefaultStartingWpmChange?.(clamped);
			notifySettingChange("default_starting_wpm", clamped);
		}
	}

	function applyPreset(name: string): void {
		const preset = PRESETS[name];
		if (preset === undefined) return;
		const docEl = doc.documentElement;
		docEl.style.colorScheme = preset.scheme;
		docEl.style.setProperty("--rsvp-bg", preset.bg);
		docEl.style.setProperty("--rsvp-fg", preset.fg);
		docEl.style.setProperty("--rsvp-accent", preset.accent);
		if (doc.body) {
			doc.body.style.backgroundColor = preset.bg;
			doc.body.style.color = preset.fg;
		}
		root.style.backgroundColor = "transparent";
		root.style.color = preset.fg;
		setRootVar("--rsvp-accent", preset.accent);
	}

	function openStudio(): void {
		open = true;
		element.classList.add("is-open");
	}

	function closeStudio(): void {
		open = false;
		element.classList.remove("is-open");
	}

	function toggleStudio(): boolean {
		if (open) closeStudio();
		else openStudio();
		return open;
	}

	let clarityMode: TextClarityMode = "subpixel";

	function setTextClarity(mode: TextClarityMode): void {
		const validMode: TextClarityMode =
			mode === "antialiased" || mode === "auto" ? mode : "subpixel";
		clarityMode = validMode;
		claritySelect.value = validMode;

		const classes = [
			"font-smoothing-subpixel",
			"font-smoothing-antialiased",
			"font-smoothing-auto",
		];
		root.classList.remove(...classes);
		doc.documentElement?.classList.remove(...classes);
		if (doc.body) doc.body.classList.remove(...classes);

		const activeClass = `font-smoothing-${validMode}`;
		root.classList.add(activeClass);
		doc.documentElement?.classList.add(activeClass);
		if (doc.body) doc.body.classList.add(activeClass);

		if (validMode === "subpixel") {
			root.style.setProperty("--rsvp-font-smoothing", "subpixel-antialiased");
			root.style.setProperty("--rsvp-moz-font-smoothing", "auto");
		} else if (validMode === "antialiased") {
			root.style.setProperty("--rsvp-font-smoothing", "antialiased");
			root.style.setProperty("--rsvp-moz-font-smoothing", "grayscale");
		} else {
			root.style.setProperty("--rsvp-font-smoothing", "auto");
			root.style.setProperty("--rsvp-moz-font-smoothing", "auto");
		}

		if (!suppressPersist) {
			userModifiedClarity = true;
			if (options?.onSettingChange) {
				options.onSettingChange("text_clarity", validMode);
			} else {
				void setAppSetting("text_clarity", validMode);
			}
		}
	}

	function applySettings(settings: Partial<ReaderSettings>): void {
		suppressPersist = true;
		try {
			if (settings.default_starting_wpm !== undefined) {
				setDefaultStartingWpm(settings.default_starting_wpm);
			}
			if (settings.font_family !== undefined) {
				setFontFamily(settings.font_family);
			}
			if (settings.font_weight !== undefined) {
				setWeight(settings.font_weight);
			}
			if (settings.font_size !== undefined) {
				setFontSize(settings.font_size);
			}
			if (settings.letter_spacing !== undefined) {
				setLetterSpacing(settings.letter_spacing);
			}
			if (settings.reticle_offset !== undefined) {
				setReticleOffset(settings.reticle_offset);
			}
			if (settings.context_lines !== undefined) {
				setContextLines(settings.context_lines);
			}
			if (settings.irlen_tint !== undefined) {
				setIrlenOverlay(settings.irlen_tint);
			}
			if (settings.text_clarity !== undefined) {
				userModifiedClarity = true;
				setTextClarity(settings.text_clarity);
			}
		} finally {
			suppressPersist = false;
		}
	}

	// Initial defaults — must not overwrite stored SQLite app_settings
	suppressPersist = true;
	try {
		setFontFamily("iA Writer Quattro");
		setWeight(400);
		setFontSize(48);
		setLetterSpacing(0);
		setReticleOffset(0);
		setContextLines(1);
		setIrlenOverlay("none");
		applyPreset("Carbon (g100)");
		setTextClarity("subpixel");
	} finally {
		suppressPersist = false;
	}

	void getAppSetting("text_clarity").then((stored) => {
		if (
			!userModifiedClarity &&
			(stored === "subpixel" ||
				stored === "antialiased" ||
				stored === "auto")
		) {
			suppressPersist = true;
			try {
				setTextClarity(stored);
			} finally {
				suppressPersist = false;
			}
		}
	});

	return {
		element,
		applyPreset,
		setWeight,
		setFontFamily,
		setFontSize,
		setLetterSpacing,
		setReticleOffset,
		setContextLines,
		setContextLineCount: setContextLines,
		setContextChunks,
		setContext: setContextChunks,
		setContextData: (data?: {
			previous?: Chunk | readonly Chunk[] | null;
			next?: Chunk | readonly Chunk[] | null;
			count?: number;
		}) => {
			if (data?.count !== undefined) setContextLines(data.count);
			setContextChunks(data?.previous, data?.next);
		},
		setIrlenOverlay,
		setOverlay: setIrlenOverlay,
		setIrlen: setIrlenOverlay,
		toggleIrlen: setIrlenOverlay,
		setTextClarity,
		getTextClarity: () => clarityMode,
		setDefaultStartingWpm,
		getDefaultStartingWpm: () => defaultStartingWpm,
		applySettings,
		toggle: toggleStudio,
		open: openStudio,
		close: closeStudio,
		openDrawer: openStudio,
		closeDrawer: closeStudio,
		toggleDrawer: toggleStudio,
		isOpen: () => open,
		getContextLineCount: () => contextLineCount,
		destroy: () => {
			contextAbove.remove();
			contextBelow.remove();
			element.remove();
		},
	};
}

/**
 * Creates and returns typography studio elements for embedding directly
 * inside the sidebar subpanel or standalone.
 */
export function createTypographyContent(
	viewport: ViewportHandle,
	options?: TypographyStudioOptions,
): {
	readonly element: HTMLElement;
	readonly studio: TypographyStudio;
} {
	const studio = createTypographyStudio(viewport, options);
	return {
		element: studio.element,
		studio,
	};
}
