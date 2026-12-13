# Backup Cam

Two phones, one backup camera. An old phone rides on the back of the car as the **Camera**; the phone up front is the **Screen**. You get live video, guide lines, and beeps that speed up as something gets close. It runs in Safari or Chrome, so there's nothing to install and no server of mine in the loop.

**Open it:** https://hunterporro.github.io/backup-cam/
**Only have one phone?** Watch the simulated drive: https://hunterporro.github.io/backup-cam/?demo
**Curious about the Camera side?** Preview it with a simulated feed: https://hunterporro.github.io/backup-cam/?demo=camera

<p>
  <img src="docs/screenshots/desktop-landing.png" alt="The landing page: a rendered red concept car parked in bay 14 of a night-time garage, with the opening headline beside it">
</p>
<p>
  <img src="docs/screenshots/phone-home.png" width="250" alt="Home screen on a phone: the garage render behind the headline and the Camera and Screen choices">
  <img src="docs/screenshots/phone-camera-pairing.png" width="250" alt="Camera phone: the viewfinder above a concrete board with the pairing code on a licence plate and a QR code">
  <img src="docs/screenshots/phone-screen-live.png" width="250" alt="Screen phone during the simulated drive: the rendered rear-camera view filling the screen, guide lines, a box around the car behind, and a green Clear readout">
</p>

## Using it

1. On the old phone, open the link and tap **Camera**. It shows a six-digit code on a licence plate, plus a QR code.
2. Mount it on the rear window or bumper, facing back.
3. On your main phone, tap **Screen** and type the code, or scan the QR with the camera app. It connects as soon as the sixth digit goes in.
4. Keep both screens on. For the lowest lag, put the Camera phone on your main phone's hotspot so the video goes straight between them.

On the Screen, the bottom-left button mutes the beeps and the bottom-right one opens settings: where warnings come from, how early to warn, night view, mirroring, and dragging the guide lines to fit your car.

**The distance is an estimate from one camera picture, not a measurement.** There's no LiDAR or ultrasonic sensor here. Check your mirrors.

## What's in it

- **Pairing that catches typos.** The sixth digit is a Luhn check digit, so a mistyped code is flagged before anything goes over the network.
- **A link that heals itself.** The Screen reconnects with backoff if the broker drops, the peer connection fails, or frames stop arriving, and it says which of those is happening.
- **Two ways of judging distance.** An object detector names things (people, cars, bikes); a depth model sees things it can't name, like walls and poles. The more cautious of the two wins.
- **Guide lines that mean something.** At standard sensitivity, a warning fires when an object's base crosses into the yellow or red band you see on screen.
- **Beeps and haptics like a parking sensor.** Slow pulses at CLOSE, faster as it nears, a solid tone at STOP, a buzz when the zone gets worse.
- **Night view.** Dark scenes are detected from the picture's brightness and lifted, with hysteresis so it doesn't flicker at dusk.
- **Link quality you can read.** Bars, lag, frame rate, packet loss, and whether video goes direct or through a relay.
- **Camera phone extras.** Torch control from the Screen, the Camera's battery level shown up front, a dim mode to save its battery, and a wake lock on both sides.
- **Fast repeat visits.** A service worker caches the app; the AI models download only when the Screen first needs them.

## How it works

```
 Camera phone                                   Screen phone
 ┌──────────────────────┐   PeerJS broker   ┌───────────────────────────────┐
 │ getUserMedia (rear)  │◄── signalling ───►│ ScreenLink (state machine)    │
 │ RTCPeerConnection ───┼──── video (P2P) ──┼─► <video> ─┬─► overlay canvas │
 │ data channel  ◄──────┼── hello/status/ ──┼──►         │   guide lines,   │
 │  torch, battery      │   ping/torch      │            │   brackets       │
 └──────────────────────┘                   │            ├─► COCO-SSD lite  │
                                            │            ├─► depth worker   │
                                            │            ▼                  │
                                            │   fuse → ZoneFilter → beeps   │
                                            └───────────────────────────────┘
```

- **Video** is WebRTC peer to peer. The free PeerJS cloud broker only introduces the two phones. The sender is tuned for motion: a 2.5 Mbps cap, and frame rate kept over resolution when the network struggles.
- **Objects:** COCO-SSD lite on TF.js (WebGL), about nine times a second. Each box is scored mainly by where it meets the ground relative to the guide lines, then by size, and discounted if it's outside the path.
- **Depth:** Depth Anything V2 small through transformers.js in a module worker, on WebGPU with a WASM fallback. It compares how near the path looks with the ground just behind the bumper. If it's too slow on a phone, it's skipped and the settings say so.
- **Zones** go CLEAR → CLOSE → STOP. They get worse at once and ease off only after 700 ms of calm, so a single noisy frame can't silence a warning.

## Code layout

```
src/
  core/       pure logic, no DOM: pairing codes, message protocol, guide-line
              geometry, scoring and zone filter, beep cadence, link quality,
              night detection. All of it has unit tests.
  net/        ScreenLink (connect, retry, heartbeat) and getStats parsing
  ai/         lazy model loading, detection and depth loops, depth worker
  ui/         DOM helpers, the plate input, overlay canvas, audio, wake lock
  demo/       the simulated rear camera: rendered frames, streamed like a camera
  camera.js   the Camera phone
  screen.js   the Screen phone
  main.js     routing between home, camera, join, screen and demo
styles/       tokens, base, and one file per view
vendor/       PeerJS, QR generator, TF.js, COCO-SSD and its weights
```

It's a static site with no build step: native ES modules, served as they are by GitHub Pages.

## Developing

Needs Node 20 or newer. There are no npm packages to install.

```sh
npm start        # serves the app at http://localhost:8099
npm test         # unit tests for src/core
npm run check    # parses and links every module, catching bad imports
```

Phones only allow the camera on HTTPS or localhost, so to try it on a phone, serve it over HTTPS. With one phone, add `?loopback=1` before tapping **Screen** to run its own camera through the whole pipeline.

`tests/e2e/` holds browser tests that drive headless Chrome with a fake camera: `ai.mjs` checks the warning zones, `signaling.mjs` checks pairing through the broker, and `two-phones.mjs` streams video between two browsers (it needs a network that allows WebRTC over UDP). They use `puppeteer-core` with a local Chrome, set by `CHROME=/path/to/chrome`.

The landing page's garage is a Blender render. `tools/render_garage.py` builds the scene (a night-time parking garage around the CarConcept model, lit by its strip lights and a Poly Haven HDRI) and renders the car reversing into bay 14 with Cycles, one frame per step of scroll progress, for a wide and a tall framing. `tools/pack_frames.py` turns those into the WebP frames in `assets/garage/` and writes `frames.json`, which also holds the bumper-to-wall distance of each frame so the sensor readout matches the picture. `src/ui/garage-frames.js` plays them back as you scroll. See the header of `render_garage.py` for the commands; a full render of both framings takes about two hours on a four-core CPU.

The demo's simulated camera comes from the same scene. `tools/render_rearcam.py` renders the view from the back of the car as it reverses towards a second, parked CarConcept, one frame per distance, and records the parked car's outline in each frame; `tools/pack_rearcam.py` writes them to `assets/demo/`. `src/demo/scene.js` shows the frame for its scripted distance and hands the outline to the Screen as if the AI had found it.

CI runs `npm test` and `npm run check` on every push.

## Credits

- [PeerJS](https://peerjs.com) (MIT)
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT)
- [TensorFlow.js](https://www.tensorflow.org/js) and COCO-SSD (Apache-2.0)
- [transformers.js](https://github.com/huggingface/transformers.js) (Apache-2.0)
- [Depth Anything V2](https://github.com/DepthAnything/Depth-Anything-V2) small (Apache-2.0)
- [Archivo](https://github.com/Omnibus-Type/Archivo) typeface by Omnibus-Type (SIL Open Font License, see `assets/fonts/OFL.txt`)
- [CarConcept](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) © 2024 Darmstadt Graphics Group GmbH, model and textures by Eric Chadwick, based on a CC0 model by Unity Fan, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changed here: the colour variants and the brand logos were removed and the textures resized; it appears in the rendered garage frames.
- Lighting HDRI from [Poly Haven](https://polyhaven.com) (CC0), via [@pmndrs/assets](https://github.com/pmndrs/assets)
- Garage frames rendered with [Blender](https://www.blender.org) Cycles
