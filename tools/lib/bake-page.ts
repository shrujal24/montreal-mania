/** Runs in the page before everything else while a build is baked (bake.ts). */
import { pack } from '../../src/shared/crate.ts';

(globalThis as { __bake?: (name: string, value: unknown) => void }).__bake = (name, value) => { try { void fetch(`/${name}`, { method: 'POST', body: pack(value) }).catch((e) => console.error(`bake: ${name}: ${e}`)); } catch (e) { console.error(`bake: ${name}: ${e}`); } };
