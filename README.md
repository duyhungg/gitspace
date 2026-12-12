# Git Space (v1.0.0)

Fast, lightweight, cross-platform Git GUI Client for **macOS** and **Windows** combining the best UX of **SourceTree** and **SmartGit** — powered by **Rust (Tauri v2)**, **React / TypeScript**, and your machine's **System Git**.

---

## Key Features (v1.0.0)

- **Three Instant Workspace Layouts**:
  - **Working Copy (`⌘1` / `Ctrl+1`)**: SourceTree-style split view with Flat & Hierarchical Directory Tree toggle, quick file search, Conventional Commit chips, Amend, Sign-off, and 1-click *Commit & Push*.
  - **Log / Commit Graph (`⌘2` / `Ctrl+2`)**: Window-virtualized HiDPI HTML5 Canvas Swimlane Graph (smoothly scrolls `100,000+` commits with infinite pagination) paired with a full Master-Detail Commit Inspector.
  - **SmartGit All-in-One (`⌘3` / `Ctrl+3`)**: SmartGit's signature unified *Standard Window* displaying Working Tree + Journal Graph + Live Diff + Commit Composer simultaneously.
- **Precision Diffs & Visual Image Comparison**:
  - Instant toggle between **Unified Diff** and **Side-by-Side Split Diff** with built-in **Syntax Highlighting**.
  - Stage, Unstage, or **Discard** entire files, individual **Hunks**, or **Selected `+/-` Lines** via `git apply --unidiff-zero`.
  - **Visual Image Diff** (`2-Up Side-by-Side` & `Onion Opacity Blend`) for `.png`, `.jpg`, `.webp`, `.svg`, `.gif`, and `.ico` assets.
- **Visual Interactive Rebase & 3-Way Conflict Solver**:
  - Drag-and-drop **Interactive Rebase UI** (`Pick`, `Reword` inline, `Squash`, `Fixup`, `Drop`) powered by a zero-Vim headless Rust sequence engine across macOS & Windows.
  - **3-Way Merge Conflict Resolver** (*Ours | Editable Merged Output | Theirs*) with per-chunk quick picks and automatic *Continue / Abort* banners for Merge, Rebase, Cherry-Pick, and Revert.
- **Complete Repository Management**:
  - Hierarchical branch folders (`feature/*`), Tags, Stash Diff Inspector (*Pop / Apply / Drop*), Linked **Git Worktrees** CRUD, **Git LFS** manager, Submodule sync, and 1-click `.gitignore` rules.
  - 1-click **Open in VS Code / Cursor / Zed**, **Open in Terminal / iTerm / Windows Terminal**, and **Reveal in Finder / Explorer**.
  - Bilingual **Vietnamese / English (`VI / EN`)**, **Dark / Light Themes**, **Quick Command Palette (`⌘K` / `Ctrl+K`)**, **Git Command Output Console**, and automatic **GitHub Release Update Notifications**.

---

## Architecture

```text
gitspace/
├── crates/
│   ├── git-engine/    # Core Rust Git Engine:
│   │                  # - Cross-platform System Git discovery (macOS login shell $PATH + Windows paths)
│   │                  # - Async Git CLI runner (GIT_OPTIONAL_LOCKS=0 for reads, CREATE_NO_WINDOW on Win)
│   │                  # - Per-Repository Mutex Command Queue (zero .git/index.lock races)
│   │                  # - Porcelain v2 status, Unified Diff, Hunk/Line patcher & Swimlane Graph layout
│   │                  # - Headless Interactive Rebase, 3-Way Conflict parser, Blame, LFS & OS launchers
│   └── watcher/       # Debounced file-system watcher (coalesces file storms & filters .git noise)
├── src-tauri/         # Tauri v2 desktop host, capabilities, watcher registry & 50 typed IPC commands
└── src/               # React + TypeScript UI (SourceTree + SmartGit layouts, Virtualized Canvas, Modals)
```

---

## Development

```bash
# 1. Install frontend dependencies
npm install

# 2. Preview UI in browser mode (uses interactive mock fallback)
npm run dev

# 3. Run full native desktop app (Rust + Tauri v2 + System Git)
npm run tauri dev

# 4. Run Rust unit tests
cargo test --workspace

# 5. Build production installers
npm run tauri build
```

---

## Building & Releasing Installers (macOS & Windows)

Pushing a version tag (e.g. `v1.0.0`) triggers [`.github/workflows/release.yml`](.github/workflows/release.yml) to build **macOS Universal (`.dmg`)** and **Windows 64-bit (`-setup.exe` & `.msi`)** in parallel:

```bash
git add .
git commit -m "release: Git Space v1.0.0"
git push origin main
git tag v1.0.0
git push origin v1.0.0
```

### First-Launch Notes (Unsigned Builds)

- **macOS**: After moving `Git Space.app` into `/Applications`, run once in Terminal:
  ```bash
  xattr -cr "/Applications/Git Space.app"
  open "/Applications/Git Space.app"
  ```
- **Windows**: Click **More info → Run anyway** on SmartScreen, and ensure **Git for Windows** is installed.
