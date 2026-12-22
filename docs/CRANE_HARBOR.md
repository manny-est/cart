# Crane berth scene — unreleased

The harbor now uses a continuous land-backed quay with water confined to the berth side. The shore/apron continues behind and beside the original work area, with a quiet service lane providing scale. Concrete joints, safety edging, mooring fittings, fenders and the two outlined pickup staging pads remain; the dock has no floating text labels.

All world-space text plaques have been removed. During loading, available unloaded containers receive a restrained, 2.8-second breathing outline when the crane holds no cargo. Every availability outline hides while a load is attached. Reduced-motion viewers get a steady outline. These are visual cues, not new pickup permissions; server eligibility is unchanged.

The crane is a wharf-anchored cantilever gantry. Both portal frames and all four feet stand on land; braced outreach girders and stays span the berth above the vessel. Counterweights sit at the landward ends. The travelling crosshead and trolley retain the existing X/Z motion, hoist height and cargo pose. No vertical support stands on the ship.

The faceted ship, bow/stern, hull bands, aft bridge/windows, funnel/mast/anchor and painted cargo bays remain. Bays are paint, not constraints. Server physics, collision/support bounds, pickup pad dimensions/centers, targets, controls and saved geometry are unchanged. The extended land is background scenery, not a new gameplay area. Repeated structural members share/instance geometry and are disposed with the scene. No external assets, packages or services were added.

Validation: 218 unit/API tests pass. Geometry checks verify the water stops at the shore, land continues behind it, every gantry foot is landward, original loading/pad surfaces are preserved, and visual construction does not mutate course data. Cue checks cover breathing, held-load suppression, reduced motion and absence of text sprites. Desktop browser walkthrough verifies actual loading, day/night, scene cleanup and mode switching. This update changes no responsive/layout behavior.

To see it: hard-refresh the review viewer and use Reset view. Drag to orbit around the dock-side feet and outreach girders; scroll to inspect the ship and shore. Start a practice round and leave the claw empty to see the cargo outline, then grab a container to see the cue switch off. The saved game is preserved rather than reset for this demonstration.

[Synthetic empty-claw/day view](images/crane-harbor.png) · [Synthetic night view](images/crane-harbor-night.png).

The isolated review preview remains separate from production. Publication and production deployment still require explicit owner approval.
