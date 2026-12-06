# Accessibility and adapter test notes

Chrome 154 and axe-core 4.11.1 ran WCAG-tagged automated rules on Overview, Source Inspector and Alerts in both projection and fixture modes at 1440×900 and 320×800. The real Phase B API served a synthetic scratch SQLite projection. All 12 runs reported zero violations; 10 marked the color-contrast rule incomplete, so contrast is not established for those screens. Automated checks are not accessibility certification.

Keyboard testing in projection mode checked visible focus on the skip link, fixture switch and three navigation controls, then activated all three pages with Enter and reverse Tab. It did not test every fixture control, screen reader behavior, or other browsers. The first run (`frontend_accessibility_first_2026-12-06.log`) incorrectly expected a sixth tab stop after the last control; focus had returned to the browser/document. The corrected run (`frontend_accessibility_2026-12-06.log`) checks the five actual controls.

The same final log records eight adapter tests, including malformed UTF-8 and abort propagation, plus build, dependency audit and token/design checks. No live feed was used.
