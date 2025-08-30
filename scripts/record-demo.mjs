#!/usr/bin/env node
/**
 * Record a demo video of the landing page:
 *  - Load local server (user should already be serving, else we start a static server)
 *  - Scroll down slowly, then faster, then back up
 *  - Toggle theme cycle a few times (dark -> dim -> light -> dark)
 *  - Save an MP4 & WebM in ./demo-output
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = path.join(__dirname, '..', 'demo-output');

if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR);

// Configurable target
const TARGET_URL = process.env.DEMO_URL || 'http://localhost:3000';

async function ensureServer() {
  // Lightweight check to see if server responds; user can also run their own dev server.
  try {
    const res = await fetch(TARGET_URL, { method: 'GET' });
    if (res.ok) return true;
  } catch {}
  console.log('[demo] Target not reachable at', TARGET_URL);
  console.log('Start your static server: npx serve . --port 3000 (or adjust DEMO_URL)');
  return false;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ========== Motion Helpers (world-class smooth) ========== //
async function scrollToY(page, { targetY, duration, easing='linear' }) {
  await page.evaluate(({ targetY, duration, easing }) => {
    return new Promise(res => {
      const startY = window.scrollY;
      const dist = targetY - startY;
      if (Math.abs(dist) < 2) { window.scrollTo(0, targetY); return res(); }
      const start = performance.now();
      const easeFns = {
        linear: t => t,
        easeInOut: t => (t<.5? 2*t*t : 1 - Math.pow(-2*t + 2, 2)/2),
        easeOutQuad: t => 1 - (1-t)*(1-t),
        easeInQuad: t => t*t
      };
      const ease = easeFns[easing] || easeFns.linear;
      function step(now){
        const t = Math.min(1, (now - start)/duration);
        const y = startY + dist * ease(t);
        window.scrollTo(0,y);
        if (t<1) requestAnimationFrame(step); else res();
      }
      requestAnimationFrame(step);
    });
  }, { targetY, duration, easing });
  await sleep(90);
}

async function scrollByVelocity(page, { distance, pxPerSec, easing='linear' }) {
  const dur = Math.max(120, Math.abs(distance)/pxPerSec*1000);
  const targetY = await page.evaluate((d)=> window.scrollY + d, distance);
  await scrollToY(page,{ targetY, duration: dur, easing });
}

// ========== Visual Enhancement Injection (pointer, highlights) ========== //
async function injectDemoHelpers(page){
  const wantPointer = process.env.DEMO_POINTER === '1';
  await page.addStyleTag({ content: `
    html.demo-mode body { ${wantPointer ? 'cursor:none!important;' : ''} }
    #demoPointer{${wantPointer? '' : 'display:none;'}position:fixed;top:0;left:0;width:20px;height:20px;margin:-10px 0 0 -10px;border:2px solid var(--accent,#7BC7FF);border-radius:50%;pointer-events:none;z-index:99999;box-shadow:0 0 0 3px rgba(123,199,255,.2);transition:transform .22s cubic-bezier(.4,.8,.2,1);mix-blend-mode:screen;}
    .section.demo-highlight{outline:2px solid var(--accent);outline-offset:2px;animation:hl 1s ease forwards;}@keyframes hl{0%{outline-color:var(--accent);}90%{outline-color:var(--accent);}100%{outline-color:transparent;}}
  `});
  await page.evaluate((wantPointer)=>{
    document.documentElement.classList.add('demo-mode','demo-capture');
    if(wantPointer && !document.getElementById('demoPointer')){const p=document.createElement('div');p.id='demoPointer';document.body.appendChild(p);} }, wantPointer);
}

async function movePointer(page, { x, y, steps=18 }){
  // animate via JS for consistent capture (Playwright native cursor not in video)
  const start = await page.evaluate(()=>({ x: window.__dpX|| innerWidth/2, y: window.__dpY|| 120 }));
  for(let i=1;i<=steps;i++){
    const t=i/steps; const cx=start.x + (x-start.x)*t; const cy=start.y + (y-start.y)*t;
    await page.evaluate(({cx,cy})=>{
      const p=document.getElementById('demoPointer'); if(p){p.style.transform=`translate(${cx}px,${cy}px)`; window.__dpX=cx; window.__dpY=cy;}
    },{cx,cy});
    await sleep(8);
  }
}

async function pulseSection(page, id){
  await page.evaluate((id)=>{
    const el=document.getElementById(id); if(!el) return; el.classList.add('demo-highlight'); setTimeout(()=>el.classList.remove('demo-highlight'),900);
  }, id);
}

// ========== Timeline Engine ========== //
async function runTimeline(page, steps){
  for(const step of steps){
    if(step.type==='scrollTo'){
      const max = await page.evaluate(()=>document.body.scrollHeight - innerHeight);
      const y = Math.max(0, Math.min(max, step.y));
      await scrollToY(page,{ targetY:y, duration: step.duration, easing: step.easing});
    } else if(step.type==='scrollBy'){
      await scrollByVelocity(page,{ distance: step.distance, pxPerSec: step.pxPerSec, easing: step.easing});
    } else if(step.type==='themeCycle'){
      for(let i=0;i<step.count;i++){ if(process.env.DEMO_POINTER==='1') await movePointer(page,{x:step.pointer?.x||140,y:step.pointer?.y||90}); await page.click('#themeToggle'); await sleep(step.delay||550);}
    } else if(step.type==='highlight'){
      await pulseSection(page, step.id);
    } else if(step.type==='pause'){
      await sleep(step.ms);
    }
  }
}

async function record() {
  const serverReady = await ensureServer();
  if (!serverReady) process.exit(1);

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: parseInt(process.env.DEMO_WIDTH||'1440'), height: parseInt(process.env.DEMO_HEIGHT||'900') },
    deviceScaleFactor: 1,
    recordVideo: { dir: OUTPUT_DIR, size: { width: parseInt(process.env.DEMO_WIDTH||'1440'), height: parseInt(process.env.DEMO_HEIGHT||'900') } }
  });
  const page = await context.newPage();

  console.log('[demo] Navigating...');
  await page.goto(TARGET_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle');

  await injectDemoHelpers(page);

  // Gather sections for highlighting
  const sections = await page.evaluate(()=> Array.from(document.querySelectorAll('.section, .hero')).map(s=>s.id||'overview'));
  // heroHeight no longer used
  const totalHeight = await page.evaluate(()=> document.body.scrollHeight - innerHeight);

  // Build timeline (sequence of cinematic beats)
  const timeline = [
    { type:'pause', ms:500 },
    { type:'themeCycle', count:1, delay:520 },
    { type:'scrollBy', distance: totalHeight*0.5, pxPerSec:600, easing:'easeInOut' },
    { type:'highlight', id: sections[1] },
    { type:'scrollTo', y: totalHeight, duration: 1800, easing:'easeOutQuad' },
    { type:'pause', ms:400 },
    { type:'themeCycle', count:2, delay:520 },
    { type:'scrollBy', distance: -totalHeight, pxPerSec:800, easing:'easeInOut' },
    { type:'pause', ms:480 },
    { type:'themeCycle', count:3, delay:480 },
    { type:'pause', ms:520 }
  ];

  console.log('[demo] Running timeline...');
  await runTimeline(page, timeline);

  // Normalize end theme to dark
  const endTheme = await page.getAttribute('html','data-theme');
  if(endTheme !== 'dark') {
    await page.click('#themeToggle');
    await sleep(500);
  }

  await sleep(600);
  await context.close();
  await browser.close();

  // Locate most recent video
  const files = fs.readdirSync(OUTPUT_DIR).filter(f => /\.webm$/.test(f));
  if (files.length) {
    files.sort((a,b)=> fs.statSync(path.join(OUTPUT_DIR,b)).mtimeMs - fs.statSync(path.join(OUTPUT_DIR,a)).mtimeMs);
    const latest = files[0];
    const webmPath = path.join(OUTPUT_DIR, latest);
    console.log('[demo] Video saved:', path.join('demo-output', latest));

    if (process.env.DEMO_TRANSCODE_MP4 === '1') {
      const mp4Out = webmPath.replace(/\.webm$/, '.mp4');
      console.log('[demo] Transcoding to MP4 (requires ffmpeg)...');
      const ff = spawnSync('ffmpeg', ['-y','-i', webmPath, '-c:v','libx264','-preset','slow','-crf','20','-pix_fmt','yuv420p', mp4Out], { stdio: 'inherit' });
      if (ff.status === 0) console.log('[demo] MP4 saved:', mp4Out); else console.log('[demo] ffmpeg not available or failed.');
    }
  } else {
    console.log('[demo] No video file found (Playwright version may differ).');
  }
}

record().catch(e => { console.error(e); process.exit(1); });
