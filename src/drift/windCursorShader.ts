/* The whorl of air that stands in for the pointer in Drift. */
import { DRIFT_TRAIL_CAPACITY, DRIFT_TRAIL_SPAN } from "./cursorMotion";

/** Room for the whorl, the widest shed parcel at the far end of the trail,
    and the edge fade — the trail span is bounded by construction (fixed
    spacing x capacity), so this containment holds at any pointer speed. */
const MAX_PUFF_RADIUS = 39;
const EDGE_FADE = 16;
export const WIND_HALF_EXTENT =
  DRIFT_TRAIL_SPAN + MAX_PUFF_RADIUS + EDGE_FADE + 35;

export const WIND_VERTEX_SHADER = /* glsl */ `
  attribute vec2 aCorner;

  uniform vec2 uResolution;
  uniform vec2 uCenter;
  uniform float uDpr;
  uniform float uHalfExtent;

  varying vec2 vLocal;

  void main() {
    // Generous transparent room around the orb so the shed trail and the
    // click ring never reveal the edge of the draw quad.
    float halfExtent = uHalfExtent * uDpr;
    vec2 pixel = uCenter + aCorner * halfExtent;
    vec2 clip = pixel / uResolution * 2.0 - 1.0;

    gl_Position = vec4(clip, 0.0, 1.0);
    vLocal = aCorner * halfExtent / uDpr;
  }
`;

export const WIND_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec2 uMotion;
  uniform float uSpeed;
  uniform float uSwirl;
  uniform float uBurstAge;
  uniform float uReducedMotion;
  uniform float uHalfExtent;
  // Shed air: xy = position local to the pointer, z = opacity envelope
  // (0 for empty slots), w = radius. The envelope curve lives in TypeScript
  // where it can be unit tested; this shader only draws what it is handed.
  uniform vec4 uPuffs[${DRIFT_TRAIL_CAPACITY}];

  varying vec2 vLocal;

  float windHash(vec2 point) {
    point = fract(point * vec2(123.34, 345.45));
    point += dot(point, point + 34.345);
    return fract(point.x * point.y);
  }

  float windNoise(vec2 point) {
    vec2 cell = floor(point);
    vec2 local = fract(point);
    local = local * local * (3.0 - 2.0 * local);
    return mix(
      mix(windHash(cell), windHash(cell + vec2(1.0, 0.0)), local.x),
      mix(windHash(cell + vec2(0.0, 1.0)), windHash(cell + vec2(1.0)), local.x),
      local.y
    );
  }

  float windFbm(vec2 point) {
    float value = 0.0;
    float weight = 0.55;
    mat2 turn = mat2(0.80, -0.60, 0.60, 0.80);
    for (int octave = 0; octave < 3; octave += 1) {
      value += weight * windNoise(point);
      point = turn * point * 2.03 + vec2(1.7, 4.1);
      weight *= 0.47;
    }
    return value / 0.97;
  }

  void main() {
    float stillness = step(0.5, uReducedMotion);
    float time = mix(uTime, 7.3, stillness);
    float speed = mix(uSpeed, 0.0, stillness);
    vec2 motion = mix(uMotion, vec2(0.0), stillness);
    float swirl = mix(uSwirl, 4.2, stillness);

    // The vortex sits ON the pointer. Nothing here lags behind it: a
    // trailing mass would swing like a pendulum when the hand circles,
    // which is the one thing moving air never does.
    vec2 p = vLocal;
    float r0 = length(p);
    vec2 pn = r0 > 0.0001 ? p / r0 : vec2(1.0, 0.0);
    float theta = r0 > 0.0001 ? atan(p.y, p.x) : 0.0;

    // Windsock: the system stretches downwind while the hand moves. This is
    // the ONLY motion response still attached to the pointer — a shape
    // change, never a swinging offset.
    float motionLength = length(motion);
    vec2 direction = motionLength > 0.001 ? motion / motionLength : vec2(0.0);
    float lean = motionLength > 0.001
      ? max(0.0, dot(pn, -direction)) * speed
      : 0.0;
    float r = r0 / (1.0 + lean * 0.9);

    float outer = 1.0 - smoothstep(34.0, 72.0, r);
    float wind = 0.0;
    float grain = 0.0;
    if (outer > 0.002) {
      // A cyclone's bands are LOGARITHMIC SPIRALS: curves along which
      // theta * arms + log(r) * pitch stays constant. Sampling structure in
      // this coordinate makes concentric rings geometrically impossible —
      // the arms sweep inward and tighten toward the eye on their own.
      float logr = log(max(r, 2.0));
      float twist = theta * 2.0 + logr * 4.2 - swirl * 2.0;

      // sin/cos of twist are seam-free where raw twist jumps by 4*PI, so
      // every texture below is continuous all the way around the eye.
      vec2 armCoord = vec2(sin(twist), cos(twist));
      float band = sin(twist) * 0.5 + 0.5;
      float arms = smoothstep(0.24, 0.86, band);

      // Secondary rainbands: finer, tighter, weaker. A cyclone carries
      // several bands of unequal strength — a single clean pair reads as a
      // pinwheel rather than weather.
      float minorTwist = theta * 5.0 + logr * 7.4 - swirl * 2.6;
      float minor = smoothstep(0.58, 0.96, sin(minorTwist) * 0.5 + 0.5);
      arms = clamp(
        arms + minor * 0.5 * smoothstep(9.0, 26.0, r),
        0.0,
        1.0
      );

      // Grain drawn ALONG the arms, drifting outward with the flow, so the
      // bands look like moving material rather than painted stripes.
      grain = windFbm(armCoord * 1.7 + vec2(logr * 2.3, swirl * 0.35));
      arms *= 0.28 + 0.72 * grain;

      // Bands fray into separate wisps toward the rim, the way real
      // rainbands break up away from the core.
      float fray = windFbm(armCoord * 3.4 + vec2(logr * 4.1, 7.0));
      arms *= mix(1.0, smoothstep(0.22, 0.78, fray), smoothstep(11.0, 34.0, r));

      // The eye: a calm clear centre ringed by its brighter wall.
      float eye = smoothstep(3.5, 10.5, r);
      float wallArm = (r - 12.5) / 5.5;
      float eyewall = exp(-wallArm * wallArm) * (0.45 + 0.55 * grain);

      wind = (arms * eye + eyewall * 0.5) * outer;
    }

    // Shed air: parcels left along the path the hand actually took, fixed
    // where they were dropped and dissolving in place. Circling the pointer
    // leaves a dissipating spiral instead of dragging a tail around after it.
    float shed = 0.0;
    for (int i = 0; i < ${DRIFT_TRAIL_CAPACITY}; i += 1) {
      vec4 puff = uPuffs[i];
      // A plain guard rather than continue/early-return keeps this inside
      // the most conservative GLSL ES 1.00 loop forms, and the squared
      // distance reject skips the costly noise for fragments this parcel
      // cannot reach — which is nearly all of them.
      if (puff.z > 0.0) {
        vec2 delta = p - puff.xy;
        float squared = dot(delta, delta);
        float radiusSquared = puff.w * puff.w;
        if (squared < radiusSquared * 4.0) {
          // Break each parcel into filaments rather than a soft blob: a low
          // floor and a finer domain make the wake read as torn air.
          float wisp = 0.22 + 0.78 * windFbm(
            delta * 0.115 + vec2(float(i) * 5.1, time * 0.35)
          );
          shed += exp(-squared / radiusSquared) * puff.z * wisp * wisp;
        }
      }
    }
    shed *= 1.0 - stillness;

    // The click gust: a pressure front, not an outline. Its amplitude is
    // lumpy around the circle (and those lumps ride the vortex), radial
    // streaks drag inward behind it, and a thinning wake fills the space it
    // has already crossed. Guarded so the idle sentinel age never reaches
    // this math at all.
    float ring = 0.0;
    if (uBurstAge >= 0.0 && stillness < 0.5) {
      float burstRadius = 30.0 + uBurstAge * 430.0;
      float thickness = 8.0 + uBurstAge * 30.0;
      float frontArm = (r0 - burstRadius) / thickness;
      vec2 around = vec2(cos(theta), sin(theta));
      float lumps = 0.3 + 0.7 * windFbm(
        around * 2.4 + vec2(swirl * 0.3, uBurstAge * 1.7)
      );
      float streak = 0.4 + 0.6 * windFbm(
        around * 7.5 + vec2(r0 * 0.05 - uBurstAge * 6.0, 3.1)
      );
      float wake = smoothstep(burstRadius * 0.3, burstRadius, r0) *
        (1.0 - smoothstep(burstRadius, burstRadius + thickness * 1.4, r0)) * 0.4;
      ring = (exp(-frontArm * frontArm) + wake) * lumps * streak *
        exp(-uBurstAge * 3.4) * (1.0 - smoothstep(120.0, 185.0, burstRadius));
    }

    // Registration: a precise contact dot on the raw pointer.
    float contact = exp(-r0 * r0 / 6.0);

    float wisps = clamp(wind * 0.95 + shed * 0.8 + ring * 0.75, 0.0, 1.0);
    float alpha = wisps * 0.44 + contact * 0.4;

    // Ink wisps on the white page; the site's red rides only the brightest
    // band crests, a fleck rather than a costume.
    vec3 pale = vec3(0.5, 0.54, 0.6);
    vec3 ink = vec3(0.24, 0.27, 0.32);
    vec3 color = mix(pale, ink, clamp(wind + shed, 0.0, 1.0));
    color = mix(
      color,
      vec3(0.84, 0.18, 0.12),
      smoothstep(0.78, 0.95, grain) * wind * 0.45
    );
    color = mix(color, vec3(0.30, 0.33, 0.38), ring * 0.6);

    // The fade band sits beyond everything the shader can draw, so it only
    // ever guards against the quad edge itself, never clips live content.
    float edge = uHalfExtent - 6.0;
    float band2 = ${EDGE_FADE}.0;
    float quadFade = (1.0 - smoothstep(edge - band2, edge, abs(vLocal.x))) *
      (1.0 - smoothstep(edge - band2, edge, abs(vLocal.y)));
    alpha *= quadFade;

    if (alpha < 0.0015) discard;
    gl_FragColor = vec4(color * alpha, alpha);
  }
`;
