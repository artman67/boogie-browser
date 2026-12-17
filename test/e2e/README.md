# End-to-end tests (the real app)

These drive the **built Electron app with the real core** on copies of test libraries, the way
you'd use it: clicks, keys, drags, dialogs. Every test that edits something checks the library
files on disk afterwards (`metadata.json`, `mtime.json`, the root file).

Most files use a copy of a small committed library in `test/fixtures/libraries/`. `browse` and
`formats` need a large private library (5.4k items, not in the repo) and skip with a note when it
is missing. Needs `Xvfb`, `xclip`, `magick`, `vips` and `ffmpeg`.

## Run

```sh
npm run e2e                  # build, then every file (about 5 minutes)
npm run e2e -- viewer search # only files whose name contains a word
npm run e2e -- --no-build    # reuse the last build
```

`run.mjs` builds into `.tmp/electron-qa/out`, starts its own Xvfb display, removes
`WAYLAND_DISPLAY`, and runs `node --test` on `test/e2e/*.e2e.mjs` one file at a time. Nothing
reaches the desktop or the real clipboard: the launch helper refuses to start Electron unless
`DISPLAY` is that Xvfb and `WAYLAND_DISPLAY` is unset, and `xclip` runs against the same display.

Everything the app writes lands in `.tmp/electron-qa/` (or in `E2E_WORK`, an absolute path under
`.tmp/`, so two runs can go at once):

- `libs/` fresh reflinked copies of the sample fixture (one per test file) and one shared
  read-only copy of the large private library (`big.library`) when it is there
- `home/<file>/` the `BOOGIE_HOME` of each test file (config, index, journal)
- `fixtures/` small images, a GIF, two videos and a folder tree made with `magick` / `ffmpeg`
- `shots/<file>-FAIL-<test>.png` a screenshot of the window whenever a test fails

## Files

Each `*.e2e.mjs` file starts with a comment saying what it covers.

`lib/harness.mjs` launches the app (`launch({ name, open, readOnly, settings, env })`) and has
the disk helpers; `lib/ui.mjs` has the DOM helpers, the synthesized drops (real file paths, via a
hidden file input) and the stubs for the native drag, the file dialogs and the shell.
