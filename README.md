# Offset

A local-first **amateur-radio channel-memory planner** for Hack Club CQ.

**Public app:** https://haydencoder.github.io/offset/

Offset prepares a bounded channel-memory bank: receive frequency, duplex direction or explicit transmit frequency, CTCSS tones, ordinary analog modes and operator labels. It calculates the transmit frequency from those plan values and exchanges a deliberately limited CHIRP-style CSV profile. It does not claim to describe, control or scan a live radio.

## What works

- Create, edit, delete and reorder up to 256 channel memories, with search and duplicate-slot checks.
- Enter a receive frequency, simplex/positive/negative duplex or explicit split transmit frequency, and see the calculated result on an offline frequency diagram.
- Use supported CTCSS tone modes and the documented tone table without confusing those values with digital-voice or DTCS support.
- Set optional plan name/bounds and mark entries outside the entered bounds. The app does not turn those bounds into a country or licence recommendation.
- Import and export the bounded receive-frequency CHIRP-style CSV profile. CSV imports mint new internal IDs; preserved useful fields remain attached to the row.
- Preserve bounded additional CSV columns. Unsupported `DTCS` and `Cross` tone modes are rejected rather than silently approximated, and radio-specific fields are not presented as generically validated.
- Back up to strict versioned JSON. Preview before restoring: merge by ID without overwriting current records, restoring each record's original ID, slot, tones, exact frequency values and extra fields.
- Keep records in this browser and reopen the actual generated application shell offline after preparing it once online.

## Radio and format boundaries

This is a planning/file-preparation tool, **not** a transmitter, receiver, rig controller, scanner, licence validator or frequency authorization service. It cannot establish whether a frequency, power setting, memory name or tone is legal or appropriate in Hong Kong or elsewhere. Check local rules, licence conditions, repeater instructions and the exact radio before programming or transmitting.

The supported profile uses receive-frequency semantics: blank duplex means simplex, `+` transmits above receive, `-` transmits below receive, and `split` gives an explicit transmit frequency. `off` represents an explicitly receive-only plan. It does not mean that permission or a radio capability has been verified.

With no CTCSS tone, the export uses CHIRP's ordinary neutral `88.5` placeholder; this is not a claim that the radio should encode that tone. Any unknown auxiliary CSV columns are bounded, preserved strings, not a promise to support every CHIRP dialect. CSV is not the exact restore format; JSON is the format for stable record identity and complete bank restoration.

## Reference context

Field semantics and the CTCSS table were checked against the public [CHIRP project](https://github.com/kk7ds/chirp), including its tone table. Offset uses its own implementation and interface; it is not affiliated with CHIRP and does not promise compatibility with a particular transmitter or complete radio memory image.

## Development and verification

Requires Node.js 22.12 or newer.

```sh
npm ci
npm test
npm run typecheck
npm run build
```

The current 60 unit/component tests cover Hz arithmetic, field and tone validation, exact identifier preservation, bounded CSV import/export, exact JSON preservation, non-destructive merge behavior and the scoped service worker. GitHub Actions runs the same tests/build before publishing the static site.

Production browser verification covered real channel entry with a persisted ID, CSV and JSON file downloads with exact byte counts, deletion and restore with the same original ID/slot/offset, a normal HTTP-cache-cleared offline reload and a subsequent offline navigation. No RF or radio-command capability is claimed by these checks. The reviewed synthetic planning record is clearly identified as a software fixture.

The real screenshot is in `docs/images/001-production-bank.png`. The service worker caches only the matching application path, shell, manifest/icon and generated assets; it does not upload planning data. Hard-reload behavior is not used as a substitute for ordinary offline-navigation testing.

Implementation is AI-assisted with concrete source, test and browser verification. It is not represented as manually typed editor time, reviewed/approved radio behaviour, decoded reception or an on-air transmission. Logged project time is not automatically approved CQ reward time.
