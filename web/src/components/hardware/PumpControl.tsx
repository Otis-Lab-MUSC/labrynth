import { getClientForSession } from "../../api/sessionClient";
import { deviceTitle } from "../../lib/pavParams";
import { useSessionStore } from "../../store/useSessionStore";
import { ContingencySection } from "./ContingencySection";
import { CardHeader } from "./CardHeader";
import { MissingSettingsNote } from "./MissingSettingsNote";
import { showInvalid } from "../../lib/cardSet";
import type { CardField } from "../../lib/cardSet";
import { getDelayUpload } from "./contingencyFields";
import { FieldUpload } from "./FieldUpload";
import { asUpload } from "../../lib/cardSet";
import { useRewardPump } from "../../hooks/useRewardPump";

interface Props {
  sessionId: string;
  label: string;
  prefix: "" | "2";
  paradigm?: string;
}

const CODES = {
  "": { arm: 401, disarm: 400, test: 403, dur: 472 },
  "2": { arm: 411, disarm: 410, test: 413, dur: 482 },
};

const STORE_KEY = { "": "primaryPump", "2": "secondaryPump" } as const;

const SET_ACTIVE_PUMP = 221;
const MIN_DURATION = 1;
const MAX_DURATION = 600000;

export function PumpControl({ sessionId, label, prefix, paradigm }: Props) {
  const storeKey = STORE_KEY[prefix];
  const siblingPrefix = (prefix === "" ? "2" : "") as "" | "2";
  const siblingKey = STORE_KEY[siblingPrefix];

  // All hooks unconditionally before any early return (Rules of Hooks)
  const rewardPump = useRewardPump(sessionId);
  const pump = useSessionStore((s) => s.sessions.get(sessionId)?.hardwareUi[storeKey]);
  const siblingPump = useSessionStore((s) => s.sessions.get(sessionId)?.hardwareUi[siblingKey]);
  const updateHardwareUi = useSessionStore((s) => s.updateHardwareUi);
  const pavParams = useSessionStore((s) => s.sessions.get(sessionId)?.pavlovianParams);

  if (!pump) return null;

  const { armed, duration, flowRateUlPerSec } = pump;
  const hasFlowRate = flowRateUlPerSec != null && flowRateUlPerSec > 0;
  const hasDuration = duration >= MIN_DURATION;
  const durationValid = duration >= MIN_DURATION && duration <= MAX_DURATION;
  const volumeEstimateUl = hasFlowRate && hasDuration ? (duration * flowRateUlPerSec) / 1000 : null;
  const codes = CODES[prefix];
  const send = (code: number, value?: number) => getClientForSession(sessionId)?.sendCommand(sessionId, code, value);

  const update = (patch: Partial<typeof pump>) =>
    updateHardwareUi(sessionId, (prev) => ({ [storeKey]: { ...prev[storeKey], ...patch } }));

  const durField: CardField = { code: codes.dur, value: duration, valid: durationValid, label: "Duration (ms)", required: true };
  const uploads = [asUpload(durField)];
  const delayUpload = getDelayUpload(storeKey, pump.contingency.delay);
  if (delayUpload) uploads.push(delayUpload);
  const fields = uploads.flatMap((u) => u.fields);
  const cardId = `pump${prefix}`;

  const isOperant = paradigm !== undefined && paradigm !== "pavlovian";

  const handleArm = () => {
    if (isOperant) {
      const sibling = useSessionStore.getState().sessions.get(sessionId)?.hardwareUi[siblingKey];
      if (sibling?.armed) {
        send(CODES[siblingPrefix].disarm);
        updateHardwareUi(sessionId, (prev) => ({
          [siblingKey]: { ...(prev[siblingKey] as object), armed: false },
        }));
      }
      send(codes.arm);
      send(SET_ACTIVE_PUMP, prefix === "2" ? 1 : 0);
    } else {
      send(codes.arm);
    }
    update({ armed: true });
  };

  const handleDisarm = () => {
    send(codes.disarm);
    if (isOperant && prefix === "2") {
      send(SET_ACTIVE_PUMP, 0);
    }
    update({ armed: false });
  };

  return (
    <div className="card">
      <CardHeader
        sessionId={sessionId}
        cardId={cardId}
        title={deviceTitle("Pump", label === "2" ? 2 : 1, paradigm, pavParams)}
        pinComponent={prefix === "2" ? "pump2" : "pump"}
        badges={isOperant && armed && !siblingPump?.armed && (
          <span className="rounded px-1.5 py-0.5 text-xs font-mono bg-green-600/20 text-green-400 uppercase tracking-wide">
            Active
          </span>
        )}
        uploads={uploads}
        armed={armed}
      />
      <MissingSettingsNote armed={armed} fields={fields} />
      <div className="flex flex-wrap gap-2">
        <button
          onClick={handleArm}
          className={`btn-sm ${armed ? "btn-toggle-green-on" : "btn-toggle-green-off"}`}
        >Arm</button>
        <button
          onClick={handleDisarm}
          className={`btn-sm ${!armed ? "btn-toggle-red-on" : "btn-toggle-red-off"}`}
        >Disarm</button>
        <button onClick={() => send(codes.test)} className="btn-sm bg-yellow-600 text-white">Test</button>
      </div>
      <div className="flex items-center gap-2">
        <label className="text-sm text-theme-text/60">Duration (ms):</label>
        <input type="number" value={duration} min={MIN_DURATION} max={MAX_DURATION}
          onChange={(e) => update({ duration: +e.target.value })}
          className={`w-24 input-base${showInvalid(armed, durationValid) ? " border-red-500" : ""}`} />
        <FieldUpload sessionId={sessionId} cardId={cardId} field={asUpload(durField)} send={send} armed={armed} />
      </div>
      <div className="flex items-center gap-2">
        <label className="text-sm text-theme-text/60">Pump rate (µL/s):</label>
        <input type="number" value={flowRateUlPerSec ?? ""} min={0} step="any" placeholder="unset"
          onChange={(e) => update({ flowRateUlPerSec: e.target.value === "" ? null : +e.target.value })}
          className="w-24 input-base" />
      </div>
      {volumeEstimateUl != null ? (
        <p className="text-xs text-theme-text/50">
          Estimated volume: {volumeEstimateUl.toFixed(2)} µL — calculated as duration × your entered pump rate
          ({flowRateUlPerSec} µL/s). Not measured; only as accurate as that rate.
        </p>
      ) : (
        <p className="text-xs text-theme-text/50">
          {hasFlowRate
            ? "Set a duration to see an estimated infusion volume."
            : "Enter this pump's flow rate (µL/s) to see an estimated infusion volume."}
        </p>
      )}
      {isOperant && rewardPump && (
        <p className="text-xs text-theme-text/50">
          Reward pump (host): {rewardPump === "PUMP2" ? "Pump 2" : "Pump 1"}
          {(rewardPump === "PUMP2") !== (prefix === "2") && armed ? " — this pump is armed but is not the reward target until Start" : ""}
        </p>
      )}
      <ContingencySection sessionId={sessionId} deviceKey={storeKey} paradigm={paradigm} />
    </div>
  );
}
