# Crane control polish — unreleased

Player feedback: the early controls felt unfinished. This update keeps the shared crane, physics, command API, cooldowns, authority and saved rounds intact while improving control presentation and feedback.

The phone now separates spatial travel, lift/alignment and cargo handling. Ship/Dock and Left/Right form a directional pad, with a reminder that camera orbit does not change world directions. Buttons show their selected units/degrees. Step sizes live in an expandable panel. Grab and Drop are distinct; known impossible actions (grabbing while holding, dropping an empty claw) are disabled. Touch targets, keyboard focus, pressed/sending feedback and the narrow-screen layout are explicit.

Both screens show readable machine states: waiting/countdown, ready to grab, empty, holding, moving, obstructed and paused. Action outcomes use plain language: attached, dropped/settling, queued, travel limit or alignment help. A ground marker clarifies the empty claw position and turns green when cargo is eligible. Phones refresh Crane state every 250–500 ms without overlapping requests. A pre-admission poll cannot roll back newer turn/receipt feedback. Rapid taps remain one submitted intention; cooldowns, uncertainty/retry handling and no offline queue remain enforced.

The viewer interpolates consecutive authoritative cargo/crane poses over at most 120 ms. Cargo, claw and cable use the same interpolation interval, with no prediction beyond the latest snapshot. Pauses, transport gaps and attempt/round changes snap to authoritative state. This changes presentation, not physics or motor speeds. Reduced-motion settings remove button movement/transition decoration.

## Test the experience

1. Refresh the isolated viewer and phone `/join`. Join two names; Host configures target 1 and starts.
2. Look for Ready to grab and the green claw marker. Tap Grab cargo: observe immediate sending/queued feedback, then Cargo attached. Rapid double taps must submit one command. Grab becomes disabled while holding.
3. Raise, travel toward the ship and rotate. Compare the spatial pad with the world direction labels; orbiting the camera must not change directions. Look for moving/holding feedback and smoother shared-screen motion.
4. Wait for swing, lower and Drop cargo. Observe the dropped/settling explanation and Loaded count. Drop is disabled once empty. Try a grab with no cargo beneath the claw and check the alignment guidance.
5. Expand Step sizes and change an unlocked value: button units update. Try Host/server locks and verify their explanations. Accepted actions still consume the ordinary personal cooldown.
6. Stop while moving; compare with Host Pause/Resume. Pause freezes exactly, resume does not replay old actions. Transfer Host and switch modes at permitted boundaries; Cart controls and saved progress remain available.
7. Check a narrow phone, keyboard focus and reduced motion; disconnect/reconnect without replaying presses.

Validation is recorded in CRANE_STATUS.md. Browser emulation does not establish physical phone/Safari/speaker quality. This remains an owner-review build: no merge, public release, registry push or production deployment before explicit approval.

[Synthetic shared-screen screenshot](images/crane-polish.png).
