## Site handover

For Kent’s launch, follow [LAUNCH.md](LAUNCH.md). It covers the production Worker, form email, Instagram, the domain switch and rollback.

## Gerstner design (Lexington)

# Gerstner design system

Gerstner is a university theme in the Swiss poster tradition: a strict
12-column grid, huge tight uppercase headlines anchored to the top or bottom
of full-screen sections, tiny uppercase meta text, grayscale photography cut
into squares, and live WebGL shaders as the only colour. New UI you build
here should be indistinguishable from the existing pages.

## Design personality

- Type does the work: one grotesk, set huge, bold and tight.
- Two grounds only: white or dark. Never grey panels, never cards on tints.
- Colour comes only from the shaders, used for accent moments.
- Photography is grayscale and cut into squares (`BrandedImage`).
- Never boring, never "heading, text, three cards". Every section has its
  own composition on the grid, and page headers differ from page to page.
- Quiet, deliberate motion: headline bar wipes and dissolving squares.

## Typography

Use **Switzer** (self-hosted in `public/fonts` at 300, 400, 500 and 700) for headings and body text.
The “Presence Church” logo and the homepage “Presence” headline use **Westmount Black**, served locally by Astro’s `Font` component in `fundations/head/Fonts.astro`.

Always use `Text` (`@/components/fundations/elements/Text.astro`). Variants:
`display4XL`, `display3XL`, `display2XL`, `displayXL`, `displayLG`,
`displayMD`, `displaySM`, `displayXS`, then `textXL`, `textLG`, `textBase`,
`textSM`, `textXS`. Real usage:

- **Display headline (h1, poster words):** `variant="display4XL"` +
  `font-bold tracking-tighter uppercase leading-none trim-caps`, plus
  `data-headline` so it wipes in.
- **Section heading:** `display3XL` or `display2XL` with the same classes.
- **Card and row titles (h3):** `variant="textLG"` +
  `font-light tracking-tight uppercase leading-none`.
- **Meta labels:** `variant="textXS"` + `font-medium uppercase`, often in
  brackets: `(Est. 1962)`, `(Next up)`, `(01)`. Values beside them are
  `textXS uppercase`.
- **Body copy:** `textLG` or `textXL` with `font-light leading-snug`.

`trim-caps` (in `global.css`) trims the line box to the cap height so huge
headings sit exactly on the padding. Use it on every display heading.

## Colour

Tokens live in `src/styles/global.css` under `@theme`: `background`,
`foreground`, `muted`, `muted-foreground`, `primary`,
`primary-foreground`, `secondary`, `secondary-foreground`, `border`,
`ring`. There is no accent token: the shaders are the accent. Never use
Tailwind default palettes or hex values in markup.

- White sections get no background class; the body is already white.
- Dark sections are `bg-primary text-primary-foreground`. Secondary copy on
  them fades to `text-primary-foreground/70` at most.
- A section is never `bg-muted`.
- Buttons: `primary` on white, `muted` on dark. A single button on a dark
  panel is `muted`.
- No dark mode; don't add `dark:` classes.

## Shaders

`Shader.astro` (`fundations/elements/`) draws a marbled field through fluted
glass that swirls away from the pointer. It is the only exception to "no
gradients". Put it first inside a block with `relative isolate`, with
`text-primary-foreground` on the block:

```astro
<div class="relative isolate flex flex-col justify-between p-6 text-primary-foreground">
  <Shader palette="electric" />
  ...
</div>
```

- Palettes (in `palettes.ts`): `ember`, `electric`, `sorbet`, `chrome`,
  `moss`, `dusk`, `citrus`, `rust`, `poster`, `rose`, `glacier`, `sand`.
  All live at `/system/shaders`.
- People carry a `palette` in `src/content/team`; event types map to one in
  `components/events/palette.ts`; faculties cycle through the first four.
- Use shaders for accent moments (page headers, posters, promos, fee
  tiles), not as a default background. Browsers allow about 16 live WebGL
  contexts per page; stay well under.

## Layout and spacing

- Every section is `<section>` wrapping `Wrapper`
  (`fundations/containers/Wrapper.astro`): `variant="standard"` for pages,
  `full` for edge to edge, `prose` for markdown.
- Full-screen sections: the Wrapper carries
  `flex flex-col justify-between gap-* py-8 lg:min-h-svh` with exactly two
  children, a top group and a bottom group. The section only carries the
  background.
- The first section of an inner page uses `lg:min-h-page` (the screen minus
  the navigation) so its headline lands above the fold.
- `py-8` at every size for full-screen sections. A photo running the full
  height drops the padding on desktop (`lg:py-0`).
- 12-column grids (`grid grid-cols-12`) with asymmetric spans: a big
  headline left, a small text column right.
- Spacing flows downward: `mt-*` or `gap-*`, never `mb-*`.
- No arbitrary values (`w-[37px]`, `aspect-[4/3]`); use the scale.

## Components

Reuse these before writing anything new:

- **Button** (`fundations/elements/Button.astro`): `rounded-full`, variants
  `primary` and `muted`, sizes `xxs` to `xl`, `isLink` + `href` for anchors.
- **BrandedImage** (`fundations/elements/BrandedImage.astro`): grayscale photo
  with square cut-outs. `ground="light"` on white, `ground="dark"` on dark;
  `pattern={n}` picks the squares. Hover brings the colour back square by
  square.
- **Cards and rows:** `ProgrammeCard`, `FacultyCard`, `TeamCard`, `EventCard`,
  `EventPoster`, `BlogCard`, `BlogRow` in their folders.
- **Hover dimming on lists:** the list is `group/list`, each item
  `transition-opacity group-has-hover/list:not-hover:opacity-25`.
- **Image and portrait cards:** no focus outline (`outline-none`); show focus
  with `group-focus-visible:underline` on the title instead.
- **Navigation** (`global/Navigation.astro`): mega menus from the `menus`
  array, each a `MegaPanel` with pages, content groups and a shader promo.
  It hides on scroll down and matches the ground beneath it.

## Corners, borders, shadows

- No rounded corners, except buttons.
- No shadows, no gradients (except `Shader`), no blur.
- No divider lines on rows, cards, sections, navigation or footer. The only
  lines allowed are functional, like a form input's underline.

## Motion

All motion lives in `fundations/scripts/Motion.astro` (GSAP, ScrollTrigger,
Lenis). Tag instead of scripting:

- `data-headline` on display headlines: a bar sweeps each line in.
- `data-dissolve` is added by `BrandedImage`: its squares fade out on scroll.

Small text stays still. Reduced motion is handled by the script. Never add
CSS keyframes, per-component GSAP or another animation library.

## Voice and copy

Confident, plain and specific, like a good university prospectus: real
dates, real numbers, no superlatives. "Applications for 2027 are open.",
"Early deadline 15 January 2027". The institution is "Gerstner", in Basel,
founded 1962. People have Spanish, Nordic or Italian names; emails use
`@gerstner.example`. No exclamation marks, no emoji.

## Do / Don't

Do:

- Copy an existing section's structure before inventing a layout, then
  change its composition so it isn't a repeat.
- Anchor huge headlines to the top or bottom of a full-screen section.
- Use bracketed meta labels and index numbers.
- Tag display headlines with `data-headline`.

Don't:

- Don't add rounded corners, shadows, gradients, dividers or grey panels.
- Don't use hex values, Tailwind palettes or arbitrary values.
- Don't use `mb-*`, sentence-case display headlines or additional typefaces.
- Don't put outlines on image or portrait cards.
- Don't inline a heading with raw classes when `Text` has a variant for it.

## Quality check before finishing

1. Grounds are white or `bg-primary`; colour only comes from shaders.
2. Display headings use `Text`, `font-bold tracking-tighter uppercase
   leading-none trim-caps` and `data-headline`.
3. The section reads correctly at `sm`, `md` and `lg`, and fills the screen
   from `lg` up.
4. One `h1` per page, headings in order, contrast at least 4.5:1.
5. No new dependencies, no unused imports, minimal diff.

## In this project (installed through Lexington MCP)

Only sections and what they need are installed, not the theme repo, so
the paths above map like this:

- `@/components/fundations/...` is `@/components/lexington/gerstner/fundations/...`
- the `@theme` tokens and `@utility` rules from `src/styles/` are `src/components/lexington/gerstner/tokens.css`, imported from the host's global CSS
- sections live in `src/components/lexington/gerstner/sections/<group>/`
- pages, layouts and content collections mentioned above are not installed; the host's own pages compose the sections

Follow this skill when editing or extending a section. When a page needs
a new section, ask the Lexington MCP (`search_sections`, `get_sections`)
before building one by hand.


## Lexington sections

# Lexington sections: how to use them

You are talking to the Lexington MCP. It serves finished, human-designed
Astro + Tailwind CSS 4 sections cut from Lexington themes, with the small
components they depend on and the design rules they follow. You do not
design these. You pick, install, fill and fit.

## The rule

The section is right. The host project adapts to it, not the other way
round. Change copy, images, links and data. Do not change spacing, type
scale, radius or layout unless the user asks. If something looks off after
install, the cause is almost always a missing token or font, not the section.

## Access

Catalogue tools (`list_themes`, `search_sections`, this document) and the
free theme need no key. Paid themes need a Lexington MCP licence key sent
as `Authorization: Bearer <key>` on this server. If a paid theme answers
that a key is missing or invalid, tell the user and stop; do not switch to
another theme on your own.

## Flow

1. `list_themes` and pick one theme whose personality fits the brief. One
   theme per page. Mixing themes reads as two websites.
2. `search_sections` with the theme and what you need ("hero", "pricing
   two tiers", "faq"). Read the descriptions, pick one per role.
3. `get_theme_setup` once per project. Write the files it returns and do
   the two setup steps (tokens import, fonts in head).
4. `get_sections` with all your picks in page order. Write every file it
   returns at the path it names. Do not rename or move them.
5. Compose the page by importing the sections and stacking them.
6. Fill: replace demo copy, images, links and data inline in the section
   files. Keep copy length within about 20 percent of the original.
7. `get_skill` once per project and write the two files it returns. From
   then on the theme's rules are in the project and every later edit,
   with or without this server, follows them.
8. Run the check at the bottom before handing back.

## Install layout

Everything lives under `src/components/lexington/`:

```
src/components/lexington/<theme>/sections/<group>/<Name>.astro
src/components/lexington/<theme>/fundations/...
src/components/lexington/<theme>/tokens.css
src/components/lexington/shared/<placeholder>.svg
```

Imports inside the files already point there, namespaced per theme, so
nothing clashes with the host's own `Button`, `Text` or `Wrapper`. The host
needs the `@/` alias pointing at `src/` (add `paths: { "@/*": ["src/*"] }`
to `tsconfig.json` if missing).

## Tokens and fonts

`get_theme_setup` returns `tokens.css`, one `@theme` block with the theme's
fonts, colour scales and keyframes.

- Host has no design tokens yet: add
  `@import "@/components/lexington/<theme>/tokens.css";` to the global CSS
  after `@import "tailwindcss";`. Then put the contents of the returned
  `Fonts.astro` in `<head>`. Done.
- Host already has a palette: do not import the file. Alias the theme's
  scales onto the host's own tokens in the host's `@theme`, by role
  (see `get_design` for what each scale means: action, panel, ink, muted,
  rule). Keep the theme's fonts unless the host has an equivalent.

Check the page background matches the theme's (`get_design` says which).

## Fill

Content is inline in each section file; edit it there.

- Copy: sentence case headlines, similar length to the original.
- Images: sections import grey SVG placeholders from `lexington/shared/`.
  Swap the import for the user's image at a similar aspect ratio.
- Data: pricing tiers, FAQ items, feature cards and portfolio rows are
  arrays or repeated blocks at the top of the file. Add or remove; grids
  reflow. Stay near the designed count (a grid built for 8 looks thin at 3).
- Links: every `href` is `#_` or a demo route. Wire them.
- Icons: small Astro components under `fundations/icons/` taking `size`
  and `class`. To add one, copy an existing file and paste in SVG paths.
  Do not import an icon pack.

## Fit

What may change when a section meets a real project:

- Page width: change it once in the theme's `Wrapper.astro`, not per section.
- Buttons: if the host insists on its own button, swap at the call sites
  keeping size and placement. Button shape is a brand decision for the
  user, not for you.
- Global heading styles fighting `Text`: scope the host's `h1`/`h2` rules
  out for these sections or accept the section's recipe.
- Section order and count: yours to decide with the user. Layout inside a
  section is not.

## Reskin (only when asked)

"The hero from theme A in theme B's look" is allowed. Keep A's layout,
swap A's fundations imports for B's, then map colour classes by role using
the `roles.json` block at the end of both `get_design` outputs: action to
action, panel to panel, ink to ink, muted to muted, rule to rule; radius,
button shape and heading recipe likewise. If A's section is defined by its
skin (a dashed frame, a bleeding mock UI), say so and offer B's own section
instead.

## React (Next, Vite, Remix, Astro with React)

Ask `get_sections` with `format: "tsx"`. Each section comes as one `.tsx`
file: a default-export component with no props, every class expanded, no
fundations, plus the placeholder images for `public/images/lexington/`. The
host still needs Tailwind 4 and the theme's `tokens.css` from
`get_theme_setup` imported in its global CSS.

- Sections with behaviour (tabs, sliders, accordions) are client components:
  `"use client"` at the top and a sibling `<Name>.behaviour.js` (+ `.d.ts`)
  that runs on mount (plain JS, libraries from a CDN). Write all the files;
  leave the behaviour files alone.
- Copy is plain JSX text. Edit it in place; repeated blocks (cards, tiers,
  FAQ items) are unrolled and can be turned into a map over data without
  touching classes.
- Paths assume `src/components/lexington/<theme>/...` with the `@/` alias.
  Move them if the host keeps components elsewhere.

The same components are a shadcn registry. In `components.json`:

```json
"registries": {
  "@lexington": {
    "url": "https://mcp.lexingtonthemes.com/r/{name}.json",
    "headers": { "Authorization": "Bearer ${LEXINGTON_KEY}" }
  }
}
```

then `npx shadcn add @lexington/<theme>-<group>-<name>` (the section id with
`/` as `-`). The theme item `@lexington/<theme>` is pulled in automatically
and writes the tokens into the project's `@theme`.

## Vue, Svelte, plain HTML

Ask `get_sections` with `format: "html"`: the same section as flat HTML,
classes expanded, images included. Keep every class string exactly. Inline
`<script type="module">` blocks are the section's own behaviour; move them
into a mounted hook or keep them as is.

Parts (`kind: "part"`) have no flat export in either format; use the Astro
version.

## Do not

- Do not reintroduce raw Tailwind palette names or hex into the sections.
- Do not add `font-bold`, drop shadows on panels, gradients or `dark:`
  classes to a light-only theme.
- Do not "improve" spacing.
- Do not merge two sections into one. Compose by stacking.
- Do not use `kind: "part"` entries as sections. They are cards that take
  props; put them inside your own grid.

## Check before handing back

1. Every section sits in the same frame width, dividers aligned.
2. Fonts loaded: headings and body render in the theme's fonts, not the
   system font.
3. Colours resolve: the theme's action colour and panel colour are visible.
4. The page reads top to bottom as one product: open, prove, explain,
   price, answer, close.
5. Demo copy is gone. Search for `#_` and the theme's demo product name.
