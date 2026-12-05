import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { describe, expect, it } from "vitest";

import { requestForProtocol } from "@/lib/http-request.server";

describe("requestForProtocol", () => {
  it("selects the request function that matches the URL protocol", () => {
    expect(requestForProtocol("https:")).toBe(httpsRequest);
    expect(requestForProtocol("http:")).toBe(httpRequest);
  });
});
