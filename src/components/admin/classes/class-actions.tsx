"use client";

import { CalendarPlus, Check, LinkSimple, PencilSimple } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { iconButtonClass } from "@/components/ui/button";
import { IconTip } from "@/components/ui/icon-tip";
import { Link } from "@/i18n/navigation";

/** The class's own actions beside its title, as icon buttons: copy the share link, add a session, edit. */
export function ClassActions({
  classId,
  shareUrl,
  canEdit,
}: {
  classId: string;
  /** The share link for the current or next session (learners, or guests until the class ends). */
  shareUrl: string | null;
  canEdit: boolean;
}) {
  const t = useTranslations("Admin.classes");
  const [copied, setCopied] = useState(false);
  const icon = iconButtonClass();
  const CopyIcon = copied ? Check : LinkSimple;
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {shareUrl && (
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(shareUrl);
            setCopied(true);
          }}
          className={icon}
        >
          <CopyIcon aria-hidden size={22} />
          <span aria-live="polite">
            <IconTip text={copied ? t("detail.shareCopied") : t("detail.share")} />
          </span>
        </button>
      )}
      {canEdit && (
        <>
          <Link href={`/admin/classes/${classId}/makeup`} className={icon}>
            <CalendarPlus aria-hidden size={22} />
            <IconTip text={t("detail.addSession")} />
          </Link>
          <Link href={`/admin/classes/${classId}/edit`} className={icon}>
            <PencilSimple aria-hidden size={22} />
            <IconTip text={t("detail.edit")} />
          </Link>
        </>
      )}
    </div>
  );
}
