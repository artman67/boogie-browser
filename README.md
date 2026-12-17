# Boogie Browser

A Linux desktop app for browsing and organizing a library of pictures, videos and other reference
files. It opens Eagle-compatible libraries (version 4 `.library` folders) and edits them in
place, so a library stays usable by Eagle.

Built with Electron, Svelte 5 and TypeScript, with a SQLite index so large libraries stay fast
(tested with 85,000 items).

This is an independent project. It is not made by or affiliated with the makers of Eagle.

![A folder of paintings in the grid, with one selected and its details in the inspector](docs/screenshots/browse.jpg)

| Full-screen viewer                         | Search by color                                       |
| ------------------------------------------ | ----------------------------------------------------- |
| ![The viewer](docs/screenshots/viewer.jpg) | ![Search by color](docs/screenshots/color-search.jpg) |

## What it does

- Browse in justified, masonry, grid or list layouts, with a full-screen viewer and an inspector
  for tags, ratings, notes, links and folders.
- Search by keyword, tag, color, date, size and type. Smart folders and saved filters are stored
  in the library itself.
- Picture search: type what a picture shows and find it. Turn it on in Settings (a one-time 690 MB
  download). It runs on your computer.
- Folders, tags, tag groups, starred tags, trash, and import from files and the clipboard.
- A duplicate finder (exact and visually similar), and a triage mode for sorting new items quickly.
- Version groups: copies of one artwork (other sizes, crops, other photos) linked across folders,
  with the one you prefer marked best. Boogie finds likely versions for you to confirm; nothing is
  trashed. They are kept in `boogie-versions.json` inside the library, a file Eagle ignores.
- Every change goes into a history kept outside the library for 90 days, and most changes can be
  undone from there.
- Optional sharing for a library that other people edit too (see below).
- A local web API on ports 41595 and 41593, so Eagle's browser extension can save to the library,
  and other tools written for its API can add, list and read items.
- An MCP server for AI agents (port 41597, bearer token). Renames, moves, deletes and other
  changes to what is already there, and anything touching many items, come back as a dry run
  first and are applied with a second call.

## Sharing a library

A library in a synced folder (Dropbox, Nextcloud, Syncthing and the like) can be edited by other
people at the same time. Sharing is off by default. To switch it on, open Libraries, turn on
"Shared library" under that library, and if you like, type who you share it with. Then Boogie:

- names that person in History when their changes arrive,
- finds the conflicted copies the sync service leaves when two people change the same file, and
  merges them, asking you about anything it can't decide,
- shows the sync status where it can (for now only Dropbox, when Dropbox's command-line tool
  `dropbox-cli` is installed).

If the other person uses Eagle, also tick "They use Eagle". That adds checks so their app doesn't
write an older copy over your edits, and if it may have, History lets you put your change back
or keep theirs. Boogie can't tell another computer running Boogie from one running Eagle, so tick
it only when the other person really uses Eagle, and leave it off when everyone uses Boogie.

## Safety

Libraries open for editing, and most changes can be undone from History. To keep one untouched,
tick "Read-only" in its menu under Libraries; AI agents and the web API can't change that. Boogie
also opens a library read-only by itself when it can't safely write to it, for example when the
system won't let it write to the folder; a banner says why. Keep a backup of any library you care
about before letting a new program edit it.

## Requirements

- Linux (developed and tested on Wayland with Hyprland; see `docs/hyprland.md` to keep the
  reference window on top)
- Node.js 24 or newer
- libvips tools (`vips`, `vipsheader`, `vipsthumbnail`): picture thumbnails, sizes, colors and
  duplicate search
- `ffmpeg` and `ffprobe`: video and audio thumbnails, video sizes and durations
- ImageMagick 7 (`magick`): font previews
- Optional: `pdfinfo` (poppler) for exact PDF page sizes, and `dropbox-cli` for the sync status of
  shared libraries in a Dropbox folder

Boogie checks for these at startup and says which are missing and what that turns off.

## Getting started

```sh
npm ci
npm run dev           # run the app from source
npm run app:dist      # build an unpacked app into dist/linux-unpacked
npm run app:install   # build, then install it for your user (~/.local/opt/boogie-browser,
                      # a launcher entry and the `boogie` command)
```

`npm run dev` keeps its own profile in `.tmp/dev-app` and only edits libraries under `.tmp`
(others open read-only). Set `BOOGIE_WRITABLE_ROOTS` to other folders (colon-separated), or to
nothing, to lift that.

`npm run dev:web` runs the interface in a browser against a copy of a test library, which is
handy for UI work.

## Connecting an agent

```sh
claude mcp add --transport http boogie http://127.0.0.1:41597/mcp \
  --header "Authorization: Bearer $(cat ~/.config/boogie-browser/api-token)"
```

Agents name the library on every call and work on it directly, whether or not the app window
shows it, so switching libraries in the window never redirects an agent's work. Agents can't
change what the window shows.

The app doesn't have to be open. `npm run app:install` also installs a `boogie` command
(`~/.local/bin/boogie`) that calls the same tools from a shell:

```sh
boogie                                   # rules for agents and the tool list
boogie help search_items                 # one tool's arguments
boogie search_items library=Sketches query=sketch limit=5
boogie add_tags library=Sketches item_ids='["ID1","ID2"]' tags=figure --as my-agent
```

If Boogie isn't running, `boogie` starts it headless (`boogie-browser --headless`): no window and
only the MCP server, so it never takes the web API's ports. Opening the app normally while it
runs shows the window in that same process. A headless app with no window quits after 30 minutes
without agent calls (unless a job is running). Turning the MCP server off in Settings also stops
`boogie`.

## Tests

```sh
npm run typecheck
npm test        # unit tests
npm run e2e     # end-to-end: builds the app and drives it on a private Xvfb display
```

The tests use the small libraries in `test/fixtures/libraries` (rebuilt by
`node test/fixtures/build.mjs`). The end-to-end suite also needs `Xvfb` and `xclip`; see
`test/e2e/README.md`. Tests that need a system tool you don't have (see Requirements), or a large
private sample library that is not in the repo, skip with a note saying so.

The typecheck and unit tests also run on GitHub for every pull request
(`.github/workflows/ci.yml`). Its Ubuntu machine has no ImageMagick 7, so the tests that need
`magick` skip there.

## Code layout

- `src/core`: plain Node, no Electron. Reading and writing library files (`eagle`), the SQLite
  index and queries (`index`), undo history (`journal`), change watching and conflicted copies
  (`sync`, `merge`), picture search (`looks`), import, media tools, duplicate finding, the web API
  (`http`) and the MCP server (`mcp`). `service` ties them together into one open library.
- `src/app`: the Electron main process.
- `src/renderer`: the Svelte interface.
- `src/shared`: types and the API shared by both sides.

## License

MIT. See [LICENSE](LICENSE).
