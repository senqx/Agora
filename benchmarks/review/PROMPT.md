# Local operator instructions

Set up and run the Agora direct review comparison on this computer. Use local inference only. Read [the benchmark guide](README.md) and [model instructions](../../docs/models.md). Prefer running the commands yourself. Keep chat short and save progress in the ignored runs/review/STATUS.md. If returning after an interruption, read that file and check running processes first. Never start a duplicate worker.

## Check before starting

- Record the commit, operating system, available RAM, disk, CPU, graphics devices and driver privately. Use Node.js 24 or newer and Git. Check the CLI help and run `node agora.cjs doctor` and `node benchmarks/review/run.cjs --verify`.
- Confirm the time budget, unmetered download authorization and required permissions together before unattended work. Use only official tools and verified catalog files. Reserve about 70 GB for all three models, more for duplicate weights. Do not install drivers, change permanent settings, publish files or use hosted inference. Keep services on loopback. Never send prompts, logs or secrets externally.
- Before sustained load, establish a separate local watchdog. Use fresh CPU package and GPU hotspot readings for GPU work. Use the operator's cutoffs and lower equipment limits. Never substitute a generic thermal zone. Sample every 2–5 seconds. Test simulated trips and missing telemetry. Stop owned load on a trip, missing samples for 15 seconds or loss of supervision. Require five minutes at least 10 °C below the cutoffs before retrying with less load. Limit retries to two per configuration. If supervision is unavailable, prepare the files, skip sustained load and report why.
- Optional Telegram setup is described below. Skip it if the operator is away and the bot has not been configured.

## Run

1. Start `node agora.cjs serve`. In a second terminal use `node agora.cjs public start-gpu gemma26`. Check `node agora.cjs public`, device logs and actual GPU offloading. Use one request at a time. Keep model downloads separate from offline inference. Verify that the model fits. Use partial offload if supported. Record CPU fallback separately.
2. Run the direct benchmark as documented, first gemma26, then qwen38, then gemma31. Use `node agora.cjs public stop ID` between models when idle. Keep the same prompts, roles and scoring. Do not pass the key or earlier results to models. Record engine version, weights, placement, context, throughput, free memory, temperatures and elapsed time. Log each milestone. Estimate completion from wall time after two cases. Use a local process for monitoring so progress does not depend on frequent chat turns.
3. If time permits compare the winner using local Ollama with identical weights. Then follow the [Ember guide](../ember/README.md) with a fresh local team and separate solo trial. Keep private browser checks hidden. Do not supply fixes, impersonate the user or bypass approvals. Record blocked work and continue independent trials.
4. At the deadline preserve checkpoints and stop owned services. Write runs/review/REPORT.md with completed pairs, solo, team and individual accuracy, false approvals and rejections, corrections, regressions, common mistakes, retries, elapsed time, throughput, resource peaks and exact resume commands. Separate direct review from development results. Do not infer general reliability from this small set.

## Optional Telegram

For team communication use [Agora plugins](../../docs/plugins.md). The operator creates a dedicated bot with [BotFather](https://t.me/BotFather) and starts a private chat with it. Use a confirmed private numeric chat ID. Never infer ownership from the first incoming message. Put AGORA_TELEGRAM_TEAM_TOKEN and AGORA_TELEGRAM_TEAM_CHAT in the service environment, replacing TEAM with the numeric team ID. Collect secrets locally through concealed input. Never print or commit credentials. For a launched team use `node agora.cjs plugins TEAM telegram notify` with the numeric ID. Do not enable remote control without explicit permission.

For standalone review progress, only if authorized, use a separate local notification process with the operator's confirmed destination. Send only model label, completed count, ETA and completion or blocker status. Never send ballots, filenames, code or logs. Do not poll the same bot from two clients. Telegram requires internet. If disconnected, keep local reporting active.
