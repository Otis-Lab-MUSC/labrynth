// Pavlovian settings: who each setting belongs to, what a fresh session starts with, and the check
// Start runs before it sends anything.
//
// Roles. The firmware plays CS+ trials on Cue 1 / Pump 1 and CS- trials on Cue 2 / Pump 2, and
// counterbalance swaps those pairs (PavlovianScheduler, `isCsMinus != pavCounterbalance`). It does
// not move the tones: each cue keeps its own frequency and pulse pattern, so a tone setting belongs
// to its speaker and shows under whichever trial type that speaker serves.
//
// Ranges mirror reacher's _VALUE_RANGES (api/routers/hardware.py). The backend refuses an
// out-of-range value, and every command sent before the refused one has already reached the board,
// so Start checks the whole set first. A field that cannot run at 0 starts blank.
// Erasable TS only: the tests import this file directly.

export type PavRole = "cs_plus" | "cs_minus";
export type PavGroup = PavRole | "shared";
export type CueNumber = 1 | 2;
type Owner = PavRole | "cue1" | "cue2" | "shared";

export interface PavField {
  label: string;
  min: number;
  max: number;
  /** True for a field that cannot run at 0: it starts blank and Start waits until it is set. */
  startsBlank: boolean;
  owner: Owner;
  /** Rendered as a checkbox (0/1). */
  bool?: boolean;
}

const MS = 600000;
const field = (label: string, min: number, max: number, owner: Owner, bool = false): PavField => ({
  label, min, max, owner, startsBlank: min > 0, ...(bool ? { bool } : {}),
});

export const PAV_FIELDS: Record<number, PavField> = {
  206: field("Reward chance (%)", 0, 100, "cs_plus"),
  207: field("Reward chance (%)", 0, 100, "cs_minus"),
  208: field("Trials", 0, 128, "cs_plus"),
  209: field("Trials", 0, 128, "cs_minus"),
  210: field("Cue 1 tone (Hz)", 1, 65535, "cue1"),
  211: field("Cue 2 tone (Hz)", 1, 65535, "cue2"),
  212: field("Counterbalance (swap CS+ and CS-)", 0, 1, "shared", true),
  213: field("Cue duration (ms)", 1, MS, "shared"),
  214: field("Trace interval (ms)", 0, MS, "shared"),
  215: field("Consumption window (ms)", 1, MS, "shared"),
  216: field("ITI mean (ms)", 1, MS, "shared"),
  217: field("ITI min (ms)", 0, MS, "shared"),
  218: field("ITI max (ms)", 1, MS, "shared"),
  219: field("Cue 2 pulse preset", 0, 65535, "cue2"),
  374: field("Cue 1 pulse on (ms, 0 = steady)", 0, 60000, "cue1"),
  375: field("Cue 1 pulse off (ms)", 0, 60000, "cue1"),
  384: field("Cue 2 pulse on (ms, 0 = steady)", 0, 60000, "cue2"),
  385: field("Cue 2 pulse off (ms)", 0, 60000, "cue2"),
};

export const ITI_ORDER = [217, 216, 218] as const;

/** The trial type a cue or pump serves. */
export function roleOfDevice(n: CueNumber, counterbalance: boolean): PavRole {
  return (n === 1) !== counterbalance ? "cs_plus" : "cs_minus";
}

/** The cue (and pump) a trial type plays on. */
export function cueOfRole(role: PavRole, counterbalance: boolean): CueNumber {
  return (role === "cs_plus") !== counterbalance ? 1 : 2;
}

/** A cue or pump card title; in Pavlovian it names the trial type the device serves. */
export function deviceTitle(kind: "Cue" | "Pump", n: CueNumber, paradigm: string | undefined, params: Record<number, number> | null | undefined): string {
  if (paradigm !== "pavlovian") return `${kind} ${n}`;
  return `${kind} ${n} (${roleOfDevice(n, params?.[212] === 1) === "cs_plus" ? "CS+" : "CS-"})`;
}

/**
 * True for a cue card setting the Pavlovian card owns. The firmware writes the cue frequency and
 * duration commands (371/372/381) into the Pavlovian tones and cue duration, so Start must not send
 * the cue cards' hidden values over what the tester set.
 */
export function pavOwnsDeviceParam(deviceKey: string, paramKey: string, paradigm: string | null | undefined): boolean {
  return paradigm === "pavlovian"
    && (deviceKey === "primaryCue" || deviceKey === "secondaryCue")
    && (paramKey === "frequency" || paramKey === "duration");
}

/** The card group a code shows in. Unknown codes go to the shared group. */
export function groupOfCode(code: number, counterbalance: boolean): PavGroup {
  const owner = PAV_FIELDS[code]?.owner ?? "shared";
  if (owner === "cue1") return roleOfDevice(1, counterbalance);
  if (owner === "cue2") return roleOfDevice(2, counterbalance);
  return owner;
}

/** Display label for a code; a code this table lacks falls back to the registry text. */
export function pavLabel(code: number, fallback?: string): string {
  return PAV_FIELDS[code]?.label ?? fallback ?? `Code ${code}`;
}

/**
 * Values for the codes the board offers: stored value first, then 0, or blank (absent) for a field
 * that cannot run at 0. Codes not offered are dropped.
 */
export function seedPavParams(offered: number[], stored: Record<number, number> | null): Record<number, number> {
  const next: Record<number, number> = {};
  for (const code of offered) {
    const kept = stored?.[code];
    if (kept !== undefined && kept !== null) next[code] = kept;
    else if (!PAV_FIELDS[code]?.startsBlank) next[code] = 0;
  }
  return next;
}

function cueArmed(owner: Owner, armed: { cue1: boolean; cue2: boolean }): boolean {
  if (owner === "cue1") return armed.cue1;
  if (owner === "cue2") return armed.cue2;
  return true;
}

export function pavFieldProblem(code: number, value: number | undefined, armed: { cue1: boolean; cue2: boolean }): string | null {
  const f = PAV_FIELDS[code];
  if (!f) return null;
  if (value === undefined || value === null || Number.isNaN(value)) {
    return cueArmed(f.owner, armed) ? `${f.label} is not set` : null;
  }
  if (value < f.min || value > f.max) return `${f.label} must be between ${f.min} and ${f.max}`;
  return null;
}

/** Trials the session will actually run: a trial type counts only if the cue it plays on is armed. */
function trialCount(params: Record<number, number>, armed: { cue1: boolean; cue2: boolean }): number {
  const cb = params[212] === 1;
  const on = (role: PavRole) => (cueOfRole(role, cb) === 1 ? armed.cue1 : armed.cue2);
  return (on("cs_plus") ? params[208] ?? 0 : 0) + (on("cs_minus") ? params[209] ?? 0 : 0);
}

/** Everything that would stop the board from taking the whole set. Empty means Start may send. */
export function pavStartProblems(
  params: Record<number, number>,
  armed: { cue1: boolean; cue2: boolean },
  offered: number[],
): string[] {
  const problems: string[] = [];
  for (const code of [...offered].sort((a, b) => a - b)) {
    const p = pavFieldProblem(code, params[code], armed);
    if (p) problems.push(p);
  }
  if (problems.length > 0) return withTrialCheck(problems, params, armed);
  const [min, mean, max] = ITI_ORDER.map((c) => params[c]);
  if (offered.includes(216) && !(min <= mean && mean <= max)) problems.push("ITI must satisfy min ≤ mean ≤ max");
  return withTrialCheck(problems, params, armed);
}

function withTrialCheck(problems: string[], params: Record<number, number>, armed: { cue1: boolean; cue2: boolean }): string[] {
  const total = trialCount(params, armed);
  if (total === 0) problems.push("No trials: arm a cue and give its trial type more than 0 trials");
  else if ((params[208] ?? 0) + (params[209] ?? 0) > 128) problems.push("CS+ and CS- trials together must be 128 or fewer");
  return problems;
}

/** The set Start sends, in code order, blanks skipped. Order matters once: 219 sets Cue 2's pulse, and 384/385 after it override it. */
export function pavStartCommands(params: Record<number, number>): [number, number][] {
  return Object.entries(params)
    .map(([c, v]) => [Number(c), v] as [number, number])
    .filter(([, v]) => v !== undefined && v !== null && !Number.isNaN(v))
    .sort(([a], [b]) => a - b);
}
