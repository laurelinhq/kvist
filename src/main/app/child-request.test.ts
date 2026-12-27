import { expect, test } from "vite-plus/test";
import { ChildRequests } from "./child-request";

test.each(["file:///app/", "http://localhost:5173/"])(
  "only the requested child of %s is admitted once",
  (root) => {
    const requests = new ChildRequests();
    const url = root + "palette.html?kvist-agent=1";
    const request = requests.issue("palette", url);
    const open = { url, frameName: request.frameName, features: "" };

    for (const wrong of [
      url + "#x",
      root + "palette.html",
      "https://example.org/palette.html",
      root + "setup.html",
    ]) {
      expect(requests.take({ ...open, url: wrong })).toBeUndefined();
    }

    expect(requests.take({ ...open, features: "popup" })).toBeUndefined();
    expect(requests.take({ ...open, frameName: "setup" })).toBeUndefined();
    expect(requests.take(open)).toEqual(request);
    expect(requests.take(open)).toBeUndefined();
    const next = requests.issue("palette", url);

    requests.cancel(next);
    expect(requests.take({ ...open, frameName: next.frameName })).toBeUndefined();
  },
);
