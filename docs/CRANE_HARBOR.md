# Harbor model upgrade — unreleased

Visual-only follow-up to the early Crane build. The renderer now constructs a concrete/steel quay with slab joints, a safety-painted water edge, outboard mooring bollards, rubber fenders and steel mounts. The two original pickup pads are separately outlined and labeled A/B.

The ship has a faceted, flared hull, pointed bow, beveled stern, lower-hull/waterline bands, a foredeck winch/anchor, and an aft accommodation block with wrap-around bridge windows, funnel, radar/mast and navigation-color details. Painted container-bay guides and a boundary stripe identify the original loading deck. Bays are visual guides; placement and stacking rules remain unchanged. Decorative containers were deliberately not added to the working deck, so visible cargo still corresponds to actual manifest bodies.

The dock/deck tops, pickup footprints/centers, water elevation, crane interaction, generated routes/reference targets, collisions, timers and loading predicate remain unchanged. Raised harbor fittings lie outside the playable dock/deck footprints. The model is locally generated low-poly Three.js geometry, with repeated details instanced and disposed on round/mode changes. No new assets, packages or runtime services.

Validation: 216 unit/API tests passed, including a model-boundary regression over multiple generated jobs that checks exact playable surfaces, unchanged pad dimensions/centers, outboard raised fittings and immutable course data. Crane browser walkthrough checks physical loading, day/night/QR, phones/Host/admin, repeated-round cleanup and switching back to Cart. Browser emulation is not a physical device/display performance claim.

To see it: refresh the review viewer and use Reset view. Drag to orbit around the bow, aft bridge and quay water edge; scroll to inspect the fenders and mooring fittings. Pickup pads A/B and the bay-marked loading deck are the same gameplay areas. Join from the unchanged QR/phone controls and load cargo normally. Every fourth automatic ship is dark; the saved game is not reset for a lighting demonstration.

[Synthetic day view](images/crane-harbor.png) · [Synthetic night view](images/crane-harbor-night.png).

The isolated preview remains separate from production. Publication and production deployment still require explicit owner approval.
