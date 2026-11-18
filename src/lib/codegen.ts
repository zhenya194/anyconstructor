/** Generated project layout: one bot.py or a small package of modules. */
import type { Flow, Platform } from "./flow";
import { generateDiscordFiles } from "./codegen/discord";
import { generateTelegramFiles } from "./codegen/telegram";
import type { CodeStyle, GeneratedFiles } from "./codegen/shared";

export type { CodeStyle, GeneratedFiles } from "./codegen/shared";

export function generateBotFiles(
  botName: string,
  flow: Flow,
  style: CodeStyle,
  platform: Platform = "telegram",
  opts: { secretValues?: Record<string, string> } = {},
): GeneratedFiles {
  if (platform === "discord") {
    return generateDiscordFiles(botName, flow, style, opts);
  }
  return generateTelegramFiles(botName, flow, style, opts);
}
