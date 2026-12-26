# Agent Roles, Models and Effort

Which role a session gives a helper, which model and effort the role runs at, and when those levels are looked at again. The roles are the files of `.claude/agents/`; each one's frontmatter sets the model and effort it runs at. The table below gives the level each kind of work asks for, and the frontmatter follows it.

## Choosing a role

Ask what happens when the helper gets it wrong.

| The work | How to tell | Role | Level |
|---|---|---|---|
| Mechanical | The steps are known beforehand, and a command shows at once whether the result is right: a measurement, a batch of checks, settled values carried into many files | `task-runner` | Sonnet, medium |
| Ordinary | Something is decided on the way, and tests, a review or a second reader come after it | `slice-builder` for code | Opus, medium |
| The last check | Nobody after it catches what it passes over | `change-reviewer` for a change, `gold-reader` for a block of the gold standard | Opus, high |

In doubt the work is ordinary. Two roles stand outside the table:

- `plain-reader` is of use because it knows nothing of the project;
- `gold-writer` does ordinary work and takes the ordinary level only once a trial on the blocks of #3629 has shown no loss.

A helper started with no role (`general-purpose`) runs at whatever level the session stands at, so it is for work no role describes. Name its model and effort in the call then.

## Where a level is written

- **In the role.** Effort passed in a call outranks the role's, so pass it only for a trial that compares two levels.
- **In a skill, where its work is a last check**: `effort: high` in the frontmatter of `/gold-review`, `/security-audit` and `/security-review`. A gate, the close of a city or another skill may start one of these, and it runs at its own level whoever starts it. The level lasts until the turn ends, and a helper with no level of its own started in that turn inherits it.
- **Everywhere else the session's level holds**, and a session runs at `medium`, the default of the current models. A person raises it for one hard task with `/effort high`, and lowers it after. A wake-up, a message from another session and a helper's report need no level of their own.

Why `medium`: on Opus 5.6 a level means more thinking than the same word on Opus 5.5, and Anthropic says to start at `medium` and go up only where a measurement shows a gain ([effort](https://platform.claude.com/docs/en/build-with-claude/effort)). Sonnet is no cheaper way to do ordinary work: in the test nearest to the gold standard's (many entities, each fact with its source) it costs as much as Opus at `high` and scores lower ([system card](https://www.anthropic.com/document/claude-opus-5-6-sonnet-5-6-system-card) § 8.11.2). At `medium` Opus sometimes miscalculates in its head, so the roles work figures out with a command.
