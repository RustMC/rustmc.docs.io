/*
 * Helpers that most parts of the world need.
 *
 * Why random numbers from a seed: petals, clouds and animals are in the same
 * places on every visit, so a picture of the page can be compared with the last.
 *
 * Why files are asked for again: just after the site was published, its host
 * refused about one file in fifty with 503, and gave it on the next request.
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

/** How often a refused file is asked for, and the ms between two requests. */
const TRIES = 3, PAUSE = 500;

/** Fetches a file of this site. Fails only when the host refuses it every time, or does not have it. */
export async function fetchFile(url: string, options: RequestInit = {}) {
  for (let left = TRIES - 1; ; left--) {
    const answer = await fetch(url, options).catch((error) => {
      if (!left || options.signal?.aborted) throw error;
    });
    if (answer?.ok) return answer;
    if (!left || (answer && answer.status < 500)) throw new Error(`${url}: ${answer?.status}`);
    await new Promise((done) => setTimeout(done, PAUSE));
  }
}
