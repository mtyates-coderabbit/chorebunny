import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AchievementCatalog } from "@/components/AchievementCatalog";

const DEFINITIONS = [
  { name: "First Chore", description: "Complete your first chore." },
  { name: "First Full Routine", description: "Complete every chore in a routine." },
  { name: "7-Day Streak", description: "Complete all your chores for seven days in a row." },
  { name: "30-Day Streak", description: "Complete all your chores for thirty days in a row." },
  { name: "Perfect Week", description: "Complete both routines for seven days in a row." },
  { name: "100 Carrots Earned", description: "Earn one hundred carrots." },
];

describe("AchievementCatalog", () => {
  it("renders the name and description for all six achievement definitions", () => {
    render(<AchievementCatalog />);

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(DEFINITIONS.length);

    for (const definition of DEFINITIONS) {
      expect(screen.getByText(definition.name)).toBeInTheDocument();
      expect(screen.getByText(definition.description)).toBeInTheDocument();
    }
  });
});
