# Soma repository guidance

## Project structure

- Read `README.md` for setup, development, build, model regeneration, and validation commands.
- Read `ARCHITECTURE.md` before changing module boundaries, state ownership, or viewer reuse.
- The Rust workspace is defined in the root `Cargo.toml`: `crates/core` owns shared anatomy/domain data, `crates/renderer` owns rendering, `crates/wasm` exposes the browser-facing WASM layer, and `apps/web/src-tauri` contains the desktop host.
- The web application and its npm scripts live in `apps/web`; root web commands delegate to that workspace. The root `models:import` command runs the offline pipeline in `scripts/models/`.
- The unused Python backend has been removed. Before adding server-side features, read the Backend direction section of `README.md` and `tasks/plan.md`; use Rust and agree on API/data contracts for the first feature. Offline Python tools live in `scripts/models/` and `scripts/wikipedia/`, with tests in `scripts/tests/`; they do not run during normal web dev/build/serve.
- Catalog and generated model assets live under `content/` and `apps/web/public/models/`. Model regeneration is a separate pipeline that requires Python and Blender; do not regenerate assets as part of routine development or builds.

## Project constraints

- Before starting a change, read `AGENTS.md`, the applicable rules in `.agents/rules/`, and relevant skills in `.agents/skills/`; follow them throughout the task.
- Read `DESIGN.md` before changing the UI. It documents shared tokens, component patterns, and corner geometry.
- Before adding a feature or UI control, find the closest working implementation in Soma. Reuse its components, SVGs, styles, and logic where they fit the requested behavior. Extend the shared implementation when it can support both uses. Add a separate implementation only when an existing pattern cannot meet a concrete requirement, and explain that gap.
- Keep browser and desktop behavior aligned where they share the WASM viewer, while accounting for host-specific behavior in the web app and Tauri shell.
- Add or update source comments, including doc comments and annotations, only when requested or required by an established project convention. Keep existing comments when editing nearby code unless the change makes them inaccurate or the user asks to remove them.
- Preserve source identity and licensing for anatomy models and catalog data. Check `NOTICE` and the relevant attribution files before changing or redistributing source-derived assets.
- Treat anatomy content as educational reference material. The Vietnamese terminology glossary is a draft awaiting medical review, and existing Wikipedia URL mappings are not independently verified; do not present either as clinically validated.
- For Python-based repository tasks, inspect and use the repository `.venv` when applicable. Blender export runs in Blender's bundled Python as documented in `README.md`.

## Validation

- Use the checks documented in `README.md` for the affected area. The normal web checks are `npm run build`, `npm test`, and Rust workspace checks; Python downloader tests do not require Blender.
- Run build, compile, and test commands synchronously with a timeout appropriate to the command. Report the completed command's exit status and relevant output.
