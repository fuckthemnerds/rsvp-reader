// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import fs from "node:fs";
import path from "node:path";
import { type Connect, defineConfig, type Plugin } from "vite";

function serveSqlJsWasmInDev(): Plugin {
	const wasmFile = path.resolve(
		process.cwd(),
		"node_modules/sql.js/dist/sql-wasm.wasm",
	);

	const attachWasmHandler = (middlewares: Connect.Server) => {
		middlewares.use((req, res, next) => {
			const cleanUrl = req.url?.split("?")[0];
			if (cleanUrl === "/sql-wasm.wasm" && fs.existsSync(wasmFile)) {
				res.setHeader("Content-Type", "application/wasm");
				res.end(fs.readFileSync(wasmFile));
				return;
			}
			next();
		});
	};

	return {
		name: "serve-sql-wasm-in-dev",
		configureServer(server) {
			attachWasmHandler(server.middlewares);
		},
		configurePreviewServer(server) {
			attachWasmHandler(server.middlewares);
		},
	};
}

export default defineConfig({
	plugins: [serveSqlJsWasmInDev()],
});
