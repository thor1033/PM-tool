# The Teqneo system map

`system-map.json` is the source of truth for what each part of Teqneo does,
where every function lives, which settings are controlled from where, and
how the parts connect. People and agents use the same file.

Teqneo is one product made of three systems:

| System | Verb | What it is for |
| --- | --- | --- |
| `hub` | Know | What the firm knows, which agents exist, and what each one is allowed to touch. |
| `code` (Teqneo Code) | Do | Where a person works with agents and says yes or no to what they do. |
| `plan` (Teqneo Projects) | Track | What we have committed to, who owns it and when it is due. |

**This repository is the `plan`.**

## Before you build anything

Every agent working in a Teqneo repository follows these steps before it
adds or changes a feature, a setting or a connection.

1. **Find the function** in `capabilities` in `system-map.json`.
2. **If this repository's system is the `owner`,** build it here.
3. **If this system is only listed in `uses`,** build only the view or the
   trigger:
   - read the data from the owner when the screen opens;
   - keep no copy of your own;
   - write edits back through the owner's API or MCP tools;
   - give the data a source label (see `connectedUi`).
4. **If this system is neither the owner nor in `uses`, stop.** Tell the
   person which system owns the function and that it is outside this
   repository's scope. Do not build a local version "for now".
5. **If the function is not in the map, stop.** Propose an entry with an
   `id`, `owner`, `uses` and a one-line `why`, using `rules` to choose the
   owner, and wait until a founder agrees.
6. **If the function has `owner: null`,** it waits on a decision (see
   `decision`). Do not build it until the decision is made.
7. **For a setting,** check `settings`. Store it only in `storedIn`. It may be
   edited from any system in `editedFrom`, but the edit writes to `storedIn`.
8. **For a connection** between systems, check `connections`. A new one is
   added to the map in the same change.
9. **When the change ships,** update `today` (and `notes`) for that
   function in the same pull request, then run `npm run verify:system-map`.

Anything that touches more than one system must also follow `connectedUi`,
so a person can always see that the systems are connected: the shared
header, source labels, the same names everywhere, and saying so when a
connection is down.

## Words used in the file

- `owner`: the one system that stores the function and decides how it works.
- `uses`: systems that show it, trigger it or feed it, and keep no copy.
- `today`: `works`, `partly`, `planned` (a task exists) or `none`.
- `scope` on a setting: `company`, `project` or `personal`.

## Status

This is draft version 1, written on 28 Nov 2026 from the founders' meeting.
It has not been agreed yet, and the hub entries still need Thor's check.
Until the founders decide where the shared copy lives, this repository holds
it. The hub and Teqneo Code repositories should point to the same file
rather than keep their own copies.

A visual version for reading: https://claude.ai/artifact/V3sBfXWotAPxYTbNS9xRwc
