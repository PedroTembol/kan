import type { Range as TiptapRange } from "@tiptap/core";
import type { Editor as TiptapEditor } from "@tiptap/react";
import type {
  SuggestionKeyDownProps,
  SuggestionOptions,
} from "@tiptap/suggestion";
import type { Instance as TippyInstance } from "tippy.js";
import { Button } from "@headlessui/react";
import { t } from "@lingui/core/macro";
import Link from "@tiptap/extension-link";
import Mention from "@tiptap/extension-mention";
import Placeholder from "@tiptap/extension-placeholder";
import Typography from "@tiptap/extension-typography";
import {
  BubbleMenu,
  EditorContent,
  Extension,
  ReactRenderer,
  useEditor,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Suggestion from "@tiptap/suggestion";
import {
  forwardRef,
  Fragment,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  HiH1,
  HiH2,
  HiH3,
  HiOutlineBold,
  HiOutlineChatBubbleLeftEllipsis,
  HiOutlineCodeBracket,
  HiOutlineCodeBracketSquare,
  HiOutlineItalic,
  HiOutlineListBullet,
  HiOutlineNumberedList,
  HiOutlineRectangleStack,
  HiOutlineStrikethrough,
} from "react-icons/hi2";
import { twMerge } from "tailwind-merge";
import tippy from "tippy.js";
import { Markdown } from "tiptap-markdown";

import type { MentionType } from "~/utils/cardMentions";
import { api } from "~/utils/api";
import { createMentionRenderSpec } from "~/utils/cardMentions";
import { getAvatarUrl } from "~/utils/helpers";
import Avatar from "./Avatar";
import { YouTubeNode } from "./YouTubeEmbed/YouTubeNode";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    slashSuggestion: {
      setSlashSuggestion: () => ReturnType;
    };
  }
}

export interface SlashCommandItem {
  title: string;
  icon?: React.ReactNode;
  command?: (props: { editor: TiptapEditor; range: TiptapRange }) => void;
  disabled?: boolean;
}

export interface SlashCommandsOptions {
  suggestion?: Partial<SuggestionOptions>;
  commandItems?: SlashCommandItem[];
  options?: any;
}

function filterSlashCommandItems(items: SlashCommandItem[], query: string) {
  return items.filter((item) =>
    item.title.toLowerCase().includes(query.toLowerCase()),
  );
}

export interface RenderSuggestionsProps {
  editor: TiptapEditor;
  clientRect: () => DOMRect;
  items: SlashCommandItem[];
  command: (item: SlashCommandItem) => void;
}

export interface WorkspaceMember {
  publicId: string;
  user: {
    id: string | null;
    name: string | null;
    image: string | null;
  } | null;
  email: string;
}

const CommandsList = forwardRef<
  { onKeyDown: (props: SuggestionKeyDownProps) => boolean },
  {
    items: SlashCommandItem[];
    command: (item: SlashCommandItem) => void;
  }
>(({ items, command }, ref) => {
  const [selectedIndex, setSelectedIndex] = useState(0);

  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }: SuggestionKeyDownProps) => {
      if (event.key === "ArrowUp") {
        setSelectedIndex((selectedIndex + items.length - 1) % items.length);
        return true;
      }

      if (event.key === "ArrowDown") {
        setSelectedIndex((selectedIndex + 1) % items.length);
        return true;
      }

      if (event.key === "Enter") {
        const item = items[selectedIndex];
        if (item) {
          command(item);
        }
        return true;
      }

      return false;
    },
  }));

  return (
    <div className="w-56 rounded-md border-[1px] border-light-200 bg-light-50 shadow-lg ring-1 ring-black ring-opacity-5 focus:outline-none dark:border-dark-500 dark:bg-dark-200">
      <div className="max-h-[350px] overflow-y-auto p-1">
        {items.map((item, index) => (
          <button
            key={item.title}
            onClick={() => command(item)}
            className={twMerge(
              "group flex w-full items-center rounded-[5px] p-2 hover:bg-light-200 dark:hover:bg-dark-300",
              index === selectedIndex && "bg-light-200 dark:bg-dark-300",
            )}
          >
            <span className="text-dark-700 dark:text-dark-800">
              {item.icon}
            </span>
            <span className="ml-3 text-[12px] font-medium text-dark-900 dark:text-dark-1000">
              {item.title}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
});

CommandsList.displayName = "CommandsList";

const RenderSuggestions = () => {
  let reactRenderer: ReactRenderer;
  let popup: TippyInstance[];

  return {
    onStart: (props: RenderSuggestionsProps) => {
      reactRenderer = new ReactRenderer(CommandsList, {
        props,
        editor: props.editor,
      });

      if (!props.clientRect) return;

      popup = tippy("body", {
        getReferenceClientRect: props.clientRect,
        appendTo: () => document.body,
        content: reactRenderer.element,
        showOnCreate: true,
        interactive: true,
        trigger: "manual",
        placement: "bottom-start",
      });
    },
    onUpdate(props: RenderSuggestionsProps) {
      reactRenderer.updateProps(props);

      if (!props.clientRect) return;

      popup?.[0]?.setProps({
        getReferenceClientRect: props.clientRect,
      });
    },
    onKeyDown(props: SuggestionKeyDownProps): boolean {
      if (props.event.key === "Escape") {
        popup?.[0]?.hide();
        return true;
      }

      return (
        (
          reactRenderer.ref as {
            onKeyDown?: (props: SuggestionKeyDownProps) => boolean;
          }
        ).onKeyDown?.(props) ?? false
      );
    },
    onExit() {
      popup?.[0]?.destroy();
      reactRenderer.destroy();
    },
  };
};

interface PersonMentionItem {
  id: string;
  label: string;
  image: string | null;
  type: "user";
}

interface CardMentionItem {
  id: string;
  label: string;
  image: null;
  type: "card";
  boardName: string;
  listName: string;
  sameBoard: boolean;
}

type MentionItem = PersonMentionItem | CardMentionItem;

const MentionList = forwardRef<
  { onKeyDown: (props: SuggestionKeyDownProps) => boolean },
  {
    items: MentionItem[];
    command: (item: MentionItem) => void;
  }
>(({ items, command }, ref) => {
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => setSelectedIndex(0), [items]);

  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }: SuggestionKeyDownProps) => {
      if (event.key === "ArrowUp") {
        setSelectedIndex((selectedIndex + items.length - 1) % items.length);
        return true;
      }

      if (event.key === "ArrowDown") {
        setSelectedIndex((selectedIndex + 1) % items.length);
        return true;
      }

      if (event.key === "Enter") {
        const item = items[selectedIndex];
        if (item) {
          command(item);
        }
        return true;
      }

      return false;
    },
  }));

  return (
    <div className="w-56 rounded-md border-[1px] border-light-200 bg-light-50 shadow-lg ring-1 ring-black ring-opacity-5 focus:outline-none dark:border-dark-500 dark:bg-dark-200">
      <div className="max-h-[350px] overflow-y-auto p-1 scrollbar-thin scrollbar-thumb-light-200 dark:scrollbar-thumb-dark-300">
        {items.length > 0 ? (
          items.map((item, index) => {
            const startsSection =
              index === 0 || items[index - 1]?.type !== item.type;

            return (
              <Fragment key={`${item.type}-${item.id}`}>
                {startsSection && (
                  <div className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-light-800 dark:text-dark-800">
                    {item.type === "card" ? t`Cards` : t`People`}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => command(item)}
                  className={twMerge(
                    "group flex w-full items-center rounded-[5px] p-2 text-left hover:bg-light-200 dark:hover:bg-dark-300",
                    index === selectedIndex && "bg-light-200 dark:bg-dark-300",
                  )}
                >
                  {item.type === "user" ? (
                    <Avatar
                      size="xs"
                      name={item.label}
                      imageUrl={
                        item.image ? getAvatarUrl(item.image) : undefined
                      }
                      email={item.label}
                    />
                  ) : (
                    <HiOutlineRectangleStack className="h-5 w-5 shrink-0 text-blue-600" />
                  )}
                  <span className="ml-3 min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-medium text-dark-900 dark:text-dark-1000">
                      {item.label}
                    </span>
                    {item.type === "card" && (
                      <span className="block truncate text-[10px] text-light-800 dark:text-dark-800">
                        {item.sameBoard
                          ? `${t`This board`} · ${item.listName}`
                          : `${item.boardName} · ${item.listName}`}
                      </span>
                    )}
                  </span>
                </button>
              </Fragment>
            );
          })
        ) : (
          <div className="flex items-center justify-start p-2">
            <span className="text-[12px] text-dark-900 dark:text-dark-1000">
              No results
            </span>
          </div>
        )}
      </div>
    </div>
  );
});

MentionList.displayName = "MentionList";

const TypedMention = Mention.extend({
  priority: 110,
  addAttributes() {
    return {
      ...this.parent?.(),
      mentionType: {
        default: "user",
        parseHTML: (element) =>
          (element.getAttribute("data-mention-type") as MentionType | null) ??
          "user",
        renderHTML: () => ({}),
      },
    };
  },
  parseHTML() {
    return [
      { tag: 'span[data-type="mention"]' },
      { tag: 'a[data-type="mention"]' },
    ];
  },
});

const renderMentionSuggestions = () => {
  let reactRenderer: ReactRenderer | null = null;
  let popup: TippyInstance[] = [];

  return {
    onStart: (props: any) => {
      reactRenderer = new ReactRenderer(MentionList, {
        props,
        editor: props.editor,
      });

      if (!props.clientRect) return;

      popup = tippy("body", {
        getReferenceClientRect: props.clientRect,
        appendTo: () => document.body,
        content: reactRenderer.element,
        showOnCreate: true,
        interactive: true,
        trigger: "manual",
        placement: "bottom-start",
      });
    },
    onUpdate(props: any) {
      if (!reactRenderer) return;
      reactRenderer.updateProps(props);
      if (!props.clientRect) return;
      popup?.[0]?.setProps({ getReferenceClientRect: props.clientRect });
    },
    onKeyDown(props: SuggestionKeyDownProps) {
      if (props.event.key === "Escape") {
        popup?.[0]?.hide();
        return true;
      }
      if (!reactRenderer) return false;
      return (
        (
          reactRenderer.ref as {
            onKeyDown?: (props: SuggestionKeyDownProps) => boolean;
          }
        ).onKeyDown?.(props) ?? false
      );
    },
    onExit() {
      popup?.[0]?.destroy();
      reactRenderer?.destroy();
      reactRenderer = null;
      popup = [];
    },
  };
};

const SlashCommands = Extension.create<SlashCommandsOptions>({
  name: "slash-commands",
  addOptions() {
    return {
      suggestion: {
        char: "/",
        command: ({ editor, range, props }) => {
          editor.chain().focus().deleteRange(range).run();
          props.command({ editor, range });
        },
        items: ({ query }: { query: string }) => {
          return filterSlashCommandItems(
            this.parent().commandItems ?? [],
            query,
          );
        },
        render: () => {
          let component: ReturnType<typeof RenderSuggestions>;
          return {
            onStart: (props: any) => {
              component = RenderSuggestions();
              component.onStart(props);
            },
            onUpdate(props: any) {
              component.onUpdate(props);
            },
            onKeyDown(props: any) {
              if (props.event.key === "Escape") {
                return true;
              }
              return component.onKeyDown(props) ?? false;
            },
            onExit: () => {
              component.onExit();
            },
          };
        },
      },
      commandItems: [] as SlashCommandItem[],
    };
  },
  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        ...this.options.suggestion,
        render: RenderSuggestions,
      } as SuggestionOptions),
    ];
  },
});

export interface SlashNodeAttrs {
  id: string | null;
  label?: string | null;
}

const getCommandItems = (disableHeadings: boolean): SlashCommandItem[] => {
  const headingCommands: SlashCommandItem[] = disableHeadings
    ? []
    : [
        {
          title: "Heading 1",
          icon: <HiH1 />,
          command: ({ editor }) =>
            editor.chain().focus().setHeading({ level: 1 }).run(),
        },
        {
          title: "Heading 2",
          icon: <HiH2 />,
          command: ({ editor }) =>
            editor.chain().focus().setHeading({ level: 2 }).run(),
        },
        {
          title: "Heading 3",
          icon: <HiH3 />,
          command: ({ editor }) =>
            editor.chain().focus().setHeading({ level: 3 }).run(),
        },
      ];

  return [
    ...headingCommands,
    {
      title: "Bullet List",
      icon: <HiOutlineListBullet />,
      command: ({ editor }) => editor.chain().focus().toggleBulletList().run(),
    },
    {
      title: "Ordered List",
      icon: <HiOutlineNumberedList />,
      command: ({ editor }) => editor.chain().focus().toggleOrderedList().run(),
    },
    {
      title: "Blockquote",
      icon: <HiOutlineChatBubbleLeftEllipsis />,
      command: ({ editor }) => editor.chain().focus().toggleBlockquote().run(),
    },
    {
      title: "Code Block",
      icon: <HiOutlineCodeBracketSquare />,
      command: ({ editor }) => editor.chain().focus().toggleCodeBlock().run(),
    },
  ];
};

export default function Editor({
  content,
  onChange,
  onBlur,
  onSubmit,
  readOnly = false,
  workspaceMembers,
  enableYouTubeEmbed = true,
  placeholder,
  disableHeadings = false,
  cardPublicId,
}: {
  content: string | null;
  onChange?: (value: string) => void;
  onBlur?: () => void;
  onSubmit?: () => void;
  readOnly?: boolean;
  workspaceMembers: WorkspaceMember[];
  enableYouTubeEmbed?: boolean;
  placeholder?: string;
  disableHeadings?: boolean;
  cardPublicId?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const utils = api.useUtils();
  const cardPublicIdRef = useRef(cardPublicId);
  const trpcClientRef = useRef(utils.client);
  const workspaceMembersRef = useRef(workspaceMembers);
  const mentionRequestRef = useRef(0);
  const mentionResultsRef = useRef<MentionItem[]>([]);
  cardPublicIdRef.current = cardPublicId;
  trpcClientRef.current = utils.client;
  workspaceMembersRef.current = workspaceMembers;

  // useEditor is created once (empty deps below), so keep the latest callbacks
  // in refs to avoid the editor capturing stale closures on re-render.
  const onChangeRef = useRef(onChange);
  const onBlurRef = useRef(onBlur);
  const onSubmitRef = useRef(onSubmit);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  useEffect(() => {
    onBlurRef.current = onBlur;
  }, [onBlur]);
  useEffect(() => {
    onSubmitRef.current = onSubmit;
  }, [onSubmit]);
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const getCardReference = (event: Event) =>
      event
        .composedPath()
        .find(
          (target): target is HTMLElement =>
            target instanceof HTMLElement &&
            target.hasAttribute("data-card-reference"),
        );

    const openCardReference = (event: MouseEvent) => {
      const publicId = getCardReference(event)?.getAttribute(
        "data-card-reference",
      );
      if (!publicId || !/^[a-z0-9]{12}$/.test(publicId)) return;

      event.preventDefault();
      window.location.assign(`/cards/${publicId}`);
    };
    const openCardReferenceWithKeyboard = (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const publicId = getCardReference(event)?.getAttribute(
        "data-card-reference",
      );
      if (!publicId || !/^[a-z0-9]{12}$/.test(publicId)) return;

      event.preventDefault();
      window.location.assign(`/cards/${publicId}`);
    };

    container.addEventListener("click", openCardReference, true);
    container.addEventListener("keydown", openCardReferenceWithKeyboard, true);
    return () => {
      container.removeEventListener("click", openCardReference, true);
      container.removeEventListener(
        "keydown",
        openCardReferenceWithKeyboard,
        true,
      );
    };
  }, []);

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          heading: disableHeadings ? false : undefined,
        }),
        Link.configure({
          openOnClick: true,
          HTMLAttributes: {
            class: "text-blue-600 hover:text-blue-800 underline cursor-pointer",
            target: "_blank",
            rel: "noopener noreferrer",
          },
          validate: (href) => /^https?:\/\//.test(href),
          autolink: true,
          linkOnPaste: true,
        }),
        Markdown.configure({ transformPastedText: true }),
        Placeholder.configure({
          placeholder: readOnly
            ? ""
            : (placeholder ??
              t`Add description... (type '/' to open commands or '@' to mention)`),
        }),
        SlashCommands.configure({
          commandItems: getCommandItems(disableHeadings),
          suggestion: {
            items: ({ query }: { query: string }) =>
              filterSlashCommandItems(getCommandItems(disableHeadings), query),
            startOfLine: true,
            char: "/",
          },
        }),
        TypedMention.configure({
          HTMLAttributes: {
            class: "mention",
          },
          suggestion: {
            char: "@",
            items: async ({ query }: { query: string }) => {
              const requestId = ++mentionRequestRef.current;
              const withEmail = workspaceMembersRef.current.filter(
                (member) => member.email,
              );

              const mapped = withEmail.map((member: WorkspaceMember) => {
                const name = member.user?.name?.trim();
                return {
                  id: member.publicId,
                  label: name?.length ? name : member.email,
                  image: member.user?.image ?? null,
                  type: "user" as const,
                };
              });

              const all: MentionItem[] = mapped.filter(
                (item) => item.label && item.label.length > 0,
              );

              const q = query.toLowerCase().trim();

              const people = q
                ? all.filter((item) => item.label.toLowerCase().includes(q))
                : all;
              mentionResultsRef.current = people;

              const sourceCardPublicId = cardPublicIdRef.current;
              if (!sourceCardPublicId) return people;

              try {
                await new Promise((resolve) => window.setTimeout(resolve, 120));
                if (requestId !== mentionRequestRef.current) {
                  return mentionResultsRef.current;
                }

                const cards =
                  await trpcClientRef.current.card.referenceCandidates.query({
                    sourceCardPublicId,
                    query: q,
                    limit: 10,
                  });

                if (requestId !== mentionRequestRef.current) {
                  return mentionResultsRef.current;
                }

                const results: MentionItem[] = [
                  ...people,
                  ...cards.map(
                    (card): CardMentionItem => ({
                      id: card.publicId,
                      label: card.title,
                      image: null,
                      type: "card",
                      boardName: card.boardName,
                      listName: card.listName,
                      sameBoard: card.sameBoard,
                    }),
                  ),
                ];
                mentionResultsRef.current = results;
                return results;
              } catch {
                return people;
              }
            },
            command: ({ editor, range, props }) => {
              const item = props as MentionItem;

              editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent([
                  {
                    type: "mention",
                    attrs: {
                      id: item.id,
                      label: item.label,
                      mentionType: item.type,
                    },
                  },
                  { type: "text", text: " " },
                ])
                .focus()
                .run();
            },
            render: renderMentionSuggestions,
          },
          renderText({ node }) {
            return `@${node.attrs.label ?? node.attrs.id}`;
          },
          renderHTML({ node }) {
            return createMentionRenderSpec({
              id: typeof node.attrs.id === "string" ? node.attrs.id : null,
              label:
                typeof node.attrs.label === "string" ? node.attrs.label : null,
              mentionType: node.attrs.mentionType === "card" ? "card" : "user",
            });
          },
        }),
        Typography.configure({
          openDoubleQuote: false,
          closeDoubleQuote: false,
          openSingleQuote: false,
          closeSingleQuote: false,
          oneHalf: false,
          oneQuarter: false,
          threeQuarters: false,
          superscriptTwo: false,
          superscriptThree: false,
        }),
        ...(enableYouTubeEmbed ? [YouTubeNode] : []),
      ],
      content,
      onUpdate: ({ editor }) => onChangeRef.current?.(editor.getHTML()),
      onBlur: ({ event }) => {
        if (
          document
            .querySelector(".tippy-box")
            ?.contains(event.relatedTarget as Node)
        )
          return;
        // Only trigger onBlur if the click was outside both the editor and menu
        if (!containerRef.current?.contains(event.relatedTarget as Node)) {
          onBlurRef.current?.();
        }
      },
      editorProps: {
        attributes: {
          class: "outline-none focus:outline-none focus-visible:ring-0",
        },
        handleKeyDown: (_view, event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            onSubmitRef.current?.();
            return true;
          }
          return false;
        },
      },
      editable: !readOnly,
      injectCSS: false,
    },
    [], // creating the editor only once
  );

  // this will sync external content changes without re-creating the editor instance
  useEffect(() => {
    if (!editor) return;
    const currentHTML = editor.getHTML();
    const safeContent = content ?? "";
    if (safeContent !== currentHTML) {
      editor.commands.setContent(safeContent, false);
    }
  }, [content, editor]);

  // useEditor captures `readOnly` once at creation time (empty deps above), so
  // explicitly sync `editable` when the prop changes. Without this the editor
  // gets stuck read-only when `readOnly` flips from true to false after mount
  // (e.g. card permissions resolving slower than the card data on first load).
  useEffect(() => {
    if (!editor) return;
    if (editor.isEditable === !readOnly) return;
    editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  return (
    <div ref={containerRef}>
      <style jsx global>{`
        .tiptap p.is-empty::before {
          content: attr(data-placeholder);
          float: left;
          height: 0;
          pointer-events: none;
        }
        .tiptap p {
          margin: 0 0 1rem 0 !important;
        }
        .tiptap .mention {
          background-color: rgba(59, 130, 246, 0.1);
          border-radius: 0.25rem;
          padding: 0.125rem 0.25rem;
          color: rgb(59, 130, 246);
          text-decoration: none;
          font-weight: 500;
        }
        .tiptap .mention-card {
          background-color: rgba(99, 102, 241, 0.1);
          color: rgb(79, 70, 229);
        }
        .tiptap [data-youtube] {
          margin: 1rem 0;
        }
      `}</style>
      {!readOnly && editor && <EditorBubbleMenu editor={editor} />}
      <EditorContent
        editor={editor}
        className="prose dark:prose-invert prose-sm max-w-none overflow-y-auto [&_blockquote]:!text-xs [&_h1]:!text-lg [&_h2]:!text-base [&_h3]:!text-sm [&_ol]:!text-xs [&_p.is-empty::before]:text-light-900 [&_p.is-empty::before]:dark:text-dark-800 [&_p]:!text-sm [&_p]:text-light-950 [&_p]:dark:text-dark-950 [&_ul]:!text-xs"
      />
    </div>
  );
}

function EditorBubbleMenu({ editor }: { editor: TiptapEditor | null }) {
  const isMac = navigator.platform.includes("Mac");

  const bubbleMenuItems = [
    {
      title: "Bold",
      icon: <HiOutlineBold />,
      keys: ["meta", "b"],
      onClick: () => editor?.chain().focus().toggleBold().run(),
      active: editor?.isActive("bold"),
    },
    {
      title: "Italic",
      icon: <HiOutlineItalic />,
      keys: ["meta", "i"],
      onClick: () => editor?.chain().focus().toggleItalic().run(),
      active: editor?.isActive("italic"),
    },
    {
      title: "Strikethrough",
      icon: <HiOutlineStrikethrough />,
      keys: ["meta", "shift", "s"],
      onClick: () => editor?.chain().focus().toggleStrike().run(),
      active: editor?.isActive("strike"),
    },
    {
      title: "Code",
      icon: <HiOutlineCodeBracket />,
      keys: ["meta", "e"],
      onClick: () => editor?.chain().focus().toggleCode().run(),
      active: editor?.isActive("code"),
    },
  ];
  return (
    <BubbleMenu editor={editor}>
      <div className="flex items-center gap-2 rounded-md border border-light-600 bg-light-50 p-1 dark:border-dark-600 dark:bg-dark-50">
        {bubbleMenuItems.map((item) => (
          <Button
            key={item.title}
            className={twMerge(
              "rounded p-1 text-light-900 focus:ring-2 focus:ring-light-600 dark:text-dark-900 dark:focus:ring-dark-600",
              item.active && "bg-light-100 dark:bg-dark-400",
            )}
            title={`${item.title} [${item.keys.join(" + ").replace("meta", isMac ? "⌘" : "ctrl")}]`}
            onClick={item.onClick}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                item.onClick();
              }
            }}
          >
            {item.icon}
          </Button>
        ))}
      </div>
    </BubbleMenu>
  );
}
