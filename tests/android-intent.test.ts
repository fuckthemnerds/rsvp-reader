// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	getInitialSharedIntent,
	handleSharedIntentPayload,
	isValidSharedIntentPayload,
	readSharedFileBytes,
	registerSharedIntentListener,
	SHARED_INTENT_EVENT,
	type SharedIntentPayload,
} from "../src/app/shared-intent";

const repoRoot = resolve(__dirname, "..");

const SAMPLE_HTML = `<!DOCTYPE html>
<html>
<head><title>Shared Android Article</title></head>
<body>
  <article>
    <h1>Shared Android Article</h1>
    <p>Rapid Serial Visual Presentation accelerates comfortable mobile reading with a fixed pivot column.</p>
    <p>Paragraph and clause pauses provide cognitive breathing room between chunks.</p>
  </article>
</body>
</html>`;

const REALISTIC_TAURI_MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />

    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:theme="@style/Theme.App">
        <activity
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode"
            android:name=".MainActivity"
            android:label="@string/main_activity_title"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>
    </application>
</manifest>
`;

describe("Shared intent TypeScript bridge", () => {
	it("validates text and file payloads with isValidSharedIntentPayload", () => {
		expect(
			isValidSharedIntentPayload({
				kind: "text",
				text: "https://example.com",
				subject: "Read Later",
			}),
		).toBe(true);
		expect(
			isValidSharedIntentPayload({ kind: "text", text: "Highlighted excerpt" }),
		).toBe(true);
		expect(
			isValidSharedIntentPayload({
				kind: "file",
				path: "/data/cache/shared-imports/book.epub",
				filename: "book.epub",
				mime: "application/epub+zip",
				uri: "content://downloads/1",
			}),
		).toBe(true);

		expect(isValidSharedIntentPayload(null)).toBe(false);
		expect(isValidSharedIntentPayload("hello")).toBe(false);
		expect(isValidSharedIntentPayload({ kind: "other" })).toBe(false);
		expect(isValidSharedIntentPayload({ kind: "text", text: 123 })).toBe(false);
		expect(
			isValidSharedIntentPayload({ kind: "text", text: "ok", subject: 42 }),
		).toBe(false);
		expect(
			isValidSharedIntentPayload({ kind: "file", path: "/a", filename: "a" }),
		).toBe(false);
		expect(
			isValidSharedIntentPayload({
				kind: "file",
				path: "/a",
				filename: "a",
				mime: "application/pdf",
				uri: 99,
			}),
		).toBe(false);
	});

	it("returns null from getInitialSharedIntent outside Tauri and validates mocked IPC", async () => {
		expect(await getInitialSharedIntent()).toBeNull();

		const validPayload: SharedIntentPayload = {
			kind: "text",
			text: "https://example.org/rsvp",
		};
		const customInvoke = vi.fn(async () => validPayload);
		expect(await getInitialSharedIntent(customInvoke)).toEqual(validPayload);
		expect(customInvoke).toHaveBeenCalledWith("get_initial_shared_intent");

		const invalidInvoke = vi.fn(async () => ({ kind: "unknown" }));
		expect(await getInitialSharedIntent(invalidInvoke)).toBeNull();

		const failingInvoke = vi.fn(async () => {
			throw new Error("IPC error");
		});
		expect(await getInitialSharedIntent(failingInvoke)).toBeNull();
	});

	it("normalizes Uint8Array, ArrayBuffer, and number[] in readSharedFileBytes", async () => {
		await expect(readSharedFileBytes("/tmp/book.epub")).rejects.toThrow(
			"Tauri",
		);

		const u8Invoke = vi.fn(async () => new Uint8Array([1, 2, 3]));
		expect(
			Array.from(await readSharedFileBytes("/tmp/a.epub", u8Invoke)),
		).toEqual([1, 2, 3]);

		const ab = new Uint8Array([4, 5, 6]).buffer;
		const abInvoke = vi.fn(async () => ab);
		expect(
			Array.from(await readSharedFileBytes("/tmp/b.epub", abInvoke)),
		).toEqual([4, 5, 6]);

		const arrInvoke = vi.fn(async () => [7, 8, 9]);
		expect(
			Array.from(await readSharedFileBytes("/tmp/c.epub", arrInvoke)),
		).toEqual([7, 8, 9]);

		const badInvoke = vi.fn(async () => "not-binary");
		await expect(readSharedFileBytes("/tmp/d.epub", badInvoke)).rejects.toThrow(
			"Unexpected binary payload",
		);
	});

	it("routes URL, text+subject, and file intents via handleSharedIntentPayload", async () => {
		const onBook = vi.fn();
		const onImportBytes = vi.fn(async () => true);

		const urlHandled = await handleSharedIntentPayload(
			{ kind: "text", text: "https://example.com/rsvp" },
			{
				onBook,
				onImportBytes,
				fetchHtml: vi.fn(async () => SAMPLE_HTML),
			},
		);
		expect(urlHandled).toBe(true);
		expect(onBook).toHaveBeenCalledTimes(1);
		expect(onBook.mock.calls[0]?.[0]?.title).toContain(
			"Shared Android Article",
		);

		const textHandled = await handleSharedIntentPayload(
			{
				kind: "text",
				text: "First paragraph from Android share sheet.\n\nSecond paragraph for RSVP pacing.",
				subject: "Field Notes Subject",
			},
			{ onBook, onImportBytes },
		);
		expect(textHandled).toBe(true);
		expect(onBook).toHaveBeenCalledTimes(2);
		expect(onBook.mock.calls[1]?.[0]?.title).toBe("Field Notes Subject");

		expect(
			await handleSharedIntentPayload(
				{ kind: "text", text: "   " },
				{ onBook, onImportBytes },
			),
		).toBe(false);

		const fileBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
		const readFile = vi.fn(async () => fileBytes);
		const fileHandled = await handleSharedIntentPayload(
			{
				kind: "file",
				path: "/data/user/0/com.rsvp.reader/cache/shared-imports/book.epub",
				filename: "book.epub",
				mime: "application/epub+zip",
			},
			{ onBook, onImportBytes, readFile },
		);
		expect(fileHandled).toBe(true);
		expect(readFile).toHaveBeenCalledWith(
			"/data/user/0/com.rsvp.reader/cache/shared-imports/book.epub",
		);
		expect(onImportBytes).toHaveBeenCalledWith({
			bytes: fileBytes,
			filename: "book.epub",
			mime: "application/epub+zip",
		});

		expect(
			await handleSharedIntentPayload(
				{
					kind: "file",
					path: " ",
					filename: "empty.pdf",
					mime: "application/pdf",
				},
				{ onBook, onImportBytes, readFile },
			),
		).toBe(false);
	});

	it("subscribes to runtime shared-intent events safely via registerSharedIntentListener", async () => {
		expect(await registerSharedIntentListener(vi.fn())).toBeNull();

		let capturedHandler:
			| ((event: { readonly payload: unknown }) => void)
			| undefined;
		const unlistenSpy = vi.fn();
		const customListen = vi.fn(
			async (
				event: string,
				handler: (event: { readonly payload: unknown }) => void,
			) => {
				expect(event).toBe(SHARED_INTENT_EVENT);
				capturedHandler = handler;
				return unlistenSpy;
			},
		);
		const received: SharedIntentPayload[] = [];
		const unlisten = await registerSharedIntentListener((payload) => {
			received.push(payload);
		}, customListen);

		expect(unlisten).toBe(unlistenSpy);
		capturedHandler?.({ payload: { invalid: true } });
		capturedHandler?.({
			payload: { kind: "text", text: "Warm-start article" },
		});
		expect(received).toEqual([{ kind: "text", text: "Warm-start article" }]);

		unlisten?.();
		expect(unlistenSpy).toHaveBeenCalledTimes(1);
	});
});

describe("Android target patch script & repo contract", () => {
	const tempDirs: string[] = [];

	afterEach(() => {
		while (tempDirs.length > 0) {
			const dir = tempDirs.pop();
			if (dir) {
				rmSync(dir, { recursive: true, force: true });
			}
		}
	});

	it("patches Tauri v2 Android project idempotently while preserving FileProvider", () => {
		const tmpRoot = mkdtempSync(join(tmpdir(), "rsvp-android-patch-"));
		tempDirs.push(tmpRoot);
		const appMainDir = join(tmpRoot, "app/src/main");
		mkdirSync(appMainDir, { recursive: true });
		const manifestPath = join(appMainDir, "AndroidManifest.xml");
		writeFileSync(manifestPath, REALISTIC_TAURI_MANIFEST, "utf8");

		const scriptPath = resolve(repoRoot, "scripts/patch-android-project.mjs");
		execFileSync(process.execPath, [scriptPath, "--target", tmpRoot], {
			cwd: repoRoot,
			encoding: "utf8",
		});

		const kotlinDst = join(
			appMainDir,
			"java/com/rsvp/reader/ShareIntentPlugin.kt",
		);
		expect(existsSync(kotlinDst)).toBe(true);
		expect(readFileSync(kotlinDst, "utf8")).toBe(
			readFileSync(
				resolve(
					repoRoot,
					"src-tauri/android/kotlin/com/rsvp/reader/ShareIntentPlugin.kt",
				),
				"utf8",
			),
		);

		const patchedManifest = readFileSync(manifestPath, "utf8");
		expect(patchedManifest).toContain("androidx.core.content.FileProvider");
		expect(patchedManifest).toContain("android.permission.INTERNET");
		expect(patchedManifest).toContain(
			"android.permission.READ_EXTERNAL_STORAGE",
		);
		expect(patchedManifest).toContain(
			"android.permission.WRITE_EXTERNAL_STORAGE",
		);
		expect(patchedManifest).toContain(
			"android.permission.MANAGE_EXTERNAL_STORAGE",
		);
		expect(patchedManifest).toContain(
			'android:requestLegacyExternalStorage="true"',
		);
		expect(patchedManifest).toContain('android:launchMode="singleTask"');
		expect(patchedManifest).toContain("android.intent.action.SEND");
		expect(patchedManifest).toContain("android.intent.action.VIEW");
		expect(patchedManifest).toContain('android:mimeType="text/plain"');
		expect(patchedManifest).toContain(
			'android:mimeType="application/epub+zip"',
		);
		expect(patchedManifest).toContain('android:mimeType="application/pdf"');

		const proguardPath = join(tmpRoot, "app/proguard-rules.pro");
		expect(existsSync(proguardPath)).toBe(true);
		const patchedProguard = readFileSync(proguardPath, "utf8");
		expect(patchedProguard).toContain(
			"-keep class com.rsvp.reader.ShareIntentPlugin { *; }",
		);

		// Second execution must be byte-for-byte idempotent
		execFileSync(process.execPath, [scriptPath, "--target", tmpRoot], {
			cwd: repoRoot,
			encoding: "utf8",
		});
		expect(readFileSync(manifestPath, "utf8")).toBe(patchedManifest);
		expect(readFileSync(proguardPath, "utf8")).toBe(patchedProguard);
	});

	it("exits non-zero with helpful guidance when gen/android is missing", () => {
		const missingDir = mkdtempSync(join(tmpdir(), "rsvp-android-missing-"));
		tempDirs.push(missingDir);
		const scriptPath = resolve(repoRoot, "scripts/patch-android-project.mjs");

		let stderr = "";
		let exitStatus = 0;
		try {
			execFileSync(process.execPath, [scriptPath, "--target", missingDir], {
				cwd: repoRoot,
				encoding: "utf8",
			});
		} catch (err) {
			const e = err as { status?: number; stderr?: string };
			exitStatus = e.status ?? 1;
			stderr = e.stderr ?? "";
		}
		expect(exitStatus).not.toBe(0);
		expect(stderr).toContain("tauri android init");
	});

	it("maintains tracked Rust, capabilities, and Cargo contract for Android", () => {
		const libRs = readFileSync(
			resolve(repoRoot, "src-tauri/src/lib.rs"),
			"utf8",
		);
		expect(libRs).toContain("#[cfg(all(debug_assertions, desktop))]");
		expect(libRs).not.toContain("AndroidActivity");

		const caps = JSON.parse(
			readFileSync(
				resolve(repoRoot, "src-tauri/capabilities/default.json"),
				"utf8",
			),
		) as { platforms?: string[] };
		expect(caps.platforms).toEqual(
			expect.arrayContaining(["linux", "android"]),
		);

		const commandsToml = readFileSync(
			resolve(repoRoot, "src-tauri/permissions/commands.toml"),
			"utf8",
		);
		expect(commandsToml).toContain('"get_initial_shared_text"');
		expect(commandsToml).toContain('"get_initial_shared_intent"');
		expect(commandsToml).toContain('"read_shared_file"');

		const cargoToml = readFileSync(
			resolve(repoRoot, "src-tauri/Cargo.toml"),
			"utf8",
		);
		expect(cargoToml).toContain("default-features = false");
		expect(cargoToml).not.toContain("tray-icon");
	});
});
