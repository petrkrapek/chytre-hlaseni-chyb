import { render } from "preact";
import { browser } from "wxt/browser";
import { createShadowRootUi } from "wxt/utils/content-script-ui/shadow-root";
import { defineContentScript } from "wxt/utils/define-content-script";
import { z } from "zod/v4";

import { HOST_MATCHES, isNisPage, UI_TAG } from "../core/config.ts";
import {
  DEMO,
  demoOnHere,
  onDemoOrigins,
  showDemoBadge,
} from "../core/demo.ts";
import { registerFonts } from "../core/fonts.ts";
import { rememberPage } from "../core/store.ts";
import { forwardMetrics } from "../core/transport.ts";
import { App } from "../ui/App.tsx";
import "../ui/styles.css";

// Ctrl+Shift+H hides or shows our UI in every NIS tab, so a demo can show
// the NIS without it first; recording goes on.
const HIDDEN_KEY = "uiHidden";
const HiddenSchema = z.boolean().catch(false);

// Mounts the report button into the page, isolated in a shadow root,
// forwards the recorder's metrics and keeps the page's facts for a report
// opened after the page broke.
export default defineContentScript({
  matches: HOST_MATCHES,
  cssInjectionMode: "ui",
  async main(ctx) {
    // The demo build runs on every site, and waits here until the toolbar
    // button turns it on for this one (core/demo.ts).
    if (DEMO) {
      await demoOnHere();
    } else if (!isNisPage()) {
      return;
    }
    registerFonts();
    forwardMetrics();
    rememberPage();
    const ui = await createShadowRootUi(ctx, {
      name: UI_TAG,
      position: "inline",
      anchor: "body",
      isolateEvents: true,
      onMount(container) {
        render(<App />, container);
        return container;
      },
      onRemove(container) {
        if (container !== undefined) {
          render(null, container);
        }
      },
    });

    // Hidden before mounting, so a hidden UI does not flash on load.
    const stored = await browser.storage.local.get(HIDDEN_KEY);
    let hidden = HiddenSchema.parse(stored[HIDDEN_KEY]);
    // The demo turned off again for this site by the toolbar button.
    let off = false;
    function apply() {
      ui.shadowHost.hidden = hidden || off;
    }
    apply();
    browser.storage.local.onChanged.addListener((changes) => {
      const change = changes[HIDDEN_KEY];
      if (change !== undefined) {
        hidden = HiddenSchema.parse(change.newValue);
        apply();
      }
    });
    if (DEMO) {
      showDemoBadge(true);
      onDemoOrigins((origins) => {
        off = !origins.includes(location.origin);
        apply();
        showDemoBadge(!off);
      });
    }
    // Capture on window: it works wherever focus is, ours included.
    ctx.addEventListener(
      window,
      "keydown",
      (event) => {
        const shortcut =
          event.code === "KeyH" && event.ctrlKey && event.shiftKey;
        if (!shortcut || event.metaKey || event.altKey) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        browser.storage.local
          .set({ [HIDDEN_KEY]: !hidden })
          .catch(() => undefined);
      },
      { capture: true },
    );
    ui.mount();
  },
});
