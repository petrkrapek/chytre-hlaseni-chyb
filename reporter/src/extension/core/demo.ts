import { browser } from "wxt/browser";
import { z } from "zod/v4";

import { NIS_ORIGINS } from "./config.ts";

// The demo build (`pnpm build:demo`, wxt.config.ts): the extension's look on
// an NIS we could not develop against, e.g. the hospital's test Chameleon.
// It has no server and no recorder: nothing is recorded and nothing leaves
// the browser, the background answers from the manuals built into it
// (demo-backend.ts). It runs on the origins the user turned it on for with
// the toolbar button, the mock Chameleon's to start with.

declare global {
  /** Whether this is the demo build; set by wxt.config.ts. */
  const DEMO_BUILD: boolean;
}

/** Whether this is the demo build. */
export const DEMO: boolean = DEMO_BUILD;

const ORIGINS_KEY = "demoOrigins";
const OriginsSchema = z.array(z.string()).catch(NIS_ORIGINS);

/** The origins the demo is on for. */
export async function demoOrigins(): Promise<string[]> {
  const stored = await browser.storage.local.get(ORIGINS_KEY);
  return OriginsSchema.parse(stored[ORIGINS_KEY]);
}

/** Turns the demo on or off for `origin`; whether it is on now. */
export async function toggleDemoOrigin(origin: string): Promise<boolean> {
  const origins = await demoOrigins();
  const on = !origins.includes(origin);
  await browser.storage.local.set({
    [ORIGINS_KEY]: on
      ? [...origins, origin]
      : origins.filter((other) => other !== origin),
  });
  return on;
}

/** Calls `listener` with the origins whenever they change. */
export function onDemoOrigins(listener: (origins: string[]) => void): void {
  browser.storage.local.onChanged.addListener((changes) => {
    const change = changes[ORIGINS_KEY];
    if (change !== undefined) {
      listener(OriginsSchema.parse(change.newValue));
    }
  });
}

/**
 * Resolves once the demo is on for this page's site: at once, or when the
 * toolbar button turns it on.
 */
export async function demoOnHere(): Promise<void> {
  if (!(await demoOrigins()).includes(location.origin)) {
    await new Promise<void>((resolve) => {
      onDemoOrigins((origins) => {
        if (origins.includes(location.origin)) {
          resolve();
        }
      });
    });
  }
}

/** Content script -> background: the toolbar button's badge for its tab. */
export const DemoBadgeSchema = z.object({
  kind: z.literal("demoBadge"),
  on: z.boolean(),
});

/** Shows on the toolbar button whether the demo is on in this tab. */
export function showDemoBadge(on: boolean): void {
  const message: z.infer<typeof DemoBadgeSchema> = { kind: "demoBadge", on };
  browser.runtime.sendMessage(message).catch(() => undefined);
}
