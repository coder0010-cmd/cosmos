import * as THREE from 'three';

/**
 * Lightweight Rayleigh-inspired atmospheric rim scattering shell.
 * Subtly brightens the sunward limb while falling off on the nightside.
 */
export function createAtmosphereMaterial(
  colorHex: string,
  opacity = 0.35,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uLightDir: { value: new THREE.Vector3(1, 0.2, 0.4).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDirWorld = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform vec3 uLightDir;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;
      void main() {
        float ndotv = clamp(dot(normalize(vNormalWorld), normalize(vViewDirWorld)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 3.2);
        float sunLit = smoothstep(-0.35, 0.65, dot(normalize(vNormalWorld), normalize(uLightDir)));
        float alpha = fresnel * uOpacity * (0.28 + 0.72 * sunLit);
        gl_FragColor = vec4(uColor * (0.85 + 0.45 * sunLit), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}
