# Orbit Lab clean runs

[How a team works](../../docs/workflow.md) · [Operator guide](../../docs/operator-guide.md) · [Correction rules](../../docs/corrections.md)

Orbit measures whether a team can build and test an offline number puzzle from a clean workspace. Choose the planner-led run or the staged interface run before comparing results. Both use the same [brief, roles and model bindings](team.json).

Use a dedicated local Agora instance on port 4317. The setup command deletes the previous idle Orbit Lab benchmark project, Alpha team, its published library and bindings. It refuses other active teams and projects. Save any desired results outside Agora's projects and library first.

1. Start Agora with `node agora.cjs serve`. Run all commands from the application directory. Run `node agora.cjs public start qwen38` and wait for Ready. The default fixture uses one Qwen3.8 27B runtime for all seats on a 32 GB machine. Confirm each model ID with `node agora.cjs models`. The exact bindings are in team.json. Keep model versions, quantization and server parallelism consistent.
2. Run `node benchmarks/orbit/fresh.cjs setup`. This creates a new team from the 16 profile files, four groups and five group links. It verifies profile uniqueness. Only the orchestrator is outside the 15-person electorate. A01–06 cover engineering, A07–10 testing, A11–13 review, A14 planning and A15 design. The planner chooses ticket owners. Participation in a ballot does not imply the voter implemented a feature.
3. Record the printed IDs. Open `http://127.0.0.1:4317/team/TEAM/?project=PROJECT#workspace` and share the link with the observer before starting. Switch to Tasks for ticket status.
4. Run `node agora.cjs run PROJECT --distributed` once, substituting the new numeric project ID. Do not resume, seed a prototype, copy old artifacts, change votes or patch the game. File requests use the current project's published workspace. The Implementation binding handles artifact authorship. Each peer votes using its own assignment. Changing models creates a different benchmark configuration.
5. Inspect the outcome, including invalid drafts, response times, vote completeness, correction attempts, approved tests, browser results and launch documentation. Check gameplay independently before accepting a release. Agreement alone cannot establish accuracy. Record framework changes between trials. A new ID isolates project context but does not guarantee identical model outputs or clear provider-side logs.
6. Save a summary outside team-visible directories. For a retry repeat from step 1, including setup. Use `node benchmarks/orbit/fresh.cjs reset` only to remove an idle fixture without creating its successor. Stop any temporary inference processes after the experiment.

## Repeating the staged interface benchmark

Record the revision of [interfaces.json](interfaces.json) with every run. Its optional `gates.layout` checks require the board, score, status display and two buttons to exist exactly once before the layout vote. These five static checks run separately from the integrated pilot, update and independent browser suites. In earlier runs the first evidence of a missing control could arrive during integration.

Use the setup above. Replace step 4 with `node agora.cjs run PROJECT --distributed --interfaces benchmarks/orbit/interfaces.json`. Replace PROJECT with the printed numeric ID. The interface file assigns separate owners and provides public examples for this benchmark. This evaluates an operator-specified decomposition. It does not measure how well an unassisted planner would design the team. The implementation model writes the helpers, static layout, integration, tests and additive feature on behalf of assigned agents. The smaller assigned models handle the planner, individual reviews and private votes.

For the bounded reasoning configuration, start the implementation server with `--reasoning auto --reasoning-budget 768` and two slots. Set `AGORA_IMPLEMENTATION_THINKING=1` in the environment of the Agora server before launching it. A different provider may lack these options. Keep public model identities, server settings and the interface revision in your experiment notes. See [correction rules](../../docs/corrections.md).

## Record the outcome

Replace PROJECT with the project number. With the service running, use `node agora.cjs status PROJECT` to follow live work and `node agora.cjs chain PROJECT` to read the milestone history. Keep operator exports private.

After the session ends, run the following commands from the same installation. They read saved evidence without making new model calls.

```sh
node agora.cjs audit PROJECT
node agora.cjs check PROJECT
```

Audit the journal even if the team stops early. The second command needs a submitted build and an approved suite for its stage. It reruns that suite on the latest submission. To select an earlier build, append its session and version numbers. Record any requests for operator direction. Answering a request or resuming a session makes the run assisted.

### Independent inspection

1. For the staged interface run, use `node benchmarks/orbit/verify.cjs PROJECT VERSION`. The 46 browser cases comprise 20 gameplay scenarios, two checks of printed numbers and 24 tests that isolate a single remaining pair. The original digest is verified before execution. Failures do not change the project.
2. If these checks expose a last-pair defect in the terminal-state helper, the optional command `node benchmarks/orbit/inspect.cjs PROJECT INSPECTION --repair` creates a separate review. INSPECTION is a new positive sequence number. This command is specific to this defect. Use only a trusted local benchmark with its original loopback model servers available. It uses the original role profiles, implementation model and voters. Supply the same reasoning environment as the original run. It neither calls hosted services nor changes the original journal.
3. The helper owner gets up to four targeted attempts. The owner cannot rewrite the page. Each edit is applied to the exact approved module and evaluated in isolated browser frames. A revision must pass all applicable cases and receive a private majority vote before the runner publishes it under `Orbit-benchmark-results/Inspection-PROJECT-INSPECTION/`. The directory also records local JSON events and inference metadata. Do not share that directory as a public download.
4. To replay the recorded patch and run additional single-vacancy checks, use `node benchmarks/orbit/inspect.cjs PROJECT INSPECTION --verify`. This step needs a supported local browser and the preserved project files. No model server is needed. An archived `Orbit-benchmark-results/Alpha-PROJECT-backup/` snapshot takes precedence over the live project path. Verification checks internal consistency, voter membership and hashes. A local journal can be edited by its owner and provides no external proof of authenticity.

Report clean-run results separately from later repairs. Compare initial and final majorities, individual changes, invalid messages, incomplete decisions and mandatory check failures. For legacy runs include how many approvals came from unsupported objections. Independent browser checks are not independent samples of general task reliability.
