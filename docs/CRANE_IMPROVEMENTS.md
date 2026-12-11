# Crane — prioritized improvement suggestions

Based on source at `063b5a4`, the desktop browser walkthroughs, and player feedback through the approved harbor/control direction. These are proposed additions, not implemented features; the impact ranking is a design judgment to validate with short crew playtests.

Keep the current low-poly harbor, dock-anchored crane, label-free 3D world, shared physics and working controls as the baseline. Existing sound, music, celebration, outline cues, reduced motion, seeded progression and retry/recovery systems provide foundations to extend. All suggestions fit the existing application and local SQLite architecture.

Ordered by expected player impact relative to effort, best value first. **Small** means a focused extension of existing state/presentation; **Medium** adds a feature across several components with focused integration tests; **Large** needs substantial rules, persistence, content or balancing work. Estimates include appropriate verification and documentation.

| Priority | Short title | What it would add | Effort |
| --- | --- | --- | --- |
| 1 | Make Settling → Loaded unmistakable | Extend the existing status/count feedback with a thin stability meter on the current footprint, a brief HUD confirmation when a container counts, and visible progress through the final two-second whole-ship hold. Drive these from authoritative stability data so disturbed cargo immediately loses progress, without adding floating text plaques. | Small |
| 2 | Distinct, informative crane sounds | Replace the currently identical grab/release tone with distinct latch and release sounds, and differentiate hoist, travel and rotation motor timbres. Build on the existing bounded audio engine, preserving independent effects/music controls, event deduplication and clean pause/disconnect behavior. | Small |
| 3 | One-click practice job | Add a Host preset for two containers and a generous timer using the existing setup controls, accompanied by a short grab → raise → travel → lower → drop checklist. Keep normal personal cooldowns and server locks, making the first successful load easier to reach without introducing a separate control scheme. | Small |
| 4 | A debrief that invites another round | Extend the existing loaded/lost/time result card with a meaningful verdict such as a clean finish or a near miss, a zero-loss badge, and a clear indication that the Host chooses what happens next. Emphasize the existing Retry/Next Ship actions in the authenticated Host result flow so a round ends with a clear next step. | Small |
| 5 | Crane-aware graphics quality | Extend the adaptive resolution/shadow policy, which currently operates only in VS, to Crane and offer a local manual quality choice. This would help shared-screen desktops with weaker graphics maintain readable motion while leaving simulation, collision geometry and input handling unchanged. | Small |
| 6 | Explain exactly why a grab is unavailable | Add a compact HUD readiness guide for horizontal alignment, claw height, yaw and obstruction, using server-derived diagnostics rather than the current broad no-target explanation. It would tell players which adjustment to make while preserving pickup tolerances and the uncluttered, text-free world. | Medium |
| 7 | Accessible cue options | Build on existing reduced motion with an independent steady-outline toggle, a high-contrast cue palette, and shape/icon distinctions in the HUD for ready, obstructed and settled states. Make important state changes understandable with sound muted and without relying on color alone. | Small |
| 8 | Purposeful camera presets | Add local overview, overhead-placement and quay-side camera presets alongside the existing orbit/zoom/reset controls. An explicit Focus Load action would help inspect clearance and stacking without automatic camera changes taking control away from the viewer. | Small |
| 9 | Show the crew's current action and queue | Extend the existing named command feed and queue count into a compact active-action display with a bounded preview of queued player/action pairs. Showing what is executing versus merely accepted would help groups coordinate around one crane and understand delayed actions without changing turn rules. | Medium |
| 10 | Optional desktop keyboard controls | Offer remappable, single-step keyboard commands through an explicitly joined player session, with a concise local key guide and safe handling of key repeat, text-field focus and window blur. Reuse guest authentication, context guards, retry receipts and personal cooldowns so keyboard control adds accessibility without creating an extra input privilege. | Medium |
| 11 | Mechanical animation and contact juice | Animate spreader twistlocks on attachment/release and winch drums during hoisting, with restrained contact sparks or dust only on meaningful impacts. Tie these cosmetic effects to actual state/events and preserve the authoritative cargo pose, existing movement speeds and reduced-motion behavior. | Medium |
| 12 | Local crew records and personal-best feedback | Persist best completion time and fewest losses for the same job and frozen rules, then show a small comparison in the debrief. Distinguish practice/admin-test runs and compare only compatible configurations, giving the crew a reason to replay a good seed without accounts or a global leaderboard. | Medium |
| 13 | Lightweight crew intention pings | Let enrolled players briefly mark a desired landing spot or suggest a next action before spending a turn. Use fading non-text markers and a bounded HUD acknowledgement with rate limits, extending existing social/reaction infrastructure without adding chat clutter or movement commands. | Medium |
| 14 | Optional precision-loading jobs | Add an advanced job type in which selected cargo must finish within designated bays, giving the currently decorative bay markings a rule-driven role in that mode. Keep ordinary free loading available and validate the complete manifest against controls, locks and timing; this needs new authoritative predicates, generation checks and recovery coverage. | Large |
| 15 | A small harbor career with earned cosmetics | Build on Next Ship and capped seeded difficulty with a finite set of shipment milestones and locally saved crane/ship liveries or other readable cosmetic rewards. A clear chapter end and earned unlocks would supply a longer-term goal, with Crane progression kept separate from existing Cart saves and rewards. | Large |

## Code basis

- [Crane rules, pickup eligibility, stability, generation and result data](../src/crane.mjs)
- [Current machine feedback and action outcomes](../src/crane-feedback.mjs)
- [Viewer cargo cues, footprint, camera and interpolation](../src/crane-view.mjs)
- [Bounded synthesized sound and existing Crane effect routing](../src/sound.mjs)
- [Current result card and celebrations](../src/celebration.mjs)
- [Existing adaptive quality policy and its VS-only guard](../src/render-quality.mjs)
- [Membership, hosting and crew authority](../src/competition-members.mjs)
- [Shared admission/context integration](../src/runtime.mjs) and [local persistence](../src/store.mjs)
