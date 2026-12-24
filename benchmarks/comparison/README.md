# Four-way development comparison

Compare GPT and Claude with the recorded Gemma 4 26B A4B baseline on Even Ledger (`ledger`) and Minute Room (`slots`). The [Codex handoff](PROMPT.md) runs both tasks. No ZIP or additional fixture download is needed.

## Run from the repository root

Use Node 24 and a supported browser. Run `node agora.cjs doctor`. The runner calls the [CLI adapter](../../examples/cli-adapter.cjs) directly, without a dashboard or bridge server. Use already authenticated CLIs. See the [model guide](../../docs/models.md). Each generation starts fresh model sessions and may use paid capacity.

Set environment variables in the current process. Replace the model IDs before running. In PowerShell with separate CLIs, use

```powershell
$env:BENCH_GPT = 'your-gpt-id'
$env:BENCH_CLAUDE = 'your-claude-id'
$env:AGORA_CODEX_MODEL = $env:BENCH_GPT
$env:AGORA_CLAUDE_MODEL = $env:BENCH_CLAUDE
```

In Bash or Zsh, use

```sh
export BENCH_GPT='your-gpt-id' BENCH_CLAUDE='your-claude-id'
export AGORA_CODEX_MODEL="$BENCH_GPT" AGORA_CLAUDE_MODEL="$BENCH_CLAUDE"
```

If one Codex provider serves both models, set `AGORA_CODEX_MODEL` to both comma-separated IDs and unset `AGORA_CLAUDE_MODEL`. Do not enter secrets in these variables.

Run the following sequence for each task and provider. Replace `ledger` with `slots` and `gpt` with `claude` as appropriate. Generate all available pairs before scoring.

```sh
node benchmarks/comparison/run.cjs check ledger gpt
node benchmarks/comparison/run.cjs generate ledger gpt
# After all submissions are frozen
node benchmarks/comparison/run.cjs score ledger gpt
```

- **check** validates the public inputs and browser discovery without a model call. It does not verify sign-in.
- **generate** builds one pilot per task and provider. Each condition receives that pilot in a fresh context. It saves prompts, usage and HTML under the ignored `runs/comparison/TASK/PROVIDER/` directory. Treat this directory as private. Run one writer per pair. Repeat the same command to reuse saved calls. If a pending marker remains, reconcile the interrupted call and its cost before retrying. Preserve the old directory and use a clean worktree for a new trial.
- **score** verifies the frozen file hashes and runs all 15 browser checks on each saved version. It writes `summary.json` and per-file results. The ten held-out cases are public fixtures excluded from generation prompts. They cannot measure generalization to secret tasks.

## Interpret the scores

| Condition | Reviewers | Public browser observations before editing |
| --- | --- | --- |
| solo | Author self-review | No |
| soloVerified | Author self-review | Yes |
| direct | Three independent same-model reviewers | No |
| verified | Three independent same-model reviewers | Yes |

Even Ledger uses the brief ballot format. Minute Room asks for structured diagnoses. This controlled experiment uses single-round majority and one targeted patch at most. It does not run the live project scheduler or dispute workflow. A repair must resolve all measured public failures and preserve all public passes. A proposal without a reproduced target stays unaccepted. Compare `-candidate` files and retained outputs separately.

For each condition the allocation is 2,700 generated pilot tokens, 900 review tokens (three times 300 for teams) and 1,600 patch tokens. Total ceilings are 5,200 generated tokens, 30,000 reported input plus output tokens, and two hours of model calls. CLI token limits are requested in prompts. They cannot guarantee provider billing limits. Exclude incomplete conditions and rows with `comparable: false` from budget-matched claims. Actual CLI overhead, caching and reasoning can differ. Times include the shared pilot charge in each condition.

The per-task `gemma.json` files contain aggregate scores and usage from the original local runs. They omit model transcripts, local paths and credentials. Minute Room includes the interrupted pilot's first prompt charge. Use one within-model comparison per task. Multiple checks on one shared pilot are dependent.
