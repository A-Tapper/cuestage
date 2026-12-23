# CoreStudio UI system

One set of rules for every screen: Home, Studio, the presenter console, the stage, the audience page, team settings.
The values live in `apps/web/src/index.css` as `--ui-*` custom properties. A screen never invents its own size, radius or border colour: it uses a token.

The interface is a tool (the editor, the console) more than a showcase. Tidy beats expressive: the same thing looks the same everywhere, nothing moves when a neighbour opens, and the main job of a screen takes the fewest steps.

## Sizes

| Token | Value | Used for |
|---|---|---|
| `--ui-h` | 40px | A control: button, field, select, menu button, dialog close |
| `--ui-h-sm` | 32px | A control inside a dense block: the slide panel, a card header, a toolbar inside a card |
| `--ui-h-row` | 44px | A full-width row of a settings card: it opens in place or opens a menu |
| `--ui-h-lg` | 48px | A control pressed by a thumb or under stress: the audience page, sign-in, Back/Forward of the console |

Controls in one row have one height. A field next to a button is the same height as the button.
On a narrow screen (≤760px) nothing a finger must hit is smaller than 40px in either dimension.

## Shape

| Token | Value | Used for |
|---|---|---|
| `--ui-r-sm` | 8px | 32px controls |
| `--ui-r` | 10px | 40px controls and fields |
| `--ui-r-lg` | 14px | 48px controls |
| `--ui-r-pop` | 12px | Menus, popovers |
| `--ui-r-card` | 16px | Cards |
| `--ui-r-dialog` | 20px | Dialogs |

A pill (fully round) is a status badge only, never a button.

## Colour

- Border: `--ui-line` (#e3e0ee). Dividers inside a card: `--ui-line-soft`.
- Text: `--ui-ink`; secondary text: `--ui-muted`.
- Accent: `--ui-accent` (#5b36df); pressed or hovered accent text: `--ui-accent-ink`; hover fill of a neutral control: `--ui-accent-soft`.
- Destructive: `--ui-danger`.
- Focus ring: 2px `--ui-focus`, 2px outside the control; inside the edge (`outline-offset:-2px`) where a parent clips it.
- Disabled: opacity `--ui-disabled`, no pointer cursor.

Slides and the stage keep their own themes. These rules are for the product chrome around them.

## Type

- Button label: 13px / 600 at 32 and 40px, 15px / 600 at 48px.
- Field text: 14px / 400 (16px on phones, so the browser does not zoom).
- Field label: 13px / 500, above the field.
- Sentence case. No capitals, no letter-spacing.

## Buttons

Four kinds, each in the three sizes:

- **Primary** — filled accent, white text. One per view: the thing the screen is for. A dialog has one, at the right of its footer.
- **Secondary** — white, 1px `--ui-line` border. Everything else that acts.
- **Quiet** — no border, no fill, accent-soft fill on hover. Toolbars, row actions, icon buttons.
- **Destructive** — as secondary with `--ui-danger` text; filled danger only as the confirming button of a confirmation.

An icon inside a button is 16px (20px at 48px), stroke 2. An icon-only button is square, has `aria-label` and `title`, and is used only when the icon is unmistakable (close, copy, delete, undo). Otherwise the button has words.

A status is not a button. "Saved", "On air", "Voting is open" are text or a badge, unless pressing them does something the label names.

## Opening things

- A block that opens in place is a `<details>`. Its `<summary>` gets the chevron from the global rule in `index.css`: at the right edge, pointing down, turned over when open. No native triangle anywhere. Do not add another marker.
- A button that opens a menu carries the same chevron at its right edge and turns it over while the menu is open.
- Opening a block must not move its neighbours sideways or change their shape. Rows that can open are stacked, full width, in one card with dividers.
- A dialog keeps its top edge where it was when its content grows.

## Segmented controls and tabs

One 40px container with a 1px border and 3px padding, 32px segments inside; the selected segment is white with accent text (on a tinted container) or filled accent where the choice is the main control of a toolbar. Tabs that switch a whole page use the same control. No underline tabs.

## Dialogs

Radius `--ui-r-dialog`, padding 24px. Title top left; close button top right, 40×40, quiet. Footer: secondary actions left of the one primary, right-aligned; full width on phones.
Focus goes to the first field, or to the primary button if there are no fields, never to the close button. A destructive confirmation focuses "cancel".

## Lists and rows

Columns line up between rows: an action that is missing leaves its slot empty. Housekeeping actions of a row (duplicate, delete, reorder) appear on hover or keyboard focus on desktop and are always visible on touch. An action people open the list for (share, go on air) stays visible on every row. A title is never cut to make room for actions that are not shown.

## Words

Russian, short, plain. A button is an action in one or two words. No exclamation marks, emoji or capitals. One name for one thing on every screen. Nothing is explained twice.

## When adding UI

1. Take the size, radius and colours from the tokens.
2. Reuse the class the screen already has for that kind of control; change the class, not one element.
3. If two controls sit in a row, check they share height and radius.
4. Check 390px width.
