import type { ProjectDomain } from './domain-starter-library';

/**
 * Domain blueprints — the expert knowledge CodeArt used to smuggle into the
 * workspace as *fake seeded data*.
 *
 * Shipping an invented product catalog or a made-up customer table was the
 * single biggest cause of identical-looking output: every project started from
 * the same 24 pre-written files, and the model then kept that fabricated data
 * instead of designing the real thing. The blueprint keeps the domain expertise
 * and throws the fiction away: it is prompt content, injected through the
 * locked design direction block, so every engine (API, Web Codex, Desktop
 * Codex) shapes the same skeleton from the user's actual request.
 */
export interface DomainBlueprint {
  /** One-sentence structural mandate; also the first line of the rendered block. */
  structure: string;

  /** Entities, relationships and rules a domain expert would expect to exist. */
  model: string[];

  /** Interactions that must genuinely work, not decorative UI. */
  behaviors: string[];

  /** States, accessibility and responsive obligations. */
  states: string[];

  /** Choices that make this kind of product look generic or fake. */
  avoid: string[];
}

export const DOMAIN_BLUEPRINTS: Record<ProjectDomain, DomainBlueprint> = {
  saas_dashboard: {
    structure:
      'Project domain: dashboard/admin product. Structure: persistent sidebar navigation, KPI summary cards computed from real state, one live data table with search + filters, one chart panel, working dark/light theme toggle.',
    model: [
      'Name the real business objects (accounts, subscriptions, tickets, invoices…) with their lifecycle status, owner, timestamps and money/quantity fields.',
      'Derive every KPI from that state (counts, sums, deltas, conversion) — never from a typed-in display string.',
      'One canonical list source feeds the table, the KPI strip and the chart so the three can never disagree.',
    ],
    behaviors: [
      'Sidebar navigation switches views without losing filter state.',
      'Table: text search, at least one status filter, sortable column, pagination or virtualised rows.',
      'Row click opens a detail view/drawer with the full record and its state transitions.',
      'Create/edit dialog validates before committing and updates every dependent panel.',
      'Theme toggle persists and repaints charts through the token layer.',
    ],
    states: [
      'Empty (no records yet), filtered-to-nothing, loading skeleton, error with retry.',
      'Numeric columns right-aligned in RTL, tabular numbers for scanning.',
      'Density stays readable at 1280px and collapses the sidebar into a drawer on mobile.',
    ],
    avoid: [
      'Three identical stat cards with hardcoded numbers and a decorative chart.',
      'Stock admin chrome (blue sidebar, white cards) with no domain vocabulary.',
      'Charts whose series are literals in JSX instead of derived from the same state.',
    ],
  },
  ecommerce: {
    structure:
      'Project domain: online store. Structure: product catalog with category filters and search, product cards with price/availability states, a working cart (add/increase/decrease/remove with totals), checkout confirmation flow, currency formatting for the user locale.',
    model: [
      'Product = id, name, description, price, compare-at price, stock, category, variant/attribute set, imagery.',
      'Cart line = product + variant + quantity; totals = subtotal, discount, shipping, tax, grand total — all computed.',
      'Order = customer, lines, address, payment status, fulfillment status with an explicit state machine.',
      'Derive the catalog from the user brief; if the brief does not name products, model the *categories and attributes* the brief implies rather than inventing brand names.',
    ],
    behaviors: [
      'Search + category filter + sort combine and are reflected in the result count.',
      'Add to cart from the card and the detail page; cart badge updates instantly.',
      'Quantity stepper and remove recompute totals live; cart persists across reload.',
      'Checkout collects real fields with validation and ends in an order-confirmation screen summarizing the real cart.',
      'Prices format with `Intl.NumberFormat` for the user locale — Persian digits in fa, no manual string math.',
    ],
    states: [
      'Out of stock, low stock, empty cart, empty search result, discount applied.',
      'Image loading placeholder and error fallback.',
      'Sticky cart summary on desktop, bottom bar on mobile; tap targets ≥ 44px.',
    ],
    avoid: [
      'A fixed list of invented products with fake brand names shipped as the catalog.',
      'Buttons that only toast "added" without touching real state.',
      'Checkout that jumps to a success screen without a summary of what was ordered.',
    ],
  },
  landing_page: {
    structure:
      'Project domain: marketing landing page. Structure: strong hero with one primary CTA wired to a real action, feature grid, pricing section with a working monthly/yearly toggle, FAQ accordion, footer. Visual identity must be distinctive, not a generic centered hero trio.',
    model: [
      'One value proposition, three to five proof points, one primary conversion goal (signup, waitlist, quote request, booking).',
      'Pricing tiers with real differing feature sets, not the same list three times.',
      'FAQ answers the objections the product actually raises (price, data, migration, support).',
    ],
    behaviors: [
      'Primary CTA scrolls to or opens a working form; the form validates and stores the lead locally so the success state is real.',
      'Monthly/yearly toggle recomputes every price and shows the saving.',
      'Accordion expands one item at a time with keyboard support and `aria-expanded`.',
      'Nav links smooth-scroll to sections and highlight the active section.',
    ],
    states: [
      'Form idle/invalid/submitted; disabled button while submitting.',
      'Hero must survive without its background treatment (reduced motion, slow network).',
      'Single-column reflow under 640px with the CTA visible without scrolling far.',
    ],
    avoid: [
      'Centered headline + subtitle + two buttons + three identical feature cards.',
      ' lorem-style filler copy or placeholder company names.',
      'Scroll animations that hide content until the viewport observer runs.',
    ],
  },
  portfolio: {
    structure:
      'Project domain: portfolio site. Structure: intro, filterable project grid (tag filters wired to state), project cards with external links, validated contact form with success feedback.',
    model: [
      'Project = title, role, year, stack/tags, summary, outcome, links (live/demo/repo), cover.',
      'Person = name, discipline, short bio, availability, contact channels.',
      'Content comes from the user brief; when the brief is silent, structure the entries as editable data with empty-but-valid values instead of inventing clients and awards.',
    ],
    behaviors: [
      'Tag filters combine and are reflected in the grid plus a visible active-filter chip with clear.',
      'Project card opens a detail view or external link; back affordance returns to the same filter state.',
      'Contact form validates email, reports errors inline, and shows a real success state.',
    ],
    states: ['no projects yet', 'filter yields nothing', 'image failed', 'form submitting'],
    avoid: [
      'A dark hero with a gradient blob and three glass cards — the default AI portfolio look.',
      'Fake testimonials, fake client logos, invented award years.',
    ],
  },
  internal_tool: {
    structure:
      'Project domain: internal team tool. Structure: master list + detail pane, working search and status filters, create-record dialog with validation, status changes persisted in app state and reflected everywhere.',
    model: [
      'Record = id, title, status enum, assignee, priority, due date, notes/activity trail.',
      'Status transitions are explicit; only legal moves are offered.',
      'Every bulk action states what it will change before it changes it.',
    ],
    behaviors: [
      'Master list supports search, status filter, sort, and keyboard navigation between rows.',
      'Detail pane edits inline and persists; list row updates immediately.',
      'Create dialog validates required fields; cancel leaves no partial record.',
      'Counters/badges in navigation derive from the same record set.',
    ],
    states: ['empty backlog', 'no search result', 'record deleted while open', 'unsaved changes guard'],
    avoid: [
      'Kanban/demo chrome that ignores the actual workflow the user described.',
      'Status pills whose colors come from ad-hoc hex values instead of semantic tokens.',
    ],
  },
  booking_app: {
    structure:
      'Project domain: booking flow. Structure: a visible step sequence (service → day → time slot → details → confirm), selectable days generated from the real calendar, slot availability states, confirm dialog summarizing the selection, honest disabled states.',
    model: [
      'Service = name, duration, price, practitioner/resource.',
      'Slot derives from a real `Date` and business hours; past slots and closed days are structurally unavailable.',
      'Booking = service, start, end, customer, status.',
    ],
    behaviors: [
      'A progress indicator shows the current step and allows going back without data loss.',
      'Day cells come from a generated calendar month; selecting a day loads its slots.',
      'Slot grid distinguishes available / taken / selected and never offers a past time.',
      'Confirm screen summarizes every prior choice; submit produces a real booking record with a reference.',
    ],
    states: ['no slots that day', 'all slots taken', 'double-booking attempt', 'form errors', 'confirmation'],
    avoid: [
      'A static grid of fake times typed into JSX.',
      'Step buttons that advance without validating the current step.',
    ],
  },
  content_platform: {
    structure:
      'Project domain: content site. Structure: article feed with search and tag filters, readable article detail (author, date, computed reading time), empty state for no results.',
    model: [
      'Article = slug, title, excerpt, body (markdown or blocks), author, publishedAt, tags, cover.',
      'Reading time computed from body length; date formatted with `Intl.DateTimeFormat` for the locale.',
      'Taxonomy (tags/categories) drives both navigation and filters from one source.',
    ],
    behaviors: [
      'Search filters title and body, with the matched term count visible.',
      'Tag filter is additive and removable as a chip.',
      'Article detail renders real typography (measure, line-height, code/table support) and a working back path.',
      'Share/copy-link action actually writes to the clipboard and reports the result.',
    ],
    states: ['no articles yet', 'no results', 'article loading', 'broken image'],
    avoid: [
      'Three-column card rows with the same excerpt repeated.',
      'Invented authors, dates and view counts presented as real editorial data.',
    ],
  },
  general: {
    structure:
      'Project domain: general application. Derive the structure directly from the user request; do not force dashboard/store conventions that were not asked for.',
    model: [
      'Extract the entities and rules the user actually named; assume nothing beyond them.',
      'Give each entity a real identity and lifecycle so every screen refers to the same object instead of a copy of its fields.',
      'Keep one canonical source of state per concept; derived views read from it rather than restating values.',
    ],
    behaviors: [
      'Wire the primary action the request describes end to end before adding secondary screens.',
      'Every rendered control changes real state, and that change shows up wherever the state is displayed.',
      'Navigation between the screens the request implies works both ways, with a visible way back.',
    ],
    states: ['empty', 'loading', 'error', 'success'],
    avoid: [
      'Borrowing a dashboard or store skeleton for an unrelated request.',
      'Inventing domain vocabulary, sample records or metrics the user never mentioned.',
    ],
  },
};

/**
 * Prompt budget for one rendered blueprint.
 *
 * The blueprint is injected into every build prompt through the locked design
 * direction block, so it has a ceiling of its own: without one, a richer domain
 * entry silently raises the per-turn prompt cost of every project. Mandates are
 * dropped on a line boundary and the tag is always closed, so a truncated
 * blueprint stays parseable for the model instead of ending mid-sentence.
 */
export const DOMAIN_BLUEPRINT_MAX_CHARS = 2_600;

/**
 * Compact prompt rendering. Kept under a stable tag so the same serializer is
 * used by the API path and the Codex CLI path.
 */
export function renderDomainBlueprint(domain: ProjectDomain): string {
  const blueprint = DOMAIN_BLUEPRINTS[domain];
  const section = (title: string, items: string[]) => [`  ${title}:`, ...items.map((item) => `   • ${item}`)];

  const rendered = [
    `<domain_blueprint domain="${domain}">`,
    `  ${blueprint.structure}`,
    ...section('Model', blueprint.model),
    ...section('Must actually work', blueprint.behaviors),
    ...section('Required states', blueprint.states),
    ...section('Do not do', blueprint.avoid),
    '</domain_blueprint>',
  ].join('\n');

  if (rendered.length <= DOMAIN_BLUEPRINT_MAX_CHARS) {
    return rendered;
  }

  const window = rendered.slice(0, DOMAIN_BLUEPRINT_MAX_CHARS);
  const boundary = window.lastIndexOf('\n');

  return `${window.slice(0, boundary === -1 ? DOMAIN_BLUEPRINT_MAX_CHARS : boundary)}\n</domain_blueprint>`;
}
