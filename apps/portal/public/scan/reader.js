import { createOCREngine } from "./engine/lib.js";

// One short-lived worker per page of notes. Only the model and WASM are fetched.
self.onmessage = async ({ data }) => {
  let engine;
  try {
    const model = fetch("./engine/eng.traineddata").then((r) => {
      if (!r.ok) throw new Error("Language model unavailable");
      return r.arrayBuffer();
    });
    const [reader, bytes] = await Promise.all([createOCREngine(), model]);
    engine = reader;
    engine.loadModel(bytes);
    engine.loadImage(data);
    self.postMessage({ text: engine.getText() });
  } catch {
    self.postMessage({ error: true });
  } finally {
    engine?.destroy();
  }
};
