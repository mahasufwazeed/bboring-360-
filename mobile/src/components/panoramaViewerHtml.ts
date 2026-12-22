import { iconPaths } from '../tours/markerIcons';
import { colors } from '../theme';
import { LAB_UI } from '../config/variant';
import { TOUR_PROJECTION_JS } from '../tours/projection';
import type { Hotspot, ViewAngle } from '../tours/model';

/**
 * Starting horizontal field of view for a full 360°. 95° on a portrait phone looks very wide
 * (about 133° top to bottom), so the Lab app opens closer in: 55° across is about 95° top to
 * bottom on a 9:19 screen, close to what the phone camera itself shows.
 */
const FULL_SPHERE_INITIAL_HFOV = LAB_UI ? 55 : 95;
/**
 * Self-contained WebGL 360Â° viewer page for the panorama viewer WebView. Kept free of React Native
 * imports so the generated HTML can be exercised in a plain browser.
 */

/**
 * Build a self-contained WebGL 360Â° viewer supporting smooth transitions between
 * Normal Equirectangular Sphere navigation (rectilinear, k=0) and Stereographic
 * Nadir-facing Wide-FOV "Tiny Planet" projection (k=1).
 */
export function buildViewerHtml(
  imageUrl: string,
  width: number | null,
  height: number | null,
  haov?: number,
  vaov?: number,
  loadTimeoutMs = 25000,
  tour?: { hotspots: Hotspot[]; opening: ViewAngle }
): string {
  let effHaov = 360;
  let effVaov = 180;
  let minYaw = -180;
  let maxYaw = 180;
  let minPitch = -89.5;
  let maxPitch = 89.5;
  let initialHfov = FULL_SPHERE_INITIAL_HFOV;

  if (typeof haov === 'number' && typeof vaov === 'number' && haov > 0 && vaov > 0) {
    effHaov = Math.max(30, Math.min(360, haov));
    effVaov = Math.max(20, Math.min(180, vaov));
    if (effHaov < 350) {
      minYaw = -effHaov / 2;
      maxYaw = effHaov / 2;
      initialHfov = Math.min(95, Math.max(45, effHaov * 0.72));
    }
    if (effVaov < 178) {
      minPitch = -effVaov / 2;
      maxPitch = effVaov / 2;
    }
  } else if (width && height && width / height > 2.05) {
    effVaov = Math.max(30, Math.min(180, Math.round((360 * height) / width)));
    minPitch = -effVaov / 2;
    maxPitch = effVaov / 2;
  }

  const viewerConfig = JSON.stringify({
    imageUrl,
    haov: effHaov,
    vaov: effVaov,
    minYaw,
    maxYaw,
    minPitch,
    maxPitch,
    initialHfov,
    loadTimeoutMs,
    tour: tour ?? null,
  }).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body, #glCanvas {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: ${colors.canvas};
      touch-action: none;
      -webkit-user-select: none;
      user-select: none;
      display: block;
    }
    #tourHotspots { position: fixed; inset: 0; pointer-events: none; overflow: hidden; transition: opacity .25s ease; }
    #tourHotspots.busy { opacity: 0; }
    #tourHotspots.busy * { pointer-events: none !important; }
    /* Hotspots: a small white ring where a door/stair/info point is; the name only shows when the
       point is near the middle of the view (or on hover), so labels don't cover the room. */
    .tour-hotspot { position: absolute; left: 0; top: 0; width: 44px; height: 44px; margin: -22px 0 0 -22px; padding: 0; border: 0; background: transparent; pointer-events: auto; cursor: pointer; -webkit-tap-highlight-color: transparent; will-change: transform; }
    .tour-hotspot .ring { position:absolute; inset:1px; border-radius:50%; border:2px solid currentColor; background:transparent; display:grid; place-items:center; color:#baff58; filter:drop-shadow(0 1px 2px #001b12) drop-shadow(0 0 1px #001b12); transition:transform .15s ease; }
    .tour-hotspot:hover .ring, .tour-hotspot:active .ring { transform:scale(1.1); }
    .tour-hotspot .tip { position: absolute; left: 50%; top: calc(100% + 3px); transform: translateX(-50%); background: rgba(5,40,27,.94); color: #fff; font: 600 12px/1.2 system-ui,sans-serif; padding: 6px 10px; border-radius: 14px; white-space: nowrap; max-width: 180px; overflow: hidden; text-overflow: ellipsis; opacity: 0; transition: opacity .2s ease; pointer-events: none; }
    .tour-hotspot:hover .tip, .tour-hotspot.near .tip { opacity: 1; }
    /* Walk arrow lying on the floor in front of the viewer, pointing toward its door. */
    .tour-arrow { position: absolute; left: 0; top: 0; width: 64px; height: 40px; margin: -20px 0 0 -32px; padding: 0; border: 0; background: transparent; pointer-events: auto; cursor: pointer; -webkit-tap-highlight-color: transparent; will-change: transform; opacity: .92; }
    .tour-arrow:hover, .tour-arrow:active { opacity: 1; }
    .tour-arrow svg { width: 100%; height: 100%; overflow: visible; display: block; }
    #fallback {
      position: fixed;
      inset: 0;
      display: none;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 14px;
      padding: 28px;
      background: ${colors.canvas};
      color: #F6FAF1;
      font: 14px/1.45 -apple-system, Roboto, sans-serif;
      text-align: center;
    }
    #fallback button {
      padding: 10px 20px;
      border: 0;
      border-radius: 10px;
      background: ${colors.accent};
      color: ${colors.accentInk};
      font-weight: 700;
      font-size: 14px;
    }
  </style>
</head>
<body>
  <canvas id="glCanvas"></canvas>
  <div id="tourHotspots"></div>
  <div id="fallback" role="alert">
    <div class="msg">Unable to display this panorama.</div>
    <button id="retryBtn" type="button">Retry</button>
  </div>
  <script>
    (function () {
      var CFG = ${viewerConfig};
      var post = function (payload) {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify(payload));
        } else if (CFG.tour && window.parent !== window) { window.parent.postMessage(payload, "*"); }
      };

      var canvas = document.getElementById('glCanvas');
      var gl = canvas.getContext('webgl', { antialias: true, alpha: false, preserveDrawingBuffer: false })
        || canvas.getContext('experimental-webgl', { antialias: true, alpha: false });

      if (!gl) {
        document.getElementById('fallback').style.display='flex';
        post({ type: 'error', message: 'WebGL is unavailable in this WebView.' });
        return;
      }

      var vsSource = [
        'attribute vec2 aPos;',
        'varying vec2 vUv;',
        'void main() {',
        '  vUv = aPos;',
        '  gl_Position = vec4(aPos, 0.0, 1.0);',
        '}'
      ].join('\\n');

      var fsSource = [
        'precision highp float;',
        'varying vec2 vUv;',
        'uniform sampler2D uTex;',
        'uniform float uAspect;',
        'uniform float uYaw;',
        'uniform float uPitch;',
        'uniform float uHfov;',
        'uniform float uStereo;',
        'uniform float uHaovRad;',
        'uniform float uVaovRad;',
        'uniform float uAlpha;',
        '',
        'const float PI = 3.14159265358979323846;',
        '',
        'void main() {',
        '  float k = clamp(uStereo, 0.0, 1.0);',
        '  float halfAngle = uHfov / (2.0 * (1.0 + k));',
        '  float scale = tan(halfAngle);',
        '  float px = vUv.x * scale;',
        '  float py = (vUv.y * scale) / max(0.25, uAspect);',
        '  float s2 = px * px + py * py;',
        '',
        '  // Generalized perspective (k=0) to stereographic (k=1) inverse projection on unit sphere',
        '  float disc = 1.0 + (1.0 - k * k) * s2;',
        '  float t = (k + sqrt(max(0.0, disc))) / (s2 + 1.0);',
        '  vec3 dCam = normalize(vec3(t * px, t * py, t - k));',
        '',
        '  // Rotate camera ray by pitch (around X) then yaw (around Y)',
        '  float cp = cos(uPitch);',
        '  float sp = sin(uPitch);',
        '  vec3 dPitch = vec3(dCam.x, dCam.y * cp + dCam.z * sp, -dCam.y * sp + dCam.z * cp);',
        '',
        '  float cy = cos(uYaw);',
        '  float sy = sin(uYaw);',
        '  vec3 dWorld = vec3(dPitch.x * cy + dPitch.z * sy, dPitch.y, -dPitch.x * sy + dPitch.z * cy);',
        '',
        '  float lon = atan(dWorld.x, dWorld.z);',
        '  float lat = asin(clamp(dWorld.y, -1.0, 1.0));',
        '',
        '  float u = 0.5 + (lon / uHaovRad);',
        '  float v = 0.5 - (lat / uVaovRad);',
        '',
        '  if (uHaovRad < 6.20 && (u < 0.0 || u > 1.0)) {',
        '    gl_FragColor = vec4(0.023, 0.027, 0.035, uAlpha);',
        '    return;',
        '  }',
        '  if (uVaovRad < 3.12 && (v < 0.0 || v > 1.0)) {',
        '    gl_FragColor = vec4(0.023, 0.027, 0.035, uAlpha);',
        '    return;',
        '  }',
        '',
        '  u = fract(u);',
        '  v = clamp(v, 0.001, 0.999);',
        '  gl_FragColor = vec4(texture2D(uTex, vec2(u, v)).rgb, uAlpha);',
        '}'
      ].join('\\n');

      function compileShader(type, src) {
        var shader = gl.createShader(type);
        gl.shaderSource(shader, src);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          throw new Error(gl.getShaderInfoLog(shader) || 'Shader compile error');
        }
        return shader;
      }

      var program;
      try {
        var vs = compileShader(gl.VERTEX_SHADER, vsSource);
        var fs = compileShader(gl.FRAGMENT_SHADER, fsSource);
        program = gl.createProgram();
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
          throw new Error(gl.getProgramInfoLog(program) || 'Program link error');
        }
      } catch (e) {
        post({ type: 'error', message: e && e.message ? e.message : 'Failed to initialize WebGL shader.' });
        return;
      }

      gl.useProgram(program);
      var quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      var aPosLoc = gl.getAttribLocation(program, 'aPos');
      gl.enableVertexAttribArray(aPosLoc);
      gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, 0, 0);

      var uTexLoc = gl.getUniformLocation(program, 'uTex');
      var uAspectLoc = gl.getUniformLocation(program, 'uAspect');
      var uYawLoc = gl.getUniformLocation(program, 'uYaw');
      var uPitchLoc = gl.getUniformLocation(program, 'uPitch');
      var uHfovLoc = gl.getUniformLocation(program, 'uHfov');
      var uStereoLoc = gl.getUniformLocation(program, 'uStereo');
      var uHaovLoc = gl.getUniformLocation(program, 'uHaovRad');
      var uVaovLoc = gl.getUniformLocation(program, 'uVaovRad');
      var uAlphaLoc = gl.getUniformLocation(program, 'uAlpha');

      function createPanoTexture() {
        var t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, CFG.haov >= 355 ? gl.REPEAT : gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return t;
      }
      var tex = createPanoTexture();

      var DEG2RAD = Math.PI / 180;
      var state = {
        yaw: CFG.tour ? CFG.tour.opening.yawDeg : 0,
        pitch: CFG.tour ? CFG.tour.opening.pitchDeg : 0,
        hfov: CFG.tour ? (CFG.tour.opening.hfov || CFG.initialHfov) : CFG.initialHfov,
        stereo: 0,
        tinyPlanet: false,
        autoRotate: false,
        velYaw: 0,
        velPitch: 0,
        textureReady: false,
      };

      var anim = null;
      ${TOUR_PROJECTION_JS}
      var tourLayer = document.getElementById('tourHotspots'), tourButtons = [], placing = false, showLabels = false;
      // Room-to-room transition state: the door last tapped (to walk toward it), hotspots that
      // arrive while a transition runs, and the outgoing room's texture while it fades out.
      var lastTap = null, transitioning = false, pendingHotspots = null, fade = null, goSeq = 0;
      var returnPosition = null;
      // Translate the entry button's screen position into the new room's panorama.
      function anchorReturn(points) {
        var w = canvas.clientWidth, h = canvas.clientHeight, o = CFG.tour.opening;
        if (!w || !h) return points;
        var view = {yaw:o.yawDeg, pitch:o.pitchDeg, hfov:o.hfov || CFG.initialHfov, stereo:0};
        var x = (returnPosition ? returnPosition.x : .5) * w;
        var y = (returnPosition ? returnPosition.y : .5) * h;
        var occupied = points.filter(function(p){return !p.previewReturn;}).map(function(p){
          return tourProject(p.yawDeg,p.pitchDeg,view,w,h);
        });
        // Prefer the tapped location, then nearby clear space around other doors.
        var best = null, score = -1;
        for (var offset of [0,-84,84,-168,168]) {
          for (var dx of [0,-100,100]) {
            var ax = Math.max(48,Math.min(w-48,x+dx)), ay = Math.max(30,Math.min(h-110,y+offset));
            var clearance = occupied.reduce(function(d,p){
              return p ? Math.min(d,Math.hypot((p.x-ax)/100,(p.y-ay)/82)) : d;
            },1);
            if (clearance > score) { best = tourUnproject(ax,ay,view,w,h); score = clearance; }
            if (score >= 1) break;
          }
          if (score >= 1) break;
        }
        return points.map(function(p){return p.previewReturn ? Object.assign({},p,best) : p;});
      }
      var markerPaths = ${JSON.stringify(iconPaths)};
      var ARROW_SVG = '<svg viewBox="0 0 64 40" aria-hidden="true"><path d="M8 32 L32 9 L56 32" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 32 L32 9 L56 32" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      window.__tourSetHotspots = function(hotspots) {
        if (!CFG.tour) return;
        if (transitioning) { pendingHotspots = hotspots || []; return; }
        tourLayer.replaceChildren(); tourButtons = [];
        anchorReturn(hotspots || []).forEach(function(h) {
          var go = function(e) {
            e.stopPropagation();
            if (h.kind !== 'info') {
              var rect = e.currentTarget.getBoundingClientRect();
              lastTap = { position:{x:(rect.left+rect.width/2)/canvas.clientWidth,y:(rect.top+rect.height/2)/canvas.clientHeight}, yawDeg: h.yawDeg, pitchDeg: h.pitchDeg, t: performance.now() };
              // Viewing (not editing): start stepping toward the door now, while the app loads the
              // next room.
              if (!showLabels && !placing && !transitioning) startApproach(h.yawDeg, h.pitchDeg);
            }
            post({type:'tourHotspot',id:h.id});
          };
          var kind = h.kind === 'info' ? 'info' : h.kind === 'stairs' ? 'stairs' : 'room';
          var button = document.createElement('button');
          button.className = 'tour-hotspot tour-' + kind; button.type = 'button'; button.style.display = 'none';
          button.setAttribute('aria-label', h.label);
          var ring = document.createElement('span'); ring.className = 'ring';
          var icon = kind === 'info' ? 'info' :
            ['door','stairs','lift','hallway'].indexOf(h.displayIcon) >= 0 ? h.displayIcon :
            kind === 'stairs' ? 'stairs' : 'door';
          button.setAttribute('data-icon',icon);
          var svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
          svg.setAttribute('viewBox','0 0 24 24');
          svg.setAttribute('width','26'); svg.setAttribute('height','26');
          svg.setAttribute('aria-hidden','true');
          var path = document.createElementNS(svg.namespaceURI,'path');
          path.setAttribute('d',h.previewReturn ? 'M9 5L3 11L9 17M3 11H14Q21 11 21 19' : markerPaths[icon]);
          path.setAttribute('stroke','currentColor'); path.setAttribute('fill','none');
          path.setAttribute('stroke-width','2'); path.setAttribute('stroke-linecap','round');
          path.setAttribute('stroke-linejoin','round');
          svg.appendChild(path); ring.appendChild(svg);
          var tip = document.createElement('span'); tip.className = 'tip'; tip.textContent = h.label;
          if (h.previewReturn) {
            ring.style.background = 'rgba(5,40,27,.85)';
            tip.style.opacity = '1';
            tip.style.pointerEvents = 'auto';
            tip.style.maxWidth = '140px';
          }
          button.appendChild(ring); button.appendChild(tip);
          button.addEventListener('click', go);
          tourLayer.appendChild(button);
          // A floor arrow for doors and stairs at about eye level; a point already on the floor
          // needs none.
          var arrow = null;
          if (!h.previewReturn && kind !== 'info' && h.pitchDeg > -30) {
            arrow = document.createElement('button');
            arrow.className = 'tour-arrow'; arrow.type = 'button'; arrow.style.display = 'none';
            arrow.setAttribute('aria-label', 'Go to ' + h.label);
            arrow.innerHTML = ARROW_SVG;
            arrow.addEventListener('click', go);
            tourLayer.insertBefore(arrow, tourLayer.firstChild);
          }
          tourButtons.push({h:h,button:button,arrow:arrow});
        });
      };
      window.__tourPlace = function(on) { placing = !!on; canvas.style.cursor = placing ? 'crosshair' : ''; };
      window.__tourShowLabels = function(on) { showLabels = !!on; };
      window.__tourGetView = function() { post({type:'tourOpening',yawDeg:state.yaw,pitchDeg:state.pitch,hfov:state.hfov}); };
      window.__tourSetView = function(view) { if (!CFG.tour) return; anim = null; state.tinyPlanet=false; state.stereo=0; state.velYaw=state.velPitch=0; state.yaw=clampYaw(view.yawDeg); state.pitch=clampPitch(view.pitchDeg); state.hfov=clampHfov(view.hfov||CFG.initialHfov); };
      function layoutTourHotspots() {
        if (!CFG.tour) return;
        var w=canvas.clientWidth,h=canvas.clientHeight,cx=w/2,cy=h/2,near=Math.min(w,h)*0.22;
        var arrowsOn = !placing && state.stereo < 0.2;
        var s = Math.max(0.6, Math.min(1.6, 55 / Math.max(20, state.hfov)));
        // Arrows lie on the floor in the lower part of whatever view is showing.
        var halfV = Math.atan(Math.tan(state.hfov * DEG2RAD / 2) / Math.max(0.25, w / Math.max(1, h))) / DEG2RAD;
        var arrowPitch = Math.max(-60, Math.min(-18, state.pitch - halfV * 0.62));
        tourButtons.forEach(function(entry) {
          var p=tourProject(entry.h.yawDeg,entry.h.pitchDeg,state,w,h);
          var visible=p && p.x>=-30 && p.x<=w+30 && p.y>=-30 && p.y<=h+30;
          entry.button.style.display=visible?'block':'none';
          if(visible) {
            entry.button.style.transform='translate3d('+p.x+'px,'+p.y+'px,0)';
            entry.button.classList.toggle('near', showLabels || Math.hypot(p.x-cx,p.y-cy) < near);
          }
          if (entry.arrow) {
            // Two points on the floor along the door's direction give the arrow's on-screen heading.
            // Keep the walk cue only when its destination icon is outside the view.
            var a0 = arrowsOn && !visible ? tourProject(entry.h.yawDeg, arrowPitch, state, w, h) : null;
            var a1 = a0 ? tourProject(entry.h.yawDeg, arrowPitch + 5, state, w, h) : null;
            var av = a0 && a1 && a0.x>=-40 && a0.x<=w+40 && a0.y>=-40 && a0.y<=h+40;
            entry.arrow.style.display = av ? 'block' : 'none';
            if (av) {
              var ang = Math.atan2(a1.y-a0.y, a1.x-a0.x) * 180 / Math.PI + 90;
              entry.arrow.style.transform = 'translate3d('+a0.x+'px,'+a0.y+'px,0) rotate('+ang+'deg) scale('+s+','+(s*0.62)+')';
            }
          }
        });
      }
      if (CFG.tour) window.__tourSetHotspots(CFG.tour.hotspots);


      function clampYaw(y) {
        if (CFG.haov < 350) {
          return Math.max(CFG.minYaw, Math.min(CFG.maxYaw, y));
        }
        return ((y + 180) % 360 + 360) % 360 - 180;
      }

      function clampPitch(p) {
        if (state.tinyPlanet || (anim && anim.toStereo > 0.5) || state.stereo > 0.15) {
          return Math.max(-90, Math.min(90, p));
        }
        return Math.max(CFG.minPitch, Math.min(CFG.maxPitch, p));
      }

      function clampHfov(f) {
        var isPlanetView = state.tinyPlanet || state.stereo > 0.35 || (anim && anim.toStereo > 0.5);
        var minF = isPlanetView ? 120 : 35;
        var maxF = isPlanetView ? 315 : 125;
        return Math.max(minF, Math.min(maxF, f));
      }

      function easeInOutCubic(t) {
        return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      }

      function resizeCanvas() {
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        var w = Math.max(1, Math.floor(window.innerWidth * dpr));
        var h = Math.max(1, Math.floor(window.innerHeight * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
          gl.viewport(0, 0, w, h);
        }
      }

      function renderFrame() {
        if (!state.textureReady) return;
        resizeCanvas();
        gl.useProgram(program);
        gl.uniform1i(uTexLoc, 0);
        gl.uniform1f(uAspectLoc, canvas.width / Math.max(1, canvas.height));
        gl.uniform1f(uHaovLoc, CFG.haov * DEG2RAD);
        gl.uniform1f(uVaovLoc, CFG.vaov * DEG2RAD);
        gl.disable(gl.BLEND);
        drawView(tex, state, 1);
        if (fade) {
          // The room being left is drawn over the new one and fades out.
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          drawView(fade.tex, fade.view, fade.alpha);
          gl.disable(gl.BLEND);
        }
        layoutTourHotspots();
      }

      function drawView(texture, view, alpha) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1f(uYawLoc, view.yaw * DEG2RAD);
        gl.uniform1f(uPitchLoc, view.pitch * DEG2RAD);
        gl.uniform1f(uHfovLoc, view.hfov * DEG2RAD);
        gl.uniform1f(uStereoLoc, view.stereo);
        gl.uniform1f(uAlphaLoc, alpha);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      var lastTickMs = performance.now();
      function loop(nowMs) {
        var dt = Math.min(0.05, Math.max(0.001, (nowMs - lastTickMs) / 1000));
        lastTickMs = nowMs;

        if (fade) {
          var ft = Math.min(1, (nowMs - fade.startMs) / fade.durationMs);
          var fe = easeInOutCubic(ft);
          fade.alpha = 1 - fe;
          // Keep walking into the old room as it disappears.
          fade.view.hfov = fade.fromHfov + (fade.toHfov - fade.fromHfov) * fe;
          if (ft >= 1) {
            gl.deleteTexture(fade.tex);
            fade = null;
            tourLayer.classList.remove('busy');
          }
        }

        if (anim) {
          var elapsed = nowMs - anim.startMs;
          var rawT = Math.min(1, elapsed / anim.durationMs);
          var e = easeInOutCubic(rawT);
          state.yaw = anim.fromYaw + anim.deltaYaw * e;
          state.pitch = anim.fromPitch + (anim.toPitch - anim.fromPitch) * e;
          state.hfov = anim.fromHfov + (anim.toHfov - anim.fromHfov) * e;
          state.stereo = anim.fromStereo + (anim.toStereo - anim.fromStereo) * e;
          if (rawT >= 1) {
            state.yaw = clampYaw(anim.fromYaw + anim.deltaYaw);
            state.pitch = anim.toPitch;
            state.hfov = anim.toHfov;
            state.stereo = anim.toStereo;
            anim = null;
          }
        } else {
          if (state.autoRotate && !touchState.dragging) {
            state.yaw = clampYaw(state.yaw + dt * 10.0);
          }
          if (!touchState.dragging && (Math.abs(state.velYaw) > 0.01 || Math.abs(state.velPitch) > 0.01)) {
            state.yaw = clampYaw(state.yaw + state.velYaw * dt);
            state.pitch = clampPitch(state.pitch + state.velPitch * dt);
            var damping = Math.exp(-6.5 * dt);
            state.velYaw *= damping;
            state.velPitch *= damping;
          }
        }

        renderFrame();
        requestAnimationFrame(loop);
      }

      var touchState = {
        dragging: false,
        pinching: false,
        lastX: 0,
        lastY: 0,
        lastMoveMs: 0,
        pinchStartDist: 0,
        pinchStartHfov: 95,
      };

      function getTouchDist(t1, t2) {
        var dx = t1.clientX - t2.clientX;
        var dy = t1.clientY - t2.clientY;
        return Math.sqrt(dx * dx + dy * dy);
      }

      canvas.addEventListener('touchstart', function (ev) {
        anim = null;
        if (ev.touches.length === 1) {
          touchState.dragging = true;
          touchState.pinching = false;
          touchState.lastX = ev.touches[0].clientX;
          touchState.lastY = ev.touches[0].clientY;
          touchState.lastMoveMs = performance.now();
          state.velYaw = 0;
          state.velPitch = 0;
        } else if (ev.touches.length >= 2) {
          touchState.dragging = false;
          touchState.pinching = true;
          touchState.pinchStartDist = getTouchDist(ev.touches[0], ev.touches[1]);
          touchState.pinchStartHfov = state.hfov;
        }
      }, { passive: false });

      canvas.addEventListener('touchmove', function (ev) {
        ev.preventDefault();
        if (ev.touches.length === 1 && touchState.dragging) {
          var now = performance.now();
          var dt = Math.max(0.004, (now - touchState.lastMoveMs) / 1000);
          var dx = ev.touches[0].clientX - touchState.lastX;
          var dy = ev.touches[0].clientY - touchState.lastY;
          touchState.lastX = ev.touches[0].clientX;
          touchState.lastY = ev.touches[0].clientY;
          touchState.lastMoveMs = now;

          var sens = (state.tinyPlanet ? 115 : state.hfov) / Math.max(320, window.innerWidth);
          var dYaw = -dx * sens;
          var dPitch = state.tinyPlanet ? dy * sens * 0.55 : dy * sens;
          state.yaw = clampYaw(state.yaw + dYaw);
          state.pitch = clampPitch(state.pitch + dPitch);
          state.velYaw = dYaw / dt;
          state.velPitch = dPitch / dt;
        } else if (ev.touches.length >= 2 && touchState.pinching) {
          var dist = getTouchDist(ev.touches[0], ev.touches[1]);
          if (touchState.pinchStartDist > 8) {
            var ratio = touchState.pinchStartDist / Math.max(8, dist);
            state.hfov = clampHfov(touchState.pinchStartHfov * ratio);
          }
        }
      }, { passive: false });

      canvas.addEventListener('touchend', function (ev) {
        if (ev.touches.length === 0) {
          touchState.dragging = false;
          touchState.pinching = false;
        } else if (ev.touches.length === 1) {
          touchState.pinching = false;
          touchState.dragging = true;
          touchState.lastX = ev.touches[0].clientX;
          touchState.lastY = ev.touches[0].clientY;
        }
      });

      var mouseDragging = false;
      canvas.addEventListener('mousedown', function (ev) {
        anim = null;
        mouseDragging = true;
        touchState.dragging = true;
        touchState.lastX = ev.clientX;
        touchState.lastY = ev.clientY;
        state.velYaw = 0;
        state.velPitch = 0;
      });
      window.addEventListener('mousemove', function (ev) {
        if (!mouseDragging) return;
        var dx = ev.clientX - touchState.lastX;
        var dy = ev.clientY - touchState.lastY;
        touchState.lastX = ev.clientX;
        touchState.lastY = ev.clientY;
        var sens = (state.tinyPlanet ? 115 : state.hfov) / Math.max(320, window.innerWidth);
        state.yaw = clampYaw(state.yaw - dx * sens);
        state.pitch = clampPitch(state.pitch + dy * sens);
      });
      window.addEventListener('mouseup', function () {
        mouseDragging = false;
        touchState.dragging = false;
      });
      canvas.addEventListener('wheel', function (ev) {
        ev.preventDefault();
        state.hfov = clampHfov(state.hfov + ev.deltaY * 0.08);
      }, { passive: false });

      // The round badge on the floor (14 deg round straight down) opens the website pop-up.
      // Only pictures that carry it react: the ring between its rim and its lettering is lime.
      var hasBadge = false;
      function findBadge(image, w, h) {
        hasBadge = false;
        if (CFG.haov >= 355 && CFG.vaov >= 178) {
          try {
            var c = document.createElement('canvas'); c.width = 64; c.height = 1;
            var x = c.getContext('2d');
            x.drawImage(image, 0, h * (1 - 12.6 / 180), w, h * 0.4 / 180, 0, 0, 64, 1);
            var d = x.getImageData(0, 0, 64, 1).data, lime = 0;
            for (var i = 0; i < d.length; i += 4) {
              if (d[i + 1] > 165 && d[i + 1] - d[i + 2] > 70 && d[i + 1] - d[i] > 20) lime++;
            }
            hasBadge = lime >= 45;
          } catch (e) { /* unreadable picture: no tap target */ }
        }
      }
      function isOnBadge(clientX, clientY) {
        if (!hasBadge) return false;
        var w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
        var k = Math.max(0, Math.min(1, state.stereo));
        var scale = Math.tan(state.hfov * DEG2RAD / (2 * (1 + k)));
        var px = (clientX / w * 2 - 1) * scale, py = (1 - clientY / h * 2) * scale / Math.max(0.25, w / h);
        var s2 = px * px + py * py;
        var t = (k + Math.sqrt(Math.max(0, 1 + (1 - k * k) * s2))) / (s2 + 1);
        var dx = t * px, dy = t * py, dz = t - k, p = state.pitch * DEG2RAD;
        var down = -(dy * Math.cos(p) + dz * Math.sin(p)) / Math.sqrt(dx * dx + dy * dy + dz * dz);
        return down >= Math.cos(14 * DEG2RAD);
      }
      var tapDown = null;
      canvas.addEventListener('pointerdown', function (e) {
        tapDown = e.isPrimary === false ? null : { x: e.clientX, y: e.clientY, t: performance.now() };
      });
      canvas.addEventListener('pointermove', function(e) {
        if (CFG.tour && tapDown && (Math.abs(e.clientX-tapDown.x)+Math.abs(e.clientY-tapDown.y)>12)) tapDown=null;
      });
      canvas.addEventListener('pointercancel', function(){ if(CFG.tour)tapDown=null; });
      function handleTap(e) {
        var d = tapDown; tapDown = null;
        if (!d || performance.now() - d.t > 500 || Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 12) return;
        if (CFG.tour && placing) {
          var a = tourUnproject(e.clientX,e.clientY,state,canvas.clientWidth,canvas.clientHeight);
          post({type:'tourPlace',yawDeg:a.yawDeg,pitchDeg:a.pitchDeg}); return;
        }
        if (isOnBadge(e.clientX, e.clientY)) post({ type: 'badgeTap' });
      }
      canvas.addEventListener(CFG.tour ? 'pointerup' : 'click', handleTap);

      function animateTo(targetPitch, targetHfov, targetStereo, durationMs, targetYaw) {
        state.velYaw = 0;
        state.velPitch = 0;
        var nextYaw = typeof targetYaw === 'number' ? targetYaw : state.yaw;
        var deltaYaw = ((nextYaw - state.yaw + 180) % 360 + 360) % 360 - 180;
        anim = {
          startMs: performance.now(),
          durationMs: durationMs || 700,
          fromYaw: state.yaw,
          deltaYaw: deltaYaw,
          fromPitch: state.pitch,
          toPitch: targetPitch,
          fromHfov: state.hfov,
          toHfov: targetHfov,
          fromStereo: state.stereo,
          toStereo: targetStereo,
        };
      }

      window.__setTinyPlanet = function (enabled) {
        state.tinyPlanet = Boolean(enabled);
        if (state.tinyPlanet) {
          // Smoothly transition into stereographic nadir-facing wide-FOV Little Planet projection
          animateTo(-90, 275, 1.0, 720);
        } else {
          // Smoothly animate back to normal equirectangular sphere navigation
          animateTo(0, CFG.initialHfov, 0.0, 720);
        }
      };

      window.__resetView = function () {
        if (state.tinyPlanet) {
          animateTo(-90, 275, 1.0, 480, 0);
        } else {
          animateTo(CFG.tour ? CFG.tour.opening.pitchDeg : 0, CFG.tour ? (CFG.tour.opening.hfov || CFG.initialHfov) : CFG.initialHfov, 0.0, 480, CFG.tour ? CFG.tour.opening.yawDeg : 0);
        }
      };

      window.__setAutoRotate = function (enabled) {
        state.autoRotate = Boolean(enabled);
      };

      window.__applyNativeGyroDelta = function (dYaw, dPitch) {
        anim = null;
        state.yaw = clampYaw(state.yaw + dYaw);
        if (!state.tinyPlanet) {
          state.pitch = clampPitch(state.pitch + dPitch);
        }
      };

      var gyroListener = null;
      var lastAlpha = null;
      var lastBeta = null;
      window.__setGyro = function (enabled) {
        if (gyroListener) {
          window.removeEventListener('deviceorientation', gyroListener);
          gyroListener = null;
        }
        lastAlpha = null;
        lastBeta = null;
        if (!enabled) {
          post({ type: 'gyroState', active: false, mode: 'off' });
          return;
        }
        // Let React Native DeviceMotion drive smooth 30Hz native gyro deltas across Android/iOS
        post({ type: 'needNativeGyro' });
      };

      // ---- Texture loading: explicit errors + timeout instead of a silent black sphere ----
      var fallbackEl = document.getElementById('fallback');
      var fallbackMsgEl = fallbackEl.querySelector('.msg');
      var loadAttempt = 0;
      var loadSettled = false;
      var loadTimer = null;
      var loopStarted = false;

      function showFallback(message) {
        fallbackMsgEl.textContent = message;
        fallbackEl.style.display = 'flex';
      }

      function hideFallback() {
        fallbackEl.style.display = 'none';
      }

      function failLoad(code, message) {
        if (loadSettled) return;
        loadSettled = true;
        if (loadTimer) clearTimeout(loadTimer);
        state.textureReady = false;
        showFallback(message);
        post({ type: 'error', code: code, message: message });
      }

      function isPow2(n) {
        return n > 0 && (n & (n - 1)) === 0;
      }

      function floorPow2(n) {
        var p = 1;
        while (p * 2 <= n) p *= 2;
        return p;
      }

      function uploadTexture(image, widthLimit, target) {
        var targetTex = target || tex;
        var srcW = image.naturalWidth;
        var srcH = image.naturalHeight;
        if (!srcW || !srcH) {
          throw new Error('The panorama image decoded with zero size.');
        }
        var gpuMax = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048;
        var maxTex = widthLimit ? Math.min(gpuMax, widthLimit) : gpuMax;
        var wrapAround = CFG.haov >= 355;
        var texW = srcW;
        var texH = srcH;
        if (texW > maxTex || texH > maxTex) {
          var ratio = Math.min(maxTex / texW, maxTex / texH);
          texW = Math.max(2, Math.floor(texW * ratio));
          texH = Math.max(2, Math.floor(texH * ratio));
        }
        // WebGL1 only allows REPEAT wrapping (needed across the 360Â° seam) on power-of-two
        // textures. An NPOT texture such as 2560x1280 with REPEAT is "incomplete": it samples
        // pure black and raises no GL error. Resample full spheres to a power-of-two size.
        if (wrapAround && (!isPow2(texW) || !isPow2(texH))) {
          texW = floorPow2(texW);
          texH = floorPow2(texH);
        }
        var sourceEl = image;
        if (texW !== srcW || texH !== srcH) {
          var off = document.createElement('canvas');
          off.width = texW;
          off.height = texH;
          var ctx = off.getContext('2d');
          if (!ctx) throw new Error('Unable to resample the panorama for the GPU.');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(image, 0, 0, texW, texH);
          sourceEl = off;
        }
        while (gl.getError() !== gl.NO_ERROR) { /* clear stale errors */ }
        gl.bindTexture(gl.TEXTURE_2D, targetTex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapAround ? gl.REPEAT : gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceEl);
        var glErr = gl.getError();
        if (glErr !== gl.NO_ERROR) {
          throw new Error('The GPU rejected the panorama texture (GL error ' + glErr + ').');
        }
        // No mipmaps: the shader's u jumps from 1 to 0 at the 0/360 seam (fract), so mip selection
        // there picks the coarsest level and draws a thin vertical line along the seam (seen on
        // prod b4fc12c7ad89 through the ring light, chair and nadir). Plain LINEAR has no such line.
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        findBadge(image, srcW, srcH);
        return { width: texW, height: texH, sourceWidth: srcW, sourceHeight: srcH, maxTextureSize: gpuMax };
      }

      function loadPanorama() {
        loadAttempt += 1;
        var attempt = loadAttempt;
        loadSettled = false;
        hideFallback();
        if (loadTimer) clearTimeout(loadTimer);
        loadTimer = setTimeout(function () {
          if (attempt !== loadAttempt) return;
          failLoad('timeout', 'The panorama took too long to load.');
        }, CFG.loadTimeoutMs);

        var img = new Image();
        if (!/^data:/i.test(CFG.imageUrl)) {
          img.crossOrigin = 'anonymous';
        }
        img.onload = function () {
          if (attempt !== loadAttempt || loadSettled) return;
          try {
            var info = uploadTexture(img);
            loadSettled = true;
            clearTimeout(loadTimer);
            state.textureReady = true;
            renderFrame();
            if (!loopStarted) {
              loopStarted = true;
              requestAnimationFrame(loop);
            }
            post({
              type: 'loaded',
              textureWidth: info.width,
              textureHeight: info.height,
              sourceWidth: info.sourceWidth,
              sourceHeight: info.sourceHeight,
              maxTextureSize: info.maxTextureSize,
            });
          } catch (err) {
            failLoad('texture', err && err.message ? err.message : 'Unable to upload the panorama texture to the GPU.');
          }
        };
        img.onerror = function () {
          if (attempt !== loadAttempt) return;
          failLoad('image', 'The panorama image could not be loaded or decoded.');
        };
        img.src = CFG.imageUrl;
      }

      // Swap in another size (the full 8K or 4K file once it is on the device) without reloading:
      // the view direction and zoom stay; on any failure the current texture is kept.
      var upgradeSeq = 0;
      window.__upgradeImage = function (dataUri, widthLimit) {
        var seq = ++upgradeSeq;
        var img = new Image();
        img.onload = function () {
          try {
            if (!state.textureReady || seq !== upgradeSeq) return;
            var info = uploadTexture(img, widthLimit);
            renderFrame();
            post({ type: 'upgraded', textureWidth: info.width, textureHeight: info.height,
                   sourceWidth: info.sourceWidth, maxTextureSize: info.maxTextureSize });
          } catch (err) {
            post({ type: 'upgradeFailed', message: err && err.message ? err.message : 'upload failed' });
          }
        };
        img.onerror = function () {
          if (seq === upgradeSeq) post({ type: 'upgradeFailed', message: 'decode failed' });
        };
        img.src = dataUri;
      };

      // Move to another room without reloading the page: turn toward the door that was tapped and
      // step in while the next room decodes, then cross-fade into it as the old room keeps
      // zooming in and the new one settles into its opening view.
      var APPROACH_MS = 520, FADE_MS = 700, approach = null;
      function startApproach(yawDeg, pitchDeg) {
        var from = { yaw: state.yaw, pitch: state.pitch, hfov: state.hfov, stereo: state.stereo };
        state.tinyPlanet = false;
        state.autoRotate = false;
        var aimPitch = Math.max(-20, Math.min(15, pitchDeg * 0.5));
        var stepHfov = Math.max(30, Math.min(state.stereo > 0.2 ? CFG.initialHfov : state.hfov, 100) * 0.72);
        animateTo(aimPitch, stepHfov, 0, APPROACH_MS, yawDeg);
        var mine = { ends: performance.now() + APPROACH_MS, t: performance.now() };
        approach = mine;
        // If no room follows (the app refused the move), ease back to where the view was.
        setTimeout(function () {
          if (approach !== mine || transitioning) return;
          approach = null;
          if (from.stereo > 0.2) window.__setTinyPlanet(true);
          else animateTo(from.pitch, from.hfov, 0, 420, from.yaw);
        }, 2500);
        return mine.ends;
      }
      window.__tourGoTo = function (imageUrl, tourCfg) {
        if (!CFG.tour || !state.textureReady) return false;
        var seq = ++goSeq;
        upgradeSeq++;
        var tap = lastTap && performance.now() - lastTap.t < 4000 ? lastTap : null;
        returnPosition = tap && tap.position;
        lastTap = null;
        transitioning = true;
        pendingHotspots = (tourCfg && tourCfg.hotspots) || [];
        tourLayer.classList.add('busy');
        var approachEnds;
        if (approach && performance.now() - approach.t < 2500) {
          approachEnds = approach.ends;
        } else {
          approachEnds = startApproach(tap ? tap.yawDeg : state.yaw, tap ? tap.pitchDeg : state.pitch);
        }
        approach = null;
        var img = new Image();
        if (!/^data:/i.test(imageUrl)) img.crossOrigin = 'anonymous';
        img.onload = function () {
          if (seq !== goSeq) return;
          setTimeout(function () {
            if (seq === goSeq) enterRoom(img, tourCfg || {});
          }, Math.max(0, approachEnds - performance.now()));
        };
        img.onerror = function () {
          if (seq !== goSeq) return;
          finishTransition();
          post({ type: 'error', code: 'image', message: 'The next room could not be loaded.' });
        };
        img.src = imageUrl;
        return true;
      };
      function finishTransition() {
        transitioning = false;
        var next = pendingHotspots;
        pendingHotspots = null;
        if (next) window.__tourSetHotspots(next);
        if (!fade) tourLayer.classList.remove('busy');
      }

      function enterRoom(img, tourCfg) {
        var next = createPanoTexture(), info;
        try {
          info = uploadTexture(img, undefined, next);
        } catch (err) {
          gl.deleteTexture(next);
          finishTransition();
          post({ type: 'error', code: 'texture', message: err && err.message ? err.message : 'Unable to upload the next room to the GPU.' });
          return;
        }
        if (fade) gl.deleteTexture(fade.tex);
        fade = {
          tex: tex,
          view: { yaw: state.yaw, pitch: state.pitch, hfov: state.hfov, stereo: state.stereo },
          fromHfov: state.hfov,
          toHfov: state.hfov * 0.6,
          alpha: 1,
          startMs: performance.now(),
          durationMs: FADE_MS,
        };
        tex = next;
        var opening = tourCfg.opening || { yawDeg: 0, pitchDeg: 0 };
        CFG.tour = { hotspots: tourCfg.hotspots || [], opening: opening };
        anim = null;
        state.velYaw = 0;
        state.velPitch = 0;
        state.stereo = 0;
        state.yaw = clampYaw(opening.yawDeg || 0);
        state.pitch = clampPitch(opening.pitchDeg || 0);
        var openHfov = clampHfov(opening.hfov || CFG.initialHfov);
        state.hfov = openHfov * 0.78;
        animateTo(state.pitch, openHfov, 0, FADE_MS, state.yaw);
        finishTransition();
        post({
          type: 'roomLoaded',
          textureWidth: info.width,
          textureHeight: info.height,
          sourceWidth: info.sourceWidth,
          sourceHeight: info.sourceHeight,
          maxTextureSize: info.maxTextureSize,
        });
      }

      window.__retryLoad = function () {
        post({ type: 'retrying' });
        loadPanorama();
      };

      document.getElementById('retryBtn').addEventListener('click', function () {
        window.__retryLoad();
      });

      canvas.addEventListener('webglcontextlost', function (ev) {
        ev.preventDefault();
        state.textureReady = false;
        showFallback('The 3D view was interrupted by the system.');
        post({ type: 'error', code: 'context_lost', message: 'The 3D view was interrupted by the system (WebGL context lost).' });
      }, false);

      loadPanorama();
    })();
  </script>
</body>
</html>`;
}
