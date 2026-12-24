import * as THREE from 'three';

/**
 * Create a clean scientific gravitational potential well mesh material.
 * Vertices are displaced in Y proportionally to -log(1 + |Φ|) so massive wells are readable
 * without obscuring planets or plunging to -Infinity.
 */
export function createPotentialGridMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBaseColor: { value: new THREE.Color('#2c527a') },
      uWellColor: { value: new THREE.Color('#6fb2f2') },
      uMaxDepth: { value: 18.0 },
    },
    vertexShader: /* glsl */ `
      varying float vDepth;
      varying float vEdge;
      attribute float aEdge;
      void main() {
        vDepth = -position.y;
        vEdge = aEdge;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uBaseColor;
      uniform vec3 uWellColor;
      uniform float uMaxDepth;
      varying float vDepth;
      varying float vEdge;
      void main() {
        float t = clamp(vDepth / max(uMaxDepth, 1.0), 0.0, 1.0);
        vec3 col = mix(uBaseColor, uWellColor, pow(t, 0.72));
        float alpha = (0.14 + t * 0.48) * (1.0 - vEdge);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    wireframe: true,
  });
}
