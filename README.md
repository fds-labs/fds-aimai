# FDS-AimAI

Apache-2.0 research prototype for authorized test environments.

## V0.1.0 prototype
Copy root `main.js` into the FDS plugin editor and manually run it. Choose Simulation (no permissions needed) or Read-only vision (screen permission and system screen-sharing consent required). Select only an authorized test application. Cancel exits. No real device control, network, persistence or model downloads are performed.

Simulation uses bounded proportional control, synthetic episode management and deterministic gain search. Vision detects red markers and smooths a single track; it does not identify game entities. The modes are independent. This is not a trained reinforcement-learning agent.

## Tests
Simulation mode runs four episode checks and five vision checks. The pure JS core passed these checks in the FDS JavaScript sandbox. Held-out synthetic MSE: 0.002545 versus 0.030728 baseline. Live capture and full plugin runner remain unverified. No signed .fdsmod is included; use the FDS editor share function to sign/export manually.

## Files
- main.js: unified entry
- vision/main.js: standalone read-only vision
- simulation/: standalone simulation and episode tests
- benchmarks/main.js: original live capture benchmark (30 frames, loop FPS not raw capture FPS)

## License
Apache-2.0; see LICENSE.

## Development update
Chinese menu, selectable 30/300/900-frame read-only sessions, fresh tracker per session, and synthetic online heuristic gain adaptation. Three additional deterministic adaptation checks. No real device control or persistent learning; live runner not yet verified.

Synthetic closed-loop arena combines candidate detection, tracking, bounded two-axis simulated movement and episode feedback. Three additional checks. No device input.
