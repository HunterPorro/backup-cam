# Backup Cam

Turn any two phones into a backup camera. The old phone rides on the back of the car as the **Camera**, and your main phone up front is the **Screen**. No app install, no wiring: it all runs in Safari or Chrome.

**Open it:** https://hunterporro.github.io/backup-cam/

## Use it
1. On the old phone, open the link and tap **Camera**. Allow camera access. It shows a 6-digit code and a QR.
2. Mount it on the rear window or bumper, facing back.
3. On your main phone, open the link, tap **Screen**, and type the code. You can also scan the QR with the iPhone Camera app.
4. Keep both screens on. For the lowest lag, put the Camera phone on your main phone's hotspot so the video goes straight between the two phones.

On the Screen there's a mute button (bottom left) and settings (bottom right). Settings cover guide lines, mirroring, object boxes, where warnings come from, and sensitivity.

## How it works
- **Video:** WebRTC peer-to-peer using the rear camera (`facingMode: environment`). Signaling goes through the free PeerJS cloud broker, so I run no server. It reconnects by itself if the link drops (ICE failure, broker drop, stalled video watchdog, or a Camera page reload).
- **Proximity warning:** runs on the Screen phone.
  - *Objects:* COCO-SSD lite (TF.js, WebGL) finds people, cars, bikes and so on. It scores how big each one is and how low it reaches inside the guide-line corridor.
  - *Depth AI:* Depth Anything V2 small (ONNX through transformers.js, WebGPU or WASM, in a worker). It compares how near the corridor looks against the ground just behind the bumper, which catches walls and poles the detector can't name.
  - The more cautious of the two wins. Zones are **CLEAR / CLOSE / STOP**. Beeps speed up as things get closer and turn solid at STOP.
  - **It's an estimate from the picture, not a measurement.** There's no LiDAR, so always check your mirrors.
- `?loopback=1`: a test mode where Screen uses its own camera, so you can tune sensitivity with one phone.

## Tests
`tests/ai.mjs` runs headless Chrome with a fake camera and checks that the AI zones work. `tests/signal.mjs` checks pairing through the PeerJS broker. `tests/e2e.mjs` is the full two-browser video test, which needs a network that allows WebRTC UDP.

## Credits
- PeerJS (MIT)
- qrcode-generator (MIT)
- TensorFlow.js and COCO-SSD (Apache-2.0)
- transformers.js (Apache-2.0)
- Depth Anything V2 small (Apache-2.0)
