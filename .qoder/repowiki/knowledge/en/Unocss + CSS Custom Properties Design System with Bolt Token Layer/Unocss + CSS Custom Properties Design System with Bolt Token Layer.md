---
kind: frontend_style
name: Unocss + CSS Custom Properties Design System with Bolt Token Layer
category: frontend_style
scope:
    - '**'
source_files:
    - uno.config.ts
    - app/styles/variables.scss
    - app/styles/index.scss
    - app/root.tsx
    - app/types/design-scheme.ts
    - app/styles/components/editor.scss
    - app/styles/z-index.scss
    - app/styles/animations.scss
    - app/styles/diff-view.css
---

## Approach

The CodeArt frontend uses a hybrid styling system built on **Unocss** (a Tailwind-compatible utility engine) layered over a **CSS custom properties token system**. There is no design-system component library; instead, the app ships a flat `app/components/ui/` folder of hand-written React components that compose Unocss utilities and read from a shared set of CSS variables.

Key layers:
1. **Utility layer** — Unocss (`uno.config.ts`) provides layout, spacing, typography, colors, dark-mode, and icon shortcuts.
2. **Token layer** — `app/styles/variables.scss` defines all visual tokens as CSS custom properties under the `--bolt-elements-*` namespace, split into light/dark defaults plus ~20 user-selectable color palettes (`data-color-theme`).
3. **Component layer** — `app/components/ui/*.tsx` are small presentational components that use Unocss classes and reference `var(--bolt-elements-*)` for theme-aware values.
4. **Global overrides** — `app/styles/index.scss` wires fonts, scrollbars, corner radius, compact mode, and animation toggles via `html[data-*]` attributes.

## Key Files

- `uno.config.ts` — Unocss configuration: base color primitives (`white`, `gray`, `accent`, `green`, `orange`, `red`), alpha palette generator, `bolt.elements.*` color aliases mapped to CSS variables, `presetUno` dark-mode rules bound to `[data-theme="light"]` / `[data-theme="dark"]`, `presetIcons` with a custom `bolt` collection auto-discovered from `./icons/*.svg`, safelist for `i-bolt:*` icons, and shortcuts like `bolt-ease-cubic-bezier`, `transition-theme`, `kdb`, `max-w-chat`. A deliberate rule `['b', {}]` disables the default Tailwind `b` shorthand to avoid minified class collisions.
- `app/styles/variables.scss` — The single source of truth for tokens. Defines `--bolt-elements-*` variables for borders, backgrounds (depth 1–4), text roles, code blocks, buttons (primary/secondary/danger), items, actions, artifacts, messages, icons, preview address bar, terminals, CTA, divider, loader, prompt, sidebar, and toast progress. Also defines terminal-specific `--bolt-terminal-*` variables and scrollbar variables. Light theme is the default; dark theme is applied via `:root[data-theme='dark']`. Additional `:root[data-color-theme='...']` selectors override the same variables for named palettes such as `light-solarized`, `light-nord`, `light-monochrome`, `light-pastel-dreams`, `light-easter`, `light-birthday`, `light-halloween-harvest`, `light-sakura-bloom`, `light-mint-breeze`, `light-lemonade`, `light-lavender-fields`, and dark variants `dark-aurora`, `dark-solarized`, `dark-nord`, `dark-dracula`, `dark-monokai`, `dark-tokyo-night`, `dark-birthday`, `dark-holiday-cheer`, `dark-halloween-night`, `dark-halloween-harvest`, `dark-cyberpunk-2077`, `dark-synthwave`, `dark-matrix`, `dark-ocean-depths`, `dark-rose-pine`, `dark-cappuccino-mocha`, `dark-gruvbox`, `dark-one-dark-pro`. The file also declares layout tokens (`--header-height`, `--chat-max-width`, `--workbench-width`, etc.) and maps them to react-toastify progress colors.
- `app/styles/index.scss` — Imports `variables.scss`, `z-index.scss`, `animations.scss`, and per-component SCSS files (`terminal`, `resize-handle`, `code`, `editor`, `toast`). Sets `html`/`body` background to `var(--bolt-elements-bg-depth-1)` and font stack `'Vazirmatn Variable'`. Applies `direction: ltr` to `.cm-editor`, `.xterm`, `.shiki`, `pre`, `code`. Implements runtime UI options via `html[data-*]` selectors: `data-accent-intensity` adjusts `bg-accent-500` via `color-mix`, `data-corner-radius` (`sharp`/`soft`/`round`) sets `--interface-corner-radius` (2px/8px/16px) on all `rounded-*` classes, `data-compact-mode='true'` shrinks padding/gap utilities, `data-animated-transitions='false'` zeroes all transitions/animations. Defines `.modern-scrollbar` with thin scrollbars using `--modern-scrollbar-thumb-background`.
- `app/root.tsx` — Bootstraps theme state before hydration. An inline script reads `localStorage.getItem('bolt_interface_options')` and writes `data-accent-intensity`, `data-corner-radius`, `data-compact-mode`, `data-animated-transitions` onto `<html>`. It also resolves `bolt_theme` from localStorage (defaulting to `dark-dracula` when `prefers-color-scheme: dark` matches, otherwise `light`) and sets `data-theme` and `data-color-theme` on `<html>`. The `Layout` component re-applies these attributes on store changes. Toast container renders success/error icons using `i-ph:*` iconify classes and `text-bolt-elements-icon-success` / `text-bolt-elements-icon-error` color utilities.
- `app/types/design-scheme.ts` — TypeScript surface for the design scheme editor: `DesignScheme` interface with `palette`, `features`, `font`; `defaultDesignScheme` with brand colors; `paletteRoles` describing each role's intended usage; `designFeatures` listing toggleable features (`rounded`, `border`, `gradient`, `shadow`, `frosted-glass`); `designFonts` listing font families.
- `app/styles/components/editor.scss` — Maps CodeMirror CSS variables (`--cm-backgroundColor`, `--cm-textColor`, gutter colors, active line, cursor, matching bracket, selection, panels border) to `--bolt-elements-editor-*` variables with fallbacks to element tokens.
- `app/components/ui/` — Hand-built primitive components (`Button.tsx`, `Card.tsx`, `Dialog.tsx`, `Tabs.tsx`, `Input.tsx`, `Badge.tsx`, `Switch.tsx`, `Slider.tsx`, `Tooltip.tsx`, `Popover.tsx`, `Dropdown.tsx`, `Collapsible.tsx`, `Progress.tsx`, `SearchInput.tsx`, `FilterChip.tsx`, `StatusIndicator.tsx`, `LoadingDots.tsx`, `EmptyState.tsx`, `PanelHeader.tsx`, `PanelHeaderButton.tsx`, `SettingsButton.tsx`, `CloseButton.tsx`, `Breadcrumbs.tsx`, `BranchSelector.tsx`, `CodeBlock.tsx`, `FileIcon.tsx`, `RepositoryStats.tsx`, `ScrollArea.tsx`, `Separator.tsx`, `ThemeSwitch.tsx`, `ColorSchemeDialog.tsx`, `use-toast.ts`, `GlowingEffect.tsx`, `GradientCard.tsx`, `BackgroundRays/`, `DocumentationPanel.tsx`, `SearchResultItem.tsx`). These are the only reusable UI building blocks in the repo.
- `app/styles/z-index.scss`, `app/styles/animations.scss`, `app/styles/diff-view.css` — Supporting global styles.

## Architecture & Conventions

- **Tokens first, utilities second.** Component JSX never contains raw hex colors or arbitrary spacing beyond what Unocss provides. All colors flow through `theme('colors.*')` in `uno.config.ts`, which maps to `var(--bolt-elements-*)` variables defined in `variables.scss`. This means changing a token in one place propagates everywhere.
- **Dark mode via attribute selector.** Unocss `presetUno.dark` is configured so `[data-theme="light"]` and `[data-theme="dark"]` drive the dark-mode variant. Theme switching is driven by setting `data-theme` and `data-color-theme` on `<html>` (see `app/root.tsx`).
- **User palettes via `data-color-theme`.** Beyond light/dark, users can pick from many named palettes. Each palette is a `:root[data-color-theme='...']` block that redefines the same `--bolt-elements-*` variables. Palette definitions live entirely in `variables.scss`.
- **Runtime UI options via `html[data-*]`.** Accent intensity, corner radius, compact mode, and animated transitions are toggled by writing attributes on `<html>`, then matched by CSS selectors in `index.scss`. This keeps option logic out of JS components.
- **Iconography.** Icons come from two sources: the auto-discovered local `./icons/*.svg` files registered as the `bolt` Iconify collection (used as `i-bolt:<name>`), and the `@iconify-json/ph` package (used as `i-ph:*`). Both are consumed through Unocss `presetIcons`.
- **SCSS modules for component-scoped styles.** Components that need more than utilities (e.g., `Markdown.module.scss`, `BaseChat.module.scss`, `CodeBlock.module.scss`) use SCSS modules and reference `var(--bolt-elements-*)` tokens rather than hard-coded colors.
- **No CSS-in-JS or styled-components.** The dependency list shows `framer-motion` for animations but no CSS-in-JS runtime. Styling is purely CSS/SCSS + Unocss.
- **Font.** The Vazirmatn variable font is loaded via `@fontsource-variable/vazirmatn` and used as the primary typeface; monospace fallbacks are declared for code elements.

## Conventions Observed

- Color tokens are always referenced as `var(--bolt-elements-<role>)` in SCSS and as `text-bolt-elements-*` / `bg-bolt-elements-*` / `border-bolt-elements-*` Unocss utilities in JSX.
- Background depth is expressed through `--bolt-elements-bg-depth-{1..4}` and accessed via `bg-bolt-elements-background.depth.{1..4}`.
- Button states follow the `--bolt-elements-button-{primary|secondary|danger}-{background|backgroundHover|text}` naming convention.
- Item states follow `--bolt-elements-item-{contentDefault|contentActive|contentAccent|contentDanger|backgroundDefault|backgroundActive|backgroundAccent|backgroundDanger}`.
- Terminal colors are isolated under `--bolt-terminal-*` and aliased into `--bolt-elements-terminal-*` for xterm integration.
- Dark mode is activated by `data-theme="dark"` on `<html>`; light mode is the default.
- User-selected palettes are activated by `data-color-theme="<name>"` on `<html>`.
- Runtime preferences (`accentIntensity`, `cornerRadius`, `compactMode`, `animatedTransitions`) are stored in `localStorage` under `bolt_interface_options` and applied to `<html>` data attributes.
- Global style entry point is `app/styles/index.scss`, imported once via `app/root.tsx`.
- Unocss safelist explicitly whitelists all `i-bolt:*` icon classes discovered at build time from `./icons/*.svg`.
- The `b` CSS shorthand is intentionally disabled in `uno.config.ts` to prevent conflicts with minified class names.
- Components in `app/components/ui/` are the canonical reusable primitives; feature components under `app/components/chat/`, `app/components/workbench/`, `app/components/@settings/`, etc. compose them rather than duplicating styles.