# diffdevil public website

## Meaning

This application owns the product front door, the browser-based Playground, real-PR
Examples, public extension/App explanations, canonical FAQ, legal routes and agent
setup/download handoffs. It uses the same engine, policies, reports and presenters
as the open CLI/library/Actions. It is not the authenticated dashboard or a second
manual: `apps/manual/` renders the selected `docs/manual/` chapters on their own host.
A source build, fixture scene or local browser check does not establish deployment,
Store availability, an ordinary installed extension journey or a public managed App.

The [website publication carrier](../../docs/integration/website-publication.md)
owns the explicit production build, proposed Pages targets, operator readback,
legal/contact dependencies, upload pair and rollback. `npm run website:build:publication`
prepares outputs only; it refuses unprovisioned legal data and never uploads.

## Build and use locally

From the repository root:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run website:build
npm run qa:website
npm --prefix apps/manual run qa
node apps/website/qa/faq.mjs
```

`website:build` builds the engine, derives product assets, projects the FAQ and exact
source provenance, builds this site, then builds the manual and one joined Pagefind
index. The two outputs are `artifacts/website/dist/` and `artifacts/manual/dist/`.
The [manual toolchain](../manual/README.md#build-and-inspect) needs its selected
source dependency and first online preparation; an offline run must have that exact
prepared dependency graph. It does not silently replace the shared package.

`npm run website:dev` serves the product site at `http://127.0.0.1:4321/` by default.
`website:preview` serves already-built files on the local machine. Both commands run locally.
`qa:website` operates the built product and a loopback Playground API with a fake
GitHub boundary. The manual and FAQ suites exercise their actual emitted handlers,
canonical origins, search, accessibility and fragment behavior. Results describe
exact candidates and exercised boundaries, not live services. See
[Development](../../docs/DEVELOPMENT.md) for the complete command contract.

## Sources and hosts

The product Home title is `diffdevil`; ordinary pages use `<page> · diffdevil`.
The manual has its own `diffdevil Docs` identity. Both outputs carry page-specific
descriptions, explicit Open Graph/X metadata, canonical URLs and role-filtered
sitemaps. The joined build checks their emitted HTML and actual image files through
`identity-output.mjs`, rather than treating source configuration as proof.

Playground links `/playground/manifest.webmanifest`, with stable ID, start and scope
at `/playground/`. Its standalone identity is **diffdevil Playground** (short name
**Playground**); the visible learning surface retains its selected Lens Studio name.
The product website keeps its browser-mode identity manifest. The App owns a separate
root manifest on its own origin. `tools/web-app-assets.mjs` projects approved primary
and compact marks into opaque 192/512 mask-safe icons and 180px Apple touch icons;
the ordinary website/App build commands generate these files. No service worker,
offline mode or new browser data persistence is supplied. Actual installed-device
behavior and deployed manifests remain separate publication/adoption evidence.

`node apps/website/qa/run.mjs --standalone` runs the existing complete fixture
journey in a fresh isolated headless Chromium app window. It verifies real
standalone display and browser manifest parsing without installing an OS app.

The product site is `https://diffdevil.dev/`; `www.diffdevil.dev` is the matching-path
308 compatibility host. The manual is `https://docs.diffdevil.dev/`, whose root is
**What is diffdevil**. The FAQ is only `https://diffdevil.dev/faq/` and has no manual
sidebar. `https://app.diffdevil.dev/` remains the selected managed application Home,
not a static-site route or evidence that authenticated administration is usable.

`apps/manual/manifest.mjs` owns explicit chapter routes. `docs-manifest.mjs` here is
only the finite legacy apex inventory: selected old article URLs redirect to their
manual successors; seven repository-only projections redirect to exact GitHub source.
Its old sidebar groups are compatibility inventory, not current navigation. The
ignored apex chapter collection and its old content-loader are retired. No broad
`docs/**` publication or Markdown forwarding stubs replace them.

One Pagefind build indexes the five product reading routes, all forty-one current
manual chapters and each of the twenty FAQ questions, then mirrors the same index
into both hosts. There is no whole-FAQ hit, legacy `/docs/` hit or technical/history
spill. Legal, resolver, error and qualification pages stay outside current search.
The real Starlight manual owns its English navigation label; this product site does
not retain a spare Starlight/i18n collection.

The shared header, footer and before-paint theme code are used by both applications.
Theme handoff carries only the allow-listed presentation preference and removes its
transport parameter. It creates no account state, shared authentication or sync
service. Source links select the build's exact commit and Edit links select the
contribution branch. Non-manual technical links use the finite `/source/?f=...`
resolver; arbitrary paths, URLs, unknown IDs and duplicate selector parameters refuse.

## Product routes and shared examples

The homepage presents the accepted three operating choices: run it yourself, bring
Changed into GitHub, or let the GitHub App run for a repository. After the measurement
explanation it shows the two products, the extension then the App, before the technical
chapters. The open package
remains first-class. The extension keeps its selected prominent position without a
fictional Store link; while its listing is coming, the hero leads with the released
CLI/Actions route and links the extension page. The Playground remains a separate trial route reached through
the header, hero and measurement explanation, not a fourth operation card.

`/examples/` and `/playground/` consume `docs/examples/catalogue/`: seven real PRs,
sixteen variants and explicit frozen source editions. Links carry both `example`
and `variant`; live refresh is a separate edition. Controlled engine fixtures remain
teaching/test inputs and never become public gallery provenance. Catalogue guides
are rendered in the selected Playground result rather than copied into essays.

Narrative terminal/agent specimens execute the real CLI and shared presenters through
`src/lib/cli-specimen.ts` and `src/lib/specimens.ts`. The small introductory replacement
and the separate 178-Changed report keep their own semantics. A failed specimen fails
the build. Policy and desired-plan projections do not imply provider application;
illustrative effect results remain explicitly distinct from live-use proof.

## Extension and managed-App standing

`/extension/` and the homepage extension chapter show the extension's production UI
through the Store kit's committed captures (`apps/browser-extension/store/assets/`),
taken on an authored pull-request fixture; each caption says so. They are not proof of
a signed-in GitHub journey. The committed Settings captures remain rendered settings UI.

`/app/` shows the real signed-in App: the Overview under its head, then a tour of Pull
requests, History, Pull request detail and Manage. These are captures of the built
App on its QA sample fixture, regenerated with
`npm run app:build && node apps/app/qa/website-captures.mjs` and copied into
`src/assets/app/` after looking at them; Files is described rather than pictured
because its file history needs the premium extension. The page then explains why
managed operation may help, the planned Free/Pro/Business offer from
[App plans](../../docs/app-plans.md) labelled as not yet purchasable, history,
permissions, self-hosting and migration. No capture proves a live service.
History retains permitted repository names, relative paths and measurements after
explicit enablement; source contents and patches remain transient.

The extension and the App each have their own availability switch
(`src/data/availability.ts`): a surface is open exactly when its real destination
(`PUBLIC_CHROME_WEB_STORE_URL`, `PUBLIC_APP_INSTALL_URL`) is configured. Until then
every action for it renders through `AvailabilityAction` as **Coming to the Chrome Web
Store** or **Public access is coming**, never a dead button; the two open independently.
Dashboard, community and Sponsor actions consume configured destinations through
`ActionLink` and stay visibly unavailable until configured. Host selection alone does
not configure an install destination. `/app/` and `/extension/` carry their own
1200×630 social cards, generated by `tools/website-assets.mjs` from the same captures.
The homepage `#support` section is the shared Wolfsblvt Works sponsor section. Its three
component files are vendored byte for byte under `vendor/brand/works/` from the pinned Works
bundle and bound by `works-sponsor.mjs`, whose test proves the bytes; Works owns the words,
artwork and motion, and the site supplies the GitHub Sponsors and Ko-fi routes that
`.github/FUNDING.yml` also declares.

## Agent setup and downloads

The complete `skills/diffdevil/` tree is the canonical install artifact. The raw
`/skill/SKILL.md` route is a reading projection of its core, not a complete installation.
The independent Skill version comes from source metadata. The homepage handoff uses
`/setup/skill.md`, so references, notices, version/digest verification and persistent
client discovery remain in the canonical installer instructions.

All five `docs/setup/{skill,cli,actions,app,everything}.md` payloads are served through
deterministic binding and unresolved-token refusal. The copied intent links to the
corresponding raw instructions; human explanations remain in the manual. Executable
access is established separately from Skill reading or persistent installation.

Downloads consume the shared release metadata and manifest contract, not another list
of versions or guessed archive URLs. Stable Skill/runtime assets that are not published
remain unavailable even when a local build can produce them. Build/package source,
release attachments and a successful installation are separate observations.

## Layout

| Path | Responsibility |
| --- | --- |
| `astro.config.mjs` | Static Astro product pages, React Playground and shared-engine aliases. |
| `src/pages/` | Product, Playground, Examples, extension, App, FAQ, resolver, legal and raw setup/download routes. |
| `src/components/` | Shared header/footer/search/theme, configured actions and source-backed product illustrations. |
| `src/components/home/` | Homepage sections and executable/shared-presenter specimens. |
| `src/islands/playground/` | Input, policy editing, comparison, result views and portable exports. |
| `src/data/` | Keyed copy, selected origins/routes, configured destinations, and semantic icon names resolved through `@wolfsblvt/icons`. |
| `src/lib/` | Engine access, catalogue and agent-source consumers, rendering, search and presentation helpers. |
| `src/styles/` | Accepted tokens, fonts and product/reading grammar, including mappings used by the manual. |
| `src/shims/` | Browser implementations for the engine's selected Node imports. |
| `docs-manifest.mjs` | Finite legacy route/source inventory, not an active manual. |
| `src/generated/` | Ignored FAQ and exact source-provenance projections; never separately authored. |
| `public/` | Static files plus ignored derived brand assets. |
| `qa/` | Product and FAQ browser qualification; the manual suite owns joined reading journeys. |

## Assets and legal surfaces

The identity masters live under `brand/source/diffdevil/` and their exported bundle under
`brand/bundle/diffdevil/`, the copy other repositories pin or vendor. In this repository the
shared design tokens (also built into the extension) and the asset builder read the masters
directly, so derived bytes stay stable; the builder applies the framing it shares with the exporter. Reuse the accepted icon family
and existing shared imports instead of drawing feature-local substitutes. Rendered
Store/source imagery retains its provenance and does not become live-use evidence.

Legal pages are public but `noindex, nosnippet`, with matching response headers and
exclusion from sitemaps, site search and social metadata. The privacy notice covers
the website/manual, Lens Studio, extension, contact and self-hosting boundaries,
and identifies the developing managed App separately from an admitted hosted offer.
The manual's product data contract supplies engineering detail; it is not a second
legal notice. Operator identity and legal/impressum/privacy contacts arrive only
through the private build-time projection. The publication carrier owns its exact
input and the Works contact readback dependency. Ordinary QA uses fixtures only.

## License

Application software is AGPL-3.0-only, the reusable engine is MIT, documentation and
reserved visual rights follow the [component map](../../LICENSES/README.md), and
third-party fonts retain their own notices.

## Setup and download build inputs

`apps/website/setup-render.mjs` binds the five canonical `docs/setup/` payloads.
`PUBLIC_ORIGIN` uses the configured public site origin. `APP_INSTALL_URL` and
`APP_DASHBOARD_URL` use `PUBLIC_APP_INSTALL_URL` and `PUBLIC_DASHBOARD_URL`. Missing
App destinations produce an explicit unavailable response at `/setup/app.md`;
unknown tokens and invalid URLs fail instead of leaking placeholders. GitHub
Actions expressions remain unchanged. `/skill/SKILL.md` remains a byte-identical
reading projection, not a complete installation.

`/downloads/skill/`, `/downloads/standalone/` and `/downloads/bundled/` consume the
existing `tools/build-release.mjs` manifest keys. A later publication operation
may supply `DIFFDEVIL_PUBLISHED_RELEASE_MANIFEST` as the local path of that exact
manifest after publication and asset readback. It must not bind a merely built
unpublished candidate. No binding means a visible unavailable state, not a guessed
archive URL. Versions, sizes, digests and destinations come from the manifest;
the site performs no publication or runtime discovery. These utility pages stay
out of joined current search.
