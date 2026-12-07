// Run (from web/): npm test
// The board answers laser commands with uppercase words (Device logParamChange); the backend's
// host-side rows use lowercase. Both must leave the card on the mode that was picked.
import { test } from "vitest";
import assert from "node:assert/strict";
import { laserEchoPatch, pavLaserCommands } from "../src/lib/laserMode.ts";

// Exact folded records: firmware {"device":"LASER","param":"mode","value":"INDEPENDENT"} after
// reacher's _normalise_param_change, and the host rows from _update_hardware_setting.
const fw = (param, value) => ({ device: "LASER", [param]: value });

test("an INDEPENDENT echo keeps the card on independent", () => {
  assert.equal(laserEchoPatch(fw("mode", "INDEPENDENT"), { mode: "independent" }).patch.mode, "independent");
  assert.equal(laserEchoPatch(fw("mode", "INDEPENDENT"), { mode: "cs_both" }).patch.mode, "independent");
  assert.equal(laserEchoPatch(fw("mode", "independent"), { mode: "cs_plus" }).patch.mode, "independent");
});

test("a CONTINGENT echo keeps a trial-paired filter that is already set", () => {
  for (const mode of ["cs_plus", "cs_minus", "cs_both"]) {
    const r = laserEchoPatch(fw("mode", "CONTINGENT"), { mode });
    assert.equal(r.patch.mode ?? mode, mode, `card left on ${r.patch.mode} from ${mode}`);
    assert.deepEqual(r.unknown, []);
  }
});

test("a CONTINGENT echo with no trial filter set becomes contingent", () => {
  assert.equal(laserEchoPatch(fw("mode", "CONTINGENT"), { mode: "independent" }).patch.mode, "contingent");
  assert.equal(laserEchoPatch(fw("mode", "contingent"), {}).patch.mode, "contingent");
});

test("trial filter and phase echoes move the card, in either case", () => {
  assert.equal(laserEchoPatch(fw("trial_filter", "CS_PLUS"), { mode: "cs_both" }).patch.mode, "cs_plus");
  assert.equal(laserEchoPatch(fw("trial_filter", "cs_minus"), { mode: "cs_both" }).patch.mode, "cs_minus");
  assert.equal(laserEchoPatch(fw("laser_phase", "CUE"), { mode: "cs_both", phase: "reward" }).patch.phase, "cue");
  assert.equal(laserEchoPatch(fw("phase", "reward"), { mode: "cs_both", phase: "cue" }).patch.phase, "reward");
});

test("an unknown word changes nothing and is reported", () => {
  const r = laserEchoPatch(fw("mode", "BURST"), { mode: "cs_both" });
  assert.deepEqual(r.patch, {});
  assert.deepEqual(r.unknown, ["mode=BURST"]);
});

test("Start in Independent sends 682 only", () => {
  assert.deepEqual(pavLaserCommands({ mode: "independent", phase: "reward" }).codes, [682]);
});

test("Start after an uppercase echo still sends the picked mode", () => {
  // What the card held before the fix once the board answered: the same plan must come out.
  assert.deepEqual(pavLaserCommands({ mode: "INDEPENDENT" }).codes, [682]);
});

test("Start in each trial-paired mode sends 681, the filter, then the phase", () => {
  assert.deepEqual(pavLaserCommands({ mode: "cs_plus", phase: "reward" }).codes, [681, 691, 694]);
  assert.deepEqual(pavLaserCommands({ mode: "cs_minus", phase: "cue" }).codes, [681, 692, 695]);
  assert.deepEqual(pavLaserCommands({ mode: "cs_both", phase: "reward" }).codes, [681, 693, 694]);
});

test("no Start plan ever holds an undefined code; an unknown mode sends nothing and says why", () => {
  for (const mode of ["contingent", "independent", "rh_lever", "lh_lever", "cs_plus", "cs_minus", "cs_both", "CONTINGENT", "BURST"]) {
    for (const phase of [undefined, "reward", "cue", "LATE"]) {
      const p = pavLaserCommands({ mode, phase });
      assert.ok(p.codes.every((c) => Number.isInteger(c)), `${mode}/${phase}: ${JSON.stringify(p.codes)}`);
    }
  }
  const bad = pavLaserCommands({ mode: "BURST", phase: "reward" });
  assert.deepEqual(bad.codes, []);
  assert.match(bad.error ?? "", /BURST/);
});

test("no laser state sends nothing", () => {
  assert.deepEqual(pavLaserCommands(undefined).codes, []);
  assert.deepEqual(pavLaserCommands({}).codes, []);
});
