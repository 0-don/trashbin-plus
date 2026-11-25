# trashbin+ (Spicetify extension)

React + zustand + Tailwind v4, bundled by `build.ts` into one file `dist/trashbin-plus.js`. The AI detector training pipeline lives in `ai/` with its own `ai/CLAUDE.md`.

## Release

There is no release step. Spicetify Marketplace reads `manifest.json` and loads `dist/trashbin-plus.js` from GitHub main through jsDelivr (`cdn.jsdelivr.net`, fallback `cdn.jsdelivr.xyz`) on every Spotify start. The browser never caches it, jsDelivr's edge does. So always commit `dist/trashbin-plus.js` with the source and purge after the push.

Bump `version` in `package.json` on every published change. Nothing checks it, but it is the only way to tell which build a user runs (console line and settings modal).

```bash
bun run build                                   # tsc --noEmit + bundle, writes dist/ and ~/.config/spicetify/Extensions/
git add <paths> dist/trashbin-plus.js && git commit -m "..." && git push origin main
curl -s "https://purge.jsdelivr.net/gh/0-don/trashbin-plus@main/dist/trashbin-plus.js"   # expect "status": "finished"
# verify: all hashes must match the local build
sha256sum dist/trashbin-plus.js
for d in net xyz; do curl -s "https://cdn.jsdelivr.$d/gh/0-don/trashbin-plus@main/dist/trashbin-plus.js?time=$(date +%s)" | sha256sum; done
curl -s https://raw.githubusercontent.com/0-don/trashbin-plus/main/dist/trashbin-plus.js | sha256sum
```

## User reports

- Ask users first for the line at the top of Trashbin+ settings (`Trashbin+ X | Spotify Y | Spicetify Z`, click copies it). Ask for the theme name separately, Marketplace themes all report `marketplace`.
- For a bug, ask for the debug report (Settings, Storage, "Save a debug report"). Log new failure points with `logDebug` (`src/lib/debug-log.ts`) so the next report shows them.

## Storage

Persist data in IndexedDB, never in `localStorage`. Spotify gives all extensions together about 2 MB of `localStorage`, and our AI caches once filled it (QuotaExceededError for everyone). Use `storedRecord(key, empty)` in `src/lib/kv-storage.ts`. Only small settings toggles stay in `localStorage`.

## Running a local build in Spotify

- `bun run dev` (the owner usually has it running) rebuilds on every save and reloads Spotify, so every save looks like a crash if you are clicking at that moment.
- Without the watcher, `bun run build && spicetify refresh -e`, then reload the window.
- Confirm the client runs the new build with `fetch("extensions/trashbin-plus.js")` in the page and look for a string from the change.
- After Spotify auto-updates, `spicetify apply` and `refresh` print "Preprocessed Spotify data is outdated" and silently stop copying the extension. Fix with `spicetify restore backup apply`, which restarts Spotify, so ask the owner first.
- If nothing of ours renders and no error shows, check `Spicetify.ReactDOM`. The bundle waits for it, and right after `spicetify refresh -e` it sometimes stays undefined. Another reload fixes it.

## Testing another Spotify version

The owner's client is `spotify-launcher` (Arch), install in `~/.local/share/spotify-launcher/install`, CDP flags in `~/.config/spotify-launcher.conf`. Linux builds come from `https://repository.spotify.com/dists/{stable,testing}/non-free/binary-amd64/Packages`. Windows ships versions Linux never gets.

Order matters, or Spicetify keeps the old backup and refuses to apply ("backup version mismatched").

1. Download the `.deb`, check its SHA256 against the Packages file.
2. Copy the current install (`cp -a install install.bak-<ver>`) and `~/.local/state/spicetify/Backup`. Old versions vanish from Spotify's repo, so the copy is the only way back.
3. `pkill -x spotify` (never `pkill -f` with a pattern matching your own shell), then `spotify-launcher --skip-update --force-update --deb <file>`, then stop Spotify again.
4. On the clean install run `spicetify backup apply`, check `[Backup] version` in `config-xpui.ini` shows the new build, then start Spotify.

Never run `spicetify restore` with a backup from another Spotify version, it writes the old files over the new install. Stopping Spotify also stops the owner's `bun run dev`. Tell them to restart it.

## Debugging through CDP

Spotify DevTools is on `http://127.0.0.1:9225`. Use the target whose url contains `xpui`.

- Run page code with `Runtime.evaluate` and `awaitPromise: true`. Write the expression into a small `.ts` file run with `bun` instead of escaping JS through shell layers.
- Real clicks need `Input.dispatchMouseEvent` (moved, pressed, released). A synthetic `contextmenu` event does not open Spotify's menus. Settings open from the profile menu (`button[data-testid=user-widget-link]`, then `Trashbin+`).
- `CSS.getMatchedStylesForNode` shows which rule wins on an element.
- `Runtime.enable` replays earlier console messages, so a `[spicetifyWrapper] Waiting for required webpack modules` right after attaching is not a fresh reload.
- No clipboard tool is installed. To test copying, wrap `Spicetify.Platform.ClipboardAPI.copy` in the page and record its argument.

## Spotify 1.3.x traps

- Spicetify remapped classes (`main-*`) vanish when its map misses a Spotify build. Pair every such selector with a Spotify attribute (`[role="row"]`, `data-testid`).
- `Spicetify.ContextMenu.Item` calls `shouldAdd` while the menu renders, and its `icon` setter re-renders on every assignment. Never assign `icon` or `name` inside `shouldAdd` unless the value changed, or it loops into React error #301 and kills the library panel (issue #3).
- Never style elements inside `.main-trackCreditsModal-mainSection` globally. Every extension's `Spicetify.PopupModal` renders there.
- `Spicetify.Playbar.Widget` silently drops the widget when its mount class is missing. `keepWidgetMounted` (`src/lib/playbar-utils.ts`) re-appends it to the first of `NOW_PLAYING_TARGETS`. Never match the prefix `now-playing-widget`, the 1.3.8 byline is `now-playing-widget-v2-byline`. To simulate a missing class, count widget elements instead of stripping the class (it also carries the layout, so the screenshot lies).
- Never skip by replaying the context (`playUri(context, ..., { skipTo })`). Shuffle+ swaps the queue and only relabels it, so `Player.data.context` names the previous playlist and replaying restarts it. To test with Shuffle+ without touching the owner's config, evaluate `/opt/spicetify-cli/Extensions/shuffle+.js` in the page.
