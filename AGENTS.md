# Goa Connect — Project Engineering & UI Memory

## Admin Portal Conventions (`admin/`)

1. **AG Grid Standard for All Admin Tables**:
   - Use `@goa-connect/admin`'s shared AG Grid helpers in `admin/src/app/shared/components/admin-ag-grid.ts` (`GOA_AG_GRID_THEME`, `GOA_DEFAULT_COL_DEF`, `GOA_DATE_FILTER_PARAMS`, `GOA_PAGINATION_PAGE_SIZE = 100`, `AdminActionButtonsCellComponent`).
   - Always size data tables dynamically to the screen height using `appAutoGridHeight` (`AdminAutoGridHeightDirective`) rather than hardcoded pixel or brittle `min-height` overrides, so tables fill the remaining viewport without clipping or extra page scroll on any screen size.
   - Keep filters and search **inside AG Grid** (Quick Filter input inside `.table-toolbar` / `.grid-toolbar` + per-column AG Grid floating filters + `Reset Filters` button) instead of duplicating separate Material filter bars above the table.
   - Give wide text/identity columns (such as `Headline` and `Publisher`) explicit pixel widths + `minWidth` instead of `flex` alone when the table scrolls horizontally, because AG Grid compresses `flex` columns down to `minWidth` on horizontal overflow.
   - Default pagination page size is `100` (`[25, 50, 100, 250]`).

2. **Calendar & Date Pickers**:
   - Always use Angular Material `<mat-datepicker>` (`MatDatepickerModule` + `provideNativeDateAdapter()`) with `toDatePickerValue` / `fromDatePickerValue` helpers instead of raw `<input type="date">` or `<input type="datetime-local">` controls.
   - Use `GOA_DATE_FILTER_PARAMS` (`agDateColumnFilter` with `browserDatePicker: true`) for AG Grid date columns.

3. **Admin Layout, Popups & UX**:
   - Open row action / inspector / edit / trust / alert / event panels from AG Grid rows as **centered modal popups** (`.drawer-backdrop` + `.drawer-modal` with backdrop click & close button), never rendered below the table.
   - Keep all `News` navigation routes grouped together under one unified `News` sidebar section in `dashboard-shell.component.ts` and keep `.main-body` full-width (`max-width: none; width: 100%`).
   - Long-running row actions (sync, approve & publish, delete) must use inline button loading spinners and silent data reloads (`loadAll({ silent: true })` / array updates) rather than full-page reloads.

## Web & Mobile Video / Media Conventions

- **YouTube Playback**:
  - Play YouTube videos **in-app** rather than redirecting out to the YouTube app (`InAppYouTubePlayer` / `YouTubePlayerModal` with `react-native-webview` on iOS/Android and inline `<iframe>` on web), keeping `"Watch on YouTube"` only as a secondary fallback when a channel disables embedding.
  - Display a centered translucent grey play button overlay (`rgba(75, 85, 99, 0.52)` / `rgba(75, 85, 99, 0.56)` with subtle blur/border) over video thumbnails on web feed and mobile video posters.

## Git & Local Environment Rules

- Never commit directly to `main` (work on feature/dev branches such as `dev`).
- Keep `admin/src/environments/environment.ts` excluded from git commits (`--skip-worktree` is enabled when configured for local Google Sign-In / emulator overrides).
