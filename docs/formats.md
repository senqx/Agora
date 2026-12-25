# Formats

[Workflow](workflow.md) · [Voting](voting.md) · [CLI reference](cli.md)

This page defines every format that the user, the orchestrator and the agents exchange in the [task workflow](workflow.md#task-workflow). Each one keeps messages short and checkable, so weak and strong models can follow it and Agora can verify the reply before anyone acts on it. Models receive a compact copy of the scenario reference from `src/workflow/scenarios.cjs`. A reply that breaks a format gets one retry with the exact error and is recorded as **Draft retry**.

- [Acceptance tests](#acceptance-tests) · [Contract](#contract) · [Scenario](#scenario) · [Text form](#text-form) · [Browser steps](#browser-steps)
- [Agent replies](#agent-replies) · [Tasks](#tasks) · [Ballots](#ballots) · [Questions to you](#questions-to-you)
- [Session files](#session-files) · [Token report](#token-report) · [Formats described elsewhere](#formats-described-elsewhere)

## Acceptance tests

A project has one set of acceptance tests, a JSON object with a `contract` and a list of `scenarios`. The orchestrator drafts it from the brief and you approve it once. You can also supply your own with `node agora.cjs tests PROJECT FILE.json`. [examples/tests.2048.json](../examples/tests.2048.json) is a complete example for a 2048 game.

```json
{
  "contract": { "load": {}, "state": {}, "keys": [], "controls": {}, "display": {} },
  "scenarios": [{ "id": "A1", "title": "…", "given": {}, "when": [], "then": [] }]
}
```

### Contract

The contract is the only interface a test may use. Developers and testers work from it without seeing each other's work, so a correct test and a correct page always agree on names and data shapes.

| Field | Meaning |
| --- | --- |
| `load` | Schema of the object passed to `window.agora.load(object)`. Required. Its type is `object`. |
| `state` | Schema of the plain data returned by `window.agora.state()`. Required. Its type is `object`. |
| `keys` | Key names a test may press, such as `ArrowLeft` or `Enter`. |
| `controls` | Elements a test may click or type into, as `{"#new": "starts a new game"}`. |
| `display` | Elements a test may read, as `{"#score": "current score"}`. |

Selectors are a single id, class or tag name, such as `#score`, `.tile` or `canvas`. Schemas use this subset of JSON Schema: `type` (`object`, `array`, `number`, `integer`, `string`, `boolean`, `null`), `properties`, `required`, `items`, `enum`, `minItems`, `maxItems`, `minimum`, `maximum` and `description`. Any other keyword is refused.

The page must follow these rules.

- `window.agora.load(object)` replaces the whole state with the object, uses defaults for omitted fields and renders the result at once.
- `window.agora.state()` returns a new plain JSON object that matches the `state` schema.
- Keys arrive as `keydown` events on `document`. Controls and display elements carry exactly the listed selectors.
- Every action changes the state synchronously. Animation may follow, but `state()` and the display already show the result.
- Random and time-based behavior follows `load` fields that control it, such as `"spawn": false` for random tiles or a paused clock with a step key.

### Scenario

A scenario is one behavior in Given, When, Then form.

| Field | Meaning |
| --- | --- |
| `id` | Short and unique, such as `A1`. A letter followed by up to 15 letters, digits, dots, dashes or underscores. |
| `title` | The behavior in a few words. At most 120 characters. |
| `given` | Optional. The object for `window.agora.load`. It must match the contract's `load` schema. Without it the scenario starts from the page's initial state. |
| `when` | Optional list of actions: `{"key":"ArrowLeft"}`, `{"click":"#new"}` or `{"input":["#size","4"]}`. |
| `then` | One or more expectations, checked in order. |
| `examples` | Optional table of cases. See below. |

| Expectation | Passes when |
| --- | --- |
| `{"state":"board.0","equals":[4,0,0,0]}` | The value at the path equals the given value. Object key order does not matter. |
| `{"state":"rpm","near":3000,"within":50}` | The number at the path is within the tolerance. Use it for measured or computed numbers. |
| `{"state":"board","unchanged":true}` | The value at the path still equals the value that `given` set. |
| `{"text":"#score","equals":"14"}` | The trimmed text of the first matching element is exactly the string. |
| `{"visible":"#over","equals":true}` | At least one matching element is visible, or none is for `false`. |
| `{"count":".tile","equals":2}` | The number of matching elements. |

A path uses dots and array indexes, such as `board.1.3` for row 1, column 3. Every path must exist in the `state` schema and every expected value must fit it. Actions and selectors must come from the contract.

`examples` turns one scenario into several. Write `"$name"` wherever a value changes, and give one object per case. A whole `"$name"` string takes the value with its JSON type. Inside a longer string, such as `"cylinders.$i.stroke"`, the value becomes text. Each row becomes its own scenario with the id `A3.1`, `A3.2` and so on.

```json
{
  "id": "A3",
  "title": "Tiles slide in the pressed direction",
  "given": { "board": [[0, 0, 0, 0], [0, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], "spawn": false },
  "when": [{ "key": "$key" }],
  "then": [{ "state": "$cell", "equals": 2 }],
  "examples": [{ "key": "ArrowLeft", "cell": "board.1.0" }, { "key": "ArrowRight", "cell": "board.1.3" }]
}
```

Limits: 24 acceptance scenarios after expanding examples, 40 browser steps per scenario and 2,000 characters for a `given` object. Two scenarios with the same starting state and actions cannot expect different values for the same thing.

### Text form

People and models read scenarios in this form. You see it when you approve the tests, in `node agora.cjs tests PROJECT` and in every repair task.

```text
A1 · Equal tiles merge when sliding left
  Given board [[2,2,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], score 0, spawn false
  When pressing ArrowLeft
  Then board.0 is [4,0,0,0]
  Then score is 4
```

The contract appears as a summary, for example `window.agora.load({board array, score integer, spawn boolean})`, followed by the keys, controls and display elements with their descriptions.

### Browser steps

Agora compiles each scenario into steps for the isolated browser runner. Every session also adds contract cases that check the startup state and every `given` against the `state` schema. Approved suites are saved as `acceptance.json`, a list of `{"name": "...", "steps": [...]}`.

| Step | Effect |
| --- | --- |
| `["load","agora","{…}"]` | Calls `window.agora.load` with the JSON object. |
| `["key","document","ArrowLeft"]` | Sends a `keydown` event. |
| `["click","#new"]` and `["input","#size","4"]` | Clicks an element, or sets its value and sends `input` and `change`. |
| `["state","board.0",[4,0,0,0]]` | Compares the value at a state path. |
| `["near","rpm",50,3000]` | Compares a number within a tolerance. The tolerance comes before the expected value. |
| `["schema","agora","{…}"]` | Checks the whole state against a schema. |
| `["text","#score","14"]`, `["visible","#over",true]`, `["count",".tile",2]` | Read the page. |

A failure reads `Step 3 · board.0 expected [4,4,0,0] got [8,0,0,0]`. Suites saved by earlier versions can also contain `fixture`, `swipe`, `attr`, `remember` and `unchanged` steps, which `check` still runs.

## Agent replies

Every reply is checked before it is used. JSON may be wrapped in a Markdown fence.

| Who | Reply |
| --- | --- |
| Orchestrator, acceptance draft | `{"contract":{…},"scenarios":[…]}` with 6 to 16 scenarios. Three attempts. |
| Acceptance check | `{"values":[…]}`, one predicted value for the last expectation of each scenario, in order. |
| Developer | One complete HTML document with inline CSS and JavaScript and no external resources. Nothing before or after it. Two attempts per build. |
| Tester, hidden scenarios | `{"scenarios":[…]}` with 1 to 4 scenarios, each with exactly one expectation. |
| Reviewer, exploratory scenario | `{"scenarios":[…]}` with exactly one scenario and one expectation. |
| Triage agent | `{"value":VALUE,"reason":"one sentence"}`, the value that replaces `?` in the scenario. |
| Orchestrator, triage | `{"decision":"keep","reason":"one sentence"}`. `keep` means the build is wrong, `drop` means the test is wrong and `ask` passes the question to you. |

Agora renumbers team-written scenarios as `H<session>.<n>` for hidden tests and `X<session>.<n>` for the exploratory test, and drops any that repeat a binding scenario.

## Tasks

A task is a ticket in **Tasks** with a title, an owner and a description. Build tasks list what must pass. A repair task lists each failing scenario in text form with the observed result, so it states the expectation, the steps to reproduce and the test that must pass.

```text
Fix these problems and keep every scenario passing.
A2 · A tile merges only once per move
  Given board [[2,2,2,2],[0,0,0,0],[0,0,0,0],[0,0,0,0]], spawn false
  When pressing ArrowLeft
  Then board.0 is [4,4,0,0]
  Observed: Step 3 · board.0 expected [4,4,0,0] got [8,0,0,0]
```

A review objection appears as `Reviewer: …` with the voter's reason. A task ends as `Done` or `Returned`. The next developer in the rotation receives returned work.

## Ballots

Voters answer one question with a private JSON ballot. Each ballot cites one evidence card: `E1` requirements, `E2` the submission, `E3` measured browser results and `E4` tests when present. Agora keeps the first 220 characters of a reason.

```json
{"vote":"YES","evidence":"E2","reason":"Merges, scoring and game over follow the brief."}
{"vote":"NO","evidence":"E2","reason":"New game keeps the old board visible.","correction":"Render after reset."}
{"vote":"UNCERTAIN","evidence":"E1","reason":"The brief does not say whether 2048 ends the game."}
{"vote":"NO","kind":"failure","evidence":"E4","required":"T1","observed":"FAIL","reason":"T1 fails.","correction":"Merge each tile once."}
```

`correction` is optional on a NO. Only the last form, which cites an executed failure, is a proven NO. During a discussion each voter checks one anonymous reason and answers `{"evidence":"E2","reason":"…"}` without a vote. [Voting](voting.md) defines how ballots become a decision.

## Questions to you

The team asks only for decisions it cannot make from the brief. Each question offers choices and a free-text answer. Answer in Workspace chat, with `node agora.cjs answer PROJECT REQUEST "TEXT"` or through a [chat plugin](plugins.md).

A reply picks a choice by its number, such as `2`, or by its opening words, such as `approve`, `stop`, `drop` or `keep the test`. Any other reply is a free-text answer. The same rule applies to the orchestrator's clarifying questions. The receipt shows the answer the team received.

| Question | Choices | A free-text answer |
| --- | --- | --- |
| Acceptance tests, once per project | `Approve these acceptance tests.` | Describes changes. The orchestrator revises the draft and asks again. |
| Acceptance tests the orchestrator could not draft in three attempts | `Try again.` | Describes a smaller first version. The orchestrator drafts again with it. |
| Hidden test the brief does not settle | `Keep the test. The build must change to pass it.` or `Drop the test. The build behaves as intended.` | Goes to the orchestrator, which keeps or drops the test accordingly. |
| Approved test that two repairs after a rejected review both broke | `Drop the test. The reviewers are right.` or `Keep the test. The reviewers are wrong.` | Becomes a direction for every later build and review. The test stays. |
| Review vote the team and the orchestrator cannot settle | `Proceed with the exact submission after mandatory checks.` or `Return the submission to its owner for revision.` | Returns the version with your text as the correction. It applies to that version only. |
| Every six builds without approval | `Continue with six more builds.` or `Stop this session.` | Continues and becomes a direction for every later build. |

## Session files

| File | Content |
| --- | --- |
| `data/projects/ID/tests.json` | The approved acceptance tests of the project. Every later session uses them. |
| `artifacts/SESSION/tests.json` | The acceptance tests this session used. |
| `artifacts/SESSION/vN.html` | Each submitted version. |
| `artifacts/SESSION/regression.json` | The contract, every binding scenario at approval and `added`, the ids of the team-written ones. The next session keeps the team-written scenarios that still fit the contract. |
| `artifacts/SESSION/acceptance.json` | The approved browser suite. `node agora.cjs check PROJECT` runs it again. |
| `artifacts/SESSION/README.md` | Launch instructions and the SHA-256 of the approved version. |

`artifacts` is `data/projects/ID/artifacts`.

## Token report

Each session records the tokens providers report for every model call, including retries. `node agora.cjs audit PROJECT`, `status` and **Team activity** show the report.

```json
{
  "calls": 42, "input": 310000, "output": 21000, "total": 331000, "missing": 0,
  "models": { "gpt-6.3-astra": { "calls": 12, "input": 90000, "output": 6000, "total": 96000, "missing": 0 } },
  "activities": { "Implementation": { "calls": 2, "input": 18000, "output": 9000, "total": 27000, "missing": 0 } }
}
```

Task sessions use the activities `Acceptance tests`, `Implementation`, `Hidden tests`, `Exploratory QA`, `Triage`, `Voting` and `Discussion`. `missing` counts calls whose provider reported no usage.

## Formats described elsewhere

- Team definitions for `team-new`: [examples/team.example.json](../examples/team.example.json) and [individual initialization](models.md#individual-initialization).
- Smoke test cases: [before launch](models.md#before-launch).
- Model provider adapters: [provider and adapter contract](models.md#provider-and-adapter-contract).
