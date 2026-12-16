# CoLab canvas replay index

Run `pnpm check:canvas` locally and in CI. The [suite map](canvas-suite.md) lists the executable checks, evidence files and remaining reviewer judgments for each report.

Use this with the [release checklist](canvas-regression-checklist.md). Each row names the closest automated check and the evidence the reviewer still has to collect. Keep **one result per case and matrix cell**, including failures, skips and missing evidence. The historical observations below expire on any change of build, fixture, profile or inputs.

## Reproduce the checks

Start in a disposable checkout with dependencies installed, an unused local port and `CHROME` pointing at the approved executable. Record the product revision and any test-only patch separately. Run one browser at a time. The fixture runner clears its work directory and loads **source**. Keep its printed output directory and logs. Confirm every expected filename actually ran, since the filters are substring matches.

```sh
pnpm build
pnpm check:browser collection-frame-scrollbars
pnpm check:browser collection-inspect collection-title-inspection collection-comment-handoff collection-viewport-menu
pnpm check:browser collection-live-inspect
pnpm test
pnpm lint
pnpm typecheck
COLAB_GUIDANCE=1 pnpm check:browser
node scripts/verify-overview.mjs
```

The first two browser commands isolate the disputed assertions. Keep the full run even if the focused runs succeed. Guidance and tour can silently exit without the flag. The overview probe creates a separate temporary project. For the next probes set `PORT` to a disposable candidate with verified served bytes, `A` to the matching signed 19-item row and `B`, `C` to distinct signed collections. Save each invocation's output and exit status separately. Keep the 26% reversal fixture visually varied.

```sh
PAN_VERIFY_HEADED=1 PAN_VERIFY_BURST=1 PAN_VERIFY_RETURN="$B" PAN_VERIFY_SCHEME=light PAN_VERIFY_ZOOM=0.523 node scripts/verify-overview-pan.mjs "$PORT" "$A"
node scripts/verify-collection-reversal.mjs "$PORT" "$A" "$B" "$C"
```

Repeat the burst for light and dark at both 0.523 and 0.26. Run the non-burst control without `PAN_VERIFY_RETURN` or `PAN_VERIFY_BURST`. These probes sample browser state. Pair them with the checklist’s independent first-paint filmstrip, input and presentation timestamps. Two round trips to B cannot stand in for a five-collection return.

### PAN-04 and LIVE-01

Use a disposable copy of the actual Landing Pages manager, its local signed regional provider and the verified Brave executable. The script opens a fresh offscreen browser at 1680 × 1030 with DPR 2. It blocks external requests and review writes. Set `OUT` to an existing private directory outside the checkout. The evidence includes story pixels. Use a new directory per run.

```sh
verify_colab_visual() {
  EVIDENCE="$OUT/$1-$2-$4" node scripts/verify-visual-continuity.mjs "$PORT" "$@"
}
verify_colab_visual mixed 7166 .523 light
verify_colab_visual mixed 990 .94 dark
verify_colab_visual cold 316 .87 dark
verify_colab_visual fixed 428 .26 light
verify_colab_visual live 7166 .60 light
verify_colab_visual live 7166 .60 dark
verify_colab_visual photo 7166 .26 dark
```

The seed determines burst sizes, cadence and pointer positions. The camera determines the edge stopping step. `report.json` records exact inputs, transforms, observable frame eligibility, image keys, strip dimensions, decode/revoke times, placeholder ownership, document IDs, wheel timing and a JS heap sample. `pixels.json` links each crop to its JPEG number and stamped preview sample. Inspect the first bad JPEG and both neighbors. The stamp distinguishes inactive collections and tracks the final camera after an animation callback. This fixture's gray and ContextScreen white checks sample interior pixels. Review narrow slivers, white story backgrounds, other collections, actual display cadence and physical gestures separately. Use the fixed-zoom probe above for native strip coverage. In the 19-item pressure case compare retained documents and CSS area as well as decoded images. CSS area and JS heap do not measure total renderer memory.

## Evidence map

The stage observations refer to the isolated **c2ff2cd** stage reviewed here. This is a partial audit, with no release sign-off. “Open” means no matching proof in the reviewed receipts. The mechanical column uses suffixes of `scripts/check-collection-*.mjs`, names of standalone probes above or unit test filenames. The final column describes required additional evidence. Keep the complete criteria in the checklist.

| Case    | Mechanical starting point                          | Observed on stage                                          | Still required                                                                                                                    |
| ------- | -------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| OPEN-00 | overview, direct manager and preview               | Partial, both dry profiles and an idle visit with 19 ready | Verify actual review bytes, cold and idle visible manager and deep link, recovery                                                 |
| OPEN-01 | frame-geometry, paused                             | Partial, dark hold, abort and 1200 × 73 retry ready        | Hold the visible child, let an offscreen image win, capture bounds, error and timeout                                             |
| OPEN-02 | manual, progress timeline                          | Partial, dark 43–100 then retry 93–100                     | Record flush blue line from 0 through 100, failure, warm absence and toolbar                                                      |
| OPEN-03 | reversal, return                                   | Partial, settled and interrupted switches                  | Time sidebar acknowledgment, inert old view and first usable destination pixels cold and warm, including the reported 1.2 s stall |
| PAN-01  | burst, gestures                                    | Partial, 45 re-entries per theme at 0.523                  | Match every prior paint to first re-entry in both directions, all 19, both paths                                                  |
| PAN-02  | burst, strip-window.test.ts, paused-return.test.ts | Open for controlled boundaries                             | Step over each band and retention edge, then reverse with delayed admission and pressure                                          |
| PAN-03  | gestures, live-zoom                                | Open for physical input                                    | Trace actual trackpad and drag, frame intervals, response, document starts and cancellation                                       |
| PAN-04 | verify-visual-continuity.mjs mixed, cold, fixed | Run for each candidate | Review seeded first failures and compare physical trackpad motion |
| PIX-01  | burst, photo-density.test.ts                       | Partial, regional zoom and scroll captures                 | Compare center and both edge crops at exact DPR, including 200 CSS px at 2×                                                       |
| PIX-02  | strip-window.test.ts, asset-cache.test.ts          | Partial, layered image dimensions                          | Verify visible source coverage, strip joins and delayed, failed and reversed upgrades at each boundary                            |
| PIX-03  | signature.test.ts, globals.test.ts                 | **Failed** PIX-03-MEDIA below                              | Change one identity input at a time including revision, verify rejection, replacement and recovery                                |
| PIX-04  | [frame-scrollbars](../../scripts/check-collection-frame-scrollbars.mjs) | Required on every canvas jank check | Compare the same right-edge crop throughout the [frame scrollbar replay](#pix-04-frame-scrollbars) |
| PIN-01  | inspect, comment-handoff                           | Open                                                       | Check immediate point, focus, clipping, rejected pick and no unintended Live across all collections                               |
| PIN-02  | comment-handoff, canvas-comments                   | Open                                                       | Save before and after delayed DOM, check visible acknowledgment and exact normalized pin through hydration                        |
| PIN-03  | comments-fixes, focus-thread                       | Open                                                       | Release old success and failure after another draft opens, verify recovery and recipient                                          |
| PIN-04  | comments-reload, threads                           | Open                                                       | Compare disposable persisted data across all collections, reply, resolution and original thread                                   |
| PIN-05  | [pin-point](../../scripts/check-collection-pin-point.mjs), [pin-still](../../scripts/check-collection-pin-still.mjs) | Open | Verify picked image pixel through posting, both paint orders, edge placement, zoom, reattachment and reload |
| RET-01  | burst with return, return, keep-alive.test.ts      | **Strict host check failed** at 0.523                      | Repeat with user state and recipients below, include first and settled crops on every return                                      |
| RET-02  | asset-cache.test.ts, photo-density.test.ts         | Open for controlled residency                              | Seed compact, full, stronger, bytes-only and missing-strip states independently, hold fresh detail                                |
| RET-03  | reversal                                           | Partial, interrupted routes sampled                        | Verify actual click spacing and cancellation phase, late B, same-target repeat and all input recipients                           |
| RET-04  | frame-links, return                                | Partial, one Back/Forward trace                            | Separate story return, native history, reload, reduced motion and dark full-surround capture                                      |
| RET-05  | paused, live-inspect, inspect                      | Open                                                       | Separate frozen comment and explicit Live below, serialize boots, cancel, refresh and trigger targeted and unknown HMR            |
| LIVE-01 | verify-visual-continuity.mjs live, photo | Run for each candidate | Inspect each handoff and use the real child after the click |
| RET-06  | guidance, tour                                     | Open                                                       | Time the five real stops, skip, reverse, pin landing and thread identity                                                          |
| KEY-01  | title-inspection, inspect, live-inspect            | Open                                                       | Run both title I paths below, then verify Tab, other shortcuts and editor ownership after reversal                                |
| KEY-02  | select, canvas-width, canvas-height                | Open                                                       | Repeat grip, Escape and blank click, inspect cursor and edge hits on a small control                                              |
| SIZE-01 | viewport-menu, viewport-reflow, viewports, undo    | Open                                                       | Replay width and return below, then 375/768/1200 with pin, title, camera and undo                                                 |

## Checks that need separate verdicts

### PIN-03 Inline replies

Run `pnpm check:browser collection-reply-retention` in a disposable checkout. Type a multiline reply, close Comments and visit five other collections through the manager. Verify the first page left the DOM. Return and compare both the inline and pin fields, a second thread and the same thread ID in another collection. Clearing text discards that buffer. Navigation alone never writes a reply.

Hold a send through eviction. The buffer stays read-only until confirmed or failed. Fail it and return again to verify editable text and visible feedback. Repeat with success while away, a dropped acknowledgement after a write and an echo arriving after timeout and a newer edit. Compare saved IDs as well as text. Identical intentional messages have different IDs. An unchanged retry reuses its ID. Reject a duplicate, a false success, stolen focus or loss of the newer edit.

### PIX-04 Frame scrollbars

1. Run `pnpm check:browser collection-frame-scrollbars` on every candidate and jank check. Confirm that a fixed frame reserves a native scrollbar. Default headless settings can hide the defect. The fixture checks 1200 px at 78.5% and DPR 2, 768 px at 100% and DPR 1, and 375 px at 112.5% and DPR 2. Repeat on an overlay-scrollbar profile.
2. Through the manager, open UI Tests and compare the 1200 px page with Home and UI Review. Start on an available still, cross its detail threshold and inspect the top-right corner by Sign up as the real paused document takes over. Toggle Live, pause, pan away and return. Repeat at tablet and phone widths with a fractional camera origin. Record the entire transition and the bottom edge.
3. Record frame width, document client and scroll dimensions, final content bottom and any intentional gutter. A plain auto-height page must fill its CSS width and contain the complete last row without an extra track on either axis. Reject even a transient visible strip, size jump or clip. A 15 CSS px gutter appears about 24 physical pixels wide at 78.5% and DPR 2. Check that a fixed frame and its inner panel still scroll to their ends in Live, and that story-defined gutters remain intact.

### PIX-03-MEDIA

Run this fast reproduction on every candidate alongside the other PIX-03 changes. Use one preview document, a verified dual-profile signed provider, normal motion, DPR 2, 1680 × 1030, the 19-item row at 0.523 and visible patterned text. Keep the manager theme, viewport, camera and device scale fixed during media changes. Change browser `prefers-color-scheme` in place. Verify the actual media query and eligible render keys in the preview.

1. Start light. Verify the crops and signed layers of four visible bodies. Reproduce the mixed-source precondition by withholding one focal item's requested detail during zoom out to about 0.317216. Let that item fall back to a real preview. Restore requests and zoom back to 0.523. Record the resulting paths. Run a separate control without the induced miss.
2. Start a filmstrip and event trace **before** the switch. Mark the media change and the preview’s observed change separately. Switch to dark. For each already painted body record the last valid crop, invalidation, request or decoded reuse, readiness, first replacement paint and input handoff. Inspect the first samples, the 100 ms region and every subsequent presentation through settlement. Capture geometry, foreground color and a recognizable feature, including the three former stills.
3. Change back to light in the same document. Prove that eligible signed sources are reconsidered and reused or fetched, decoded and painted. Record whether a remaining real surface has a legitimate reason such as explicit Live or a profile mismatch. A cache hit may generate no request. Repeat the reverse before dark has settled, then release delayed dark completions.
4. Fail any blank, near-flat substitution, layout jump, wrong-theme current asset, stale ownership or failure to readmit eligible assets. The intent and render revision change immediately. Keep coherent outgoing content inert and identified as outgoing until a matching trusted target or truthful real stand-in paints. A stale completion cannot take ownership. Check boot serialization separately. Do not require 19 real frames.

The c2ff2cd mixed-source trace lost three sources about 28 ms after the dark phase began. The first dark capture near 100 ms was nearly flat. The filmstrip review placed real content at roughly 557, 1054 and 1492 ms. The first corresponding real-ready samples were at 566, 1056 and 1495 ms. No signed readmission or new asset request appeared during the roughly 2.54 s light-return observation. These times locate the failure in the recording and are **not** allowed gaps or latency budgets. Preserve the trace, manifest, network events and warm, first and settled crops for both directions under this proof ID.

### PIN-02-POINT

Use a disposable 800 × 600 story, zero scroll, DPR 2, 50% canvas zoom and an unscaled preview. Put a single named button at (145, 413), size 165 × 60, in both the signed still and the frozen story. Hold only the child navigation in a fresh session. Verify the decoded image and comment layer share an inner 400 × 300 CSS rectangle. Record the outer iframe origin, borders, scroll, layer bounds and client dimensions at input. Start the filmstrip before double-clicking.

1. **Calibrate the driver.** Target the inner image at fractions (¼, ¾). Save the requested manager point, preview pointer events, trusted second click and `colab-image-draft` detail. The latter must equal the initiating click in preview client coordinates. For the unscrolled still compute each axis independently as `(clickClient - layerStart) × layerClientSize / layerRectSize`. Do not include the frame border or multiply by DPR. Align the camera so the target falls on an integer preview CSS point. With layer origin (46, 95), require click (146, 320) and story point **(200, 450)**.
2. **Repeat on a fractional grid.** Also exercise the original framing with layer origin (45.5, 94.5). Compare the old border-box target (145.25, 319.75), the inner target (145.5, 319.5) and the neighboring point (146, 320), all preview-local. An integer click at (145, 319) maps exactly to (199, 449), while (146, 320) maps to (201, 451). For browsers delivering fractional clicks use the actual event. Report driver quantization separately. Never accept a one-pixel error against the delivered point or substitute these probes for the aligned control.
3. **Post before paint.** Type, Escape, reopen the same draft with its text and focus intact, then submit once while the child is still held. Match the single `addThread` request ID and success response. Compare the exact story, item, author, text, type and coordinates with the file and reopened thread. Verify one attached marker from draft through echo, release, child paint and reopen. Project the SVG tip (10, 24) through its screen transform and compare it to the delivered click, including when the marker rotates. Check actual marker pixels as well as geometry. After reload use the new transform to project the same stored point. Record any gap, duplicate, drift, unexpected Live or late rewrite.
4. **Reverse the order.** Release the same child before submit. Verify exact URL, viewport, zero scroll and painted button under the point. Require the unique selector to resolve to that button with matching story, role, name, text and element identity. The draft points to the click. The posted element pin stays at the picked point (200, 450) on that button. Only legacy anchors without a picked point use the upper-right corner (310, 413). Reopen and reload with the same ID and semantic anchor. A coordinate-only match cannot satisfy this branch.

Keep the event trace, channel pair, file snapshots, marker samples and visible crops for both orders. Animation-frame samples alone cannot establish continuous display between screenshots.

### Frozen comment, explicit Live and keyboard inspection

1. Start with a ready paused child and a frozen sibling. Record the child document, scroll and camera. Double-click a target. Verify a focused, correctly anchored draft, one inspection, unchanged paused document and zero Live starts. Cancel just the editor.
2. With inspection still active, click the **Live** button on that item. Only now wait for its matching Live child and actual interactive pixels. Check sibling, scroll, camera, running animation, Escape, text input and Pause. The original c2ff2cd `live-inspect` waits for Live immediately after double-click. Preserve that failure and record the explicit-action rerun separately. Check the script revision before interpreting a timeout.
3. In a fresh paused state with no inspection, focus the title and press **I**. Expect Live inspection. Press **I** again to exit inspection while Live remains. Separately double-click a paused child, Cancel, confirm frozen inspection is still active, then press title **I** once. This explicit title action must start Live inspection too. On c2ff2cd it exits frozen inspection instead. The subsequent change in c62cb1c targets this branch and needs fresh proof. Record focus, mode and starts at each step. A successful button click cannot clear the keyboard case.

### RET-06-SESSION

Use the [ordered foreground session](../../src/guidance/session.ts) on a disposable guide-enabled build. Prepare synthetic collections `tour-one` and `tour-two` with open pins one and two in the first and three and four in the second. Include a deep pin outside the ordinary frame overview. Begin on the first collection. Use one foreground process for the entire sequence, with `PORT` set to the disposable server.

```sh
COLAB_GUIDANCE=1 node dist/guide.js "$PORT" tour-session tour-one pin-one,pin-two tour-two pin-three,pin-four
```

Send each line only after the previous acknowledgement. Turn 4 is a negative control. The confirmed cursor stays on pin two and the sequence number is consumed. Do not issue separate raw cross-collection show commands.

```jsonl
{"seq":1,"action":"show","pin":"pin-two"}
{"seq":2,"action":"next","from":"pin-two"}
{"seq":3,"action":"previous","from":"pin-three"}
{"seq":4,"action":"show","pin":"pin-four"}
{"seq":5,"action":"next","from":"pin-two"}
{"seq":6,"action":"next","from":"pin-three"}
{"seq":7,"action":"previous","from":"pin-four"}
{"seq":8,"action":"previous","from":"pin-three"}
{"seq":9,"action":"end"}
```

- Require the two consecutive forward moves to show three then four. Each accepted transfer must have a verified source, one active canvas and a visible matching pin and outline. Log preview identity, selection, focal coordinates and camera on each stop. Compare the camera when revisiting the same active stop. Record command acknowledgement separately from actual usable paint.
- For a single-step skip, start a fresh session with the second list ordered `pin-four,pin-three`. Show two, advance to four, reverse to two and repeat that crossing. For five open stops, create a separate six-pin fixture with three already resolved. Traverse one, two, four, two, four, five, six, five, four. Verify the skipped stop never claims focus.
- Press Escape and attempt another previous move from four. Require rejection without camera movement or a returning overlay. End the session. Separately exercise native Back and Forward and a direct frame link. Record restored frame, deep-pin visibility and document replacement independently.

The d47a55f and c2ff2cd fixture runs each confirmed 21 moves. Back and Forward after Escape selected the expected frames but left the deep pin offscreen. Keep the full RET-06 case open for history, still-to-child paint, real timing and review persistence. This replay makes no changes to existing threads.

### KEY-02-EDGE

Run [collection-gestures](../../scripts/check-collection-gestures.mjs) at DPR 1 on the disposable 1440 × 900 fixture. Both checks failed on the separate c2ff2cd fabricated run. Keep the JSON geometry, edge screenshot, cursor states and assertion log. Repeat at zoomed scales and on small controls near the bottom and corner for manual coverage.

1. Focus the move grip, press Right and Shift+Down. Verify the item moves by (10, 50) and the camera stays put. Press Escape, hover the paused body and immediately Space-drag by (64, −40) with no intervening click. Require released grip focus, no focus jump to the whole canvas, grab then grabbing then default, exact camera travel within 1 CSS px and no item movement. Check Live text entry and keyboard button activation separately.
2. At 100% zoom place a Live button 2 CSS px from the iframe’s right edge, 3 px from the top. At vertical center press 2 px inside the button’s right edge, **4 px inside the frame**. Verify the parent hit is the iframe and the child hit is the button. Require one activation, no draft, resize or camera movement, then exactly one further activation on Space.
3. Press the center of the full 12 screen px exterior width rail and drag outward. Require a width preview and no child activation. Escape must restore the previous width. Retain the keyboard slider and drag checks in `collection-canvas-width`.

### KEY-02-GUTTER

Run [collection-resize-gutters](../../scripts/check-collection-resize-gutters.mjs) with KEY-02-EDGE and KEY-02-SNAP. Repeat on a disposable copy of the signed 19-item row in dark mode at DPR 2, normal motion, 1680 × 1030 and Fit (0.1). Start cold. Preserve the review digest.

1. Abort only the first Marketing Header desktop iframe document in the test browser. Wait for its 1200 × 73 CSS px error body beside the tall Enterprise frame. Record the camera and rectangles in one coordinate system. At this scale a 40-unit gap is four CSS pixels. At Retry’s center record the manager hit, preview hit stack and nearest owning item before any attempted click. A neighboring width or corner handle above the button fails even if a later zoom makes Retry usable.
2. Click Retry once without forcing, moving the camera or changing selection in setup. Require one replacement document, the expected rendered child, identical body dimensions and no resize, draft or selection on the neighbor. Check every visible left and right body edge and every adjacent handle rectangle before and after. Preserve both crops and log all 19 source types.
3. Exercise a staggered row, a short neighbor below and flush edges. The outward grips must stay inside available space. Where there is no gap, a visible header grip must own its own center, accept keyboard width changes and leave the saved width untouched. At wide spacing check the full 12 px rail, Alt, Escape, pointer capture and 200% snap again. Check touch and keyboard access independently.

### KEY-02-SNAP

Run [collection-snap](../../scripts/check-collection-snap.mjs) alongside [viewport-menu](../../scripts/check-collection-viewport-menu.mjs). Keep three distinct outcomes.

1. Set the camera to (40, 40) on the collection URL without a selected frame. At 25%, 100% and 200%, measure the visible exterior width rail on item zero. Verify the center hits that rail in the manager and preview before pressing. Require a single pointer capture through release without cancellation. Moving the right edge four screen pixels past the other story’s right edge must snap it to world x=382 with a one-pixel guide. Check the guide disappears on release, and Alt bypasses snapping.
2. At 100% drag the same rail to a requested width of 417. Verify the temporary width snaps to 414, names Large mobile and remains 414 on release. With Alt it must stay 417. Independently choose Large mobile from the viewport menu and verify the saved choice, body and visible child at 414.
3. As a diagnostic control, leave item one selected before moving it below the fold or to (2000, 2000) and reload the selected link. The camera may correctly reveal that story. Log the resulting transform and actual hit target. A press outside the viewport gives no evidence of a resize. Preserve the failure and rerun from the intended unselected camera. Never force the click or change the Live control hit area to make the test pass.

### Responsive bodies and deferred children

In `viewport-menu`, keep the saved setting, body client width, screen rectangle, intersection, child width, document, story ID and readiness separate. Inspect the `SIZE-01` log with matching numbered layout, entry and settled images. For the 700 px grid and columns case, a missing child alone leaves the test incomplete. Require all three bodies at 700, every mounted child at 700 and every intersecting child ready with the expected content. Pan the initially clipped-out item into view and verify its own visible child at 700. Repeat for mixed widths, Auto and story overrides. Entry images follow a poll and can miss a transient. Capture the complete gesture separately, including the trip back to a previously painted body at unchanged width.

### Repeated sidebar returns

Run A B A, A B C A and A B C D E A in one settled sequence, sharing the ending A with the next start. Keep the existing strict host assertion. Record these outcomes independently before departure, on the first active sample, through every presented return frame and at rest.

- Track manager, outer document, host and child identities, navigation starts, same-key sources, actual decoded dimensions, matching crop, camera and visible bounds. Track ownership even while a cover is visible.
- Repeat once with an identifiable selection and once with an unsent disposable draft. Compare item, focus, draft digest, anchor, recoverability and persisted data before and after. Verify a single pointer, wheel and keyboard recipient with observable responses on the active surface and no parked response.
- Report a host replacement even if pixels match. A changed host alone does not establish user-visible loss. Missing state evidence keeps the case open. A blank, softer crop, lost state, unintended navigation or wrong recipient fails independently even with the same host.

## Scope of the historical receipts

The isolated build was `c2ff2cdfb14e1a2a96fe4ed3bccea71fb71fd92a`, 17-file SHA-256 `1b6ae109b37cb77084e9c5f42718a764c09f9a2f08ff739e682a659485108529`. Check each served digest separately. The staged row had **13 stills and six real-only items**, distinct from the original 14/5 report. The light and dark Brave runs used DPR 2 and normal motion.

- At 0.523 the burst logs sampled 890 light and 892 dark animation frames, each with 45 re-entries and two returns. Both reported zero warm soft samples and gaps. Preserve all cold and soft counts. These samples cannot exclude a missed presentation.
- At 0.1 the return evidence recorded 16 ready visible items. At 0.523 the two profiles each recorded four ready on first return samples, unchanged sampled camera and sources, one active owner and zero measured difference in the four selected grayscale crops. The original host survived step 2 and changed at steps 5 and 10. The captures omit draft, selection and actual event recipients.
- A low-resolution base layer can sit under a stronger detail layer. One 768 CSS px story at 0.523 showed an 85 px base and an 807 px layer. Compare the visible region of the composite with the expected crop. Neither layer width alone proves the delivered quality.

Keep diagnostic fixture results, stage observations and actual review results in separate records. Never carry a result forward to a changed candidate.
