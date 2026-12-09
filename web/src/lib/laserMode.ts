// Laser mode: the board's config echo -> card fields, and the Pavlovian Start commands.
//
// The firmware answers laser commands with uppercase words (logParamChange "mode" INDEPENDENT /
// CONTINGENT, "trial_filter" CS_*, "laser_phase" REWARD / CUE); the backend's own rows for a sent
// command use lowercase ("mode", "trial_filter", "phase"). Both arrive as `config` records. The card
// keeps lowercase words, so every echo is mapped here rather than copied.
import { CMD } from "../generated/commandCodes";
import type { LaserUiState } from "../types";

export type LaserMode = LaserUiState["mode"];
export type LaserPhase = "reward" | "cue";

export const LASER_MODE_CODES = {
  contingent: CMD.LASER_MODE_CONTINGENT, independent: CMD.LASER_MODE_INDEPENDENT,
  rh_lever: CMD.LASER_TRIGGER_RH_ONLY, lh_lever: CMD.LASER_TRIGGER_LH_ONLY,
  cs_plus: CMD.PAV_LASER_CS_PLUS, cs_minus: CMD.PAV_LASER_CS_MINUS, cs_both: CMD.PAV_LASER_CS_BOTH,
} as const satisfies Record<LaserMode, number>;
export const LASER_PHASE_CODES = { reward: CMD.PAV_LASER_PHASE_REWARD, cue: CMD.PAV_LASER_PHASE_CUE } as const;

const TRIAL_FILTERS: readonly string[] = ["cs_plus", "cs_minus", "cs_both"];
const STANDALONE_MODES: readonly string[] = ["contingent", "independent", "rh_lever", "lh_lever"];

function isMode(m: unknown): m is LaserMode {
  return typeof m === "string" && Object.prototype.hasOwnProperty.call(LASER_MODE_CODES, m);
}
function isPhase(p: unknown): p is LaserPhase {
  return p === "reward" || p === "cue";
}

export interface LaserEcho {
  patch: { mode?: LaserMode; phase?: LaserPhase };
  /** `param=value` for each word that was not understood; the caller writes them to the app log. */
  unknown: string[];
}

/** Card fields for one LASER `config` record, given what the card holds now. */
export function laserEchoPatch(raw: Record<string, unknown>, current: { mode?: string; phase?: string }): LaserEcho {
  const patch: LaserEcho["patch"] = {};
  const unknown: string[] = [];
  if (typeof raw.mode === "string") {
    const m = raw.mode.toLowerCase();
    if (m === "contingent") {
      // 681 is also the first half of every trial-paired pick: keep a filter that is already set.
      if (!TRIAL_FILTERS.includes(current.mode ?? "")) patch.mode = "contingent";
    } else if (STANDALONE_MODES.includes(m)) {
      patch.mode = m as LaserMode;
    } else {
      unknown.push(`mode=${raw.mode}`);
    }
  }
  if (typeof raw.trial_filter === "string") {
    const f = raw.trial_filter.toLowerCase();
    if (TRIAL_FILTERS.includes(f)) patch.mode = f as LaserMode;
    else unknown.push(`trial_filter=${raw.trial_filter}`);
  }
  for (const key of ["laser_phase", "phase"] as const) {
    const v = raw[key];
    if (typeof v !== "string") continue;
    const p = v.toLowerCase();
    if (isPhase(p)) patch.phase = p;
    else unknown.push(`${key}=${v}`);
  }
  return { patch, unknown };
}

export interface PavLaserPlan {
  codes: number[];
  /** Set when the card holds a mode with no command; nothing is sent then. */
  error?: string;
}

/**
 * The laser commands a Pavlovian Start (or preset) sends, in order. Independent sends 682 alone;
 * a trial filter sends 681 first, then the filter; a phase follows any mode but Independent.
 */
export function pavLaserCommands(laser: { mode?: string; phase?: string } | undefined): PavLaserPlan {
  if (!laser?.mode) return { codes: [] };
  const mode = laser.mode.toLowerCase();
  if (!isMode(mode)) return { codes: [], error: `Unknown laser mode "${laser.mode}"; pick the laser mode again before Start` };
  const codes: number[] = [];
  if (TRIAL_FILTERS.includes(mode)) codes.push(LASER_MODE_CODES.contingent);
  codes.push(LASER_MODE_CODES[mode]);
  if (mode !== "independent" && laser.phase !== undefined) {
    const phase = laser.phase.toLowerCase();
    if (!isPhase(phase)) return { codes: [], error: `Unknown laser phase "${laser.phase}"; pick the phase again before Start` };
    codes.push(LASER_PHASE_CODES[phase]);
  }
  return { codes };
}
