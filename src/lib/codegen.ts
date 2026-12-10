/** Generated project layout: one bot.py or a small package of modules. */
import type { Flow, Platform } from "./flow";
import { generateDiscordFiles } from "./codegen/discord";
import { generateTelegramFiles } from "./codegen/telegram";
import type { CodeStyle, GeneratedFiles } from "./codegen/shared";

export type { CodeStyle, GeneratedFiles } from "./codegen/shared";

/** Webhook delivery details supplied by the hosting manager. */
export type WebhookCodegenOptions = {
  /** Loopback port the generated bot's aiohttp server listens on. */
  port: number;
  /** Shared secret Telegram sends back in the path. */
  secret: string;
  /** Local path the bot accepts updates on. */
  path: string;
  /** Public HTTPS URL registered with Telegram. */
  url: string;
};

export function generateBotFiles(
  botName: string,
  flow: Flow,
  style: CodeStyle,
  platform: Platform = "telegram",
  opts: {
    secretValues?: Record<string, string>;
    webhook?: WebhookCodegenOptions;
    /** Uploaded-media paths by asset id (`media/<id><ext>`), resolved by the caller. */
    mediaPaths?: Map<string, string>;
  } = {},
): GeneratedFiles {
  if (platform === "discord") {
    return generateDiscordFiles(botName, flow, style, opts);
  }
  return generateTelegramFiles(botName, flow, style, opts);
}
