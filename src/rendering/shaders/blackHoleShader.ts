import * as THREE from 'three';

/**
 * Animated Black Hole Accretion Disk GLSL shader.
 * Includes radial temperature gradient (white-gold inner ISCO -> amber -> rust edge),
 * differential Keplerian spiral turbulence, and approximated relativistic Doppler beaming
 * (brighter blueshifted approaching side vs dimmer redshifted receding side).
 *
 * NOTE: Approximation for real-time visualization — not full GR Kerr raytracing.
 */
export function createAccretionDiskMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uInnerRatio: { value: 0.2 }, // fraction of outer quad radius
      uBrightness: { value: 1.15 },
      uSpin: { value: 0.65 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uInnerRatio;
      uniform float uBrightness;
      uniform float uSpin;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.07;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r < uInnerRatio || r > 1.0) discard;

        float angle = atan(p.y, p.x);
        float normR = clamp((r - uInnerRatio) / max(1.0 - uInnerRatio, 0.01), 0.0, 1.0);

        // Differential Keplerian shear spiral
        float speed = (0.35 + uSpin * 1.1) / pow(max(r, 0.14), 1.15);
        float swirl = angle + uTime * speed * 0.45 + 6.5 / max(r, 0.16);
        vec2 polarUv = vec2(normR * 7.5, sin(swirl * 2.0) * 1.4 + cos(swirl) * 1.2);
        float streaks = fbm(polarUv + vec2(uTime * 0.08, 0.0));
        float rings = 0.55 + 0.45 * sin(normR * 36.0 - uTime * 1.2 + streaks * 3.0);

        // Radial blackbody-inspired color ramp
        vec3 hotInner = vec3(1.0, 0.94, 0.80);
        vec3 midGold = vec3(0.96, 0.60, 0.25);
        vec3 coolOuter = vec3(0.45, 0.16, 0.07);
        vec3 col = mix(hotInner, midGold, smoothstep(0.0, 0.42, normR));
        col = mix(col, coolOuter, smoothstep(0.4, 1.0, normR));

        // Approximated relativistic Doppler beaming (approaching edge brighter & subtly bluer)
        float doppler = clamp(0.75 + 0.48 * cos(angle - 0.6), 0.45, 1.38);
        vec3 dopplerTint = mix(vec3(1.08, 0.86, 0.72), vec3(0.92, 0.98, 1.12), smoothstep(0.75, 1.35, doppler));
        col *= doppler * dopplerTint;

        float innerFade = smoothstep(0.0, 0.08, normR);
        float outerFade = pow(1.0 - normR, 1.65);
        float density = innerFade * outerFade * (0.45 + 0.65 * streaks) * (0.68 + 0.32 * rings);
        float alpha = clamp(density * 1.15 * uBrightness, 0.0, 0.95);

        gl_FragColor = vec4(col * uBrightness * 1.15, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Simplified billboarded Gravitational Lensing Halo + Photon Ring around the event horizon shadow.
 */
export function createLensingHaloMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uStrength: { value: 1.0 },
      uColor: { value: new THREE.Color('#ffbe78') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uStrength;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float angle = atan(p.y, p.x);

        // Crisp photon ring tightly hugging r = 0.285
        float photonRing = exp(-pow((r - 0.285) / 0.022, 2.0)) * 1.45;
        // Lensed secondary upper/lower arc halo (Interstellar-inspired warped back disk approximation)
        float arch = exp(-pow((r - 0.36) / 0.14, 2.0)) * (0.38 + 0.48 * pow(abs(sin(angle)), 2.2));
        float subtleShimmer = 0.9 + 0.1 * sin(angle * 5.0 + uTime * 1.4);

        // Einstein ring outer faint warp band
        float einstein = exp(-pow((r - 0.62) / 0.05, 2.0)) * 0.18;

        // Clear pure shadow interior inside event horizon
        float outsideShadow = smoothstep(0.24, 0.275, r);
        float intensity = (photonRing + arch * subtleShimmer + einstein) * outsideShadow * uStrength;
        vec3 col = mix(uColor, vec3(1.0, 0.96, 0.88), clamp(photonRing * 0.8, 0.0, 1.0));

        gl_FragColor = vec4(col * intensity, clamp(intensity * 0.85, 0.0, 0.96));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}
