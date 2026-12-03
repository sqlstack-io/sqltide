# Docs style guide

These rules apply to every page under `website/src/content/docs/`.

## Write for users

- Document what a user does, sees, and must decide: commands, flags, config keys, defaults, limits,
  output, exit codes, and the fix for each problem.
- Leave out how SQLTide works inside: internal metadata-table schemas, lock-chunk timings, hashing,
  and internal structures. Include a mechanism only when the user must act on it, and state only
  that action.
- Never document behaviour you haven't checked in the source or with the real `sqt` command. Paste
  real output, trimmed.

## Structure

- Lead with what the feature does and a short example: a command, a config block, or the output a
  user sees.
- Organise sections around the user's tasks, not around the implementation.
- One topic per section. Put flags, config keys, and codes in reference tables, and rare caveats in
  a short "Details" or "Limitations" list at the end.
- Keep pages under ~450 lines; split long pages into focused sibling pages instead of adding deeper
  heading levels.
- Keep headings that other pages link to. Before renaming or removing one, search `website/src` and
  update every link.

## Tables and cards

- Use tables for flags, config keys with defaults, exit codes, and per-mode differences. Keep cells
  short.
- Keep navigation `<Card>` descriptions to one short phrase (under 90 characters).

## Sentences

- Write short, plain sentences in the present tense. One idea per sentence.
- Use neutral orders-style examples (orders, customers, products, payments).

## No history

- Describe the product as it is. Don't write "now", "earlier versions", "earlier releases",
  "used to", "as before", "replaces the former", "formerly", "release note:", or "upgrade note:".
  History belongs in `CHANGELOG.md`.

## Changing a page

- Edit the page into shape: place new facts in the section they belong to, update tables and
  examples, and remove what is no longer true. Don't append a paragraph to the end of a section or
  page.
- Don't repeat a rule that another page owns. Link to it instead.

## Automated checks

Run `python3 website/scripts/check_docs_style.py` before opening a pull request (also enforced by
`.github/workflows/website.yml`):

- Page line budget: 450 lines by default (split or condense before raising a budget).
- Navigation `<Card>` descriptions: max 90 characters.
- No release-note or version-history phrases (`earlier versions`, `earlier releases`, `formerly`,
  `replaces the former`, `release note:`, `upgrade note:`).
