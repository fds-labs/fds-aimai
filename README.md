# FDS-AimAI

Apache-2.0 research project for FDS-based computer vision, adaptive control and learning in authorized game test environments.

## V0.0.1 — live vision benchmark

Copy `benchmarks/main.js` into the FDS plugin editor, enable screen access, and run it while sharing an authorized test application. Choose capture scale 1, 2 or 4. Repeat with moving content and report the printed JSON. No taps, uploads, screenshots saved to disk, or model downloads are performed.

The benchmark measures sequential frame acquisition, reported frame age, color search and RGBA extraction. Loop FPS includes processing and still frames; it is not raw capture FPS. Results are milliseconds unless otherwise labeled. The 30-second budget is checked between iterations, not a hard timeout. Stop via FDS if needed.

## Status

Live APIs verified against the FDS development workspace, not yet against an installed phone build. ONNX, touch latency, OCR and persistence remain separate future tests. No trained model or signed plugin is included.

## License

Apache License 2.0; see LICENSE.
