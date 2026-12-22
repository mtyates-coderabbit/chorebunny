import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RewardManager } from "@/components/RewardManager";
import type { Reward, RewardImportResult } from "@/lib/types";
import { deferred } from "./deferred";

vi.mock("@/lib/api", () => ({
  fetchRewards: vi.fn(),
  createReward: vi.fn(),
  updateReward: vi.fn(),
  deleteReward: vi.fn(),
  importReward: vi.fn(),
}));

import * as api from "@/lib/api";

const reward: Reward = { id: 1, name: "Ice cream", carrot_cost: 50, is_active: true, image_url: null, created_at: "" };

async function renderManager() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><RewardManager /></QueryClientProvider>);
  await screen.findByText("Ice cream");
  await userEvent.type(screen.getByPlaceholderText("Reward name"), "Screen time");
  await userEvent.type(screen.getByPlaceholderText("Carrot cost"), "20");
  return client;
}

async function failCreate() {
  vi.mocked(api.createReward).mockRejectedValue(new Error("Save failed"));
  await userEvent.click(screen.getByRole("button", { name: "Add reward" }));
  await screen.findByRole("alert");
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.fetchRewards).mockResolvedValue([reward]);
  vi.mocked(api.createReward).mockResolvedValue(reward);
  vi.mocked(api.updateReward).mockResolvedValue(reward);
  vi.mocked(api.deleteReward).mockResolvedValue(undefined);
});

describe("RewardManager create form", () => {
  it("labels the name and cost inputs so they have an accessible name", async () => {
    await renderManager();
    expect(screen.getByLabelText("New reward name")).toBe(screen.getByPlaceholderText("Reward name"));
    expect(screen.getByLabelText("New reward carrot cost")).toBe(screen.getByPlaceholderText("Carrot cost"));
  });

  it("shows field-specific detail for a 422 validation error", async () => {
    await renderManager();
    vi.mocked(api.createReward).mockRejectedValue(
      new Error('API 422: {"detail":[{"msg":"Input should be greater than or equal to 1"}]}')
    );
    await userEvent.click(screen.getByRole("button", { name: "Add reward" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't save: Input should be greater than or equal to 1."
    );
  });

  it("shows a distinct message for a network/unreachable-server failure", async () => {
    await renderManager();
    vi.mocked(api.createReward).mockRejectedValue(new Error("Failed to fetch"));
    await userEvent.click(screen.getByRole("button", { name: "Add reward" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't reach the server. Check your connection and try again."
    );
  });
});

describe("RewardManager reward list", () => {
  it("shows an image for a reward that has one, and none for a reward that doesn't", async () => {
    vi.mocked(api.fetchRewards).mockResolvedValue([
      reward,
      { ...reward, id: 2, name: "Lego Set", image_url: "https://images.example.com/lego.jpg" },
    ]);
    const { container } = render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RewardManager /></QueryClientProvider>);
    await screen.findByText("Lego Set");
    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(1);
    expect(images[0]).toHaveAttribute("src", "https://images.example.com/lego.jpg");
  });
});

describe("RewardManager errors", () => {
  it.each(["Deactivate", "Delete"])("shows both failures when a pending create fails before %s", async (action) => {
    await renderManager();
    const createResult = deferred<Reward>();
    const updateResult = deferred<Reward>();
    const deleteResult = deferred<void>();
    vi.mocked(api.createReward).mockReturnValue(createResult.promise);
    vi.mocked(api.updateReward).mockReturnValue(updateResult.promise);
    vi.mocked(api.deleteReward).mockReturnValue(deleteResult.promise);

    await userEvent.click(screen.getByRole("button", { name: "Add reward" }));
    await userEvent.click(screen.getByRole("button", { name: action }));
    await act(async () => createResult.reject(new Error("API 500: create failed")));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't save that change (server error 500). Try again in a moment."
    );

    await act(async () => {
      (action === "Delete" ? deleteResult : updateResult).reject(new Error("API 404: missing"));
    });
    await waitFor(() => {
      const alerts = screen.getAllByRole("alert");
      expect(alerts).toHaveLength(2);
      expect(alerts[0]).toHaveTextContent("Create: Couldn't save that change (server error 500).");
      expect(alerts[1]).toHaveTextContent(
        `${action === "Delete" ? "Delete" : "Update"}: That reward no longer exists.`
      );
    });
  });

  it.each([
    { form: "create", field: "Reward name" },
    { form: "create", field: "Carrot cost" },
    { form: "edit", field: "Reward name" },
    { form: "edit", field: "Carrot cost" },
  ])("clears errors when changing the $form $field", async ({ form, field }) => {
    await renderManager();
    if (form === "edit") await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await failCreate();
    const input = form === "edit" ? screen.getByLabelText(field) : screen.getByPlaceholderText(field);
    await userEvent.clear(input);
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it.each(["Edit", "Add reward"])("clears a delete error when starting %s", async (action) => {
    await renderManager();
    vi.mocked(api.deleteReward).mockRejectedValue(new Error("Delete failed"));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByRole("alert");
    await userEvent.click(screen.getByRole("button", { name: action }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    if (action === "Add reward") expect(api.createReward).toHaveBeenCalledWith({ name: "Screen time", carrot_cost: 20, image_url: null });
  });

  it.each([true, false])("clears a create error when toggling active=$0", async (active) => {
    vi.mocked(api.fetchRewards).mockResolvedValue([{ ...reward, is_active: active }]);
    await renderManager();
    await failCreate();
    await userEvent.click(screen.getByRole("button", { name: active ? "Deactivate" : "Activate" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(api.updateReward).toHaveBeenCalledWith(1, { is_active: !active });
  });

  it("clears a create error when saving an edit", async () => {
    await renderManager();
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await failCreate();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(api.updateReward).toHaveBeenCalledWith(1, { name: "Ice cream", carrot_cost: 50 });
  });

  it("clears an update error when deleting another reward", async () => {
    vi.mocked(api.fetchRewards).mockResolvedValue([reward, { ...reward, id: 2, name: "Screen time" }]);
    await renderManager();
    await userEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    vi.mocked(api.updateReward).mockRejectedValue(new Error("Save failed"));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("alert");
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(api.deleteReward).toHaveBeenCalledWith(2);
  });

  it("keeps an in-flight create disabled when a field is edited", async () => {
    await renderManager();
    const result = deferred<Reward>();
    vi.mocked(api.createReward).mockReturnValue(result.promise);
    await userEvent.click(screen.getByRole("button", { name: "Add reward" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add reward" })).toBeDisabled());
    await userEvent.type(screen.getByPlaceholderText("Reward name"), "!");
    expect(screen.getByRole("button", { name: "Add reward" })).toBeDisabled();
    await act(async () => result.resolve(reward));
    await waitFor(() => expect(screen.getByPlaceholderText("Reward name")).toHaveValue(""));
  });
});

const importResult: RewardImportResult = {
  name: "Lego Set",
  price: 19.99,
  image_url: "https://images.example.com/lego.jpg",
  suggested_carrot_cost: 300,
};

describe("RewardManager Amazon import", () => {
  async function renderAndImport(result = importResult) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><RewardManager /></QueryClientProvider>);
    await screen.findByText("Ice cream");
    vi.mocked(api.importReward).mockResolvedValue(result);
    await userEvent.type(screen.getByLabelText("Amazon product link"), "https://www.amazon.com/dp/B000TEST");
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    return client;
  }

  it("disables the Import button until a link is entered", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><RewardManager /></QueryClientProvider>);
    await screen.findByText("Ice cream");
    expect(screen.getByRole("button", { name: "Import" })).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Amazon product link"), "https://www.amazon.com/dp/B000TEST");
    expect(screen.getByRole("button", { name: "Import" })).toBeEnabled();
  });

  it("pre-fills the name and carrot cost from the import without auto-saving", async () => {
    await renderAndImport();
    await waitFor(() => expect(screen.getByPlaceholderText("Reward name")).toHaveValue("Lego Set"));
    expect(screen.getByPlaceholderText("Carrot cost")).toHaveValue(300);
    expect(api.createReward).not.toHaveBeenCalled();
  });

  it.each(["Amazon product link", "New reward name", "New reward carrot cost"])(
    "ignores a pending import after editing %s",
    async (label) => {
      await renderManager();
      const result = deferred<RewardImportResult>();
      vi.mocked(api.importReward).mockReturnValue(result.promise);
      const link = screen.getByLabelText("Amazon product link");
      await userEvent.type(link, "https://www.amazon.com/dp/B000TEST");
      await userEvent.click(screen.getByRole("button", { name: "Import" }));
      await userEvent.type(screen.getByLabelText(label), label === "New reward carrot cost" ? "1" : "x");
      await act(async () => result.resolve(importResult));
      await screen.findByRole("button", { name: "Import" });
      expect(screen.getByLabelText("New reward name")).toHaveValue(label === "New reward name" ? "Screen timex" : "Screen time");
      expect(screen.getByLabelText("New reward carrot cost")).toHaveValue(label === "New reward carrot cost" ? 201 : 20);
      expect(screen.queryByRole("img", { name: "Imported product" })).not.toBeInTheDocument();
    },
  );

  it.each(["import", "save"])("preserves a newer import when %s finishes first", async (first) => {
    const client = await renderManager();
    const save = deferred<Reward>();
    const importRequest = deferred<RewardImportResult>();
    vi.mocked(api.createReward).mockReturnValue(save.promise);
    vi.mocked(api.importReward).mockReturnValue(importRequest.promise);

    const add = screen.getByRole("button", { name: "Add reward" });
    await userEvent.click(add);
    const link = screen.getByLabelText("Amazon product link");
    await userEvent.type(link, "https://www.amazon.com/dp/B000TEST");
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    await screen.findByRole("button", { name: "Importing…" });

    const finishImport = async () => {
      await act(async () => importRequest.resolve(importResult));
      await screen.findByDisplayValue("Lego Set");
    };
    const finishSave = async () => {
      await act(async () => save.resolve(reward));
      await waitFor(() => expect(client.isMutating()).toBe(first === "save" ? 1 : 0));
    };
    if (first === "import") {
      await finishImport();
      await finishSave();
    } else {
      await finishSave();
      expect(add).toBeDisabled();
      await userEvent.click(add);
      if (!(add instanceof HTMLButtonElement) || !add.form) throw new Error("Expected a submit button in the reward form");
      fireEvent.submit(add.form);
      expect(api.createReward).toHaveBeenCalledTimes(1);
      await finishImport();
    }
    await waitFor(() => expect(add).toBeEnabled());
    expect(link).toHaveValue("https://www.amazon.com/dp/B000TEST");
    expect(screen.getByLabelText("New reward name")).toHaveValue("Lego Set");
    expect(screen.getByLabelText("New reward carrot cost")).toHaveValue(300);
    expect(screen.getByRole("img", { name: "Imported product" })).toHaveAttribute("src", importResult.image_url);
  });

  it.each([
    { first: "import", edit: false },
    { first: "save", edit: false },
    { first: "import", edit: true },
    { first: "save", edit: true },
  ])("settles a failed import without keeping saved fields or losing edits ($first first, edit: $edit)", async ({ first, edit }) => {
    const client = await renderAndImport();
    const name = await screen.findByDisplayValue("Lego Set");
    const cost = screen.getByLabelText("New reward carrot cost");
    const link = screen.getByLabelText("Amazon product link");
    const save = deferred<Reward>();
    const importRequest = deferred<RewardImportResult>();
    vi.mocked(api.createReward).mockReturnValue(save.promise);
    vi.mocked(api.importReward).mockReturnValue(importRequest.promise);
    const add = screen.getByRole("button", { name: "Add reward" });
    await userEvent.click(add);
    await userEvent.type(link, "2");
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    await screen.findByRole("button", { name: "Importing…" });

    const failImport = async () => {
      await act(async () => importRequest.reject(new Error("Failed to fetch")));
      expect(await screen.findByRole("alert")).toBeVisible();
    };
    const finishSave = async () => {
      await act(async () => save.resolve(reward));
      await waitFor(() => expect(client.isMutating()).toBe(first === "save" ? 1 : 0));
    };
    if (first === "import") {
      if (edit) await userEvent.type(name, " Deluxe");
      await failImport();
      await finishSave();
    } else {
      await finishSave();
      expect(add).toBeDisabled();
      if (edit) await userEvent.type(name, " Deluxe");
      await failImport();
    }

    await waitFor(() => expect(add).toBeEnabled());
    expect(name).toHaveValue(edit ? "Lego Set Deluxe" : "");
    expect(cost).toHaveValue(edit ? 300 : null);
    expect(link).toHaveValue(edit ? "https://www.amazon.com/dp/B000TEST2" : "");
    if (edit) expect(screen.getByRole("img", { name: "Imported product" })).toBeVisible();
    else expect(screen.queryByRole("img", { name: "Imported product" })).not.toBeInTheDocument();
  });

  it.each([
    { first: "import", outcome: "success" },
    { first: "save", outcome: "success" },
    { first: "import", outcome: "failure" },
    { first: "save", outcome: "failure" },
  ])("clears saved reward fields and keeps the edited link after a stale import ($first first, $outcome)", async ({ first, outcome }) => {
    const client = await renderAndImport();
    const name = await screen.findByDisplayValue("Lego Set");
    const cost = screen.getByLabelText("New reward carrot cost");
    const link = screen.getByLabelText("Amazon product link");
    const add = screen.getByRole("button", { name: "Add reward" });
    const save = deferred<Reward>();
    const importRequest = deferred<RewardImportResult>();
    vi.mocked(api.createReward).mockReturnValue(save.promise);
    vi.mocked(api.importReward).mockReturnValue(importRequest.promise);
    await userEvent.click(add);
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    await screen.findByRole("button", { name: "Importing…" });
    await userEvent.type(link, "2");

    const settleImport = async () => {
      await act(async () => {
        if (outcome === "success") importRequest.resolve({ ...importResult, name: "Stale product" });
        else importRequest.reject(new Error("Failed to fetch"));
      });
      await screen.findByRole("button", { name: "Import" });
    };
    if (first === "import") await settleImport();
    await act(async () => save.resolve(reward));
    await waitFor(() => expect(client.isMutating()).toBe(first === "save" ? 1 : 0));
    if (first === "save") await settleImport();

    await waitFor(() => expect(add).toBeEnabled());
    expect(name).toHaveValue("");
    expect(cost).toHaveValue(null);
    expect(link).toHaveValue("https://www.amazon.com/dp/B000TEST2");
    expect(screen.queryByRole("img", { name: "Imported product" })).not.toBeInTheDocument();
  });

  it("lets the parent edit a pre-filled field before saving", async () => {
    await renderAndImport();
    await screen.findByDisplayValue("Lego Set");
    const nameInput = screen.getByPlaceholderText("Reward name");
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "Lego Castle");
    await userEvent.click(screen.getByRole("button", { name: "Add reward" }));
    expect(api.createReward).toHaveBeenCalledWith({
      name: "Lego Castle",
      carrot_cost: 300,
      image_url: "https://images.example.com/lego.jpg",
    });
  });

  it("includes the imported image_url when the reward is saved", async () => {
    await renderAndImport();
    await screen.findByDisplayValue("Lego Set");
    await userEvent.click(screen.getByRole("button", { name: "Add reward" }));
    expect(api.createReward).toHaveBeenCalledWith({
      name: "Lego Set",
      carrot_cost: 300,
      image_url: "https://images.example.com/lego.jpg",
    });
    await waitFor(() => expect(screen.getByLabelText("New reward name")).toHaveValue(""));
    expect(screen.getByLabelText("New reward carrot cost")).toHaveValue(null);
    expect(screen.getByLabelText("Amazon product link")).toHaveValue("");
    expect(screen.queryByRole("img", { name: "Imported product" })).not.toBeInTheDocument();
  });

  it("shows a preview image after a successful import that has one", async () => {
    const { container } = render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RewardManager /></QueryClientProvider>);
    await screen.findByText("Ice cream");
    vi.mocked(api.importReward).mockResolvedValue(importResult);
    await userEvent.type(screen.getByLabelText("Amazon product link"), "https://www.amazon.com/dp/B000TEST");
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    await screen.findByDisplayValue("Lego Set");
    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(1);
    expect(images[0]).toHaveAttribute("src", "https://images.example.com/lego.jpg");
  });

  it("shows no preview image when the import has no image", async () => {
    const { container } = render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RewardManager /></QueryClientProvider>);
    await screen.findByText("Ice cream");
    vi.mocked(api.importReward).mockResolvedValue({ ...importResult, image_url: null });
    await userEvent.type(screen.getByLabelText("Amazon product link"), "https://www.amazon.com/dp/B000TEST");
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    await screen.findByDisplayValue("Lego Set");
    expect(container.querySelectorAll("img")).toHaveLength(0);
  });

  it("shows the server's error detail when import fails", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><RewardManager /></QueryClientProvider>);
    await screen.findByText("Ice cream");
    vi.mocked(api.importReward).mockRejectedValue(
      new Error(
        'API 422: {"detail":"Couldn\'t find a product name and price on that page. Try a different product link."}'
      )
    );
    await userEvent.type(screen.getByLabelText("Amazon product link"), "https://www.amazon.com/dp/B000TEST");
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't find a product name and price on that page. Try a different product link."
    );
    expect(api.createReward).not.toHaveBeenCalled();
  });

  it("does not save the first product's image after importing another product without one", async () => {
    await renderAndImport();
    expect(await screen.findByRole("img", { name: "Imported product" })).toBeVisible();
    const link = screen.getByLabelText("Amazon product link");
    await userEvent.clear(link);
    await userEvent.type(link, "https://www.amazon.com/dp/B000SECOND");
    vi.mocked(api.importReward).mockResolvedValue({
      name: "Puzzle", price: 10, suggested_carrot_cost: 150, image_url: null,
    });
    await userEvent.click(screen.getByRole("button", { name: "Import" }));

    expect(await screen.findByDisplayValue("Puzzle")).toBeVisible();
    expect(screen.queryByRole("img", { name: "Imported product" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add reward" }));
    expect(api.createReward).toHaveBeenCalledWith({ name: "Puzzle", carrot_cost: 150, image_url: null });
  });

  it("keeps a manual reward draft usable after an import fails", async () => {
    await renderManager();
    vi.mocked(api.importReward).mockRejectedValue(new Error("API 503: Service unavailable"));
    await userEvent.type(screen.getByLabelText("Amazon product link"), "https://www.amazon.com/dp/B000TEST");
    await userEvent.click(screen.getByRole("button", { name: "Import" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't import that product (server error 503)");
    expect(api.createReward).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Add reward" }));
    expect(api.createReward).toHaveBeenCalledWith({ name: "Screen time", carrot_cost: 20, image_url: null });
  });

  it("clears the import error when the link is edited again", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><RewardManager /></QueryClientProvider>);
    await screen.findByText("Ice cream");
    vi.mocked(api.importReward).mockRejectedValue(new Error("Failed to fetch"));
    const linkInput = screen.getByLabelText("Amazon product link");
    await userEvent.type(linkInput, "https://www.amazon.com/dp/B000TEST");
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    await screen.findByRole("alert");
    await userEvent.type(linkInput, "x");
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });
});
