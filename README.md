# Offset

A local-first **amateur-radio channel-memory planner**, currently being built for Hack Club CQ.

Offset will let an operator prepare a bounded channel-memory bank: receive frequency, duplex direction or explicit transmit frequency, CTCSS tones, ordinary analog FM modes and labels. It calculates the corresponding transmit frequency and exchanges a deliberately bounded CHIRP-style CSV profile. Local JSON backup and safe import preview will keep the work in the operator's own browser.

## Radio and format boundaries

This is a planning and file-preparation tool, **not** a radio controller, receiver, receiver scanner or authorization service. It cannot establish whether a frequency, power setting, memory name or tone is legal or appropriate in Hong Kong or elsewhere. The operator must check local rules, licence conditions, repeater instructions and the exact radio's capabilities before programming or transmitting.

The profile will use receive-frequency semantics: blank duplex means simplex, `+` means transmit above receive, `-` means transmit below receive, and `split` means an explicit transmit frequency. A digital-squelch/`Cross` implementation is not the same as ordinary CTCSS validation and will be explicitly excluded rather than silently approximated. Radio-specific fields must not be presented as validated by a generic planner.

## Reference context

Field semantics and CTCSS tone values were researched using the public [CHIRP project](https://github.com/kk7ds/chirp), including its `TONES` table. Offset uses its own implementation and user interface; it is not affiliated with CHIRP and does not guarantee compatibility with a particular transmitter or memory image.

## Development

Requires Node.js 22.12 or newer.

```sh
npm ci
npm test
npm run build
```

Public deployment uses GitHub Pages with a repository-subpath-safe relative base and a production service worker. Release verification will include native file downloads/imports, offline reload, the mobile layout and real screenshots. This development paragraph is not a claim that unfinished behavior has already been verified.

Implementation is AI-assisted with real code, test and browser checks. It is not represented as manually typed editor time, decoded radio activity or an on-air transmission.
