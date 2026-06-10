/**
 * glass.js — renders the instructor's glass of water.
 *
 * The water surface is a damped spring driven by the measured horizontal
 * g-forces, so it sloshes with inertia like real water. When the surface
 * gets pushed past the rim, droplets spill out and a spill is reported.
 */
class WaterGlass {
  constructor(canvas, onSpill) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onSpill = onSpill || (() => {});

    // Spring state for the water surface tilt (radians) and slosh offset.
    this.tilt = 0;        // current surface tilt
    this.tiltVel = 0;
    this.slosh = 0;       // vertical bounce of the surface (px)
    this.sloshVel = 0;

    // Driving forces, set from sensor data each frame (in g).
    this.latG = 0;        // lateral (turns) — tilts the surface
    this.lonG = 0;        // longitudinal (brake/accel) — sloshes the surface

    this.droplets = [];
    this.spilling = false;       // edge-trigger so one spill = one event
    this.lastTime = null;

    // Glass geometry (canvas units).
    const w = canvas.width, h = canvas.height;
    this.glass = {
      cx: w / 2,
      top: h * 0.18,
      bottom: h * 0.88,
      topHalfW: w * 0.26,
      bottomHalfW: w * 0.20,
      waterLevel: 0.18,   // fraction from the top of the glass to the surface
    };

    this._frame = this._frame.bind(this);
    requestAnimationFrame(this._frame);
  }

  /** Feed live g-forces (called from the motion sampler). */
  setForces(latG, lonG) {
    this.latG = latG;
    this.lonG = lonG;
  }

  _frame(t) {
    if (this.lastTime === null) this.lastTime = t;
    const dt = Math.min((t - this.lastTime) / 1000, 0.05);
    this.lastTime = t;

    this._physics(dt);
    this._draw();
    requestAnimationFrame(this._frame);
  }

  _physics(dt) {
    // Target tilt: water surface aligns perpendicular to total apparent
    // gravity, i.e. atan(lateral / 1g). Longitudinal force can't tilt the
    // surface in this front view, so it drives a vertical slosh instead.
    const targetTilt = Math.atan2(this.latG, 1);

    // Under-damped spring -> realistic slosh that overshoots and settles.
    const k = 60, damp = 6;
    const tiltAcc = k * (targetTilt - this.tilt) - damp * this.tiltVel;
    this.tiltVel += tiltAcc * dt;
    this.tilt += this.tiltVel * dt;

    const sloshTarget = Math.abs(this.lonG) * 90;
    const sloshAcc = k * (sloshTarget - this.slosh) - damp * this.sloshVel;
    this.sloshVel += sloshAcc * dt;
    this.slosh += this.sloshVel * dt;

    // Spill detection: how high does the surface edge ride up the glass?
    const g = this.glass;
    const surfaceY = g.top + (g.bottom - g.top) * g.waterLevel;
    const edgeRise = Math.abs(Math.tan(this.tilt)) * g.topHalfW + this.slosh;
    const overRim = (surfaceY - edgeRise) < g.top;

    if (overRim && !this.spilling) {
      this.spilling = true;
      this._spawnDroplets();
      this.onSpill();
    } else if (!overRim) {
      this.spilling = false;
    }

    // Droplet physics.
    for (const d of this.droplets) {
      d.vy += 900 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.life -= dt;
    }
    this.droplets = this.droplets.filter(d => d.life > 0 && d.y < this.canvas.height);
  }

  _spawnDroplets() {
    const g = this.glass;
    // Spill from the side the water is climbing toward.
    const side = this.tilt > 0 ? -1 : (this.tilt < 0 ? 1 : (Math.random() < 0.5 ? -1 : 1));
    const x = g.cx + side * g.topHalfW;
    for (let i = 0; i < 14; i++) {
      this.droplets.push({
        x: x + (Math.random() - 0.5) * 14,
        y: g.top + (Math.random() - 0.5) * 8,
        vx: side * (40 + Math.random() * 120),
        vy: -120 - Math.random() * 100,
        r: 2 + Math.random() * 3,
        life: 1.2 + Math.random() * 0.6,
      });
    }
  }

  _draw() {
    const { ctx, canvas, glass: g } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const surfaceY = g.top + (g.bottom - g.top) * g.waterLevel - this.slosh * 0.4;

    // Water body: clip to the glass shape, then fill below the tilted surface.
    ctx.save();
    this._glassPath();
    ctx.clip();

    const grad = ctx.createLinearGradient(0, surfaceY, 0, g.bottom);
    grad.addColorStop(0, 'rgba(58, 166, 255, 0.85)');
    grad.addColorStop(1, 'rgba(31, 99, 190, 0.95)');
    ctx.fillStyle = grad;

    const dxHalf = canvas.width;          // extend surface line past the glass
    const dy = Math.tan(this.tilt) * dxHalf;
    ctx.beginPath();
    ctx.moveTo(g.cx - dxHalf, surfaceY + dy);
    ctx.lineTo(g.cx + dxHalf, surfaceY - dy);
    ctx.lineTo(g.cx + dxHalf, canvas.height);
    ctx.lineTo(g.cx - dxHalf, canvas.height);
    ctx.closePath();
    ctx.fill();

    // Surface highlight line.
    ctx.strokeStyle = 'rgba(190, 226, 255, 0.9)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(g.cx - dxHalf, surfaceY + dy);
    ctx.lineTo(g.cx + dxHalf, surfaceY - dy);
    ctx.stroke();
    ctx.restore();

    // Glass outline.
    this._glassPath();
    ctx.strokeStyle = 'rgba(200, 220, 255, 0.55)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Rim ellipse hint.
    ctx.beginPath();
    ctx.ellipse(g.cx, g.top, g.topHalfW, 7, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(200, 220, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Droplets.
    ctx.fillStyle = 'rgba(120, 195, 255, 0.9)';
    for (const d of this.droplets) {
      ctx.globalAlpha = Math.min(1, d.life);
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _glassPath() {
    const { ctx, glass: g } = this;
    ctx.beginPath();
    ctx.moveTo(g.cx - g.topHalfW, g.top);
    ctx.lineTo(g.cx - g.bottomHalfW, g.bottom - 10);
    ctx.quadraticCurveTo(g.cx - g.bottomHalfW, g.bottom, g.cx - g.bottomHalfW + 10, g.bottom);
    ctx.lineTo(g.cx + g.bottomHalfW - 10, g.bottom);
    ctx.quadraticCurveTo(g.cx + g.bottomHalfW, g.bottom, g.cx + g.bottomHalfW, g.bottom - 10);
    ctx.lineTo(g.cx + g.topHalfW, g.top);
  }
}
