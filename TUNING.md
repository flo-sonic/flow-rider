# Grade-command tuning (KICKR Core)

`src/physics/PIDController.ts` smooths the simulated grade sent to the trainer once per
second (FTMS op `0x11`), targeting the route grade 5 s ahead of the rider
(`LOOK_AHEAD_S` in `src/ride/RideEngine.ts`).

**Framing.** The trainer does not report the grade it applied, so "measured" is our own last
command. This is a command-rate limiter / slew filter, not a closed control loop:
`update()` returns `lastCommand + kp·e + ki·∫e − kd·d(lastCommand)/dt`, with the integral
clamped to ±1. Expect to tune for *feel* (no hunting, no lag on hairpins), not for a
measured error signal.

Current defaults: `kp = 0.8, ki = 0.1, kd = 0.05`, integral limit 1 — a 0→5 % step settles
within 0.25 % in 5 ticks without overshoot above 5.5 % (unit-tested).

## Procedure (fill in with the trainer)

1. Demo-mode sanity check: `D` overlay shows *look-ahead target* vs *last commanded grade*.
2. On the KICKR, ride Alpe d'Huez at a steady ~200 W. Note motor noise/hunting at grade
   changes and whether resistance arrives before or after the visual ramp.
3. Hunting → lower `kp` (0.6). Late resistance → raise `kp` or `LOOK_AHEAD_S`.
4. Record each run below.

| Date | kp / ki / kd | Look-ahead | Notes |
|---|---|---|---|
| | 0.8 / 0.1 / 0.05 | 5 s | defaults, not yet ridden on hardware |

### Trainer control on pause and end

A ride sends at most one resistance or ERG update at a time. Manual pause and
normal ride end request flat resistance after any command already in flight.
The HUD reports the acknowledged control mode separately from the power source.
Trainer response codes and command failures can be checked in the diagnostics log.

The simulated Control Point verifies ordering and recovery from a transient refusal.
With a physical FTMS trainer, check manual pause, resume, ride end, and disconnect
during a pending ERG command. Record the trainer model and firmware and confirm
that the resistance actually eases when the trainer acknowledges the flat command.
