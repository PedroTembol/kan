export const PUBLIC_ID_PATTERN = /^[a-z0-9]{12}$/;
const USER_PUBLIC_ID_PATTERN = /^[a-zA-Z0-9_-]{12,}$/;

export interface CardReferenceNode {
  publicId: string | null;
  canonicalPublicId: string | null;
  malformed: boolean;
}

const MENTION_TAG_PATTERN = /<(?:a|span)\b[^>]*>/gi;
const DATA_ATTRIBUTE_PATTERN = /\s(data-[a-z0-9-]+)\s*=\s*(["'])(.*?)\2/gi;

const parseDataAttributes = (tag: string): Record<string, string> => {
  const attributes: Record<string, string> = {};

  for (const match of tag.matchAll(DATA_ATTRIBUTE_PATTERN)) {
    const name = match[1]?.toLowerCase();
    const value = match[3];
    if (name && value !== undefined) attributes[name] = value;
  }

  return attributes;
};

const parseMentionAttributes = (htmlContent: string) => {
  if (!htmlContent) return [];

  return Array.from(htmlContent.matchAll(MENTION_TAG_PATTERN))
    .map((match) => parseDataAttributes(match[0]))
    .filter((attributes) => attributes["data-type"] === "mention");
};

const countAttribute = (tag: string, attributeName: string): number =>
  Array.from(tag.matchAll(new RegExp(`\\s${attributeName}\\s*=`, "gi"))).length;

const getDoubleQuotedAttribute = (
  tag: string,
  attributeName: string,
): string | null => {
  const match = tag.match(
    new RegExp(`\\s${attributeName}\\s*=\\s*"([^"]*)"`, "i"),
  );
  return match?.[1] ?? null;
};

/**
 * Parses user mentions from rich-text HTML. Historical mentions without an
 * explicit subtype remain user mentions, while card references are excluded
 * so they can never trigger personal mention notifications.
 */
export function parseMentionsFromHTML(htmlContent: string): string[] {
  const publicIds = parseMentionAttributes(htmlContent)
    .filter((attributes) => {
      const mentionType = attributes["data-mention-type"];
      return !mentionType || mentionType === "user";
    })
    .map((attributes) => attributes["data-id"])
    .filter((publicId): publicId is string =>
      USER_PUBLIC_ID_PATTERN.test(publicId ?? ""),
    );

  return Array.from(new Set(publicIds));
}

/**
 * Returns every explicit card-reference node, including malformed nodes. The
 * latter lets API callers reject forged or incomplete reference markup before
 * storing it.
 */
export function parseCardReferenceNodesFromHTML(
  htmlContent: string,
): CardReferenceNode[] {
  if (!htmlContent) return [];

  return Array.from(htmlContent.matchAll(MENTION_TAG_PATTERN)).flatMap(
    (match) => {
      const tag = match[0];
      const hasTypedMention = /\sdata-mention-type\s*=/i.test(tag);
      const hasCardReference = /\sdata-card-reference\s*=/i.test(tag);
      if (!hasTypedMention && !hasCardReference) return [];

      const mentionType = getDoubleQuotedAttribute(tag, "data-mention-type");
      if (mentionType === "user" && !hasCardReference) return [];

      const publicId = getDoubleQuotedAttribute(tag, "data-id");
      const canonicalPublicId = getDoubleQuotedAttribute(
        tag,
        "data-card-reference",
      );
      const malformed =
        mentionType !== "card" ||
        getDoubleQuotedAttribute(tag, "data-type") !== "mention" ||
        countAttribute(tag, "data-type") !== 1 ||
        countAttribute(tag, "data-mention-type") !== 1 ||
        countAttribute(tag, "data-id") !== 1 ||
        countAttribute(tag, "data-card-reference") !== 1;

      return [{ publicId, canonicalPublicId, malformed }];
    },
  );
}

export function parseCardReferencesFromHTML(htmlContent: string): string[] {
  const publicIds = parseCardReferenceNodesFromHTML(htmlContent)
    .filter(
      ({ publicId, canonicalPublicId, malformed }) =>
        !malformed &&
        publicId === canonicalPublicId &&
        PUBLIC_ID_PATTERN.test(publicId ?? ""),
    )
    .flatMap(({ publicId }) => (publicId === null ? [] : [publicId]));

  return Array.from(new Set(publicIds));
}

export function hasMalformedCardReferences(htmlContent: string): boolean {
  return parseCardReferenceNodesFromHTML(htmlContent).some(
    ({ publicId, canonicalPublicId, malformed }) =>
      malformed ||
      publicId !== canonicalPublicId ||
      !PUBLIC_ID_PATTERN.test(publicId ?? ""),
  );
}
