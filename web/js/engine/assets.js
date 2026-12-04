/**
 * Real NASA / ESA data used inside the scenes (Version 3 onward). Files are
 * fetched and decoded off the main thread; a world only starts building once
 * everything it asked for has arrived. Sources: assets/CREDITS.md.
 */
import { texture } from './gl.js';

const STRIP = 512;
const STRIP_ABOVE = 9e6;

/** A dropped connection should not end the tour: try a few times before giving up. */
async function persist(url, tries = 4) {
  for (let n = 1; ; n++) {
    try {
      return await fetch(url);
    } catch (error) {
      if (n >= tries) throw error;
      await new Promise((r) => setTimeout(r, 250 * n));
    }
  }
}

export class Assets {
  constructor(engine, base = 'assets/') {
    this.e = engine;
    this.base = base;
    this.entries = new Map();
    this.permanent = new Map();
    this.failed = null;
  }

  request(name) {
    if (this.permanent.has(name)) return null;
    let entry = this.entries.get(name);
    if (!entry) {
      entry = { value: null };
      this.entries.set(name, entry);
      entry.promise = persist(this.base + name)
        .then(async (r) => {
          if (!r.ok) throw new Error(`${name}: ${r.status}`);
          if (name.endsWith('.bin')) return r.arrayBuffer();
          const raw = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
          const whole = await createImageBitmap(await r.blob(), raw);
          if (whole.width * whole.height <= STRIP_ABOVE) return whole;
          const strips = [];
          for (let y = 0; y < whole.height; y += STRIP) strips.push(await createImageBitmap(whole, 0, y, whole.width, Math.min(STRIP, whole.height - y), raw));
          const sliced = { width: whole.width, height: whole.height, strips };
          whole.close();
          return sliced;
        })
        .then((v) => (entry.value = v))
        .catch((e) => (this.failed = e));
    }
    return entry;
  }

  /** True once every named file is ready to use; starts fetching those that are not. */
  ready(names = []) {
    if (this.failed) throw this.failed;
    let all = true;
    for (const name of names) {
      const entry = this.request(name);
      if (entry && !entry.value) all = false;
    }
    return all;
  }

  take(name) {
    const entry = this.entries.get(name);
    if (!entry?.value) throw new Error(`${name} was not loaded before use`);
    this.entries.delete(name);
    return entry.value;
  }

  /** Upload a picture as a texture. Colour pictures are sampled as linear light. */
  texture(name, options) {
    const steps = this.upload(name, options);
    for (;;) {
      const step = steps.next();
      if (step.done) return step.value;
    }
  }

  /** The same, as a generator that pauses between the strips of a large picture. */
  *upload(name, { srgb = true, mips = true, wrap = 'clamp' } = {}) {
    const { gl } = this.e;
    const picture = this.take(name);
    const w = picture.width;
    const h = picture.height;
    const t = texture(gl, '2d', { w, h, format: srgb ? 'srgb8a8' : 'rgba8', mips, wrap });
    const strips = picture.strips ?? [picture];
    let y = 0;
    for (const strip of strips) {
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, gl.RGBA, gl.UNSIGNED_BYTE, strip);
      y += strip.height;
      strip.close();
      if (strips.length > 1) yield;
    }
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    return t;
  }

  /** A texture that stays for the whole session. */
  keep(name, options) {
    let t = this.permanent.get(name);
    if (!t) {
      t = this.texture(name, options);
      this.permanent.set(name, t);
    }
    return t;
  }

  /** Raw bytes, kept for the session. */
  bytes(name) {
    let b = this.permanent.get(name);
    if (!b) {
      b = this.take(name);
      this.permanent.set(name, b);
    }
    return b;
  }

  /** The pixels of a small picture, for use on the processor. */
  pixels(name) {
    let p = this.permanent.get(name);
    if (!p) {
      const bitmap = this.take(name);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      p = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      this.permanent.set(name, p);
      bitmap.close();
    }
    return p;
  }
}
