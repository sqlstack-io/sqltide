# SQLTide website

The homepage at `/` and 46 documentation pages at `/docs/` build together as an
Astro/Starlight static site. The documentation describes the latest published SQLTide release.
CI installs that release from PyPI to check the examples.

## Develop and validate

Requires Node **22.23.4+**, Python 3.12, and the latest published `sqltide` installed for example
checks.

```sh
npm ci
npm run dev
python scripts/check_examples.py
npm run build
npm run check:links
python scripts/check_production.py
npx playwright install chromium
npm test
```

`npm run build` also builds the package's UI from `../ui` as the read-only UI demo at `/demo/`. It
answers every API request from `ui/src/lib/demo/recordings.json`; refresh that file with
`node ui/scripts/record-demo.mjs`, which runs the playground with Docker and the installed `sqt`.
Each release PR writes the new version into the recorded `/api/status`, so the demo shows the
release it was built with. `tests/ui-demo.test.mjs` opens every recorded page and fails on any
unrecorded request.

`SQT` can select the installed baseline CLI. `CHROME_PATH` can select an existing Chromium binary.
The example check creates the playground without starting it, compiles it before and after the
quickstart's change, adds the files the staged-workflow page saves, and compiles the two-model
hero fixture in direct and virtual modes. It does not connect to a warehouse.

Browser tests build a separate review copy on port 4174, exercise routes, search, keyboard access,
copying, theme persistence, motion controls and touch menus, and run accessibility checks across
light/dark desktop and Pixel 7 touch-emulated layouts. Search requires a built site; it is not
available in Astro's development server.

## Layout and provenance

- `public/index.html`, `public/styles.css`, `public/site.js`: semantic homepage adapted from the
  Fensu family implementation, with SQLTide content and approved aqua accent.
- `src/components/`, `src/styles/`: family docs shell, local fonts, restrained code themes,
  80px header, separate wordmark-aligned SQLStack byline, and family footer. The default Starlight
  footer/pagination remains intact. Reference implementations inspected: SQLBuild at `c2ccbade7`,
  SQLClean at `8131c8d`, Fensu at `f0753909`, and their live product sites.
- `src/content/docs/docs/`: content originally imported from
  [streambuild-docs](https://github.com/sqlstack-io/streambuild-docs) at
  `1d040820adc9ae13a91d1dadc2c120f10d3c8499`, then reviewed and revised against 0.60.0 source,
  CLI help, tests and executable examples. Old product UI screenshots were not carried over as
  evidence of the current UI.
- `src/navigation.mjs`: task-oriented learning/operations/UI/CLI/examples groups and local
  old-path aliases. The former Kafka orders demo page redirects to `/docs/cli/playground/`, whose
  `streaming` template replaced it. `src/mintlify-content.mjs` resolves imported components and links without
  rewriting code samples. New pages should use `/docs/` links.
- `public/assets/logo-light.png`, `logo-dark.png` and matching `src/assets/` files are unchanged
  approved `derivatives/SQLTide-light.png` and `SQLTide-dark.png` artwork. The original approved
  lockup is retained as `public/assets/sqltide-original.png`. No generated replacement logo is used.
  Approved derivative SHA-256: light `eef777dbe106da583c41dd752ac2c860c8cb9b5b13f905eb2652bc1eee935f86`;
  dark `7a46fac47fd46104fc4bfc46027d847446799b516259b2bdabf2803ea6b15786`.
- The SQLStack symbols and SQLTide favicon are unchanged from
  [sqlstack-io/sqlstack](https://github.com/sqlstack-io/sqlstack/tree/c62035df57c7ff6d1f4d8f990f857d096fefaeea/assets/icons).
  Font licences live with the fonts. The adapted Starlight search component retains its MIT licence
  in `STARLIGHT-LICENSE.txt`.

Pagefind and `llms.txt`, `llms-small.txt`, `llms-full.txt` are generated from the docs. The literal
production origin is `https://sqltide.io`, including the static homepage canonical and sitemap.

## Content corrections, not just a rename

- The old quickstart's `pipelines/orders` fails current discovery. The quickstart now walks through
  `sqt playground`, which creates its project and a loopback-only ClickHouse in Docker.
- Installation, configuration filenames, Python imports, environment variables, metadata and CLI
  examples use SQLTide. Historical upgrade/state concerns are isolated in the upgrade guide.
- New Kafka examples explicitly configure `sqltide_` groups. The default group remains
  legacy-prefixed; existing groups/offsets must not be renamed or reset. No unfinished default-
  migration behavior is claimed.
- Added typed retention, constants/enums, PostgreSQL refresh sources, directional dependency
  policy, changed direct selection and target-specific destructive-drop ceilings. PostgreSQL
  source examples are compile-checked, not claimed to be end-to-end PostgreSQL validation.
- Direct builds, inclusive replay, UTC start bounds, downstream selection and staged promotion
  have distinct guarantees. No exactly-once, whole-graph atomicity, automatic rollback, generic
  warehouse support, invented performance numbers, or unfinished lint/format integration is claimed.
- Removed the old upgrade advice to drop metadata. Current migration and lock ownership must be
  respected instead.

## Homepage

The homepage leads with promotion and rollback in virtual mode: build a change beside the live
version, compare, promote, and roll back. Its terminal panels are real output from
`sqt playground` with SQLTide 0.71.0 and ClickHouse in Docker, cut down where marked `…`.
`npm run build:review` builds the same site with every page marked noindex, for previews and the
browser tests.

`examples/hero/` is a two-model fixture from an earlier homepage; `scripts/check_examples.py`
still compiles it in direct and virtual modes.

## Deployment and migration boundary

Confirmed hosting: **Cloudflare Pages Git integration**, repository `sqlstack-io/sqltide`, branch
`main`, root `website`, build `npm run build`, output `dist`, Node 22.23.4 or newer. No custom
origin environment-variable contract or GitHub deployment job is needed. `_headers` makes the
unfingerprinted homepage CSS/JS revalidate; Astro-generated assets remain fingerprinted.

`.github/workflows/website.yml` validates production indexing, built links, released examples and
browser behavior. Verify calls it as a required job; failure, cancellation or skipping cannot make
the aggregate green. Existing native/static jobs are not reduced. Changes to this workflow or
Verify itself explicitly retain full integration/E2E/browser scope.

Control of **docs.streambuild.dev is not established**. Local aliases preserve old paths, query
strings and fragments on this site; they do not redirect traffic from another host. An old-host
cutover requires its owner's separate DNS/hosting/redirect action. This does not block building or
validating the confirmed new site.
