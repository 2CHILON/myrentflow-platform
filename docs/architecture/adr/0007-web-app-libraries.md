# ADR-0007: Web app libraries (React Router, TanStack Query)

- **Status:** Accepted
- **Date:** 2026-12-19

## Context

The web app is built with React, TypeScript, Vite and Tailwind CSS, as decided at the start. React itself has no pages and no way to load data, so we need an answer for both.

## Decision

- **React Router** for pages and links, used as a plain library in the browser.
- **TanStack Query** for data from the API: it caches answers, shows loading and error states, and loads again when something changed.
- **lucide-react** for icons.
- **Vitest with Testing Library** for tests, which press buttons and read text the way a person does.

No component library and no form library: the app needs few components, and browsers validate simple forms themselves.

## Consequences

- No separate store such as Redux: almost everything on screen comes from the API, and TanStack Query already keeps that.
- The cache must be emptied when someone signs out, and kept apart per workspace. `src/session/` does both in one place.
- Our own components must be kept accessible by us: labels, keyboard focus and contrast.
