# Publishing

How a release reaches npm and the Paseo plugin registry ([paseo.sh/plugins](https://paseo.sh/plugins)). Paseo's own guide: [paseo.sh/docs/plugins/publishing](https://paseo.sh/docs/plugins/publishing).

## Once

1. On npm, make sure the scope `@spaceparrots` exists and you may publish to it.
2. Add an npm automation token of that scope as the repository secret `NPM_TOKEN`.
3. Repository settings → Actions → General: allow GitHub Actions to create pull requests (Release Please needs it).
4. After the first release (1.0.0) is out, remove `"release-as": "1.0.0"` from `release-please-config.json`.

## Each release

Versions come from [Release Please](https://github.com/googleapis/release-please) (`.github/workflows/release.yml`), so commit messages on `main` must be [Conventional Commits](https://www.conventionalcommits.org): `fix:` makes a patch, `feat:` a minor and `feat!:` or a `BREAKING CHANGE:` footer a major version. Never edit `version`, `CHANGELOG.md` or `.release-please-manifest.json` by hand.

1. If the plugin now uses a newer Paseo API, raise `requirements.paseo` in `paseo-plugin.json` to the release the Paseo reference names.
2. Push to `main`. Release Please keeps one pull request open with the next version and the changelog.
3. Merge that pull request when you want to release. The workflow tags `vX.Y.Z`, publishes the GitHub release and calls `.github/workflows/publish.yml`, which checks that tag and version match, runs the checks and publishes to npm with provenance. A failed publish can be repeated from the Actions tab (Publish → Run workflow, with the tag).
4. Try the published package on a daemon:

   ```sh
   paseo plugin add npm:@spaceparrots/paseo-activity-journal@X.Y.Z
   paseo plugin ls     # paseo-activity-journal: running, no error
   ```

Once listed, the registry opens update pull requests for new npm releases by itself. Git installs follow `main` or the `--ref` they were given.

## First registry submission

Open the form: <https://github.com/getpaseo/plugins/issues/new?template=submit-plugin.yml>

| Field       | Value                                                                    |
| ----------- | ------------------------------------------------------------------------ |
| Title       | Activity journal                                                         |
| Source      | `@spaceparrots/paseo-activity-journal@1.0.0`                             |
| Categories  | Productivity; also Time tracking or Analytics if the form offers it      |
| Description | See below                                                                |

Description for the issue:

> Keeps a local, append-only JSON Lines journal on the daemon of agent lifecycles, turns, human prompts (first 160 characters, optional), permission requests, workspaces and `/focus` periods, so time spent with agents can be reconstructed later by a time tracker or invoice tool. Adds an Activity screen (activity calendar with hue-coded days, totals, streaks and charts, computed on the daemon), a settings screen (detail level and per-signal switches, journal folder, retention), the `/focus` slash command and a Command Center entry. No network calls. With a retention age set, it deletes expired `YYYY-MM.jsonl` files in the journal folder, and only those. The listing text is in `OVERVIEW.md`, the icon and screenshots in `assets/`.

A bot then opens a review pull request. The reviewer reads the package without running it ([review policy](https://github.com/getpaseo/plugins/blob/main/REVIEW.md)). Answer change requests there, with a new version or image URL if needed. The reviewer assigns the registry slug. If it is not `spaceparrots/paseo-activity-journal`, fix the install line in `README.md`.

## Listing assets

| What            | Where                                                         |
| --------------- | ------------------------------------------------------------- |
| Name            | `paseo-plugin.json` → `name`                                  |
| Short text      | `paseo-plugin.json` → `description` and `package.json` → `description` |
| Listing page    | `OVERVIEW.md` (no install commands: the validator rejects them; plain facts, no marketing) |
| Icon            | `assets/icon.png`, 256 × 256 PNG, drawn by `scripts/make-icon.py` |
| Screenshots     | `paseo-plugin.json` → `media` (required: the plugin has screens) |

The registry requires at least one screenshot of the current interface for plugins with screens. `paseo-plugin.json` → `media` lists four, and `README.md` shows the same files:

| File | Shows | Window, scale |
| --- | --- | --- |
| `assets/screenshot-activity.png` (first, so the card thumbnail) | Activity screen: totals, activity calendar with a selected day, last 30 days | 1440 × 900, 1.5 |
| `assets/screenshot-charts.png` | Activity screen, scrolled to the end: charts, projects, agents, focus, journal folder | 1720 × 900, 1.25 |
| `assets/screenshot-focus.png` | `/focus` in the composer of a workspace | 1200 × 620, 1.5 |
| `assets/screenshot-settings.png` | Settings → Plugins → Activity journal | 1280 × 1260, 1.25 |

They are captures of the Paseo web app with made-up data. Take them again when the interface or the description in `paseo-plugin.json` changes, on a second daemon so that no private data gets in:

1. Fill an empty Paseo home with sample data, in a folder whose path may be public (the Activity screen shows it):

   ```sh
   node scripts/sample-journal.ts /tmp/demo/.paseo/activity-journal /tmp/demo/projects
   ```

2. Write `/tmp/demo/.paseo/config.json`:

   ```json
   {
     "version": 1,
     "daemon": { "listen": "127.0.0.1:6899", "relay": { "enabled": false } },
     "pluginsEnabled": true,
     "features": { "webUi": { "enabled": true } }
   }
   ```

   If the page stays empty, set `features.webUi.distDir` to the `app-dist` folder in the resources of the Paseo desktop app.
3. Start it and install the working copy:

   ```sh
   paseo daemon start --home /tmp/demo/.paseo
   paseo plugin add "$PWD" --home /tmp/demo/.paseo
   ```

4. Open <http://127.0.0.1:6899> in a private window, allow the plugin, choose the dark theme and English, and rename the host (it starts with the name of your machine). Add a sample project for the `/focus` picture.
5. Afterwards run `paseo daemon stop --home /tmp/demo/.paseo` and delete the folder.

Formats: PNG, JPG, WebP, GIF, MP4 or WebM. SVG is not accepted.
