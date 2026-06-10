/**
 * motion.js — reads the phone's accelerometer and separates the horizontal
 * forces into lateral (turning) and longitudinal (braking/accelerating)
 * components. EventDetector turns those forces into harsh-driving events,
 * and is shared by the real sensor path and the desktop demo mode.
 *
 * Assumes the phone is mounted roughly upright on the dash (portrait,
 * screen facing the driver). A short calibration on trip start captures
 * the gravity vector for that mounting angle; live readings are compared
 * against it to extract linear acceleration.
 */

const G = 9.81;

// Thresholds (in g) loosely based on telematics norms: comfortable driving
// stays under ~0.3 g; insurers commonly flag harsh events around 0.35 g+.
const THRESHOLDS = {
  hardBrake: 0.35,
  rapidAccel: 0.30,
  sharpTurn: 0.35,
};
const SUSTAIN_MS = 250;   // force must persist this long to count (filters bumps)
const COOLDOWN_MS = 3000; // min gap between events of the same type

/**
 * Detects harsh events from a stream of (lateral g, longitudinal g) samples.
 * Sustain + cooldown: the force must stay over the threshold for SUSTAIN_MS
 * (so a pothole doesn't count), and the same event type can't re-fire
 * within COOLDOWN_MS.
 */
class EventDetector {
  /** @param {(type: 'hardBrake'|'rapidAccel'|'sharpTurn', peakG: number) => void} onEvent */
  constructor(onEvent) {
    this.onEvent = onEvent;
    this.pending = { hardBrake: null, rapidAccel: null, sharpTurn: null };
    this.lastFired = { hardBrake: -Infinity, rapidAccel: -Infinity, sharpTurn: -Infinity };
  }

  feed(latG, lonG, now = performance.now()) {
    this._track('sharpTurn', Math.abs(latG), THRESHOLDS.sharpTurn, now);
    this._track('hardBrake', lonG < 0 ? -lonG : 0, THRESHOLDS.hardBrake, now);
    this._track('rapidAccel', lonG > 0 ? lonG : 0, THRESHOLDS.rapidAccel, now);
  }

  _track(type, magnitude, threshold, now) {
    const p = this.pending[type];
    if (magnitude >= threshold) {
      if (!p) {
        this.pending[type] = { since: now, peak: magnitude };
      } else {
        p.peak = Math.max(p.peak, magnitude);
        if (now - p.since >= SUSTAIN_MS && now - this.lastFired[type] >= COOLDOWN_MS) {
          this.lastFired[type] = now;
          this.pending[type] = null;
          this.onEvent(type, p.peak);
        }
      }
    } else {
      this.pending[type] = null;
    }
  }
}

class MotionTracker {
  /** @param {(latG: number, lonG: number) => void} onSample  smoothed forces, sensor rate */
  constructor(onSample) {
    this.onSample = onSample;

    this.gravity = null;        // calibrated gravity vector {x,y,z}
    this.calSamples = [];
    this.calibrating = false;

    this.latG = 0;
    this.lonG = 0;
    this.lonSign = 1;           // flipped automatically using GPS speed trend

    this.speedKmh = null;
    this._lastSpeed = null;
    this._geoWatch = null;
    this._handler = (e) => this._onMotion(e);
  }

  /** Request sensor permission (iOS requires a user gesture) and start. */
  async start() {
    if (typeof DeviceMotionEvent !== 'undefined' &&
        typeof DeviceMotionEvent.requestPermission === 'function') {
      const res = await DeviceMotionEvent.requestPermission();
      if (res !== 'granted') throw new Error('Motion permission denied');
    }
    if (!('DeviceMotionEvent' in window)) {
      throw new Error('No motion sensors on this device');
    }

    // Calibrate: average ~1s of readings while the car is still.
    this.calibrating = true;
    this.calSamples = [];
    window.addEventListener('devicemotion', this._handler);
    this._startGPS();

    await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => {
        if (this.calSamples.length === 0) {
          this.stop();
          reject(new Error('No sensor data — try this on a phone, or use Demo drive'));
        } else {
          this._finishCalibration();
          resolve();
        }
      }, 1200);
      this._calDone = () => { clearTimeout(deadline); resolve(); };
    });
  }

  stop() {
    window.removeEventListener('devicemotion', this._handler);
    if (this._geoWatch !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(this._geoWatch);
      this._geoWatch = null;
    }
    this.gravity = null;
    this.latG = 0;
    this.lonG = 0;
  }

  _startGPS() {
    if (!('geolocation' in navigator)) return;
    this._geoWatch = navigator.geolocation.watchPosition(
      (pos) => {
        const s = pos.coords.speed; // m/s or null
        if (s === null || Number.isNaN(s)) return;
        const kmh = s * 3.6;
        // If GPS says we're speeding up but the phone reads "braking",
        // the assumed forward direction is backwards — flip it.
        if (this._lastSpeed !== null && kmh - this._lastSpeed > 4 && this.lonG < -0.1) {
          this.lonSign *= -1;
        }
        this._lastSpeed = kmh;
        this.speedKmh = kmh;
      },
      () => {}, // GPS is optional; ignore errors
      { enableHighAccuracy: true, maximumAge: 1000 }
    );
  }

  _onMotion(e) {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x === null) return;

    if (this.calibrating) {
      this.calSamples.push({ x: a.x, y: a.y, z: a.z });
      if (this.calSamples.length >= 60) this._finishCalibration();
      return;
    }
    if (!this.gravity) return;

    // Linear acceleration in the device frame (valid while the mount
    // orientation stays fixed, which is the dash-mount assumption).
    const lin = {
      x: a.x - this.gravity.x,
      y: a.y - this.gravity.y,
      z: a.z - this.gravity.z,
    };

    // Device x-axis is across the screen -> lateral in an upright mount.
    const rawLat = lin.x / G;

    // Forward axis: horizontal direction perpendicular to both the device
    // x-axis and gravity, i.e. normalize(cross(xAxis, gravity)).
    const f = this._forwardAxis();
    const rawLon = this.lonSign * (lin.x * f.x + lin.y * f.y + lin.z * f.z) / G;

    // Light exponential smoothing to cut sensor noise without hiding events.
    const alpha = 0.25;
    this.latG += alpha * (rawLat - this.latG);
    this.lonG += alpha * (rawLon - this.lonG);

    this.onSample(this.latG, this.lonG);
  }

  _finishCalibration() {
    const n = this.calSamples.length || 1;
    const sum = this.calSamples.reduce(
      (s, v) => ({ x: s.x + v.x, y: s.y + v.y, z: s.z + v.z }),
      { x: 0, y: 0, z: 0 }
    );
    this.gravity = { x: sum.x / n, y: sum.y / n, z: sum.z / n };
    this.calibrating = false;
    if (this._calDone) this._calDone();
  }

  _forwardAxis() {
    const gv = this.gravity;
    // cross([1,0,0], g) = [0, -g.z, g.y]
    const fx = 0, fy = -gv.z, fz = gv.y;
    const len = Math.hypot(fx, fy, fz) || 1;
    return { x: fx / len, y: fy / len, z: fz / len };
  }
}

/**
 * DemoDriver — synthesizes a short "drive" (acceleration, cruising, a sharp
 * turn, a hard brake) so the app can be tried on a desktop with no sensors.
 */
class DemoDriver {
  constructor(onSample) {
    this.onSample = onSample;
    this.timer = null;
    // [duration s, lateral g, longitudinal g] — a scripted trip.
    this.script = [
      [2.0, 0.00,  0.00],  // sitting at a light
      [2.5, 0.00,  0.22],  // gentle pull away
      [3.0, 0.10,  0.00],  // easy right curve
      [2.0, 0.00,  0.45],  // floor it (rapid accel!)
      [3.0, 0.00,  0.00],  // cruise
      [2.5, 0.50,  0.00],  // sharp turn!
      [2.5, -0.12, 0.00],  // gentle left
      [2.0, 0.00, -0.55],  // slam the brakes!
      [3.0, 0.00,  0.00],  // recover
    ];
  }

  start() {
    let idx = 0, elapsed = 0;
    const dt = 1 / 60;
    this.timer = setInterval(() => {
      const seg = this.script[idx % this.script.length];
      elapsed += dt;
      if (elapsed >= seg[0]) { elapsed = 0; idx++; }
      // Ease segment transitions and add a touch of road noise.
      const ramp = Math.min(1, elapsed / 0.4);
      const noise = () => (Math.random() - 0.5) * 0.03;
      const cur = this.script[idx % this.script.length];
      this.onSample(cur[1] * ramp + noise(), cur[2] * ramp + noise());
    }, dt * 1000);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    this.onSample(0, 0);
  }
}
