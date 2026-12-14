import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Calendar } from "@/components/ui/calendar";

describe("calendar", () => {
  it("renders a month and selects a day", () => {
    const onSelect = vi.fn();
    render(
      <Calendar
        mode="single"
        selected={new Date(2024, 0, 15)}
        onSelect={onSelect}
        defaultMonth={new Date(2024, 0, 1)}
      />,
    );

    expect(screen.getByText("January 2024")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /January 20th, 2024/ }));
    expect(onSelect).toHaveBeenCalled();
  });

  it("navigates between months with the chevrons", () => {
    render(<Calendar mode="single" defaultMonth={new Date(2024, 0, 1)} buttonVariant="outline" />);

    fireEvent.click(screen.getByRole("button", { name: "Go to the Next Month" }));
    expect(screen.getByText("February 2024")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Go to the Previous Month" }));
    expect(screen.getByText("January 2024")).toBeInTheDocument();
  });

  it("renders a dropdown caption with the default and a custom formatter", () => {
    const { container, rerender } = render(
      <Calendar
        mode="single"
        captionLayout="dropdown"
        defaultMonth={new Date(2024, 4, 1)}
        startMonth={new Date(2024, 0, 1)}
        endMonth={new Date(2024, 11, 31)}
      />,
    );

    expect(screen.getByText("May 2024")).toBeInTheDocument();
    expect(container.querySelectorAll("select").length).toBeGreaterThan(0);

    rerender(
      <Calendar
        mode="single"
        captionLayout="dropdown"
        defaultMonth={new Date(2024, 4, 1)}
        startMonth={new Date(2024, 0, 1)}
        endMonth={new Date(2024, 11, 31)}
        formatters={{ formatMonthDropdown: (date) => `M${date.getMonth()}` }}
      />,
    );
    expect(screen.getAllByText("M4").length).toBeGreaterThan(0);
  });

  it("renders a range selection with a middle day", () => {
    render(
      <Calendar
        mode="range"
        selected={{ from: new Date(2024, 0, 10), to: new Date(2024, 0, 14) }}
        defaultMonth={new Date(2024, 0, 1)}
      />,
    );

    expect(screen.getByRole("button", { name: /January 12th, 2024/ })).toHaveAttribute(
      "data-range-middle",
      "true",
    );
  });

  it("renders outside days, week numbers, custom class names and disabled days", () => {
    const { container } = render(
      <Calendar
        mode="single"
        showOutsideDays={false}
        showWeekNumber
        defaultMonth={new Date(2024, 0, 1)}
        classNames={{ root: "custom-root", week_number: "custom-week-number" }}
        disabled={new Date(2024, 0, 5)}
      />,
    );

    expect(container.querySelector(".custom-root")).not.toBeNull();
    expect(container.querySelector(".custom-week-number")).not.toBeNull();
    expect(screen.getByRole("button", { name: /January 5th, 2024/ })).toBeDisabled();
  });
});
