import type { HandlerDetails } from "electron";
import type { ChildRequest, Surface } from "../../shared/schema/surface";

type Open = Pick<HandlerDetails, "url" | "frameName" | "features" | "postBody">;

/** Each permission is for a single window.open from this generation of chrome. */
export class ChildRequests {
  #pending = new Map<string, ChildRequest>();
  #next = 0;

  issue(surface: Surface, url: string): ChildRequest {
    const id = ++this.#next;
    const frameName = `kvist-${surface}-${id}`;
    const request = { surface, id, url, frameName };

    this.#pending.set(frameName, request);

    return request;
  }

  cancel(request: ChildRequest): void {
    this.#pending.delete(request.frameName);
  }

  take(details: Open): ChildRequest | undefined {
    const request = this.#pending.get(details.frameName);

    if (!request || details.url !== request.url || details.features || details.postBody) return;
    this.cancel(request);

    return request;
  }
}
