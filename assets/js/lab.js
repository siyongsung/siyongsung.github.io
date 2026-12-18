/* Lab scene on the home page.
   A replay of two logged flights at 12.8 m/s in a simplified model of the lab. The vehicle, the fan wall and
   the distances are to scale; the room and the cameras are simplified. Position, height and attitude of both
   vehicles are the logged values (lab-data.js). Plain WebGL2, written for this page. No library.

   Axes of the scene (metres): x toward the fan wall, y up, z to the right of a vehicle facing the wall.
   The hover point is the origin on the floor; the vehicle hovers 1 m above it, 2.3 m from the wall. */
(function () {
  "use strict";

  var root = document.querySelector("[data-lab]");
  var DATA = window.LAB_DATA;
  if (!root || !DATA) return;
  var stage = root.querySelector(".lab__stage");
  var canvas = root.querySelector("canvas");
  var gl = null;
  try { gl = canvas.getContext("webgl2", { antialias: true, alpha: false, depth: true, stencil: false, premultipliedAlpha: true }); } catch (e) { gl = null; }
  if (!gl) return;                                   /* the still picture stays */

  /* ---------------------------------------------------------------- numbers of the experiment */
  var T0 = DATA.t0, DT = DATA.dt, T1 = T0 + (DATA.n - 1) * DT;
  var FAN_CMD = 3.0, ARRIVE = 5.4, RATE = 4.9, V_NOM = 12.8;     /* fan command, scheduled arrival, rise, nominal speed */
  var FULL = ARRIVE + V_NOM / RATE;
  var HOVER_Y = 1.0, WALL_X = 2.3;
  var PEAK_ON = 0.064, PEAK_OFF = 0.286;                         /* m, mean peak displacement over three flights */
  var WITH = [0.259, 0.706, 1.0], WITHOUT = [0.902, 0.376, 0.149];   /* #42b4ff, #e66026 */

  /* ---------------------------------------------------------------- small helpers */
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function smooth(a, b, x) { var k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function mulS(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function lerp3(a, b, k) { return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]; }
  function hex(h) {                                   /* "#rrggbb" to linear rgb */
    var n = parseInt(h.slice(1), 16);
    return [Math.pow(((n >> 16) & 255) / 255, 2.2), Math.pow(((n >> 8) & 255) / 255, 2.2), Math.pow((n & 255) / 255, 2.2)];
  }
  /* column-major 4x4 */
  function mMul(a, b) {
    var o = new Float32Array(16), i, j;
    for (i = 0; i < 4; i++) for (j = 0; j < 4; j++) o[j * 4 + i] = a[i] * b[j * 4] + a[4 + i] * b[j * 4 + 1] + a[8 + i] * b[j * 4 + 2] + a[12 + i] * b[j * 4 + 3];
    return o;
  }
  function mPersp(fovy, aspect, n, f) {
    var t = 1 / Math.tan(fovy / 2), o = new Float32Array(16);
    o[0] = t / aspect; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f);
    return o;
  }
  function mLook(eye, at, up) {
    var z = norm(sub(eye, at)), x = norm(cross(up, z)), y = cross(z, x), o = new Float32Array(16);
    o[0] = x[0]; o[4] = x[1]; o[8] = x[2]; o[12] = -dot(x, eye);
    o[1] = y[0]; o[5] = y[1]; o[9] = y[2]; o[13] = -dot(y, eye);
    o[2] = z[0]; o[6] = z[1]; o[10] = z[2]; o[14] = -dot(z, eye);
    o[15] = 1;
    return o;
  }
  /* Pose of a vehicle from its log. The log is in the flight controller's convention (x forward, y right, z down;
     roll, pitch, yaw applied as yaw, then pitch, then roll); the scene has y up, so with R that rotation matrix
     the model's axes (forward, up, right) land on (R col 0, minus R col 2, R col 1), each read as (north, minus down, east). */
  function mPose(x, y, z, rollDeg, pitchDeg, yawDeg) {
    var k = Math.PI / 180, cf = Math.cos(rollDeg * k), sf = Math.sin(rollDeg * k), ct = Math.cos(pitchDeg * k), st = Math.sin(pitchDeg * k),
      cp = Math.cos(yawDeg * k), sp = Math.sin(yawDeg * k), o = new Float32Array(16);
    var r00 = ct * cp, r01 = sf * st * cp - cf * sp, r02 = cf * st * cp + sf * sp,
      r10 = ct * sp, r11 = sf * st * sp + cf * cp, r12 = cf * st * sp - sf * cp,
      r20 = -st, r21 = sf * ct, r22 = cf * ct;
    o[0] = r00; o[1] = -r20; o[2] = r10;
    o[4] = -r02; o[5] = r22; o[6] = -r12;
    o[8] = r01; o[9] = -r21; o[10] = r11;
    o[12] = x; o[13] = y; o[14] = z; o[15] = 1;
    return o;
  }
  function xf(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]; }
  function clip(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14], m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]]; }

  /* ---------------------------------------------------------------- mesh builder
     vertex: position 3, normal 3, colour 3 (linear), gloss 1, glow 1 */
  function Builder() { this.a = []; }
  Builder.prototype.v = function (p, n, c, fx) { this.a.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], fx[0], fx[1]); };
  Builder.prototype.tri = function (a, b, c, na, nb, nc, col, fx) { this.v(a, na, col, fx); this.v(b, nb, col, fx); this.v(c, nc, col, fx); };
  Builder.prototype.quad = function (a, b, c, d, col, fx) {
    var n = norm(cross(sub(b, a), sub(d, a)));
    this.tri(a, b, c, n, n, n, col, fx); this.tri(a, c, d, n, n, n, col, fx);
  };
  /* box by centre and size; R = [ax, ay, az] local axes (unit vectors), default world axes */
  Builder.prototype.box = function (c, s, col, fx, R) {
    var ax = R ? R[0] : [1, 0, 0], ay = R ? R[1] : [0, 1, 0], az = R ? R[2] : [0, 0, 1], hx = s[0] / 2, hy = s[1] / 2, hz = s[2] / 2;
    function P(i, j, k) { return [c[0] + ax[0] * i * hx + ay[0] * j * hy + az[0] * k * hz, c[1] + ax[1] * i * hx + ay[1] * j * hy + az[1] * k * hz, c[2] + ax[2] * i * hx + ay[2] * j * hy + az[2] * k * hz]; }
    this.quad(P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), P(1, -1, 1), col, fx);
    this.quad(P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), P(-1, -1, -1), col, fx);
    this.quad(P(-1, 1, -1), P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), col, fx);
    this.quad(P(-1, -1, 1), P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), col, fx);
    this.quad(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), col, fx);
    this.quad(P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), col, fx);
  };
  /* round bar from p0 to p1; radii r0, r1; closed ends */
  Builder.prototype.tube = function (p0, p1, r0, r1, col, fx, seg) {
    seg = seg || 10;
    var d = norm(sub(p1, p0)), up = Math.abs(d[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0], u = norm(cross(up, d)), w = cross(d, u), i, a0, a1, n0, n1, A, B, C2, D2, nd = mulS(d, -1);
    for (i = 0; i < seg; i++) {
      a0 = 2 * Math.PI * i / seg; a1 = 2 * Math.PI * (i + 1) / seg;
      n0 = add(mulS(u, Math.cos(a0)), mulS(w, Math.sin(a0))); n1 = add(mulS(u, Math.cos(a1)), mulS(w, Math.sin(a1)));
      A = add(p0, mulS(n0, r0)); B = add(p0, mulS(n1, r0)); C2 = add(p1, mulS(n1, r1)); D2 = add(p1, mulS(n0, r1));
      this.tri(A, B, C2, n0, n1, n1, col, fx); this.tri(A, C2, D2, n0, n1, n0, col, fx);
      this.tri(p0, B, A, nd, nd, nd, col, fx); this.tri(p1, D2, C2, d, d, d, col, fx);
    }
  };
  Builder.prototype.ball = function (c, r, col, fx) {
    var NU = 10, NV = 6, i, j, P = function (i, j) {
      var th = Math.PI * j / NV, ph = 2 * Math.PI * i / NU, n = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
      return [add(c, mulS(n, r)), n];
    }, a, b, c2, d;
    for (i = 0; i < NU; i++) for (j = 0; j < NV; j++) {
      a = P(i, j); b = P(i + 1, j); c2 = P(i + 1, j + 1); d = P(i, j + 1);
      this.tri(a[0], b[0], c2[0], a[1], b[1], c2[1], col, fx); this.tri(a[0], c2[0], d[0], a[1], c2[1], d[1], col, fx);
    }
  };
  Builder.prototype.disc = function (c, r, col, fx, seg) {      /* flat, facing up */
    var i, a0, a1, n = [0, 1, 0];
    for (i = 0; i < seg; i++) {
      a0 = 2 * Math.PI * i / seg; a1 = 2 * Math.PI * (i + 1) / seg;
      this.tri(c, [c[0] + r * Math.cos(a1), c[1], c[2] + r * Math.sin(a1)], [c[0] + r * Math.cos(a0), c[1], c[2] + r * Math.sin(a0)], n, n, n, col, fx);
    }
  };

  /* ---------------------------------------------------------------- the vehicle (Holybro X500 V2), body axes: x forward, y up */
  var ARM = 0.177;                                    /* motor offset on each axis: 0.5 m wheelbase */
  var MOTORS = [[ARM, ARM], [ARM, -ARM], [-ARM, ARM], [-ARM, -ARM]];
  var PROP_Y = 0.064, PROP_R = 0.127;
  function buildVehicle(b) {
    var CARBON = hex("#191c1f"), PLATE = hex("#14171a"), BLUE = hex("#2389dc"), MOTOR = hex("#0d0e10"), BELL = hex("#2a2e33"),
      RED = hex("#b5332b"), BLACK = hex("#0c0d0e"), CASE = hex("#c3c9ce"), MARK = hex("#b9c0c6"), BATT = hex("#262b31"), GOLD = hex("#c8a02a"),
      WIRE_R = hex("#a5281f"), WIRE_O = hex("#c4691c");
    var SHINY = [0.75, 0], SATIN = [0.35, 0], MATT = [0.08, 0], i, m, dir, R;
    /* centre plates */
    b.box([0, -0.012, 0], [0.19, 0.004, 0.12], PLATE, SHINY);
    b.box([0, 0.024, 0], [0.17, 0.004, 0.11], PLATE, SHINY);
    b.box([0, 0.006, 0], [0.085, 0.022, 0.05], BLACK, SATIN);                         /* flight controller between the plates */
    for (i = 0; i < 4; i++) {
      m = MOTORS[i]; dir = norm([m[0], 0, m[1]]); R = [dir, [0, 1, 0], cross(dir, [0, 1, 0])];
      b.tube([dir[0] * 0.05, 0.006, dir[2] * 0.05], [m[0] - dir[0] * 0.012, 0.006, m[1] - dir[2] * 0.012], 0.008, 0.008, CARBON, SHINY, 10);   /* arm */
      b.box([dir[0] * 0.085, 0.006, dir[2] * 0.085], [0.034, 0.026, 0.026], BLUE, SATIN, R);                                               /* arm clamp */
      b.box([m[0] - dir[0] * 0.006, 0.007, m[1] - dir[2] * 0.006], [0.058, 0.014, 0.036], BLUE, SATIN, R);                                 /* motor mount */
      b.tube([m[0], 0.014, m[1]], [m[0], 0.040, m[1]], 0.0145, 0.0145, MOTOR, SHINY, 14);                                                  /* motor */
      b.tube([m[0], 0.040, m[1]], [m[0], 0.047, m[1]], 0.0145, 0.009, BELL, SHINY, 14);
      b.tube([m[0], 0.047, m[1]], [m[0], PROP_Y + 0.004, m[1]], 0.004, 0.004, BELL, SHINY, 8);
    }
    /* battery across the top plate, then the companion computer above it */
    b.box([0.0, 0.046, 0], [0.05, 0.038, 0.145], BATT, SATIN);
    b.box([0.0, 0.0462, 0.0], [0.051, 0.012, 0.1455], hex("#3a4047"), SATIN);            /* label band */
    [[0.055, 0.04], [0.055, -0.04], [-0.055, 0.04], [-0.055, -0.04]].forEach(function (p) { b.tube([p[0], 0.026, p[1]], [p[0], 0.072, p[1]], 0.003, 0.003, hex("#8b939a"), SHINY, 6); });
    b.box([0, 0.073, 0], [0.13, 0.003, 0.10], PLATE, SHINY);
    b.box([-0.004, 0.089, 0], [0.104, 0.028, 0.082], CASE, [0.5, 0]);                    /* Jetson Orin Nano in its case */
    b.tube([-0.02, 0.103, 0], [-0.02, 0.1045, 0], 0.021, 0.021, hex("#15181b"), SATIN, 16);   /* its fan */
    b.tube([0.026, 0.103, 0.0], [0.026, 0.115, 0.0], 0.024, 0.022, BLACK, SHINY, 16);    /* GPS puck */
    /* motion-capture markers */
    [[-0.035, 0.150, 0.0, 0.103], [0.088, 0.046, -0.05, 0.026], [-0.09, 0.05, 0.045, 0.026], [0.06, 0.105, 0.05, 0.075], [-0.07, 0.1, -0.04, 0.075]].forEach(function (p) {
      b.tube([p[0], p[3], p[2]], [p[0], p[1], p[2]], 0.0016, 0.0016, hex("#5d646a"), SATIN, 5);
      b.ball([p[0], p[1], p[2]], 0.0085, MARK, [0.2, 0]);
    });
    /* payload rails under the body */
    [0.03, -0.03].forEach(function (z) { b.tube([-0.07, -0.026, z], [0.07, -0.026, z], 0.005, 0.005, BLACK, SATIN, 8); });
    [[0.05, 0.03], [0.05, -0.03], [-0.05, 0.03], [-0.05, -0.03]].forEach(function (p) { b.box([p[0], -0.02, p[1]], [0.016, 0.016, 0.016], BLACK, SATIN); });
    /* landing gear: two legs splayed sideways, skids fore and aft, foam pads */
    [1, -1].forEach(function (s) {
      var top = [0, -0.014, s * 0.052], foot = [0, -0.205, s * 0.128];
      b.tube(top, foot, 0.0075, 0.0075, CARBON, SHINY, 10);
      b.box([0, -0.02, s * 0.056], [0.03, 0.024, 0.022], BLACK, SATIN);
      b.box(foot, [0.03, 0.022, 0.022], BLACK, SATIN);
      b.tube([-0.155, -0.205, s * 0.128], [0.155, -0.205, s * 0.128], 0.0065, 0.0065, CARBON, SHINY, 10);
      [1, -1].forEach(function (e) {
        var x0 = e * 0.062, x1 = e * 0.132;
        b.tube([x0, -0.205, s * 0.128], [x1, -0.205, s * 0.128], 0.0165, 0.0165, RED, MATT, 12);
        b.tube([x0 - e * 0.004, -0.205, s * 0.128], [x0 + e * 0.008, -0.205, s * 0.128], 0.0175, 0.0175, BLACK, MATT, 12);
        b.tube([x1 - e * 0.008, -0.205, s * 0.128], [x1 + e * 0.004, -0.205, s * 0.128], 0.0175, 0.0175, BLACK, MATT, 12);
        b.tube([(x0 + x1) / 2 - 0.004, -0.205, s * 0.128], [(x0 + x1) / 2 + 0.004, -0.205, s * 0.128], 0.0172, 0.0172, BLACK, MATT, 12);
      });
    });
    /* battery lead with its connector */
    b.tube([-0.026, 0.045, 0.06], [-0.06, 0.02, 0.075], 0.0028, 0.0028, WIRE_R, SATIN, 6);
    b.tube([-0.06, 0.02, 0.075], [-0.075, -0.035, 0.05], 0.0028, 0.0028, WIRE_R, SATIN, 6);
    b.tube([-0.026, 0.045, 0.052], [-0.066, 0.016, 0.066], 0.0028, 0.0028, BLACK, SATIN, 6);
    b.tube([-0.066, 0.016, 0.066], [-0.081, -0.035, 0.043], 0.0028, 0.0028, BLACK, SATIN, 6);
    b.box([-0.079, -0.045, 0.046], [0.012, 0.022, 0.016], GOLD, SATIN);
    b.tube([0.03, 0.0, -0.05], [0.05, -0.04, -0.03], 0.0024, 0.0024, WIRE_O, SATIN, 6);
  }
  function buildProps(b) {
    MOTORS.forEach(function (m) { b.disc([m[0], PROP_Y, m[1]], PROP_R, hex("#aeb6bd"), [0, 0], 28); });
  }

  /* ---------------------------------------------------------------- the room */
  var FAR_X = 3.55, LEFT_Z = -4.3, WALL_H = 2.75, RAIL_Z = 2.55, RAIL2_Z = 3.5, CAM_Y = 2.42;
  var PANEL = { z0: -1.44, z1: 1.44, y0: 0.22, y1: 2.14 };            /* 12 x 8 modules of 0.24 m; fans in the middle 8 x 6 */
  var CAMS = [                                                         /* motion-capture cameras: position, on a wall or on a stand */
    { p: [FAR_X - 0.16, CAM_Y, -2.6], wall: [FAR_X, CAM_Y, -2.6] },
    { p: [FAR_X - 0.16, CAM_Y, 2.35], wall: [FAR_X, CAM_Y, 2.35] },
    { p: [-0.9, CAM_Y, LEFT_Z + 0.16], wall: [-0.9, CAM_Y, LEFT_Z] },
    { p: [2.9, 2.05, RAIL_Z], stand: true },
    { p: [-1.2, 2.05, -2.8], stand: true }
  ];
  function buildRoom(b) {
    var WALL = hex("#101214"), FRAME = hex("#0d0f11"), CAB = hex("#131619"), ALU = hex("#737c84"), DARK = hex("#090a0b"), CAM = hex("#1a1d20"), STEEL = hex("#3b4147"), RUBBER = hex("#0a0b0c");
    var MATT = [0.05, 0], SATIN = [0.3, 0], SHINY = [0.7, 0];
    /* two walls of the room */
    b.quad([FAR_X, 0, 7], [FAR_X, WALL_H, 7], [FAR_X, WALL_H, LEFT_Z], [FAR_X, 0, LEFT_Z], WALL, MATT);
    b.quad([FAR_X, 0, LEFT_Z], [FAR_X, WALL_H, LEFT_Z], [-9, WALL_H, LEFT_Z], [-9, 0, LEFT_Z], WALL, MATT);
    /* fan wall: body behind the face, cabinets at both ends, rails, plinth, casters */
    b.box([WALL_X + 0.20, (PANEL.y0 + PANEL.y1) / 2, 0], [0.40 - 0.004, PANEL.y1 - PANEL.y0, PANEL.z1 - PANEL.z0], FRAME, MATT);
    [1, -1].forEach(function (s) {
      b.box([WALL_X + 0.24, 1.15, s * 1.705], [0.56, 2.06, 0.53], CAB, SATIN);
      b.box([WALL_X - 0.045, 1.15, s * 1.705], [0.012, 1.7, 0.36], hex("#0b0c0e"), MATT);
    });
    b.box([WALL_X + 0.2, PANEL.y1 + 0.03, 0], [0.44, 0.06, 2.94], ALU, SHINY);
    b.box([WALL_X + 0.2, PANEL.y0 - 0.035, 0], [0.44, 0.07, 2.94], ALU, SHINY);
    b.box([WALL_X + 0.22, 0.115, 0], [0.5, 0.07, 3.9], DARK, SATIN);
    [-1.8, -0.9, 0, 0.9, 1.8].forEach(function (z) {
      [0.04, 0.42].forEach(function (dx) {
        b.tube([WALL_X + dx, 0.045, z - 0.02], [WALL_X + dx, 0.045, z + 0.02], 0.045, 0.045, RUBBER, SATIN, 14);
        b.box([WALL_X + dx, 0.075, z], [0.05, 0.03, 0.06], STEEL, SHINY);
      });
    });
    /* cameras */
    CAMS.forEach(function (c) {
      var aim = norm(sub([0, HOVER_Y, 0], c.p)), side = norm(cross([0, 1, 0], aim)), upv = cross(aim, side), R = [aim, upv, side], front = add(c.p, mulS(aim, 0.095));
      b.box(c.p, [0.19, 0.12, 0.15], CAM, SATIN, R);
      b.tube(front, add(front, mulS(aim, 0.012)), 0.052, 0.052, hex("#0b0c0d"), SATIN, 18);
      b.tube(add(front, mulS(aim, 0.012)), add(front, mulS(aim, 0.014)), 0.046, 0.046, hex("#ff4a3d"), [0, 1.0], 18);      /* ring of infrared lights */
      b.tube(add(front, mulS(aim, 0.014)), add(front, mulS(aim, 0.016)), 0.031, 0.031, hex("#050506"), SHINY, 18);         /* lens */
      if (c.wall) b.tube(c.wall, add(c.p, mulS(aim, -0.06)), 0.014, 0.014, STEEL, SHINY, 8);
      if (c.stand) {
        b.tube([c.p[0], 0.0, c.p[2]], [c.p[0], c.p[1] - 0.06, c.p[2]], 0.016, 0.012, STEEL, SHINY, 10);
        [0, 2.094, 4.189].forEach(function (a) { b.tube([c.p[0], 0.62, c.p[2]], [c.p[0] + 0.42 * Math.cos(a + 0.5), 0.0, c.p[2] + 0.42 * Math.sin(a + 0.5)], 0.011, 0.011, STEEL, SHINY, 8); });
      }
    });
  }

  /* ---------------------------------------------------------------- shaders */
  var FOG = "float fogOf(vec3 p){ float d = length(p.xz - u_focus.xz); return smoothstep(u_fog.x, u_fog.y, d); }\n";
  var VS_LIT = "#version 300 es\nlayout(location=0) in vec3 a_pos; layout(location=1) in vec3 a_nrm; layout(location=2) in vec3 a_col; layout(location=3) in vec2 a_fx;\n" +
    "uniform mat4 u_vp, u_model; out vec3 v_pos, v_nrm, v_col; out vec2 v_fx;\n" +
    "void main(){ vec4 w = u_model * vec4(a_pos, 1.0); v_pos = w.xyz; v_nrm = mat3(u_model) * a_nrm; v_col = a_col; v_fx = a_fx; gl_Position = u_vp * w; }";
  var FS_LIT = "#version 300 es\nprecision highp float;\nin vec3 v_pos, v_nrm, v_col; in vec2 v_fx; out vec4 o;\n" +
    "uniform vec3 u_eye, u_focus; uniform vec2 u_fog; uniform int u_mode; uniform vec4 u_tint;\n" + FOG +
    "void main(){\n" +
    "  vec3 n = normalize(v_nrm), V = normalize(u_eye - v_pos);\n" +
    "  if (u_mode == 1) {                                  /* outline vehicle: bright at grazing angles */\n" +
    "    float rim = pow(1.0 - abs(dot(n, V)), 1.7);\n" +
    "    float a = u_tint.a * (0.16 + 0.84 * rim);\n" +
    "    o = vec4(pow(u_tint.rgb, vec3(1.0 / 2.2)) * a, a); return;\n" +
    "  }\n" +
    "  if (u_mode == 2) {                                  /* spinning propellers */\n" +
    "    float a = u_tint.a * (0.55 + 0.45 * pow(1.0 - abs(dot(n, V)), 2.0));\n" +
    "    o = vec4(pow(v_col, vec3(1.0 / 2.2)) * a, a); return;\n" +
    "  }\n" +
    "  if (dot(n, V) < 0.0) n = -n;\n" +
    "  vec3 key = normalize(vec3(-0.42, 0.80, 0.43)), fill = normalize(vec3(0.75, 0.30, -0.58)), back = normalize(vec3(0.55, 0.45, 0.70));\n" +
    "  float hemi = 0.5 + 0.5 * n.y;\n" +
    "  vec3 c = v_col * (0.055 + 0.20 * hemi + 1.25 * max(dot(n, key), 0.0) + 0.34 * max(dot(n, fill), 0.0) + 0.22 * max(dot(n, back), 0.0));\n" +
    "  vec3 h = normalize(key + V); c += v_fx.x * 0.55 * pow(max(dot(n, h), 0.0), 48.0);\n" +
    "  vec3 h2 = normalize(fill + V); c += v_fx.x * 0.18 * pow(max(dot(n, h2), 0.0), 24.0);\n" +
    "  c += (0.10 + 0.5 * v_fx.x) * (v_col + 0.02) * pow(1.0 - max(dot(n, V), 0.0), 3.0);\n" +
    "  c = mix(c, v_col * 3.2, v_fx.y);\n" +
    "  c *= 1.0 - fogOf(v_pos) * (1.0 - v_fx.y * 0.5);\n" +
    "  o = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);\n" +
    "}";
  var VS_FLAT = "#version 300 es\nlayout(location=0) in vec3 a_pos; layout(location=1) in vec2 a_uv; uniform mat4 u_vp; out vec3 v_pos; out vec2 v_uv;\n" +
    "void main(){ v_pos = a_pos; v_uv = a_uv; gl_Position = u_vp * vec4(a_pos, 1.0); }";
  var FS_FLOOR = "#version 300 es\nprecision highp float;\nin vec3 v_pos; in vec2 v_uv; out vec4 o;\n" +
    "uniform vec3 u_focus; uniform vec2 u_fog; uniform vec4 u_blob[12]; uniform int u_nblob;\n" + FOG +
    "float grid(vec2 p, float cell, float w){ vec2 fw = fwidth(p) / cell; vec2 g = abs(fract(p / cell - 0.5) - 0.5); vec2 a = 1.0 - smoothstep(vec2(0.0), fw * w, g);\n" +
    "  return max(a.x, a.y) * (1.0 - smoothstep(0.12, 0.45, max(fw.x, fw.y))); }\n" +
    "void main(){\n" +
    "  vec2 p = v_pos.xz; float d = length(p - u_focus.xz);\n" +
    "  float pool = exp(-d * d / 9.0);\n" +
    "  vec3 c = vec3(0.0105, 0.0118, 0.0132) + vec3(0.017, 0.019, 0.021) * pool;\n" +
    "  c += vec3(0.030, 0.034, 0.038) * grid(p, 1.0, 1.3) * (0.35 + 0.65 * pool);\n" +
    "  c += vec3(0.012, 0.0135, 0.015) * grid(p, 0.25, 1.1) * pool;\n" +
    "  float sh = 0.0;\n" +
    "  for (int i = 0; i < 12; i++) { if (i >= u_nblob) break; vec2 q = p - u_blob[i].xy; sh += u_blob[i].w * exp(-dot(q, q) / (u_blob[i].z * u_blob[i].z)); }\n" +
    "  c *= 1.0 - clamp(sh, 0.0, 0.82);\n" +
    "  c *= 1.0 - fogOf(v_pos);\n" +
    "  o = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);\n" +
    "}";
  /* face of the fan wall: v_uv in modules (12 wide, 8 high); the middle 8 x 6 carry 3 x 3 fans each */
  var FS_FAN = "#version 300 es\nprecision highp float;\nin vec3 v_pos; in vec2 v_uv; out vec4 o;\n" +
    "uniform vec3 u_focus, u_eye; uniform vec2 u_fog; uniform float u_spin, u_blur;\n" + FOG +
    "void main(){\n" +
    "  vec2 m = floor(v_uv), f = fract(v_uv); float px = fwidth(v_uv.y);\n" +
    "  bool fan = m.x >= 2.0 && m.x < 10.0 && m.y >= 1.0 && m.y < 7.0;\n" +
    "  float edge = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));\n" +
    "  float seam = 1.0 - smoothstep(0.004, 0.010 + px * 1.2, edge);\n" +
    "  float bevel = smoothstep(0.012, 0.05 + px, edge);\n" +
    "  vec3 c = vec3(0.0135, 0.015, 0.0165) * (0.72 + 0.28 * bevel);\n" +
    "  if (fan) {\n" +
    "    vec2 g = f * 3.0, q = fract(g) - 0.5; float r = length(q), pc = fwidth(g.y) * 1.2;\n" +
    "    float detail = 1.0 - smoothstep(0.10, 0.34, pc);\n" +
    "    float open = 1.0 - smoothstep(0.445 - pc, 0.445 + pc, r);\n" +
    "    float hub = 1.0 - smoothstep(0.17 - pc, 0.17 + pc, r);\n" +
    "    float ang = atan(q.y, q.x);\n" +
    "    float blades = smoothstep(0.30, 0.70, 0.5 + 0.5 * sin(ang * 7.0 - r * 7.5 + u_spin));\n" +
    "    float lit = 0.5 + 0.5 * dot(normalize(q + 1e-4), normalize(vec2(0.47, 0.88)));\n" +
    "    vec3 still = mix(vec3(0.0030), vec3(0.030, 0.033, 0.036) * (0.55 + 0.7 * lit), mix(0.45, blades, detail));\n" +
    "    float ph = fract(sin(dot(m * 3.0 + floor(g), vec2(12.9898, 78.233))) * 43758.5453) * 6.2832;\n" +
    "    float sheen = 1.0 + 0.16 * detail * sin(ang * 2.0 - u_spin * 0.9 + ph);\n" +
    "    vec3 moving = vec3(0.0125, 0.014, 0.0155) * (0.55 + 0.9 * smoothstep(0.17, 0.445, r)) * (0.8 + 0.4 * lit) * sheen;\n" +
    "    vec3 inside = mix(still, moving, u_blur);\n" +
    "    float ring = smoothstep(0.445 - 0.06, 0.445, r) * (1.0 - smoothstep(0.445, 0.445 + 0.045 + pc, r));\n" +
    "    c = vec3(0.0085, 0.0095, 0.0105);\n" +
    "    c = mix(c, inside, open);\n" +
    "    c += vec3(0.034, 0.038, 0.042) * ring * lit * lit * detail;\n" +
    "    c = mix(c, vec3(0.017, 0.019, 0.021) * (0.6 + 0.8 * lit), hub);\n" +
    "    c += vec3(0.045) * (1.0 - smoothstep(0.0, 0.045 + pc, length(q - vec2(0.04, 0.06)))) * detail;\n" +
    "    c = mix(c, vec3(0.0125, 0.014, 0.0155), (1.0 - detail) * 0.8);\n" +
    "  }\n" +
    "  c = mix(c, vec3(0.004), seam * 0.85);\n" +
    "  vec3 V = normalize(u_eye - v_pos); c *= (0.9 + 0.45 * pow(max(-V.x, 0.0), 2.0)) * (0.82 + 0.045 * v_uv.y);\n" +
    "  c *= 1.0 - fogOf(v_pos);\n" +
    "  o = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);\n" +
    "}";
  var VS_RIB = "#version 300 es\nlayout(location=0) in vec4 a_clip; layout(location=1) in vec4 a_col; out vec4 v_col; void main(){ v_col = a_col; gl_Position = a_clip; }";
  var FS_RIB = "#version 300 es\nprecision mediump float;\nin vec4 v_col; out vec4 o; void main(){ o = v_col; }";

  function program(vs, fs) {
    function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
    var p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS), i, info;
    for (i = 0; i < n; i++) { info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, "")] = gl.getUniformLocation(p, info.name); }
    return { p: p, u: u };
  }
  function mesh(build) {
    var b = new Builder(); build(b);
    var data = new Float32Array(b.a), vao = gl.createVertexArray(), buf = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 44, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 44, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 44, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 44, 36);
    gl.bindVertexArray(null);
    return { vao: vao, n: data.length / 11 };
  }
  function flatQuad(p, uv) {                          /* four corners, two triangles; position 3 + uv 2 */
    var d = [], idx = [0, 1, 2, 0, 2, 3], i, k;
    for (i = 0; i < 6; i++) { k = idx[i]; d.push(p[k][0], p[k][1], p[k][2], uv[k][0], uv[k][1]); }
    var vao = gl.createVertexArray(), buf = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.bindVertexArray(null);
    return { vao: vao, n: 6 };
  }

  var P_LIT, P_FLOOR, P_FAN, P_RIB, M_ROOM, M_VEH, M_PROP, Q_FLOOR, Q_FAN, ribVao, ribBuf, ribData = new Float32Array(8 * 6 * 2600), ribN = 0;
  try {
    P_LIT = program(VS_LIT, FS_LIT); P_FLOOR = program(VS_FLAT, FS_FLOOR); P_FAN = program(VS_FLAT, FS_FAN); P_RIB = program(VS_RIB, FS_RIB);
    M_ROOM = mesh(buildRoom); M_VEH = mesh(buildVehicle); M_PROP = mesh(buildProps);
    Q_FLOOR = flatQuad([[-40, 0, -40], [-40, 0, 40], [40, 0, 40], [40, 0, -40]], [[0, 0], [0, 1], [1, 1], [1, 0]]);
    Q_FAN = flatQuad([[WALL_X, PANEL.y0, PANEL.z1], [WALL_X, PANEL.y0, PANEL.z0], [WALL_X, PANEL.y1, PANEL.z0], [WALL_X, PANEL.y1, PANEL.z1]], [[12, 0], [0, 0], [0, 8], [12, 8]]);
    ribVao = gl.createVertexArray(); ribBuf = gl.createBuffer();
    gl.bindVertexArray(ribVao); gl.bindBuffer(gl.ARRAY_BUFFER, ribBuf); gl.bufferData(gl.ARRAY_BUFFER, ribData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
    gl.bindVertexArray(null);
  } catch (err) { if (window.console) console.error("lab scene:", err); return; }

  /* ---------------------------------------------------------------- state */
  var time = T0, playing = false, lastTs = 0, started = false, needsDraw = false;
  var orbit = { az: 0, el: 0 }, drag = null;
  var cssW = 1, cssH = 1, dpr = 1, VP = null, EYE = [0, 0, 0], FOCUS = [0, 0, 0];
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function sample(arr, t) {
    var f = clamp((t - T0) / DT, 0, DATA.n - 1), i = Math.floor(f), k = f - i;
    return i >= DATA.n - 1 ? arr[DATA.n - 1] : arr[i] + (arr[i + 1] - arr[i]) * k;
  }
  function windAt(t) { return clamp((t - ARRIVE) * RATE, 0, V_NOM); }
  /* a vehicle at time t: position in the scene (m) and its pose. Scene x = along the wind, y = height, z = sideways. */
  function poseAt(f, t) {
    var p = [sample(f.x, t) / 100, sample(f.z, t) / 100, sample(f.y, t) / 100];
    return { p: p, m: mPose(p[0], p[1], p[2], sample(f.roll, t), sample(f.pitch, t), sample(f.yaw, t)) };
  }
  var SPIN = new Float32Array(DATA.n), TRAVEL = new Float32Array(DATA.n);
  (function () {
    var i, t;
    for (i = 1; i < DATA.n; i++) {
      t = T0 + i * DT;
      SPIN[i] = SPIN[i - 1] + DT * 34 * smooth(FAN_CMD, FAN_CMD + 1.6, t);                 /* radians of blade angle */
      TRAVEL[i] = TRAVEL[i - 1] + DT * V_NOM * (0.25 + 0.75 * windAt(t) / V_NOM);          /* metres; 12.8 m/s at full wind */
    }
  })();

  /* ---------------------------------------------------------------- camera
     az: angle of the camera around the scene, 0 = looking straight at the fan wall, 90 deg = from the side */
  function viewAt(t) {
    var aspect = cssW / cssH, narrow = smooth(1.55, 0.85, aspect);                 /* 0 on a wide stage, 1 on a phone */
    var wide = { at: [lerp(1.25, 0.75, narrow), 0.95, lerp(-0.2, -0.1, narrow)], az: 0.80, el: 0.36, w: lerp(9.4, 6.4, narrow) };
    var near = { at: [lerp(0.30, -0.07, narrow), lerp(0.83, 0.81, narrow), lerp(0.04, 0.10, narrow)], az: lerp(0.95, 1.19, narrow), el: 0.195, w: lerp(2.7, 1.4, narrow) };
    var k = smooth(FAN_CMD + 0.1, ARRIVE + 0.1, t);
    var v = { at: lerp3(wide.at, near.at, k), az: lerp(wide.az, near.az, k) + orbit.az, el: clamp(lerp(wide.el, near.el, k) + orbit.el, 0.06, 1.2), w: lerp(wide.w, near.w, k) };
    var fovy = 26 * Math.PI / 180, hfov = 2 * Math.atan(Math.tan(fovy / 2) * aspect);
    v.dist = Math.max(v.w / 2 / Math.tan(hfov / 2), 1.1 / 2 / Math.tan(fovy / 2));
    v.fovy = fovy; v.aspect = aspect;
    return v;
  }

  /* ---------------------------------------------------------------- ribbons: lines with a width in pixels */
  function ribbon(a, b, w, col, alpha, alphaB) {
    if (ribN + 6 > 2600 * 6) return;
    var ca = clip(VP, a), cb = clip(VP, b), NEAR = 0.05, k, j;
    if (ca[3] < NEAR && cb[3] < NEAR) return;
    if (ca[3] < NEAR) { k = (NEAR - ca[3]) / (cb[3] - ca[3]); for (j = 0; j < 4; j++) ca[j] += (cb[j] - ca[j]) * k; a = lerp3(a, b, k); }
    else if (cb[3] < NEAR) { k = (NEAR - cb[3]) / (ca[3] - cb[3]); for (j = 0; j < 4; j++) cb[j] += (ca[j] - cb[j]) * k; b = lerp3(b, a, k); }
    var ax = ca[0] / ca[3], ay = ca[1] / ca[3], bx = cb[0] / cb[3], by = cb[1] / cb[3];
    var dx = (bx - ax) * cssW, dy = (by - ay) * cssH, l = Math.hypot(dx, dy) || 1, nx = -dy / l * w / cssW, ny = dx / l * w / cssH;
    var fa = 1 - fog(a), fb = 1 - fog(b), aa = alpha * fa, ab = (alphaB === undefined ? alpha : alphaB) * fb;
    var d = ribData, o = ribN * 8;
    function put(x, y, c4, al) { d[o++] = x * c4[3]; d[o++] = y * c4[3]; d[o++] = c4[2]; d[o++] = c4[3]; d[o++] = col[0] * al; d[o++] = col[1] * al; d[o++] = col[2] * al; d[o++] = al; }
    put(ax - nx, ay - ny, ca, aa); put(ax + nx, ay + ny, ca, aa); put(bx + nx, by + ny, cb, ab);
    put(ax - nx, ay - ny, ca, aa); put(bx + nx, by + ny, cb, ab); put(bx - nx, by - ny, cb, ab);
    ribN += 6;
  }
  function fog(p) { var d = Math.hypot(p[0] - FOCUS[0], p[2] - FOCUS[2]); return smooth(FOGR[0], FOGR[1], d); }
  var FOGR = [5, 12];

  /* wind: short streaks that leave the fans and cross the room; fixed random seeds */
  var STREAKS = (function () {
    var s = [], i, seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (i = 0; i < 84; i++) s.push({ y: 0.52 + rnd() * 1.32, z: -0.92 + rnd() * 1.84, ph: rnd(), len: 0.55 + rnd() * 0.55, sp: 0.85 + rnd() * 0.3, a: 0.45 + rnd() * 0.55 });
    return s;
  })();

  /* ---------------------------------------------------------------- labels: HTML over the canvas */
  var labelBox = root.querySelector(".lab__labels"), labels = [];
  function label(cls, text, pos, vis, anchor) {
    var el = document.createElement("span"); el.className = "lab__tag" + (cls ? " " + cls : ""); el.textContent = text; labelBox.appendChild(el);
    var L = { el: el, pos: pos, vis: vis || function () { return 1; }, shift: anchor === "left" ? "translate(0,-50%)" : anchor === "right" ? "translate(-100%,-50%)" : "translate(-50%,-50%)" };
    labels.push(L); return L;
  }
  /* the furthest each vehicle was pushed is drawn below it, as a length measured from the hover point */
  var Y_ON = 0.63, Y_OFF = 0.51;
  var T_PEAK_ON = T0, T_PEAK_OFF = T0, X_PEAK_OFF = 0;
  (function () {
    var i, m1 = 0, m2 = 0;
    for (i = 0; i < DATA.n; i++) {
      if (T0 + i * DT > 12) break;
      if (-DATA.on.x[i] > m1) { m1 = -DATA.on.x[i]; T_PEAK_ON = T0 + i * DT; }
      if (-DATA.off.x[i] > m2) { m2 = -DATA.off.x[i]; T_PEAK_OFF = T0 + i * DT; X_PEAK_OFF = DATA.off.x[i] / 100; }
    }
  })();
  var L_OFF = label("lab__tag--without lab__tag--value", "28.6 cm", [-PEAK_OFF - 0.035, Y_OFF, 0], function (t) { return smooth(T_PEAK_OFF - 0.35, T_PEAK_OFF - 0.02, t); }, "right");
  var L_ON = label("lab__tag--with lab__tag--value", "6.4 cm", [0.04, Y_ON, 0], function (t) { return smooth(T_PEAK_ON - 0.35, T_PEAK_ON - 0.02, t); }, "left");
  label("lab__tag--dim", "2.3 m", [WALL_X / 2, 0, 1.22], function (t) { return 1 - smooth(FAN_CMD + 0.6, ARRIVE - 0.6, t); });
  var HORIZON = 2.0;
  var L_SEES = label("lab__tag--with lab__tag--sees", "", [0, 0, 0], function (t) { return smooth(ARRIVE - HORIZON, ARRIVE - HORIZON + 0.3, t) * (1 - smooth(ARRIVE - 0.05, ARRIVE + 0.3, t)); }, "left");
  L_SEES.keepIn = true;
  var early = function (t) { return 1 - smooth(FAN_CMD + 0.6, ARRIVE - 0.6, t); };
  label("lab__tag--note", "fan wall", [WALL_X + 0.2, PANEL.y1 + 0.24, 0], early).note = true;
  label("lab__tag--note", "motion capture", [CAMS[1].p[0], CAMS[1].p[1] + 0.27, CAMS[1].p[2]], early).note = true;

  /* ---------------------------------------------------------------- one frame */
  var sized = false;
  function resize() {
    var r = stage.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cssW = Math.max(1, r.width); cssH = Math.max(1, r.height);
    var w = Math.round(cssW * dpr), h = Math.round(cssH * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    sized = true;
  }
  function drawMesh(m, model, mode, tint) {
    gl.uniformMatrix4fv(P_LIT.u.u_model, false, model); gl.uniform1i(P_LIT.u.u_mode, mode);
    gl.uniform4f(P_LIT.u.u_tint, tint ? tint[0] : 0, tint ? tint[1] : 0, tint ? tint[2] : 0, tint ? tint[3] : 1);
    gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n);
  }
  var IDENT = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

  function draw() {
    needsDraw = false;
    if (!sized) resize();
    var t = time, v = viewAt(t), ce = Math.cos(v.el), i, k, p, q;
    EYE = [v.at[0] - v.dist * ce * Math.cos(v.az), v.at[1] + v.dist * Math.sin(v.el), v.at[2] + v.dist * ce * Math.sin(v.az)];
    VP = mMul(mPersp(v.fovy, v.aspect, 0.3, 80), mLook(EYE, v.at, [0, 1, 0]));
    FOCUS = [0.9, 0, -0.2]; FOGR = [5.2, 11.5];

    var on = poseAt(DATA.on, t), off = poseAt(DATA.off, t), xOn = on.p[0], xOff = off.p[0];
    var wind = windAt(t), gust = wind / V_NOM, fanOn = smooth(FAN_CMD, FAN_CMD + 1.6, t), spinPhase = sample(SPIN, t), streakClock = sample(TRAVEL, t);
    var mOn = on.m, mOff = off.m;
    var apart = Math.hypot(on.p[0] - off.p[0], on.p[1] - off.p[1], on.p[2] - off.p[2]), ghost = smooth(0.012, 0.05, apart);

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);

    /* floor, with soft shadows straight below each rotor and the body */
    gl.useProgram(P_FLOOR.p);
    gl.uniformMatrix4fv(P_FLOOR.u.u_vp, false, VP); gl.uniform3fv(P_FLOOR.u.u_focus, FOCUS); gl.uniform2fv(P_FLOOR.u.u_fog, FOGR);
    var blobs = [], addBlobs = function (m, s) {
      MOTORS.forEach(function (mt) { var w = xf(m, [mt[0], PROP_Y, mt[1]]); blobs.push(w[0], w[2], 0.125, 0.30 * s); });
      var c = xf(m, [0, 0, 0]); blobs.push(c[0], c[2], 0.15, 0.42 * s);
    };
    addBlobs(mOn, 1); addBlobs(mOff, 0.32 * ghost);
    gl.uniform4fv(P_FLOOR.u.u_blob, new Float32Array(blobs)); gl.uniform1i(P_FLOOR.u.u_nblob, blobs.length / 4);
    gl.bindVertexArray(Q_FLOOR.vao); gl.drawArrays(gl.TRIANGLES, 0, 6);

    /* room and fan wall */
    gl.useProgram(P_LIT.p);
    gl.uniformMatrix4fv(P_LIT.u.u_vp, false, VP); gl.uniform3fv(P_LIT.u.u_eye, EYE); gl.uniform3fv(P_LIT.u.u_focus, FOCUS); gl.uniform2fv(P_LIT.u.u_fog, FOGR);
    drawMesh(M_ROOM, IDENT, 0, null);
    gl.useProgram(P_FAN.p);
    gl.uniformMatrix4fv(P_FAN.u.u_vp, false, VP); gl.uniform3fv(P_FAN.u.u_focus, FOCUS); gl.uniform3fv(P_FAN.u.u_eye, EYE); gl.uniform2fv(P_FAN.u.u_fog, FOGR);
    gl.uniform1f(P_FAN.u.u_spin, spinPhase); gl.uniform1f(P_FAN.u.u_blur, fanOn);
    gl.bindVertexArray(Q_FAN.vao); gl.drawArrays(gl.TRIANGLES, 0, 6);

    /* the vehicle with preview, solid */
    gl.useProgram(P_LIT.p);
    drawMesh(M_VEH, mOn, 0, null);

    /* lines on the floor and in the air */
    ribN = 0;
    var GREY = [0.62, 0.66, 0.70], TAPE = [0.80, 0.69, 0.30], WHITE = [0.90, 0.93, 0.95];
    /* outline of the room and the two floor lines of the walkway */
    ribbon([FAR_X, 0, LEFT_Z], [FAR_X, WALL_H, LEFT_Z], 1.2, GREY, 0.42);
    ribbon([FAR_X, WALL_H, LEFT_Z], [FAR_X, WALL_H, 7], 1.2, GREY, 0.42, 0.0);
    ribbon([FAR_X, WALL_H, LEFT_Z], [-9, WALL_H, LEFT_Z], 1.2, GREY, 0.42, 0.0);
    ribbon([FAR_X, 0, LEFT_Z], [FAR_X, 0, 7], 1.0, GREY, 0.30, 0.0);
    ribbon([FAR_X, 0, LEFT_Z], [-9, 0, LEFT_Z], 1.0, GREY, 0.30, 0.0);
    ribbon([FAR_X, 0.004, RAIL_Z], [-9, 0.004, RAIL_Z], 1.6, TAPE, 0.34, 0.0);
    ribbon([FAR_X, 0.004, RAIL2_Z], [-9, 0.004, RAIL2_Z], 1.6, TAPE, 0.34, 0.0);
    /* take-off mark */
    ribbon([-0.11, 0.004, 0], [0.11, 0.004, 0], 2.2, TAPE, 0.85); ribbon([0, 0.004, -0.11], [0, 0.004, 0.11], 2.2, TAPE, 0.85);
    /* distance to the fan wall */
    var DZ = 1.12, dimA = 1 - smooth(FAN_CMD + 0.6, ARRIVE - 0.6, t);
    if (dimA > 0.01) {
      ribbon([0, 0.004, DZ], [WALL_X, 0.004, DZ], 1.2, GREY, 0.55 * dimA);
      ribbon([0, 0.004, DZ - 0.07], [0, 0.004, DZ + 0.07], 1.2, GREY, 0.55 * dimA); ribbon([WALL_X, 0.004, DZ - 0.07], [WALL_X, 0.004, DZ + 0.07], 1.2, GREY, 0.55 * dimA);
      ribbon([0, 0.004, 0.13], [0, 0.004, DZ - 0.07], 1.0, GREY, 0.16 * dimA);
    }
    /* hover point: a line straight up from the take-off mark */
    for (i = 0; i < 16; i++) ribbon([0, 0.004 + i * 0.05, 0], [0, 0.004 + i * 0.05 + 0.028, 0], 1.2, GREY, 0.7);
    /* each vehicle's position, dropped to the height where its push is measured */
    ribbon(xf(mOn, [0, -0.205, 0]), [xOn, Y_ON, on.p[2]], 1.2, WITH, 0.55);
    if (ghost > 0.01) ribbon(xf(mOff, [0, -0.205, 0]), [xOff, Y_OFF, off.p[2]], 1.2, WITHOUT, 0.55 * ghost);
    /* the furthest each was pushed (mean of three flights) */
    var reach = function (x, y, col, a) {
      if (a <= 0.01) return;
      ribbon([0, y, 0], [x, y, 0], 2.0, col, 0.95 * a);
      ribbon([x, y - 0.032, 0], [x, y + 0.032, 0], 2.0, col, 0.95 * a);
      ribbon([0, y - 0.032, 0], [0, y + 0.032, 0], 2.0, col, 0.95 * a);
    };
    reach(-PEAK_OFF, Y_OFF, WITHOUT, L_OFF.vis(t)); reach(-PEAK_ON, Y_ON, WITH, L_ON.vis(t));
    /* safety tethers, slack: one from above, one anchored behind */
    var tether = function (m, a) {
      if (a <= 0.01) return;
      var top = xf(m, [-0.035, 0.150, 0]), up = [0.10, 4.2, 0.05], low = xf(m, [0, -0.205, 0]), back = [-1.9, 0.0, 0.0], n = 14, j, u, a0, a1;
      for (j = 0; j < n; j++) {
        u = j / n; a0 = [lerp(top[0], up[0], u) + 0.05 * Math.sin(Math.PI * u), lerp(top[1], up[1], u), lerp(top[2], up[2], u)];
        u = (j + 1) / n; a1 = [lerp(top[0], up[0], u) + 0.05 * Math.sin(Math.PI * u), lerp(top[1], up[1], u), lerp(top[2], up[2], u)];
        ribbon(a0, a1, 2.3, [0.86, 0.70, 0.16], 0.95 * a);
      }
      for (j = 0; j < n; j++) {
        u = j / n; a0 = [lerp(low[0], back[0], u), lerp(low[1], back[1], u) - 0.34 * Math.sin(Math.PI * u) * (1 - u * 0.4), lerp(low[2], back[2], u)];
        u = (j + 1) / n; a1 = [lerp(low[0], back[0], u), lerp(low[1], back[1], u) - 0.34 * Math.sin(Math.PI * u) * (1 - u * 0.4), lerp(low[2], back[2], u)];
        ribbon(a0, a1, 1.5, [0.75, 0.78, 0.80], 0.55 * a);
      }
    };
    tether(mOn, 1);
    /* wind */
    if (gust > 0.004) {
      var span = 5.2, sp;
      for (i = 0; i < STREAKS.length; i++) {
        sp = STREAKS[i]; k = (sp.ph + streakClock * sp.sp / span) % 1; p = WALL_X - 0.02 - k * span;
        var len = sp.len * (0.35 + 0.65 * gust), al = 0.26 * sp.a * gust * smooth(0, 0.07, k) * (1 - smooth(0.42, 0.92, k)), mid = p - len * 0.72;
        ribbon([p, sp.y, sp.z], [mid, sp.y, sp.z], 1.3, WHITE, 0.0, al);
        ribbon([mid, sp.y, sp.z], [p - len, sp.y, sp.z], 1.3, WHITE, al, 0.0);
      }
    }
    gl.useProgram(P_RIB.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    gl.bindVertexArray(ribVao); gl.bindBuffer(gl.ARRAY_BUFFER, ribBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, ribData.subarray(0, ribN * 8)); gl.drawArrays(gl.TRIANGLES, 0, ribN);

    /* the vehicle without preview, as an outline: depth first, then colour, so it stays clean */
    gl.useProgram(P_LIT.p);
    if (ghost > 0.01) {
      gl.depthMask(true); gl.colorMask(false, false, false, false); drawMesh(M_VEH, mOff, 1, null);
      gl.colorMask(true, true, true, true); gl.depthMask(false); gl.depthFunc(gl.EQUAL); drawMesh(M_VEH, mOff, 1, [WITHOUT[0], WITHOUT[1], WITHOUT[2], 0.95 * ghost]);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(false); drawMesh(M_PROP, mOff, 2, [1, 1, 1, 0.07 * ghost]);
    }
    var held = L_OFF.vis(t) * smooth(0.07, 0.19, Math.abs(xOff - X_PEAK_OFF));
    if (held > 0.01) {
      var mHeld = poseAt(DATA.off, T_PEAK_OFF).m;
      gl.depthMask(true); gl.colorMask(false, false, false, false); drawMesh(M_VEH, mHeld, 1, null);
      gl.colorMask(true, true, true, true); gl.depthMask(false); gl.depthFunc(gl.EQUAL); drawMesh(M_VEH, mHeld, 1, [WITHOUT[0], WITHOUT[1], WITHOUT[2], 0.30 * held]);
      gl.depthFunc(gl.LEQUAL);
    }
    gl.depthMask(false); drawMesh(M_PROP, mOn, 2, [1, 1, 1, 0.20]);
    gl.depthMask(true); gl.disable(gl.BLEND);

    /* labels */
    L_SEES.pos = [xOn + 0.42, on.p[1] + 0.22, 0];
    k = "preview: wind in " + Math.max(ARRIVE - t, 0).toFixed(1) + " s";
    if (L_SEES.text !== k) { L_SEES.text = k; L_SEES.el.textContent = k; L_SEES.w = L_SEES.el.offsetWidth; }
    for (i = 0; i < labels.length; i++) {
      q = clip(VP, labels[i].pos); k = labels[i].vis(t) * (1 - fog(labels[i].pos));
      if (q[3] > 0.1 && labels[i].note) { p = (q[0] / q[3] * 0.5 + 0.5) * cssW; k *= smooth(34, 58, Math.min(p, cssW - p)); }      /* notes fade near the edge instead of being cut */
      if (q[3] < 0.1 || k < 0.02) { labels[i].el.style.opacity = "0"; continue; }
      labels[i].el.style.opacity = k.toFixed(3);
      p = (q[0] / q[3] * 0.5 + 0.5) * cssW;
      if (labels[i].keepIn && labels[i].w) p = Math.max(8, Math.min(p, cssW - 8 - labels[i].w));
      labels[i].el.style.transform = "translate(" + p.toFixed(1) + "px," + ((0.5 - q[1] / q[3] * 0.5) * cssH).toFixed(1) + "px) " + labels[i].shift;
    }
    if (ui.wind) ui.wind.textContent = wind.toFixed(1);
    if (ui.range && !ui.scrubbing) { ui.range.value = t.toFixed(2); }
    if (ui.range) ui.range.style.setProperty("--done", ((t - T0) / (T1 - T0) * 100).toFixed(2) + "%");
    if (tracePast) { tracePast.setAttribute("width", ((t - T0) / DT).toFixed(2)); trace.style.setProperty("--k", ((t - T0) / (T1 - T0)).toFixed(4)); }
  }

  /* ---------------------------------------------------------------- trace under the scene
     Both vehicles' position error along the wind against time, on the same time axis as the slider.
     Downwind is drawn downward. What has been replayed is drawn in full; the rest is faint. */
  var trace = root.querySelector("[data-lab-trace]"), tracePast = null;
  if (trace) (function () {
    var NS = "http://www.w3.org/2000/svg", ABOVE = 9, BELOW = 33, SCALE_CM = 10, n = DATA.n, svg = document.createElementNS(NS, "svg");
    function el(name, attrs, parent) { var e = document.createElementNS(NS, name), k; for (k in attrs) e.setAttribute(k, attrs[k]); (parent || svg).appendChild(e); return e; }
    function line(a) { var d = "", i; for (i = 0; i < n; i += 2) d += (i ? "L" : "M") + i + " " + (-a[i]).toFixed(2); return d + "L" + (n - 1) + " " + (-a[n - 1]).toFixed(2); }
    svg.setAttribute("viewBox", "0 " + (-ABOVE) + " " + (n - 1) + " " + (ABOVE + BELOW)); svg.setAttribute("preserveAspectRatio", "none");
    tracePast = el("rect", { x: 0, y: -ABOVE, width: 0, height: ABOVE + BELOW }, el("clipPath", { id: "lab-trace-past" }, el("defs", {})));
    [FAN_CMD, ARRIVE, FULL].forEach(function (t) { var x = ((t - T0) / DT).toFixed(1); el("line", { x1: x, y1: -ABOVE, x2: x, y2: BELOW, "class": "lab__trace-event" }); });
    el("line", { x1: 0, y1: 0, x2: n - 1, y2: 0, "class": "lab__trace-base" });
    [["off", "without"], ["on", "with"]].forEach(function (p) {
      var d = line(DATA[p[0]].x), g;
      el("path", { d: d, "class": "lab__trace-line lab__trace-line--" + p[1] + " is-ahead" });
      g = el("g", { "clip-path": "url(#lab-trace-past)" });
      el("path", { d: d + "L" + (n - 1) + " 0L0 0Z", "class": "lab__trace-fill lab__trace-fill--" + p[1] }, g);
      el("path", { d: d, "class": "lab__trace-line lab__trace-line--" + p[1] }, g);
    });
    trace.insertBefore(svg, trace.firstChild);
    trace.style.setProperty("--zero", (ABOVE / (ABOVE + BELOW)).toFixed(4)); trace.style.setProperty("--ten", (SCALE_CM / (ABOVE + BELOW)).toFixed(4));
    var scale = trace.querySelector(".lab__trace-scale"); if (scale) scale.textContent = SCALE_CM + " cm";
    /* press or drag on the trace to move through the flight */
    var held = false;
    function to(e) { var r = trace.getBoundingClientRect(); started = true; if (playing) setPlaying(false); seek(T0 + clamp((e.clientX - r.left - 7) / (r.width - 14), 0, 1) * (T1 - T0)); }
    trace.addEventListener("pointerdown", function (e) { if (e.button) return; held = true; try { trace.setPointerCapture(e.pointerId); } catch (err) {} to(e); });
    trace.addEventListener("pointermove", function (e) { if (held) to(e); });
    trace.addEventListener("pointerup", function () { held = false; }); trace.addEventListener("pointercancel", function () { held = false; });
  })();

  /* ---------------------------------------------------------------- playback and controls */
  var ui = { wind: root.querySelector("[data-lab-wind]"), range: root.querySelector("[data-lab-time]"), play: root.querySelector("[data-lab-play]"), scrubbing: false };
  function setPlaying(on) {
    playing = on; root.classList.toggle("is-playing", on);
    if (ui.play) ui.play.setAttribute("aria-label", on ? "Pause" : (time >= T1 - 0.01 ? "Play again" : "Play"));
    if (on) { lastTs = 0; requestAnimationFrame(tick); }
  }
  function tick(ts) {
    if (!playing && !needsDraw) return;
    var dt = lastTs ? Math.min((ts - lastTs) / 1000, 0.5) : 0; lastTs = ts;       /* real time, also on a slow device */
    if (playing) {
      time += dt;
      if (time >= T1) { time = T1; setPlaying(false); }
    }
    draw();
    if (playing) requestAnimationFrame(tick);
  }
  function invalidate() { if (!playing && !needsDraw) { needsDraw = true; requestAnimationFrame(tick); } else needsDraw = true; }
  function seek(t) { time = clamp(t, T0, T1); invalidate(); if (ui.play) ui.play.setAttribute("aria-label", playing ? "Pause" : (time >= T1 - 0.01 ? "Play again" : "Play")); }

  if (ui.range) {
    ui.range.min = T0; ui.range.max = T1.toFixed(2); ui.range.step = 0.02; ui.range.value = T0;
    ui.range.addEventListener("input", function () { started = true; ui.scrubbing = true; if (playing) setPlaying(false); seek(parseFloat(ui.range.value)); });
    ui.range.addEventListener("change", function () { ui.scrubbing = false; });
  }
  if (ui.play) ui.play.addEventListener("click", function () {
    started = true;
    if (playing) { setPlaying(false); return; }
    if (time >= T1 - 0.01) { time = T0; orbit.az = 0; orbit.el = 0; }
    setPlaying(true);
  });
  /* place the three events on the time bar */
  Array.prototype.forEach.call(root.querySelectorAll("[data-lab-at]"), function (el) {
    var at = { fan: FAN_CMD, arrive: ARRIVE, full: FULL }[el.getAttribute("data-lab-at")];
    el.style.setProperty("--at-n", ((at - T0) / (T1 - T0)).toFixed(4));
  });

  /* drag to look around; on a touch screen only sideways, so the page still scrolls */
  stage.addEventListener("pointerdown", function (e) {
    if (e.button !== undefined && e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, az: orbit.az, el: orbit.el, touch: e.pointerType === "touch" }; stage.classList.add("is-dragging");
    try { stage.setPointerCapture(e.pointerId); } catch (err) {}
  });
  stage.addEventListener("pointermove", function (e) {
    if (!drag) return;
    orbit.az = clamp(drag.az - (e.clientX - drag.x) * 0.0045, -0.75, 0.6);
    if (!drag.touch) orbit.el = clamp(drag.el + (e.clientY - drag.y) * 0.0035, -0.2, 0.55);
    invalidate();
  });
  function endDrag() { drag = null; stage.classList.remove("is-dragging"); }
  stage.addEventListener("pointerup", endDrag); stage.addEventListener("pointercancel", endDrag);
  stage.addEventListener("dblclick", function () { orbit.az = 0; orbit.el = 0; invalidate(); });

  function resized() { sized = false; invalidate(); }
  if (window.ResizeObserver) new ResizeObserver(resized).observe(stage);
  window.addEventListener("resize", resized);
  canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); setPlaying(false); root.classList.remove("is-live"); });

  /* start. The first frame is drawn before the canvas replaces the still picture.
     The replay runs once when the scene is first seen, pauses while it is out of sight, and waits for the play button
     if the visitor asked for reduced motion (they see the moment of the furthest push instead). */
  time = reduce ? T_PEAK_OFF : T0; resize(); draw();
  root.classList.add("is-live");
  var bar = root.querySelector(".lab__bar"); if (bar) bar.hidden = false;
  var resume = false;
  if (window.IntersectionObserver) {
    new IntersectionObserver(function (entries) {
      var e = entries[entries.length - 1];
      if (e.intersectionRatio >= 0.55 && !started && !reduce) { started = true; time = T0; setPlaying(true); }
      else if (e.intersectionRatio >= 0.3 && resume) { resume = false; setPlaying(true); }
      else if (e.intersectionRatio <= 0.02 && playing) { resume = true; setPlaying(false); }
    }, { threshold: [0, 0.02, 0.3, 0.55] }).observe(stage);
  }
  document.addEventListener("visibilitychange", function () { if (document.hidden && playing) setPlaying(false); });

  /* for making the still picture */
  root.labScene = { seek: function (t) { setPlaying(false); seek(t); sized = false; draw(); }, peak: T_PEAK_OFF, t0: T0, t1: T1 };
})();
