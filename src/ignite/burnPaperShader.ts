/* How the fire looks on paper: GLSL set into three's own materials. Each part
   goes in at a line of three's source, so an update that rewords such a line
   would drop the part and say nothing; tests/igniteMaterial.test.ts looks. */

// Distances handed to the char-band tuning are measured in display texels,
// historically twice the simulation resolution. The GPU now reconstructs the
// smooth field itself, so only this unit conversion survives.
const DISPLAY_TEXELS_PER_SIM_TEXEL = 2;
export const IGNITE_MAX_CURL_RATIO = 0.052;
export const IGNITE_CURL_INSET_RATIO = 0.31;
export const IGNITE_CHAR_ZONE_MAX_TEXELS = 4.8;

/** The shadow of a sheet, with the burned part cut out. */
export function cutBurnShadow(source: string) {
  return source
    .replace(
      "void main() {",
      `uniform sampler2D igniteMap;
      uniform float igniteLayer;
      uniform float igniteMaxLayers;
      uniform float igniteUvOffset;
      void main() {`,
    )
    .replace(
      "vec4 diffuseColor = vec4( 1.0 );",
      `vec4 diffuseColor = vec4( 1.0 );
      vec2 igniteShadowUv = vec2(vUv.x * .5 + igniteUvOffset, vUv.y);
      vec4 igniteShadowState = texture2D(igniteMap, igniteShadowUv);
      float igniteShadowCapacity = igniteShadowState.a * igniteMaxLayers;
      if (igniteShadowCapacity < igniteLayer + .45) discard;
      float igniteShadowLower = clamp(
        igniteShadowState.b * igniteMaxLayers - igniteLayer,
        0.0,
        1.0
      );
      float igniteShadowPhase = mix(
        igniteShadowLower,
        igniteShadowState.r,
        1.0 - step(.5, igniteLayer)
      );
      if (igniteShadowPhase > .42) discard;`,
    );
}

/** Lifts the hot lip of a hole, and passes its shape on to the colours. */
export function curlBurnPaper(source: string) {
  return source
    .replace(
      "#include <common>",
      `#include <common>
      uniform sampler2D igniteMap;
      uniform float igniteLayer;
      uniform float igniteMaxLayers;
      uniform float igniteTime;
      uniform float igniteUvOffset;
      uniform vec2 igniteMapSize;
      uniform vec2 ignitePageSize;
      varying vec2 vIgniteUv;
      varying float vIgniteCurl;
      varying float vIgniteCurlEdge;
      varying vec2 vIgniteCurlDirection;
      varying float vIgniteCorrugation;

      vec4 igniteVertexState(vec2 burnUv) {
        vec2 halfTexel = .5 / igniteMapSize;
        vec2 minimumUv = vec2(igniteUvOffset, 0.0) + halfTexel;
        vec2 maximumUv = vec2(igniteUvOffset + .5, 1.0) - halfTexel;
        return texture2D(igniteMap, clamp(burnUv, minimumUv, maximumUv));
      }

      float igniteVertexPhase(vec2 burnUv) {
        vec4 state = igniteVertexState(burnUv);
        float physicalDepth = state.b * igniteMaxLayers;
        float lowerPhase = clamp(physicalDepth - igniteLayer, 0.0, 1.0);
        return mix(lowerPhase, state.r, 1.0 - step(.5, igniteLayer));
      }

      float igniteVertexThreshold(vec2 burnUv) {
        float exposedSheet = 1.0 - step(.5, igniteLayer);
        float base = mix(.54, .335, exposedSheet);
        float broad = sin(
          burnUv.x * 31.7 + burnUv.y * 23.1 + igniteLayer * 7.9
        ) * .026;
        float crossFibre = sin(
          burnUv.x * 87.0 - burnUv.y * 17.0 + igniteLayer * 13.7
        ) * .012;
        return base + broad + crossFibre;
      }

      float igniteVertexHole(vec2 burnUv) {
        float threshold = igniteVertexThreshold(burnUv);
        return smoothstep(
          threshold - .025,
          threshold + .025,
          igniteVertexPhase(burnUv)
        );
      }`,
    )
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vIgniteUv = uv;
      vec2 igniteVertexUv = vec2(
        uv.x * .5 + igniteUvOffset,
        uv.y
      );
      vec2 igniteVertexTexel = 1.0 / igniteMapSize;
      vec2 igniteCurlRadius = igniteVertexTexel * vec2(5.8, 4.7);
      float igniteCenterHole = igniteVertexHole(igniteVertexUv);
      float igniteHoleLeft = igniteVertexHole(
        igniteVertexUv - vec2(igniteCurlRadius.x, 0.0)
      );
      float igniteHoleRight = igniteVertexHole(
        igniteVertexUv + vec2(igniteCurlRadius.x, 0.0)
      );
      float igniteHoleDown = igniteVertexHole(
        igniteVertexUv - vec2(0.0, igniteCurlRadius.y)
      );
      float igniteHoleUp = igniteVertexHole(
        igniteVertexUv + vec2(0.0, igniteCurlRadius.y)
      );
      float igniteNeighbourHole = max(
        max(igniteHoleLeft, igniteHoleRight),
        max(igniteHoleDown, igniteHoleUp)
      );
      vec4 igniteVertexSample = igniteVertexState(igniteVertexUv);
      float igniteVertexDepth = igniteVertexSample.b * igniteMaxLayers;
      float igniteVertexActive = 1.0 - smoothstep(
        .78,
        1.04,
        igniteVertexDepth - igniteLayer
      );
      float igniteVertexHot = smoothstep(.18, .58, igniteVertexSample.g);
      float igniteCurlVariation = .5 + .5 * sin(
        igniteVertexUv.x * 47.0
          + igniteVertexUv.y * 29.0
          + igniteLayer * 8.3
      );
      float igniteCurlEdge = (1.0 - igniteCenterHole)
        * igniteNeighbourHole;
      float igniteCurl = igniteCurlEdge
        * igniteVertexHot
        * igniteVertexActive
        * mix(.58, 1.0, igniteCurlVariation);
      float igniteFibreCorrugation =
        sin(igniteVertexUv.x * 119.0
          - igniteVertexUv.y * 43.0
          + igniteLayer * 5.1) * .62
        + sin(igniteVertexUv.x * 47.0
          + igniteVertexUv.y * 91.0
          - igniteLayer * 3.7) * .38;
      float igniteCurlRipple = clamp(
        .83 + igniteFibreCorrugation * .21,
        .59,
        1.09
      );
      float igniteCurlLift = igniteCurl
        * igniteCurlRipple
        * min(ignitePageSize.x, ignitePageSize.y)
        * ${IGNITE_MAX_CURL_RATIO.toFixed(3)};
      vec2 igniteHoleDirection = vec2(
        igniteHoleRight - igniteHoleLeft,
        igniteHoleUp - igniteHoleDown
      );
      float igniteDirectionLength = length(igniteHoleDirection);
      if (igniteDirectionLength > .001) {
        igniteHoleDirection /= igniteDirectionLength;
        transformed.xy -= igniteHoleDirection
          * igniteCurlLift
          * ${IGNITE_CURL_INSET_RATIO.toFixed(2)};
      }
      // A height field only lifts the intact lip toward the viewer. It
      // cannot pull the already-consumed region upward or create a bowl.
      transformed.z += igniteCurlLift;
      vIgniteCurl = igniteCurl;
      vIgniteCurlEdge = igniteCurlEdge;
      vIgniteCurlDirection = igniteHoleDirection;
      vIgniteCorrugation = igniteFibreCorrugation;`,
    );
}

/** Cuts the hole, and colours the paper from the char at its edge outwards. */
export function charBurnPaper(source: string) {
  return source
    .replace(
      "#include <common>",
      `#include <common>
      uniform sampler2D igniteMap;
      uniform float igniteLayer;
      uniform float igniteMaxLayers;
      uniform float igniteTime;
      uniform float igniteUvOffset;
      uniform vec2 igniteMapSize;
      varying vec2 vIgniteUv;
      varying float vIgniteCurl;
      varying float vIgniteCurlEdge;
      varying vec2 vIgniteCurlDirection;
      varying float vIgniteCorrugation;

      float igniteHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float igniteNoise(vec2 p) {
        vec2 cell = floor(p);
        vec2 blend = fract(p);
        blend = blend * blend * (3.0 - 2.0 * blend);
        return mix(
          mix(
            igniteHash(cell),
            igniteHash(cell + vec2(1.0, 0.0)),
            blend.x
          ),
          mix(
            igniteHash(cell + vec2(0.0, 1.0)),
            igniteHash(cell + vec2(1.0, 1.0)),
            blend.x
          ),
          blend.y
        );
      }

      float igniteFbm(vec2 p) {
        return igniteNoise(p) * .55
          + igniteNoise(p * 2.03 + 9.7) * .27
          + igniteNoise(p * 4.11 + 31.2) * .12
          + igniteNoise(p * 8.17 + 73.8) * .06;
      }

      vec4 igniteState(vec2 uv) {
        vec2 halfTexel = .5 / igniteMapSize;
        vec2 minimumUv = vec2(igniteUvOffset, 0.0) + halfTexel;
        vec2 maximumUv = vec2(igniteUvOffset + .5, 1.0) - halfTexel;
        return texture2D(
          igniteMap,
          clamp(uv, minimumUv, maximumUv)
        );
      }

      vec4 igniteStateSmooth(vec2 uv) {
        // Catmull-Rom reconstruction of the coarse simulation field.
        // Plain bilinear leaves a gradient crease on every simulation
        // texel, which the iso-cut renders as a stepped contour at close
        // zoom; nine spine-clamped bilinear taps give a C1-smooth scalar
        // field at screen resolution for the visible cut alone.
        vec2 samplePos = uv * igniteMapSize - .5;
        vec2 basePos = floor(samplePos);
        vec2 f = samplePos - basePos;
        vec2 w0 = f * (-.5 + f * (1.0 - .5 * f));
        vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
        vec2 w2 = f * (.5 + f * (2.0 - 1.5 * f));
        vec2 w3 = f * f * (-.5 + .5 * f);
        vec2 w12 = w1 + w2;
        vec2 offset12 = w2 / max(w12, vec2(1e-5));
        vec2 invSize = 1.0 / igniteMapSize;
        vec2 pos0 = (basePos - .5) * invSize;
        vec2 pos12 = (basePos + .5 + offset12) * invSize;
        vec2 pos3 = (basePos + 2.5) * invSize;
        vec4 result =
          igniteState(vec2(pos0.x, pos0.y)) * w0.x * w0.y +
          igniteState(vec2(pos12.x, pos0.y)) * w12.x * w0.y +
          igniteState(vec2(pos3.x, pos0.y)) * w3.x * w0.y +
          igniteState(vec2(pos0.x, pos12.y)) * w0.x * w12.y +
          igniteState(vec2(pos12.x, pos12.y)) * w12.x * w12.y +
          igniteState(vec2(pos3.x, pos12.y)) * w3.x * w12.y +
          igniteState(vec2(pos0.x, pos3.y)) * w0.x * w3.y +
          igniteState(vec2(pos12.x, pos3.y)) * w12.x * w3.y +
          igniteState(vec2(pos3.x, pos3.y)) * w3.x * w3.y;
        return clamp(result, vec4(0.0), vec4(1.0));
      }

      float ignitePhaseForLayer(vec2 uv, float layerIndex) {
        vec4 state = igniteState(uv);
        float physicalDepth = state.b * igniteMaxLayers;
        float lowerPhase = clamp(physicalDepth - layerIndex, 0.0, 1.0);
        float exposedSheet = 1.0 - step(.5, layerIndex);
        // R is the fast connected topology for only the exposed sheet.
        // Deeper pages use exact physical consumed-layer depth from B.
        return mix(lowerPhase, state.r, exposedSheet);
      }

      float igniteThresholdForLayer(vec2 uv, float layerIndex) {
        float broad = igniteFbm(
          uv * vec2(7.0, 5.0)
            + vec2(layerIndex * 11.7, layerIndex * 7.3)
        );
        float fibre = igniteNoise(
          uv * vec2(71.0, 19.0)
            + vec2(layerIndex * 17.1, layerIndex * 29.3)
        );
        // Long directional strands perturb only the connected cut. They
        // leave tiny attached paper fibres without spawning isolated holes.
        float tornFibre = igniteNoise(
          uv * vec2(318.0, 53.0)
            + vec2(layerIndex * 37.3, layerIndex * 61.7)
        );
        float exposedSheet = 1.0 - step(.5, layerIndex);
        float base = mix(.54, .335, exposedSheet);
        return base
          + (broad - .5) * .15
          + (fibre - .5) * .045
          + (tornFibre - .5) * .019;
      }

      float igniteCutSignalForLayer(vec2 uv, float layerIndex) {
        return ignitePhaseForLayer(uv, layerIndex)
          - igniteThresholdForLayer(uv, layerIndex);
      }

      float igniteCoverageFromSignal(float signal) {
        // Screen-space derivatives turn the continuous signed topology
        // into a sub-pixel cut instead of thresholding map-sized blocks.
        float antialiasWidth = max(fwidth(signal) * 1.35, .0018);
        return smoothstep(-antialiasWidth, antialiasWidth, signal);
      }

      float igniteHoleForLayer(vec2 uv, float layerIndex) {
        return igniteCoverageFromSignal(
          igniteCutSignalForLayer(uv, layerIndex)
        );
      }

      float igniteBoundaryDistanceTexels(vec2 uv, float centerSignal) {
        // A signed-distance approximation from the continuous burn field
        // keeps all visible material zones on one smooth contour. The
        // slope comes from the smooth phase texture alone: the four
        // neighbour taps skip the procedural threshold noise, whose
        // high-frequency terms only jittered the estimate.
        vec2 texel = 1.0 / igniteMapSize;
        float left = ignitePhaseForLayer(
          uv - vec2(texel.x, 0.0), igniteLayer
        );
        float right = ignitePhaseForLayer(
          uv + vec2(texel.x, 0.0), igniteLayer
        );
        float down = ignitePhaseForLayer(
          uv - vec2(0.0, texel.y), igniteLayer
        );
        float up = ignitePhaseForLayer(
          uv + vec2(0.0, texel.y), igniteLayer
        );
        float slopePerTexel = max(
          length(vec2(right - left, up - down)) * .5,
          .0045
        );
        // Distances feed char-band widths historically tuned in display
        // texels at twice the simulation resolution.
        return -centerSignal / slopePerTexel *
          ${DISPLAY_TEXELS_PER_SIM_TEXEL.toFixed(1)};
      }`,
    )
    .replace(
      "vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;",
      `// The captured pages are already lit artwork; the reading book
      // reproduces them exactly rather than relighting them, and the
      // burning stack must match or the whole magazine greys out the
      // moment Ignite mounts. Scene lighting is replaced by a small
      // procedural fold response so only the curling lip picks up
      // directional shading and corrugation.
      float igniteFoldShade = 1.0
        - vIgniteCurl * .14
        + dot(vIgniteCurlDirection, vec2(-.42, .58)) * vIgniteCurl * .3
        + vIgniteCorrugation * vIgniteCurl * .12;
      vec3 outgoingLight = diffuseColor.rgb *
        clamp(igniteFoldShade, .55, 1.2);`,
    )
    .replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      vec2 igniteUv = vec2(
        vIgniteUv.x * .5 + igniteUvOffset,
        vIgniteUv.y
      );
      vec4 igniteSample = igniteStateSmooth(igniteUv);
      float igniteCapacity = igniteSample.a * igniteMaxLayers;
      if (igniteCapacity < igniteLayer + .45) discard;

      float ignitePhysicalDepth = igniteSample.b * igniteMaxLayers;
      float igniteLowerPhase = clamp(
        ignitePhysicalDepth - igniteLayer,
        0.0,
        1.0
      );
      float igniteExposedSheet = 1.0 - step(.5, igniteLayer);
      float ignitePhase = mix(
        igniteLowerPhase,
        igniteSample.r,
        igniteExposedSheet
      );
      float igniteCutSignal = ignitePhase - igniteThresholdForLayer(
        igniteUv,
        igniteLayer
      );
      float igniteHole = igniteCoverageFromSignal(igniteCutSignal);
      diffuseColor.a *= 1.0 - igniteHole;
      if (igniteHole > .999) discard;

      float igniteHeat = igniteSample.g;
      float ignitePreviousLayer = max(0.0, igniteLayer - 1.0);
      float igniteUpperHole = 0.0;
      if (igniteLayer > .5) {
        // The sheet above cuts on the same smooth state sample; only its
        // threshold differs, so no extra texture reconstruction is spent.
        float igniteUpperLower = clamp(
          ignitePhysicalDepth - ignitePreviousLayer,
          0.0,
          1.0
        );
        float igniteUpperExposed = 1.0 - step(.5, ignitePreviousLayer);
        float igniteUpperPhase = mix(
          igniteUpperLower,
          igniteSample.r,
          igniteUpperExposed
        );
        igniteUpperHole = igniteCoverageFromSignal(
          igniteUpperPhase - igniteThresholdForLayer(
            igniteUv,
            ignitePreviousLayer
          )
        );
      }
      float igniteEdgeDistance = max(
        0.0,
        igniteBoundaryDistanceTexels(igniteUv, igniteCutSignal)
      );

      // Fragments far from every char band, reveal, and curl keep their
      // printed color untouched; skipping the procedural material work
      // there roughly halves the per-pixel cost of an intact sheet.
      if (
        igniteEdgeDistance < 7.5 ||
        igniteUpperHole > .0015 ||
        ignitePhase > .12 ||
        vIgniteCurl > .02
      ) {
      float igniteBroad = igniteFbm(
        igniteUv * vec2(9.0, 6.0)
          + vec2(igniteLayer * 13.2, igniteLayer * 5.8)
      );
      float igniteMid = igniteFbm(
        igniteUv * vec2(28.0, 19.0)
          + vec2(igniteLayer * 31.1, igniteLayer * 17.7)
      );
      float igniteFibre = igniteNoise(
        igniteUv * vec2(93.0, 23.0)
          + vec2(igniteLayer * 41.3, igniteLayer * 67.1)
      );
      float igniteMacro = igniteFbm(
        igniteUv * vec2(3.7, 2.8)
          + vec2(igniteLayer * 7.9, igniteLayer * 11.3)
      );
      float igniteExposureAge = clamp(
        ignitePhysicalDepth - ignitePreviousLayer,
        0.0,
        1.0
      );
      float igniteUnderMottle = smoothstep(
        .25,
        .76,
        igniteMacro * .68 + igniteBroad * .32
      );
      float igniteUnderTone = clamp(
        mix(.94, .72, igniteUnderMottle)
          - igniteExposureAge * .05
          - igniteHeat * .018
          + (igniteFibre - .5) * .025,
        .6,
        .96
      );
      float igniteUnderShade = igniteUpperHole
        * (.1 + igniteUnderMottle * .18 + igniteExposureAge * .055);
      float igniteUnderClump = igniteUpperHole
        * smoothstep(.63, .79, igniteMacro * .72 + igniteMid * .28)
        * (.1 + igniteExposureAge * .11 + igniteHeat * .035);
      float igniteUnderFibre = igniteUpperHole
        * smoothstep(.78, .91, igniteFibre + igniteMid * .07)
        * (.045 + igniteExposureAge * .045);
      vec3 igniteUnderGrey = diffuseColor.rgb
        * vec3(igniteUnderTone * .985, igniteUnderTone, igniteUnderTone * 1.015);
      vec3 igniteUnderSoot = diffuseColor.rgb * vec3(.19, .185, .175);
      diffuseColor.rgb = mix(
        diffuseColor.rgb,
        igniteUnderGrey,
        igniteUnderShade
      );
      diffuseColor.rgb = mix(
        diffuseColor.rgb,
        igniteUnderSoot,
        clamp(igniteUnderClump + igniteUnderFibre, 0.0, .34)
      );

      // Every sheet owns a different torn threshold, but only its intact
      // lip beside its own opening is marked. There are no displaced page
      // meshes or full-width bands, so successive sheets cannot form bowls.
      float igniteIntactEdge = (1.0 - igniteHole)
        * (1.0 - smoothstep(.08, .42, igniteEdgeDistance));
      float igniteWidthVariation = smoothstep(
        .28,
        .72,
        igniteMacro * .82 + igniteBroad * .18
      );
      float igniteCarbonWidth = mix(1.7, 2.75, igniteWidthVariation);
      float igniteBrownWidth = igniteCarbonWidth
        + mix(.85, 1.55, igniteMid);
      float igniteTanWidth = min(
        ${IGNITE_CHAR_ZONE_MAX_TEXELS.toFixed(1)},
        igniteBrownWidth + mix(1.05, 2.25, igniteBroad)
      );
      float igniteCarbonCore = (1.0 - igniteHole) * (
        1.0 - smoothstep(
          igniteCarbonWidth * .48,
          igniteCarbonWidth,
          igniteEdgeDistance
        )
      );
      float igniteCarbonReach = (1.0 - igniteHole) * (
        1.0 - smoothstep(
          igniteCarbonWidth * .82,
          igniteCarbonWidth + .72,
          igniteEdgeDistance
        )
      );
      float igniteBrownReach = (1.0 - igniteHole) * (
        1.0 - smoothstep(
          igniteCarbonWidth,
          igniteBrownWidth,
          igniteEdgeDistance
        )
      );
      float igniteTanReach = (1.0 - igniteHole) * (
        1.0 - smoothstep(
          igniteBrownWidth,
          igniteTanWidth,
          igniteEdgeDistance
        )
      );
      float igniteCharClump = smoothstep(
        .26,
        .6,
        igniteMacro * .74 + igniteBroad * .19 + igniteFibre * .07
      );
      float igniteCarbon = max(
        igniteCarbonCore,
        igniteCarbonReach * igniteCharClump
      );
      float igniteBrown = igniteBrownReach * (1.0 - igniteCarbon)
        * mix(.48, .88, smoothstep(.28, .74, igniteBroad));
      float igniteTan = igniteTanReach
        * (1.0 - max(igniteCarbon, igniteBrown * .82))
        * mix(.28, .72, smoothstep(.3, .77, igniteMacro * .6 + igniteMid * .4));

      // Before its own perforation a newly revealed lower page stays
      // recognizably printed paper. Sparse warm fibres are the only signal
      // of preheating, avoiding dark camouflage slabs between pages.
      float ignitePreheat = (1.0 - igniteBrownReach)
        * smoothstep(.18, .64, ignitePhase)
        * smoothstep(.7, .88, igniteFibre + igniteBroad * .08)
        * smoothstep(.48, .82, igniteHeat)
        * .12;
      vec3 igniteTanColor = diffuseColor.rgb * vec3(.7, .49, .29);
      vec3 igniteBrownColor = mix(
        diffuseColor.rgb * vec3(.34, .16, .065),
        vec3(.115, .047, .018),
        .48 + igniteMid * .22
      );
      // Charred paper is never a flat void: it keeps mottled charcoal
      // tones, a faint ghost of its printed ink, and a first dusting of
      // grey ash. Wide charred regions must read as brittle material,
      // not as a black page-shaped hole.
      vec3 igniteCarbonBlack = vec3(.032, .027, .022);
      vec3 igniteCarbonGrey = vec3(.135, .115, .095);
      vec3 igniteCarbonColor = mix(
        igniteCarbonBlack,
        igniteCarbonGrey,
        smoothstep(.32, .82, igniteMid) * .8
      );
      igniteCarbonColor = mix(
        igniteCarbonColor,
        vec3(.115, .062, .03),
        smoothstep(.58, .9, igniteBroad) * .45
      );
      igniteCarbonColor = mix(
        igniteCarbonColor,
        diffuseColor.rgb * .17,
        smoothstep(.52, .86, igniteMacro) * .38
      );
      igniteCarbonColor = mix(
        igniteCarbonColor,
        vec3(.41, .39, .36),
        smoothstep(.74, .95, igniteFibre) * .5
      );
      diffuseColor.rgb = mix(diffuseColor.rgb, igniteTanColor, igniteTan * .36);
      diffuseColor.rgb = mix(diffuseColor.rgb, igniteBrownColor, igniteBrown * .88);
      diffuseColor.rgb = mix(diffuseColor.rgb, igniteCarbonColor, igniteCarbon);
      diffuseColor.rgb = mix(
        diffuseColor.rgb,
        diffuseColor.rgb * vec3(.78, .62, .43),
        ignitePreheat
      );
      float igniteBackFace = gl_FrontFacing ? 0.0 : 1.0;
      float igniteCharredUnderside = igniteBackFace
        * smoothstep(.06, .42, vIgniteCurl)
        * smoothstep(.08, .5, vIgniteCurlEdge);
      vec3 igniteUndersideColor = mix(
        vec3(.032, .025, .02),
        vec3(.16, .085, .035),
        igniteFibre * .36
      );
      diffuseColor.rgb = mix(
        diffuseColor.rgb,
        igniteUndersideColor,
        igniteCharredUnderside
      );

      float igniteLocalDepth = ignitePhysicalDepth - igniteLayer;
      float igniteCurrentLayer = 1.0 - smoothstep(.84, 1.04, igniteLocalDepth);
      float igniteEmberNoise = igniteNoise(
        igniteUv * vec2(61.0, 43.0)
          + vec2(igniteTime * .31, -igniteTime * .19)
          + igniteLayer * 23.7
      );
      float igniteEmberMacro = igniteFbm(
        igniteUv * vec2(17.0, 11.0)
          + vec2(igniteTime * .08, -igniteTime * .055)
          + igniteLayer * 19.7
      );
      float igniteEmber = max(
          igniteIntactEdge,
          (1.0 - smoothstep(.16, .95, igniteEdgeDistance))
            * (1.0 - igniteHole)
        )
        * igniteCurrentLayer
        * smoothstep(.36, .74, igniteHeat)
        * smoothstep(.625, .71, igniteEmberMacro)
        * smoothstep(.56, .72, igniteEmberNoise)
        * (.68 + smoothstep(.72, .9, igniteEmberNoise) * .3);
      // Added after the carbon mix so hot segments remain visibly
      // emissive on a white magazine without drawing a continuous outline.
      diffuseColor.rgb += vec3(1.0, .085, .002) * igniteEmber * .92;
      }`,
    );
}
