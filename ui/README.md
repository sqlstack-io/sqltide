# SQLTide UI

This SvelteKit application is the frontend served by `sqt dev`. Production assets are built into
`src/sqltide/dev_server/static` and included in the Python distribution.

## Local Development

Use Node.js 24.24.0 with npm 11.21.3 or later. The UI installs its shared theme, components and
app frame from two packages in a pinned revision of the
[Dagnet](https://github.com/sqlstack-io/dagnet) repository (`@sqlstack/ui-kit` and
`@sqlstack/dagnet-ui`); older npm releases cannot install packages from a repository subfolder.

Start the SQLTide backend from a project directory:

```bash
uv run sqt dev
```

Then start Vite in another terminal:

```bash
cd ui
npm ci
npm run dev
```

Vite proxies `/api` to `http://127.0.0.1:8000`. Open the URL printed by Vite.

## Checks

```bash
npm run check
npm run verify:lanes
npm run build
```

`npm run shots` is a visual-review screenshot tool, not the pytest browser E2E lane. It expects the
required browser and a reachable backend. Run the packaged browser suite from the repository root
with `make test-browser`.

## UI copy

Copy on the screens states facts; explanations belong in tooltips and the docs.

- Labels, column headers, tabs and buttons have 1–4 words, in sentence case, without a final
  period.
- Values and cells are facts: a state, a number, a time or a name. Join several facts with " · ",
  at most three.
- Labels, values and notes do not say "will", "so that", "this means", "fails if" or "you".
- Empty states say what is missing in a few words ("No ticks yet."). A second sentence must state
  a consequence.
- Count with `plural` from `@sqlstack/ui-kit/counts`, and take status words from
  `src/lib/status/constants.ts`.

`scripts/copy-style/copy-style.test.ts` runs with `npm run test` and checks these rules on
`FactRow`, `InspectorSection`, `StatusLabel` and `Panel` props, `label:` and `value:` literals,
`<th>`, `<dt>`, `<dd>` and `<li>` text, `empty=` attributes and `class="empty"` elements. Each
`{…}` counts as one word. Mark a deliberate exception on its line or the line before with
`copy-allow: <reason>`. Findings not yet fixed are listed in `scripts/copy-style/baseline.txt`,
which may only shrink.

From the repository root, `make ui-install ui-build` installs dependencies, builds the static
application, and replaces the packaged assets.
