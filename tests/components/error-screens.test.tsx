import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import HrError from "@/app/(hr)/error";
import InternError from "@/app/(intern)/error";
import RootError from "@/app/error";
import GlobalError from "@/app/global-error";
import { ErrorPanel } from "@/components/shell/error-panel";

const withDigest = Object.assign(new Error("db password leaked"), { digest: "2876543210" });

describe("error screens", () => {
  it("show the reference and a Try again button, never the error message", () => {
    for (const Screen of [RootError, HrError, InternError, GlobalError]) {
      const html = renderToStaticMarkup(<Screen error={withDigest} retry={vi.fn()} />);
      expect(html).toContain("Reference 28765432");
      expect(html).toContain("Try again");
      expect(html).not.toContain("db password leaked");
    }
  });

  it("leave the reference out when there is no digest", () => {
    const html = renderToStaticMarkup(<ErrorPanel error={new Error("x")} retry={vi.fn()} />);
    expect(html).not.toContain("Reference");
  });

  it("link back to the section home", () => {
    expect(renderToStaticMarkup(<HrError error={withDigest} retry={vi.fn()} />)).toContain('href="/hr"');
    expect(renderToStaticMarkup(<InternError error={withDigest} retry={vi.fn()} />)).toContain(
      'href="/dashboard"',
    );
  });

  it("global error renders its own page", () => {
    const html = renderToStaticMarkup(<GlobalError error={withDigest} retry={vi.fn()} />);
    expect(html).toMatch(/^<html/);
    expect(html).toContain("<body");
  });
});
