import { describe, expect, it } from "vitest";

import { createMentionRenderSpec } from "./cardMentions";

describe("card mention rendering", () => {
  it("renders a stable internal link from a public card ID", () => {
    const [tag, attributes, text] = createMentionRenderSpec({
      id: "card12345678",
      label: "Roadmap renamed later",
      mentionType: "card",
    });

    expect(tag).toBe("span");
    expect(attributes).toMatchObject({
      "data-mention-type": "card",
      "data-card-reference": "card12345678",
      role: "link",
      tabindex: "0",
    });
    expect(text).toBe("@Roadmap renamed later");
  });

  it("never derives a link from an invalid or executable ID", () => {
    const [tag, attributes] = createMentionRenderSpec({
      id: "javascript:alert(1)",
      label: '<img src=x onerror="alert(1)">',
      mentionType: "card",
    });

    expect(tag).toBe("span");
    expect(attributes).not.toHaveProperty("href");
    expect(attributes).not.toHaveProperty("data-id");
    expect(attributes["data-mention-type"]).toBe("invalid");
  });

  it("keeps an untrusted label as DOM text while deriving the destination only from the ID", () => {
    const [, attributes, text] = createMentionRenderSpec({
      id: "card12345678",
      label: '<img src=x onerror="alert(1)">',
      mentionType: "card",
    });

    expect(attributes["data-card-reference"]).toBe("card12345678");
    expect(text).toBe('@<img src=x onerror="alert(1)">');
  });
});
