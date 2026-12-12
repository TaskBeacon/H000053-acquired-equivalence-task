import { type TrialSnapshot, TrialBuilder, set_trial_context, type StimBank, type TaskSettings } from "psyflow-web";

import type { AeTrialSpec } from "./utils";

type AeSettings = TaskSettings & Record<string, unknown>;

function numberSetting(settings: AeSettings, key: string, fallback: number): number {
  const parsed = Number(settings[key]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function runTrial(trial: TrialBuilder, spec: AeTrialSpec, options: { settings: AeSettings; stimBank: StimBank; active: () => boolean; progress: (correct: boolean) => Record<string, unknown> }): TrialBuilder {
  const settings = options.settings;
  const triggers = settings.triggers as Record<string, number>;
  trial.setTrialState("subject_id", settings.subject_id);
  trial.setTrialState("run_mode", settings.preview_mode === "demo" ? "demo" : "human");
  trial.setTrialState("overall_seed", settings.overall_seed);
  trial.setTrialState("trial_phase", spec.stage_id);
  const leftKey = String(settings.left_key ?? "z").toLowerCase();
  const rightKey = String(settings.right_key ?? "m").toLowerCase();
  const correctKey = spec.correct_key === "z" ? leftKey : rightKey;
  const responseKeys = [leftKey, rightKey];
  const fixationDuration = numberSetting(settings, "fixation_duration_s", 0.4);
  const responseWindow = numberSetting(settings, "response_window_s", 3);
  const feedbackDuration = numberSetting(settings, "feedback_duration_s", 0.8);
  const itiDuration = numberSetting(settings, "iti_duration_s", 0.4);

  for (const [key, value] of Object.entries({ ...spec, correct_key: correctKey })) trial.setTrialState(key, value);

  const fixation = trial.unit("trial_fixation").when(options.active).addStim(options.stimBank.get("fixation"));
  set_trial_context(fixation, { trial_id: trial.trial_id, phase: `${spec.stage_id}_fixation`, deadline_s: fixationDuration, valid_keys: [], block_id: spec.block_id, condition_id: spec.condition_id, task_factors: { stage_id: spec.stage_id, pair_id: spec.pair_id, pair_kind: spec.pair_kind }, stim_id: "fixation" });
  fixation.show({ duration: fixationDuration, onset_trigger: triggers.trial_fixation_onset }).to_dict();

  const choice = trial.unit("choice_display").when(options.active).addStim(options.stimBank.get(spec.face_id), options.stimBank.get(spec.left_fish_id), options.stimBank.get(spec.right_fish_id), options.stimBank.get("choice_prompt_text"));
  set_trial_context(choice, { trial_id: trial.trial_id, phase: `${spec.stage_id}_choice`, deadline_s: responseWindow, valid_keys: responseKeys, block_id: spec.block_id, condition_id: spec.condition_id, task_factors: { stage_id: spec.stage_id, pair_id: spec.pair_id, pair_kind: spec.pair_kind, correct_key: correctKey, correct_side: spec.correct_side, face_id: spec.face_id, left_fish_id: spec.left_fish_id, right_fish_id: spec.right_fish_id }, stim_id: "choice_display" });
  const keyCodes = {[leftKey]: triggers.response_z, [rightKey]: triggers.response_m};
  choice.captureResponse({ keys: responseKeys, correct_keys: [correctKey], duration: responseWindow,
    terminate_on_response: true, onset_trigger: triggers.choice_onset, response_trigger: keyCodes,
    timeout_trigger: triggers.trial_timeout }).set_state({
      response_trigger: (s: TrialSnapshot) => keyCodes[String(s.units.choice_display.response)] ?? null,
      timeout_trigger: (s: TrialSnapshot) => s.units.choice_display.timeout_triggered ? triggers.trial_timeout : null
    }).to_dict();

  if (spec.block_kind === "training") {
    const feedback = trial.unit("training_feedback").when(options.active).addStim((snapshot) => {
      const responseKey = String(snapshot.units.choice_display?.response ?? "").toLowerCase();
      const responded = responseKeys.includes(responseKey);
      return options.stimBank.get(!responded ? "training_feedback_timeout" : responseKey === correctKey ? "training_feedback_correct" : "training_feedback_incorrect");
    });
    set_trial_context(feedback, { trial_id: trial.trial_id, phase: `${spec.stage_id}_feedback`, deadline_s: feedbackDuration, valid_keys: [], block_id: spec.block_id, condition_id: spec.condition_id, task_factors: { stage_id: spec.stage_id, pair_id: spec.pair_id }, stim_id: "training_feedback" });
    feedback.show({ duration: feedbackDuration, onset_trigger: triggers.feedback_onset }).to_dict();
  }

  const iti = trial.unit("trial_iti").when(options.active).addStim(options.stimBank.get("fixation"));
  set_trial_context(iti, { trial_id: trial.trial_id, phase: `${spec.stage_id}_iti`, deadline_s: itiDuration, valid_keys: [], block_id: spec.block_id, condition_id: spec.condition_id, task_factors: { stage_id: spec.stage_id, pair_id: spec.pair_id }, stim_id: "fixation" });
  iti.show({ duration: itiDuration, onset_trigger: triggers.trial_iti_onset }).to_dict();

  trial.finalize((snapshot, _runtime, helpers) => {
    if (!snapshot.units.choice_display) return;
    const responseState = snapshot.units.choice_display ?? {};
    const responseKey = String(responseState.response ?? "").toLowerCase();
    const responded = responseKeys.includes(responseKey);
    const rt = typeof responseState.rt === "number" && Number.isFinite(responseState.rt) ? responseState.rt : null;
    helpers.setTrialState("responded", responded);
    helpers.setTrialState("response_key", responded ? responseKey : "");
    helpers.setTrialState("response_rt", responded ? rt : null);
    for (const [field, value] of Object.entries(options.progress(responseKey === correctKey))) {
      helpers.setTrialState(field, value);
    }
    helpers.setTrialState("response_correct", responded && responseKey === correctKey);
    helpers.setTrialState("timed_out", !responded);
    helpers.setTrialState("selected_fish_id", responseKey === leftKey ? spec.left_fish_id : responseKey === rightKey ? spec.right_fish_id : "");
  });

  return trial;
}

export { runTrial as run_trial };
export default runTrial;
