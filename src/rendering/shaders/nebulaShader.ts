import * as THREE from 'three';

/**
 * Restrained deep-space nebula sky dome shader with subtle galactic band and cosmic dust.
 * Uses muted slate-navy, teal-blue, and faint warm dust hues — zero neon purple clichés.
 */
export function createDeepSpaceDomeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uEnabled: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uEnabled;
      varying vec3 vDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      float fbm(vec3 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.08;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        // Deep astronomical background
        vec3 col = vec3(0.012, 0.019, 0.036);

        if (uEnabled > 0.5) {
          // Inclined Milky Way galactic plane
          float galY = d.y * 0.85 - d.x * 0.35 + d.z * 0.38;
          float band = exp(-galY * galY * 14.0);
          float dust = fbm(d * 5.2);
          float wisps = fbm(d * 9.5 + vec3(3.1, -1.7, 2.4));
          float rift = smoothstep(0.42, 0.72, fbm(d * 6.4 - vec3(1.2, 0.8, 0.5)));

          vec3 milkyBlue = vec3(0.055, 0.095, 0.165);
          vec3 milkyWarm = vec3(0.115, 0.092, 0.072);
          vec3 faintTeal = vec3(0.035, 0.088, 0.105);

          float coreGlow = exp(-length(d - normalize(vec3(0.6, 0.18, -0.78))) * 2.8);
          col += milkyBlue * band * dust * (0.95 - rift * 0.55);
          col += milkyWarm * band * coreGlow * 0.55;
          col += faintTeal * smoothstep(0.55, 0.85, wisps) * 0.32;
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}
