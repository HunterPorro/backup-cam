// Browser test: pairing handshake only (offer/answer through the PeerJS broker).
// CHROME=... node tests/e2e/signaling.mjs http://127.0.0.1:8099/
import puppeteer from 'puppeteer-core';
const U=(process.argv[2]||'http://127.0.0.1:8099/')+'?debug=3';
const args=['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'];
const a=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',headless:'new',args}), b=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',headless:'new',args});
const cam=await a.newPage(), scr=await b.newPage(); const L=[];
await cam.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true});await scr.setViewport({width:844,height:390,deviceScaleFactor:2,isMobile:true});
cam.on('console',m=>L.push('CAM '+m.text())); scr.on('console',m=>L.push('SCR '+m.text()));
await cam.goto(U); await scr.goto(U); await cam.click('#btn-camera');
for(let i=0;i<60 && !(await cam.evaluate(()=>bcam.peerOpen));i++) await new Promise(r=>setTimeout(r,500));
const code=await cam.evaluate(()=>bcam.code); console.log('camera registered on PeerJS cloud, code',code);
await scr.click('#btn-screen'); await scr.type('#join-code',code); // connects on the sixth digit
await new Promise(r=>setTimeout(r,9000));
const has=s=>L.some(l=>l.includes(s));
console.log('screen sent OFFER, camera got it:', has('Set remoteDescription:OFFER'));
console.log('camera sent ANSWER, screen got it:', has('Set remoteDescription:ANSWER'));
console.log('camera saw screen:', has('CAM [bcam] screen connecting'));
await cam.screenshot({path:(process.env.SHOTS || 'shots') + '/live-camera-paired-waiting.png'}); await scr.screenshot({path:(process.env.SHOTS || 'shots') + '/live-screen-connecting.png'});
await a.close(); await b.close();
