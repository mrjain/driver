# Steady — Drive Like the Water Stays in the Glass

A driving-quality tracker inspired by the old instructor's trick: put a glass
of water on the dash — if the water never leaves the glass, you pass.

Steady renders that glass of water on your phone screen and drives it with
your phone's real accelerometer. Brake too hard, floor it, or take a corner
too fast, and the water sloshes — push past the comfort threshold and it
spills over the rim. Every harsh event costs points off your trip score.

## What it tracks

| Event | Trigger | Threshold |
|---|---|---|
| Hard brake | sustained longitudinal deceleration | 0.35 g |
| Rapid acceleration | sustained longitudinal acceleration | 0.30 g |
| Sharp turn | sustained lateral force | 0.35 g |
| Spill | water surface pushed over the rim | physics-based |

A force has to be sustained for 250 ms to count, so potholes and speed bumps
don't trigger false events. Each event type has a 3-second cooldown.

Trips start at a score of **100**; harsh events deduct points (scaled by how
far past the threshold the force peaked). At the end of the trip you get a
grade from A to F.

## How to use it

1. Serve the folder over **HTTPS** (motion sensors require a secure context).
   The easiest options:
   - Enable **GitHub Pages** on this repo, or
   - Locally: `npx serve .` and open via an HTTPS tunnel, or use
     `python3 -m http.server` on `localhost` (localhost counts as secure).
2. Open the page on your **phone**, mount the phone **upright on the dash**
   (portrait, screen facing you).
3. With the car stationary, tap **Start trip** — it calibrates for ~1 second
   to learn your mounting angle (iOS will ask for motion permission).
4. Drive. Keep the water in the glass.
5. Tap **End trip** for your score and grade.

No sensors handy? Tap **Demo drive** on a desktop to watch a simulated trip
with a rapid acceleration, a sharp turn, and a hard brake.

## How it works

- **`motion.js`** — listens to `devicemotion`, subtracts the calibrated
  gravity vector to get linear acceleration, and splits it into **lateral**
  (device x-axis) and **longitudinal** (horizontal axis perpendicular to
  gravity) components. GPS speed is used to auto-correct the forward
  direction if the phone is mounted backwards. `EventDetector` applies the
  sustain/cooldown logic shared with demo mode.
- **`glass.js`** — the water surface is a damped spring driven by the
  measured g-forces, so it sloshes and overshoots like real water. Spills
  are detected when the surface edge rides above the rim.
- **`app.js`** — trip lifecycle, scoring, and trip summary.

It's a PWA: installable to the home screen and works offline after the
first visit. A screen wake lock keeps the display on during a trip.

## Notes & limits

- Thresholds follow common telematics norms (harsh events ≈ 0.30–0.35 g);
  tune them in `motion.js` (`THRESHOLDS`).
- Calibration assumes the phone stays fixed in its mount for the trip;
  re-start the trip if you re-mount the phone.
- This is a coaching toy, not a certified telematics device. Don't interact
  with the phone while driving — glance at the glass, eyes on the road.
