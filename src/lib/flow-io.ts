/**
 * Flow file (JSON) serialization for export/import and template storage.
 * Files carry a small envelope with the bot name/platform so an imported flow
 * can be shown in the right context, but plain `Flow` JSON is accepted too.
 */
import {
  parseFlow,
  DEFAULT_NEW_BLOCK_LABELS,
  type Flow,
  type NewBlockLabels,
  type Platform,
} from "./flow";

export const FLOW_FILE_FORMAT = "anyconstructor.flow";
export const FLOW_FILE_VERSION = 1;
export const FLOW_FILE_EXTENSION = ".anyconstructor.json";

export type FlowFile = {
  format: typeof FLOW_FILE_FORMAT;
  version: number;
  name: string;
  platform: Platform;
  flow: Flow;
};

export type FlowFileMeta = {
  name?: string;
  platform?: Platform;
};

function botSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "bot";
}

/** File name offered by the browser when the flow is exported. */
export function flowFileName(name: string): string {
  return `${botSlug(name)}${FLOW_FILE_EXTENSION}`;
}

/** Pretty JSON envelope with the whole flow, including card positions. */
export function serializeFlowFile(flow: Flow, meta: FlowFileMeta = {}): string {
  const file: FlowFile = {
    format: FLOW_FILE_FORMAT,
    version: FLOW_FILE_VERSION,
    name: meta.name?.trim() || "bot",
    platform: meta.platform ?? "telegram",
    flow,
  };
  return JSON.stringify(file, null, 2);
}

export type FlowImportError = "empty" | "invalidJson" | "notFlow" | "noContent";

export type FlowImportResult =
  | {
      ok: true;
      /** Name from the file envelope, when it has one. */
      name: string | null;
      /** Platform from the file envelope, when it has one. */
      platform: Platform | null;
      flow: Flow;
    }
  | { ok: false; error: FlowImportError };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Reads an exported flow file (or a bare `Flow` object) and normalizes it.
 * Never throws: invalid input comes back as an error code for the UI to translate.
 * `labels` localizes the placeholder content of repaired blocks (editor passes its locale).
 */
export function parseFlowFile(
  text: string,
  labels: NewBlockLabels = DEFAULT_NEW_BLOCK_LABELS,
): FlowImportResult {
  if (text.trim() === "") return { ok: false, error: "empty" };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "invalidJson" };
  }
  if (!isRecord(raw)) return { ok: false, error: "notFlow" };

  // Envelope (`{ flow: {...} }`) or a bare flow (`{ commands: [...] }`).
  const bareFlow = Array.isArray(raw["commands"]) || Array.isArray(raw["init"]);
  const flowRaw = bareFlow ? raw : raw["flow"];
  if (!isRecord(flowRaw)) return { ok: false, error: "notFlow" };
  if (!Array.isArray(flowRaw["commands"]) && !Array.isArray(flowRaw["init"])) {
    return { ok: false, error: "notFlow" };
  }

  const flow = parseFlow(flowRaw, labels);
  if (flow.commands.length === 0 && flow.init.length === 0) {
    return { ok: false, error: "noContent" };
  }

  const name = typeof raw["name"] === "string" ? raw["name"].trim().slice(0, 100) : "";
  const platform = raw["platform"];
  return {
    ok: true,
    name: !bareFlow && name.length > 0 ? name : null,
    platform: !bareFlow && (platform === "telegram" || platform === "discord") ? platform : null,
    flow,
  };
}
