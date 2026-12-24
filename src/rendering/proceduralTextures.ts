import * as THREE from 'three';
import type { TextureStyle } from '../core/types.ts';

/**
 * Deterministic procedural Canvas PBR texture generator.
 * Produces rich albedo, subtle bump/roughness maps, planetary clouds, and banded ring textures
 * with zero external network fetches so COSMOS works 100% offline locally.
 */

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = ix * 374761393 + iy * 668265263 + seed * 1442695041;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x: number, y: number, seed: number, periodX = 16): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % periodX) + periodX) % periodX;
  const x1 = (x0 + 1) % periodX;
  const n00 = hash2D(x0, yi, seed);
  const n10 = hash2D(x1, yi, seed);
  const n01 = hash2D(x0, yi + 1, seed);
  const n11 = hash2D(x1, yi + 1, seed);
  return (n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v;
}

function fbmTileable(u: number, v: number, seed: number, octaves = 4, baseFreq = 6): number {
  let val = 0;
  let amp = 0.5;
  let freq = baseFreq;
  for (let i = 0; i < octaves; i++) {
    val += amp * valueNoise2D(u * freq, v * freq, seed + i * 31, freq);
    freq *= 2;
    amp *= 0.5;
  }
  return val;
}

export interface PlanetTextureSet {
  map: THREE.CanvasTexture;
  bumpMap?: THREE.CanvasTexture;
  cloudsMap?: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

const textureCache = new Map<string, PlanetTextureSet>();

export function getPlanetTextures(
  style: TextureStyle,
  baseHex: string,
  size = 512,
): PlanetTextureSet {
  const key = `${style}_${baseHex}_${size}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const w = size;
  const h = Math.max(128, Math.floor(size / 2));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const data = img.data;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bumpCtx = bumpCanvas.getContext('2d')!;
  const bumpImg = bumpCtx.createImageData(w, h);
  const bData = bumpImg.data;

  let emissiveCanvas: HTMLCanvasElement | undefined;
  let eData: Uint8ClampedArray | undefined;
  let eImg: ImageData | undefined;
  let eCtx: CanvasRenderingContext2D | undefined;
  if (style === 'lava') {
    emissiveCanvas = document.createElement('canvas');
    emissiveCanvas.width = w;
    emissiveCanvas.height = h;
    eCtx = emissiveCanvas.getContext('2d')!;
    eImg = eCtx.createImageData(w, h);
    eData = eImg.data;
  }

  const baseColor = new THREE.Color(baseHex);
  const seed = style.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    const lat = (v - 0.5) * 2; // -1 pole to +1 pole
    const absLat = Math.abs(lat);

    for (let x = 0; x < w; x++) {
      const u = x / w;
      const idx = (y * w + x) * 4;
      let r = baseColor.r * 255;
      let g = baseColor.g * 255;
      let b = baseColor.b * 255;
      let bump = 128;

      if (style === 'earth' || style === 'terrestrial') {
        const cont = fbmTileable(u, v, seed, 5, 5);
        const detail = fbmTileable(u, v, seed + 101, 3, 16);
        const iceMask = Math.max(0, Math.min(1, (absLat - 0.78 + (detail - 0.5) * 0.14) * 8));
        if (cont > 0.51) {
          // Land biomes
          const elev = (cont - 0.51) / 0.49;
          if (style === 'earth') {
            r = 56 + elev * 105 + detail * 28;
            g = 112 + elev * 42 + detail * 25;
            b = 62 + elev * 32;
            if (elev > 0.42) {
              // Arid highlands/mountains
              r = 148 + elev * 42;
              g = 136 + elev * 36;
              b = 118 + elev * 30;
            }
          } else {
            r = baseColor.r * 165 + elev * 65;
            g = baseColor.g * 190 + elev * 40;
            b = baseColor.b * 120 + elev * 30;
          }
          bump = 138 + elev * 110;
        } else {
          // Deep to shallow ocean
          const shelf = Math.max(0, (cont - 0.36) / 0.15);
          r = 18 + shelf * 28;
          g = 46 + shelf * 58;
          b = 98 + shelf * 75;
          bump = 110;
        }
        // Polar ice caps
        r = r * (1 - iceMask) + 220 * iceMask;
        g = g * (1 - iceMask) + 230 * iceMask;
        b = b * (1 - iceMask) + 240 * iceMask;
      } else if (style === 'jupiter' || style === 'saturn' || style === 'gas_giant') {
        const turb = fbmTileable(u, v, seed, 4, 8);
        const bandCoord = lat * (style === 'jupiter' ? 11.0 : 8.0) + (turb - 0.5) * (style === 'jupiter' ? 1.5 : 0.75);
        const stripe = 0.5 + 0.5 * Math.sin(bandCoord * Math.PI);
        const fine = 0.5 + 0.5 * Math.cos(bandCoord * Math.PI * 2.4 + turb * 2.5);
        if (style === 'jupiter') {
          r = 152 + stripe * 76 + fine * 20;
          g = 112 + stripe * 72 + fine * 14;
          b = 82 + stripe * 62 + fine * 12;
          // Great Red Spot approximation
          const dx = Math.min(Math.abs(u - 0.62), 1 - Math.abs(u - 0.62)) * 8.5;
          const dy = (v - 0.63) * 16.0;
          const spot = Math.exp(-(dx * dx + dy * dy));
          r = r * (1 - spot * 0.65) + 196 * spot * 0.65;
          g = g * (1 - spot * 0.65) + 88 * spot * 0.65;
          b = b * (1 - spot * 0.65) + 64 * spot * 0.65;
        } else if (style === 'saturn') {
          r = 186 + stripe * 44 + fine * 12;
          g = 166 + stripe * 42 + fine * 10;
          b = 122 + stripe * 38 + fine * 10;
        } else {
          r = baseColor.r * 195 + stripe * 55;
          g = baseColor.g * 195 + stripe * 48;
          b = baseColor.b * 195 + stripe * 42;
        }
        bump = 126 + stripe * 12;
      } else if (style === 'uranus' || style === 'neptune' || style === 'ice_world') {
        const haze = fbmTileable(u, v, seed, 4, 6);
        const band = 0.5 + 0.5 * Math.sin(lat * 9.0 + haze * 1.4);
        if (style === 'neptune') {
          r = 48 + band * 26 + haze * 18;
          g = 86 + band * 44 + haze * 28;
          b = 178 + band * 52 + haze * 24;
          // Faint bright methane streaks
          const streak = Math.max(0, fbmTileable(u * 1.5, v * 3.0, seed + 55, 3, 6) - 0.68) * 3.0;
          r += streak * 110;
          g += streak * 120;
          b += streak * 135;
        } else if (style === 'uranus') {
          r = 128 + band * 26;
          g = 192 + band * 28;
          b = 204 + band * 22;
        } else {
          // Cryo fractured ice world
          const ridge = Math.abs(fbmTileable(u, v, seed, 5, 8) - 0.5);
          r = 148 + (1 - ridge * 2) * 68;
          g = 186 + (1 - ridge * 2) * 52;
          b = 214 + (1 - ridge * 2) * 38;
          bump = 100 + ridge * 200;
        }
      } else if (style === 'mars') {
        const n = fbmTileable(u, v, seed, 5, 6);
        const darkBasalt = fbmTileable(u, v, seed + 77, 4, 10);
        const ice = Math.max(0, (absLat - 0.88) * 14);
        r = 142 + n * 78 - darkBasalt * 42;
        g = 76 + n * 52 - darkBasalt * 28;
        b = 52 + n * 34 - darkBasalt * 18;
        r = r * (1 - ice) + 225 * ice;
        g = g * (1 - ice) + 220 * ice;
        b = b * (1 - ice) + 216 * ice;
        bump = 90 + n * 155;
      } else if (style === 'venus' || style === 'titan') {
        const swirl = fbmTileable(u, v, seed, 5, 5);
        const streak = 0.5 + 0.5 * Math.sin(lat * 10 + swirl * 4.5);
        if (style === 'venus') {
          r = 198 + streak * 36;
          g = 166 + streak * 34;
          b = 110 + streak * 28;
        } else {
          r = 182 + streak * 36;
          g = 136 + streak * 32;
          b = 76 + streak * 24;
        }
        bump = 120 + streak * 20;
      } else if (style === 'lava') {
        const crust = fbmTileable(u, v, seed, 5, 6);
        const crack = 1 - Math.abs(crust - 0.5) * 2.0;
        const lava = Math.max(0, Math.min(1, (crack - 0.8) * 6.5));
        r = 46 + lava * 209;
        g = 36 + lava * 105;
        b = 34 + lava * 20;
        bump = 155 - lava * 110;
        if (eData) {
          eData[idx] = Math.round(lava * 255);
          eData[idx + 1] = Math.round(lava * 110);
          eData[idx + 2] = Math.round(lava * 25);
          eData[idx + 3] = 255;
        }
      } else if (style === 'io') {
        const sulfur = fbmTileable(u, v, seed, 5, 8);
        const cald = Math.max(0, sulfur - 0.72) * 3.5;
        r = 198 + sulfur * 42 - cald * 130;
        g = 172 + sulfur * 42 - cald * 120;
        b = 78 + sulfur * 38 - cald * 50;
        bump = 100 + sulfur * 140;
      } else if (style === 'europa' || style === 'pluto' || style === 'ganymede') {
        const terrain = fbmTileable(u, v, seed, 5, 6);
        const lineae = Math.abs(fbmTileable(u, v, seed + 41, 4, 12) - 0.5);
        if (style === 'europa') {
          const crack = Math.max(0, 0.14 - lineae) * 5.0;
          r = 196 - crack * 60 + terrain * 28;
          g = 192 - crack * 82 + terrain * 24;
          b = 182 - crack * 98 + terrain * 24;
        } else if (style === 'pluto') {
          const heart = Math.exp(-(((u - 0.5) * 6) ** 2 + ((v - 0.55) * 7) ** 2));
          r = 132 + terrain * 64 + heart * 62;
          g = 112 + terrain * 52 + heart * 68;
          b = 98 + terrain * 46 + heart * 70;
        } else {
          r = 122 + terrain * 64;
          g = 116 + terrain * 58;
          b = 106 + terrain * 54;
        }
        bump = 95 + terrain * 135;
      } else {
        // Cratered rocky body: mercury, moon, ceres, asteroid, comet
        const n = fbmTileable(u, v, seed, 5, 6);
        const shade = 0.72 + n * 0.54;
        r = baseColor.r * 255 * shade;
        g = baseColor.g * 255 * shade;
        b = baseColor.b * 255 * shade;
        bump = 85 + n * 135;
      }

      data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      data[idx + 3] = 255;

      const bVal = Math.max(0, Math.min(255, Math.round(bump)));
      bData[idx] = bVal;
      bData[idx + 1] = bVal;
      bData[idx + 2] = bVal;
      bData[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  // Stamp realistic crisp craters on rocky worlds & moons
  if (
    style === 'moon' ||
    style === 'mercury' ||
    style === 'ceres' ||
    style === 'asteroid' ||
    style === 'mars' ||
    style === 'ganymede'
  ) {
    const rng = seededRandom(seed + 991);
    const craterCount = style === 'mars' ? 24 : 58;
    for (let i = 0; i < craterCount; i++) {
      const cx = rng() * w;
      const cy = rng() * h;
      const rad = (0.01 + rng() * 0.045) * h;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fill();
      ctx.lineWidth = Math.max(1, rad * 0.14);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.stroke();

      bumpCtx.beginPath();
      bumpCtx.arc(cx, cy, rad, 0, Math.PI * 2);
      bumpCtx.fillStyle = 'rgba(40,40,40,0.5)';
      bumpCtx.fill();
      bumpCtx.strokeStyle = 'rgba(220,220,220,0.45)';
      bumpCtx.stroke();
    }
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;

  let emissiveMap: THREE.CanvasTexture | undefined;
  if (emissiveCanvas && eCtx && eImg) {
    eCtx.putImageData(eImg, 0, 0);
    emissiveMap = new THREE.CanvasTexture(emissiveCanvas);
    emissiveMap.colorSpace = THREE.SRGBColorSpace;
  }

  let cloudsMap: THREE.CanvasTexture | undefined;
  if (style === 'earth' || style === 'terrestrial') {
    const cc = document.createElement('canvas');
    cc.width = w;
    cc.height = h;
    const cctx = cc.getContext('2d')!;
    const cImg = cctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const c = fbmTileable(x / w, y / h, seed + 444, 4, 6);
        const alpha = Math.max(0, Math.min(255, Math.round((c - 0.52) * 520)));
        cImg.data[idx] = 240;
        cImg.data[idx + 1] = 246;
        cImg.data[idx + 2] = 255;
        cImg.data[idx + 3] = alpha;
      }
    }
    cctx.putImageData(cImg, 0, 0);
    cloudsMap = new THREE.CanvasTexture(cc);
    cloudsMap.wrapS = THREE.RepeatWrapping;
  }

  const set: PlanetTextureSet = { map, bumpMap, cloudsMap, emissiveMap };
  textureCache.set(key, set);
  return set;
}

const ringTexCache = new Map<string, THREE.CanvasTexture>();

export function getRingTexture(colorHex: string): THREE.CanvasTexture {
  const cached = ringTexCache.get(colorHex);
  if (cached) return cached;

  const w = 512;
  const h = 16;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const col = new THREE.Color(colorHex);

  for (let x = 0; x < w; x++) {
    const t = x / w;
    // Cassini division & subtle multi-band opacity profile
    const edgeFade = Math.sin(Math.min(1, t * 7) * Math.PI * 0.5) * Math.pow(1 - t, 0.45);
    const cassini = Math.abs(t - 0.62) < 0.045 ? 0.12 : 1.0;
    const encke = Math.abs(t - 0.87) < 0.012 ? 0.18 : 1.0;
    const bands = 0.65 + 0.35 * Math.sin(t * 75) * Math.cos(t * 21);
    const alpha = Math.max(0, Math.min(1, edgeFade * cassini * encke * bands));

    const bright = 0.72 + 0.28 * Math.sin(t * 48);
    ctx.fillStyle = `rgba(${Math.round(col.r * 255 * bright)}, ${Math.round(col.g * 255 * bright)}, ${Math.round(col.b * 255 * bright)}, ${alpha.toFixed(3)})`;
    ctx.fillRect(x, 0, 1, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  ringTexCache.set(colorHex, tex);
  return tex;
}

export function disposeCachedTextures(): void {
  for (const set of textureCache.values()) {
    set.map.dispose();
    set.bumpMap?.dispose();
    set.cloudsMap?.dispose();
    set.emissiveMap?.dispose();
  }
  textureCache.clear();
  for (const t of ringTexCache.values()) t.dispose();
  ringTexCache.clear();
}
