# MGS Control Center — Meta-Grade Design System Specification

## Executive Summary

This document defines the complete design system for the MGS Control Center (plateforme-mindgraphixsolution), elevated to Meta-grade admin dashboard standards. It consolidates the existing token system, extends it with enterprise patterns, and establishes component specifications that match the quality of Meta's internal admin tools.

---

## 1. Design Tokens (Extended)

### 1.1 Color System

**Semantic Color Tokens (from `--console-*`)**

| Token | Dark | Light | Usage |
|-------|------|-------|-------|
| `--console-fond` | `#14161c` | `#f5efe5` | Page background |
| `--console-surface` | `#1b1e26` | `#ece4d6` | Primary surface (cards, sidebar) |
| `--console-surface-2` | `#232733` | `#e2d8c6` | Elevated surface (inputs, dropdowns) |
| `--console-surface-3` | `mix(surface-2, encre 10%)` | `mix(surface-2, encre 8%)` | Hover/active states |
| `--console-encre` | `#ece4d6` | `#14161c` | Primary text |
| `--console-doux` | `#a9a498` | `#55534c` | Secondary text |
| `--console-accent` | `#ff6b00` | `#ff6b00` | Brand orange (primary actions) |
| `--console-accent-texte` | `#ff8c42` | `#a63600` | Accent text, focus rings |
| `--console-bord` | `rgba(236,228,214,.14)` | `rgba(20,22,28,.14)` | Borders, dividers |
| `--console-succes` | `mix(#177245 42%, encre)` | `#177245` | Success states |
| `--console-danger` | `mix(#b3261e 40%, encre)` | `#b3261e` | Error/danger states |

**State Colors (Extended)**

| Token | Dark | Light | Usage |
|-------|------|-------|-------|
| `--info` | `mix(encre 70%, fond)` | `mix(encre 70%, fond)` | Info messages |
| `--warning` | `#ff8c42` | `#a63600` | Warning states |
| `--focus` | `#ff8c42` | `#a63600` | Focus rings |
| `--sur-succes` | `#14161c` | `#f5efe5` | Text on success bg |
| `--sur-danger` | `#14161c` | `#f5efe5` | Text on danger bg |
| `--sur-warning` | `#14161c` | `#f5efe5` | Text on warning bg |

**Semantic Aliases (for component consistency)**

```css
:root {
  /* Surface tokens */
  --surface: var(--console-surface);
  --surface-2: var(--console-surface-2);
  --surface-3: var(--console-surface-3);
  --fond: var(--console-fond);
  
  /* Text tokens */
  --ink: var(--console-encre);
  --ink-doux: var(--console-doux);
  --muted: var(--console-doux);
  
  /* Border tokens */
  --line: var(--console-bord);
  --line-fort: color-mix(in srgb, var(--console-encre) 26%, transparent);
  --carte-border: var(--console-bord);
  
  /* Accent tokens */
  --primary: var(--console-encre);          /* Primary button = encre */
  --primary-vif: var(--console-accent);     /* Primary hover = orange */
  --primary-texte: var(--console-accent-texte);
  --sur-accent: var(--console-fond);        /* Text on primary */
  
  /* State tokens */
  --success: var(--console-succes);
  --danger: var(--console-danger);
  --warning: var(--console-accent-texte);
  --info: var(--info);
  --focus: var(--focus);
}
```

### 1.2 Spacing Scale

| Token | Value | Usage |
|-------|-------|-------|
| `--espace-1` | `4px` | Icon gaps, tight spacing |
| `--espace-2` | `8px` | Compact spacing |
| `--espace-3` | `12px` | Standard spacing |
| `--espace-4` | `16px` | Default padding |
| `--espace-5` | `24px` | Section gaps |
| `--espace-6` | `32px` | Large sections |
| `--espace-7` | `48px` | Page margins |
| `--cible-tactile` | `44px` | Min touch target |
| `--navigation-largeur` | `252px` | Sidebar width (expanded) |
| `--navigation-largeur-repliee` | `64px` | Sidebar width (collapsed) |
| `--console-hauteur-entete` | `60px` | Top bar height |
| `--console-degagement-barre-basse` | `80px` | Mobile bottom nav clearance |

### 1.3 Border Radius

| Token | Value | Usage |
|-------|-------|-------|
| `--rayon` | `8px` | Buttons, inputs, cards |
| `--rayon-lg` | `16px` | Modals, drawers, panels |
| `--console-rayon` | `16px` | Brand cards |
| `--puce` | `999px` | Pills, badges, avatars |

### 1.4 Shadows & Elevation

| Token | Dark | Light | Usage |
|-------|------|-------|-------|
| `--console-ombre` | `0 8px 20px -10px rgba(0,0,0,.55)` | `0 6px 16px -10px rgba(21,22,27,.18)` | Card resting elevation |
| `--ombre-forte` | `0 16px 48px -24px rgba(0,0,0,.62)` | `0 16px 48px -24px rgba(21,22,27,.35)` | Modals, drawers, dropdowns |
| `--lueur` | `0 0 0 1px var(--line-fort)` | `0 0 0 1px var(--line-fort)` | Focus rings |
| `--ui-focus-glow` | `mix(accent-texte 35%, transparent)` | `transparent` | Enhanced focus |

### 1.5 Typography

**Font Families**
- `--font-sans`: `Geist, system-ui, sans-serif` — UI text
- `--font-mono`: `Geist Mono, ui-monospace, monospace` — Code, data, numbers

**Type Scale (Fixed, 8 steps)**

| Token | Size | Weight | Line Height | Usage |
|-------|------|--------|-------------|-------|
| `--ui-text-small` | `12px` | 400 | 1.5 | Meta, dates, help |
| `--ui-text-label` | `13px` | 500 | 1.5 | Form labels |
| `--ui-text-body` | `14px` | 400 | 1.55 | Body text (default) |
| `--ui-text-emphasis` | `16px` | 500 | 1.5 | Emphasized body |
| `--ui-text-heading` | `16px` | 600 | 1.4 | Card/panel titles |
| `--ui-text-section-heading` | `20px` | 650 | 1.35 | Section headers |
| `--ui-text-kpi` | `24px` | 700 | 1.2 | KPI values |
| `--ui-text-page-heading` | `24px` | 700 | 1.25 | Page titles |

### 1.6 Motion & Transitions

| Token | Value | Usage |
|-------|-------|-------|
| `--transition` | `120ms` | Standard transitions |
| `--transition-rapide` | `80ms` | Hover, quick feedback |
| `--transition-lente` | `200ms` | Panel expand, modals |
| `--ease` | `cubic-bezier(0.2, 0.65, 0.3, 1)` | Standard easing |
| `--ease-sortie` | `cubic-bezier(0.4, 0, 0.2, 1)` | Exit animations |

### 1.7 Z-Index Scale

| Layer | Value | Usage |
|-------|-------|-------|
| `--z-base` | `0` | Content |
| `--z-sticky` | `10` | Sticky headers |
| `--z-dropdown` | `30` | Dropdown menus |
| `--z-topbar` | `30` | Top bar |
| `--z-sidebar` | `40` | Sidebar (desktop) |
| `--z-drawer` | `45` | Mobile drawers |
| `--z-modal` | `50` | Dialogs, modals |
| `--z-toast` | `60` | Toasts |
| `--z-tooltip` | `70` | Tooltips |

---

## 2. Layout Architecture

### 2.1 Desktop (≥ 901px)

```
┌─────────────────────────────────────────────────────────────────┐
│ Top Bar (60px) ──────────────────────────────────────────────── │
│ [Logo] [Breadcrumb] [Global Search] [Notifications] [User Menu]  │
├──────────────────┬──────────────────────────────────────────────┤
│                  │                                              │
│  Sidebar         │  Main Content                                │
│  (252px)         │  (flex: 1)                                   │
│                  │                                              │
│  [Brand]         │  ┌────────────────────────────────────────┐  │
│  [Navigation]    │  │ Section Header                          │  │
│  [User Status]   │  │ [Title] [Counter] [Actions]             │  │
│                  │  ├────────────────────────────────────────┤  │
│                  │  │ Content Area                            │  │
│                  │  │ (grid/flex with 16px gaps)              │  │
│                  │  └────────────────────────────────────────┘  │
│                  │                                              │
└──────────────────┴──────────────────────────────────────────────┘
```

### 2.2 Tablet (641–900px)

- Sidebar becomes bottom navigation bar (60px)
- Top bar compresses: breadcrumb hidden, search inline
- Content padding: 16px

### 2.3 Mobile (≤ 640px)

- Bottom nav: 5 primary icons only, labels hidden
- "All Sections" sheet slides up from bottom
- Top bar: hamburger → search (full width on tap)
- Content padding: 12px

---

## 3. Component Specifications

### 3.1 Button System

**Variants (5)**

| Variant | Class | Background | Border | Text | Usage |
|---------|-------|------------|--------|------|-------|
| Primary | `.ui-bouton` | `--primary` | none | `--sur-accent` | Main action per screen |
| Secondary | `.button-secondary` | `--surface-2` | `--line` | `--ink` | Supporting actions |
| Ghost | `.ui-bouton-fantome` | transparent | transparent | `--ink` | Subtle actions |
| Danger | `.ui-bouton-danger` | `--danger` | none | `--sur-danger` | Destructive (confirmed) |
| Text | `.text-button` | transparent | transparent | `--primary-texte` | Link-like actions |

**Sizes (3)**

| Size | Class | Height | Padding | Font |
|------|-------|--------|---------|------|
| Small | `.ui-bouton--small` | `32px` | `8px 12px` | `12px` |
| Default | (none) | `40px` | `10px 16px` | `14px` |
| Large | `.ui-bouton--large` | `48px` | `12px 24px` | `16px` |

**States**
- Default, Hover, Active, Focus-visible, Disabled, Loading
- Loading: spinner replaces content, `aria-busy="true"`
- Icon-only: min 44×44px touch target

### 3.2 Form Controls

**Text Input**
- Height: 44px (touch target)
- Background: `--surface-2`
- Border: 1px `--line` → `--line-fort` (hover) → `--primary` (focus)
- Focus ring: 2px `--focus` outset 2px
- Label: `--ui-text-label` (13px, 500), uppercase, 0.08em tracking
- Helper: `--ui-text-small` (12px), `--muted`
- Error: border `--danger`, message `--danger`

**Select (Dropdown)**
- Same as text input
- Native `<select>` with custom arrow
- Min width: 180px

**Switch (Toggle)**
- Role: `switch`, `aria-checked`
- Track: 44×24px, `--surface-2` → `--primary-vif` (on)
- Thumb: 20×20px, white, shadow `--ombre`
- Label read by screen reader

**Checkbox**
- 20×20px, `--line` border → `--primary` (checked)
- Checkmark: white, centered

**Radio**
- 20×20px, circular
- Inner dot: 8px, `--primary`

### 3.3 Data Display

**Table**
- Desktop: full table with sort, sticky header
- Mobile (≤ 760px): card list fallback
- Row hover: `--surface-3`
- Sortable header: button in `<th>`, `aria-sort`
- Empty state: illustration + message + action

**Card**
- Background: `--carte` (alias `--surface`)
- Border: 1px `--carte-border`
- Radius: `--carte-rayon` (16px)
- Shadow: `--carte-ombre`
- Padding: 16px
- Header (optional): title + action
- Body: free content

**KPI Card**
- Icon (24px) in colored ring
- Label: `--ui-text-label`, `--muted`
- Value: `--ui-text-kpi` (24px, 700), `--ink`
- Note: `--ui-text-small`, `--muted` (optional, `data-note-prioritaire` for mobile)

**Badge (Status Pill)**
- Radius: `--puce` (999px)
- Padding: `2px 8px`
- Font: `--ui-text-small` (12px, 600)
- Tones: neutre, vert, orange, rouge, bleu
- Always has readable label

**Avatar**
- Sizes: 32px, 40px, 48px
- Background: `--surface-2`
- Initials: `--ui-text-label`, `--ink`
- Image: cover, clipped to circle

### 3.4 Navigation & Layout

**Top Bar**
- Height: 60px fixed
- 3-zone grid: [Start] [Center: Search] [End: Actions]
- Sticky, z-index 30
- Background: `--surface`, bottom border `--bord`

**Sidebar (Desktop)**
- Width: 252px (expanded) / 64px (collapsed)
- Full height, sticky top: 60px
- Sections: Brand, Navigation groups, User status
- Collapse button: top-right of sidebar
- Groups: Primary tabs + sub-tabs (indented)

**Bottom Nav (Mobile)**
- Height: 60px + safe area
- 5 primary tabs, icons only (≤ 560px)
- "All Sections" FAB → bottom sheet
- Active: accent underline + background `--surface-2`

**Breadcrumb**
- In top bar center (desktop) / hidden (mobile)
- Separator: `/` (muted)
- Current page: `--ink`, 650 weight
- Max 3 segments + ellipsis

**Command Palette (⌘K)**
- Modal, centered, 640px wide
- Sections: Recent, Actions, Navigation, Help
- Keyboard: ↑↓ navigate, Enter select, Esc close
- Fuzzy search on labels + keywords

**Notification Center**
- Slide-in drawer (right, 400px)
- Tabs: All, Unread, Mentions
- Grouped by date
- Actions: mark read, dismiss, navigate

**User Menu**
- Dropdown from avatar (top bar right)
- Items: Profile, Settings, 2FA, Sign out
- Role badge, 2FA status indicator

### 3.5 Feedback & Overlay

**Toast**
- Position: bottom-right, stacked
- Width: 360px max
- Duration: 4s (neutral/success/info), 6s (warning), persistent (error)
- Role: `status` / `alert` (error)
- Actions: dismiss, primary action

**Modal (Dialog)**
- `<dialog>` element
- Backdrop: `--voile` (rgba(0,0,0,.7) dark / rgba(21,22,27,.32) light)
- Max width: 480px (standard), 760px (wide), 90vw (mobile)
- Radius: `--rayon-lg` (16px)
- Shadow: `--ombre-forte`
- Focus trap, Esc to close, click backdrop to close (non-critical)

**Drawer (Side Panel)**
- Slides from right (desktop) / bottom (mobile)
- Width: 480px (desktop), 100% (mobile)
- Header: title + close
- Body: scrollable
- Footer: actions (sticky)

**Tooltip**
- Delay: 200ms show, 100ms hide
- Position: top (default), bottom, left, right
- Background: `--surface-3`, text `--ink`
- Arrow: 6px
- Max width: 280px

**Popover**
- Like tooltip but interactive
- Trigger: click (not hover)
- Dismiss: click outside, Esc

**Skeleton**
- Shimmer animation: `--surface-2` → `--surface-3`
- Shapes: text lines, cards, tables, avatars
- `aria-busy="true"`, screen reader: "Chargement…"

**Progress Bar**
- Height: 6px
- Radius: `--puce`
- Track: `--surface-2`
- Fill: `--primary-vif`
- Label: `--ui-text-small`, `--muted`
- Role: `progressbar`, `aria-valuenow`

**Timeline**
- Vertical line: `--line`
- Markers: 12px, colored by tone (vert/orange/rouge/bleu)
- Content: title, timestamp, description
- Date formatting: French locale

### 3.6 Data Density Controls

**Table Density**
- Compact: 32px row height, 8px cell padding
- Comfortable: 40px row height, 12px cell padding (default)
- Spacious: 48px row height, 16px cell padding

**List Density**
- Tight: 8px gap
- Normal: 12px gap (default)
- Loose: 16px gap

---

## 4. Panel/Section Patterns

### 4.1 Section Header (Standard)

```tsx
<header className="section-header">
  <div className="section-title-block">
    <span className="eyebrow">Category</span>        {/* Optional */}
    <h2>Section Title</h2>                            {/* Required */}
    {counter && <span className="counter">{counter}</span>}
    <p className="description">Helper text</p>       {/* Optional */}
  </div>
  <div className="section-actions">
    {/* Primary action (button), secondary actions */}
  </div>
</header>
```

### 4.2 Panel Container

```tsx
<section className="panel" id="panel-{id}">
  <header className="panel-header">
    <div className="panel-title">
      <h3>Panel Title</h3>
      <p>Description</p>
    </div>
    <div className="panel-actions">...</div>
  </header>
  <div className="panel-body">
    {/* Content */}
  </div>
</section>
```

### 4.3 Grid Layouts

**KPI Grid (Dashboard Top)**
- 4 columns (≥ 1280px), 2 columns (900–1279px), 1 column (< 900px)
- Gap: 16px
- Auto-fit option for dense dashboards

**Card Grid (Data Lists)**
- Min width: 280px
- Auto-fit columns
- Gap: 16px

**Two-Panel Split (Master-Detail)**
- Sidebar: 320px fixed
- Detail: flex: 1
- Mobile: drawer for detail

---

## 5. Accessibility Requirements

### 5.1 WCAG AA Compliance

- **Contrast**: All text ≥ 4.5:1, large text ≥ 3:1, UI components ≥ 3:1
- **Focus**: Visible focus ring on all interactive elements (2px `--focus`)
- **Keyboard**: Full keyboard navigation, logical tab order
- **Screen Readers**: Semantic HTML, ARIA labels, live regions for dynamic content
- **Motion**: Respect `prefers-reduced-motion` — disable non-essential animations

### 5.2 Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `⌘K` / `Ctrl+K` | Open command palette |
| `⌘⇧K` / `Ctrl+Shift+K` | Focus global search |
| `Alt+1–9` | Jump to navigation section (1=Dashboard, 2=Sites, etc.) |
| `R` | Refresh current panel |
| `H` | Toggle sidebar collapse |
| `F` | Toggle fullscreen/kiosk |
| `M` | Open notification center |
| `?` | Show keyboard shortcuts help |
| `Esc` | Close modal/drawer/dropdown, exit fullscreen |
| `Tab` / `Shift+Tab` | Navigate focusable elements |
| `Arrow keys` | Navigate tabs, menus, tables |

### 5.3 Screen Reader Support

- All icon-only buttons: `aria-label`
- Status announcements: `role="status"` (polite) / `role="alert"` (assertive)
- Loading states: `aria-busy="true"` on containers
- Sortable tables: `aria-sort` on headers
- Tabs: `role="tablist"`, `role="tab"`, `role="tabpanel"`
- Dialogs: `role="dialog"`, `aria-modal="true"`, `aria-labelledby`

---

## 6. Responsive Breakpoints

| Breakpoint | Width | Layout Changes |
|------------|-------|----------------|
| `--bp-xl` | ≥ 1280px | Full sidebar, 4-col KPI grid, comfortable density |
| `--bp-lg` | 901–1279px | Full sidebar, 2-col KPI grid |
| `--bp-md` | 641–900px | Bottom nav bar, sidebar → drawer, 1-col KPI grid |
| `--bp-sm` | ≤ 640px | Bottom nav icons only, top bar search full-width, 12px padding |

CSS Variables:
```css
:root {
  --bp-xl: 1280px;
  --bp-lg: 900px;
  --bp-md: 640px;
  --bp-sm: 480px;
}
```

---

## 7. Dark Mode

- Controlled by `html[data-theme="sombre"]` / `html[data-theme="dark"]`
- All tokens defined for both themes in `:root` and `[data-theme="sombre"]`
- No hardcoded colors in components — only token references
- System preference detection: `@media (prefers-color-scheme: dark)`
- Manual toggle in user menu, persisted in cookie

---

## 8. Implementation Checklist

### Phase 1: Token System ✅ (Existing)
- [x] CSS custom properties in `app/globals.css`
- [x] TypeScript mirror in `app/design-system/jetons.ts`
- [x] Design system reference page at `/design-system`

### Phase 2: Core Primitives (In Progress)
- [ ] Enhanced `Bouton` with all 5 variants, 3 sizes, loading
- [ ] `Champ` (form field) with label, helper, error
- [ ] `Badge` with 5 tones
- [ ] `Carte` with header, body, footer slots
- [ ] `TableauDonnees` with sort, mobile cards, density
- [ ] `Avatar`, `Puce`, `Separateur`, `Spinner`

### Phase 3: Layout Shell (To Build)
- [ ] `TopBar` with breadcrumb, search, notifications, user menu
- [ ] `Sidebar` with collapsible groups, role-based visibility
- [ ] `BottomNav` for mobile with sheet
- [ ] `CommandPalette` (⌘K)
- [ ] `NotificationCenter` drawer
- [ ] `PageShell` composing above

### Phase 4: Panel Components (To Build)
- [ ] `SectionHeader` standardized
- [ ] `Panel` container
- [ ] `KpiGrid` / `KpiCard`
- [ ] `DataTable` wrapper with toolbar
- [ ] `CardGrid` / `DataCard`
- [ ] `EmptyState` with illustration + action
- [ ] `Modal` / `Drawer` primitives
- [ ] `ToastProvider` + `useToast`

### Phase 5: Dashboard Panels (To Refactor)
- [ ] Executive (KPIs, health, activity feed)
- [ ] Sites (table + detail drawer)
- [ ] Clients/Tenants (card grid + detail)
- [ ] Billing (invoices, subscriptions, payments)
- [ ] Requests/Devis (unified inbox with filters)
- [ ] Security (sessions, TOTP, audit log)
- [ ] Development (GitHub, Vercel, deployments)
- [ ] Agency Config (identity, floating button, services)
- [ ] Admin Registry (superadmin only)

### Phase 6: Polish & QA
- [ ] WCAG AA audit
- [ ] Dark mode parity
- [ ] Responsive testing at all breakpoints
- [ ] Keyboard navigation audit
- [ ] Screen reader testing (NVDA/VoiceOver)
- [ ] Performance: skeleton loading, code splitting
- [ ] Visual regression tests

---

## 9. Migration Strategy

1. **Create new primitives** in `components/ui/` (v2) alongside existing
2. **Build layout shell** as new `app/(console)/layout.tsx` wrapper
3. **Migrate panels one by one** — each panel becomes a lazy-loaded component
4. **Deprecate old CSS** — `console.css` → new `dashboard.css` using tokens
5. **Update design-system page** to reflect new components
6. **Run visual regression** against current dashboard

---

## 10. File Structure (Target)

```
plateforme-mindgraphixsolution/
├── app/
│   ├── (console)/
│   │   ├── layout.tsx          # New shell layout
│   │   ├── page.tsx            # Dashboard root (router)
│   │   ├── dashboard.css       # New dashboard styles (replaces console.css)
│   │   └── panels/             # Lazy-loaded panel routes
│   ├── design-system/
│   │   ├── page.tsx            # Updated reference
│   │   ├── jetons.ts           # Extended tokens
│   │   └── demos/              # Updated demos
│   └── globals.css             # Extended tokens
├── components/
│   ├── ui/                     # Primitives (v2)
│   │   ├── bouton.tsx
│   │   ├── champ.tsx
│   │   ├── badge.tsx
│   │   ├── carte.tsx
│   │   ├── tableau.tsx
│   │   ├── avatar.tsx
│   │   ├── interrupteur.tsx
│   │   ├── checkbox.tsx
│   │   ├── radio.tsx
│   │   ├── modal.tsx
│   │   ├── drawer.tsx
│   │   ├── toast.tsx
│   │   ├── tooltip.tsx
│   │   ├── popover.tsx
│   │   ├── squelette.tsx
│   │   ├── progression.tsx
│   │   ├── timeline.tsx
│   │   ├── alerte.tsx
│   │   ├── etat-vide.tsx
│   │   ├── pagination.tsx
│   │   ├── tabs.tsx
│   │   ├── liste-deroulante.tsx
│   │   ├── tokens.css          # UI-specific tokens
│   │   └── index.ts
│   ├── admin/
│   │   ├── layout/
│   │   │   ├── top-bar.tsx
│   │   │   ├── sidebar.tsx
│   │   │   ├── bottom-nav.tsx
│   │   │   ├── page-shell.tsx
│   │   │   ├── command-palette.tsx
│   │   │   ├── notification-center.tsx
│   │   │   └── user-menu.tsx
│   │   ├── panels/
│   │   │   ├── executive-panel.tsx
│   │   │   ├── sites-panel.tsx
│   │   │   ├── clients-panel.tsx
│   │   │   ├── billing-panel.tsx
│   │   │   ├── requests-panel.tsx
│   │   │   ├── security-panel.tsx
│   │   │   ├── development-panel.tsx
│   │   │   ├── agency-config-panel.tsx
│   │   │   └── admin-registry-panel.tsx
│   │   ├── section-header.tsx
│   │   ├── panel.tsx
│   │   ├── kpi-grid.tsx
│   │   ├── kpi-card.tsx
│   │   ├── data-table.tsx
│   │   ├── card-grid.tsx
│   │   ├── data-card.tsx
│   │   └── empty-state.tsx
│   └── console-ui.tsx          # Legacy (deprecate)
├── lib/
│   ├── design-tokens.ts        # Runtime token access
│   └── keyboard-shortcuts.ts   # Shortcut registry
└── DESIGN-SYSTEM-SPEC.md       # This file
```

---

*This specification is the single source of truth for the MGS Control Center design system. All implementation decisions should reference this document. When tokens or patterns evolve, update this spec first, then propagate to code.*