# Customizing your station

Keep your own changes in the places below. Updates from the project do not touch them, so they merge cleanly. Do not edit `core/` or `platform/`.

## Without code

Admin settings cover the name, logos, tagline, theme colours for light and dark, default light or dark, the Home blocks and their order, and custom links. Extra features are [modules](modules/README.md) you switch on there too.

## Colour

`app/styles/station.tokens.css` holds the accent hue and strength. They set the built-in theme's accent; a colour saved in Admin replaces it. Once other colours are changed in Admin, the accent comes from there too. The ready-made themes and `core/color/theme.ts` hold the same default green as hex.

## Your own styles

Any `.css` file placed directly in `app/custom/` is loaded after the app's styles.

## Your own pages

A file `app/custom/pages/about-us.tsx` becomes the page `/p/about-us`, inside the public frame, under a bar with its title:

```tsx
export const title = "About us";

export default function AboutUs() {
  return <p>We play local music.</p>;
}
```

The file name may use lower case letters, numbers and hyphens. The page is not added to the menu: link to it with its full address (such as `https://your-station.example/p/about-us`) from the Home custom links or from your own site.

Your code may import from `core/`, `app/shared/`, `app/entities/` and `app/custom/`. `npm run lint` refuses other imports. Run `npm run typecheck`, `npm run lint` and `npm test` before you deploy.
