import { parentPort } from "node:worker_threads";
import { FiltersEngine } from "@ghostery/adblocker";

const FETCH_TIMEOUT = 15_000;

const fetchWithTimeout: typeof fetch = async (input, init) => {
  const response = await fetch(input, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT) });

  if (!response.ok) throw new Error(`filter download returned HTTP ${response.status}`);

  return response;
};

if (parentPort) {
  const engine = await FiltersEngine.fromPrebuiltAdsAndTracking(fetchWithTimeout);
  const bytes = new Uint8Array(engine.serialize());

  parentPort.postMessage(bytes, [bytes.buffer]);
}
