# Contributing

## Report a problem

Open an [issue](https://github.com/asimonchyk/monch-font-generator/issues) with your browser, the characters affected and the style settings. Report security problems [privately](SECURITY.md).

## Work on the code

1. Fork and clone the repository.
2. Run `npm start` and open http://localhost:8080.
3. Run `npm test` before opening a pull request (Node 20 or newer, nothing to install).

| Path | Contents |
| --- | --- |
| `index.html` | Interface, random recipes, character browser, downloads |
| `engine.js` | Font parser, outline effects, TrueType writer |
| `webfont.mjs` | Website kit: matching styles, splitting by script, CSS, ZIP |
| `vendor/` | Bundled HarfBuzz subsetter and WOFF2 encoder, copied unchanged from npm |
| `base/` | Base fonts and the character map |
| `test/` | Engine tests |

## Guidelines

- Keep it a static site with no bundler, framework or runtime dependencies.
- Keep `engine.js` free of DOM code so that it runs in a worker and in Node.
- Kept fonts must still open: don't rename or remove recipe fields.
- Only add glyphs from fonts whose licence allows release under the SIL Open Font License, and list the source in `THIRD_PARTY_NOTICES.md`.
- Add a line under **Unreleased** in `CHANGELOG.md` for changes users will notice.

## Release

Set the version in `package.json`, move the **Unreleased** notes to a new version section in `CHANGELOG.md`, and tag the commit `v<version>`.

This project follows a [Code of Conduct](CODE_OF_CONDUCT.md).
