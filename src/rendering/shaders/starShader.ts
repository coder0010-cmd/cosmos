import * as THREE from 'three';

/**
 * Custom GLSL animated solar photosphere shader with granulation convection cells,
 * subtle sunspots, and limb darkening/brightening.
 */
export function createStarSurfaceMaterial(
  coreHex: string,
  secondaryHex: string,
): THREE.ShaderMaterial {
  const c1 = new THREE.Color(coreHex);
  const c2 = new THREE.Color(secondaryHex);
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: c1 },
      uEdgeColor: { value: c2 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vObjPos;
      void main() {
        vObjPos = normalize(position);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vObjPos;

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
        float a = 0.52;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.15 + vec3(0.13, -0.09, 0.17);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 p = vObjPos * 4.5 + vec3(uTime * 0.07, -uTime * 0.04, uTime * 0.05);
        float gran = fbm(p);
        float fine = fbm(p * 2.8 - vec3(uTime * 0.12));
        float plasma = smoothstep(0.22, 0.85, gran * 0.65 + fine * 0.35);

        // Occasional darker magnetic sunspot patches
        float spots = smoothstep(0.66, 0.82, fbm(vObjPos * 2.4 + uTime * 0.015));
        float ndotv = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
        float limb = pow(1.0 - ndotv, 1.85);

        vec3 base = mix(uEdgeColor * 0.85, uCoreColor * 1.25, plasma);
        base *= (1.0 - spots * 0.42);
        base = mix(base, uEdgeColor * 1.55, limb * 0.55);
        base += uCoreColor * (0.28 * pow(ndotv, 2.2));

        gl_FragColor = vec4(base, 1.0);
      }
    `,
    toneMapped: false,
  });
}

/**
 * Subtle additive Fresnel corona halo for luminous stars.
 */
export function createStarCoronaMaterial(colorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: 0.92 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float ndotv = dot(normalize(vNormal), normalize(vViewDir));
        float rim = pow(clamp(1.0 - abs(ndotv), 0.0, 1.0), 3.6);
        // BackSide radial falloff
        float glow = pow(clamp(-ndotv * 0.85 + 0.15, 0.0, 1.0), 3.0) * 0.9 + rim * 0.25;
        gl_FragColor = vec4(uColor * (1.25 * uIntensity), glow * uIntensity * 0.65);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
  });
}
