export type AeTrialSpec = {
  stage_id: string;
  condition_id: string;
  block_kind: "training" | "test";
  block_idx: number;
  block_id: string;
  block_label: string;
  block_attempt: number;
  trial_index_in_block: number;
  pair_id: string;
  pair_kind: string;
  face_id: string;
  correct_fish_id: string;
  foil_fish_id: string;
  left_fish_id: string;
  right_fish_id: string;
  correct_key: string;
  correct_side: string;
  stimulus_summary: string;
};

export type AeBlockPlan = {
  stage_id: string;
  block_kind: "training" | "test";
  block_idx: number;
  block_id: string;
  block_label: string;
  trials: AeTrialSpec[];
  trial_count: number;
  required_consecutive_correct: number | null;
};

const PAIR_ORDER = ["A1_X1", "B1_Y1", "A2_X1", "B2_Y1", "A1_X2", "B1_Y2", "A2_X2", "B2_Y2"];

function asRecord(value: unknown): Record<string, string> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, string> : {};
}

function mapValue(map: Record<string, string>, key: string, fallback: string): string {
  return String(map[key] ?? fallback);
}

function stageTemplates(settings: Record<string, unknown>) {
  const faces = asRecord(settings.face_assets);
  const fish = asRecord(settings.fish_assets);
  const f = (key: string) => mapValue(faces, key, `face_${key}`);
  const s = (key: string) => mapValue(fish, key, `fish_${key}`);
  const pair = (pairId: string, face: string, correct: string, foil: string, kind = "training") => ({ pair_id: pairId, face_id: f(face), correct_fish_id: s(correct), foil_fish_id: s(foil), pair_kind: kind });
  const stage1 = [pair("A1_X1", "A1", "X1", "Y1"), pair("B1_Y1", "B1", "Y1", "X1")];
  const stage2 = [...stage1, pair("A2_X1", "A2", "X1", "Y1"), pair("B2_Y1", "B2", "Y1", "X1")];
  const stage3 = [...stage2, pair("A1_X2", "A1", "X2", "Y2"), pair("B1_Y2", "B1", "Y2", "X2")];
  const transfer = [...stage3, pair("A2_X2", "A2", "X2", "Y2", "transfer_probe"), pair("B2_Y2", "B2", "Y2", "X2", "transfer_probe")];
  return { stage1_training: stage1, stage2_training: stage2, stage3_training: stage3, transfer_test: transfer };
}

function shuffle<T>(items: T[], seed: number): T[] {
  let value = seed >>> 0;
  const random = () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let idx = out.length - 1; idx > 0; idx -= 1) {
    const swap = Math.floor(random() * (idx + 1));
    [out[idx], out[swap]] = [out[swap], out[idx]];
  }
  return out;
}

function expand(stageId: string, blockKind: "training" | "test", blockIdx: number, blockLabel: string, templates: Array<Record<string, string>>, seed: number): AeTrialSpec[] {
  const blockId = `${stageId}_block`;
  const trials: AeTrialSpec[] = [];
  for (const template of templates) {
    for (const correctLeft of [true, false]) {
      trials.push({
        stage_id: stageId,
        condition_id: stageId,
        block_kind: blockKind,
        block_idx: blockIdx,
        block_id: blockId,
        block_label: blockLabel,
        block_attempt: 1,
        trial_index_in_block: 0,
        pair_id: template.pair_id,
        pair_kind: template.pair_kind,
        face_id: template.face_id,
        correct_fish_id: template.correct_fish_id,
        foil_fish_id: template.foil_fish_id,
        left_fish_id: `${correctLeft ? template.correct_fish_id : template.foil_fish_id}_left`,
        right_fish_id: `${correctLeft ? template.foil_fish_id : template.correct_fish_id}_right`,
        correct_key: correctLeft ? "z" : "m",
        correct_side: correctLeft ? "left" : "right",
        stimulus_summary: `${template.pair_id}:${correctLeft ? "left" : "right"}`
      });
    }
  }
  return shuffle(trials, seed + blockIdx * 1009).map((trial, idx) => ({ ...trial, trial_index_in_block: idx + 1 }));
}

export function buildSessionPlan(settings: Record<string, unknown>): AeBlockPlan[] {
  const seed = Number(settings.overall_seed ?? 53053);
  const requirements = asRecord(settings.stage_required_consecutive_correct);
  const templates = stageTemplates(settings);
  const specs = [
    ["stage1_training", "Stage 1 Training", templates.stage1_training, true],
    ["stage2_training", "Stage 2 Training", templates.stage2_training, true],
    ["stage3_training", "Stage 3 Training", templates.stage3_training, true],
    ["transfer_test", "Final Transfer Test", templates.transfer_test, false]
  ] as const;
  return specs.map(([stageId, label, pairs, training], idx) => {
    const trials = expand(stageId, training ? "training" : "test", idx, label, pairs, seed);
    return {
      stage_id: stageId,
      block_kind: training ? "training" : "test",
      block_idx: idx,
      block_id: `${stageId}_block`,
      block_label: label,
      trials,
      trial_count: trials.length,
      required_consecutive_correct: training ? Number(requirements[stageId] ?? (stageId === "stage3_training" ? 12 : 8)) : null
    };
  });
}

function boolValue(value: unknown): boolean {
  return value === true || value === 1 || String(value).toLowerCase() === "true";
}

export function summarizeTrials(rows: Array<Record<string, unknown>>): Record<string, unknown> {
  const correct = rows.filter((row) => boolValue(row.response_correct));
  const rts = correct.map((row) => Number(row.response_rt)).filter(Number.isFinite);
  return {
    total_trials: rows.length,
    correct_trials: correct.length,
    accuracy: rows.length > 0 ? correct.length / rows.length : 0,
    overall_accuracy_pct: rows.length > 0 ? `${((correct.length / rows.length) * 100).toFixed(1)}%` : "n/a",
    mean_correct_rt_ms: rts.length > 0 ? `${((rts.reduce((sum, value) => sum + value, 0) / rts.length) * 1000).toFixed(1)} ms` : "n/a",
    timeout_count: rows.filter((row) => boolValue(row.timed_out)).length
  };
}

export function summarizeStage(rows: Array<Record<string, unknown>>, required: number): Record<string, unknown> {
  const pairCounts: Record<string, { correct: number; total: number }> = {};
  for (const row of rows) {
    const pairId = String(row.pair_id ?? "");
    if (!pairCounts[pairId]) pairCounts[pairId] = { correct: 0, total: 0 };
    pairCounts[pairId].total += 1;
    if (boolValue(row.response_correct)) pairCounts[pairId].correct += 1;
  }
  const lines = PAIR_ORDER.filter((pairId) => pairCounts[pairId]).map((pairId) => `${pairId}: ${((pairCounts[pairId].correct / pairCounts[pairId].total) * 100).toFixed(0)}%`).join("   ");
  const allCorrect = rows.length > 0 && rows.every((row) => boolValue(row.response_correct));
  return {
    ...summarizeTrials(rows),
    current_streak: allCorrect ? rows.length : 0,
    required_consecutive_correct: required,
    pair_accuracy_lines: lines || "No pair data.",
    repeat_message: allCorrect && rows.length >= required ? "Criterion reached. Continue to the next stage." : "Criterion not met in this web run; continue to the next stage."
  };
}
