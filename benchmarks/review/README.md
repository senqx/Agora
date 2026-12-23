# Direct review benchmark

[Operator prompt](PROMPT.md) · [Model setup](../../docs/models.md) · [End-to-end comparison](../ember/README.md)

Compare one neutral reviewer with a majority of 15 independent role prompts on 32 fixed JavaScript cases. There are 16 valid and 16 defective submissions. Each requirement specifies three calls. The runner collects raw initial ballots only, before deliberation, correction or dispute handling. The same model fills all roles. A team uses 15 times as many first calls as a solo reviewer.

## Start from the repository root

Use Node.js 24 or newer. No external kit, npm install or credentials are needed for offline verification.

```sh
node benchmarks/review/run.cjs --verify
```

This exercises the voting code with synthetic replies, checking 512 request digests without inference or scoring. The frozen model name in the digest normalizes model IDs across runs. The request builder reads blind.json and digests.json. Keep fixtures/key.json and scores away from the reviewers. The cases are public, so treat repeated runs as comparisons on known inputs.

## Run with a local model

Start a loopback llama.cpp server with an OpenAI-compatible chat endpoint, structured output, thinking disabled and one slot. You can use Agora's managed GPU server from [Models](../../docs/models.md). Check the actual model ID at /v1/models and the numeric port. For authentication, set AGORA_REVIEW_TOKEN in the runner environment only. Never put credentials on the command line.

```sh
node benchmarks/review/run.cjs gemma26 MODEL_ID 11927
node benchmarks/review/scores.cjs
```

Replace MODEL_ID with the server's exact alias. Use qwen38 or gemma31 as the first argument for the other models. Supply their actual ports. The label identifies saved results. Each call uses temperature 0 and up to 430 generated tokens. Prompts run sequentially, alternating which arm goes first. A call times out after 20 minutes. A transport error stops the runner before scoring the interrupted arm. Restore the endpoint and repeat the same command to reuse completed responses. Allow for retries on invalid ballots. The runner does not supervise temperatures or start or stop model servers.

Results stay under ignored runs/review/LABEL. Run one writer per label. Rerun the same command with identical settings to reuse completed responses and ballots. Save a separate checkout for a different configuration. Keep the JSONL and raw ballot files private. Scoring reads completed pairs and writes runs/review/scores.json. The individual count has 15 trials per completed pair. Corrected and lost count respectively solo mistakes the team fixed and solo successes the team lost. Wall time includes gaps between recorded requests. Measure startup and cooldown separately.

After all three runs, `node benchmarks/review/scores.cjs best` selects the highest team score, then fewer false approvals, higher solo score and lower request time. To repeat with Ollama, use the same weights and a label such as `ollama-gemma26` with the actual Ollama model tag and port. This uses /api/chat and checks /api/ps for GPU placement. Document any template and runtime differences.

The standalone runner does not create Agora projects or Telegram events. For a development trial use Ember separately.
