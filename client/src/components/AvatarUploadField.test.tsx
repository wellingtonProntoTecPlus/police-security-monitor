// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import AvatarUploadField from "./AvatarUploadField";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

describe("AvatarUploadField", () => {
  afterEach(() => cleanup());

  it("mostra as iniciais e envia a foto escolhida", async () => {
    const user = userEvent.setup();
    const onUpload = vi.fn().mockResolvedValue("/manus-storage/user-avatars/1/avatar.webp");
    const { container } = render(
      <AvatarUploadField name="Wellington Portes" value="" onUpload={onUpload} />,
    );

    expect(screen.getByText("WP")).toBeTruthy();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([Uint8Array.from([0xff, 0xd8, 0xff])], "foto.jpg", { type: "image/jpeg" });
    await user.upload(input, file);

    await waitFor(() => expect(onUpload).toHaveBeenCalledWith(expect.any(String), "image/jpeg"));
    await waitFor(() => expect(screen.getByRole("button", { name: /trocar foto/i })).toBeTruthy());
  });

  it("permite remover a foto atual", async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn().mockResolvedValue(undefined);
    render(
      <AvatarUploadField
        name="Maria Silva"
        value="/manus-storage/user-avatars/2/avatar.webp"
        onUpload={vi.fn()}
        onRemove={onRemove}
      />,
    );

    await user.click(screen.getByRole("button", { name: /remover/i }));

    await waitFor(() => expect(onRemove).toHaveBeenCalledTimes(1));
    expect(screen.getByText("MS")).toBeTruthy();
  });

  it("bloqueia formatos não aceitos antes de chamar o backend", async () => {
    const user = userEvent.setup();
    const onUpload = vi.fn();
    const { container } = render(
      <AvatarUploadField name="Operador" value="" onUpload={onUpload} />,
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["<svg></svg>"], "foto.svg", { type: "image/svg+xml" });
    await user.upload(input, file);

    expect(onUpload).not.toHaveBeenCalled();
  });
});
