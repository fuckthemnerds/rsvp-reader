/**
 * IBM Carbon Design System v11 SVG Icon Helpers.
 *
 * Provides scalable, crisp 16x16 and 20x20 SVG icons for UI actions.
 */

const SVG_NS = "http://www.w3.org/2000/svg";

function createSvg(
	width: number,
	height: number,
	viewBox: string,
	pathData: string,
): SVGSVGElement {
	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("width", String(width));
	svg.setAttribute("height", String(height));
	svg.setAttribute("viewBox", viewBox);
	svg.setAttribute("fill", "currentColor");
	svg.setAttribute("aria-hidden", "true");
	svg.style.display = "inline-block";
	svg.style.verticalAlign = "middle";
	svg.style.flexShrink = "0";

	const path = document.createElementNS(SVG_NS, "path");
	path.setAttribute("d", pathData);
	svg.append(path);
	return svg;
}

/** Carbon Menu / Hamburger 20px */
export function iconMenu(): SVGSVGElement {
	return createSvg(20, 20, "0 0 32 32", "M4 6h24v2H4zm0 9h24v2H4zm0 9h24v2H4z");
}

/** Carbon Dashboard / Analytics 20px */
export function iconDashboard(): SVGSVGElement {
	return createSvg(
		20,
		20,
		"0 0 32 32",
		"M4 4h10v10H4zm14 0h10v6H18zm0 10h10v14H18zM4 18h10v10H4z",
	);
}

/** Carbon Folder / Catalog 20px */
export function iconLibrary(): SVGSVGElement {
	return createSvg(
		20,
		20,
		"0 0 32 32",
		"M28 6H16.4l-3.7-4H4C2.9 2 2 2.9 2 4v24c0 1.1.9 2 2 2h24c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 22H4V4h7.6l3.7 4H28v20z",
	);
}

/** Carbon Document / Context 20px */
export function iconContext(): SVGSVGElement {
	return createSvg(
		20,
		20,
		"0 0 32 32",
		"M25.7 9.3l-7-7c-.2-.2-.4-.3-.7-.3H8c-1.1 0-2 .9-2 2v24c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V10c0-.3-.1-.5-.3-.7zM18 4.4l5.6 5.6H18V4.4zM24 28H8V4h8v7c0 .6.4 1 1 1h7v16zM12 18h8v2h-8zm0 4h8v2h-8zm0-8h4v2h-4z",
	);
}

/** Carbon Text Formatting / Typography 20px */
export function iconTypography(): SVGSVGElement {
	return createSvg(
		20,
		20,
		"0 0 32 32",
		"M27 7V5H5v2h10v20h2V7h10zm-7 8v-2H9v2h4.5v12h2V15H20z",
	);
}

/** Carbon Fullscreen 20px */
export function iconFullscreen(): SVGSVGElement {
	return createSvg(
		20,
		20,
		"0 0 32 32",
		"M26 4H18v2h6.6L16 14.6l1.4 1.4L26 7.4V14h2V6c0-1.1-.9-2-2-2zm-12 22H7.4L16 17.4l-1.4-1.4L6 24.6V18H4v8c0 1.1.9 2 2 2h8v-2z",
	);
}

/** Carbon Fullscreen Exit 20px */
export function iconFullscreenExit(): SVGSVGElement {
	return createSvg(
		20,
		20,
		"0 0 32 32",
		"M18 14h8v-2h-6.6L28 3.4 26.6 2 18 10.6V4h-2v8c0 1.1.9 2 2 2zm-4 4H6v2h6.6L4 28.6 5.4 30 14 21.4V28h2v-8c0-1.1-.9-2-2-2z",
	);
}

/** Carbon Close 16px */
export function iconClose(): SVGSVGElement {
	return createSvg(
		16,
		16,
		"0 0 32 32",
		"M24 9.4L22.6 8 16 14.6 9.4 8 8 9.4l6.6 6.6L8 22.6 9.4 24l6.6-6.6 6.6 6.6 1.4-1.4-6.6-6.6L24 9.4z",
	);
}

/** Carbon Add / Plus 16px */
export function iconAdd(): SVGSVGElement {
	return createSvg(16, 16, "0 0 32 32", "M17 15V7h-2v8H7v2h8v8h2v-8h8v-2h-8z");
}

/** Carbon Subtract / Minus 16px */
export function iconSubtract(): SVGSVGElement {
	return createSvg(16, 16, "0 0 32 32", "M7 15h18v2H7z");
}

/** Carbon Upload 16px */
export function iconUpload(): SVGSVGElement {
	return createSvg(
		16,
		16,
		"0 0 32 32",
		"M26 24v4H6v-4H4v4c0 1.1.9 2 2 2h20c1.1 0 2-.9 2-2v-4h-2zm-11-8.6l-4.3 4.3-1.4-1.4 6.7-6.7 6.7 6.7-1.4 1.4-4.3-4.3V2h-2v13.4z",
	);
}

/** Carbon Link / Web Clip 16px */
export function iconLink(): SVGSVGElement {
	return createSvg(
		16,
		16,
		"0 0 32 32",
		"M26 18h-2c-.6 0-1-.4-1-1v-6.6l-9.3 9.3c-.4.4-1 .4-1.4 0-.4-.4-.4-1 0-1.4L21.6 9H15c-.6 0-1-.4-1-1V6c0-.6.4-1 1-1h11c.6 0 1 .4 1 1v11c0 .6-.4 1-1 1zM28 26H4V4h10V2H4C2.9 2 2 2.9 2 4v22c0 1.1.9 2 2 2h24c1.1 0 2-.9 2-2V16h-2v10z",
	);
}

/** Carbon Trash / Delete 16px */
export function iconTrash(): SVGSVGElement {
	return createSvg(
		16,
		16,
		"0 0 32 32",
		"M12 12h2v12h-2zm6 0h2v12h-2zm6-6h-5V4c0-1.1-.9-2-2-2h-6c-1.1 0-2 .9-2 2v2H4v2h2v20c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8h2V6zm-13-2h6v2h-6V4zm11 24H8V8h16v20z",
	);
}

/** Carbon Arrow Left 16px */
export function iconArrowLeft(): SVGSVGElement {
	return createSvg(
		16,
		16,
		"0 0 32 32",
		"M14 26l1.4-1.4L7.8 17H28v-2H7.8l7.6-7.6L14 6 4 16l10 10z",
	);
}

/** Carbon Arrow Right 16px */
export function iconArrowRight(): SVGSVGElement {
	return createSvg(
		16,
		16,
		"0 0 32 32",
		"M18 6l-1.4 1.4 7.6 7.6H4v2h20.2l-7.6 7.6L18 26l10-10z",
	);
}

/** Carbon Checkmark 16px */
export function iconCheckmark(): SVGSVGElement {
	return createSvg(
		16,
		16,
		"0 0 32 32",
		"M13 24L4 15l1.4-1.4 7.6 7.6 13.6-13.6 1.4 1.4z",
	);
}

/** Carbon Notebook / Notes 20px */
export function iconNote(): SVGSVGElement {
	return createSvg(
		20,
		20,
		"0 0 32 32",
		"M26 4H6C4.9 4 4 4.9 4 6v20c0 1.1.9 2 2 2h20c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zM6 6h2v20H6V6zm20 20H10V6h16v20zM14 10h8v2h-8zm0 5h8v2h-8zm0 5h5v2h-5z",
	);
}

/** Carbon Download / Export 16px */
export function iconDownload(): SVGSVGElement {
	return createSvg(
		16,
		16,
		"0 0 32 32",
		"M26 24v4H6v-4H4v4c0 1.1.9 2 2 2h20c1.1 0 2-.9 2-2v-4h-2zm-9-5.4l4.3-4.3 1.4 1.4-6.7 6.7-6.7-6.7 1.4-1.4 4.3 4.3V2h2v16.6z",
	);
}

/** Carbon Edit / Pen 16px */
export function iconEdit(): SVGSVGElement {
	return createSvg(
		16,
		16,
		"0 0 32 32",
		"M2 26h5.2l14.1-14.1-5.2-5.2L2 20.8V26zm3-3.2v-1.6l11.1-11.1 1.6 1.6L6.6 22.8H5zM27.7 7.5c.4-.4.4-1.1 0-1.5l-3.7-3.7c-.4-.4-1.1-.4-1.5 0l-2.9 2.9 5.2 5.2 2.9-2.9z",
	);
}

/** Carbon Highlight Marker 16px */
export function iconHighlight(): SVGSVGElement {
	return createSvg(
		16,
		16,
		"0 0 32 32",
		"M2 27h28v2H2zM22.2 4.2l5.6 5.6-12.4 12.4H9.8v-5.6L22.2 4.2zm0 2.8l-10.4 10.4v2.8h2.8L25 9.8 22.2 7z",
	);
}

/** Carbon Play 20px */
export function iconPlay(): SVGSVGElement {
	return createSvg(20, 20, "0 0 32 32", "M11 8l14 8-14 8V8z");
}

/** Carbon Pause 20px */
export function iconPause(): SVGSVGElement {
	return createSvg(20, 20, "0 0 32 32", "M10 6h4v20h-4zm8 0h4v20h-4z");
}

/** Carbon Skip Back (Restart Paragraph) 20px */
export function iconSkipBack(): SVGSVGElement {
	return createSvg(20, 20, "0 0 32 32", "M8 6h3v20H8zm15 14l-9-6 9-6v12z");
}

/** Carbon Rewind (Previous Chunk) 20px */
export function iconRewind(): SVGSVGElement {
	return createSvg(20, 20, "0 0 32 32", "M16 8l-9 8 9 8V8zm11 0l-9 8 9 8V8z");
}

/** Carbon Fast Forward (Next Chunk) 20px */
export function iconFastForward(): SVGSVGElement {
	return createSvg(20, 20, "0 0 32 32", "M16 8v16l9-8-9-8zm-11 0v16l9-8-9-8z");
}

/** Carbon Skip Forward (Next Paragraph) 20px */
export function iconSkipForward(): SVGSVGElement {
	return createSvg(20, 20, "0 0 32 32", "M9 8l9 8-9 8V8zm12-2h3v20h-3z");
}
