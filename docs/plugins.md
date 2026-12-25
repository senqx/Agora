# Communication plugins

[Operator guide](operator-guide.md) · [Models](models.md) · [Operations](operations.md)

## Setup and permissions

### Choose a primary channel

In a launched team's **Communication plugins**, choose what each channel does and select **Save changes**. Chat, answers and approvals happen in one primary channel, and an operator can have one primary provider account across the installation. Choosing one of those options on another channel makes it primary after you confirm. A channel that is not set up lists the server settings it needs. With no primary, all external channels are read-only. Losing connectivity or switching a connection off never promotes a secondary channel. Use **Remove primary access** to revoke write access across teams.

By default every connection belongs to the local operator `owner`. To represent different people, set `AGORA_<PROVIDER>_<TEAM>_OPERATOR` on the server. Use a stable lowercase ID beginning with a letter, up to 40 letters, digits, underscores or hyphens. For example, set `AGORA_TELEGRAM_7_OPERATOR=alex` and `AGORA_SLACK_7_OPERATOR=alex` for Alex, and `AGORA_TEAMS_7_OPERATOR=sam` for Sam. Assign the same ID to that person's connections on other teams. Operator assignments are trusted local configuration. Each team supports one configured recipient per provider.

Every channel uses the same commands, labels and replies. Send `/status`, `/projects` or `/teams` to browse the connected team. On the primary connection, send `/chat` before writing to the orchestrator and `/menu` to return to browsing. Any other command also returns to browsing. Text sent outside chat is never forwarded. Question codes and question or approval buttons still act on their prompts. Each message from Agora starts with 🤖 Agora and its purpose, such as 🔔 Update, 📌 Team question, 📝 Project decision, 🧭 Menu or 💬 Orchestrator chat, so it stands apart from your own messages. Telegram also shows the commands as buttons. Slack reads a leading slash as its own command, so send commands there with the team prefix, for example `Agora 7: /chat`. The prefix works in every channel.

Select **Notifications and status queries** for secondary access. Queries only show the connected team. Select notification events independently for each connection. Turning off **Waiting for input** also suppresses new binding question prompts. Replies to initiated conversations stay on the originating channel.

Changing primary clears queued deliveries, expires approval and question buttons, and resets remote answer and control grants for that operator on every team. Existing inbound connections on the newly selected account can chat. Re-enable elevated modes separately. Already accepted work can finish.

On upgrade, old connections without an operator binding are suspended. Confirm the recipient and re-enable each desired connection. A changed recipient also requires reconnection. The legacy message bridge additionally requires an enabled primary inbound account matching the bound sender address (user ID, email or Telegram chat ID).

The built-in chat uses short, plain technical language by default. It preserves identifiers and code, supports **emphasis**, lists and fenced code snippets, and offers a copy button. This style borrows from [ASD-STE100](https://www.asd-ste100.org/) without enforcing its dictionary or claiming conformance. See the [communication decision and example](core-decisions.md#communication).

Open a launched team’s settings from Team Hub and expand **Communication plugins**. Configure the host first, choose a mode, and select **Save changes**. All channels start off. **Off** hides the channel controls. Saving discards pending messages and keeps notification choices for the same recipient. The server needs outbound internet access and must stay running. There is no need to expose the web panel to the internet.

- **Notifications only** sends short project updates.
- **Notifications and status queries** also answers `/status`, `/projects` and `/teams`. It is the read-only option for a channel that is not primary.
- **Chat with the orchestrator** also accepts messages and sends orchestrator replies. While a project is running, these messages go to its chat.
- **Chat and answer team questions** also sends pending questions, including potentially sensitive project details. Anyone controlling the configured account can give binding instructions for those questions. Use only a private conversation. Keep ordinary chat mode if you do not want to delegate this control.

- **Answer questions and approve projects** adds project previews and approvals. A person with access to the configured account can start work and incur model costs.

The following examples use team 7. Replace 7 with the numeric team ID shown by `node agora.cjs teams`. Provide the listed environment variables only to the local server, then start or restart it with `node agora.cjs serve`. Keep tokens in an OS secret store. Never put them in team descriptions, project files, source control or chat.

| Plugin | Variables for team 7 | How to address the orchestrator |
|---|---|---|
| Microsoft Teams | AGORA_TEAMS_7_TOKEN, AGORA_TEAMS_7_CHAT, AGORA_TEAMS_7_USER | Use the chat ID and the operator’s Microsoft user ID. Use a dedicated one-on-one chat. In answer or control mode send `/chat`, then `What is the status?` In chat-only mode start every message with `Agora 7:`. |
| Telegram | AGORA_TELEGRAM_7_TOKEN, AGORA_TELEGRAM_7_CHAT | Use a dedicated bot with no other poller. Start a private chat with it and configure the operator’s numeric private chat ID. Send `/start` to browse. On the primary channel, send `/chat` before writing. |
| Slack | AGORA_SLACK_7_TOKEN, AGORA_SLACK_7_CHAT, AGORA_SLACK_7_USER | Use a bot token, the direct message conversation ID starting with D, and the operator's Slack member ID. In the bot DM send `Agora 7: /chat`, then `What is the status?` |
| Outlook | AGORA_OUTLOOK_7_TOKEN, AGORA_OUTLOOK_7_EMAIL | Use a dedicated mailbox and configure one operator email address. Send fresh plain text emails to that mailbox with subject `Agora 7`. Put `/chat` in the first body and the request in the next. |

For Teams and Outlook, supply valid delegated Microsoft Graph access tokens. Use a work or school account for Teams. Teams needs ChatMessage.Send and, for chat, Chat.Read. Outlook needs Mail.Send and, for chat, Mail.Read. Use the least permissions required. The server does not perform OAuth sign-in or token refresh. Replace an expired token and restart the service. Use a dedicated Telegram bot per team and disable webhooks for polling. See the [Teams send](https://learn.microsoft.com/en-us/graph/api/chatmessage-post?view=graph-rest-1.0), [Teams read](https://learn.microsoft.com/en-us/graph/api/chat-list-messages?view=graph-rest-1.0), [Outlook send](https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0), [Outlook read](https://learn.microsoft.com/en-us/graph/api/user-list-messages?view=graph-rest-1.0) and [Telegram polling](https://core.telegram.org/bots/api#getupdates) references.

For Slack, install an approved workspace app with a bot. Use [chat:write](https://docs.slack.dev/reference/methods/chat.postMessage/) to send messages and [im:history](https://docs.slack.dev/reference/methods/conversations.history/) to read the bot DM. Send a new top-level DM. Slack chat reads at most 15 recent messages per poll, at least 61 seconds apart. Other providers poll every 15 seconds, and every 2 seconds while you chat or a question or approval is open. Teams reads up to 50 recent messages and Outlook reads 25. Use dedicated channels to prevent missed messages during bursts.

**Optional Teams self-chat**

With workplace authorization, set `AGORA_TEAMS_7_SELF=1` alongside the Teams settings above. Supply a delegated token with User.Read, Chat.Read and ChatMessage.Send. Use the signed-in operator's own ID and an existing self-chat ID. Agora checks that Graph exposes the chat as one-on-one with that operator as its only member. If the tenant cannot verify this, use a dedicated conversation.

Address every message to the assistant, for example “Agora, /chat” and then “Agora, what is the status?”, or use the numbered team prefix. In self-chat, also address custom answers this way. Only addressed text enters the conversation. Replies carry the same labels as every other channel. Use one team per self-chat. Reading the chat still requires Graph access to recent messages. This mode is off by default.

**Answering from a phone**

1. Use a dedicated private conversation per team. Enable answer or control mode for Telegram, Teams or Slack. For Teams and Slack configure the interactive connection below. Send `/chat` first, then a normal message such as “What is the status?”
2. Tap a suggested answer. Long choices can have numbered buttons that refer to the full text above. For a custom answer tap **Other**, wait for the prompt, then write your answer in the original private chat within ten minutes. In Teams the Workflow card can appear in a separate chat. Return to the configured one-on-one conversation for your written response. Say “Cancel” to leave the question open.
3. Check the receipt. For a live team question only an explicit choice or the message after **Other** gives direction. Ordinary chat can answer conversational follow-ups. Stale buttons cannot resolve a new question. After recovery use the newly issued buttons.

Text-only adapters still support prefixed replies. If a prompt shows a prefix, copy it and append an option number or your own words, for example `Agora 7: #3fa2c19d 1`. A long question, such as a full set of acceptance tests, arrives in numbered parts. The last part carries the options and the answer prompt. The question code routes the reply. Sender and conversation checks restrict who can use it. Ordinary chat alone cannot resolve a live team decision. Outlook supports ordinary chat and notifications only. Incoming attachments are ignored. Changing settings and publishing library documents require local access. Agents still run mandatory checks.

**Starting work from a phone**

1. Select **Answer questions and approve projects** in team settings. Existing answer channels retain their previous permissions.
2. With the team idle, send `/chat`, then `Build a simple countdown timer for the browser.` Answer any clarifying questions. To target an existing project, use `Agora 7: Project 3: Fix the reset button.`
3. Read the action, name, brief and acceptance criteria. Tap **Approve** or **Reject** when shown. For text-only connections copy the complete approval or rejection line, for example `Agora 7: approve 93a02c513bcd`. Use your actual code. Approving a new project also starts development. Reject to discard the proposal, then send revised instructions.
4. Check the receipt before retrying. Only the latest preview in that channel is actionable. After a restart or channel change, ask for the pending proposal again. While a proposal is pending, a normal message in that conversation redisplays it. A busy team cannot start another project.

```sh
node agora.cjs plugins 7
node agora.cjs plugins 7 teams control
node agora.cjs plugins 7 telegram control
node agora.cjs plugins 7 slack answer
node agora.cjs plugins 7 outlook off
```

#### One-tap project approvals

Use a private conversation. Project approvals require **Answer questions and approve projects**. Clarification buttons also work in answer mode. Wait for the Agora receipt before assuming work started. Only the most recent preview on the same connection can authorize work. Ask for another preview after restarting Agora. Never share bot credentials, app tokens or workflow URLs.

- **Telegram** uses the existing private bot connection. No extra configuration is needed. While a proposal is pending, Agora checks for [inline keyboard callbacks](https://core.telegram.org/bots/api#callbackquery) every two seconds. Old buttons can remain visible, but cannot authorize another proposal.
- **Slack** needs a dedicated app per team. Enable Interactivity and [Socket Mode](https://docs.slack.dev/apis/events-api/using-socket-mode/), create an app-level token with `connections:write`, and set `AGORA_SLACK_7_APP_TOKEN` alongside the existing bot credentials. Allow outbound secure WebSockets. Agora opens the socket for a pending approval and checks both the user and DM. Omit the app token to keep text approvals.
- **Teams** needs a separate [Power Automate workflow](https://learn.microsoft.com/en-us/power-automate/create-adaptive-cards) for interactive cards. The existing Graph connection still handles chat and receipts. Without the workflow URL, Teams uses text approvals.

**Teams workflow for team 7**

1. Create a **When an HTTP request is received** flow with a secret signed HTTPS trigger URL. Accept JSON with one required object field named `card`. Configure an immediate HTTP 202 response before waiting for the operator. Set `AGORA_TEAMS_7_FLOW_URL` to the full signed URL on the Agora host. Use only where your organization permits this trigger. Protect the URL as a credential.
2. Use **Post adaptive card and wait for a response** with the Flow bot in a private chat. Fix the recipient to the operator in the flow. Pass `triggerBody()?['card']` as the card. Set the replacement message to “Choice sent. Wait for Agora to confirm.”
3. Check the responder’s Entra object ID against the fixed `AGORA_TEAMS_7_USER`. Read the submitted `data.reply`. Allow only `^Agora 7: ((approve|reject) [a-f0-9]{12}|pick [a-f0-9]{8} (other|[1-4]))$`. Update existing flows to accept the new question format. Never relay arbitrary input, destinations or messages. Terminate on mismatch.
4. Using the operator’s delegated identity, [post a Graph message](https://learn.microsoft.com/en-us/graph/api/chatmessage-post?view=graph-rest-1.0) to the original fixed one-on-one chat via `POST /v1.0/chats/{chat-id}/messages`. Set `body.contentType` to `text` and `body.content` to the validated reply. The automatic reply can appear in chat. Agora checks the sender, conversation and live proposal. A Flow bot identity will fail the sender check.
5. Restart Agora after setting host variables. Test with a disposable proposal and **Reject** before using approval. If the workflow or socket is unavailable, remove the optional variable, restart and request a fresh preview.

Local agora.plugins.json stores enabled channels, recent message IDs, polling offsets and pending delivery text. Protect this file like the chat history. Credentials stay in the environment. Delivery is best effort. An ambiguous network failure can lead to a repeated notification. If delivery fails, check the status in team settings, permissions and token expiry. The built-in workspace remains usable without external accounts.

To add another adapter, set AGORA_CHANNEL_MODULES to absolute CommonJS filenames separated by the platform path delimiter. Only use reviewed code. These modules run with server permissions. Export an object with unique lowercase id, name, uppercase fields array, async send(config,text,signal) and optional async read(config,{team,offset},signal). Fields are read from AGORA_PLUGIN_TEAM_FIELD using the uppercase plugin ID. Filter authorized senders inside read and return an array of objects with stable id, time in Unix milliseconds, text prefixed with the team label and optional next numeric offset. Honor cancellation, enforce timeouts and keep credentials out of errors. Web users can enable installed adapters only. [examples/teams-channel.cjs](../examples/teams-channel.cjs) is a complete example. It connects a private Teams channel through Microsoft Graph, which also works where a tenant blocks reading Teams chats.
