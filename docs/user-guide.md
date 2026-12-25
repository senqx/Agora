# Your first project in Agora

Agora runs a team of model-backed agents on your machine. The orchestrator receives your brief. Agents propose, build and test changes. You can follow the work in a browser, in a terminal, or both.

[Command reference](cli.md) · [Operator guide](operator-guide.md) · [Guide for AI assistants](ai-guide.md)

## 1. Start Agora

Use a writable copy of the repository and Node.js 24 or newer. The runtime uses built-in Node modules. Git is useful for updates and local source history. For executable browser tests, install Firefox, Chrome, Chromium or Edge. The browser you use to open the dashboard is independent of the executable used for tests. To select Firefox explicitly, set `AGORA_BROWSER` before starting Agora. Run `node agora.cjs doctor` and verify the selected path. On Windows PowerShell use `$env:AGORA_BROWSER = "$env:ProgramFiles\Mozilla Firefox\firefox.exe"`. On Linux use `export AGORA_BROWSER="$(command -v firefox)"`. On macOS use `export AGORA_BROWSER=/Applications/Firefox.app/Contents/MacOS/firefox`. Firefox checks use a temporary profile and a one-use loopback address. The test frames keep the same sandbox restrictions as Chromium. Missing evidence is retried once. A missing result cannot approve or reject a build.

```sh
git clone https://github.com/senqx/Agora.git
cd Agora
node agora.cjs --version
node agora.cjs doctor
node agora.cjs serve
```

If you already have the files, start in the directory containing `agora.cjs` and skip the first two commands. Leave the service terminal open. Open the printed address, usually [Team Hub](http://127.0.0.1:4317). The Windows launcher is `Start-Agora.cmd`. Closing the browser leaves the service running.

Use a second terminal in the same directory for the remaining commands. Set the same `AGORA_PORT` in both terminals if you change the port. To explore without downloading a model, skip to creating the sample team. A real run requires model assignments.

## 2. Connect a model

Choose one path.

- **Built-in catalog.** Open **Models** and start a model, or run `node agora.cjs public` and then `node agora.cjs public start qwen38`. Check model terms and disk space first. For a 32 GB PC choose one model. Allow 22 GB free on disk. See [model choices](models.md). Wait for the model to report Ready.
- **Existing server.** Start your OpenAI-compatible service and register its local address. The example below uses port 11434. Replace it with the port of your service.
- **Other APIs.** Run a trusted [bridge or gateway](models.md#provider-and-adapter-contract) locally. A gateway can forward prompts and project data to a paid or external service. Confirm its settings before sending work.

```sh
node agora.cjs add lab http://127.0.0.1:11434/v1
node agora.cjs models
```

The first command registers a provider named `lab`. The second lists the model IDs it advertises. Use the exact spelling. A desktop subscription alone does not make an inference endpoint available. See [authentication](operator-guide.md#authentication) for local tokens.

## 3. Create the team

In **Team Hub**, choose **Create team**, name the team and describe its purpose to the orchestrator. Choose **Ask the orchestrator** to get roles and counts that fit that purpose from the orchestrator’s model, or configure each member yourself. Nothing changes until you choose **Use suggested team**. Set instructions, communication and model assignments. You can reuse this team across projects.

For a reproducible example, use the supplied [team definition](../examples/team.example.json) in a clean installation instead. It creates Mosaic Lab with 21 voters and one nonvoting orchestrator.

```sh
node agora.cjs team-new examples/team.example.json
node agora.cjs teams
```

Use the returned team ID wherever this guide shows `0`. If you registered `lab`, replace `MODEL_ID` below with a discovered model. For catalog models, check the default assignment with `agents`.

```sh
node agora.cjs bind lab MODEL_ID 0
node agora.cjs agents 0
```

One model can serve every seat. To specialize a role or seat, append the exact role or an ID such as `A01` to `bind`. A00 is the orchestrator. Use **Change model** in an idle Workspace for an existing agent’s guided handoff. For a calibration run before launch, start with `team-new examples/team.example.json --draft` and follow the [smoke test guide](models.md#before-launch).

## 4. Give the team one goal

Use either the chat or the direct project commands. Using both can create duplicate projects.

**Chat.** In Workspace, open the orchestrator at the lower right. Ask for a small standalone browser product, such as a timer with start, pause and reset. Answer any clarification, inspect the proposed action, then approve it. Check **Projects** for the resulting project and team.

**Terminal.** Create a brief directly. The example uses a team ID of 0 and a returned project ID of 1. Replace both with your actual IDs.

```sh
node agora.cjs project-new 0 Timer "Build an offline interval timer" "Start, pause and reset work. Show elapsed seconds. Support light and dark modes."
node agora.cjs projects
node agora.cjs run 1
node agora.cjs watch 1
```

A successful start confirms that Agora accepted the request. The first question asks you to approve the acceptance tests the orchestrator drafted from your brief. Read them with `node agora.cjs tests 1` while the question is pending, then approve them or describe changes in chat or with `answer`. The team checks every version against them and asks again only for decisions the brief does not settle. To supply your own tests before the first run, use `node agora.cjs tests 1 FILE.json`. [Formats](formats.md#acceptance-tests) describes the file, and [examples/tests.2048.json](../examples/tests.2048.json) is a complete example. Follow the project to see whether the team delivers. The bundled development runner targets standalone browser projects. Other software workflows may require a custom runner or test harness.

## 5. Monitor and respond

Open the project’s **Workspace** for agents and activity, **Tasks** for accepted open tickets, **Project files** for files and revisions, and **Team library** for shared knowledge. Use the theme switch to change the appearance.

Select a role beside the team name to highlight its members. Ctrl-click or Command-click adds another role. Open **Roles** on smaller screens. Blue steps in Team Activity indicate a request for your decision or your answer. **Live** brings the newest step back into view.

Open Orchestrator chat from the lower right. To request a skill while the team is idle, try “Ask A03 to draft a smoke test checklist as a skill for the team library.” Review the assignment and choose **Apply**. The selected model drafts the file. Open **Team library** to review, reject or publish it. Shared project files and agent profiles expand separately.

| Indicator | Meaning |
| --- | --- |
| Voting | The team is in a ballot or discussion round. Members may be in different request states. |
| Queued | Agora is waiting for a free request slot. |
| In flight | Agora sent a request. The provider may still have it queued. |
| Generating | The provider has started streaming output. A provider returning one complete response stays in flight until it finishes. |
| Waiting | The agent needs input, a dependency or the round’s outcome. Check the named dependency or question. |
| Ready for inspection | The team approved a candidate. Inspect it and check the acceptance criteria. |

These are sampled observations. Short calls may finish between updates. A request slot is independent of CPU core count. For the per-agent list in a terminal use `watch`, or inspect `requests` in `status 1 --json`. Ctrl+C in the watcher only stops watching.

```sh
node agora.cjs status 1
node agora.cjs disputes 1
```

A developer builds each version while a tester writes hidden tests, and developers take turns on repairs. Each repair task in **Tasks** lists the failing scenario, its expected result and what the build did. Every agent except the version's author votes privately. At least 80% YES approves and at least 80% NO returns the proposal for revision. A split, or a NO that cites a failed test, triggers one anonymous exchange and a final private ballot. A proven failure blocks the work. If the team still cannot agree, the orchestrator proposes a resolution and everyone votes once more. If that fails, reply in the orchestrator chat or your primary chat channel, or use the **actual request ID** in `node agora.cjs answer 1 REQUEST_ID "Your direction"`. Your direction is binding. Mandatory checks still apply. Read [voting](voting.md) and [states, thresholds and escalation](decisions-and-recovery.md).

If a repair fails, open **Tasks** to see what the browser observed. The next developer starts from the retained version. A new entry in the activity chain records an attempt, so check which version passed before you inspect the files. A separate agent can suggest a cause once per failed baseline. The repair must fix each targeted failure and preserve earlier passes across all three browser runs. When two repairs that follow a rejected review both break the same approved test, the orchestrator asks whether the test or the review is right. Dropping the test removes it from the project's acceptance tests. See [the repair workflow](workflow.md#task-workflow).

## 6. Inspect delivery

Follow the launch path and README supplied in the orchestrator’s message. Run the approved tests and verify the activity record locally.

```sh
node agora.cjs check 1
node agora.cjs audit 1
```

Try important actions yourself. These checks cover recorded requirements and reviewed examples. A team can agree on an incorrect answer. If you find a reproducible bug, keep the project active and use `node agora.cjs repair 1 "Reset leaves the old time visible after a pause"`. Monitor the new attempt. When satisfied, use `finish 1` in the CLI or the project controls. Finish or archive retains history and makes retrospective review available.

## 7. Leave, resume or move

For a short pause, use `pause 1` and `resume 1`. Before shutting down the service mid-project, use `suspend 1` and confirm **Interrupted**. Restart Agora and its providers, then use **Resume activity** or `recover 1`. Use `stop` only to cancel.

Open a saved step in Team Activity and choose **Save through this step** to continue from that point in a separate project. If the service finds a damaged live journal at startup, check the restored event before choosing **Resume activity**. [How to recover an earlier step](decisions-and-recovery.md#restore-a-completed-step)

For a move, use **Projects → Save activity** or `export`. Use **Open activity** or `import` on the destination. Preview the suggested team and its models before restoring. Keep the file private. It contains project work, user messages and private ballots. [Transfer walkthrough](decisions-and-recovery.md#move-activity-to-a-new-team)

## Common problems

| Symptom | Next check |
| --- | --- |
| Wrong workspace or no service | Confirm working directory, port and running service in both terminals. |
| Unassigned or unavailable model | Compare `models` with `agents TEAM`. Check the exact ID and any agent or role overrides. |
| Slow round | Look for queued requests. Check provider capacity and memory before raising concurrency. |
| No task yet | Check the stage in Workspace. Development starts after you approve the acceptance tests. |
| Waiting for your direction | Use the pending request shown by the CLI or orchestrator. Do not start another run. |
| Browser unavailable | Run `doctor` and set `AGORA_BROWSER` to an absolute browser executable path before restarting the service. |

See the [operator troubleshooting table](operations.md#troubleshooting) and [security guidance](../.github/SECURITY.md).
