---
version: alpha
name: Soma
description: Current interface for studying anatomy in 3D and authoring lessons on the web and in Tauri.
colors:
  light:
    primary: "#9e4b48"
    text: "#292d2c"
    page-bg: "#f5f2ec"
    surface: "#fffdf8"
    panel-bg: "#f2ece1"
    line: "#cec6b7"
    line-strong: "#beb4a3"
    line-hover: "#a2968a"
    workspace-line: "#87947f"
    accent-hover: "#f1e0d7"
    control-hover: "#ebe3d4"
    row-hover: "#e9e0d0"
    selected-bg: "#f6dcd4"
    focus-bg: "#7a5a45"
    focus-text: "#fffdf8"
    muted: "#5b6059"
    muted-dark: "#4b504b"
    muted-light: "#5e6259"
    tree-line: "#beb4a3"
    status: "#3f5247"
    success: "#22603a"
    success-bg: "#cbe5d1"
    success-line: "#6fa67f"
    danger-bg: "#f3c6bd"
    gradient-center: "#d8ddd5"
    gradient-middle: "#cbd3c7"
    gradient-edge: "#bcc6b8"
    shadow: "rgb(39, 52, 45)"
    highlight: "#fff"
  dark:
    primary: "#eba89b"
    text: "#e6e8e5"
    page-bg: "#292b2a"
    surface: "#3a3e3b"
    panel-bg: "#2e312f"
    line: "#505651"
    line-strong: "#626a64"
    line-hover: "#807d75"
    workspace-line: "#505651"
    accent-hover: "#4e3e39"
    control-hover: "#454b46"
    row-hover: "#454b46"
    selected-bg: "#5c3b35"
    focus-bg: "#d9b8a0"
    focus-text: "#1f2321"
    muted: "#bbc0bd"
    muted-dark: "#c8ccca"
    muted-light: "#a9b0ac"
    tree-line: "#525b54"
    status: "#a8c0ae"
    success: "#9ad3aa"
    success-bg: "#244a33"
    success-line: "#5b9b71"
    danger-bg: "#6b3a35"
    gradient-center: "#202621"
    gradient-middle: "#1b211c"
    gradient-edge: "#161c18"
    shadow: "rgb(16, 22, 18)"
    highlight: "#4a524c"
typography:
  workspace-title:
    fontFamily: Lato
    fontSize: 20px
    fontWeight: 400
    lineHeight: 1.2
  compact-workspace-title:
    fontFamily: Lato
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.2
  home-module-title:
    fontFamily: Lato
    fontSize: 20px
    fontWeight: 700
    lineHeight: 1.2
  library-card-title:
    fontFamily: Lato
    fontSize: 20px
    fontWeight: 600
    lineHeight: 1.35
  anatomy-description:
    fontFamily: Lato
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.8
  reader-action:
    fontFamily: Lato
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.5
  home-credit:
    fontFamily: Lato
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.4
rounded:
  radius-0: 34px
  panel: 24px
  inner: 14px
  detail: 4px
  control: 8px
  row: 6px
  module-content: 12px
  pill: 999px
spacing:
  module-inset: 6px
  panel-inset: 16px
  model-space-inset: 10px
  panel-gap: 16px
  panel-padding: 10px
  home-card-gap: 16px
  compact-home-card-gap: 8px
  library-section-gap: 24px
  library-card-gap: 16px
  settings-row-gap: 8px
motion:
  switch-thumb:
    duration: 150ms
    timingFunction: ease
  anatomy-panel-slide:
    duration: 240ms
    timingFunction: "cubic-bezier(.22, 1, .36, 1)"
  anatomy-panel-fade:
    duration: 240ms
    timingFunction: ease
  anatomy-reader-expand:
    duration: 320ms
    timingFunction: "cubic-bezier(.22, 1, .36, 1)"
  anatomy-reader-reveal:
    duration: 320ms
    timingFunction: ease-out
  wikipedia-loading-shimmer:
    duration: 1500ms
    timingFunction: linear
components:
  workspace-menu-light:
    backgroundColor: "{colors.light.panel-bg}"
    textColor: "{colors.light.text}"
    typography: "{typography.workspace-title}"
    rounded: "{rounded.panel}"
    height: 48px
  workspace-menu-dark:
    backgroundColor: "{colors.dark.panel-bg}"
    textColor: "{colors.dark.text}"
    typography: "{typography.workspace-title}"
    rounded: "{rounded.panel}"
    height: 48px
  library-card-light:
    backgroundColor: "{colors.light.panel-bg}"
    textColor: "{colors.light.text}"
    rounded: "{rounded.panel}"
    padding: "{spacing.panel-padding}"
  library-card-dark:
    backgroundColor: "{colors.dark.panel-bg}"
    textColor: "{colors.dark.text}"
    rounded: "{rounded.panel}"
    padding: "{spacing.panel-padding}"
  reader-action-light:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.text}"
    typography: "{typography.reader-action}"
    rounded: "{rounded.inner}"
    height: 28px
  reader-action-dark:
    backgroundColor: "{colors.dark.surface}"
    textColor: "{colors.dark.text}"
    typography: "{typography.reader-action}"
    rounded: "{rounded.inner}"
    height: 28px
---

# Soma design system

## Overview

Soma is an anatomy study app for learners and lesson authors. Its main visual is the interactive 3D anatomy model. Home gives each module its own illustration. The study and lesson workspaces make room for the model, with the structure tree and reference or lesson content alongside it. Warm paper surfaces in light mode, charcoal surfaces in dark mode, and a muted red accent give the interface its character.

This document describes the current shared web and Tauri UI at its default scale. [Architecture](ARCHITECTURE.md) describes how the workspaces share the viewer and catalog. The component CSS gives the effective values for responsive rules and local overrides.

## Colors

`page-bg` is the app shell, `panel-bg` frames a panel or card, and `surface` is used for inset reading surfaces and many controls. `primary` maps to CSS `--accent`. The red accent marks selected items, links, and important controls. `selected-bg` is a rose tint, while `control-hover` and `row-hover` are neutral, so selection and hover differ by hue as well as by the accent text and border. `focus-bg` with `focus-text` marks keyboard focus on buttons, links, and selection controls, and the focused control remaps its nested text and surface tokens to that pair; text fields use `control-hover`, which keeps a focused field from reading as an error. The `line` tokens distinguish resting, stronger, and hover borders on panels and surfaces. Dividers drawn directly on the workspace gradient use `workspace-line`, because the panel line tokens match the light gradient too closely to be seen. `status` is used for quiet status text. `success`, `success-bg`, and `success-line` mark correct answers, saved and read states, and camera readiness. `danger-bg` marks incorrect answers.

System theme is the default. Settings can select light or dark explicitly, and the effective mode sets `data-theme` on the document root. Within the shared module frame, Anatomy, the lesson workspace, and Settings use `--workspace-bg`, an ellipse centered at `48% 35%`, with the center, middle, and edge tokens at `0%`, `60%`, and `100%`. [Shared colors and background](apps/web/src/style.css) · [Module frame](apps/web/src/pages/module-layout.tsx) · [Settings background](apps/web/src/settings/style.css) · [Theme selection](apps/web/src/shared/preferences/theme.tsx)

The current navigation selection uses `primary` text on `selected-bg`. The token pair measures `4.53:1` in light mode and `4.97:1` in dark mode, above `4.5:1` for normal text. Keyboard focus uses `focus-text` on `focus-bg`, which measures `6.12:1` in light mode and `8.57:1` in dark mode. `focus-bg` measures `5.29:1` in light mode and `7.09:1` in dark mode against `panel-bg`. [Module navigation](apps/web/src/pages.css) · [Settings navigation](apps/web/src/settings/style.css)

## Typography

The interface uses `Lato, sans-serif`. The bundled Lato faces are 400 and 700. Selectors also request intermediate weights such as 600 and 650, which resolve against the available faces.

Home's heading uses `clamp(28px, 3.5vw, 42px)` with `1.2` line height and `-.8px` tracking, then `26px` in the compact layout. The lesson library and Settings titles use `600 clamp(28px, 3vw, 40px)/1.15`. The anatomy description uses `14px/1.8`. The FPS readout and catalog count use tabular numerals. Settings applies the font size preference as UI zoom, with `10` as the default setting and compensation for the fixed shell chrome. Text and controls keep that size at every window size. Pixel sizes in this document are at the default setting. [Font declarations](apps/web/src/fonts.css) · [UI zoom](apps/web/src/shared/preferences/font-size.ts)

## Layout

| Surface | Current layout |
| --- | --- |
| App shell | The navigation header is at least `40px` tall. The content fills the remaining viewport. The shell uses `6px` side and bottom insets at default zoom, with platform-specific space for native window controls. |
| Home | A centered area up to `1200px` holds three module cards with `16px` gaps. At viewport widths up to `700px` or heights up to `620px`, the cards become a single column of compact rows with `8px` gaps. |
| Anatomy | The canvas fills the workspace. The catalog opens from the left, and structure information opens from the right. At `1141px` and up, each panel uses about `23.44%` of the workspace width. Below that threshold, panel widths are capped to fit and closed panels are hidden. The model and its controls move beside an open panel while at least `340px` remains, and stay centered behind it otherwise. |
| Shared workspace menu | Anatomy uses an overlay menu. An inline variant is available for Lessons. At `600px` and below the title shrinks and inline actions can wrap to a second row. The model space sets its own `10px` inset. |
| Study library | The content is capped at `1200px`. The header pairs lesson and quiz creation actions with one import zone. Shared search combines with All, Lessons and Quiz filters. The card grid uses a `320px` minimum track when space allows and cards cap at `390px`. The header stacks and search fills its row at a container width of `700px` and below. |
| Settings | The section list and content use a one to three column ratio. At a container width of `610px` and below, navigation moves above the content and uses two columns. At `172px` and below, navigation uses one column. |

[Shell styles](apps/web/src/pages.css) · [Fixed scale](apps/web/src/fixed-ui-scale.css) · [Home](apps/web/src/home/style.css) · [Workspace](apps/web/src/shared/ui/workspace.css) · [Model workspace](apps/web/src/models/shared/style.css) · [Anatomy](apps/web/src/models/anatomy/style.css) · [Library](apps/web/src/study/library/style.css) · [Settings](apps/web/src/settings/style.css)

## Elevation & Depth

Depth comes mostly from surface steps and `1px` borders or inset shadows. The Home cards, workspace panels, and lesson cards use this treatment. The catalog tree adds a light `0 4px 12px` shadow at `.06` opacity. The central popover uses `0 16px 50px` at `.22`, and the expanded reference reader uses `0 28px 80px` at `.24` plus `0 4px 16px` at `.08`. Their tinted shadow color follows the effective theme. The lesson import drop overlay uses a translucent panel, a dashed accent border, and a `10px` backdrop blur while accepting a drag. [Shared surfaces](apps/web/src/style.css) · [Workspace surfaces](apps/web/src/shared/ui/workspace.css) · [Expanded reader](apps/web/src/models/anatomy/style.css) · [Import overlay](apps/web/src/study/library/style.css)

## Shapes

The `48px` reference diameter gives the shared panel its `24px` radius. With `10px` padding, concentric inner and detail surfaces step down to `14px` and `4px`. The extra outer `--radius-0` tier is `34px`.

Apply `child radius = max(0, parent radius − painted inset)` when adjacent corners are meant to follow the same curve. Measure from the actual painted edges. Borders occupy space and inset shadows do not. The catalog tree's `1px` border and `9px` padding make a `10px` inset. The `16px` panel inset and gap are layout tokens. Use the shared CSS variables to keep concentric radii linked as dimensions change.

- The workspace menu, catalog and information panels, and explode control use the panel radius. The catalog tree and information content use the inner radius. Bordered article and reference details use the detail radius.
- The base lesson card uses the panel radius and `20px` padding. The library card overrides the padding to `10px` and uses the inner radius on its cover. The base cover style uses the detail radius.
- The module content has a separate `12px` radius that the model space inherits. General lesson buttons use the `8px` control radius. Compact library and reader buttons use the `14px` inner radius. Choose the established component radius for standalone controls, circles, and pills.

Check that the radius fits the painted box and that responsive padding, borders, or clipping preserve the intended shape. When rendered verification is requested, inspect the changed corners at default scale, relevant viewport sizes, and in both themes. [Shared radius definitions](apps/web/src/style.css) · [Browser verification](.agents/skills/browser-verification/SKILL.md)

## Motion & Micro-interaction

The switch thumb moves in `150ms`. Anatomy side panels use `240ms` slide and opacity transitions. The expanded reference reader transitions width over `320ms` and fades its content in over `320ms`. The Wikipedia skeleton shimmers in `1500ms` cycles during loading. Existing reduced motion rules disable these switch and Anatomy effects. The viewer manages its own motion preference and interaction timings. [Switch and workspace](apps/web/src/shared/ui/workspace.css) · [Anatomy transitions](apps/web/src/models/anatomy/style.css) · [Viewer runtime](apps/web/src/shared/viewer/runtime.ts)

## Voice & Content Strategy

Vietnamese is the default language. English is selectable in Settings. Shared interface text comes from message keys, and the document language follows the preference. Use the existing module names and action vocabulary, such as Anatomy and Lessons or Giải phẫu and Bài học. Home describes the concrete tasks of exploring a 3D model and creating lessons. The lesson library has localized search, creation, import, and empty states. Its create button is filled with the accent, and the empty state sits in a centered panel. Treat anatomy descriptions as educational reference content. [UI messages](content/ui-translations.json) · [Language provider](apps/web/src/shared/i18n.tsx)

## Components

- **Shell and workspace.** `ModuleLayout` owns module navigation and host window controls. `WorkspaceLayout` and `WorkspaceMenu` are shared by study and lesson screens. [Module shell](apps/web/src/pages/module-layout.tsx) · [Workspace components](apps/web/src/shared/ui/workspace-layout.tsx)
- **Account menu.** The round button at the end of the header opens a popover with the signed-in email or Google sign-in, then Account, Settings and Sign out. Production builds link straight to Settings until accounts are released. Settings closes with the button in its header or the Settings shortcut. [Account menu](apps/web/src/pages/account-menu.tsx)
- **Touch.** Lesson controls are `28px` high for a mouse and `36px` when the primary pointer is coarse, through `--study-button-height`.
- **Catalog and viewer.** Reuse the structure search and tree, viewer status and orientation controls, and the sidebar toggles. `LineIcon` uses an existing SVG set with a `14px` default and explicit `16px`, `18px`, and `24px` variants. [Catalog search](apps/web/src/shared/catalog/structure-search.tsx) · [Structure tree](apps/web/src/shared/catalog/structure-tree.tsx) · [Viewer styles](apps/web/src/shared/viewer/style.css) · [Icons](apps/web/src/shared/ui/icons.tsx)
- **Lessons.** The library card uses the shared cropped cover. Lesson cover and school logo use `21:9` and square frames respectively. Edit, Preview, and View share the media, title, school, author, and summary order through `LessonDetailsContent`. [Library](apps/web/src/study/library/library.tsx) · [Cover media](apps/web/src/study/shared/media/cover.tsx) · [Crop frames](apps/web/src/study/shared/media/image-crop.tsx) · [Shared details](apps/web/src/study/shared/workspace/details-content.tsx)
- **Settings and dialogs.** Reuse settings rows and options, the shared popover, and `AlertCard` for established message and dialog patterns. [Settings controls](apps/web/src/shared/ui/controls.tsx) · [Popover](apps/web/src/shared/ui/popover-panel.tsx) · [Alert card](apps/web/src/shared/ui/alert-card.tsx)

## Do's and Don'ts

- Start with the closest existing component and reuse its theme tokens, states, SVGs, and responsive behavior.
- Keep keyboard focus visible with the existing background treatment and preserve Tab navigation, accessible names, and focus restoration. Focus rings and focus underlines are excluded by the [Soma focus policy](.agents/rules/03-no-focus-rings.md).
- Use the panel radius for the established panel tier and derive adjacent concentric corners from their painted inset. Use the existing component-specific radius for controls and shell surfaces.
- Keep the 3D model and lesson content as the main visual. Reuse module artwork with its [attribution](apps/web/public/home/ATTRIBUTION.md).
