import { getAppSetting, setAppSetting } from "../storage/db";
import { showConfirmDialog, showPromptDialog } from "./dialog";

export type SyncFolderVariant = "sidebar" | "hub";

export interface SyncFolderControlOptions {
	readonly variant: SyncFolderVariant;
	readonly dialogContainer: HTMLElement;
	readonly onBrowseSyncFolder?: () => Promise<string | null>;
	readonly onSaveSyncFolder?: (path: string) => Promise<void> | void;
	readonly onAfterChange?: () => void;
}

export interface SyncFolderControlHandle {
	readonly element: HTMLElement;
	destroy(): void;
}

type SyncFolderBroadcast =
	| { readonly kind: "path"; readonly path: string }
	| { readonly kind: "locked"; readonly locked: boolean };

const syncFolderSubscribers = new Set<(event: SyncFolderBroadcast) => void>();

function broadcastSyncFolderChange(event: SyncFolderBroadcast): void {
	for (const listener of syncFolderSubscribers) {
		listener(event);
	}
}

let mockDirectoryPicker: (() => Promise<string | null>) | null = null;

export function setMockDirectoryPicker(
	fn: (() => Promise<string | null>) | null,
): void {
	mockDirectoryPicker = fn;
}

/**
 * Directory picker dialog helper.
 * Attempts Tauri dialog plugin, Tauri invoke, or falls back to in-app prompt.
 */
export async function pickSyncDirectory(
	doc?: Document,
): Promise<string | null> {
	if (mockDirectoryPicker) {
		return await mockDirectoryPicker();
	}

	if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
		try {
			const dialogMod = (await import("@tauri-apps/plugin-dialog")) as {
				open?: (options: {
					title?: string;
					directory?: boolean;
					multiple?: boolean;
				}) => Promise<string | string[] | null>;
			};
			if (typeof dialogMod?.open === "function") {
				const res = await dialogMod.open({
					title: "Select Syncthing Sync Folder",
					directory: true,
					multiple: false,
				});
				if (typeof res === "string") return res;
				if (Array.isArray(res) && res.length > 0 && typeof res[0] === "string")
					return res[0];
				return null;
			}
		} catch {
			// ignore
		}
	}

	if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
		try {
			const coreMod = await import("@tauri-apps/api/core");
			if (typeof coreMod?.invoke === "function") {
				const res = await coreMod.invoke<string | string[] | null>(
					"plugin:dialog|open",
					{
						options: {
							title: "Select Syncthing Sync Folder",
							directory: true,
							multiple: false,
						},
					},
				);
				if (typeof res === "string") return res;
				if (Array.isArray(res) && res.length > 0 && typeof res[0] === "string")
					return res[0];
			}
		} catch {
			// ignore
		}
	}

	if (typeof window !== "undefined" && "showDirectoryPicker" in window) {
		try {
			const handle = await (
				window as unknown as {
					showDirectoryPicker: () => Promise<{ name: string }>;
				}
			).showDirectoryPicker();
			if (handle?.name) return handle.name;
		} catch {
			return null;
		}
	}

	const documentObj =
		doc ?? (typeof document !== "undefined" ? document : null);
	if (documentObj) {
		return new Promise<string | null>((resolve) => {
			const input = documentObj.createElement("input");
			input.type = "file";
			input.setAttribute("webkitdirectory", "");
			input.setAttribute("directory", "");
			input.style.display = "none";

			input.addEventListener("change", () => {
				const file = input.files?.[0];
				input.remove();
				if (file) {
					const pathParts = file.webkitRelativePath.split("/");
					if (pathParts.length > 0 && pathParts[0]) {
						resolve(pathParts[0]);
						return;
					}
				}
				resolve(null);
			});

			documentObj.body?.append(input);
			try {
				input.click();
			} catch {
				input.remove();
				void showPromptDialog(documentObj, {
					title: "Syncthing Directory",
					message: "Enter Syncthing directory path:",
					placeholder: "/path/to/sync",
				}).then((res) => {
					resolve(res ? res.trim() : null);
				});
			}
		});
	}

	return null;
}

const VARIANT_CLASSES: Readonly<
	Record<
		SyncFolderVariant,
		{
			readonly section: string;
			readonly label: string;
			readonly row: string;
			readonly input: string;
			readonly placeholder: string;
			readonly browse: string;
			readonly save: string;
			readonly lock: string;
		}
	>
> = {
	sidebar: {
		section: "rsvp-sidebar-sync-section",
		label: "rsvp-sidebar-sync-label",
		row: "rsvp-sidebar-sync-row",
		input: "rsvp-sidebar-sync-input",
		placeholder: "Syncthing directory...",
		browse: "rsvp-sidebar-sync-browse",
		save: "rsvp-sidebar-sync-save",
		lock: "rsvp-sidebar-sync-lock",
	},
	hub: {
		section: "rsvp-hub-sync-folder-section",
		label: "rsvp-hub-sync-folder-label",
		row: "rsvp-hub-sync-folder-row",
		input: "rsvp-hub-input rsvp-sync-folder-input",
		placeholder: "Syncthing directory path...",
		browse: "rsvp-hub-btn rsvp-sync-folder-browse-btn",
		save: "rsvp-hub-btn rsvp-sync-folder-save-btn",
		lock: "rsvp-hub-btn rsvp-sync-folder-lock-btn",
	},
};

export function createSyncFolderControl(
	doc: Document,
	options: SyncFolderControlOptions,
): SyncFolderControlHandle {
	const classes = VARIANT_CLASSES[options.variant];
	let destroyed = false;
	let saveResetTimer: ReturnType<typeof setTimeout> | null = null;

	const section = doc.createElement("div");
	section.className = classes.section;
	if (options.variant === "sidebar") {
		section.style.padding = "0.75rem 1rem";
		section.style.borderTop = "1px solid var(--cds-border-subtle, #393939)";
	} else {
		section.style.marginTop = "0.75rem";
		section.style.marginBottom = "0.75rem";
	}

	const label = doc.createElement("label");
	label.className = classes.label;
	label.textContent = "Sync Folder";
	label.style.display = "block";
	label.style.fontSize = "0.75rem";
	label.style.fontWeight = "600";
	label.style.color = "var(--cds-text-secondary, #8d8d8d)";
	label.style.marginBottom =
		options.variant === "sidebar" ? "0.35rem" : "0.25rem";

	const row = doc.createElement("div");
	row.className = classes.row;

	const input = doc.createElement("input");
	input.type = "text";
	input.className = classes.input;
	input.placeholder = classes.placeholder;
	input.setAttribute("aria-label", "Sync Folder Path");
	input.style.flex = "1";
	input.style.minWidth = "0";
	input.style.background = "var(--cds-field, #262626)";
	input.style.color = "var(--cds-text-primary, #f4f4f4)";
	if (options.variant === "sidebar") {
		input.style.padding = "0.25rem 0.5rem";
		input.style.fontSize = "0.85rem";
		input.style.border = "1px solid var(--cds-border-subtle, #393939)";
	}

	const browseBtn = doc.createElement("button");
	browseBtn.type = "button";
	browseBtn.className = classes.browse;
	browseBtn.textContent = "Browse";
	browseBtn.setAttribute("aria-label", "Browse sync directory");
	browseBtn.title = "Browse sync directory";

	const saveBtn = doc.createElement("button");
	saveBtn.type = "button";
	saveBtn.className = classes.save;
	saveBtn.textContent = "Save";
	saveBtn.setAttribute("aria-label", "Save sync folder");
	saveBtn.title = "Save sync folder";

	const lockBtn = doc.createElement("button");
	lockBtn.type = "button";
	lockBtn.className = classes.lock;
	lockBtn.setAttribute("aria-label", "Lock sync folder");
	lockBtn.title = "Lock sync folder";
	lockBtn.textContent = "🔓";

	let isLocked = false;
	const updateLockState = () => {
		input.disabled = isLocked;
		browseBtn.disabled = isLocked;
		saveBtn.disabled = isLocked;
		if (isLocked) {
			lockBtn.setAttribute("aria-label", "Unlock sync folder");
			lockBtn.title = "Unlock sync folder";
			lockBtn.textContent = "🔒";
			lockBtn.classList.add("is-locked");
		} else {
			lockBtn.setAttribute("aria-label", "Lock sync folder");
			lockBtn.title = "Lock sync folder";
			lockBtn.textContent = "🔓";
			lockBtn.classList.remove("is-locked");
		}
	};

	const onBroadcast = (event: SyncFolderBroadcast) => {
		if (destroyed) return;
		if (event.kind === "path") {
			input.value = event.path;
		} else {
			isLocked = event.locked;
			updateLockState();
		}
	};
	syncFolderSubscribers.add(onBroadcast);

	void getAppSetting("sync_folder_locked").then((stored) => {
		if (destroyed) return;
		isLocked = stored === "true";
		updateLockState();
	});

	void getAppSetting("sync_folder").then((stored) => {
		if (destroyed) return;
		if (stored) input.value = stored;
	});

	browseBtn.addEventListener("click", async () => {
		if (isLocked) return;
		const selected = options.onBrowseSyncFolder
			? await options.onBrowseSyncFolder()
			: await pickSyncDirectory(doc);
		if (selected) {
			input.value = selected;
			await setAppSetting("sync_folder", selected);
			await options.onSaveSyncFolder?.(selected);
			broadcastSyncFolderChange({ kind: "path", path: selected });
			options.onAfterChange?.();
		}
	});

	saveBtn.addEventListener("click", async () => {
		if (isLocked) return;
		const val = input.value.trim();
		saveBtn.disabled = true;
		saveBtn.textContent = "Saving…";
		try {
			await setAppSetting("sync_folder", val);
			await options.onSaveSyncFolder?.(val);
			broadcastSyncFolderChange({ kind: "path", path: val });
			saveBtn.textContent = "Saved!";
			if (saveResetTimer !== null) clearTimeout(saveResetTimer);
			saveResetTimer = setTimeout(() => {
				saveResetTimer = null;
				if (destroyed) return;
				saveBtn.disabled = isLocked;
				saveBtn.textContent = "Save";
				options.onAfterChange?.();
			}, 800);
		} catch {
			saveBtn.disabled = isLocked;
			saveBtn.textContent = "Save";
		}
	});

	lockBtn.addEventListener("click", () => {
		if (!isLocked) {
			showConfirmDialog(options.dialogContainer, {
				title: "Lock Syncthing Folder?",
				message:
					"Locking the Syncthing folder prevents accidental changes to your sync path. You can unlock it at any time.",
				confirmText: "Lock Folder",
				confirmVariant: "primary",
				onConfirm: async () => {
					isLocked = true;
					updateLockState();
					await setAppSetting("sync_folder_locked", "true");
					broadcastSyncFolderChange({ kind: "locked", locked: true });
				},
			});
		} else {
			showConfirmDialog(options.dialogContainer, {
				title: "Unlock Syncthing Folder?",
				message:
					"Are you sure you want to unlock the sync folder? This will allow editing or changing the synchronization directory.",
				confirmText: "Unlock Folder",
				confirmVariant: "primary",
				onConfirm: async () => {
					isLocked = false;
					updateLockState();
					await setAppSetting("sync_folder_locked", "false");
					broadcastSyncFolderChange({ kind: "locked", locked: false });
				},
			});
		}
	});

	row.append(input, browseBtn, saveBtn, lockBtn);
	section.append(label, row);

	return {
		element: section,
		destroy(): void {
			destroyed = true;
			if (saveResetTimer !== null) {
				clearTimeout(saveResetTimer);
				saveResetTimer = null;
			}
			syncFolderSubscribers.delete(onBroadcast);
			section.remove();
		},
	};
}
