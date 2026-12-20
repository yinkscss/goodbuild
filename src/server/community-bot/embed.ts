/**
 * Sentence embeddings on our own server (D247): a small multilingual model run on the CPU by transformers.js,
 * so there is no new API key and nothing about users leaves the server for this step. The model (about 120 MB)
 * downloads once into KB_MODEL_CACHE (a volume in production).
 */
export const EMBED_MODEL = "Xenova/multilingual-e5-small";
export const EMBED_DIM = 384;

export type Embedder = {
  query: (text: string) => Promise<number[]>;
  passages: (texts: string[]) => Promise<number[][]>;
};

type Extractor = (input: string[], options: { pooling: "mean"; normalize: boolean }) => Promise<{ tolist: () => number[][] }>;

let extractor: Promise<Extractor> | null = null;

async function load(): Promise<Extractor> {
  const t = await import("@huggingface/transformers");
  if (process.env.KB_MODEL_CACHE) t.env.cacheDir = process.env.KB_MODEL_CACHE;
  return (await t.pipeline("feature-extraction", process.env.KB_EMBED_MODEL || EMBED_MODEL, { dtype: "q8" })) as unknown as Extractor;
}

/** e5 models expect "query: " and "passage: " in front of the text. */
export function localEmbedder(): Embedder {
  const run = async (texts: string[]) => {
    extractor ??= load();
    const out = await (await extractor)(texts, { pooling: "mean", normalize: true });
    return out.tolist();
  };
  return {
    query: async (text) => (await run([`query: ${text}`]))[0],
    passages: async (texts) => {
      const all: number[][] = [];
      for (let i = 0; i < texts.length; i += 16) all.push(...(await run(texts.slice(i, i + 16).map((t) => `passage: ${t}`))));
      return all;
    },
  };
}
