# Hostel Navigation & UI Interaction Fix Report

## Summary of Issues Fixed

### 1. Profile Dropdown Auto-Close (`src/components/layout/AccountMenuDropdown.jsx`)
- **Root Cause:** `AccountMenuDropdown` previously lacked outside pointer, scroll/swipe, `Escape` key, route-change, and unmount close handlers, leaving the menu open across page interactions in all portals (Student, Warden, Staff, HOD, Correspondent).
- **Fix Implemented:**
  - Added `containerRef` and `usePathname()` tracking in `AccountMenuDropdown`.
  - When `open` is `true`, registered capture-phase `mousedown`, `touchstart`, `touchmove`, `keydown` (`Escape`), `window` `scroll`, and `dmi_close_all_dropdowns` listeners, all cleaned up on close/unmount.
  - Added `getClientRects().length > 0` visibility guard in outside-pointer/touch handlers so duplicate hidden responsive instances (such as mobile vs desktop headers in `StudentShell`) do not prematurely close an open visible menu.
  - Dispatched `dmi_close_all_dropdowns` when opening so only one dropdown (profile menu or notification bell) stays open at a time.
  - Automatically closes on `pathname` changes, selecting Profile / menu items, clicking Sign Out, and resets controlled open state on unmount.

### 2. Notification Navigation & Dropdown Behavior (`src/components/ui/NotificationBell.jsx`, `src/components/ui/DropdownMenu.jsx`)
- **Root Cause:**
  - `NotificationBell` routed non-complaint notifications with `passId` unconditionally to `/student/passes/${notif.passId}` regardless of authenticated user role (causing unauthorized/incorrect navigation for Staff, HOD, Warden, and Correspondent), ignored registration/allocation, letter, announcement, and gate/security notification types, and lacked non-student fallback routes.
  - `DropdownMenu` closed on *any* `window` scroll event (including scrolling inside the notification dropdown itself) and lacked an `Escape` key or outside `touchmove` handler.
- **Fix Implemented:**
  - Added `resolveNotificationHref(notif, rawRole)` in `NotificationBell.jsx` to map `complaint*`, `registration`/`allocation`, `letter`, `announcement`, `gate_`/`security`, and `pass_`/`emergency` notifications to valid role-appropriate routes (`/student/...`, `/warden/...`, `/staff/requests`, `/hod/requests`, `/correspondent/...`) with role-safe fallbacks (`ROLE_FALLBACK_ROUTES`).
  - Added `navigatingRef` debounce guard in `handleNotificationClick` to prevent duplicate navigation on rapid clicks, dispatches `dmi_close_all_dropdowns` to close the menu immediately, and marks unread notifications as read.
  - Updated `View all notifications` link in `NotificationBell.jsx` to close the dropdown on click.
  - Updated `DropdownMenu.jsx` to close on `Escape` and outside `touchmove`, while ignoring `scroll` events originating inside `menuRef.current` so long notification lists can scroll smoothly.

### 3. Mobile Sidebar Background Scroll Lock (`src/hooks/useBodyScrollLock.js`, `src/components/layout/DashboardShell.jsx`, `src/components/layout/StudentShell.jsx`)
- **Root Cause:** Neither `DashboardShell` nor `StudentShell` locked document/body scrolling or handled `Escape` when `isMobileOpen` was `true`, allowing background page scrolling and touch pass-through behind the mobile drawer.
- **Fix Implemented:**
  - Created `useBodyScrollLock(isLocked, allowedScrollRef, onEscape)` in `src/hooks/useBodyScrollLock.js`.
  - When `isMobileOpen` is `true`, locks `html` (`overflow: hidden`, `overscrollBehavior: none`) and `body` (`position: fixed`, `top: -${scrollY}px`, `overflow: hidden`), compensates `paddingRight` for scrollbar width to avoid layout shift, blocks background `touchmove` outside `mobileDrawerRef` (while allowing scrolling inside the drawer when overflowing), and closes on `Escape`.
  - Restores exact original inline styles and `window.scrollTo(0, scrollY)` when closed or unmounted.
  - Wired `useBodyScrollLock`, `mobileDrawerRef`, `overscroll-contain` on the drawer container, `touch-none` on the backdrop, and `prevPathname` state reset into both `DashboardShell.jsx` and `StudentShell.jsx`.

---

## Files Modified / Created
- `src/components/layout/AccountMenuDropdown.jsx`
- `src/components/ui/DropdownMenu.jsx`
- `src/components/ui/NotificationBell.jsx`
- `src/hooks/useBodyScrollLock.js` (new)
- `src/components/layout/DashboardShell.jsx`
- `src/components/layout/StudentShell.jsx`

---

## Verification Results

| Check | Status | Details |
| --- | --- | --- |
| ESLint (`bunx eslint` on all 6 touched files) | **PASS** | Exited with code `0` (`0 errors`, `18` pre-existing `@typescript-eslint/no-unused-vars` warnings in `DashboardShell.jsx` and `StudentShell.jsx`). |
| Production Build (`bun run build`) | **PASS** | Exited with code `0` after final edits (`Compiled successfully in 5.2s`, `Finished TypeScript in 5.5s`, `71/71` static pages generated). |
| Live Browser / Mobile Touch Gesture Verification | **BLOCKED** | Interactive desktop/mobile browser gesture testing (outside tap, swipe, Escape key, live role notification clicks, and mobile drawer touch pass-through) was not executed in this CLI pass. |
