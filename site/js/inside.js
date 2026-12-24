// "Inside" on the home page: the line drawing of Amber's parts closes up as you scroll, tips to face you, and becomes the photo.
// img/drawing.bin is packed from the CAD model by tools/bake-drawing.py. Nothing here runs unless the section is near the screen.
(() => {
  const sec = document.querySelector('.inside'); if (!sec) return;
  const stage = sec.querySelector('.instage'), canvas = sec.querySelector('canvas'), photo = sec.querySelector('.inphoto'), film = photo.querySelector('video'), names = [...sec.querySelectorAll('.inname')];
  const still = matchMedia('(prefers-reduced-motion: reduce)'), SPREAD = 6.2, STEPS = 13, FAR = 260, SHELL = new Set(['glass', 'ring', 'upper_frame', 'ceramic_side', 'ceramic_back']);
  const ramp = (a, b, v) => { v = Math.min(1, Math.max(0, (v - a) / (b - a))); return v * v * (3 - 2 * v); };
  let gl, model, prog, W = 0, H = 0, dpr = 1, want = 0, now = -1, near = false, raf = 0, last = 0, lit = false;

  async function load() {
    const data = await (await fetch('img/drawing.bin')).arrayBuffer(), n = new DataView(data).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, n)));
    gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true });
    if (!gl) return;
    const from = 4 + n, bytes = head.points * 6, pad = bytes + (-bytes & 3);
    const setup = () => {
      const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; }, p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec3 a; uniform mat4 m; uniform vec3 o; void main(){ gl_Position = m * vec4(a / ' + head.scale.toFixed(1) + ' + o, 1.); }'));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, 'precision mediump float; uniform vec4 c; void main(){ gl_FragColor = c; }'));
      gl.linkProgram(p); gl.useProgram(p); prog = { m: gl.getUniformLocation(p, 'm'), o: gl.getUniformLocation(p, 'o'), c: gl.getUniformLocation(p, 'c') };
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(data, from, bytes), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(data, from + pad), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(gl.getAttribLocation(p, 'a')); prog.a = gl.getAttribLocation(p, 'a');
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.polygonOffset(1.5, 2); gl.clearColor(0, 0, 0, 0); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    };
    setup(); model = head;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); prog = null; });
    canvas.addEventListener('webglcontextrestored', () => { setup(); now = -1; wake(); });
    size(); sec.classList.add('drawn'); wake();
  }

  // where a point of the model lands on the stage, in px from its middle
  let M = null;
  const put = (x, y, z) => { const w = M[3] * x + M[7] * y + M[11] * z + 1; return [(M[0] * x + M[4] * y + M[8] * z) / w * W / 2, -(M[1] * x + M[5] * y + M[9] * z) / w * H / 2]; };
  function view(az, el, k) {
    const ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el), X = 2 * k / W, Y = 2 * k / H, Z = -1 / 150, P = -1 / FAR;
    const r = [ca, -sa, 0], h = [-sa, -ca, 0], u = [-h[0] * se, -h[1] * se, ce], d = [h[0] * ce, h[1] * ce, se], m = [];
    for (let i = 0; i < 3; i++) m.push(X * r[i], Y * u[i], Z * d[i], P * d[i]);
    return m.concat([0, 0, 0, 1]);
  }

  function size() {
    W = canvas.clientWidth; H = canvas.clientHeight; dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); now = -1;
  }
  const goal = () => { if (still.matches) return 0; const r = sec.querySelector('.intrack').getBoundingClientRect(), span = r.height - H; return span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0; };

  function draw(p) {
    const apart = 1 - ramp(.12, .58, p), face = ramp(.44, .8, p), real = ramp(.76, .95, p), narrow = W < 700;
    const open = Math.min(H * .86 / 96, (W - (narrow ? 168 : 420)) / 48), shut = photo.offsetHeight * .6083 / 48, k = open + (shut - open) * ramp(.3, .8, p);
    const el = .362 + (Math.PI / 2 - .362) * face, az = .328 * (1 - face);
    M = view(az, el, k);
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(prog.m, false, M);
    const at = q => [q.out[0] * apart, q.out[1] * apart, (STEPS / 2 - q.step) * SPREAD * apart];
    const paper = 1 - real, ink = 1 - ramp(.86, .98, p), inner = 1 - ramp(.5, .66, p);      // once it is shut, only the outside is drawn
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.uniform4f(prog.c, paper, paper, paper, paper);
    for (const q of model.parts) { gl.vertexAttribPointer(prog.a, 3, gl.SHORT, false, 0, q.f[0] * 6); gl.uniform3fv(prog.o, at(q)); gl.drawElements(gl.TRIANGLES, q.t[1], gl.UNSIGNED_SHORT, q.t[0] * 2); }
    gl.disable(gl.POLYGON_OFFSET_FILL); gl.vertexAttribPointer(prog.a, 3, gl.SHORT, false, 0, 0); gl.enable(gl.BLEND);
    for (const q of model.parts) if (q.l[1]) { const i = SHELL.has(q.n) ? ink : inner; if (!i) continue; gl.uniform4f(prog.c, .114 * i, .094 * i, .082 * i, i); gl.uniform3fv(prog.o, at(q)); gl.drawArrays(gl.LINES, q.l[0], q.l[1]); }
    gl.disable(gl.BLEND);
    photo.style.opacity = still.matches ? '' : real;

    // names: a straight line out from the part's edge
    const show = 1 - ramp(.1, .24, p), edge = narrow ? 16 : Math.max(24, W / 2 - 330);
    for (const n of names) {
      n.style.opacity = show; if (!show) continue;
      const q = model.parts.find(q => q.n === n.dataset.part), o = at(q), side = n.classList.contains('r') ? 1 : -1, r = +(n.dataset.r || q.r), t = (n.dataset.a || 0) * Math.PI / 180;
      const [x, y] = put(o[0] + side * r * Math.cos(az + t), o[1] - side * r * Math.sin(az + t), o[2] + (q.z[0] + q.z[1]) / 2);
      n.style.transform = `translate3d(0,${(H / 2 + y).toFixed(1)}px,0)`;
      n.style.width = `${Math.max(0, W / 2 - side * x - edge).toFixed(1)}px`; n.style[side > 0 ? 'right' : 'left'] = edge + 'px';
    }
    const on = p > .9 && !still.matches;
    if (on !== lit) { lit = on; if (on) film.play().catch(() => {}); else { film.pause(); film.currentTime = 0; } }
  }

  // follows the scroll with a little give, and sleeps when nothing moves
  function tick(t) {
    raf = 0; if (!near || !prog) return;
    const dt = Math.min(.05, (t - last) / 1000 || .016); last = t; want = goal();
    const next = now < 0 ? want : Math.abs(want - now) < .0004 ? want : now + (want - now) * (1 - Math.exp(-dt * 9));
    if (next !== now) { now = next; draw(now); raf = requestAnimationFrame(tick); }
  }
  const wake = () => { if (!raf && near) { last = performance.now(); raf = requestAnimationFrame(tick); } };
  addEventListener('scroll', wake, { passive: true });
  new ResizeObserver(() => { if (model && (canvas.clientWidth !== W || canvas.clientHeight !== H)) { size(); if (prog) draw(now = goal()); } }).observe(canvas);
  still.addEventListener('change', () => { now = -1; wake(); });
  let started = false;
  new IntersectionObserver(e => { near = e[e.length - 1].isIntersecting; if (near && !started) { started = true; load().catch(() => {}); } if (near) wake(); else if (lit) { film.pause(); lit = false; now = -1; } }, { rootMargin: '100% 0px' }).observe(sec);
  window.insideAt = () => now;      // for the test
})();
