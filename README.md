![Zendex](assets/zendex-logo.svg)

# Zendex

![Version](https://img.shields.io/badge/version-0.1.1-6366f1)
![Platform](https://img.shields.io/badge/platform-Windows-090b0f)
![Tauri](https://img.shields.io/badge/Tauri-2-24c8db?logo=tauri&logoColor=white)
![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=black)
![License](https://img.shields.io/badge/license-MIT-green)

**Zendex — a calm index for all your AI skills.**

A proper desktop app for managing your AI skill repositories: clone Git repositories into a
central library, install complete skill packages into any project, and update the whole library
safely — from one place.

> **Skills only.** No MCP servers, plugins, commands, dependencies, or integrations are
> installed — just complete skill folders, copied exactly as authored.

## Features

- **Add Repository** — paste a clone URL and the repo is cloned into a numbered folder
  (`01-RepoName`, `02-…`) in your library. Existing folders are never overwritten, and the
  destination is previewed live as you type.
- **Install Skills** — browse every detected skill package, expand packages to pick individual
  skills, then install into a project folder. Skills are **copied** (never linked) into your
  choice of `<project>\.opencode\skills`, `.claude\skills`, or `.agents\skills`. Each install
  records where the copy came from and its library commit: the confirm dialog labels skills as
  “Same as library”, “Newer in library”, or “You edited this copy” — edited copies are left
  unchecked by default so a reinstall never silently overwrites your edits.
- **App updates** — Zendex checks GitHub Releases on launch and shows a banner when a newer
  version is available (download manually from the release page; no silent auto-install).
  - Duplicate skill names across selected packages are detected and block the install.
  - Existing skills are listed before installing — choose per skill whether to replace.
  - Replaced skills are backed up to `.opencode\skill-installer-backups\<timestamp>` first.
  - Installs are staged and verified (must contain `SKILL.md`) before anything moves into place,
    with automatic rollback if a move fails.
  - Graphify's `skill-opencode.md` is converted to `SKILL.md` automatically.
  - Recent project folders are remembered for one-click reuse.
- **Update Repositories** — fetch and fast-forward every repo in the library (`fetch --prune` +
  `merge --ff-only`). Repositories with local changes, a detached HEAD, no upstream, or diverged
  branches are **skipped and reported — never force-reset**. Single-repo updates are also
  available per row, with branch and dirty-state shown at a glance.
- **Install History** — every install attempt (installed / skipped / failed) is recorded in a
  local SQLite database.
- **Live log console** — git output streams in real time with per-operation progress.
- **Settings** — move the library folder anytime (takes effect instantly), clear recents/history.
- **System tray** — Zendex lives in the tray with quick Open/Quit actions.

## How discovery works

The library is scanned recursively for Git repositories. A repository becomes an installable
**package** when skill folders containing `SKILL.md` are found in (first match wins):

1. `.opencode\skills`
2. `.agents\skills`
3. `.claude\skills`
4. `skills`

Repositories without a discoverable package are still listed under Update Repositories.

By default the library lives at **`Documents\Zendex`** — visible, writable, and it survives app
reinstalls. You can change it in Settings.

## Tech stack

| Layer    | Technology                                                              |
| -------- | ----------------------------------------------------------------------- |
| Desktop  | Tauri 2 (Rust backend, WebView2)                                        |
| Frontend | React 19 · Vite 6 · Tailwind CSS 4 · Framer Motion · Lucide icons       |
| Storage  | SQLite via rusqlite (bundled) — settings, recents, install history      |
| Runtime  | Git for Windows (invoked directly, no shell)                            |
| Installer| NSIS (`Zendex_0.1.1_x64-setup.exe`)                                     |

Backend work (clone / install / update) runs asynchronously with streamed log and progress
events, so the UI stays smooth even during large clones.

## Prerequisites

- **Windows 10/11** with the [WebView2 runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) (preinstalled on most Windows 11 machines)
- [Git for Windows](https://git-scm.com/download/win) on your `PATH`
- For development: [Node.js](https://nodejs.org/) 20+, [Rust](https://www.rust-lang.org/tools/install) (stable), and the Microsoft C++ Build Tools ("Desktop development with C++") for the MSVC linker

## Download (prebuilt package)

The release package is a single **`Zendex.zip`**. Extract it and you get one tidy folder:

```
Zendex/
├── setup.exe        ← run this to install Zendex
├── README.md
├── LICENSE
├── src/             ← React frontend source
├── src-tauri/       ← Rust backend source (incl. icons/)
├── assets/          ← Original Zendex logo
├── public/          ← app icon used in-app
├── dist/            ← built frontend
└── …                ← configs, lockfiles, CI workflow
```

Run `setup.exe` in the extracted `Zendex\` folder to install the app. The source stays included
so anyone can rebuild or contribute.

## Quick start (development)

```powershell
git clone https://github.com/<your-username>/zendex.git
cd zendex
npm install
npm run tauri dev
```

## Build the installer

```powershell
npm run tauri build
```

Outputs:

- App executable: `src-tauri\target\release\zendex.exe`
- NSIS installer: `src-tauri\target\release\bundle\nsis\Zendex_0.1.1_x64-setup.exe`

## Project structure

```
.
├── .github/workflows/     # CI: build + bundle on every push
├── assets/                # Original Zendex logo (icon source of truth)
├── public/                # Static assets (app icon)
├── src/                   # React frontend
│   ├── components/        # UI primitives (buttons, modals, log console…)
│   ├── lib/               # Typed Tauri API layer + types
│   ├── pages/             # Add Repository · Install · Update · History · Settings
│   ├── App.tsx            # Sidebar shell, routing, log/progress wiring
│   ├── main.tsx
│   └── index.css          # Tailwind 4 theme
├── src-tauri/             # Rust backend
│   ├── capabilities/      # Tauri permissions
│   ├── icons/
│   └── src/
│       ├── lib.rs         # Commands, app setup, system tray
│       ├── scanner.rs     # Repository & skill-package discovery
│       ├── installer.rs   # Staged installs, backups, rollback
│       ├── updater.rs     # Fast-forward-only updates
│       ├── git.rs         # Async git runner with streamed output
│       └── db.rs          # SQLite: settings, recents, history
├── index.html
├── package.json
└── vite.config.ts
```

## Data storage

| What                              | Where                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------ |
| Skill library (cloned repos)      | `Documents\Zendex` (configurable in Settings)                                  |
| Settings, recents, install history| `%APPDATA%\dev.zendex.skillmanager\zendex.db`                                  |
| Skill backups (per project)       | `<project>\.opencode\skill-installer-backups\<timestamp>\<package>\<skill>`    |

## Safety guarantees

- Existing clone destinations are never overwritten.
- Updates never use `--force`, hard resets, or rebases — fast-forward only, everything else is skipped.
- Installs are staged, verified, and rolled back on failure; replacements are always backed up first.
- Git runs without a terminal prompt (`GIT_TERMINAL_PROMPT=0`), so the GUI can never hang waiting for credentials.

## Origin

Zendex is the desktop rewrite of an earlier PowerShell + WinForms app (originally the *AI
Central Skill Manager*). The discovery rules, numbered clone folders, backup layout, and
safe-update semantics were carried over unchanged; the PowerShell implementation was retired
once the desktop app was verified.

## Contributing

Issues and pull requests are welcome. For development, run `npm install`, then
`npm run tauri dev`. Please keep the safety guarantees above intact — especially
fast-forward-only updates and backup-before-replace installs.

## License

[MIT](LICENSE) © 2026 Mayank Bajaj (Diet-Coke-Viber)
