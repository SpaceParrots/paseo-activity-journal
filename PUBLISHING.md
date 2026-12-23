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
| Listing page    | `OVERVIEW.md` (no install commands: the validator rejects them) |
| Icon            | `assets/icon.png`, 256 × 256 PNG, drawn by `scripts/make-icon.py` |
| Screenshots     | `paseo-plugin.json` → `media` (required: the plugin has screens) |

The registry requires at least one screenshot of the current interface for plugins with screens. `paseo-plugin.json` → `media` lists two **placeholders**, so the listing has images from the first submission:

| File | Shows |
| --- | --- |
| `assets/screenshot-activity.png` (2000 × 1550, first, so the card thumbnail) | Activity screen: tiles, activity calendar, last 30 days, time of day, projects |
| `assets/screenshot-settings.png` (2000 × 1563) | Settings → Plugins → Activity journal |

They are rendered from a static mock with made-up data (`scripts/screenshots/mock.html`) by `scripts/screenshots.sh` (needs Chrome or Chromium; pass its path as the first argument). The mock copies the look of the Paseo desktop app in its dark theme (colours sampled from real captures) and the plugin's layout and colour logic, but it is not a capture of the app: replace the files with real screenshots as soon as you can, keeping the names so `media` stays valid. For a real capture, set the app to English (Settings → Language), use sample projects without private names, and hide host names you do not want to publish.

Formats: PNG, JPG, WebP, GIF, MP4 or WebM. The first image is the card thumbnail.
