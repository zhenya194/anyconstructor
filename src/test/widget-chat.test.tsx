import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { WidgetChat } from "@/components/widget/WidgetChat";
import { LocaleProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";
import { parseFlow, type Flow, type Platform } from "@/lib/flow";
import { widgetCopy } from "@/lib/i18n/widget-copy";

const telegramFlow: Flow = parseFlow({
  init: [{ id: "i1", type: "admin", admins: [{ userId: "42", permissions: ["stats"] }] }],
  commands: [
    {
      id: "c1",
      trigger: "command",
      name: "start",
      description: "",
      blocks: [
        { id: "b1", type: "message", text: "Welcome" },
        {
          id: "b2",
          type: "buttons",
          text: "Choose",
          buttons: [
            { label: "Site", kind: "url", value: "https://example.com" },
            { label: "Tap", kind: "callback", value: "cb" },
          ],
        },
        { id: "b3", type: "poll", question: "Pick", options: ["Red", "Blue"] },
        {
          id: "b4",
          type: "reply_keyboard",
          text: "Keys",
          rows: [["Yes", "No"]],
          resize: true,
          oneTime: false,
          placeholder: "Tap a key",
        },
      ],
    },
    {
      id: "c2",
      trigger: "message",
      name: "ping",
      description: "",
      blocks: [{ id: "b5", type: "message", text: "pong" }],
    },
    {
      id: "c3",
      trigger: "callback",
      name: "cb",
      description: "",
      blocks: [{ id: "b6", type: "message", text: "Callback done" }],
    },
  ],
});

const discordFlow: Flow = parseFlow({
  commands: [
    {
      id: "c1",
      trigger: "command",
      name: "menu",
      description: "",
      blocks: [
        {
          id: "b1",
          type: "select_menu",
          text: "Pick one",
          options: ["Alpha", "Beta"],
          placeholder: "Choose",
          variable: "choice",
        },
      ],
    },
  ],
});

function renderWidget({
  flow = telegramFlow,
  platform = "telegram",
  name = "Helper",
  locale = "en",
}: {
  flow?: Flow;
  platform?: Platform;
  name?: string;
  locale?: "en" | "ru";
} = {}) {
  return render(
    <LocaleProvider initialLocale={locale}>
      <div className="h-[600px]">
        <WidgetChat botId="b1" name={name} platform={platform} flow={flow} />
      </div>
    </LocaleProvider>,
  );
}

describe("WidgetChat", () => {
  it("shows the localized badge and requires an explicit command to start", async () => {
    renderWidget();

    const badge = screen.getByRole("link", { name: "Made with AnyConstructor" });
    expect(badge).toHaveAttribute("href", "/");
    expect(badge).toHaveAttribute("target", "_top");
    expect(screen.queryByText("Welcome")).not.toBeInTheDocument();
    expect(screen.queryByText(en.simulator.initStart)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "/start" }));
    expect(await screen.findByText("Welcome")).toBeInTheDocument();
    expect(screen.queryByText(en.simulator.initStart)).not.toBeInTheDocument();
    expect(screen.queryByText(/Admins registered/)).not.toBeInTheDocument();
  });

  it("handles inline buttons, polls, reply keyboards, text commands and restart", async () => {
    const { container } = renderWidget();
    fireEvent.click(screen.getByRole("button", { name: "/start" }));

    expect(await screen.findByRole("link", { name: /Site/ })).toHaveAttribute(
      "href",
      "https://example.com/",
    );
    fireEvent.click(screen.getByRole("button", { name: "Tap" }));
    expect(await screen.findByText("Callback done")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Red" }));
    expect(screen.getByRole("button", { name: "Red" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    await waitFor(() => expect(screen.getAllByText("Yes")).toHaveLength(2));

    const input = screen.getByPlaceholderText("Type a message…");
    fireEvent.change(input, { target: { value: "ping" } });
    fireEvent.submit(container.querySelector("form")!);
    expect(await screen.findByText("pong")).toBeInTheDocument();

    // An empty submit does nothing (covers the guarded submit path).
    fireEvent.submit(container.querySelector("form")!);

    fireEvent.click(screen.getByRole("button", { name: "Restart chat" }));
    await waitFor(() => expect(screen.queryByText("pong")).not.toBeInTheDocument());
  });

  it("lets a Discord user pick a select-menu option", async () => {
    renderWidget({ flow: discordFlow, platform: "discord" });
    fireEvent.click(screen.getByRole("button", { name: "/menu" }));

    const select = await screen.findByRole("combobox", { name: "Choose" });
    fireEvent.change(select, { target: { value: "1" } });
    expect(select).toHaveValue("1");
  });

  it("shows an empty state when the flow has no commands", () => {
    renderWidget({
      flow: parseFlow({ commands: [] }),
      name: "",
    });
    expect(screen.getByText(en.editor.noCommands)).toBeInTheDocument();
    expect(screen.getByText("?")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^\// })).not.toBeInTheDocument();
  });

  it("uses the widget locale for the badge and input placeholder", () => {
    renderWidget({ locale: "ru", flow: parseFlow({ commands: [] }) });
    expect(screen.getByRole("link", { name: widgetCopy("ru").badge })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(widgetCopy("ru").placeholder)).toBeInTheDocument();
  });

  it("loads uploaded media through the public widget endpoint", async () => {
    const mediaFlow = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "photo",
          description: "",
          blocks: [
            {
              id: "m1",
              type: "message",
              text: "Photo",
              media: {
                kind: "photo",
                source: "file",
                url: "",
                fileId: "",
                file: "asset1",
                name: "cat.png",
              },
            },
          ],
        },
      ],
    });
    const { container } = renderWidget({ flow: mediaFlow });
    fireEvent.click(screen.getByRole("button", { name: "/photo" }));

    await waitFor(() =>
      expect(container.querySelector("img")?.getAttribute("src")).toBe(
        "/api/bots/b1/media/asset1?widget=1",
      ),
    );
    expect(screen.getByText("Photo")).toBeInTheDocument();
  });
});
