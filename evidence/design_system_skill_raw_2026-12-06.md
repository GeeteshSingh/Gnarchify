# Raw ui-ux-pro-max generator output — 2026-12-06

Command, run 1 (the command `docs/SKILL_VETTING.md` prescribes):

```
$ python3 .agents/skills/ui-ux-pro-max/scripts/search.py \
    "observability pipeline dashboard enterprise data engineering" \
    --design-system -p "LiveLens" --tokens dtcg --json --persist --output-dir <scratch>
```

Selected fields of the JSON it printed (unescaped, verbatim):

```json
{
 "project_name": "LiveLens",
 "category": "Analytics Dashboard",
 "pattern": {
  "name": "Enterprise Gateway",
  "sections": "Hero (Video/Mission) > Solutions by Industry > Solutions by Role > Client Logos > Contact Sales",
  "cta_placement": "Contact Sales (Primary) + Login (Secondary)",
  "color_strategy": "Corporate: Navy/Grey. High integrity. Conservative accents.",
  "conversion": "Path selection (I am a...). Mega menu navigation. Trust signals prominent. Provide pause/stop for video and rotating logos; stop on focus and reduced motion. Logo carousel controls must be keyboard operable; pause moving media offscreen/hidden and render a static final state under reduced motion."
 },
 "style": {
  "id": "data-dense-dashboard",
  "name": "Data-Dense Dashboard",
  "type": "BI/Analytics",
  "effects": "Hover tooltips, chart zoom on click, row highlighting on hover, smooth filter animations, data loading spinners",
  "keywords": "Multiple charts/widgets, data tables, KPI cards, minimal padding, grid layout, space-efficient, maximum data visibility",
  "best_for": "Business intelligence dashboards, financial analytics, enterprise reporting, operational dashboards, data warehousing",
  "performance": "cost:low|drivers:none",
  "accessibility": "risk:low|requires:contrast-text-4.5,keyboard,visible-focus,reduced-motion",
  "light_mode": "supported",
  "dark_mode": "supported"
 },
 "colors": {
  "primary": "#1E40AF",
  "on_primary": "#FFFFFF",
  "secondary": "#3B82F6",
  "on_secondary": "#000000",
  "accent": "#D97706",
  "on_accent": "#000000",
  "background": "#F8FAFC",
  "foreground": "#1E3A8A",
  "card": "#FFFFFF",
  "card_foreground": "#1E3A8A",
  "muted": "#E9EEF6",
  "muted_foreground": "#475569",
  "border": "#DBEAFE",
  "destructive": "#DC2626",
  "on_destructive": "#FFFFFF",
  "ring": "#1E40AF",
  "notes": "Blue data + amber highlights [Accent adjusted from #F59E0B]",
  "cta": "#D97706",
  "text": "#1E3A8A",
  "on_cta": "#000000"
 },
 "typography": {
  "heading": "Fira Code",
  "body": "Fira Sans",
  "mood": "dashboard, data, analytics, code, technical, precise",
  "best_for": "Dashboards, analytics, data visualization, admin panels",
  "google_fonts_url": "https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500;600;700&family=Fira+Sans:wght@300;400;500;600;700&display=swap",
  "css_import": "@import url('https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500;600;700&family=Fira+Sans:wght@300;400;500;600;700&display=swap');",
  "tailwind_config": "fontFamily: { mono: ['Fira Code', 'monospace'], sans: ['Fira Sans', 'sans-serif'] }",
  "category": "Mono + Sans"
 },
 "anti_patterns": "Ornate design + No filtering",
 "constraints": [
  "data-export"
 ]
}
```

Command, run 2 (corrected query, explicit density/variance/motion dials):

```
$ python3 .agents/skills/ui-ux-pro-max/scripts/search.py \
    "internal operations monitoring console telemetry" \
    --design-system -p "LiveLens" --tokens css --density 9 --variance 3 --motion 2 --json
```

```json
{
 "project_name": "LiveLens",
 "category": "General",
 "pattern": {
  "name": "App Shell (Sidebar + Filterable Data Table + Detail Panel)",
  "sections": "Sidebar / Top Navigation > Filter & Search Bar > KPI / Status Strip > Primary Data Table > Detail Panel",
  "cta_placement": "Toolbar action buttons (no marketing hero or trial CTA)",
  "color_strategy": "High-contrast neutral surfaces, crisp 1px borders, semantic status badges",
  "conversion": "Internal application workflow \u2014 optimize for scan speed, keyboard navigation, and data density rather than marketing conversion."
 },
 "style": {
  "id": "minimalism-and-swiss-style",
  "name": "Minimalism & Swiss Style",
  "type": "General",
  "effects": "Subtle hover (200-250ms), smooth transitions, sharp shadows if any, clear type hierarchy, fast loading",
  "keywords": "Clean, simple, spacious, functional, white space, high contrast, geometric, sans-serif, grid-based, essential",
  "best_for": "Enterprise apps, dashboards, documentation sites, SaaS platforms, professional tools",
  "performance": "cost:low|drivers:none",
  "accessibility": "risk:low|requires:contrast-text-4.5,keyboard,visible-focus,reduced-motion",
  "light_mode": "supported",
  "dark_mode": "supported"
 },
 "colors": {
  "primary": "#2563EB",
  "on_primary": "#FFFFFF",
  "secondary": "#3B82F6",
  "on_secondary": "#000000",
  "accent": "#EA580C",
  "on_accent": "#000000",
  "background": "#F8FAFC",
  "foreground": "#1E293B",
  "card": "#FFFFFF",
  "card_foreground": "#1E293B",
  "muted": "#E9EFF8",
  "muted_foreground": "#475569",
  "border": "#E2E8F0",
  "destructive": "#DC2626",
  "on_destructive": "#FFFFFF",
  "ring": "#2563EB",
  "notes": "Trust blue + orange CTA contrast [Accent adjusted from #F97316]",
  "cta": "#EA580C",
  "text": "#1E293B",
  "on_cta": "#000000"
 },
 "typography": {
  "heading": "Outfit",
  "body": "Work Sans",
  "mood": "geometric, modern, clean, balanced, contemporary, versatile",
  "best_for": "General purpose, portfolios, agencies, modern brands, landing pages",
  "google_fonts_url": "https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&family=Work+Sans:wght@300;400;500;600;700&display=swap",
  "css_import": "@import url('https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&family=Work+Sans:wght@300;400;500;600;700&display=swap');",
  "tailwind_config": "fontFamily: { heading: ['Outfit', 'sans-serif'], body: ['Work Sans', 'sans-serif'] }",
  "category": "Sans + Sans"
 },
 "anti_patterns": "",
 "constraints": []
}
```

Both runs completed offline in under 2 s each; the skill makes no network calls
(verified in `docs/SKILL_VETTING.md` section 2). What was adopted, overridden and why is
recorded in `design-system/MASTER.md` section 15.1.
