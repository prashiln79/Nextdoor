# Goa Connect — Visual Design System

Inspired by the layout clarity, whitespace discipline, neighbourhood-first cards, and green/white identity of Nextdoor (`com.nextdoor`), built with original Goa Connect branding and Indian geographical ergonomics.

## 1. Visual Inspection Summary (Reference Layout Grammar)
- **Top App Bar**: `#FFFFFF` surface with circular locality badge + `<Locality> ⌄` switcher on the left, Search + Notification Bell + Avatar on the right.
- **Bottom Bar + Floating Green Create CTA**: Persistent 5-destination bottom navigation (`Home`, `News`, `Explore`, `Marketplace`, `Profile`) paired with a detached prominent `#16834A` circular Create button opening the Create Action Sheet (`Create a post`, `Ask a question`, `Report a local issue`, `Share a photo`, `Create an event`).
- **Home Feed Rhythm**:
  - Top **"Today's local news"** horizontal carousel (`16px` rounded white cards with `See all`, publisher logo + verified badge + relative timestamp, 2-line headline, crisp `16:9` photo, 1-line comment preview, pill reaction/comment footer).
  - Below: Mixed neighbour posts, civic alerts/citizen reports, and community updates on a `#F6F8F6` canvas with `10px` vertical gaps, `14px` card corners, and `1px` `#E8ECE8` borders.
- **Alerts & Citizen Reports**: Optional coarse zone map header with central category pin -> attached white sheet card with title + status badge + verified/unverified source label + neighbor comments.

## 2. Colour Tokens

| Token | Light Mode (Primary) | Dark Mode | Purpose |
|---|---|---|---|
| `primary` | `#16834A` | `#22A05B` | Primary CTAs, active nav accent, Create FAB |
| `primaryDark` | `#0D6538` | `#16834A` | Pressed state, high-contrast green accents |
| `primaryLight` | `#E6F4EB` | `#163322` | Selected filter pills, soft callouts, chips |
| `background` | `#F6F8F6` | `#111612` | Primary screen & feed background |
| `surface` | `#FFFFFF` | `#1B221D` | Cards, sheets, headers, bottom navigation |
| `surfaceMuted` | `#EFF3EF` | `#242D27` | Search bars, secondary buttons, subtle containers |
| `textPrimary` | `#202720` | `#EDF2EE` | Primary copy, titles, author names |
| `textSecondary` | `#68736B` | `#9CA89F` | Metadata (`Locality · 2h`), captions |
| `border` | `#E8ECE8` | `#2B352E` | `1px` card outlines and hairline dividers |
| `success` | `#21864B` | `#34B269` | Verified badges, resolved report state |
| `warning` | `#D69A32` | `#E5AB47` | Under review, weather/civic cautions |
| `error` | `#D94343` | `#EE6060` | Outages, error states, destructive actions |

## 3. Typography Tokens
- **Display**: `26 / 32`, weight `600`
- **Heading 1**: `22 / 28`, weight `600`
- **Heading 2**: `18 / 24`, weight `600`
- **Heading 3**: `16 / 22`, weight `600`
- **Body**: `15 / 22`, weight `400`
- **Body Small**: `14 / 20`, weight `400`
- **Caption**: `12 / 16`, weight `400`
- **Button**: `15 / 20`, weight `600`
- **Label**: `12 / 16`, weight `500`

*(Headings stay medium/semibold; avoid excessive heavy bold text or visual clutter.)*

## 4. Layout, Icons & Accessibility
- **Radii**: `card: 14`, `input: 12`, `pill: 999`, `sheetTop: 20`.
- **Spacing**: `4, 8, 12, 16, 20, 24, 32` (`screenPadding: 16`, `cardPadding: 14`, `feedGap: 10`).
- **Icons**: `lucide-react-native` outline icons (`strokeWidth: 1.75`).
- **Touch Targets & Safe Areas**: Minimum `44×44`dp touch targets, `react-native-safe-area-context` respected on all headers and Android gesture navigation bars, accessible contrast (`>= 4.5:1`), `allowFontScaling` tested.

## 5. Required Reusable Component Library
`AppHeader`, `LocalitySelector`, `BottomTabBar`, `CreateActionSheet`, `SocialPostCard`, `NewsCard`, `AlertCard`, `MarketplaceItemCard` *(Phase 2 card primitive ready)*, `BusinessCard` *(Phase 2)*, `EventCard` *(Phase 2)*, `ProfileHeader`, `UserAvatar`, `VerificationBadge`, `FeedFilter`, `EmptyState`, `LoadingSkeleton`, `ErrorState`.
