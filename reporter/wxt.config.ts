import { preact } from "@preact/preset-vite";
import { type ContentScriptEntrypoint, defineConfig } from "wxt";

import { HOST_MATCHES, SERVER_MATCH } from "./src/extension/core/config.ts";
import type { DemoData } from "./src/extension/core/demo-backend.ts";

// The demo build (`pnpm build:demo`: this mode, without the recorder; see
// src/extension/core/demo.ts): no server, on any site the user turns it on
// for. Built into dist/extension/chrome-mv3-demo.
const DEMO_MODE = "demo";
const DEMO_MATCHES = ["http://*/*", "https://*/*"];

/** The starting manuals as the server would import them (documents.ts). */
async function demoData(): Promise<DemoData> {
  const { readDocument, startingManuals } =
    await import("./src/server/documents.ts");
  const data: DemoData = { manuals: [], html: [], chunks: [] };
  for (const [index, { file, ...facts }] of (
    await startingManuals()
  ).entries()) {
    const id = index + 1;
    const read =
      file === null ? undefined : await readDocument(file.name, file.bytes);
    const document = read?.ok === true ? read.value : undefined;
    data.manuals.push({
      id,
      ...facts,
      format: document?.format ?? null,
      pages: document?.pages ?? null,
    });
    if (document !== undefined && document.html !== null) {
      data.html.push({ id, html: document.html });
    }
    for (const chunk of document?.chunks ?? []) {
      data.chunks.push({ id, ...chunk });
    }
  }
  return data;
}

// Dev: WXT leaves content scripts out of the manifest and has the background
// register them (chrome.scripting) once its websocket to the dev server opens
// and the server answers. That handshake happens once per service worker,
// never retried, and a hot-reloaded registration loses persistAcrossSessions,
// so after a Chrome restart (an update), a dev server started late or
// restarted, the page gets no content scripts and no error says so. Dev
// therefore declares them in the manifest, as the production build does.
let contentScripts: ContentScriptEntrypoint[] = [];

export default defineConfig({
  srcDir: "src/extension",
  outDir: "dist/extension",
  publicDir: "src/extension/public",
  imports: false,
  // Load the dev build as an unpacked extension into your own Chrome.
  webExt: { disabled: true },
  manifest: ({ mode }) => {
    const demo = mode === DEMO_MODE;
    return {
      name: demo ? "Nahlásit problém (ukázka)" : "Nahlásit problém",
      version: "0.1.0",
      description: demo
        ? "Ukázka vzhledu hlášení chyb v NIS. Nic nenahrává a nic neodesílá."
        : "Nahlášení chyby v NIS i se záznamem posledních minut práce.",
      host_permissions: demo ? [] : [SERVER_MATCH],
      // The dictation engine setting (core/store.ts) and the metrics' client
      // id (entrypoints/background.ts). The demo: the sites it is on for,
      // and the clicked tab's address for its toolbar button.
      permissions: demo ? ["storage", "activeTab"] : ["storage"],
      action: demo
        ? { default_title: "Zapnout nebo vypnout ukázku na této stránce" }
        : undefined,
      // The UI's font, registered on the NIS page (src/extension/core/fonts.ts).
      web_accessible_resources: [
        { resources: ["fonts/*.woff2"], matches: HOST_MATCHES },
      ],
    };
  },
  hooks: {
    "entrypoints:resolved": (_wxt, entrypoints) => {
      contentScripts = entrypoints.filter((e) => e.type === "content-script");
    },
    "build:manifestGenerated": (wxt, manifest) => {
      if (wxt.config.mode === DEMO_MODE) {
        // The reporter and what it loads (its styles, the fonts), on every
        // site: it waits there for the toolbar button.
        for (const entry of [
          ...(manifest.content_scripts ?? []),
          ...(manifest.web_accessible_resources ?? []),
        ]) {
          if (entry instanceof Object) {
            entry.matches = DEMO_MATCHES;
          }
        }
      }
      if (wxt.config.command !== "serve") {
        return;
      }
      // No css: reporter's styles go into its shadow root ("ui" mode).
      manifest.content_scripts = contentScripts.map(({ name, options }) => ({
        matches: options.matches ?? [],
        run_at: options.runAt,
        world: options.world,
        js: [`content-scripts/${name}.js`],
      }));
    },
    // WXT would also register the scripts and inject them twice. A changed
    // content script reloads the extension instead (then reload the NIS tab),
    // except when the background asks for its scripts on start, where a
    // reload would loop. Vite calls our listener before WXT's, synchronously.
    "server:started": (_wxt, server) => {
      let backgroundStarting = false;
      server.ws.on("wxt:background-initialized", () => {
        backgroundStarting = true;
        queueMicrotask(() => {
          backgroundStarting = false;
        });
      });
      server.reloadContentScript = () => {
        if (!backgroundStarting) {
          server.reloadExtension();
        }
      };
    },
  },
  vite: async ({ mode }) => ({
    plugins: [preact()],
    // Declared where they are read: core/demo.ts and core/demo-backend.ts.
    define: {
      DEMO_BUILD: JSON.stringify(mode === DEMO_MODE),
      DEMO_MANUALS: JSON.stringify(
        mode === DEMO_MODE ? await demoData() : null,
      ),
    },
    // Chrome refuses content scripts with some raw non-ASCII characters that
    // rrweb ships ("isn't UTF-8 encoded"); escape them all.
    build: { rolldownOptions: { output: { charset: "ascii" } } },
  }),
});
