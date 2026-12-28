// The Earth, drawn with WebGL: one triangle over the canvas, and a ball worked out in each pixel.
import { EARTH_KM, unit } from './geometry.js';

const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 centre;            // in pixels, from the bottom left
uniform float radius;           // in pixels
uniform vec3 east, north, up;   // of the point nearest the viewer
uniform vec3 sun;               // towards the Sun
uniform sampler2D dayMap, nightMap;
out vec4 colour;
const float PI = 3.14159265;

void main() {
  vec2 p = (gl_FragCoord.xy - centre) / radius;
  float d = length(p);

  // The glow round the edge, stronger on the sunny side.
  vec2 outwards = p / max(d, 1e-5);
  float sunny = smoothstep(-.35, .45, dot(outwards.x * east + outwards.y * north, sun));
  float glow = d > .99 ? exp(-max(d - 1., 0.) * 26.) * mix(.16, .62, sunny) : 0.;
  vec4 halo = vec4(vec3(.50, .72, .96) * glow, glow);

  // The place on the ground, and its place on the maps.  The step from one pixel to the next is
  // taken the short way round, or there would be a seam at 180 degrees.
  float z = sqrt(1. - min(dot(p, p), .99999));
  vec3 ground = p.x * east + p.y * north + z * up;
  float mapX = atan(ground.y, ground.x) / (2. * PI) + .5, mapY = .5 - asin(clamp(ground.z, -1., 1.)) / PI;
  float shifted = fract(mapX + .5);
  vec2 stepX = vec2(abs(dFdx(mapX)) < abs(dFdx(shifted)) ? dFdx(mapX) : dFdx(shifted), dFdx(mapY));
  vec2 stepY = vec2(abs(dFdy(mapX)) < abs(dFdy(shifted)) ? dFdy(mapX) : dFdy(shifted), dFdy(mapY));
  if (d > 1.01) { colour = halo; return; }
  vec3 day = textureGrad(dayMap, vec2(mapX, mapY), stepX, stepY).rgb;
  vec3 night = textureGrad(nightMap, vec2(mapX, mapY), stepX, stepY).rgb;

  // Daylight, with darker water that shines where it reflects the Sun.
  float height = dot(ground, sun);
  float water = smoothstep(.03, .14, day.b - day.r) * (1. - smoothstep(.45, .7, day.r));
  day = mix(day, mix(vec3(.035, .12, .27), day, .55), water);
  day = pow(day, vec3(.80)) * 1.12;
  vec3 lit = day * (.34 + .80 * pow(max(height, 0.), .55));
  lit += vec3(1., .93, .80) * pow(max(dot(ground, normalize(sun + up)), 0.), 70.) * .26 * water;

  // Night, with city lights.
  float light = dot(night, vec3(.3, .55, .15)), city = smoothstep(.20, .50, light);
  vec3 dark = night * vec3(1.12, 1., .80) * city * 1.15 + vec3(.34, .44, .66) * light * (1. - city) * .98
    + day * vec3(.045, .06, .10) + vec3(.012, .02, .042);

  // Twilight between them, and haze towards the edge.
  vec3 c = mix(dark, lit, smoothstep(-.13, .20, height));
  c += vec3(.30, .12, .03) * exp(-pow((height - .03) / .085, 2.)) * .42 * (.35 + day.g);
  c = mix(c, vec3(.52, .74, .98), pow(1. - z, 2.6) * mix(.12, .72, smoothstep(-.2, .5, height)));
  float solid = 1. - smoothstep(1. - 1.6 / radius, 1., d);
  colour = vec4(c * solid, solid) + halo * (1. - solid);
}`;

const UNIFORMS = ['centre', 'radius', 'east', 'north', 'up', 'sun', 'dayMap', 'nightMap'];

/** Why there is no globe, in words for the visitor. */
export class NoEarth extends Error {}

/**
 * Loads the maps and gives {draw(camera, sun, pixelRatio)}, sun being [lat, lon].
 * Fails with NoEarth if this browser or the network can't do it.
 */
export async function createEarth(canvas) {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false });
  if (!gl) throw new NoEarth("The globe needs WebGL, which this browser doesn't have or has turned off. Search, filters and details still work.");
  const images = await Promise.all(['day', 'night'].map(loadImage)).catch(() => {
    throw new NoEarth("The pictures of the Earth couldn't be loaded, so there is no globe. Search, filters and details still work.");
  });

  let at = setUp(gl, images);
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); at = null; });
  canvas.addEventListener('webglcontextrestored', () => { at = setUp(gl, images); });

  return {
    draw(camera, sun, pixelRatio) {
      if (!at) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(at.centre, camera.x * pixelRatio, canvas.height - camera.y * pixelRatio);
      gl.uniform1f(at.radius, EARTH_KM * camera.scale * pixelRatio);
      for (const axis of ['east', 'north', 'up']) gl.uniform3fv(at[axis], camera[axis]);
      gl.uniform3fv(at.sun, unit(...sun));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

async function loadImage(name) {
  const image = new Image();
  image.src = new URL(`../assets/earth-${name}.jpg`, import.meta.url);
  await image.decode();
  return image;
}

function setUp(gl, images) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new NoEarth("The globe can't be drawn by this browser. Search, filters and details still work.");
  }
  gl.useProgram(program);
  const at = Object.fromEntries(UNIFORMS.map(name => [name, gl.getUniformLocation(program, name)]));
  gl.uniform1i(at.dayMap, 0);
  gl.uniform1i(at.nightMap, 1);
  images.forEach((image, i) => addTexture(gl, i, image));
  return at;
}

function addTexture(gl, place, image) {
  const widest = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  let source = image;
  if (image.width > widest) {
    source = Object.assign(document.createElement('canvas'), { width: widest, height: widest / 2 });
    source.getContext('2d').drawImage(image, 0, 0, widest, widest / 2);
  }
  gl.activeTexture(gl.TEXTURE0 + place);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, source);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const sharper = gl.getExtension('EXT_texture_filter_anisotropic');    // near the edge of the globe
  if (sharper) {
    gl.texParameterf(gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(sharper.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  }
}
