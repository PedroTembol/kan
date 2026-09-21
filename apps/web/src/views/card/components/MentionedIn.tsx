import Link from "next/link";
import { t } from "@lingui/core/macro";
import { HiOutlineArrowTopRightOnSquare } from "react-icons/hi2";

import { api } from "~/utils/api";

export function MentionedIn({ cardPublicId }: { cardPublicId: string }) {
  const { data: references } = api.card.mentionedIn.useQuery(
    { cardPublicId, limit: 10 },
    { enabled: cardPublicId.length >= 12 },
  );

  if (!references?.length) return null;

  return (
    <section className="mb-8 rounded-lg border border-light-300 bg-light-100 p-3 dark:border-dark-300 dark:bg-dark-100">
      <h2 className="mb-2 text-xs font-semibold text-light-900 dark:text-dark-900">
        {t`Mentioned in`}
      </h2>
      <ul className="space-y-1">
        {references.map((reference) => (
          <li key={reference.publicId}>
            <Link
              href={`/cards/${reference.publicId}`}
              className="group flex items-center justify-between gap-3 rounded px-2 py-1.5 hover:bg-light-200 dark:hover:bg-dark-200"
            >
              <span className="min-w-0">
                <span className="block truncate text-xs font-medium text-light-1000 dark:text-dark-1000">
                  {reference.title}
                </span>
                <span className="block truncate text-[10px] text-light-800 dark:text-dark-800">
                  {reference.boardName} · {reference.listName}
                </span>
              </span>
              <HiOutlineArrowTopRightOnSquare className="h-3.5 w-3.5 shrink-0 text-light-800 group-hover:text-blue-600 dark:text-dark-800" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
