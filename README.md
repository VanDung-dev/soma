# Soma

Soma is an anatomy study app for the web and Tauri desktop. It includes a 3D viewer, a lesson editor and a lesson player.

## Setup

Use Node.js `^24.22.1` or `>=26.12.1` and Rust 1.96 or later. Run commands from the repository root.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --version 0.15.1 --locked
npm ci
```

For desktop work, install the platform dependencies. [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)

## Run

| Command | Result |
| --- | --- |
| `npm run dev` | Web development at <http://localhost:5173/home> |
| `npm run build` | Web build in `apps/web/dist/` |
| `npm run serve` | Serve the web build at <http://127.0.0.1:4173/home> |
| `npm run desktop:dev` | Tauri development on port 5173 |
| `npm run desktop:build` | Unbundled desktop build in `target/release/` |
| `npm run wasm:build` | Rebuild both WASM modules after Rust or GLSL changes |
| `npm run content:build` | Rebuild the content WASM module |

The development server forwards `/v1/` to a local Soma Center at `127.0.0.1:8080`. Google sign-in is in the account menu at the top right and under Settings, Account, in web and desktop development only for now. Production builds show a settings button there instead. The desktop app signs in through the default browser and keeps its session token in the `session` file of its data folder. Signing in also sends the computer's name, so Settings, Account can list the device, time and IP address of recent sign-ins. Verified accounts can then download the published model pack there. It is stored under `packs/` in the same folder and takes priority over a manual `pack/` and `keys/`. Its key is sealed to the session and expires after at most 7 days without a connection. Web and desktop development share port 5173. Development and production builds compile both WASM modules. Desktop builds use `apps/web/dist-desktop/` for the frontend and package models in `models/`. Keep that directory alongside the unbundled executable.

## Source layout

The web app lives in `apps/web/src/`. Anatomy, Radiology and Study are its three main features. Study has a searchable library and one editor and reader. Each lesson can contain sections with content, questions or both. Shared catalog, viewer, UI, and preference logic lives in `shared/`. [Module ownership](ARCHITECTURE.md#ownership) · [Study editor and reader](ARCHITECTURE.md#study-editor-and-reader)

## Checks

```sh
npm run check
npm run build
npm test

cargo fmt --all --check
npm exec --workspace apps/web -- vite build --mode desktop
cargo test --workspace --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo clippy -p content -p wasm --target wasm32-unknown-unknown --locked -- -D warnings
```

To test just the four libraries in `crates/`, run `cargo test --locked -p core -p content -p renderer -p wasm`. CI runs these checks in three parallel workflows, each only when files it depends on change: [web](.github/workflows/check-web.yml), [crates](.github/workflows/check-crates.yml) and [desktop](.github/workflows/check-desktop.yml).

Browser checks use Playwright, Chromium and synthetic camera input.

```sh
BENCHMARK_PLAYWRIGHT_MODULE=/path/to/playwright \
BENCHMARK_BROWSER=/path/to/chromium npm run test:browser
```

`npm run test:models` takes the same variables. It sweeps every Radiology view and takes repeatable random walks through Anatomy. Set `WALKS` for more walks per window size, and `SEED` to start from a reported seed. It checks that the app agrees with itself, not that the anatomy is medically correct.

## Desktop installers

Set the version in `[workspace.package]`, then run `cargo update --workspace` to refresh `Cargo.lock`. Tauri inherits that version. Use `node scripts/release-version.mjs` to print it. [Workspace manifest](Cargo.toml)

### Desktop builds and releases on GitHub Actions

[Build Windows](.github/workflows/build-windows.yml) and [Build macOS](.github/workflows/build-macos.yml) run only when started from **Actions → Run workflow**. Each one reads the app version on the selected branch and looks for the tag `v<version>`:

- If the tag exists and its release does not have this platform yet, the workflow builds the tag's source, signs it and adds its files to the release. It creates the release if needed. A SemVer pre-release tag creates a pre-release.
- Otherwise it builds the selected branch and only uploads the installer as a workflow artifact.

The two workflows can run in any order or at the same time. The second platform to finish adds `soma-update.json`, so in-app updates start once both platforms are published. [Release script](scripts/desktop-release.sh)

| Artifact | Platform |
| --- | --- |
| `Soma-windows-x64-setup.exe` | Windows x64, including x64 emulation on Windows 11 Arm64 |
| `Soma-macos-arm64.dmg` | Apple Silicon, macOS 15 or later. The ad-hoc-signed app may require approval in Privacy & Security. |

For signed releases, generate a Tauri updater key pair and set the repository variable `SOMA_UPDATER_PUBLIC_KEY` to the public key contents. Set the `TAURI_SIGNING_PRIVATE_KEY` Actions secret to the private key contents and, if the key is password-protected, set `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep a secure backup of the private key. The app embeds the public key and uses it to verify updates. [Tauri updater signing](https://v2.tauri.app/plugin/updater/#signing-updates)

The release includes `soma-update.json` and the signed Windows NSIS and macOS app bundles it references. In **Settings → Updates**, select the Stable or Preview channel and use **Check for updates** to see the result in a dialog. After the download, choose **Update and restart** to install it or **Cancel** to discard it. Soma checks once per launch by default. Turn off **Automatically check on startup** to use manual checks only. Development builds can check release versions. In-app installation requires an updater-enabled build and a signed package. Install the first release with updater support manually, then verify an in-app update to a newer release on both platforms.

### Windows x64 installer

On Windows, select the x64 MSVC components in the **Desktop development with C++** workload, then run in PowerShell. [Windows prerequisites](https://v2.tauri.app/start/prerequisites/#windows)

```powershell
rustup target add x86_64-pc-windows-msvc
npm.cmd exec --workspace apps/web -- tauri build --bundles nsis --target x86_64-pc-windows-msvc
```

For a cross-build on an Apple Silicon Mac, use the same project setup and install the cross-build tools with Homebrew.

```sh
brew install llvm lld nsis
export PATH="$(brew --prefix llvm)/bin:$(brew --prefix lld)/bin:$PATH"
rustup target add x86_64-pc-windows-msvc
cargo install --locked cargo-xwin
npm exec --workspace apps/web -- tauri build --runner cargo-xwin --bundles nsis --target x86_64-pc-windows-msvc
```

Both builds produce `Soma_<version>_x64-setup.exe` under `target/x86_64-pc-windows-msvc/release/bundle/nsis/`.

### macOS Apple Silicon DMG

Build the app and package it with `dmgbuild` using the project Python environment. [Python setup](#content-tools)

```sh
.venv/bin/python -m pip install -r scripts/requirements-dmg.txt
rustup target add aarch64-apple-darwin
npm exec --workspace apps/web -- tauri build --bundles app --target aarch64-apple-darwin
version=$(node scripts/release-version.mjs)
bundle=target/aarch64-apple-darwin/release/bundle
mkdir -p "$bundle/dmg"
.venv/bin/dmgbuild -s scripts/macos-dmg-settings.py \
  -D "app=$bundle/macos/Soma.app" \
  -D "icon=apps/web/src-tauri/icons/icon.icns" \
  -D "background=apps/web/src-tauri/installer-assets/dmg-background.png" \
  Soma "$bundle/dmg/Soma_${version}_aarch64.dmg"
```

### Installer artwork

On macOS, use the project Python environment to regenerate the DMG and NSIS artwork from the checked-in SVGs. [Python setup](#content-tools)

```sh
brew install librsvg
.venv/bin/python scripts/render_installer_assets.py
```

## Content tools

Run `npm run pack -- outputs/plastic-gib` from the repository root to package GLB models and their metadata. Replace `outputs/plastic-gib` with your source directory or omit it to use that default. Each successful run prints a new `outputs/pack-XXXXXX.zip` containing `build.json`, `pack/` and `keys/soma.key`. Upload that file to Soma Center, or extract it to use its folders with the desktop app and the `read` and `verify` commands. The zip holds the key, so anyone who has it can open the models. To choose both destination directories, run `npm run pack -- <source> <output> <keys>`.

Detailed models are private. Keep their sources, names and packs out of Git; `outputs/` is ignored. A model folder may contain `soma.json`, which is encrypted with the model:

- `preview`: the camera `angle` as three degrees, and `first_layer` to draw only the first layer. A model without it has no preview.
- `muscle_regions`: records with a region `name` and its `structures`, for the whole-body models.
- `tissues`: structure names for each scan tissue, such as `skin`, `airway` or `bloodWall`. Structures that are not listed get their tissue from their body system.

Names match exactly, without a trailing `(Left)` or `(Right)`. Soma logs names that match nothing.

The offline model and Wikipedia tools use Python 3.13. Run their tests from the repository root.

```sh
python -m venv .venv
.venv/bin/python -m unittest discover -s scripts/tests -p 'test_*.py'
```

On Windows, use `.venv\Scripts\python.exe`. Soma ships prebuilt models. To regenerate them, install Blender and run `npm run models:import`. Set `BLENDER_BIN` to override the Blender executable. The importer uses the repository virtual environment for preparation and Blender's bundled Python for export.

## Wikipedia proxy

`npm run dev` and `npm run serve` provide the web proxy. The packaged desktop app has a local Rust proxy. For static hosting, set the deployed proxy URL at build time.

```sh
VITE_WIKIPEDIA_PROXY_URL=https://your-server.example/wikipedia npm run build
```

## Backend direction

Soma runs in its web and desktop hosts. For future server features, use Rust and agree on API and data contracts first.

## References

- Anatomy is for educational reference. The Vietnamese terminology glossary awaits medical review and Wikipedia URL mappings are unverified.
- The Anatomy panel links to Wikipedia and related sections of *Anatomy and Physiology 2e*. [OpenStax textbook](https://openstax.org/details/books/anatomy-and-physiology-2e) · [Section mappings](content/openstax-references.json)
- Original Soma materials use the Soma Community and Commercial Use License 1.0. Third-party assets and dependencies retain their own terms. [License](LICENSE) · [Notice](NOTICE) · [Z-Anatomy attribution](apps/web/public/models/z-anatomy/ATTRIBUTION.md)
