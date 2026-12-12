# SourceSpace

Fast, cross-platform Git GUI Client for **macOS** and **Windows** (inspired by SourceTree), built with **Rust (Tauri v2)** + **React / TypeScript** and powered by the user's **System Git**.

## Architecture Overview

```text
source-space/
├── crates/
│   ├── git-engine/    # Core Rust Git Engine:
│   │                  # - Cross-platform System Git discovery (macOS login shell $PATH + Windows paths)
│   │                  # - Async Git CLI runner (GIT_OPTIONAL_LOCKS=0 for reads, CREATE_NO_WINDOW on Win)
│   │                  # - Per-Repository Mutex Command Queue (prevents .git/index.lock races)
│   │                  # - NUL-delimited Porcelain v2 status parser
│   │                  # - Unified Diff parser + Interactive Hunk & Line patch builder
│   │                  # - Topological Commit Log & Swimlane Graph Layout allocator
│   └── watcher/       # Debounced file-system watcher (coalesces file storms & filters .git noise)
├── src-tauri/         # Tauri v2 desktop host, capabilities, watcher lifecycle & typed IPC commands
└── src/               # React + TypeScript UI (Multi-repo tabs, Working Copy, Line/Hunk Diff Stager, HTML5 Canvas Commit Graph)
```

## Prerequisites

1. **System Git** (`git >= 2.30` recommended on macOS or Git for Windows).
2. **Node.js** (`>= 20`) & `npm`.
3. **Rust Toolchain** (`rustup` / `cargo >= 1.78`):
   - **macOS**:
     ```bash
     curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
     ```
   - **Windows**: Install [rustup-init.exe](https://rustup.rs/) + C++ Build Tools for Visual Studio + WebView2 (preinstalled on Windows 10/11).

## Development

```bash
# 1. Install frontend dependencies
npm install

# 2. Preview UI in browser mode (uses interactive mock fallback)
npm run dev

# 3. Run full native desktop app (Rust + Tauri v2 + System Git)
npm run tauri dev

# 4. Run Rust unit tests for the Git Engine
cargo test --workspace

# 5. Build production installer (.dmg / .app on macOS, .msi / .exe on Windows)
npm run tauri build
```

## Distributing Installers to Other Machines (macOS & Windows)

### Option A: Automated Cross-Platform Build via GitHub Actions (Recommended)

This repository includes [`.github/workflows/release.yml`](.github/workflows/release.yml), which builds **macOS Universal (`.dmg`)** and **Windows 64-bit (`-setup.exe` & `.msi`)** in parallel:

1. Push the repository to GitHub:
   ```bash
   git add .
   git commit -m "chore: initial SourceSpace scaffold"
   git remote add origin <YOUR_GITHUB_REPO_URL>
   git push -u origin main
   ```
2. Trigger a release build in either of two ways:
   - **Tag Release** (creates a Draft GitHub Release with all installers attached):
     ```bash
     git tag v0.1.0
     git push origin v0.1.0
     ```
   - **One-Click Manual Build**: Open the **Actions** tab on GitHub → **Release Desktop Installers (macOS & Windows)** → **Run workflow**, then download the zipped `.dmg` and `.exe`/`.msi` artifacts from the completed run.

### Option B: Local macOS Universal Build

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run tauri build -- --target universal-apple-darwin
# Output: target/universal-apple-darwin/release/bundle/dmg/SourceSpace_0.1.0_universal.dmg
```

### First-Launch Notes on Un-signed Test Builds

- **macOS (without Apple Developer Notarization)**: After dragging `SourceSpace.app` to `/Applications`, run `xattr -cr /Applications/SourceSpace.app` once in Terminal (or click *Open Anyway* in *System Settings → Privacy & Security*).
- **Windows (without Authenticode Signing)**: Click **More info → Run anyway** on the SmartScreen prompt. Ensure **Git for Windows** is installed.
# gitspace
