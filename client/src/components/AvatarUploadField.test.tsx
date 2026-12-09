// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AvatarUploadField from "./AvatarUploadField";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

describe("AvatarUploadField", () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:foto-do-atendente");
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("abre o ajuste de enquadramento e só envia depois de salvar", async () => {
    const user = userEvent.setup();
    const onUpload = vi.fn().mockResolvedValue("/manus-storage/user-avatars/1/avatar.webp");
    const { container } = render(
      <AvatarUploadField name="Wellington Portes" value="" onUpload={onUpload} />,
    );

    expect(screen.getByText("WP")).toBeTruthy();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([Uint8Array.from([0xff, 0xd8, 0xff])], "foto.jpg", { type: "image/jpeg" });
    await user.upload(input, file);

    expect(await screen.findByRole("dialog", { name: "Ajustar foto" })).toBeTruthy();
    expect(screen.getByRole("slider", { name: "Zoom da foto" })).toBeTruthy();
    expect(onUpload).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Salvar foto" }));

    await waitFor(() => expect(onUpload).toHaveBeenCalledWith(expect.any(String), "image/jpeg"));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Ajustar foto" })).toBeNull());
    await waitFor(() => expect(screen.getByRole("button", { name: /trocar foto/i })).toBeTruthy());
  });

  it("permite cancelar o ajuste sem enviar a foto", async () => {
    const user = userEvent.setup();
    const onUpload = vi.fn();
    const { container } = render(
      <AvatarUploadField name="Operador" value="" onUpload={onUpload} />,
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([Uint8Array.from([0xff, 0xd8, 0xff])], "foto.jpg", { type: "image/jpeg" });
    await user.upload(input, file);

    await user.click(await screen.findByRole("button", { name: "Cancelar" }));

    expect(onUpload).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Ajustar foto" })).toBeNull();
  });

  it("atualiza o zoom exibido no ajuste", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <AvatarUploadField name="Operador" value="" onUpload={vi.fn()} />,
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([Uint8Array.from([0xff, 0xd8, 0xff])], "foto.jpg", { type: "image/jpeg" });
    await user.upload(input, file);

    const slider = await screen.findByRole("slider", { name: "Zoom da foto" });
    expect(screen.getByText("100%")).toBeTruthy();
    fireEvent.change(slider, { target: { value: "2" } });
    expect(screen.getByText("200%")).toBeTruthy();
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
