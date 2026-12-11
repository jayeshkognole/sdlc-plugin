# iOS HIG additions

Read together with Impeccable's `reference/ios.md` for iOS / iPadOS UI. Only what that file does not cover. If they conflict, `ios.md` wins.

## Accessibility (failures are critical)
- Layouts keep their hierarchy at the largest Dynamic Type sizes. No light or thin weights on small text.
- Contrast: 4.5:1 for text up to 17 pt; 3:1 for 18 pt and larger, or bold. Compute from actual values; do not estimate.
- Nothing is conveyed by color alone. Every icon-only control has a screen reader label.
- Besides Reduce Motion, handle Reduce Transparency and Increase Contrast.

## Navigation
- Avoid tab overflow; never hide or disable tabs; prefer one-word labels and filled symbols. On iPad a tab bar may become a sidebar.
- Actions on the current view live in toolbars. Keep toolbars lightly tinted; overflow goes in a More menu.
- Important search gets a primary position (search tab, or a field at the bottom).
- One sheet at a time, with a grabber when resizable. Keep important controls mid-screen or lower.
- No in-app light/dark switch. Blur and Liquid Glass only on the floating control layer, never on content.

## Interaction
- Show something at once while loading; use determinate progress when possible.
- Alerts are rare and never on launch. Confirm only destructive, irreversible actions; offer undo for the rest.
- Forms: prefer choices to typing, the right keyboard type, inline validation, never prefill a password.
- Delay sign-in; ask for permissions in context, with the reason.

## Writing
- Labels say what happens ("Save changes", not "Submit"), and an action keeps its name through the flow.
- Title case for buttons, menu items and titles. Errors say what went wrong and how to fix it. Empty states offer the next action.

## Apple Pay
- Only Apple's own button API and unaltered marks. A hand-drawn button or mark is critical: App Review rejects it.

## Reporting
Give numbers ("#AAAAAA on white, 2.3:1, needs 4.5:1"). Label anything you cannot check against Apple's current guidelines as judgment.

---
Condensed and reworded from [dickwu/apple-design-skill](https://github.com/dickwu/apple-design-skill) at `244c4464ceac` (MIT, Copyright (c) 2026 Peilin Wu). Not Apple's text.
