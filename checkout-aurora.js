// Aurora shaders from the MarketStream pricing section.
const VERTEX_SHADER = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `
precision highp float;

varying vec2 vUv;
uniform float uTime;
uniform float uIntensity;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;
uniform vec3 uBackground;
uniform float uSpread;
uniform float uDiag;
uniform vec2 uEdgeFade;

vec3 warp3d(vec3 pos, float t) {
  // Unequal fold widths and independent drift give the light its own rhythm.
  pos *= vec3(1.9, 2.05, 1.85);
  pos.x += 0.78 * sin(0.86 * t + 1.82 * pos.y + 0.35) + t * 0.54;
  pos.y += 0.70 * cos(0.72 * t + 2.08 * pos.x);
  pos.y += 0.82 * sin(0.94 * t + 1.74 * pos.z + 0.60) + t * 0.60;
  pos.z += 0.66 * cos(0.78 * t + 1.96 * pos.y);
  pos.z += 0.76 * sin(0.90 * t + 1.88 * pos.x) + t * 0.48;
  pos.x += 0.72 * cos(0.82 * t + 1.80 * pos.z);
  return 0.5 + 0.5 * cos(pos + vec3(0.8, 2.3, 4.25));
}

void main() {
  vec2 uv = 2.0 * vUv - 1.0;
  // Bend the folds gently without moving the section's outer fade boundaries.
  vec2 flowUv = uv + vec2(
    0.08 * sin(2.4 * uv.y + 0.33 * uTime),
    0.045 * sin(2.0 * uv.x - 0.22 * uTime + 0.4)
  );
  // GPU rounding can push cosine-derived values below zero; fractional pow
  // is undefined there and produces black specks. Keep its input in range.
  vec3 wave = clamp(warp3d(vec3(flowUv.x, sin(flowUv.y), flowUv.y), uTime), 0.0, 1.0);
  vec3 w = pow(wave, vec3(1.5));
  vec3 tint = mix(uColorB, uColorA, smoothstep(0.1, 0.9, w.y));
  tint = mix(tint, uColorC, 0.6 * smoothstep(0.25, 0.9, w.z));
  float density = 0.9 * w.x * w.y + 0.65 * w.z;
  density *= smoothstep(uSpread, 1.0, abs(uv.y));
  float m = smoothstep(uDiag, 1.0, -uv.y * uv.x);
  density *= m * m;
  float edgeFade = uv.y > 0.0 ? uEdgeFade.x : uEdgeFade.y;
  density *= smoothstep(0.0, max(edgeFade, 0.0001), 1.0 - abs(uv.y));
  // Compress bright folds smoothly to keep the glow soft.
  float glow = 1.0 - exp(-density * uIntensity);
  // Compose the smooth screen-style glow directly against the page color.
  vec3 col = uBackground + (1.0 - uBackground) * tint * glow;
  // Static, neutral grain breaks up 8-bit bands without flickering. Fade it
  // with the glow so the section still blends into the plain page background.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  col += vec3(grain * (2.0 / 255.0) * smoothstep(0.0, 0.02, glow));
  // The opaque result already matches the page at the edges, avoiding a
  // second gradient in alpha and another CSS blending/quantization step.
  gl_FragColor = vec4(col, 1.0);
}`;

function hexToRgb(hex) {
  const value = parseInt(hex.slice(1), 16);
  return new Float32Array([
    ((value >> 16) & 255) / 255,
    ((value >> 8) & 255) / 255,
    (value & 255) / 255,
  ]);
}

function buildProgram(gl) {
  const program = gl.createProgram();
  if (!program) return null;

  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX_SHADER], [gl.FRAGMENT_SHADER, FRAGMENT_SHADER]]) {
    const shader = gl.createShader(type);
    if (!shader) {
      gl.deleteProgram(program);
      return null;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;

  gl.deleteProgram(program);
  return null;
}

function setupAurora(gl, background) {
  const program = buildProgram(gl);
  if (!program) return null;

  const buffer = gl.createBuffer();
  if (!buffer) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  const position = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  gl.uniform3fv(gl.getUniformLocation(program, 'uColorA'), hexToRgb('#2563eb'));
  gl.uniform3fv(gl.getUniformLocation(program, 'uColorB'), hexToRgb('#13233c'));
  gl.uniform3fv(gl.getUniformLocation(program, 'uColorC'), hexToRgb('#60a5fa'));
  gl.uniform3fv(gl.getUniformLocation(program, 'uBackground'), hexToRgb(background));
  gl.uniform1f(gl.getUniformLocation(program, 'uSpread'), 0.27);
  gl.uniform1f(gl.getUniformLocation(program, 'uDiag'), -1);
  gl.uniform2f(gl.getUniformLocation(program, 'uEdgeFade'), 0.2, 0.32);

  return {
    time: gl.getUniformLocation(program, 'uTime'),
    intensity: gl.getUniformLocation(program, 'uIntensity'),
  };
}

function initCheckoutAurora(canvas) {
  const gl = canvas.getContext('webgl', {
    alpha: false,
    depth: false,
    stencil: false,
    antialias: false,
    powerPreference: 'low-power',
  });
  if (!gl) return;

  const background = getComputedStyle(canvas).getPropertyValue('--soft-black').trim();
  let uniforms = setupAurora(gl, background);
  if (!uniforms) return;

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const stillTime = 12000;
  let startTime;
  let frame = 0;
  let inView = false;

  function draw(now) {
    const still = reducedMotion.matches;
    if (!still) startTime ??= now;
    const time = still ? stillTime : now;
    const fade = still ? 1 : Math.max(0, Math.min(1, (now - startTime - 200) / 1500));
    gl.uniform1f(uniforms.time, (time / 1000) * 1.04);
    gl.uniform1f(uniforms.intensity, 2 * fade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function resize() {
    if (!uniforms) return;
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;

    // Use CSS pixels and cap the buffer width to keep the backdrop lightweight.
    const scale = Math.min(1, 1536 / width);
    const nextWidth = Math.round(width * scale);
    const nextHeight = Math.max(1, Math.round(height * scale));
    if (canvas.width !== nextWidth) canvas.width = nextWidth;
    if (canvas.height !== nextHeight) canvas.height = nextHeight;
    gl.viewport(0, 0, nextWidth, nextHeight);
    if (reducedMotion.matches) draw(stillTime);
  }

  function renderFrame(now) {
    draw(now);
    frame = requestAnimationFrame(renderFrame);
  }

  function updateMotion() {
    if (inView && !document.hidden && uniforms && !reducedMotion.matches) {
      if (!frame) frame = requestAnimationFrame(renderFrame);
      return;
    }

    cancelAnimationFrame(frame);
    frame = 0;
    if (inView && !document.hidden && uniforms && reducedMotion.matches) draw(stillTime);
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  resize();

  const visibilityObserver = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    updateMotion();
  });
  visibilityObserver.observe(canvas);
  reducedMotion.addEventListener('change', updateMotion);
  document.addEventListener('visibilitychange', updateMotion);

  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    uniforms = null;
    updateMotion();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    uniforms = setupAurora(gl, background);
    resize();
    updateMotion();
  });
}

initCheckoutAurora(document.querySelector('.checkout-aurora'));
