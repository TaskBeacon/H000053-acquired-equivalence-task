import { StimBank, SubInfo, TaskSettings, TrialBuilder, mountTaskApp, next_trial_id, parsePsyflowConfig, reset_trial_counter, set_trial_context, type CompiledTrial } from "psyflow-web";

import { runTrial } from "./src/run_trial";
import { buildSessionPlan, shuffledAttempt, summarizeTrials, type AeBlockPlan } from "./src/utils";

const TASK_ID = "H000053-acquired-equivalence-task";
const TASK_NAME = "Acquired Equivalence Task";
const TASK_DESCRIPTION = "Browser companion for the canonical T000053 Acquired Equivalence Task.";
type TaskSettingsView = TaskSettings & Record<string, unknown>;

async function loadConfig() {
  const response = await fetch(new URL("./config/config.yaml", import.meta.url));
  if (!response.ok) throw new Error(`Failed to load config: ${response.status} ${response.statusText}`);
  return parsePsyflowConfig(await response.text(), import.meta.url);
}

function waitTrial(stimBank: StimBank, id: string, stimName: string, vars: Record<string, unknown> = {}, blockId = id, active = () => true): CompiledTrial {
  const trial = new TrialBuilder({ trial_id: id, block_id: blockId, trial_index: -1, condition: id });
  const unit = trial.unit(stimName).when(active).addStim(Object.keys(vars).length > 0 ? stimBank.get_and_format(stimName, vars) : stimBank.get(stimName));
  set_trial_context(unit, { trial_id: trial.trial_id, phase: id, deadline_s: null, valid_keys: ["space"], block_id: blockId, condition_id: id, task_factors: { phase: id, ...vars }, stim_id: stimName });
  unit.waitAndContinue({ keys: ["space"] });
  return trial.excludeFromReduced().build();
}

function stageSummary(stimBank: StimBank, block: AeBlockPlan, active: () => boolean, messages: Record<string,string>): CompiledTrial {
  const trial = new TrialBuilder({ trial_id: block.block_id + "_summary", block_id: block.block_id, trial_index: -1, condition: "block_summary" });
  const unit = trial.unit("block_summary").when(active).addStim((_, runtime) => {
    const rows = runtime.getReducedRows().filter(row => row.block_id === block.block_id);
    const last = rows[rows.length - 1];
    return stimBank.get_and_format("block_summary_text", {
      block_label: block.block_label,
      current_streak: last.current_streak,
      required_consecutive_correct: block.required_consecutive_correct,
      repeat_message: messages[String(last.attempt_status)],
      accuracy_pct: summarizeTrials(rows).overall_accuracy_pct
    });
  });
  set_trial_context(unit, { trial_id: trial.trial_id, phase: "block_summary", deadline_s: null, valid_keys: ["space"], block_id: block.block_id, condition_id: "block_summary", task_factors: { phase: "block_summary" }, stim_id: "block_summary_text" });
  unit.waitAndContinue({keys:["space"]});
  return trial.excludeFromReduced().build();
}

function goodbye(stimBank: StimBank): CompiledTrial {
  const trial = new TrialBuilder({ trial_id: "good_bye", block_id: "good_bye", trial_index: 9999, condition: "good_bye" });
  const unit = trial.unit("good_bye").addStim((_, runtime) => stimBank.get_and_format("good_bye_text", summarizeTrials(runtime.getReducedRows())));
  set_trial_context(unit, { trial_id: trial.trial_id, phase: "good_bye", deadline_s: null, valid_keys: ["space"], block_id: "good_bye", condition_id: "good_bye", task_factors: { phase: "good_bye" }, stim_id: "good_bye_text" });
  unit.waitAndContinue({ keys: ["space"] });
  return trial.excludeFromReduced().build();
}

export function buildTrials(settings: TaskSettingsView, stimBank: StimBank): CompiledTrial[] {
  reset_trial_counter();
  const trials = [waitTrial(stimBank, "instruction", "instruction_text")];
  let presented = 0;
  for (const stage of buildSessionPlan(settings)) {
    const training = stage.block_kind === "training";
    const limit = training ? Number(settings.block_repeat_limit) : 1;
    let streak = 0, lastAttempt = limit;
    for (let attempt = 1; attempt <= limit; attempt++) {
      const block = shuffledAttempt(stage, attempt, Number(settings.overall_seed));
      const active = () => attempt <= lastAttempt;
      const intro = training ? "training_block_intro_text" : "test_block_intro_text";
      trials.push(waitTrial(stimBank, block.block_id + "_intro", intro, {
        block_label: block.block_label, trial_count: block.trial_count,
        required_consecutive_correct: block.required_consecutive_correct ?? 0
      }, block.block_id, active));
      for (const [trialIndex, spec] of block.trials.entries()) {
        const trial = new TrialBuilder({trial_id: next_trial_id(), block_id: block.block_id, trial_index: trialIndex, condition: spec.condition_id});
        const progress = (correct: boolean) => {
          const state: Record<string, unknown> = {presentation_index: ++presented};
          if (training) {
            streak = correct ? streak + 1 : 0;
            state.current_streak = streak;
            if (trialIndex + 1 === block.trial_count) {
              const met = streak >= Number(block.required_consecutive_correct);
              if (met) lastAttempt = attempt;
              state.criterion_met = met;
              state.attempt_status = met ? "passed" : attempt < limit ? "repeat" : "capped";
            }
          }
          return state;
        };
        runTrial(trial, spec, {settings, stimBank, progress, active});
        trials.push(trial.omitIfEmpty().build());
      }
      if (training) trials.push(stageSummary(stimBank, block, active, settings.progress_messages as Record<string,string>));
    }
  }
  trials.push(goodbye(stimBank));
  return trials;
}

export async function main(root: HTMLElement): Promise<unknown> {
  const parsed = await loadConfig();
  const settings = TaskSettings.from_dict(parsed.task_config) as TaskSettingsView;
  settings.triggers = parsed.trigger_config;
  const subInfo = new SubInfo(parsed.subform_config);
  // Decode unique images before the first timed trial, including cues used later.
  const urls = new Set<string>();
  for (const spec of Object.values(parsed.stim_config)) {
    if (spec.type === "image") urls.add(spec.image);
  }
  await Promise.all([...urls].map(async url => {
    const image = new Image();
    image.src = url;
    await image.decode();
  }));
  const stimBank = new StimBank(parsed.stim_config);
  return mountTaskApp({ root, task_id: TASK_ID, task_name: TASK_NAME, task_description: TASK_DESCRIPTION, settings, subInfo, stimBank, buildTrials: () => buildTrials(settings, stimBank) });
}

export default main;
