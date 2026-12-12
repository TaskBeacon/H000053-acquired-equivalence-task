import { describe, it, expect } from "vitest";
import {
  ExecutionRecorder, parsePsyflowConfig, resolveValue, StimBank, TaskSettings, type RawStageRow
} from "psyflow-web";
import config from "../config/config.yaml?raw";
import { buildTrials } from "../main";

function simulate(succeed: boolean) {
  const parsed = parsePsyflowConfig(config, import.meta.url);
  const settings = TaskSettings.from_dict(parsed.task_config);
  settings.add_subinfo({subject_id: 999, preview_mode: "demo"});
  settings.triggers = parsed.trigger_config;
  const bank = new StimBank(parsed.stim_config);
  const recorder = new ExecutionRecorder();
  const trials = buildTrials(settings, bank);
  for (const compiled of trials) {
    recorder.ensureTrial(compiled);
    const row = compiled.trial_state;
    for (const unit of compiled.units) {
      const snapshot = recorder.buildSnapshot(compiled.trial_id);
      if (unit.when && !resolveValue(unit.when, snapshot, recorder)) continue;
      const state: Record<string, unknown> = {};
      if (unit.unit_label === "choice_display") {
        state.response = succeed ? row.correct_key : null;
        state.rt = succeed ? .35 : null;
        state.timeout_triggered = !succeed;
      }
      snapshot.units[unit.unit_label] = state;
      for (const [key, value] of Object.entries(unit.state_patch ?? {})) {
        state[key] = resolveValue(value, snapshot, recorder);
      }
      recorder.storeStageResult(compiled, unit.unit_label, state, {} as RawStageRow, unit.export_to_reduced);
    }
    recorder.finalizeTrial(compiled);
  }
  return recorder.getReducedRows();
}

describe("training and transfer", () => {
  it("reaches criterion with perfect choices", () => {
    const rows = simulate(true);
    expect(rows).toHaveLength(44);
    expect(rows[7]).toMatchObject({attempt_status:"passed",current_streak:8});
    expect(rows.filter(r => r.pair_kind === "transfer_probe")).toHaveLength(4);
    expect(rows[43]).toMatchObject({presentation_index:44, response_correct:true});
  });
  it("caps missed attempts and omits transfer feedback", () => {
    const rows = simulate(false);
    expect(rows).toHaveLength(208);
    expect(rows[191]).toMatchObject({attempt_status:"capped",choice_display_timeout_trigger:33});
    expect(rows[192]).not.toHaveProperty("training_feedback_onset_trigger");
  });
});
