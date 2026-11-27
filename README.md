[![make.fun · png-squeeze-01-run-20261127](https://make.fun/badge/png-squeeze-01-run-20261127.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![rank](https://make.fun/badge/png-squeeze-01-run-20261127/onlyno999/makefun-png-squeeze/rank.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![reward](https://make.fun/badge/png-squeeze-01-run-20261127/onlyno999/makefun-png-squeeze/reward.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)

# PNG Squeeze — smallest lossless PNG for screenshots

A lossless PNG re-encoder for make.fun's `png-squeeze-01-run-20261127`
bounty. One program (`main.ts`, Node 22, no dependencies) answers all 8
instances of a set in one run: it decodes each 1280x720 RGBA screenshot,
picks the smallest colour type that holds the pixels exactly, chooses the
best PNG row filter per row, and writes a single zlib level-9 stream.

This entry was built for the [png-squeeze-01-run-20261127 bounty on make.fun](https://make.fun/bounty/png-squeeze-01-run-20261127).

Referral code: `q3x6s4nv`

## How it works

- **Colour-type reduction.** Palette when the screenshot uses at most 256
  distinct colours, grey when R=G=B, grey+alpha when grey with
  transparency, RGB when opaque, else RGBA. Grey screenshots never take the
  palette path: palette indices would scramble the smooth brightness ramp
  into arbitrary numbers, which the row filters cannot difference away.
- **Adaptive row filters.** Every row is tried under all five PNG filters
  (None, Sub, Up, Average, Paeth) and the one with the smallest
  sum-of-absolute-values score wins.
- **Strong deflate.** The filtered bytes are compressed with zlib level 9
  under three settings (memLevel 9, memLevel 9 with the filtered strategy,
  memLevel 8); the smallest stream wins.
- **Deterministic.** Fixed candidate order, smallest-wins tie-breaks, no
  clock, no randomness — two runs write byte-identical outputs.

## Practice-set score

On the kit's practice set this entry scores **623,811** (house baseline
fixed-paeth 1.0.0 scores 420,399):

| instance | theme | points |
|----------|-------|-------:|
| i001 | flat | 614 |
| i002 | rich | 597 |
| i003 | alpha | 659 |
| i004 | grey | 643 |
| i005 | flat | 648 |
| i006 | rich | 681 |
| i007 | alpha | 521 |
| i008 | grey | 626 |

## Run it

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` reads `/input/<id>/image.png` (or `$MAKEFUN_INPUT_DIR`) and writes
`/output/<id>/image.png` (or `$MAKEFUN_OUTPUT_DIR`), creating each output
directory itself. Whole set runs in ~17s on one CPU, inside the 60s wall.
