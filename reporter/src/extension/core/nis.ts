import { fold } from "../../shared/manuals.ts";
import type { ReportInput } from "../../shared/report.ts";

// What the extension reads off the NIS page: our mock Chameleon
// (chameleon/src/client/shell/Shell.tsx) and, as far as its page was seen
// (MOÚ's test NIS, 12/2026: the header and the left menu), the real one.
// A fact the page does not show is "" (unknown), never an error.

/** The text of the first of the selectors' elements that has any. */
function text(...selectors: string[]): string {
  for (const selector of selectors) {
    const found = (document.querySelector(selector)?.textContent ?? "").trim();
    if (found !== "") {
      return found;
    }
  }
  return "";
}

// Our UI is drawn for the mock; the real Chameleon draws itself bigger and
// sets the size on each form (18px at MOÚ), where our text is 15px.
const OWN_FONT_PX = 15;
/** The window with the dock under it, and some air (ui/Window.tsx). */
const OWN_HEIGHT_PX = 770;

/**
 * How much bigger our UI is drawn to sit in the NIS (styles.css zooms by
 * it): the real Chameleon's form font size over ours, as far as the screen
 * has room for the window; 1 in the mock.
 */
export function nisScale(): number {
  const form = document.querySelector("uwform");
  if (form === null) {
    return 1;
  }
  const size = Number.parseFloat(getComputedStyle(form).fontSize);
  const fits = window.innerHeight / OWN_HEIGHT_PX;
  return Number.isFinite(size)
    ? Math.max(1, Math.min(size / OWN_FONT_PX, fits, 1.5))
    : 1;
}

// The screen the user is on, for the manuals "Pro tuto obrazovku":
// Chameleon's active window (a patient card's module, else the window's
// title up to its details; in the real one its entry in the left menu),
// else the tab's title.
export function screenTitle(): string {
  const active = document.querySelector(".window.is-active");
  const title =
    active?.querySelector(".card__module")?.textContent ??
    active?.getAttribute("aria-label")?.split(" | ")[0] ??
    document.querySelector("#currentForm capt")?.textContent ??
    document.title;
  return title.trim();
}

export type NisFacts = Required<
  Pick<
    ReportInput,
    | "nisUser"
    | "nisRole"
    | "nisDepartment"
    | "nisVersion"
    | "patientName"
    | "patientBirthNumber"
    | "patientId"
  >
>;

/**
 * The logged-in user, role and department from the header's status
 * ("U5093(Lékař) | A-CHT | Exit"), the version ("verze programu 25-11-26
 * 2026112500000376"), and the open patient: the header's name ("Bez
 * pacienta" when none) and RČ ("5609210882 | B"), and the card number
 * ending the active window's name ("Karta Hukill Jesus 61").
 */
export function nisFacts(): NisFacts {
  const status =
    /^(?<user>[^\s(|]*)\((?<role>[^)]*)\) \| (?<department>[^\s|]*)/u.exec(
      text(".header__status > span:nth-child(2)", "#programUser"),
    )?.groups;
  const name = text(".header__name", "#patientName");
  return {
    nisUser: status?.user ?? "",
    nisRole: status?.role ?? "",
    nisDepartment: status?.department ?? "",
    nisVersion:
      /^verze programu\s+(.+)$/u.exec(
        text(".header__version > span", "#programCave"),
      )?.[1] ?? "",
    patientName: name === "Bez pacienta" ? "" : name,
    patientBirthNumber:
      /^\d{6}\/?\d{3,4}/u.exec(text(".header__rc"))?.[0] ?? "",
    patientId:
      /^Karta .+ (\d+)$/u.exec(
        text('.window-list__item[aria-current="true"] .window-list__name'),
      )?.[1] ?? "",
  };
}

// The manuals' audiences ("Určeno pro") each role prefers, best first; the
// roles folded (shared/manuals.ts).
const ROLE_AUDIENCES = new Map([
  ["lekar", ["Lékař", "Obecné"]],
  ["sestra", ["Sestra", "Obecné"]],
]);

/** The manuals' audiences the logged-in user's role prefers; none for an unknown role. */
export function userAudiences(): string[] {
  return ROLE_AUDIENCES.get(fold(nisFacts().nisRole)) ?? [];
}
