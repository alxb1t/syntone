# How Syntone was planned

Nothing in this folder is part of the app.

- [`iterations/`](iterations/): the plan of each iteration. It says what is made and why, each decision with who took it, and
  when it is done. *operator* is the person whose app this is; *agent* is what was left open to the agent that built it. The
  number is the one that commits begin with: `08:` is [iteration 8](iterations/08-mac-app.md).
- [`seed/`](seed/): the prototype that came before, as it was. It is there to be read: no code of the app imports it, and no
  check looks at it. It goes once the app has replaced it for good, as [iteration 9](iterations/09-test-together.md) plans.

The command that builds an iteration from its plan is in [`.claude/skills/build/`](../.claude/skills/build/SKILL.md).
