/** One discovery: a world with its own units, baked textures and shots. */
import { drawFullscreen, Program } from '../engine/gl.js';
import { bakeSky } from '../engine/bake.js';

export class Scene {
  constructor(engine, seed = 0) {
    this.e = engine;
    this.seed = seed;
    this.owned = [];
  }

  own(t) {
    this.owned.push(t);
    return t;
  }

  /** True once every shader this world declared up front has compiled. */
  ready() {
    return Object.values(this).every((v) => !(v instanceof Program) || v.isReady());
  }

  /** Generator that fills textures; each yield is a safe place to pause. */
  *bake() {}

  uniforms() {
    return {};
  }

  render(f) {
    f.target.bind(f.iw, f.ih);
    this.main.use({ ...f.uniforms, ...this.uniforms(f) });
    drawFullscreen(this.e.gl);
  }

  *sky(options) {
    const size = 1536;
    return this.own(yield* bakeSky(this.e, { size, ...options }));
  }

  dispose() {
    for (const t of this.owned) this.e.gl.deleteTexture(t.tex);
    this.owned = [];
  }
}
