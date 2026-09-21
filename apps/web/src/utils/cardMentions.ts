import { PUBLIC_ID_PATTERN } from "@kan/shared/utils";

export type MentionType = "user" | "card";

export interface MentionRenderInput {
  id: string | null;
  label: string | null;
  mentionType: MentionType | null;
}

export type MentionRenderSpec = ["span", Record<string, string>, string];

export const createMentionRenderSpec = ({
  id,
  label,
  mentionType,
}: MentionRenderInput): MentionRenderSpec => {
  const safeId = id !== null && PUBLIC_ID_PATTERN.test(id) ? id : null;
  const text = `@${label ?? safeId ?? "mention"}`;

  if (mentionType === "card" && safeId) {
    return [
      "span",
      {
        "data-type": "mention",
        "data-id": safeId,
        "data-label": label ?? "",
        "data-mention-type": "card",
        "data-card-reference": safeId,
        role: "link",
        tabindex: "0",
        class: "mention mention-card",
      },
      text,
    ];
  }

  return [
    "span",
    {
      "data-type": "mention",
      ...(safeId ? { "data-id": safeId } : {}),
      "data-label": label ?? "",
      "data-mention-type": mentionType === "card" ? "invalid" : "user",
      class: "mention",
    },
    text,
  ];
};
