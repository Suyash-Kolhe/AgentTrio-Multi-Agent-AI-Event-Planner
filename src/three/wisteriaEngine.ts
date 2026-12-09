import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import {
  createGodRayTexture,
  createSoftDustTexture,
  createWisteriaAtlases,
} from './wisteriaAtlas';

const LOOP_LENGTH = 62;
const GPU_POINT_COUNT = 2600;
const SW_POINT_COUNT = 1350;

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

const CANOPY_VERTEX_SHADER = `
  attribute float aPool;
  attribute float aSeed;
  attribute float aNoise;
  attribute float aIsLeaf;
  attribute vec3 aDispersePos;

  uniform float uTime;
  uniform float uFlowerBaseScale;
  uniform float uLeavesBaseScale;
  uniform float uFlowerBloomDistance;
  uniform float uLeafGrowDistance;
  uniform float uPixelRatio;
  uniform vec2 uMouseNdc;
  uniform float uRepulsionStrength;
  uniform float uInteractionPositionOffset;
  uniform float uHoverDisperse;
  uniform float uIntroProgress;
  uniform float uLoopLength;
  uniform float uCamZ;

  varying float vPool;
  varying float vSeed;
  varying float vNoise;
  varying float vIsLeaf;
  varying float vGrowAnim;
  varying float vHover;
  varying float vFogFactor;
  varying float vWorldY;
  varying float vDisperse;

  void main() {
    vPool = aPool;
    vSeed = aSeed;
    vNoise = aNoise;
    vIsLeaf = aIsLeaf;

    // Seamless infinite looping tunnel strictly IN FRONT of the camera (dist 5..67)
    vec3 pos = position;
    float relZ = -mod(uCamZ - pos.z, uLoopLength) - 5.0;
    pos.z = uCamZ + relZ;

    // Gentle living breeze sway
    float sway = sin(uTime * (0.48 + aSeed * 0.52) + aSeed * 18.0);
    pos.x += sway * 0.18 * (1.0 - aIsLeaf * 0.35);
    pos.y += cos(uTime * 0.36 + aNoise * 12.0) * 0.09;

    // Smoothstep arrow-hover dispersal into glowing light field
    float dSmooth = uHoverDisperse * uHoverDisperse * (3.0 - 2.0 * uHoverDisperse);
    vDisperse = dSmooth;

    vec3 dispersedTarget = vec3(
      aDispersePos.x + sin(uTime * 0.65 + aSeed * 9.0) * 1.4,
      aDispersePos.y + cos(uTime * 0.52 + aNoise * 7.0) * 1.1,
      uCamZ - 14.0 - mod(aSeed * 36.0 + aNoise * 18.0, 38.0)
    );
    pos = mix(pos, dispersedTarget, dSmooth);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(1.0, -mvPosition.z);

    // Grow & bloom as camera approaches
    float growDist = mix(uFlowerBloomDistance, uLeafGrowDistance, aIsLeaf);
    float grow = clamp(1.0 - smoothstep(growDist * 0.15, growDist * 1.45, dist), 0.0, 1.0);
    grow = mix(0.45, 1.0, grow) * max(0.05, uIntroProgress);
    vGrowAnim = grow;

    // Project to NDC to compute cursor repulsion and glow directly under the real cursor
    vec4 projected = projectionMatrix * mvPosition;
    vec2 ndc = projected.xy / max(0.0001, projected.w);
    vec2 cursorDelta = ndc - uMouseNdc;
    float cursorDist = length(cursorDelta);
    float hover = smoothstep(uInteractionPositionOffset, 0.0, cursorDist) * (1.0 - dSmooth);
    vHover = hover;

    // Push nearby flowers outward away from cursor
    vec2 pushDir = cursorDist > 0.001 ? normalize(cursorDelta) : vec2(0.0, 1.0);
    mvPosition.xy += pushDir * hover * uRepulsionStrength * (1.45 + (1.0 - aIsLeaf) * 0.85);

    vWorldY = pos.y;

    // Smooth near fade-in & distance fog fade into the dark nocturnal stage
    float nearFade = smoothstep(4.8, 9.5, dist);
    float farFade = clamp(1.0 - smoothstep(20.0, 64.0, dist), 0.0, 1.0);
    vFogFactor = nearFade * farFade;

    // Lush canopy point sizing: dramatic overlapping hanging wisteria drapes
    float baseScale = mix(uFlowerBaseScale, uLeavesBaseScale, aIsLeaf);
    float sizePx = (baseScale / dist) * (0.42 + grow * 0.48) * uPixelRatio;
    float orbSize = (24.0 + aSeed * 46.0) * (24.0 / max(10.0, dist)) * uPixelRatio;
    sizePx = mix(sizePx, orbSize, dSmooth);
    sizePx *= (1.0 + hover * 0.18);

    gl_PointSize = clamp(sizePx, 6.0, 215.0 * uPixelRatio);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const CANOPY_FRAGMENT_SHADER = `
  uniform sampler2D uSheetA;
  uniform sampler2D uSheetB;
  uniform float uTime;
  uniform float uSpriteSheetMix;
  uniform float uSigmoidSteepness;
  uniform float uBrightnessOnTouch;

  varying float vPool;
  varying float vSeed;
  varying float vNoise;
  varying float vIsLeaf;
  varying float vGrowAnim;
  varying float vHover;
  varying float vFogFactor;
  varying float vWorldY;
  varying float vDisperse;

  void main() {
    vec2 localUv = gl_PointCoord;

    // During arrow-hover dispersal, morph flowers into floating glowing golden/pink/violet bokeh orbs; fade leaves away
    if (vDisperse > 0.02) {
      vec2 centered = localUv - 0.5;
      float r = length(centered) * 2.0;
      float orb = smoothstep(1.0, 0.08, r);
      float core = smoothstep(0.45, 0.0, r);

      vec3 orbColor = vec3(0.78, 0.68, 0.94); // lilac
      if (vPool < 0.5) {
        orbColor = vec3(0.92, 0.72, 0.54); // warm peach
      } else if (vPool < 1.5) {
        orbColor = vec3(0.72, 0.58, 0.94); // lilac wisteria
      } else if (vPool < 2.5) {
        orbColor = vec3(0.92, 0.52, 0.68); // rose blossom
      } else {
        orbColor = vec3(0.92, 0.70, 0.50); // warm amber
      }

      vec3 orbRgb = orbColor * (0.76 + core * 0.68);
      float orbAlpha = orb * (1.0 - vIsLeaf * 0.78) * vFogFactor * 0.84;

      if (vDisperse > 0.55) {
        if (orbAlpha < 0.02) discard;
        gl_FragColor = vec4(orbRgb * vFogFactor, orbAlpha);
        return;
      }

      // Blend sprite -> glowing orb during dispersal transition
      float isFloorPool = step(3.5, vPool);
      float baseAngle = (vSeed * 12.56637 - 6.28318) * max(floor(vIsLeaf + 0.5), isFloorPool);
      float angle = baseAngle * vGrowAnim + sin(vSeed * 10.0 + uTime * (0.4 + vSeed)) * 0.25;

      vec2 p = localUv - 0.5;
      float c = cos(angle);
      float s = sin(angle);
      vec2 rotUv = vec2(p.x * c - p.y * s, p.x * s + p.y * c) + 0.5;
      if (rotUv.x < 0.0 || rotUv.x > 1.0 || rotUv.y < 0.0 || rotUv.y > 1.0) {
        gl_FragColor = vec4(orbRgb * vDisperse * vFogFactor, orbAlpha * vDisperse);
        return;
      }

      float row = 2.0;
      if (vIsLeaf > 0.5) {
        row = 5.0;
      } else if (vPool < 0.5) {
        row = step(0.5, vSeed);
      } else if (vPool < 1.5) {
        row = 2.0;
      } else if (vPool < 2.5) {
        row = 3.0 + step(0.5, vSeed);
      } else {
        row = 6.0;
      }

      float col = floor(clamp(mix(vNoise, vSeed, vIsLeaf), 0.0, 0.999) * 8.0);
      vec2 atlasUv = vec2((col + rotUv.x) / 8.0, 1.0 - (row + rotUv.y) / 7.0);
      float sheetMix = 1.0 / (1.0 + exp(-uSigmoidSteepness * (vSeed - uSpriteSheetMix)));
      vec4 tex = mix(texture2D(uSheetA, atlasUv), texture2D(uSheetB, atlasUv), sheetMix);

      vec3 spriteRgb = tex.rgb * 1.02;
      if (vIsLeaf > 0.5) {
        vec4 sheen = mix(vec4(1.0), vec4(0.88, 0.74, 0.94, 1.0) * 1.28, clamp(vWorldY * 0.12 + 0.5, 0.0, 2.0) * 0.5);
        spriteRgb *= sheen.rgb;
      }
      spriteRgb = spriteRgb / (1.0 + spriteRgb * 0.14);
      float tOrb = clamp(vDisperse / 0.55, 0.0, 1.0);
      vec3 mixedRgb = mix(spriteRgb, orbRgb, tOrb);
      float mixedAlpha = mix(tex.a * 0.95, orbAlpha, tOrb) * vFogFactor;
      if (mixedAlpha < 0.02) discard;
      gl_FragColor = vec4(mixedRgb * vFogFactor, mixedAlpha);
      return;
    }

    // Standard canopy rendering: flowers hang straight down and only sway; leaves & floor spin
    float isFloorPool = step(3.5, vPool);
    float baseAngle = (vSeed * 12.56637 - 6.28318) * max(floor(vIsLeaf + 0.5), isFloorPool);
    float angle = baseAngle * vGrowAnim + sin(vSeed * 10.0 + uTime * (0.4 + vSeed)) * 0.25;

    vec2 p = localUv - 0.5;
    float c = cos(angle);
    float s = sin(angle);
    vec2 rotUv = vec2(p.x * c - p.y * s, p.x * s + p.y * c) + 0.5;

    if (rotUv.x < 0.0 || rotUv.x > 1.0 || rotUv.y < 0.0 || rotUv.y > 1.0) {
      discard;
    }

    // Select atlas row by pool
    float row = 2.0;
    if (vIsLeaf > 0.5) {
      row = 5.0;
    } else if (vPool < 0.5) {
      row = step(0.5, vSeed); // rows 0-1
    } else if (vPool < 1.5) {
      row = 2.0; // row 2: lilac wisteria
    } else if (vPool < 2.5) {
      row = 3.0 + step(0.5, vSeed); // rows 3-4
    } else {
      row = 6.0; // ceiling/floor
    }

    float col = floor(clamp(mix(vNoise, vSeed, vIsLeaf), 0.0, 0.999) * 8.0);
    vec2 atlasUv = vec2((col + rotUv.x) / 8.0, 1.0 - (row + rotUv.y) / 7.0);

    float sheetMix = 1.0 / (1.0 + exp(-uSigmoidSteepness * (vSeed - uSpriteSheetMix)));
    vec4 tex = mix(texture2D(uSheetA, atlasUv), texture2D(uSheetB, atlasUv), sheetMix);

    if (tex.a < 0.03) discard;

    // Balanced luminous glow with soft highlight roll-off (vivid color, no white blowout)
    vec3 rgb = tex.rgb * (vIsLeaf > 0.5 ? 0.78 : 1.04);

    // Warm lilac leaf sheen (no turquoise/green)
    if (vIsLeaf > 0.5) {
      vec4 sheen = mix(vec4(1.0), vec4(0.88, 0.74, 0.94, 1.0) * 1.28, clamp(vWorldY * 0.14 + 0.4, 0.0, 2.0) * 0.5);
      rgb *= sheen.rgb;
    }

    // Gentle flower glow near cursor
    rgb *= 1.0 + (1.0 - vIsLeaf) * uBrightnessOnTouch * vHover * 1.1;
    rgb = rgb / (1.0 + rgb * 0.14);

    // Distance fog fade to nocturnal stage
    rgb *= (0.30 + 0.70 * vFogFactor);
    float alpha = tex.a * vFogFactor * 0.96;

    gl_FragColor = vec4(rgb, alpha);
  }
`;

const CHROMATIC_VIGNETTE_GRAIN_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uSplitAmount: { value: 0.0022 },
    uVignetteShrink: { value: 0.0 },
    uGrainAlpha: { value: 0.02 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uSplitAmount;
    uniform float uVignetteShrink;
    uniform float uGrainAlpha;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    void main() {
      vec2 center = vUv - 0.5;
      float dist = length(center);
      vec2 offset = center * uSplitAmount * (0.4 + dist * 1.4);

      float r = texture2D(tDiffuse, vUv + offset).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - offset).b;
      vec3 col = vec3(r, g, b);

      // Soft dark vignette shrinking subtly with scroll speed
      float vigOuter = mix(0.86, 0.56, uVignetteShrink);
      float vig = smoothstep(vigOuter, 0.22, dist);
      col *= mix(0.55, 1.0, vig);

      // Subtle film grain
      float grain = (hash(vUv * 800.0 + fract(uTime * 17.3)) - 0.5) * uGrainAlpha;
      col += grain;

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

export interface WisteriaEngineCallbacks {
  onReady?: () => void;
  onIntroShown?: () => void;
  onCameraMove?: (camZ: number) => void;
}

export class WisteriaCanopyEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private breathRig: THREE.Group;
  private composer: EffectComposer | null = null;
  private postPass: ShaderPass | null = null;
  private canopyMaterial: THREE.ShaderMaterial;
  private dustMaterial: THREE.PointsMaterial;
  private isSoftwareGl: boolean;
  private disposables: Array<() => void> = [];

  private width = 1;
  private height = 1;
  private frameId = 0;
  private destroyed = false;
  private paused = false;
  private ambientMode = false;

  // Virtual scroll & drift state
  private scrollU = 0;
  private smoothedProgress = 0;
  private scrollVelocity = 0;
  private autoScrollBlend = 1;
  private buttonHover = false;
  private hoverProgress = 0;

  // Pointer state (NDC)
  private targetMouseX = 0.5;
  private targetMouseY = 0.5;
  private smoothMouseX = 0.5;
  private smoothMouseY = 0.5;

  // Intro state
  private elapsed = 0;
  private introProgress = 0;
  private introNotified = false;
  private lastNow = 0;
  private callbacks: WisteriaEngineCallbacks;

  constructor(container: HTMLElement, callbacks: WisteriaEngineCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.width = Math.max(1, container.clientWidth || window.innerWidth);
    this.height = Math.max(1, container.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    const pixelRatio = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(this.width, this.height);
    this.renderer.setClearColor(0x0f0c16, 1);

    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0f0c16);

    // Camera inside breathing rig: PerspectiveCamera(27deg, aspect, 1, 77)
    this.breathRig = new THREE.Group();
    this.scene.add(this.breathRig);

    const aspect = this.width / this.height;
    const baseFov = aspect < 0.85 ? 46 : 27;
    this.camera = new THREE.PerspectiveCamera(baseFov, aspect, 1, 77);
    this.camera.position.set(0, 0, 0);
    this.breathRig.add(this.camera);

    // Procedural Atlases (8x7 sheets A & B)
    const maxAniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    const atlases = createWisteriaAtlases(maxAniso);
    this.disposables.push(atlases.dispose);

    // Build Arching Canopy Point Cloud (rendered upside down via CSS scaleY(-1))
    const pointCount = this.isSoftwareGl ? SW_POINT_COUNT : GPU_POINT_COUNT;
    const geometry = this.buildArborGeometry(pointCount);
    this.disposables.push(() => geometry.dispose());

    this.canopyMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uSheetA: { value: atlases.sheetA },
        uSheetB: { value: atlases.sheetB },
        uTime: { value: 0 },
        uFlowerBaseScale: { value: 3853.0 },
        uLeavesBaseScale: { value: 2500.0 },
        uFlowerBloomDistance: { value: 24.0 },
        uLeafGrowDistance: { value: 55.0 },
        uPixelRatio: { value: pixelRatio },
        uMouseNdc: { value: new THREE.Vector2(0, 0) },
        uRepulsionStrength: { value: 0.5 },
        uInteractionPositionOffset: { value: 0.34 },
        uSpriteSheetMix: { value: 0.5 },
        uSigmoidSteepness: { value: 15.0 },
        uBrightnessOnTouch: { value: 0.5 },
        uHoverDisperse: { value: 0.0 },
        uIntroProgress: { value: 0.0 },
        uLoopLength: { value: LOOP_LENGTH },
        uCamZ: { value: 0.0 },
      },
      vertexShader: CANOPY_VERTEX_SHADER,
      fragmentShader: CANOPY_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.disposables.push(() => this.canopyMaterial.dispose());

    const canopyPoints = new THREE.Points(geometry, this.canopyMaterial);
    canopyPoints.frustumCulled = false;
    this.scene.add(canopyPoints);

    // Soft floating dust motes
    const dustTex = createSoftDustTexture();
    this.disposables.push(() => dustTex.dispose());
    const dustGeo = this.buildDustGeometry();
    this.disposables.push(() => dustGeo.dispose());
    this.dustMaterial = new THREE.PointsMaterial({
      map: dustTex,
      size: 0.58,
      transparent: true,
      opacity: 0.30,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: new THREE.Color('#E3AE84'),
    });
    this.disposables.push(() => this.dustMaterial.dispose());
    const dustPoints = new THREE.Points(dustGeo, this.dustMaterial);
    dustPoints.frustumCulled = false;
    this.scene.add(dustPoints);

    // Soft atmospheric god rays arching through the canopy
    const rayTex = createGodRayTexture();
    this.disposables.push(() => rayTex.dispose());
    this.addGodRays(rayTex);

    // Post-processing composer on GPU (skipped on software WebGL per threejs skill §2.2)
    if (!this.isSoftwareGl) {
      const composer = new EffectComposer(this.renderer);
      composer.addPass(new RenderPass(this.scene, this.camera));

      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(this.width, this.height),
        0.34,
        0.28,
        0.52
      );
      composer.addPass(bloomPass);

      const postPass = new ShaderPass(CHROMATIC_VIGNETTE_GRAIN_SHADER);
      composer.addPass(postPass);

      this.composer = composer;
      this.postPass = postPass;
      this.disposables.push(() => composer.dispose());
    }

    this.lastNow = performance.now();

    // Notify ready shortly after first frame setup
    requestAnimationFrame(() => {
      if (!this.destroyed) {
        this.callbacks.onReady?.();
      }
    });

    this.tick();
  }

  private buildArborGeometry(pointCount: number): THREE.BufferGeometry {
    const positions = new Float32Array(pointCount * 3);
    const pools = new Float32Array(pointCount);
    const seeds = new Float32Array(pointCount);
    const noises = new Float32Array(pointCount);
    const isLeaf = new Float32Array(pointCount);
    const dispersePos = new Float32Array(pointCount * 3);

    // Deterministic PRNG for consistent lush arch silhouette
    let s = 42197;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };

    for (let i = 0; i < pointCount; i++) {
      // Distribute Z evenly through the forward-looping corridor [0 .. LOOP_LENGTH]
      const z = -rand() * LOOP_LENGTH;
      // Gentle winding spline path along Z (subtle so arch stays centered)
      const pathX = Math.sin(z * 0.08) * 0.85;
      const pathY = Math.cos(z * 0.06) * 0.25;

      // Exact frustum-calibrated overhanging arch for PerspectiveCamera(fov=27deg, aspect=1.6):
      // At dist=24, viewport spans x in [-9.2, +9.2], y in [-5.7, +5.7].
      // Remember: CSS scaleY(-1) flips Y so NEGATIVE Y appears at the TOP of the screen!
      const archRoll = rand();
      let x = 0;
      let y = 0;
      let pool = 1;
      let leafFlag = 0;

      if (archRoll < 0.56) {
        // Rich overhead wisteria arch draping from the top across the full width
        const theta = -Math.PI * 0.04 - rand() * Math.PI * 0.92; // -7deg to -173deg (top half of screen)
        const baseRadiusX = 4.6 + rand() * 5.4;
        const baseRadiusY = 2.6 + rand() * 3.1;

        // Longer hanging wisteria curtains draping downward toward the center-top
        const drape = Math.pow(rand(), 1.6) * 1.55;
        x = pathX + Math.cos(theta) * baseRadiusX;
        y = pathY + Math.sin(theta) * baseRadiusY + drape * 0.55;

        // Keep the central oval behind "Hung with light." dark & legible
        const nx = (x - pathX) / 4.2;
        const ny = (y - pathY) / 2.25;
        if (nx * nx + ny * ny < 1.0 && y > -2.1) {
          y = -2.25 - rand() * 1.9;
        }
      } else if (archRoll < 0.86) {
        // Lush left & right framing wisteria boughs curving down the sides
        const side = rand() > 0.5 ? 1 : -1;
        x = pathX + side * (4.1 + rand() * 5.6);
        y = pathY + (rand() - 0.58) * 7.6;
      } else {
        // Deep top canopy ceiling & shimmering background sprigs
        const sideSpread = (rand() - 0.5) * 16.0;
        x = pathX + sideSpread;
        y = pathY - (2.8 + rand() * 3.8);
        pool = 3;
      }

      // Assign foliage vs flower pools (pool 1 lilac wisteria dominant, rich pink & peach accents)
      const zoneVal = (Math.sin(z * 0.14 + x * 0.32) + 1) * 0.5;
      const leafChance = rand();
      if (leafChance < 0.28) {
        leafFlag = 1;
        pool = 1;
      } else if (pool !== 3) {
        if (zoneVal < 0.24) {
          pool = 0; // peach grapes & pink blossoms
        } else if (zoneVal < 0.72) {
          pool = 1; // lilac wisteria (dominant signature)
        } else {
          pool = 2; // rose/violet wisteria & blossom sprays
        }
      }

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      pools[i] = pool;
      seeds[i] = rand();
      noises[i] = rand();
      isLeaf[i] = leafFlag;

      // Wide glowing bokeh dispersal field filling the full viewport on #go hover
      dispersePos[i * 3] = (rand() - 0.5) * 26.0;
      dispersePos[i * 3 + 1] = (rand() - 0.5) * 15.0;
      dispersePos[i * 3 + 2] = (rand() - 0.5) * 18.0;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aPool', new THREE.BufferAttribute(pools, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geometry.setAttribute('aNoise', new THREE.BufferAttribute(noises, 1));
    geometry.setAttribute('aIsLeaf', new THREE.BufferAttribute(isLeaf, 1));
    geometry.setAttribute('aDispersePos', new THREE.BufferAttribute(dispersePos, 3));
    return geometry;
  }

  private buildDustGeometry(): THREE.BufferGeometry {
    const count = 240;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 26;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 16;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 70 - 15;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }

  private addGodRays(rayTex: THREE.CanvasTexture): void {
    const rayGeo = new THREE.PlaneGeometry(14, 28);
    this.disposables.push(() => rayGeo.dispose());

    const configs = [
      { x: -7.5, y: -3.5, z: -26, rotZ: -0.34, opacity: 0.10 },
      { x: 1.5, y: -5.0, z: -34, rotZ: 0.12, opacity: 0.08 },
      { x: 8.2, y: -3.0, z: -22, rotZ: 0.36, opacity: 0.09 },
    ];

    configs.forEach((cfg) => {
      const mat = new THREE.MeshBasicMaterial({
        map: rayTex,
        transparent: true,
        opacity: cfg.opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      this.disposables.push(() => mat.dispose());
      const mesh = new THREE.Mesh(rayGeo, mat);
      mesh.position.set(cfg.x, cfg.y, cfg.z);
      mesh.rotation.z = cfg.rotZ;
      this.breathRig.add(mesh);
    });
  }

  public addScrollDelta(deltaY: number): void {
    this.scrollU += deltaY * 1.45;
    this.scrollVelocity = Math.min(14, this.scrollVelocity + Math.abs(deltaY) * 0.022);
  }

  public setPointer(normX: number, normY: number): void {
    // Invert Y because canvas is mirrored with scaleY(-1), keeping glow & push directly under real cursor
    this.targetMouseX = normX;
    this.targetMouseY = 1.0 - normY;
  }

  public setHoverDispersal(active: boolean): void {
    this.buttonHover = active;
  }

  public setAmbientMode(active: boolean): void {
    this.ambientMode = active;
    if (active) {
      this.buttonHover = false;
      this.targetMouseX = 0.5;
      this.targetMouseY = 0.5;
    }
  }

  public setPaused(paused: boolean): void {
    const wasPaused = this.paused;
    this.paused = paused;
    if (wasPaused && !paused && !this.destroyed) {
      this.lastNow = performance.now();
      this.tick();
    }
  }

  public resize(): void {
    if (this.destroyed) return;
    this.width = Math.max(1, this.container.clientWidth || window.innerWidth);
    this.height = Math.max(1, this.container.clientHeight || window.innerHeight);
    const pixelRatio = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);

    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(this.width, this.height);
    this.canopyMaterial.uniforms.uPixelRatio.value = pixelRatio;

    if (this.composer) {
      this.composer.setSize(this.width, this.height);
    }
    if (this.postPass) {
      const splitScale = Math.max(
        0.4,
        Math.min(1.0, 1.0 - (1.0 - (this.width - 768) / 672) * 0.6)
      );
      this.postPass.uniforms.uSplitAmount.value = 0.0022 * splitScale;
    }
  }

  private afterDraw(cb: () => void): void {
    const delayMs = this.ambientMode ? 220 : 80;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!sync) {
      this.frameId = window.setTimeout(cb, delayMs);
      return;
    }
    const poll = () => {
      if (this.destroyed) {
        gl.deleteSync(sync);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, delayMs);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.destroyed || this.paused) return;

    const now = performance.now();
    const dt = Math.min(0.08, Math.max(0.001, (now - this.lastNow) / 1000));
    this.lastNow = now;
    this.elapsed += dt;

    // Intro bloom & camera ease-in
    this.introProgress = Math.min(1, this.introProgress + dt * 1.45);
    if (!this.introNotified && this.introProgress > 0.35) {
      this.introNotified = true;
      this.callbacks.onIntroShown?.();
    }

    // Hover dispersal progress + auto-scroll pause
    const targetAuto = this.buttonHover ? 0 : 1;
    this.autoScrollBlend += (targetAuto - this.autoScrollBlend) * Math.min(1, dt * 8);

    if (this.buttonHover) {
      this.hoverProgress += (1 - this.hoverProgress) * Math.min(1, dt * 4.2);
    } else {
      this.hoverProgress += (0 - this.hoverProgress) * Math.min(1, dt * 3.4);
    }

    // Idle forward drift + responsive virtual scroll accumulation (forward & backward)
    const driftSpeed = this.ambientMode ? 16 : 42;
    this.scrollU += driftSpeed * this.autoScrollBlend * dt;
    const scrollRange = 2800;
    const targetProgress = this.scrollU / scrollRange;
    this.smoothedProgress += (targetProgress - this.smoothedProgress) * Math.min(1, dt * 7.5);
    this.scrollVelocity *= Math.exp(-4.2 * dt);

    // Move breath rig smoothly along forward/backward Z corridor
    const camZ = -(this.smoothedProgress * LOOP_LENGTH);
    const pathX = Math.sin(camZ * 0.08) * 0.65;
    const pathY = Math.cos(camZ * 0.06) * 0.18;
    this.breathRig.position.set(pathX, pathY, camZ);
    this.callbacks.onCameraMove?.(camZ);

    // Gentle camera breathing on X + intro angle settling
    const introTilt = (1 - this.introProgress) * (1 - this.introProgress) * 0.14;
    this.breathRig.rotation.x = Math.sin(this.elapsed * 0.35) * 0.024 + introTilt;
    this.breathRig.rotation.y = Math.cos(this.elapsed * 0.22) * 0.018;

    // FOV widens smoothly during arrow-hover dispersal and adapts for portrait viewports
    const aspect = this.width / Math.max(1, this.height);
    const baseFov = aspect < 0.85 ? 46 : 27;
    const desiredFov = baseFov * (1 + this.hoverProgress * 0.52);
    if (Math.abs(this.camera.fov - desiredFov) > 0.01) {
      this.camera.fov = desiredFov;
      this.camera.updateProjectionMatrix();
    }

    // Smooth pointer easing to NDC (-1..1)
    const ptrEase = Math.min(1, dt * 8);
    this.smoothMouseX += (this.targetMouseX - this.smoothMouseX) * ptrEase;
    this.smoothMouseY += (this.targetMouseY - this.smoothMouseY) * ptrEase;

    const ndcX = this.smoothMouseX * 2.0 - 1.0;
    const ndcY = 1.0 - this.smoothMouseY * 2.0;

    // Update shader uniforms
    const u = this.canopyMaterial.uniforms;
    u.uTime.value = this.elapsed;
    u.uMouseNdc.value.set(ndcX, ndcY);
    u.uHoverDisperse.value = this.hoverProgress;
    u.uIntroProgress.value = this.introProgress;
    u.uCamZ.value = camZ;

    this.dustMaterial.opacity = 0.22 + Math.sin(this.elapsed * 1.3) * 0.06 + this.hoverProgress * 0.18;

    if (this.postPass) {
      this.postPass.uniforms.uTime.value = this.elapsed;
      this.postPass.uniforms.uVignetteShrink.value = Math.min(0.5, this.scrollVelocity * 0.05);
    }

    if (this.isSoftwareGl || !this.composer) {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.composer.render();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    for (const fn of this.disposables) {
      fn();
    }
    this.disposables = [];
    this.renderer.dispose();
    this.container.innerHTML = '';
  }
}
