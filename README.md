# Portfolio

Personal portfolio site for Nisarg Brahmbhatt. A single static page with a dark, editorial UI that links to live project demos and case studies across applied AI, business operations, litigation operations, and data analytics.

**Live demo:** https://nisargbportfolio.netlify.app

![Portfolio home](assets/img/thumb-resume.png)

> Replace the screenshot above with a real capture of the live home page (`docs/screenshot-home.png`) once deployed. See [Decisions](#decisions-i-made) for why the thumbnail is used as a placeholder.

## Key metrics

- **6** projects, each with its own detail page and, where relevant, a live or simulated demo
- **3** interactive demos bundled in the repo (resume tailoring, litigation-ops scoring engine, live transit tracker)
- **1** self-contained HTML entry point, no build step and no framework
- **Syne + Satoshi** type system, cyan and violet accent, consistent across every page
- Mobile first, verified with no horizontal overflow at 390 px

## Features

- Split-flap name animation on load (Solari-board style), with reduced-motion fallback
- Smooth scrolling (Lenis), animated glow background, grain-free gradient
- Grey-until-hover treatment on the headshot, project tiles, and skill logos
- Projects grid where each tile opens a full case-study page
- Core-expertise rows with real tool and language logos
- Contact section with a working form (Netlify Forms) plus email fallback
- Accessible: visible focus states, reduced-motion support, high-contrast text

## Architecture

```
index.html            single-page portfolio (inline CSS + JS, no build)
assets/
  img/                headshot, project thumbnails, diagrams
  icons/              skill and tool logos (SVG)
  vendor/             Lenis smooth-scroll (vendored, no CDN dependency)
  resume.pdf          current resume
  writing/            long-form PDF(s)
projects/             one detail page per project
demos/                self-contained interactive demos
  resume-builder/     browser resume-tailoring app (user supplies their own API key)
  litops.html         litigation-ops pace-scoring demo
  cta.html            transit-tracker demo
writing/              writing index and article pages
docs/                 notes, decisions, screenshots
```

The site is plain HTML, CSS, and JavaScript. Fonts load from Google Fonts (Syne) and Fontshare (Satoshi). No bundler, no server, no API keys live in this repo.

## <a id="decisions-i-made"></a>Decisions I made

- **Single self-contained `index.html` over a framework.** The site is content, not an app. Keeping everything in one file with inline CSS and JS means zero build, instant load, and a repo a recruiter can read top to bottom. A framework would add tooling with no payoff here.
- **Vendored Lenis instead of a CDN script.** The smooth-scroll library is committed under `assets/vendor/` so the site has no runtime third-party dependency and keeps working if a CDN changes or goes down.
- **Grey-until-hover on media.** Thumbnails, the headshot, and skill logos render desaturated and dim until hover. It keeps the page calm and makes the color feel intentional when it appears, rather than a wall of logos competing for attention.
- **Demos ship in the repo, not just screenshots.** The resume builder, litigation-ops engine, and transit tracker are real, runnable pages. The resume builder takes the visitor's own API key in the browser and never stores or transmits it elsewhere, so there is no secret to manage.
- **Netlify Forms with a hidden detection form.** The contact form submits via JavaScript for a clean UX, and a hidden static copy is included so Netlify's build-time form detection registers it. If submission fails, the UI falls back to a direct email link.
- **No `.env.example`.** Unlike the template default, this site has no server and no build-time secrets, so a sample env file would imply configuration that does not exist.

## Run locally

No build step. Serve the folder with any static server:

```
python3 -m http.server 8000
# then open http://localhost:8000
```

Opening `index.html` directly from the file system also works, except the contact form (Netlify Forms needs the deployed site).

## Tests and deploy

There is no test suite for the static site itself. The bundled resume-builder demo has its own tests under `demos/resume-builder/`; see that folder's README.

Deploy is a static publish of the repo root to Netlify. The contact form requires Netlify Forms to be enabled on the site, and an email notification configured, before submissions reach an inbox.

## License

[MIT](LICENSE) © 2026 Nisarg Brahmbhatt
