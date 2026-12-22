/*
 * Gives a still page picture depth: near things move more than far ones when
 * the pointer moves.
 *
 * Why not three.js: this needs one rectangle and two pictures, and these pages
 * should stay light. Without WebGL the plain picture simply stays.
 */
const VERTEX = "attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}";
const FRAGMENT = `precision highp float;
varying vec2 v;uniform sampler2D view,depth;uniform vec2 shift,cover,focus;
void main(){
  vec2 uv=(v-focus)*cover*.965+focus;
  uv=clamp(uv,0.,1.);
  // Walk along the shift until the surface there would land on this pixel.
  vec2 at=uv;
  for(int i=0;i<14;i++){float d=texture2D(depth,at).r-.32;at=mix(at,uv-shift*d,.6);}
  gl_FragColor=vec4(texture2D(view,clamp(at,.001,.999)).rgb,1.);
}`;

export function addDepth(canvas: HTMLCanvasElement) {
  const picture = canvas.previousElementSibling?.querySelector("img") ?? (canvas.previousElementSibling as HTMLImageElement);
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
  if (!gl || !picture) return;
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, "p");
  gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
  const place = (name: string) => gl.getUniformLocation(program, name);
  const load = (url: string) => new Promise<HTMLImageElement>((done, failed) => {
    const image = new Image();
    image.onload = () => done(image);
    image.onerror = failed;
    image.src = url;
  });
  Promise.all([load(picture.currentSrc || picture.src), load(canvas.dataset.depth!)]).then((images) => {
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    images.forEach((image, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    });
    gl.uniform1i(place("view"), 0);
    gl.uniform1i(place("depth"), 1);
    const [fx, fy] = getComputedStyle(picture).objectPosition.split(" ").map((v) => parseFloat(v) / 100);
    const goal = { x: 0, y: 0 }, now = { x: 0, y: 0 };
    let moved = 0, seen = true, waiting = false;
    const size = () => {
      const scale = Math.min(devicePixelRatio, 1.5);
      canvas.width = canvas.clientWidth * scale;
      canvas.height = canvas.clientHeight * scale;
      gl.viewport(0, 0, canvas.width, canvas.height);
      // The same cut as object-fit: cover.
      const wide = canvas.width / canvas.height / (images[0].width / images[0].height);
      gl.uniform2f(place("cover"), Math.min(1, wide), Math.min(1, 1 / wide));
      gl.uniform2f(place("focus"), fx, 1 - fy);
      wake();
    };
    const draw = (time: number) => {
      waiting = false;
      // A slow drift of its own, so it also lives on phones.
      const idle = performance.now() - moved > 2500;
      if (idle) (goal.x = Math.sin(time / 2600) * 0.45), (goal.y = Math.cos(time / 3400) * 0.3);
      now.x += (goal.x - now.x) * 0.06;
      now.y += (goal.y - now.y) * 0.06;
      gl.uniform2f(place("shift"), now.x * 0.03, now.y * 0.03);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      canvas.classList.add("on");
      if (seen) wake();
    };
    const wake = () => {
      if (waiting) return;
      waiting = true;
      requestAnimationFrame(draw);
    };
    new ResizeObserver(size).observe(canvas);
    new IntersectionObserver(([entry]) => (seen = entry.isIntersecting) && wake()).observe(canvas);
    addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      moved = performance.now();
      goal.x = (e.clientX / innerWidth) * 2 - 1;
      goal.y = 1 - (e.clientY / innerHeight) * 2;
    }, { passive: true });
  }).catch(() => {});
}
