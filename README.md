# Monch Font Generator

**[Open the live app](https://asimonchyk.github.io/monch-font-generator/)**

Press one button and get a typeface that didn't exist a second ago. The generator redraws the outlines of open fonts with a random recipe, shows the result as a type specimen, and saves it as installable TrueType files.

![A generated font on the specimen page](docs/screenshot.png)

It runs entirely in the browser as a static page, with no build step and no server code.

## Demo

[![Generating twenty random fonts, then downloading the last one as a TTF](docs/demo.gif)](docs/demo.mp4)

[Watch the 20-second video in full quality](docs/demo.mp4) (MP4, no sound).

## What it does

- **Covers 149,737 characters**, every visible one in Unicode 15.1: Latin, Cyrillic, Arabic, Indic scripts, Chinese, Japanese, Korean, emoji, hieroglyphs, SignWriting and more, all in the same style.
- **Fourteen controls**: weight, width, slant, contrast, x-height, corners, fill (solid, outline, pixels, stripes, sliced) and others. Lock the ones you like and the button changes only the rest.
- **Website kit**: one ZIP with Regular, Bold, Italic and Bold Italic in WOFF2, plus ready-made CSS.
- **Try your own text**, or browse all characters by Unicode block.
- **History and kept fonts**, stored in your browser.

## Run it

You need the page served over HTTP; opening `index.html` from disk won't work. With Node 20 or newer:

```sh
git clone https://github.com/asimonchyk/monch-font-generator.git
cd monch-font-generator
npm start
```

Then open http://localhost:8080. `python3 -m http.server 8080` works too. The clone includes about 88 MB of base fonts.

## Install a generated font

A font file can hold at most 65,535 glyphs, so each family comes in seven parts. **World** is enough for most languages; add the others if you need them.

| Part | Contents |
| --- | --- |
| World | Latin, Cyrillic, Greek, Arabic, Hebrew, Indic, Southeast Asian, African, symbols, emoji |
| East Asia | Chinese, Japanese, Korean |
| Historic | Hieroglyphs, cuneiform, Tangut and other ancient or rare scripts |
| SignWriting | Sutton SignWriting |
| Rare Han 1, 2, 3 | Rare Chinese characters |

Press **Get TTF** next to a part, then open the saved file to install it.

## Use a font on a website

Choose the scripts you need and press **Download website kit**. The ZIP contains:

- `fonts/`: Regular, Bold, Italic and Bold Italic in WOFF2, split by script. Browsers download only the files a page uses.
- A CSS file with every `@font-face` rule, and a resized system font that limits layout shift while the font loads.
- `demo.html`, which shows all four styles and the code to add to your site.
- `LICENSE.txt`, to keep next to the fonts.

The style on screen keeps its look and becomes the matching one of the four. A heavy slanted design, for example, becomes the Bold Italic, and the other three are drawn to match. Italics are slanted letters, not separate cursive shapes. Chinese, Japanese and Korean are not in the kit.

## How it works

[engine.js](engine.js) parses a base font, moves and restyles every outline point, and writes a new TrueType file with matching metrics, kerning and mark positions. It runs in Web Workers and has no dependencies. [webfont.mjs](webfont.mjs) builds the website kit with two bundled tools in `vendor/`: HarfBuzz to split fonts and woff2-encoder to compress them. [index.html](index.html) holds the interface and the recipes. `base/` holds the packs, small `p-*.ttf` files for the instant preview, and `map.json`, which says which pack has each character.

## Privacy

Fonts are generated on your device and nothing you type is uploaded. The page does load its interface typeface from Google Fonts. See [PRIVACY.md](PRIVACY.md).

## License

The code is under the [MIT License](LICENSE). The base fonts and every generated font are under the SIL Open Font License 1.1: you can use them for free, commercially too, but not sell the font files on their own. Sources and the full text are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Bug reports and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).
