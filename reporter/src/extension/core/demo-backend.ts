import { browser } from "wxt/browser";

import type { ClientConfig } from "../../shared/config.ts";
import { type HintResponse, UNAVAILABLE } from "../../shared/hint.ts";
import {
  type ChunkText,
  fold,
  type Manual,
  manualsForScreen,
  type SearchResult,
} from "../../shared/manuals.ts";
import type { HintRequest } from "../../shared/report.ts";
import { DemoBadgeSchema, toggleDemoOrigin } from "./demo.ts";
import { type RuntimeMessage, RuntimeMessageSchema } from "./messages.ts";

// The demo build's background (demo.ts): it stands in for the server. The
// manuals are the starting ones (the CSV list and manuals/demo), put into
// the bundle by wxt.config.ts; the search and the hint match words, no
// model. A report gets a number and is dropped.

/** The starting manuals, as the server would hold them. */
export interface DemoData {
  manuals: Manual[];
  /** The Markdown manuals' rendered HTML. */
  html: { id: number; html: string }[];
  /** The manuals' text; `id` is the manual's. */
  chunks: (ChunkText & { id: number })[];
}

declare global {
  /** The demo build's manuals, null in every other build; set by wxt.config.ts. */
  const DEMO_MANUALS: DemoData | null;
}

const { manuals, html, chunks } = DEMO_MANUALS ?? {
  manuals: [],
  html: [],
  chunks: [],
};

const CONFIG: ClientConfig = {
  // Whisper needs the server; Chrome's own recognition does not.
  dictation: { whisper: false, google: true },
  attachments: true,
  hint: "open",
};

// How long the server's answers take, so the waiting states show.
const HINT_MS = 1400;
const REPORT_MS = 900;
const TICKET_MS = 1500;
/** The seeded demo reports (reporter/seed); ours count on from them. */
const SEEDED_REPORTS = 71;
const REPORTS_KEY = "demoReports";

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Folded words of 4+ letters, cut to four: "uložení" and "uložit" meet. */
function stems(text: string): Set<string> {
  return new Set(
    fold(text)
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length >= 4)
      .map((word) => word.slice(0, 4)),
  );
}

/** micromark's HTML as plain text. */
function plain(source: string): string {
  return source
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();
}

// The text around the first of the words (as the server's snippet).
function snippet(text: string, words: string[]): string {
  const folded = fold(text);
  const found = words
    .map((word) => folded.indexOf(word))
    .filter((index) => index !== -1);
  const at = found.length === 0 ? 0 : Math.min(...found);
  const start = at <= 40 ? 0 : text.indexOf(" ", at - 40) + 1;
  const cut = text.lastIndexOf(" ", at + 80);
  const end = at + 80 >= text.length || cut <= at ? text.length : cut;
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}

/** The manuals with every typed word in their title or in a chunk. */
function search(query: string): SearchResult[] {
  const needle = fold(query.trim());
  const words = needle.split(/[^a-z0-9]+/).filter((word) => word.length >= 2);
  if (words.length === 0) {
    return [];
  }
  return manuals
    .map(({ id, title }) => ({
      id,
      titleMatch: fold(title).includes(needle),
      hits: chunks
        .filter((chunk) => chunk.id === id)
        .filter(({ text }) => words.every((word) => fold(text).includes(word)))
        .map(({ anchor, label, text }) => ({
          anchor,
          label,
          snippet: snippet(text, words),
        })),
    }))
    .filter((result) => result.titleMatch || result.hits.length > 0)
    .sort((a, b) => Number(b.titleMatch) - Number(a.titleMatch));
}

/** A Markdown manual's section: from the heading with the id up to the next one. */
function sectionOf(manual: number, anchor: string): string {
  const page = html.find((rendered) => rendered.id === manual)?.html ?? "";
  const from = page.slice(Math.max(0, page.indexOf(`id="${anchor}"`)));
  const next = from.search(/<h[1-6] id="/);
  return next === -1 ? from : from.slice(0, next);
}

/**
 * Stems of the words reports are made of whatever they are about (the
 * form's starters among them), which name no manual's section.
 */
const COMPLAINT = stems(
  "nejde nefunguje nelze nemůžu nemohu chyba problém potřebuji prosím nevím " +
    "pomalé zamrzlo vyskočila špatné údaje návrh zlepšení",
);

// The manual's section whose words the report's text shares most (but for
// the words every report has; its heading counts twice; a section with
// steps, the screen's and the role's manuals a little more): the paragraph
// before its steps, and the steps. Without text, or with too little in
// common, no suggestion.
function hint({ message, pageTitle, audiences }: HintRequest): HintResponse {
  const typed = [...stems(message)].filter((stem) => !COMPLAINT.has(stem));
  const here = new Set(manualsForScreen(manuals, pageTitle).map((m) => m.id));
  const best = chunks
    .map((chunk) => ({
      chunk,
      manual: manuals.find((listed) => listed.id === chunk.id),
    }))
    // Not a manual's opening (before its first heading, or under its
    // title): that says what the manual is about, not what to do.
    .filter(
      ({ chunk, manual }) =>
        chunk.anchor !== "" && chunk.label !== manual?.title,
    )
    .map(({ chunk, manual }) => {
      const text = stems(chunk.text);
      const heading = stems(chunk.label);
      const shared = typed.filter((stem) => text.has(stem)).length;
      const section = sectionOf(chunk.id, chunk.anchor);
      return {
        chunk,
        manual,
        section,
        shared,
        score:
          shared +
          typed.filter((stem) => heading.has(stem)).length +
          (section.includes("<ol>") ? 0.5 : 0) +
          (here.has(chunk.id) ? 0.5 : 0) +
          (audiences.includes(manual?.audience ?? "") ? 0.25 : 0),
      };
    })
    .filter(({ shared }) => shared >= Math.min(2, typed.length))
    .sort((a, b) => b.score - a.score)[0];
  if (typed.length === 0 || best?.manual === undefined) {
    return { ...UNAVAILABLE, status: "none" };
  }
  const { chunk, manual, section } = best;
  const intro = /<p>([\s\S]*?)<\/p>/.exec(
    section.split(/<[ou]l>/)[0] ?? "",
  )?.[1];
  return {
    status: "hint",
    kind: "uzivatel",
    text:
      intro === undefined
        ? `Postup je v návodu „${manual.title}“, kapitola „${chunk.label}“.`
        : plain(intro),
    steps: [...section.matchAll(/<li>([\s\S]*?)<\/li>/g)]
      .map((item) => plain(item[1] ?? ""))
      .slice(0, 4),
    manuals: [
      {
        id: manual.id,
        title: manual.title,
        anchor: chunk.anchor,
        label: chunk.label,
        url: `/docs/${String(manual.id)}#${chunk.anchor}`,
      },
    ],
  };
}

/** The number of the next report, kept across the worker's restarts. */
async function nextReport(): Promise<number> {
  const stored = (await browser.storage.local.get(REPORTS_KEY))[REPORTS_KEY];
  const id = (Number.isInteger(stored) ? Number(stored) : SEEDED_REPORTS) + 1;
  await browser.storage.local.set({ [REPORTS_KEY]: id });
  return id;
}

/** What the server would answer (background.ts), from the built-in manuals. */
async function answer(message: RuntimeMessage) {
  switch (message.kind) {
    case "config":
      return CONFIG;
    case "manuals":
      return manuals;
    case "manual":
      return html.find(({ id }) => id === message.id) ?? null;
    case "search":
      return search(message.query);
    case "hint":
      await pause(HINT_MS);
      return hint(message.request);
    case "report":
      await pause(REPORT_MS);
      return { ok: true, id: await nextReport() };
    case "ticket":
      await pause(TICKET_MS);
      return { ticket: `T${String(message.id)}SD` };
    case "transcribe":
      return {
        ok: false,
        message: "Ukázka běží bez serveru, přepis řeči není dostupný.",
      };
    case "hintAbort":
    case "metrics":
      return undefined;
  }
}

/**
 * The demo's background: the toolbar button turns the demo on or off for
 * the tab's site (its badge says "ON"), and the content script's messages
 * are answered here.
 */
export function startDemoBackground(): void {
  function badge(tabId: number | undefined, on: boolean) {
    void browser.action.setBadgeText({ tabId, text: on ? "ON" : "" });
  }
  void browser.action.setBadgeBackgroundColor({ color: "#f8a841" });
  browser.action.onClicked.addListener((tab) => {
    // activeTab gives the clicked tab's URL; only web pages have our UI.
    const url = URL.parse(tab.url ?? "");
    if (url !== null && /^https?:$/.test(url.protocol)) {
      void toggleDemoOrigin(url.origin).then((on) => badge(tab.id, on));
    }
  });
  browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    const shown = DemoBadgeSchema.safeParse(raw);
    if (shown.success) {
      badge(sender.tab?.id, shown.data.on);
      return false;
    }
    const message = RuntimeMessageSchema.safeParse(raw);
    if (!message.success) {
      return false;
    }
    void answer(message.data).then(sendResponse, () => sendResponse(null));
    return true;
  });
}
