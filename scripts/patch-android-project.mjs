#!/usr/bin/env node
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

import {
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
	copyFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");

const INTENT_FILTER_START = "<!-- rsvp-reader:share-intent-filters:start -->";
const INTENT_FILTER_END = "<!-- rsvp-reader:share-intent-filters:end -->";
const PROGUARD_START = "# rsvp-reader:share-intent:start";
const PROGUARD_END = "# rsvp-reader:share-intent:end";

const REQUIRED_PERMISSIONS = [
	{
		name: "android.permission.INTERNET",
		tag: '    <uses-permission android:name="android.permission.INTERNET" />',
	},
	{
		name: "android.permission.READ_EXTERNAL_STORAGE",
		tag: '    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
	},
	{
		name: "android.permission.WRITE_EXTERNAL_STORAGE",
		tag: '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
	},
	{
		name: "android.permission.MANAGE_EXTERNAL_STORAGE",
		tag: '    <uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />',
	},
];

const INTENT_FILTERS_BLOCK = `${INTENT_FILTER_START}
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="application/epub+zip" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="application/pdf" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:mimeType="application/epub+zip" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:mimeType="application/pdf" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:mimeType="text/plain" />
            </intent-filter>
            ${INTENT_FILTER_END}`;

function parseTargetArg(argv) {
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--target" && i + 1 < argv.length) {
			return resolve(process.cwd(), argv[i + 1]);
		}
		if (arg.startsWith("--target=")) {
			return resolve(process.cwd(), arg.slice("--target=".length));
		}
	}
	return resolve(repoRoot, "src-tauri/gen/android");
}

function escapeRegExp(str) {
	return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function ensureXmlAttribute(openTag, attrName, attrValue) {
	const existingAttr = new RegExp(
		`\\b${escapeRegExp(attrName)}\\s*=\\s*"[^"]*"`,
	);
	if (existingAttr.test(openTag)) {
		return openTag.replace(existingAttr, `${attrName}="${attrValue}"`);
	}
	const closeMatch = openTag.match(/(\s*)(\/?>)$/);
	if (!closeMatch) {
		return openTag;
	}
	const idx = closeMatch.index ?? openTag.length;
	const indentMatch = openTag.match(/\n([ \t]+)android:/);
	const attrIndent = indentMatch ? `\n${indentMatch[1]}` : " ";
	return `${openTag.slice(0, idx)}${attrIndent}${attrName}="${attrValue}"${closeMatch[2]}`;
}

function patchPermissions(manifest) {
	const missingTags = REQUIRED_PERMISSIONS.filter(({ name }) => {
		const permRegex = new RegExp(
			`<uses-permission\\b[^>]*\\bandroid:name\\s*=\\s*"${escapeRegExp(name)}"`,
		);
		return !permRegex.test(manifest);
	}).map((p) => p.tag);

	if (missingTags.length === 0) {
		return manifest;
	}

	const appMatch = manifest.match(/<application\b/);
	if (!appMatch || appMatch.index === undefined) {
		throw new Error("Could not find <application> tag in AndroidManifest.xml");
	}
	const insertAt = appMatch.index;
	return `${manifest.slice(0, insertAt)}${missingTags.join("\n")}\n\n    ${manifest.slice(insertAt).replace(/^\s*/, "")}`;
}

function patchApplicationTag(manifest) {
	const appOpenMatch = manifest.match(/<application\b[\s\S]*?>/);
	if (!appOpenMatch || appOpenMatch.index === undefined) {
		throw new Error("Could not find <application> opening tag in AndroidManifest.xml");
	}
	const original = appOpenMatch[0];
	const updated = ensureXmlAttribute(
		original,
		"android:requestLegacyExternalStorage",
		"true",
	);
	if (updated === original) {
		return manifest;
	}
	return `${manifest.slice(0, appOpenMatch.index)}${updated}${manifest.slice(appOpenMatch.index + original.length)}`;
}

function patchMainActivity(manifest) {
	const activityTagRegex = /<activity\b[\s\S]*?>/g;
	let mainActivityOpen = null;
	let match;
	while ((match = activityTagRegex.exec(manifest)) !== null) {
		if (/android:name\s*=\s*"(?:\.|com\.rsvp\.reader\.)MainActivity"/.test(match[0])) {
			mainActivityOpen = match;
			break;
		}
	}
	if (!mainActivityOpen || mainActivityOpen.index === undefined) {
		throw new Error("Could not find .MainActivity in AndroidManifest.xml");
	}

	const originalOpen = mainActivityOpen[0];
	const updatedOpen = ensureXmlAttribute(
		originalOpen,
		"android:launchMode",
		"singleTask",
	);
	let patched = `${manifest.slice(0, mainActivityOpen.index)}${updatedOpen}${manifest.slice(mainActivityOpen.index + originalOpen.length)}`;

	const activityStartEnd = mainActivityOpen.index + updatedOpen.length;
	const closingRelIdx = patched.indexOf("</activity>", activityStartEnd);
	if (closingRelIdx === -1) {
		throw new Error("Could not find closing </activity> for .MainActivity");
	}

	const blockRegex = new RegExp(
		`${escapeRegExp(INTENT_FILTER_START)}[\\s\\S]*?${escapeRegExp(INTENT_FILTER_END)}`,
	);
	const insideActivity = patched.slice(activityStartEnd, closingRelIdx);
	if (blockRegex.test(insideActivity)) {
		const replacedInside = insideActivity.replace(
			blockRegex,
			INTENT_FILTERS_BLOCK,
		);
		patched = `${patched.slice(0, activityStartEnd)}${replacedInside}${patched.slice(closingRelIdx)}`;
	} else {
		const prefix = patched.slice(0, closingRelIdx).replace(/[ \t]*$/, "");
		const sep = prefix.endsWith("\n") ? "            " : "\n            ";
		patched = `${prefix}${sep}${INTENT_FILTERS_BLOCK}\n        ${patched.slice(closingRelIdx)}`;
	}

	return patched;
}

function patchProguard(proguardPath, trackedRules) {
	const block = `${PROGUARD_START}\n${trackedRules.trim()}\n${PROGUARD_END}`;
	const blockRegex = new RegExp(
		`${escapeRegExp(PROGUARD_START)}[\\s\\S]*?${escapeRegExp(PROGUARD_END)}`,
	);

	if (!existsSync(proguardPath)) {
		writeFileSync(proguardPath, `${block}\n`, "utf8");
		return;
	}

	const existing = readFileSync(proguardPath, "utf8");
	let next;
	if (blockRegex.test(existing)) {
		next = existing.replace(blockRegex, block);
	} else {
		const trimmed = existing.replace(/\s*$/, "");
		next = trimmed.length > 0 ? `${trimmed}\n\n${block}\n` : `${block}\n`;
	}
	if (next !== existing) {
		writeFileSync(proguardPath, next, "utf8");
	}
}

function main() {
	const targetDir = parseTargetArg(process.argv.slice(2));
	const manifestPath = resolve(targetDir, "app/src/main/AndroidManifest.xml");
	if (!existsSync(manifestPath)) {
		console.error(
			`Android project not initialized at ${targetDir}.\nMissing ${manifestPath}.\nRun "npx tauri android init --ci" (or "npm run android:init") first, then re-run "npm run android:patch".`,
		);
		process.exit(1);
	}

	const kotlinSrc = resolve(
		repoRoot,
		"src-tauri/android/kotlin/com/rsvp/reader/ShareIntentPlugin.kt",
	);
	const kotlinDst = resolve(
		targetDir,
		"app/src/main/java/com/rsvp/reader/ShareIntentPlugin.kt",
	);
	mkdirSync(dirname(kotlinDst), { recursive: true });
	copyFileSync(kotlinSrc, kotlinDst);

	const originalManifest = readFileSync(manifestPath, "utf8");
	let nextManifest = patchPermissions(originalManifest);
	nextManifest = patchApplicationTag(nextManifest);
	nextManifest = patchMainActivity(nextManifest);
	if (nextManifest !== originalManifest) {
		writeFileSync(manifestPath, nextManifest, "utf8");
	}

	const trackedProguardPath = resolve(
		repoRoot,
		"src-tauri/android/proguard-rules.pro",
	);
	const targetProguardPath = resolve(targetDir, "app/proguard-rules.pro");
	const trackedRules = readFileSync(trackedProguardPath, "utf8");
	patchProguard(targetProguardPath, trackedRules);

	console.log(`Patched Android Tauri v2 project at ${targetDir}`);
}

main();
