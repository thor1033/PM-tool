# The approval card

How an agent asks a person for approval, anywhere in Teqneo. Open
`prototype.html` in a browser to see it working with example data.

Agreed in principle by Ditlev on 30 Nov 2026; not yet reviewed by Thor.
Related task in Teqneo Projects: "Show every approval in Teqneo Code with
sender, origin and impact".

## Where it lives

| System | Its part |
| --- | --- |
| Teqneo Code | Shows the card and records the decision. People approve only here. |
| Hub | Sends the approval request, applies the approval rules (one or two people), and keeps the record of the decision. |
| Teqneo Projects | Shows the decision in the task's history. Never shows its own approval inbox. |

## The five principles

1. **Big picture first.** The title names the area of work. The next line
   says which agent wants to do what.
2. **Where it came from.** The card says why the agent stopped and what it
   did last, so nobody has to open a log.
3. **Consequences on the buttons.** Approve says exactly what will happen.
   Reject says the agent stops and the task goes on hold.
4. **A way to steer.** If the agent is almost right, the person tells it what
   to do instead, and the work carries on without restarting.
5. **Only what helps the decision.** Every line answers one of four
   questions: What is this? Who is asking, and for what? Why did it stop?
   What happens when I click?

## The card, top to bottom

1. **Title**: the area of work, e.g. "Client contract: Nordbank".
2. **Action**: "**[Agent]** needs approval to **[action]**."
3. **Why approval is needed**: the exact rule or threshold that made the
   agent stop.
4. **Task link**: opens the task in Teqneo Projects.
5. **Last step completed**, with links to any documents that step produced.
6. **Approve** (green): the real-world effect, in one sentence.
7. **Reject** (red): "The agent stops and the task is put on hold."
8. **Tell the agent what to do instead**: a plain text field and a Send
   button.

Left off on purpose: raw data, confidence scores, timestamps and the full
decision tree. The tree is one click away, in the task's history.

## Three sizes

| Size | Shows | How you get there |
| --- | --- | --- |
| Row in a list | Agent, action, task, deadline or who decides | The approvals inbox |
| Folded card | Title, action, why, task link, "Approve and send" and "Reject and hold" | Opening a row |
| Expanded | Everything in the card above, plus a link to the task's full history | The expand button in the card's top-right corner |

Clicking the folded card unfolds it in place to show the last step, the
documents it produced and the "tell the agent what to do instead" field.

The inbox groups approvals by task by default, and can regroup them by
deadline or by who decides.

## What an approval request must contain

The hub refuses to send a request that is missing a required field. If a
person would have to look something up to decide, the request isn't ready.

| Field | Required | Example |
| --- | --- | --- |
| `title` | yes | Client contract: Nordbank |
| `agent` | yes | Legal agent (its id and display name) |
| `action` | yes | send contract v4 to Nordbank's legal team |
| `why` | yes | Anything sent to a client needs a person's approval, and an email can't be recalled. |
| `task` | yes | Project, task id, task title and its link in Teqneo Projects |
| `lastStep` | yes | Revised the contract using the client's comments and our contract skill. |
| `produced` | when there is any | Name and link for each document |
| `approveEffect` | yes | Emails contract v4 to Nordbank's legal team and marks the task done. |
| `rejectEffect` | no | Defaults to "The agent stops and the task is put on hold." |
| `decidedBy` | yes | One person, or two (from the hub's approval rules) |
| `due` | no | The task's deadline, for grouping |

Every request belongs to a task. An agent can't ask for approval on work
that isn't tied to a task in a project.

## What we record

The agent, the action, the decision, who made it and the reason given. We
never record how long someone looked at a card, and the records are never
used to evaluate people.

## Open questions

- How a two-person approval looks: does the second person see the first
  person's decision?
- How people are told a new approval is waiting (in Code, in Teams, or both).
- What happens to a request nobody answers before the task's deadline.
