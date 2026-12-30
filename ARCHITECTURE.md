# Architecture

## Ownership

| Location | Responsibility |
| --- | --- |
| `crates/core` | Shared catalog and camera pose contracts, lesson validation, edit rules and progress. The Rust library is named `catalog`. |
| `crates/content` | Catalog hierarchy and search indexes, model metadata, study drafts and `.somastudy` packages. Exposes the content WASM module. |
| `crates/renderer` | Geometry, camera, gesture interpretation, separation, animation and portable axial scan state. |
| `crates/wasm` | Browser viewer commands, Canvas capture, WebGL passes and GPU resource ownership. Uses `renderer`. |
| `apps/web/src/app.tsx`, `apps/web/src/pages/` | Application routing, module navigation and desktop window controls. |
| `apps/web/src/home/`, `apps/web/src/settings/` | Home and settings pages. |
| `apps/web/src/models/` | Shared parent for model-based modules. |
| `apps/web/src/models/shared/` | Shared model workspace shell and panel, catalog, and startup styles. |
| `apps/web/src/models/anatomy/` | Anatomy module entry, routing, model viewer, hand camera, reference panels and anatomy styles. |
| `apps/web/src/models/radiology/` | Radiology workspace, scan regions, slice and projection controls. |
| `apps/web/src/study/` | Study page and lesson routing. |
| `apps/web/src/study/library/` | Lesson library, search and import controls. |
| `apps/web/src/study/lessons/` | Lesson workspace, editor, reader and question components. |
| `apps/web/src/study/shared/` | Document contracts and shared section and rich-text logic. Its `workspace/`, `media/`, `storage/`, and `viewer/` modules own workspace layout, reader and progress, image controls, draft storage and archive worker, and 3D viewer respectively. |
| `apps/web/src/shared/catalog/` | Catalog adapter, structure search and tree. |
| `apps/web/src/shared/viewer/` | Shared `StudySession`, `ViewerRuntime`, `useViewerSession`, and viewer controls. Model assets, caches and loading workers live in `models/`. |
| `apps/web/src/shared/ui/` | Workspace layout, panels, controls, dialogs and icons. |
| `apps/web/src/shared/preferences/` | Settings persistence, theme and font size. |
| `apps/web/src/shared/i18n.tsx`, `apps/web/src/shared/keyboard/` | Language and translation, keyboard shortcuts and camera key handling. |
| `apps/web/src/shared/core.ts`, `apps/web/src/shared/indexed-db.ts`, `apps/web/src/shared/camera-devices.ts` | Shared WASM initialization, browser storage and camera device access. |
| `apps/web/src-tauri/` | Desktop commands, Soma Center sign-in and model pack download (`src/center/`), lesson files, settings, packaged resources and local Wikipedia proxy. |
| `content/`, `apps/web/public/models/` | Catalog data, prepared models and attribution. |
| `scripts/models/`, `scripts/wikipedia/` | Offline model and reference-data tools. |

## Runtime

The content and viewer WASM modules initialize independently in `apps/web/src/shared/core.ts`. The browser opens the catalog bundled in content WASM. Tauri passes native catalog JSON to the same adapter. Rust owns the hierarchy, search indexes and source identities.

```text
Anatomy, Radiology and Study → Catalog adapter → content WASM → core
Anatomy, Radiology and Study → useViewerSession → StudySession → ViewerRuntime → viewer WASM → renderer
Camera → MediaPipe worker → HandGestureController → StudySession
```

Settings is a separate route. Opening it unmounts the current workspace after any unsaved lesson changes have been resolved. The web stores preferences in `localStorage`. Tauri stores them in `settings.json` under app data.

## Viewer lifecycle

Each mounted viewer uses `useViewerSession` to connect a `StudySession` to a `ViewerRuntime` and subscribe to read-only snapshots. The Study viewer supplies a session key to retain the authoring session and recreate the reading session when its model set changes. TypeScript owns DOM input, viewport measurement, frame scheduling and cleanup. Rust applies focus, authored scenes and overview commands and returns visibility updates. It also handles drag snapshots, snapping and rollback. Anatomy restores its saved hidden structures. Study applies the authored scene for the active section.

When the window or panel changes size, the runtime measures the canvas and the CSS model frame, then sends them to Rust in one `set_viewport` call. Rust decides everything inside that frame: camera pose, automatic fit and separated layout. TypeScript does not read the camera pose and write it back. Running camera transitions continue to their goal. Separated structures are packed at one fixed aspect in every module, so they keep their arrangement at every window size. Wider frames keep the separated overview at the same size relative to frame height. Study and Radiology keep the view relative to their frame. Anatomy keeps it relative to the canvas center.

The Rust catalog plans model loads and validates bundle metadata before the geometry worker processes it. The runtime commits metadata after the viewer accepts the geometry. Web fetches models over HTTP and caches archive members or legacy GLBs in IndexedDB. A failed archive member invalidates the cached bundle and retries once. Packaged Tauri reads models from its resources. The lesson editor can also load metadata from combined bundles or individual model files. Offline model import publishes a checksum-named archive before replacing the catalog that refers to it.

- Pass source structure IDs as strings through the catalog, session and runtime. Preserve attribution and model loading order. Publish command state after runtime success.
- Preserve cancellation and reduced motion. Dispose workers, camera tracks, animation frames, listeners and GPU resources.
- Wheel zoom anchors at the cursor. Keyboard zoom anchors at the screen center.
- Hand controls are opt-in and pause when the workspace loses focus, is hidden or enters separation.
- Manual separation and automatic explosion are mutually exclusive. Rust restores moved parts.

## Study editor and reader

- The `/study` library provides one creation flow and searches saved lessons. A lesson opens at `/lessons/:id`, with `/edit` for authoring.
- Each section can contain instructions, questions or both. The editor displays the controls for the selected mode. The reader uses the same section order for content, answers and optional 3D scenes.
- `LessonDetailsContent` defines the media and field order for Edit, Preview and View. `LessonDetails` supplies the editable image controls and passes field changes back to the draft through `onChange`. [Shared details](apps/web/src/study/shared/workspace/details-content.tsx) · [Details editor](apps/web/src/study/shared/workspace/details-editor.tsx)
- `LessonImageEditor` shares file selection, drag and drop, replacement and cropping between the 21:9 cover and the square school logo. `LessonEditor` adds both images through the shared lesson image provider and stages their paths and crops in the draft. [Image editor](apps/web/src/study/shared/media/cover-editor.tsx) · [Editor styles](apps/web/src/study/shared/media/cover-editor.css)
- Preview, View and the library use `LessonCoverMedia` to render the cover and logo with their saved crops. The editor supplies its image controls to the same media layout. [Cover rendering](apps/web/src/study/shared/media/cover.tsx) · [Shared styles](apps/web/src/study/shared/media/cover.css)

## Lesson storage and sharing

| Host | Draft storage | Export |
| --- | --- | --- |
| Web | Metadata in `localStorage`. Referenced HTML, scene and question tables, and images in IndexedDB. | Browser download |
| Tauri | Drafts and resources under `study/` in app data. | Native save dialog |

Rust defines the draft format, including content hashes for HTML references and JSONL for scene and question tables. A worker uses content WASM to read and write `.somastudy` packages. The editor keeps uploaded images in its session until Save. The host checks the previous revision, validates referenced resources through Rust, stages the bytes, then commits metadata. On library import, Rust deduplicates images and rewrites references before the same save flow. On macOS and Windows, opening an associated file starts a separate document session. Saving replaces the original package if its contents still match the last version read by Soma.

Rust owns lesson validation, scene and question edit rules, progress and draft preparation. TypeScript owns editor interaction, browser timers, sanitization and web storage. The reader stores the section position, read marks and correct answers under one key in `localStorage` on both hosts. Learner controls affect the live viewer while authored scenes remain part of the saved lesson.

A question section can show all its questions or present one question at a time, with a separate 3D view and notes per question. Answers and section completion use the same Rust progress rules as reading.

## Validation

- Rust integration tests live in each crate's `tests/` directory. Tauri settings and lesson tests live in `apps/web/src-tauri/src/`.
- Node and browser tests live in `apps/web/tests/`. Browser tests use synthetic camera input. Physical webcams and native WebViews require separate verification.
- Offline model and Wikipedia tests live in `scripts/tests/`.

[Setup and check commands](README.md#checks)
