// Run (from web/): npm test
// Pavlovian settings: which cue and pump each trial type uses, which fields start blank, and the
// check Start runs before it sends a single command. Ranges mirror reacher's _VALUE_RANGES
// (api/routers/hardware.py): the backend refuses an out-of-range value, and every command sent
// before the refused one has already reached the board.
import { test } from "vitest";
import assert from "node:assert/strict";
import {
  PAV_FIELDS, cueOfRole, deviceTitle, pavOwnsDeviceParam, groupOfCode, seedPavParams, pavStartProblems, pavStartCommands, roleOfDevice,
} from "../src/lib/pavParams.ts";

const ARMED_BOTH = { cue1: true, cue2: true };
const ALL_CODES = Object.keys(PAV_FIELDS).map(Number);

// A complete, valid set: what a tester has filled in by hand.
const FILLED = {
  206: 100, 207: 0, 208: 10, 209: 10, 210: 12000, 211: 3000, 212: 0, 213: 2000, 214: 1000,
  215: 5000, 216: 30000, 217: 10000, 218: 90000, 219: 0, 374: 0, 375: 0, 384: 200, 385: 200,
};

test("cue 1 and pump 1 are CS+ and cue 2 and pump 2 are CS-, swapped by counterbalance", () => {
  assert.equal(roleOfDevice(1, false), "cs_plus");
  assert.equal(roleOfDevice(2, false), "cs_minus");
  assert.equal(roleOfDevice(1, true), "cs_minus");
  assert.equal(roleOfDevice(2, true), "cs_plus");
  assert.equal(cueOfRole("cs_plus", false), 1);
  assert.equal(cueOfRole("cs_plus", true), 2);
});

test("trial settings sit with their trial type and shared timing sits apart", () => {
  for (const code of [206, 208]) assert.equal(groupOfCode(code, false), "cs_plus");
  for (const code of [207, 209]) assert.equal(groupOfCode(code, false), "cs_minus");
  for (const code of [212, 213, 214, 215, 216, 217, 218]) assert.equal(groupOfCode(code, false), "shared");
  assert.equal(groupOfCode(999, false), "shared");
});

test("a tone follows its speaker: counterbalance moves cue 1's tone under CS-", () => {
  // The firmware swaps which cue a trial plays; each cue keeps its own tone (PavlovianScheduler).
  for (const code of [210, 374, 375]) {
    assert.equal(groupOfCode(code, false), "cs_plus");
    assert.equal(groupOfCode(code, true), "cs_minus");
  }
  for (const code of [211, 219, 384, 385]) {
    assert.equal(groupOfCode(code, false), "cs_minus");
    assert.equal(groupOfCode(code, true), "cs_plus");
  }
  // Trial counts and reward chances stay with the trial type.
  assert.equal(groupOfCode(206, true), "cs_plus");
  assert.equal(groupOfCode(209, true), "cs_minus");
});

test("a fresh session starts at 0, and fields that cannot run at 0 start blank", () => {
  const seeded = seedPavParams(ALL_CODES, null);
  for (const code of [210, 211, 213, 215, 216, 218]) assert.equal(seeded[code], undefined, `code ${code}`);
  for (const code of [206, 207, 208, 209, 212, 214, 217, 219, 374, 375, 384, 385]) {
    assert.equal(seeded[code], 0, `code ${code}`);
  }
  // No predefined values: nothing is seeded above 0.
  assert.ok(Object.values(seeded).every((v) => v === 0));
});

test("seeding keeps stored values and only seeds codes the board offers", () => {
  const seeded = seedPavParams([206, 210], { 206: 80, 210: 4000, 999: 5 });
  assert.deepEqual(seeded, { 206: 80, 210: 4000 });
});

test("Start names every blank field it needs and sends nothing for a fresh session", () => {
  const problems = pavStartProblems(seedPavParams(ALL_CODES, null), ARMED_BOTH, ALL_CODES);
  for (const label of ["Cue 1 tone (Hz)", "Cue 2 tone (Hz)", "Cue duration (ms)", "Consumption window (ms)", "ITI mean (ms)", "ITI max (ms)"]) {
    assert.ok(problems.some((p) => p.includes(label)), `missing ${label}: ${problems.join(" | ")}`);
  }
  assert.ok(problems.some((p) => /no trials/i.test(p)), problems.join(" | "));
});

test("the bench case: Cue 2 tone at 0 blocks Start before any command", () => {
  const params = { ...FILLED, 210: 20, 211: 0, 213: 1000 };
  const problems = pavStartProblems(params, ARMED_BOTH, ALL_CODES);
  assert.deepEqual(problems, ["Cue 2 tone (Hz) must be between 1 and 65535"]);
});

test("a complete set passes and is sent in code order", () => {
  assert.deepEqual(pavStartProblems(FILLED, ARMED_BOTH, ALL_CODES), []);
  const sent = pavStartCommands(FILLED);
  assert.deepEqual(sent.map(([c]) => c), [...ALL_CODES].sort((a, b) => a - b));
  assert.deepEqual(sent[0], [206, 100]);
});

test("blank fields are never sent", () => {
  const params = { ...FILLED };
  delete params[211];
  assert.ok(!pavStartCommands(params).some(([c]) => c === 211));
});

test("a disarmed cue's blank tone does not block Start", () => {
  const params = { ...FILLED, 209: 0 };
  delete params[211];
  assert.deepEqual(pavStartProblems(params, { cue1: true, cue2: false }, ALL_CODES), []);
  // ...but it does when that cue is armed.
  assert.deepEqual(pavStartProblems(params, ARMED_BOTH, ALL_CODES), ["Cue 2 tone (Hz) is not set"]);
});

test("counts on disarmed cues do not count as trials", () => {
  const params = { ...FILLED, 208: 0, 209: 10 };
  const problems = pavStartProblems(params, { cue1: true, cue2: false }, ALL_CODES);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /no trials/i);
  // Counterbalanced, CS- plays on Cue 1, so the same counts are fine.
  assert.deepEqual(pavStartProblems({ ...params, 212: 1 }, { cue1: true, cue2: false }, ALL_CODES), []);
});

test("ITI order and every backend range are checked", () => {
  assert.deepEqual(
    pavStartProblems({ ...FILLED, 217: 40000 }, ARMED_BOTH, ALL_CODES),
    ["ITI must satisfy min ≤ mean ≤ max"],
  );
  const over = pavStartProblems({ ...FILLED, 206: 101, 208: 129, 214: 600001, 384: 60001 }, ARMED_BOTH, ALL_CODES);
  // Four out-of-range fields, plus 139 trials over the firmware's 128.
  assert.equal(over.length, 5, over.join(" | "));
});

test("a code the firmware does not offer is not required", () => {
  const offered = ALL_CODES.filter((c) => c !== 215);
  const params = { ...FILLED };
  delete params[215];
  assert.deepEqual(pavStartProblems(params, ARMED_BOTH, offered), []);
});

test("every required-nonzero field has a lower bound above 0 and starts blank", () => {
  for (const [code, f] of Object.entries(PAV_FIELDS)) {
    if (f.min > 0) assert.equal(f.startsBlank, true, `code ${code}`);
    else assert.equal(f.startsBlank, false, `code ${code}`);
  }
});

test("cue and pump cards name their trial type in Pavlovian only", () => {
  assert.equal(deviceTitle("Cue", 1, "pavlovian", { 212: 0 }), "Cue 1 (CS+)");
  assert.equal(deviceTitle("Pump", 2, "pavlovian", null), "Pump 2 (CS-)");
  assert.equal(deviceTitle("Cue", 1, "pavlovian", { 212: 1 }), "Cue 1 (CS-)");
  assert.equal(deviceTitle("Pump", 2, "pavlovian", { 212: 1 }), "Pump 2 (CS+)");
  assert.equal(deviceTitle("Cue", 1, "fr", { 212: 1 }), "Cue 1");
});

test("in Pavlovian the cue tone and duration come from the Pavlovian card, not the cue cards", () => {
  // The firmware stores 371/372/381 into the Pavlovian tone and cue duration, so a cue card's hidden
  // value sent at Start would replace what the tester typed.
  for (const dev of ["primaryCue", "secondaryCue"]) {
    for (const p of ["frequency", "duration"]) assert.equal(pavOwnsDeviceParam(dev, p, "pavlovian"), true, `${dev}.${p}`);
    assert.equal(pavOwnsDeviceParam(dev, "frequency", "fr"), false);
  }
  assert.equal(pavOwnsDeviceParam("primaryCue", "leverFilter", "pavlovian"), false);
  assert.equal(pavOwnsDeviceParam("primaryPump", "duration", "pavlovian"), false);
});
