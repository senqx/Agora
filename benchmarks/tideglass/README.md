# Agora · Tideglass benchmark

Start Agora with Start-Agora.cmd or run `node agora.cjs serve` in the installation folder using Node 24. Open http://127.0.0.1:4317/benchmark for this scripted demonstration. It runs fixed worker threads, not models, and does not use the task workflow. For a real model trial, follow the [Ember Tiles guide](../ember/README.md). Firefox, Chrome, Chromium or Edge is required for verification. Set AGORA_BROWSER to the executable path if detection fails.

## Presenting the demo

Choose **Replay** to present the most recent completed run without changing your team list. Click a timeline segment to inspect a checkpoint. Select any portrait to see that worker’s assignment and results. The linked workspace is the current team, even during replay.

Choose **New run** and **Start guided run** for a new, persistent team. Allow about four minutes. Pause holds at a checkpoint, Next advances one checkpoint, and Skip waits removes the remaining presentation pauses. The unguided option performs the same work without pauses. Closing the page leaves the run active. Return to /benchmark to rejoin it. Leave team settings unchanged while it runs. A service restart interrupts a run.

## What is measured

Three AI collaborators worked on the original engine, interface and independent QA fixtures. Their handoff notes accompany the sources. Each subsequent benchmark starts from the same inputs. It exercises team creation, a scripted setup conversation, saved per-worker assignments, an A08 edit, four groups, lead routing, the shared release skill, a creation vote and a measured task. The orchestrator coordinates 21 local Node worker threads. After initialization all 21 vote on the proposal, ownership, coverage, component behavior, each release, any proposed repair and publication. Two integrate fixed sources and 19 others supply specialist evidence. The decision count follows the work. Setup choices remain operator actions. Messages count completed dispatches, including acknowledgments within the same dispatch. Lead hops are included in the route.

The first build deliberately replaces accumulated merge points with the most recent merge. Any failed required check blocks delivery, even when a majority approves. The engineer worker has one specific repair rule that requires a matching defect report. Unknown defects escalate. The cap is three builds. The browser worker exercises keyboard, swipe, undo, theme, restart and a known winning path on desktop and mobile. One seed demonstrates reachability. The checks share dependencies and are not independent estimates of intelligence. The simulator’s admission threshold is a modeled assumption. This run cannot establish 95% real-world reliability or measure time to write a game from a blank file.

Elapsed time includes presentation pauses. The second timer subtracts checkpoint waits and still includes I/O, boot and browser startup. Each component and release ballot is scored against the controlled fixture. Single-merge probes can miss a multiple-merge error. Unscored approvals still count for participation. The report and release are stored as Agora-run-N.json and Tideglass-N.html beside the service. Open /benchmark#run-N to revisit an archived report. The game route verifies SHA-256 before serving.

## In-app chat and external adapters

In-app chat is the default. The demo sends the brief and status requests locally. The external bridge is disabled by default. A separate trusted adapter must authenticate the provider event, verify the sender, deduplicate deliveries, map the conversation to a configured address and return the response through that provider. No external account is included or contacted.

Set AGORA_BRIDGE_TOKEN to a private random token of at least 32 characters and AGORA_BRIDGE_BINDINGS to a JSON array such as

    [{"team":3,"provider":"teams","address":"example-thread-id"}]

Restart Agora with those environment variables. The adapter on the same machine sends a POST to http://127.0.0.1:4317/bridge/message with Content-Type application/json, Authorization Bearer followed by the token, no browser Origin, and this JSON body

    {"team":3,"provider":"teams","address":"example-thread-id","text":"status","priority":2}

Use email, teams, slack or telegram as the provider. The team must be live with chat enabled. The response contains the same team, provider and address plus reply. Chat commands can affect the task queue. Keep the endpoint local, restrict senders and protect the token.

