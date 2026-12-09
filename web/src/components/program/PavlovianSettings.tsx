import { useState, useEffect } from "react";
import { getClientForSession } from "../../api/sessionClient";
import { useSessionStore } from "../../store/useSessionStore";
import type { CommandSpec } from "../../types";
import { CardHeader } from "../hardware/CardHeader";
import { asUpload } from "../../lib/cardSet";
import { FieldUpload } from "../hardware/FieldUpload";
import {
  PAV_FIELDS, ITI_ORDER, cueOfRole, groupOfCode, pavFieldProblem, pavLabel, seedPavParams,
  type PavGroup, type PavRole,
} from "../../lib/pavParams";

interface Props {
  sessionId: string;
}

// Display order inside each group.
const ORDER = [212, 208, 209, 206, 207, 210, 211, 374, 375, 384, 385, 219, 213, 214, 215, ...ITI_ORDER];
const rank = (code: number) => (ORDER.includes(code) ? ORDER.indexOf(code) : ORDER.length + code);
const ROLE_NAME: Record<PavRole, string> = { cs_plus: "CS+", cs_minus: "CS-" };

/**
 * Pavlovian settings, grouped by who they belong to: one panel per trial type (with the cue and
 * pump it plays on) and one for timing that applies to both. The list of codes comes from reacher's
 * command registry; layout and ranges come from lib/pavParams. Fields that cannot run at 0 start
 * blank, and nothing is predefined until a preset fills it.
 */
export function PavlovianSettings({ sessionId }: Props) {
  const session = useSessionStore((s) => s.sessions.get(sessionId));
  const setPavlovianParams = useSessionStore((s) => s.setPavlovianParams);
  const [specs, setSpecs] = useState<CommandSpec[]>([]);
  const [values, setValues] = useState<Record<number, number>>({});
  const [seeded, setSeeded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getClientForSession(sessionId)
      ?.getCommands(sessionId)
      .then((r) => {
        if (!cancelled) setSpecs(r.commands as unknown as CommandSpec[]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [sessionId, session?.paradigm]);

  const offered = specs
    .filter((s) => s.payload_key != null && ((s.code >= 206 && s.code <= 219) || PAV_FIELDS[s.code]))
    .map((s) => s.code)
    .sort((a, b) => rank(a) - rank(b));

  // Seed once the spec list arrives, and again when a Full Reset nulls the stored params under
  // this panel (it never unmounts). Keyed on the null/non-null flip, not the params object, since
  // the sync effect below rewrites that object on every edit.
  const hasStoredParams = !!session?.pavlovianParams;
  useEffect(() => {
    if (specs.length === 0) return;
    setValues(seedPavParams(offered, session?.pavlovianParams ?? null));
    setSeeded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, specs, hasStoredParams]);

  useEffect(() => {
    if (!seeded) return;
    setPavlovianParams(sessionId, values);
  }, [values, seeded, sessionId, setPavlovianParams]);

  const update = (code: number, raw: string) =>
    setValues((prev) => {
      const next = { ...prev };
      if (raw === "") delete next[code];
      else next[code] = Number(raw);
      return next;
    });

  const counterbalance = values[212] === 1;
  const hw = session?.hardwareUi;
  const armed = { cue1: !!hw?.primaryCue.armed, cue2: !!hw?.secondaryCue.armed };
  const send = (code: number, value?: number) => getClientForSession(sessionId)?.sendCommand(sessionId, code, value);
  const specLabel = (code: number) => pavLabel(code, specs.find((s) => s.code === code)?.description);
  const inRange = (code: number) => {
    const f = PAV_FIELDS[code];
    const v = values[code];
    return v !== undefined && (!f || (v >= f.min && v <= f.max));
  };
  const uploadFor = (code: number) =>
    asUpload({ code, value: values[code], valid: inRange(code), label: specLabel(code), required: true });
  // Nothing renders before the seed: each upload button takes its first value as the baseline, so an
  // unseeded blank would mark every seeded 0 as an unsent change.
  const shown = seeded ? offered : [];
  const uploads = shown.map(uploadFor);
  const inGroup = (g: PavGroup) => shown.filter((c) => groupOfCode(c, counterbalance) === g);
  const itiShown = ITI_ORDER.every((c) => offered.includes(c));
  const itiBad = itiShown && ITI_ORDER.every(inRange) && !(values[217] <= values[216] && values[216] <= values[218]);

  const row = (code: number) => {
    const f = PAV_FIELDS[code];
    const bad = pavFieldProblem(code, values[code], armed) !== null;
    return (
      <div key={code} className="flex items-center gap-2">
        <label className="text-sm flex-1 text-theme-text/60">{specLabel(code)}:</label>
        {f?.bool ? (
          <input type="checkbox" checked={values[code] === 1}
            onChange={(e) => update(code, e.target.checked ? "1" : "0")} className="h-4 w-4 accent-accent" />
        ) : (
          <input type="number" value={values[code] ?? ""} placeholder="not set" min={f?.min} max={f?.max}
            onChange={(e) => update(code, e.target.value)}
            className={`w-24 input-base${bad ? " border-red-500" : ""}`} />
        )}
        <FieldUpload sessionId={sessionId} cardId="pavlovian" field={uploadFor(code)} send={send} />
      </div>
    );
  };

  const rolePanel = (role: PavRole) => {
    const n = cueOfRole(role, counterbalance);
    return (
      <section key={role} className="rounded border border-theme-border p-3 space-y-2">
        <h4 className="text-sm font-semibold text-theme-text">{ROLE_NAME[role]} trials</h4>
        <p className="text-xs text-theme-text/50">Plays on Cue {n}, rewards from Pump {n}.</p>
        {inGroup(role).map(row)}
      </section>
    );
  };

  const shared = inGroup("shared");
  return (
    <div className="card">
      <CardHeader sessionId={sessionId} cardId="pavlovian" title="Pavlovian Parameters" uploads={uploads} />
      <div className="grid gap-3 lg:grid-cols-2">
        {rolePanel("cs_plus")}
        {rolePanel("cs_minus")}
      </div>
      {shared.length > 0 && (
        <section className="mt-3 rounded border border-theme-border p-3 space-y-2">
          <h4 className="text-sm font-semibold text-theme-text">Both trial types</h4>
          {counterbalance && (
            <p className="text-xs text-amber-400">
              Counterbalance is on: CS+ plays on Cue 2 and Pump 2, CS- on Cue 1 and Pump 1. Each cue keeps its own tone.
            </p>
          )}
          {itiBad && <p className="text-xs text-red-500">ITI must satisfy min ≤ mean ≤ max.</p>}
          <div className="grid gap-2 sm:grid-cols-2">{shared.map(row)}</div>
        </section>
      )}
      <p className="mt-2 text-xs text-theme-text/40">Blank fields must be set before the session can start.</p>
    </div>
  );
}
