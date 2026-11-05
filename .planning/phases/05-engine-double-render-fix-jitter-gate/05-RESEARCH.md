# Phase 5: Engine double-render fix + jitter gate — Research

## Summary

`rebuild` in `src/main.ts` registers `render` twice: once via `onFrame: render` and again via `player.subscribe(render)`. Every emit calls render twice → duplicate IndexedDB writes / sync queue entries on pause. Fix: remove `player.subscribe(render)`.

## Key findings

- `createPlayer` emits to `onFrame` then subscribers. Having both doubles render.
- Playwright gate `verify-rsvp.cjs` selectors partly stale (`.play-toggle` no longer exists; play state lives on `body.is-reading`). Pivot selector `.rsvp-viewport__cell--pivot` is current.
- Jitter gate cannot run on this host (needs dev server + browser) but script updated.

## Risks

- Removing subscribe must not break other subscribers (only render was subscribed here). Check no other subscribe(render).EOF
echo done
