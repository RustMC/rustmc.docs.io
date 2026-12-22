/*
 * Two helpers that most parts of the world need.
 *
 * Why random numbers from a seed: petals, clouds and animals are in the same
 * places on every visit, so a picture of the page can be compared with the last.
 */
import table from "./blocks.json";

/** Numbers from 0 to 1, always in the same order for one seed (Park and Miller's generator). */
export function randomFrom(seed: number) {
  const factor = 16807, modulus = 2147483647; // 7^5 and 2^31 - 1
  return () => (seed = (seed * factor) % modulus) / modulus;
}

/** The number a block has in the world of this page. A wrong name stops the page's build of the world at once. */
export function blockId(name: string) {
  const id = table.blocks.findIndex((b) => b.name === name);
  if (id < 0) throw new Error(`no block is called ${name}`);
  return id;
}
