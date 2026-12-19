# Changelog

All notable changes to Zendex are documented here. When a GitHub Release is
published, its notes are copied from the matching section below.

## [Unreleased]

## [0.1.1] - 2026-12-19

### Added

- **Choose where skills are installed** — OpenCode (`.opencode\skills`),
  Claude (`.claude\skills`), or Agents (`.agents\skills`) can now be picked
  on the Install tab. Skills are still copied, never linked.
- **Know where every installed copy came from** — each install records its
  library source folder and commit. History shows “Came from … · commit”
  with an *Open installed folder* button.
- **See each skill’s status before installing** — existing skills are
  labelled *Same as library*, *Newer in library*, or *You edited this copy*.
- **Your edits are protected** — locally edited copies start unchecked in
  the confirm dialog, so reinstalling cannot quietly overwrite them.
- **Update checks for Zendex itself** — on launch, Zendex checks GitHub
  Releases and shows a banner when a newer version is available.

### Notes

- Skills installed before this update have no recorded baseline, so
  edit-detection begins after their first reinstall under this version.
- Safety behaviour is unchanged: library updates remain fast-forward only,
  and replaced skills are backed up before installation.
