# H000053 Acquired Equivalence Task

Browser companion for the canonical `T000053-acquired-equivalence-task`.

## Contract

- Runtime: `psyflow-web`
- Variant: `html`
- TAPS contract: `v0.2.0`
- Canonical source: `T000053-acquired-equivalence-task`

## Preserved Flow

Face/fish image choices, staged training, transfer probes, feedback, response scoring, attempt summaries and final session summary are preserved.

## Runtime Note

The compiled graph contains up to eight attempts per training stage. Only active trials are exported. Stages progress at attempt boundaries after 8, 8 and 12 consecutive correct responses respectively or after the cap. A perfect run contains 44 decisions. The maximum is 208. The final 16 decisions include four novel probes without feedback.

## Development

Run shared runtime checks from `../psyflow-web`:

```bash
npm run typecheck
```

## Audit 2026-12-12

Use presentation_index for the observed sequence. Trial IDs may skip inactive attempts in the browser. Trial indices restart within each attempt. Training exports current_streak and the final choice of each attempt also stores criterion_met and attempt_status. The criterion uses the uninterrupted streak at the end of the attempt. Timeouts interrupt it and are counted as incorrect with missing latency. Analyze transfer_test separately by pair_kind. Overall accuracy on the end screen includes training. No pair codes or strategy hints are shown to participants. Historical web data used a single attempt per stage.
