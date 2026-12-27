/* The flame that stands in for the pointer in Ignite. */

export const FLAME_VERTEX_SHADER = /* glsl */ `
  attribute vec2 aCorner;

  uniform vec2 uResolution;
  uniform vec2 uCenter;
  uniform float uDpr;

  varying vec2 vLocal;

  void main() {
    // Leave generous transparent room around both the flame and its smoke.
    // The CPU keeps this padded volume in the viewport, so neither effect can
    // reveal the edge of the draw quad when the pointer nears the screen edge.
    float halfWidth = 170.0 * uDpr;
    float bottom = -180.0 * uDpr;
    float top = 220.0 * uDpr;
    float localY = mix(bottom, top, aCorner.y * 0.5 + 0.5);
    float localX = aCorner.x * halfWidth;
    vec2 pixel = uCenter + vec2(localX, localY);
    vec2 clip = pixel / uResolution * 2.0 - 1.0;

    gl_Position = vec4(clip, 0.0, 1.0);
    vLocal = vec2(localX, localY) / uDpr;
  }
`;

export const FLAME_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec2 uMotion;
  uniform float uSpeed;
  uniform float uImpulse;
  uniform float uSmokeRoom;
  uniform float uReducedMotion;
  uniform vec2 uAnchor;
  uniform vec2 uBodyOffset;
  uniform vec2 uViewportBias;
  uniform float uBottomPressure;

  varying vec2 vLocal;

  float flameHash(vec2 point) {
    point = fract(point * vec2(123.34, 345.45));
    point += dot(point, point + 34.345);
    return fract(point.x * point.y);
  }

  float flameNoise(vec2 point) {
    vec2 cell = floor(point);
    vec2 local = fract(point);
    local = local * local * (3.0 - 2.0 * local);
    return mix(
      mix(flameHash(cell), flameHash(cell + vec2(1.0, 0.0)), local.x),
      mix(flameHash(cell + vec2(0.0, 1.0)), flameHash(cell + vec2(1.0)), local.x),
      local.y
    );
  }

  float flameFbm(vec2 point) {
    float value = 0.0;
    float weight = 0.55;
    mat2 turn = mat2(0.80, -0.60, 0.60, 0.80);
    for (int octave = 0; octave < 4; octave += 1) {
      value += weight * flameNoise(point);
      point = turn * point * 2.03 + vec2(1.7, 4.1);
      weight *= 0.47;
    }
    return value / 1.018;
  }

  float flameBlob(vec2 point, vec2 center, vec2 radii) {
    vec2 delta = (point - center) / radii;
    return exp(-dot(delta, delta) * 1.42);
  }

  void main() {
    float stillness = step(0.5, uReducedMotion);
    float time = mix(uTime, .83, stillness);
    float speed = mix(uSpeed, 0.0, stillness);
    vec2 motion = mix(uMotion, vec2(0.0), stillness);
    vec2 local = vLocal - uAnchor;

    // The body follows a separate inertial point while this local origin stays
    // exactly on the pointer. Near a viewport boundary, only the gaseous body
    // bends inward; the small ignition contact never loses its registration.
    vec2 bodyOrigin = uBodyOffset + uViewportBias;
    float stretch = clamp(
      1.0 + speed * .16 + motion.y * .075 + uImpulse * .045,
      .84,
      1.24
    );
    float compression = clamp(
      1.0 - speed * .13 + abs(motion.x) * .035 - uImpulse * .025,
      .78,
      1.04
    );

    // Two advecting flow octaves distort the sampling domain rather than
    // drawing noise on top of an outline. The resulting boundary remains soft,
    // connected, asymmetric and gaseous at every phase of the animation.
    vec2 relativeToBody = local - bodyOrigin;
    float bodyDistance = length(relativeToBody);
    float warpRamp = smoothstep(3.0, 60.0, bodyDistance);
    float broadFlow = flameFbm(vec2(
      relativeToBody.y * .025 - time * .76,
      relativeToBody.x * .021 + time * .11
    )) - .5;
    float crossFlow = flameFbm(vec2(
      relativeToBody.y * .052 + time * .08 + 31.0,
      relativeToBody.x * .043 - time * 1.13
    )) - .5;
    vec2 warped = local + vec2(
      broadFlow * 9.5 + crossFlow * 3.2,
      crossFlow * 5.2 - broadFlow * 2.4
    ) * (.38 + .62 * warpRamp);

    // A carried flame leans over: its spine curves away from the motion,
    // pivoting at the root, with the angle growing toward the tip. This is a
    // height-progressive ROTATION of the sampling frame — the flame keeps
    // its proportions and simply lies over, where a linear shear read as the
    // same flame being stretched sideways.
    float leanAngle = clamp(motion.x * (.55 + speed * .5), -1.05, 1.05);
    float leanRamp = smoothstep(0.0, 70.0, local.y - bodyOrigin.y + 12.0);
    float appliedLean = -leanAngle * leanRamp;
    float leanSin = sin(appliedLean);
    float leanCos = cos(appliedLean);
    vec2 leanRel = warped - bodyOrigin;
    warped = bodyOrigin + vec2(
      leanRel.x * leanCos - leanRel.y * leanSin,
      leanRel.x * leanSin + leanRel.y * leanCos
    );

    // Kept small: the height-progressive lean carries the main response and
    // this residual offset only staggers the lobes slightly.
    float lagLean = -motion.x * (2.5 + 5.0 * speed);
    float slowSway = sin(time * 1.83) * 2.9;
    float middleSway = sin(time * 2.57 + 1.4) * 4.1;
    float tipSway = sin(time * 3.31 + .3) * 5.6;
    float forkSide = mix(
      -1.0,
      1.0,
      smoothstep(-.32, .32, sin(time * .51 + 2.1))
    );

    // Two counter-rotating vortices roll up the flanks of the plume. They
    // warp the sampling domain only, so the body billows and folds over
    // instead of gaining any extra drawn outline.
    vec2 vortexA = bodyOrigin + vec2(
      sin(time * 1.31) * 8.0 - 10.0,
      30.0 + sin(time * .77) * 7.0
    );
    vec2 vortexB = bodyOrigin + vec2(
      sin(time * 1.09 + 2.1) * 8.0 + 10.0,
      50.0 + sin(time * .91 + .8) * 8.0
    );
    vec2 vortexDeltaA = warped - vortexA;
    vec2 vortexDeltaB = warped - vortexB;
    float swirlA = exp(-dot(vortexDeltaA, vortexDeltaA) / 780.0);
    float swirlB = exp(-dot(vortexDeltaB, vortexDeltaB) / 980.0);
    warped += vec2(-vortexDeltaA.y, vortexDeltaA.x) * swirlA *
      (.15 + .05 * sin(time * 2.3));
    warped += vec2(vortexDeltaB.y, -vortexDeltaB.x) * swirlB *
      (.13 + .05 * sin(time * 1.9 + 1.2));

    // A torch burns fuel-rich: the base is broad, the middle stays wide and
    // turbulent, and only the last third narrows. Occasional shed pockets
    // leave through the crown as the feed pulses.
    float crownGate = .6 + .4 * flameNoise(vec2(time * 1.7, 11.1));
    vec2 baseCenter = bodyOrigin + vec2(
      slowSway * .6 - 1.6,
      8.0 * stretch
    );
    vec2 lowerCenter = bodyOrigin + vec2(
      slowSway - 2.6,
      22.0 * stretch
    );
    vec2 bellyCenter = bodyOrigin + vec2(
      middleSway + 2.6 + lagLean * .3,
      40.0 * stretch
    );
    vec2 crownCenter = bodyOrigin + vec2(
      tipSway + lagLean * .72,
      58.0 * stretch
    );
    vec2 upperCenter = bodyOrigin + vec2(
      middleSway * .6 + tipSway * .6 + lagLean * 1.1,
      74.0 * stretch
    );
    vec2 forkCenter = bodyOrigin + vec2(
      forkSide * (11.0 + speed * 5.0) + slowSway + lagLean * .8,
      52.0 * stretch
    );
    vec2 secondForkCenter = bodyOrigin + vec2(
      -forkSide * (8.0 + speed * 4.0) + middleSway + lagLean * .95,
      66.0 * stretch
    );

    float base = flameBlob(
      warped,
      baseCenter,
      vec2(24.0 * compression, 14.5 * stretch)
    );
    float lower = flameBlob(
      warped,
      lowerCenter,
      vec2(26.0 * compression, 19.0 * stretch)
    );
    float belly = flameBlob(
      warped,
      bellyCenter,
      vec2(23.5 * compression, 21.0 * stretch)
    );
    float crown = flameBlob(
      warped,
      crownCenter,
      vec2(17.5 * compression, 19.0 * stretch)
    );
    float upper = flameBlob(
      warped,
      upperCenter,
      vec2(12.0 * compression, 16.0 * stretch)
    );
    float fork = flameBlob(
      warped,
      forkCenter,
      vec2(8.0 * compression, 12.5 * stretch)
    );
    float secondFork = flameBlob(
      warped,
      secondForkCenter,
      vec2(6.5 * compression, 10.5 * stretch)
    );

    float coarseTexture = flameFbm(vec2(
      warped.x * .038 + 11.0,
      warped.y * .034 - time * 1.02
    ));
    float fineTexture = flameFbm(vec2(
      warped.x * .083 + 57.0,
      warped.y * .074 - time * 1.66
    ));
    float densityTexture = clamp(
      .52 + coarseTexture * .58 + (fineTexture - .5) * .30,
      .40,
      1.24
    );

    float plumeDensity = (
      base * .68 +
      lower * .8 +
      belly * .84 +
      crown * .7 * (.75 + .25 * crownGate) +
      upper * .5 * crownGate +
      fork * .36 +
      secondFork * .26 * crownGate
    ) * densityTexture;

    // Residual hot gas fills the old body side of the motion path. Its radius
    // and opacity grow toward the lagging plume, while both approach zero at
    // the pointer; this reads as a dissipating wake, never a glowing tether.
    vec2 wakeAxis = lowerCenter;
    float wakeProgress = clamp(
      dot(local, wakeAxis) / max(.001, dot(wakeAxis, wakeAxis)),
      0.0,
      1.0
    );
    vec2 wakeNormal = normalize(vec2(-wakeAxis.y, wakeAxis.x));
    float wakeNoise = flameFbm(vec2(
      wakeProgress * 3.4 + 108.0,
      -time * 1.21
    )) - .5;
    float wakeRadius = mix(
      1.1,
      12.5 + speed * 4.0,
      pow(wakeProgress, .68)
    ) * (1.0 + wakeNoise * .34);
    vec2 wakeCenter = wakeAxis * wakeProgress + wakeNormal *
      wakeNoise * 7.0 * wakeProgress;
    float wakeDistance = length(local - wakeCenter);
    float turbulentWake = exp(
      -wakeDistance * wakeDistance /
        max(1.0, wakeRadius * wakeRadius)
    );
    turbulentWake *= smoothstep(.12, .58, wakeProgress) *
      (.58 + coarseTexture * .42) * (.45 + speed * .55);

    float contact = flameBlob(
      local,
      vec2(0.0),
      vec2(
        mix(2.4, 1.6, uBottomPressure),
        mix(3.0, 1.9, uBottomPressure)
      )
    );

    // At the bottom viewport edge, analytically remove all broad gas below
    // the exact pointer contact. The tiny contact spark remains registered,
    // while its larger plume has already bent upward via uViewportBias.
    float rootPlane = mix(
      1.0,
      smoothstep(-1.0, 2.4, local.y),
      uBottomPressure
    );
    float density = plumeDensity * rootPlane +
      turbulentWake * .24 * rootPlane +
      contact * .20;

    // Density thresholds are intentionally broad. There is no separate border
    // curve: color and opacity emerge continuously from gas concentration.
    float envelope = smoothstep(.115, .285, density);
    float depth = smoothstep(.25, .82, density);

    // The hot core flickers: combustion is never steady in a fuel-rich fire,
    // so the white centre brightens and dims a few times a second while the
    // orange body persists.
    float hotFlicker = .74 + .26 * flameNoise(vec2(time * 2.9, 3.7));
    float hotBase = flameBlob(
      warped,
      baseCenter + vec2(-.6, 1.5),
      vec2(11.0 * compression, 10.0 * stretch)
    );
    float hotLower = flameBlob(
      warped,
      lowerCenter + vec2(-1.0, 1.0),
      vec2(10.5 * compression, 14.0 * stretch)
    );
    float hotBelly = flameBlob(
      warped,
      bellyCenter + vec2(-1.5, -1.0),
      vec2(9.5 * compression, 15.5 * stretch)
    );
    float hotCrown = flameBlob(
      warped,
      crownCenter,
      vec2(5.0 * compression, 9.0 * stretch)
    );
    float heat = clamp(
      (
        hotBase * .5 +
        hotLower * .78 +
        hotBelly * .64 +
        hotCrown * .32
      ) * rootPlane * hotFlicker + contact * .14,
      0.0,
      1.0
    );
    float whiteHeat = smoothstep(.55, .93, heat);
    float yellowHeat = smoothstep(.22, .74, heat);

    vec3 flameColor = mix(
      vec3(1.0, .41, .045),
      vec3(1.0, .72, .13),
      depth
    );
    flameColor = mix(
      flameColor,
      vec3(1.0, .91, .36),
      yellowHeat * .82
    );
    flameColor = mix(
      flameColor,
      vec3(1.0, .995, .88),
      whiteHeat * .96
    );

    // Real blue is confined to a tiny, low-opacity fuel-rich crescent. It
    // cannot tint the entire foot purple or become a second graphic shape.
    float blueFoot = smoothstep(.16, .48, contact) *
      (1.0 - smoothstep(.50, .82, contact)) *
      (1.0 - whiteHeat);
    flameColor = mix(
      flameColor,
      vec3(.18, .48, .76),
      blueFoot * .12
    );

    float flameAlpha = envelope * mix(.20, .77, depth);
    flameAlpha = mix(flameAlpha, .94, whiteHeat * .84);

    float glowEnvelope = smoothstep(.035, .15, density) *
      (1.0 - envelope);
    float glowAlpha = glowEnvelope * .027;
    vec3 glowColor = vec3(1.0, .57, .10);

    // Smoke shares the same advected flow and originates from the upper lobe.
    // Its two overlapping pockets read as one soft exhalation, never triangles.
    vec2 smokeWarped = local + vec2(
      broadFlow * 8.0,
      crossFlow * 4.0
    );
    vec2 smokeLeanRel = smokeWarped - bodyOrigin;
    smokeWarped = bodyOrigin + vec2(
      smokeLeanRel.x * leanCos - smokeLeanRel.y * leanSin,
      smokeLeanRel.x * leanSin + smokeLeanRel.y * leanCos
    );
    vec2 smokeA = upperCenter + vec2(
      sin(time * .79) * 4.0 - motion.x * 5.0,
      24.0
    );
    vec2 smokeB = smokeA + vec2(
      sin(time * .57 + 1.0) * 7.0,
      27.0
    );
    float smokeDensity =
      flameBlob(smokeWarped, smokeA, vec2(9.5, 17.0)) * .62 +
      flameBlob(smokeWarped, smokeB, vec2(15.0, 23.0)) * .35;
    smokeDensity *= .48 + coarseTexture * .52;
    float smokeAlpha = smoothstep(.12, .50, smokeDensity) * .026 *
      uSmokeRoom * (1.0 - stillness) * (1.0 - envelope);
    vec3 smokeColor = vec3(.25, .23, .21);

    float alpha = flameAlpha;
    vec3 premultiplied = flameColor * flameAlpha;
    premultiplied += glowColor * glowAlpha * (1.0 - alpha);
    alpha += glowAlpha * (1.0 - alpha);
    premultiplied += smokeColor * smokeAlpha * (1.0 - alpha);
    alpha += smokeAlpha * (1.0 - alpha);

    float quadFade = (1.0 - smoothstep(158.0, 168.0, abs(vLocal.x))) *
      smoothstep(-176.0, -160.0, vLocal.y) *
      (1.0 - smoothstep(202.0, 217.0, vLocal.y));
    alpha *= quadFade;
    premultiplied *= quadFade;

    if (alpha < .0015) discard;
    gl_FragColor = vec4(premultiplied, alpha);
  }
`;
