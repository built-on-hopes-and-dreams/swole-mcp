/**
 * Draws the body with WebGL 2: one mesh on the graphics chip, one small table of colours (one per
 * muscle), so a frame is a handful of numbers and one or two draw calls whatever is coloured or
 * selected. It keeps no clock and draws only when told to: a body nobody touches costs nothing.
 * No React and no phone in here, so the same code draws the pictures in scripts/body/pictures.mjs.
 */
import { VERTEX_BYTES, type BodyMesh } from './bodyFile';
import { viewMatrix, type BodyView } from './camera';

/** One muscle's look: red, green, blue (0–1, as in the theme) and how solid it is (0–1). */
export type MuscleLook = readonly [number, number, number, number];

export interface BodyRenderer {
  /** `looks`: four numbers per muscle, in the mesh's order. `lit`: per muscle, 1 for the chosen ones. */
  draw(view: BodyView, looks: Float32Array, lit: Float32Array): void;
}

/** The part of WebGL 2 the body uses. Expo's context and a browser's are both this. */
export type BodyGL = Pick<
  WebGL2RenderingContext,
  | 'createShader' | 'shaderSource' | 'compileShader' | 'createProgram' | 'attachShader' | 'bindAttribLocation' | 'linkProgram' | 'getProgramParameter'
  | 'getProgramInfoLog' | 'useProgram' | 'getUniformLocation' | 'createBuffer' | 'bindBuffer' | 'bufferData' | 'enableVertexAttribArray' | 'vertexAttribPointer'
  | 'enable' | 'depthFunc' | 'depthMask' | 'colorMask' | 'blendFunc' | 'viewport' | 'clearColor' | 'clear' | 'uniform1f' | 'uniform3f' | 'uniform4fv' | 'uniform1fv' | 'uniformMatrix4fv'
  | 'drawElements' | 'drawingBufferWidth' | 'drawingBufferHeight' | 'VERTEX_SHADER' | 'FRAGMENT_SHADER' | 'LINK_STATUS' | 'ARRAY_BUFFER' | 'ELEMENT_ARRAY_BUFFER'
  | 'STATIC_DRAW' | 'SHORT' | 'BYTE' | 'UNSIGNED_BYTE' | 'UNSIGNED_INT' | 'DEPTH_TEST' | 'BLEND' | 'LEQUAL' | 'ONE' | 'ONE_MINUS_SRC_ALPHA' | 'COLOR_BUFFER_BIT' | 'DEPTH_BUFFER_BIT' | 'TRIANGLES'
>;

const vertexShader = (muscles: number) => `#version 300 es
precision highp float;
in vec4 place;   // x, y, z
in vec2 kind;    // muscle, openness
in vec3 normal;
uniform mat4 view;
uniform float yawCos;
uniform float yawSin;
uniform vec4 looks[${muscles}];
uniform float lit[${muscles}];
uniform float solid; // 1: draw what is solid; 0: draw what is seen through
out vec4 look;
out vec3 facing;
out float open;
out float chosen;
void main() {
  int m = int(kind.x + 0.5);
  look = looks[m];
  chosen = lit[m];
  open = kind.y / 255.0;
  facing = vec3(yawCos * normal.x + yawSin * normal.z, normal.y, yawCos * normal.z - yawSin * normal.x);
  bool now = solid > 0.5 ? look.a > 0.99 : (look.a <= 0.99 && look.a > 0.01);
  // A muscle that isn't in this pass is put behind the eye, where nothing of it is drawn.
  gl_Position = now ? view * vec4(place.xyz, 1.0) : vec4(0.0, 0.0, 2.0, 1.0);
}`;

/**
 * Light: a key from the upper left, a soft fill from the right, light from above and below, all dimmed
 * where the body shades itself (openness). Edges that turn away catch a rim, stronger on a chosen muscle.
 */
const fragmentShader = `#version 300 es
precision highp float;
in vec4 look;
in vec3 facing;
in float open;
in float chosen;
uniform vec3 rim;
out vec4 color;
void main() {
  vec3 n = normalize(facing);
  if (!gl_FrontFacing) n = -n;
  vec3 base = look.rgb * look.rgb;
  float shade = mix(0.32, 1.0, open);
  float key = max(dot(n, normalize(vec3(-0.45, 0.55, 0.75))), 0.0);
  float fill = max(dot(n, normalize(vec3(0.8, 0.1, 0.55))), 0.0);
  float sky = 0.5 + 0.5 * n.y;
  vec3 lightOn = base * (0.16 + 0.2 * sky + 0.86 * key + 0.24 * fill) * shade;
  float shine = pow(max(dot(n, normalize(vec3(-0.25, 0.32, 0.92))), 0.0), 26.0);
  lightOn += 0.05 * shine * shade;
  float edge = pow(1.0 - max(n.z, 0.0), 3.0);
  lightOn += rim * rim * edge * (0.05 + 0.75 * chosen) * shade;
  float a = look.a > 0.99 ? 1.0 : look.a * (0.35 + 1.3 * edge);
  a = clamp(a, 0.0, 1.0);
  color = vec4(sqrt(clamp(lightOn, 0.0, 1.0)) * a, a);
}`;

/**
 * Sends the body to the graphics chip. Throws when this phone can't draw it (no WebGL 2, a refused shader).
 * Null when the view was closed meanwhile: a closed one answers nothing, and Android gives a new one when it opens again.
 */
export function createBodyRenderer(gl: BodyGL, mesh: BodyMesh, rim: readonly [number, number, number]): BodyRenderer | null {
  const program = gl.createProgram();
  if (!program) return null;
  const add = (type: number, source: string) => {
    const s = gl.createShader(type);
    if (!s) return;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    gl.attachShader(program, s);
  };
  add(gl.VERTEX_SHADER, vertexShader(mesh.muscles.length));
  add(gl.FRAGMENT_SHADER, fragmentShader);
  gl.bindAttribLocation(program, 0, 'place');
  gl.bindAttribLocation(program, 1, 'kind');
  gl.bindAttribLocation(program, 2, 'normal');
  gl.linkProgram(program);
  // The one question asked of the chip while loading: did both shaders compile and fit together.
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`the body's shaders were refused: ${gl.getProgramInfoLog(program)}`);
  gl.useProgram(program);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const u = { view: at('view'), yawCos: at('yawCos'), yawSin: at('yawSin'), looks: at('looks'), lit: at('lit'), solid: at('solid'), rim: at('rim') };

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.triangles, gl.STATIC_DRAW);
  for (const i of [0, 1, 2]) gl.enableVertexAttribArray(i);
  gl.vertexAttribPointer(0, 3, gl.SHORT, true, VERTEX_BYTES, 0);
  gl.vertexAttribPointer(1, 2, gl.UNSIGNED_BYTE, false, VERTEX_BYTES, 6);
  gl.vertexAttribPointer(2, 3, gl.BYTE, true, VERTEX_BYTES, 8);

  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);
  gl.uniform3f(u.rim, rim[0], rim[1], rim[2]);
  const triangles = mesh.triangleCount * 3;

  return {
    draw(view, looks, lit) {
      const w = gl.drawingBufferWidth;
      const h = gl.drawingBufferHeight;
      gl.viewport(0, 0, w, h);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(u.view, false, viewMatrix(view, w / h));
      gl.uniform1f(u.yawCos, Math.cos(view.yaw));
      gl.uniform1f(u.yawSin, Math.sin(view.yaw));
      gl.uniform4fv(u.looks, looks);
      gl.uniform1fv(u.lit, lit);
      gl.uniform1f(u.solid, 1);
      gl.drawElements(gl.TRIANGLES, triangles, gl.UNSIGNED_INT, 0);
      let through = false;
      for (let i = 3; i < looks.length; i += 4) if (looks[i]! <= 0.99 && looks[i]! > 0.01) through = true;
      if (!through) return;
      // See-through muscles: only their nearest surface, so the layers behind don't pile up into a haze.
      gl.uniform1f(u.solid, 0);
      gl.colorMask(false, false, false, false);
      gl.drawElements(gl.TRIANGLES, triangles, gl.UNSIGNED_INT, 0);
      gl.colorMask(true, true, true, true);
      gl.drawElements(gl.TRIANGLES, triangles, gl.UNSIGNED_INT, 0);
    },
  };
}
