/** @jest-environment node */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import CollectionsPage from "@/app/collections/page";
import { Footer } from "@/components/shared/Footer";
import { HeroSection } from "@/components/home/HeroSection";
import { QuickStartArena } from "@/components/home/QuickStartArena";
import { listPublishedCollections } from "@/lib/services/collection.service";

jest.mock("@/lib/services/collection.service", () => ({
  listPublishedCollections: jest.fn(),
}));

describe("public SEO headings and evidence-based copy", () => {
  it("keeps the collections H1 even when there are no published collections", async () => {
    (listPublishedCollections as jest.Mock).mockResolvedValue({ collections: [] });
    const html = renderToStaticMarkup(await CollectionsPage());
    expect(html).toMatch(/<h1[^>]*>Sports Quiz Collections<\/h1>/);
    expect(html).toContain("No collections are available yet.");
  });
  it("uses H2 labels in the common footer", () => {
    const html = renderToStaticMarkup(<Footer />);
    expect(html.match(/<h2\b/g)).toHaveLength(3);
    expect(html).not.toMatch(/<h4\b/);
  });
  it("has a real catalogue entry point without a hard-coded spotlight or unsupported claims", () => {
    const html = renderToStaticMarkup(<HeroSection />);
    expect(html).toContain('href="/quizzes"');
    expect(html).not.toContain('/quizzes/nba-teams-quiz');
    expect(html).not.toContain("10k+ Athletes");
    expect(html).not.toContain("4.9/5.0");
  });
  it("links every arena to sports quizzes without placeholder counts or ratings", () => {
    const html = renderToStaticMarkup(<QuickStartArena />);
    for (const sport of ["Football", "Cricket", "Tennis", "Basketball"]) {
      expect(html).toContain('/quizzes?sport=' + sport);
    }
    expect(html).not.toContain("MISSIONS");
    expect(html).not.toContain("4.9");
  });
});
