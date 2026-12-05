/**
 * Picks the Node request function for a URL protocol.
 *
 * The selection lives in its own module because `secrets.ts` imports it
 * dynamically: a literal `import(\"node:https\")` in the test runner bypasses
 * module mocks, while a project module can be swapped out.
 */
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

export function requestForProtocol(protocol: string): typeof httpRequest {
  return protocol === "https:" ? httpsRequest : httpRequest;
}
