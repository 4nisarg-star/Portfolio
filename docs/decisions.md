# Decisions and notes

Running log of design and structure decisions for the portfolio repo.

## Structure

- Single `index.html` with inline CSS and JS. No framework, no build.
- Lenis smooth-scroll vendored under `assets/vendor/` to avoid a CDN dependency.
- Fonts: Syne (headings) from Google Fonts, Satoshi (body) from Fontshare.

## Removed before first commit

- `assets/css/style.css` (unused leftover from an earlier single-page version; nothing referenced it).
- `NOTES.md` (internal working notes, not meant to be public).
- 14 unused skill/tool icons under `assets/icons/` that no page referenced after the Core Expertise rows were finalized.

## Fixed before first commit

- Writing pages (`writing/index.html`, `writing/misinformation.html`) linked to `#work`, which no longer exists. Updated to `#projects`.

## Contact form

- Uses Netlify Forms. A hidden static `<form name="contact" netlify>` sits near the top of `index.html` so Netlify's build-time detector registers it; the visible form submits via `fetch` for a clean UX.
- After deploy: enable Forms on the Netlify site and add an email notification, or submissions only collect in the dashboard.

## To do by hand (see README template section 6)

- Set the GitHub repo description, website field, and topics.
- Upload `docs/social-preview.png` (1280x640) as the repo's social preview image in Settings.

## Screenshots

- `docs/screenshot-home.png`: real capture of the live home page (deep OLED-black gradient), used in the README.
- `docs/social-preview.png`: 1280x640 crop of the same, for the GitHub social preview.
