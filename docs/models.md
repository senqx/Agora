# Models and providers

[Operator guide](operator-guide.md) · [Operations](operations.md) · [Plugins](plugins.md) · [CLI](cli.md)

## Offline operation

For an isolated team, copy the application, Node runtime, browser and verified model files onto the machine before use. A managed installation keeps its GGUF weights and platform runtime archives in `data/.agora-models/`. Transfer the matching archives for the OS, CPU and acceleration setting. You can also supply an absolute path in `AGORA_LLAMA_SERVER`. The catalog checks the pinned digests for cached downloads.

Set `AGORA_OFFLINE=1` before starting the server to prevent even an explicit catalog start from downloading missing files. For example, in PowerShell run `$env:AGORA_OFFLINE = "1"`, then `node agora.cjs serve`. Automatic startup always uses cached files. Missing files require separate provisioning. No external connection is needed for the built-in chat, review, testing, activity, recovery or local inference.

This setting controls Agora downloads. Localhost alone cannot prove that a provider works offline. Use only local weights, keep all assignments including A00 and Implementation local, disable cloud features in external runtimes, and avoid remote bridges for isolated teams. For strict isolation, deny outbound access at the host boundary except for explicitly enabled user messaging. An operator who selects a hosted GPT or Claude model separately must allow the provider connection.

## Local models and the team smoke test

Start the service with `node agora.cjs serve`. Open Models in Team Hub or run the following commands in another terminal in the same directory.

```sh
node agora.cjs public
node agora.cjs public start qwen38
node agora.cjs public
```

The catalog features three optional downloads. Expand **More models for testing** for two additional QA options. Role labels are suggestions and do not bind agents. Opening the catalog uses bundled metadata and does not download weights. Choose a single model on a 32 GB PC. Each agent can reuse that server. Use **Add model** to connect a different model or a server you manage without using the catalog.

| ID | Model | Weight download | Default port |
| --- | --- | ---: | ---: |
| qwen38 | [Qwen3.8 27B](https://huggingface.co/ggml-org/Qwen3.8-27B-GGUF) | 19.4 GB | 11926 |
| gemma26 | [Gemma 4 26B A4B IT](https://huggingface.co/unsloth/gemma-4-26B-A4B-it-GGUF) | 16.9 GB | 11927 |
| gemma31 | [Gemma 4 31B IT](https://huggingface.co/unsloth/gemma-4-31B-it-GGUF) | 18.3 GB | 11925 |
| r1qa7 | [DeepSeek-R1 Distill Qwen 7B](https://huggingface.co/bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF) | 4.7 GB | 11928 |
| r1qa32 | [DeepSeek-R1 Distill Qwen 32B](https://huggingface.co/bartowski/DeepSeek-R1-Distill-Qwen-32B-GGUF) | 19.9 GB | 11929 |

**Sizing guidance.** Allow 22 GB of disk space per download. Reserve memory for context, the runtime, other applications and the OS. Start with one 16384-token slot. A practical CPU target is 8 modern physical cores, AVX2 on x64 or NEON on ARM64, and high memory bandwidth. These are recommendations, not a measured performance floor. Run the team smoke test before committing to a long task. No inference CPU minimum applies when using a separate server. On hosts with less than 48 GiB total RAM the installer requires stopping one managed model before loading another. For both together, plan for 64 GB and check available memory.

**Upgrading.** Previously downloaded weights and bindings stay on disk. Retired catalog entries no longer auto-start. Reassign affected seats or serve the cached weights externally and register the server. New managed endpoints use offsets 4 and 5 to avoid reusing retired ports.

Review the linked model terms before installing. The first start downloads the selected Q4_K_M weights and a compatible llama.cpp runtime using curl and tar. The catalog pins revisions and verifies SHA-256 before use. Allow room for the download, the archive, the unpacked runtime and inference memory. Retrying resumes a partial download. If verification fails, check the file in .agora-models before replacing it. Preserve this private cache between restarts. You can set AGORA_LLAMA_SERVER to an absolute path to your own trusted executable.

### GPU acceleration

In **Models**, stop the idle managed model, select **Enable GPU acceleration** and start it again. The terminal equivalent is `node agora.cjs public start-gpu qwen38`. Use `node agora.cjs public` to inspect the status and GPU layer count. Windows x64 uses the verified Vulkan build. Apple silicon uses Metal. Elsewhere set `AGORA_LLAMA_SERVER` to an absolute path to a trusted GPU build before serving Agora. Check that `llama-server --list-devices` lists your device. No driver is installed by Agora.

The server chooses the layer count automatically. Agora requires a device and a positive offload report. If startup fails, clear the checkbox and start again. Successful starts remember the choice for automatic restart. The GPU can share memory bandwidth with the CPU. Compare the same prompt and output length before relying on a speedup. External providers control their own acceleration.

### Running local models

Wait for Ready before assigning work. The first local model supplies the global default only when no bindings exist. Other providers remain available through Add model and the adapter contract below. Use Workspace to change an individual member after launch. Local servers listen on loopback using a base of 11920 plus each model’s offset. Set AGORA_PUBLIC_PORT before first use to choose another base. AGORA_PUBLIC_SLOTS controls parallel contexts per model (1–8, default 1, 16384 tokens each). Start with one slot on memory-constrained systems. Each loaded model uses additional memory. AGORA_MODEL_SLOTS separately controls simultaneous smoke requests (default 2). More simultaneous requests can increase latency.

Stop an idle model with `node agora.cjs public stop qwen38`. Stop preserves bindings and weights, so callers need to wait for another start. Exiting the service closes its managed inference children. Active installations with cached weights resume on startup. Independently hosted providers stay under their owner's control. Avoid stopping the service during work.

### Reading the smoke score

**Agora accuracy** is the percentage of labeled cases where the final team decision is correct. Every case has equal weight. A complete decision requires all ballots and a strict majority. An incomplete decision stays in the denominator and earns zero credit. Report incomplete cases separately from wrong answers. When pooling runs, divide the sum of correct decisions by the sum of case counts. Repeated questions do not become independent observations.

In individual mode the first ballot stays private. Each NO triggers a private follow-up. For proposals without a registered executable check the voter must name the requirement and the specific failure. Agora retries an unusable explanation once. An explicit statement of uncertainty counts as approval. A missing response or unreadable ballot leaves the decision incomplete. Open Reviewed examples and expand Rejection feedback to inspect objections, including those from minority voters. This is a format and content screen. A model can still make a false claim. Check it against the proposal. Earlier test records may have no reasons.

The smoke CLI returns agoraAccuracy and results. Each voter has parallel arrays indexed by case. The initial array stores the first private choice, answers stores counted ballots, defaulted marks approvals due to uncertainty or unsupported objections, and reasons contains requirement, failure and attempt for each recorded rejection. Missing values are null. No other voter receives these data. Live projects ask for a supported objection and default explicit uncertainty to YES. They use their own ballot with an inline reason and send objections to the decision maker after voting closes.

### Individual initialization

Run `node agora.cjs team-new examples/team.distributed.json --draft` with the service running. This example uses a nonvoting A00 and 21 voting seats. Each seat has its own scope under `examples/profiles/A00/init.md` through `examples/profiles/A21/init.md`. To customize the team, copy the definition and its profiles directory together and edit the files in that copy. A00's brief guides orchestration. Voter briefs describe different responsibilities such as input handling, threshold behavior and test coverage.

The orchestratorInit field and each agent's initFile are relative to the team definition directory. Use UTF-8 files named init.md with 1–2500 characters. Agora imports a snapshot before creating the team. An initFile takes precedence over an inline brief. The original files are not watched. An existing team's responsibilities are still editable in Agora. Team creation uses the current provider bindings. Assign models through the normal team workflow or bind individual seats with the CLI.

When the team library is published, Agora writes derived profiles alongside skills in `data/library/team-ID/agents/Axx/init.md`. These are inspection copies. Changing a library copy does not change model instructions. Agora checks the previous snapshot hash before updating its copy and preserves locally modified files. Use distinct, relevant tasks to differentiate agents. Different profiles cannot guarantee independent mistakes.

### Distributed investigation and private voting

Smoke suites where every proposal matches a registered executable check use distributed investigation by default. An unregistered or mixed suite uses the individual workflow below. To select a mode explicitly, run one of these commands with the ID of an initialized team. The distributed option fails if even one check is missing.

```sh
node agora.cjs smoke 1 run cases.json --distributed
node agora.cjs smoke 1 run cases.json --individual
node agora.cjs smoke 1
```

1. Agora uses a deterministic permutation of each case's typed domain. Every seat gets one scheduled input. Assignments repeat only once the domain is exhausted. The allocator sees the proposal and permitted inputs, with no expected label.
2. Each model receives its own brief, team goal and proposal. It proposes a test input and gives a preliminary judgment. Invalid or duplicate inputs contribute no new coverage. The runner executes only the registered reference and candidate. A preliminary judgment never counts toward the final vote.
3. For each proposal the service waits for all investigators. It deduplicates failing inputs, removes authorship and discards peer opinions. A voter cannot see another voter's choice, reason, identity as a discoverer or running total.
4. The runner re-executes every shared failing input for every seat. A fresh, private model call receives one reproduced failure, or its own scheduled execution when no failure was found. It receives no chat history, peer prompt or prior ballot. Shared evidence does not force a vote. An unsupported NO or explicit uncertainty counts as approval. A missing final response or failed verification leaves the decision incomplete. A00 does not vote.
5. Agora closes the vote with the normal strict majority after all required responses. The local operator can inspect reports. The shared evidence section shows typed inputs and observed outputs. Agents have no access to this report through their prompts. Protect local reports and provider logs if separate people administer the models.

The smoke report includes per-case coverage, anonymous shared failures, preliminary and raw final choices, counted answers and default approvals. The progress total is two steps per voter per proposal. Inspect the error count and missing values before interpreting a result. The registered reference is a trusted dependency. A passing smoke suite measures the selected cases under that dependency. It cannot establish general reliability. Live project ticket votes continue using the project runner and its separate browser checks.


### Individual executable rejection evidence

The smoke runner matches the exact proposal text after trimming outer whitespace to a registered check. The bundled JavaScript review cases are in `src/browser/evidence.cjs`. Under Reviewed examples, look for Executable check. Other proposals use the written reason workflow. Live project reviews retain their project-specific tests and inline objections.

A rejecting agent supplies a JSON input, expected reference result and predicted candidate result. The service checks membership in the permitted input set, executes both local functions and compares the predictions with their outputs, including types. Both predictions must match and the two outputs must differ. Only the submitted input is evaluated. No expected label is provided to the voter. A failed attempt returns the status and submitted claim privately for one retry. If the model supplied a well-formed objection but could not substantiate it, the vote defaults to YES. An out-of-domain input, two equal outputs or a wrong prediction cannot justify a rejection. When neither attempt is usable because of malformed data or provider errors the ballot remains incomplete. A default approval says nothing about whether the proposal works. YES votes remain unchanged. An objection verified by execution counts as one ballot. It does not override the majority.

The smoke report records executable flags by case and evidence attempts by voter and case. The UI shows predictions and measurements in reference / candidate order. A verified mismatch only establishes a defect if the reference and input domain accurately represent the requirement.

To add your own cases, set AGORA_EVIDENCE_MODULE to the absolute path of a trusted CommonJS file before starting Agora. It runs with service privileges. Only load code you have reviewed. Use deterministic, bounded, synchronous functions with no side effects. Inputs may be safe integers or strings of up to 24 characters. Both functions must return a safe integer or boolean. For example, register a boundary defect with this module.

```js
module.exports = [{
  text: 'Allow at most three items. Proposed check is count < 3.',
  domain: [0, 1, 2, 3, 4],
  reference: count => count <= 3,
  candidate: count => count < 3
}]
```

Use the same text in a balanced smoke suite. Input 3 should yield true for the reference and false for the candidate. Changing the text requires updating the registration. Rerun after changing the verifier or its domain. Model replies and submitted proposals are always data.

### Before launch

Initialize every member, then open Team smoke test on the final setup screen. Existing teams can use Settings. Check the team goal and models. Draft teams can set a team default, which takes precedence over global assignments. Individual and role assignments for this team still win.

1. Enter 4–20 distinct decisions in pairs with equal numbers of expected approvals and rejections. Use concrete examples with enough context for a cold reviewer. Include realistic edge cases such as a test that would pass even if a reset button were broken.
2. Optionally ask the orchestrator for draft examples. Check every label and edit ambiguous proposals. Keep a separate set of new cases for retesting. Reusing tuned cases inflates confidence.
3. Run the test. Each voter receives its role, brief, goal and proposal independently. The expected answer stays with Agora. A00 coordinates and never votes. A missing or malformed response leaves that decision incomplete. Stop lets in-flight calls finish.
4. Inspect agent matches and missed examples. The report flags missing votes and individual approval or rejection accuracy below 75% for inspection. No score blocks launch. Interrupted or stale evaluations still need acknowledgement.
5. Edit a brief or model and rerun, or explicitly keep the configuration. You can also skip the test. The existing modeled launch floor still applies. Smoke scores compare against human labels. Workspace agreement compares against team outcomes. Shared mistakes can produce high agreement and poor results.

For the terminal, save a UTF-8 JSON array as cases.json. Each item has a text string and a boolean yes. The following example is for a team implementing an offline counter that starts at zero and increments by one.

```json
[
  {"text":"Display 0 before the first click.","yes":true},
  {"text":"Load the required script from a remote server.","yes":false},
  {"text":"After two clicks assert the displayed count is 2.","yes":true},
  {"text":"Add two on every click.","yes":false}
]
```

Use a matching team specification. Replace 1 with the returned identifier.

```sh
node agora.cjs team-new examples/team.example.json --draft
node agora.cjs smoke 1
node agora.cjs smoke 1 suggest
node agora.cjs smoke 1 run cases.json
node agora.cjs smoke 1
node agora.cjs launch 1
```

Use `smoke 1 assign PROVIDER MODEL` for a draft default, `smoke 1 stop` to cancel and `launch 1 --reviewed` only after reviewing a warning. Poll until complete. The latest result replaces the previous local Agora-smoke-ID.json. Save the CLI output separately for comparisons. A change to team context or assignments can mark it stale. Replacing weights behind an unchanged model ID requires a manual retest. Examples go to the providers you assigned and stay in local results. Keep sensitive content out of prompts and Git.


## Seven-member software team

Start the provider bridge below or register a local endpoint. Set a default binding and start Agora. In a separate terminal create the team with `node agora.cjs team-new examples/seven.json`. The example defines seven individual briefs and a separate orchestrator. It contains no provider credentials. Use the returned team ID in place of 0 and replace the example model IDs with ones the bridge serves.

```sh
node agora.cjs bind cli MODEL_FOR_ENGINEERS 0 Engineer
node agora.cjs bind cli MODEL_FOR_ORCHESTRATION 0 A00
node agora.cjs bind cli MODEL_FOR_TESTS 0 Tester
node agora.cjs agents 0
```

Create a project and run `node agora.cjs run PROJECT_ID` for the [task workflow](workflow.md#task-workflow). Developers take turns, so binding the two engineers to different model families gives each repair a fresh view. Agora prefers testers and triage agents from another model family than the developers. With one author and six reviewers, five matching votes reach 80%. Mandatory checks still apply. Use a fresh team for comparisons and record the exact bindings.

## Low-effort Codex and Claude bridge

Use the installed, authenticated CLIs. Set the model IDs supported by your account. Omit either variable to serve just one provider. For example, start a Codex bridge in one terminal with

```sh
AGORA_CODEX_MODEL=gpt-6.3-astra,gpt-6.2-sol,gpt-6.1-terra,onprem/Qwen3.8-Flash-Next,claude-sonnet-5,claude-opus-4-8 node agora.cjs bridge examples/cli-adapter.cjs 11888
```

Each variable accepts comma-separated model IDs. The example uses a managed Codex provider with access to all six IDs. For a separate Claude CLI, move its model IDs to `AGORA_CLAUDE_MODEL`. In another terminal, register the bridge once and start Agora with consensus voting.

```sh
node agora.cjs add cli http://127.0.0.1:11888/v1
node agora.cjs bind cli gpt-6.2-sol
node agora.cjs models
AGORA_MODEL_SLOTS=2 node agora.cjs serve
```

Use Models to override individual roles. Each request launches a fresh CLI process and sends the transcript to that provider. The model list reflects configuration. Test actual access before starting a team. Output budgets and schemas are prompt instructions. A full project can make hundreds of calls even at low reasoning effort.

## Provider and adapter contract

Direct registration supports two standard JSON operations. For endpoints identified as llama.cpp, the project runner requests streaming chat completions and accepts a standard JSON response as well. A streamed implementation should send text deltas, a finish reason and the final `[DONE]` event. Use a generic adapter for a provider that cannot support llama.cpp requests.

1. GET /v1/models returns an object containing a data array. Each item has a string id.
2. POST /v1/chat/completions accepts the chosen model, system and user messages, temperature and max_tokens. It returns choices[0].message.content as nonempty text and should supply finish_reason. Long implementation responses ending in length are rejected. A reasoning-only, tool-only, multipart or empty response does not satisfy the contract.

```json
{"data":[{"id":"my-coder"}]}
```

```json
{"model":"my-coder","messages":[{"role":"system","content":"Review this implementation."},{"role":"user","content":"Does the button have a label?"}],"temperature":0.25,"max_tokens":80}
```

```json
{"choices":[{"message":{"role":"assistant","content":"YES. The button has a visible label."},"finish_reason":"stop"}]}
```

### Ollama

[Ollama](https://ollama.com/) is an optional local runtime. Start Ollama separately. With a model already downloaded, register its [OpenAI-compatible endpoint](https://docs.ollama.com/api/openai-models) and use an exact model ID from the listing.

```sh
ollama list
node agora.cjs add ollama http://127.0.0.1:11434/v1
node agora.cjs models
```

For example, if installed, bind `node agora.cjs bind ollama qwen3.8:27b 0 Implementation` for team 0. On a 32 GB host start with one loaded model and one active request. Check `ollama ps` while the model is active to verify CPU/GPU placement. Ollama controls acceleration for its own models. Agora's GPU switch applies only to managed llama.cpp runtimes.

For a different API, use a local gateway. The included examples/ollama-adapter.cjs illustrates a native adapter. For a server with a compatible /v1 API, registration alone is simpler.

```sh
node agora.cjs bridge examples/ollama-adapter.cjs 11888
```

In another terminal, run `node agora.cjs add native http://127.0.0.1:11888/v1`, then `node agora.cjs models`. Bind the desired model. The example connects to the native Ollama service already running on 127.0.0.1:11434. It does not install Ollama.

Agora refuses a single model response larger than 32 MB, including streamed reasoning, so a faulty server cannot fill memory. The request fails like any other provider error.

A trusted CommonJS adapter exports two async functions. models() returns a list of strings. chat(request, signal) converts the request to its provider's format and returns a string or an object with content, finish_reason and optional usage. For token reporting, pass through prompt_tokens, completion_tokens and total_tokens when available. Pass the abort signal through when possible. Translate provider timeouts, context length and truncation explicitly. The bridge rejects browser-origin requests and unknown models, limits request size and returns an error on adapter failure. It executes code with the operator's account permissions. Only start code you have reviewed. Do not take a module path from a prompt or URL.

This design also permits a gateway to reach a hosted service. In that case the gateway's token, vendor terms, data transfer, billing, retention and retry behavior are the operator's responsibility. A loopback URL does not prove that a gateway keeps data local. No hosted inference account is built in. Do not assume support for a vendor merely because a desktop app is installed.
