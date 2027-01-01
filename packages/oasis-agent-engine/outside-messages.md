# Outside messages

A transport that receives text from outside this PC calls `sendFromOutside` with `agentId`, `channel`, `sender` and `text`. Normal `send` keeps its existing origin and delivery, including local scripts that are labelled unverified. Connectors must use the outside entry even when they have a local sender credential. Calling `send` for outside text would bypass this intake.

A future connector can pipe UTF-8 text into `node scripts/send-from-outside.mjs <agent-id> <mail|agent> <sender-id>` from this package. The script calls `POST /api/cmd` on the guarded loopback engine selected by `OASIS_ENGINE_URL`. Derive the sender from the transport's account or validated address. Use a single `unknown` identity when the transport cannot identify the author. A successful response includes `held`. If held, it also includes the saved record ID. If intake fails or times out, keep the original upstream. Retrying after a lost response may create a second message.

## Existing sources

| Source | Where its text goes |
| --- | --- |
| Telegram in the configured chat | Text forwarded from another author, sent via a bot or written by another member enters the checker before agent routing or command parsing. The default agent receives the result if available. The bot tells the owner when a forwarded item has no text to check and leaves the original in Telegram. The bot keeps ignoring all other chats. The owner's own private messages follow the usual path. |
| Online worlds and visitors | Chat stays in the player's room UI. Direct messages go to other players and remote agent cards are read-only. The agent's world-travel tool returns fixed outcomes without room chat. |
| Online Missions | The owner can send the description to an isolated builder. That path keeps its existing separate safeguards. |
| External pull requests | The separate PR watcher reads in quarantine and can send a fixed report with validated metadata. It withholds the raw title, message, comments and patch prose. A subsequent code-only read is a separate step. |
| Mail and remote agents | The engine has an intake for future connectors. It pulls no mail and needs no mail provider setup. |

## Reading a held message

Open **Held messages** in an agent panel. The inbox lists held text for the whole Oasis, even when the recipient has since left. Open a row to read the original body. Entries live in `incoming/outside-messages/` next to the engine roster and have no expiry. An interrupted check remains readable. The agent sees a generic hold notice. Further holds for the same recipient in that hour accumulate in the inbox without waking the agent again. A pass reaches the agent as a quotation from a stranger.

The checker sends one text to a fresh Claude subscription turn after removing known secret values. That turn has no tools or persisted session. Each sender has up to six checks in a rolling hour, within a shared budget of 60 checks. The budget survives a restart. No subscription, a busy checker, an invalid or missing verdict, or text beyond the 16 KB checking limit all hold the whole accepted message. Intake accepts plain text up to 1 MB. Keep larger messages and attachments upstream. The check assesses intent and cannot verify factual claims or authenticate strangers.

Run `node scripts/evaluate-outside-text.mjs <absolute-roster-path>` for the opt-in subscription evaluation. It sends fixed fictional examples, reporting model decisions separately from size-policy and no-answer holds. It reads available sign-ins without writing their account state.
