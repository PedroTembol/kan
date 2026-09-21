import { describe, expect, it } from "vitest";

import {
  hasMalformedCardReferences,
  parseCardReferencesFromHTML,
  parseMentionsFromHTML,
} from "./mentions";

const userMention = (publicId: string, explicit = true) =>
  `<span data-label="Ada" data-id="${publicId}" data-type="mention"${explicit ? ' data-mention-type="user"' : ""}>@Ada</span>`;

const cardReference = (publicId: string) =>
  `<a data-label="Roadmap" data-card-reference="${publicId}" data-id="${publicId}" data-mention-type="card" data-type="mention" href="/cards/${publicId}">@Roadmap</a>`;

describe("rich-text mentions", () => {
  it("parses historical and explicit user mentions regardless of attribute order", () => {
    expect(
      parseMentionsFromHTML(
        `${userMention("member123456", false)}${userMention("member654321")}`,
      ),
    ).toEqual(["member123456", "member654321"]);
  });

  it("keeps card references out of personal mentions", () => {
    expect(
      parseMentionsFromHTML(
        `${userMention("member123456")}${cardReference("card12345678")}`,
      ),
    ).toEqual(["member123456"]);
  });

  it("parses and deduplicates explicit card references", () => {
    const reference = cardReference("card12345678");
    expect(parseCardReferencesFromHTML(`${reference}${reference}`)).toEqual([
      "card12345678",
    ]);
  });

  it("flags mismatched, missing, and non-public card identifiers", () => {
    expect(
      hasMalformedCardReferences(
        '<span data-type="mention" data-mention-type="card" data-id="42" data-card-reference="card12345678">@bad</span>',
      ),
    ).toBe(true);
    expect(
      hasMalformedCardReferences(
        '<span data-type="mention" data-mention-type="card" data-id="card12345678">@bad</span>',
      ),
    ).toBe(true);
    expect(hasMalformedCardReferences(cardReference("card12345678"))).toBe(
      false,
    );
  });

  it("rejects browser-parseable unquoted and duplicate card attributes", () => {
    expect(
      hasMalformedCardReferences(
        '<a data-type="mention" data-mention-type=card data-id="card12345678" data-card-reference="card12345678">@bad</a>',
      ),
    ).toBe(true);
    expect(
      hasMalformedCardReferences(
        '<a data-type="mention" data-mention-type="user" data-mention-type="card" data-id="card12345678" data-card-reference="card12345678">@bad</a>',
      ),
    ).toBe(true);
    expect(
      hasMalformedCardReferences(
        '<a data-type="mention" data-mention-type="c&#97;rd" data-id="card12345678">@bad</a>',
      ),
    ).toBe(true);
  });
});
