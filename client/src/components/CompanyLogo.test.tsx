// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import CompanyLogo from "./CompanyLogo";

describe("CompanyLogo", () => {
  afterEach(() => cleanup());

  it("mostra o ícone de prédio quando não há logo", () => {
    const { container } = render(<CompanyLogo src="" alt="Empresa teste" />);

    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByTitle("Empresa teste")).toBeTruthy();
    expect(container.firstElementChild?.className).toContain("h-14");
    expect(container.firstElementChild?.className).toContain("w-14");
  });

  it("troca a imagem quebrada pelo ícone de reserva", () => {
    render(<CompanyLogo src="/manus-storage/logo-inexistente.webp" alt="Empresa teste" />);

    fireEvent.error(screen.getByRole("img", { name: "Empresa teste" }));

    expect(screen.queryByRole("img", { name: "Empresa teste" })).toBeNull();
    expect(screen.getByTitle(/não carregou/i)).toBeTruthy();
  });
});
